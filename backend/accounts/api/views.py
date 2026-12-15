from django.contrib.auth.models import Group, User
from django.db import transaction
from rest_framework import permissions, status, viewsets
from rest_framework.authtoken.models import Token
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from accounts.audit import AuditService, access_state
from accounts.models import AuditLog
from accounts.permissions import AccessManagementPermission
from .serializers import GroupSerializer, UserAdminSerializer, UserPasswordResetSerializer


PRIVILEGE_FLAGS = ("is_staff", "is_superuser")


def enforce_user_change_policy(actor, target, changes=None, deleting=False):
    """Stop privilege escalation through the user-management API.

    Only superusers may grant/revoke is_staff / is_superuser or touch superuser accounts, and nobody may delete
    or lock out their own account or drop their own superuser flag.
    """
    changes = changes or {}
    if target is not None and actor.pk == target.pk:
        if deleting:
            raise PermissionDenied("You cannot delete your own account.")
        if changes.get("is_active") is False:
            raise PermissionDenied("You cannot deactivate your own account.")
        if changes.get("is_superuser") is False and target.is_superuser:
            raise PermissionDenied("You cannot remove your own superuser status.")
    if actor.is_superuser:
        return
    if target is not None and target.is_superuser:
        raise PermissionDenied("Only a superuser can modify a superuser account.")
    for flag in PRIVILEGE_FLAGS:
        if flag in changes and bool(changes[flag]) != bool(getattr(target, flag, False)):
            raise PermissionDenied("Only a superuser can change staff or superuser status.")


class AccessAdminViewSet(viewsets.ModelViewSet):
    permission_classes = [AccessManagementPermission]

    def get_queryset(self):
        rows = super().get_queryset()
        if self.action in {'update', 'partial_update', 'destroy', 'reset_password'}:
            return rows.select_for_update()
        return rows

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        return super().update(request, *args, **kwargs)

    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        return super().destroy(request, *args, **kwargs)

    @transaction.atomic
    def perform_create(self, serializer):
        target = serializer.save()
        AuditService.log_access_change(self.request, target, 'create', None, serializer.validated_data)

    def perform_update(self, serializer):
        before = access_state(serializer.instance)
        target = serializer.save()
        AuditService.log_access_change(self.request, target, 'update', before, serializer.validated_data)

    def perform_destroy(self, instance):
        AuditService.log_access_change(self.request, instance, 'delete', access_state(instance))
        instance.delete()


class UserAdminViewSet(AccessAdminViewSet):
    serializer_class = UserAdminSerializer
    queryset = User.objects.prefetch_related('groups', 'user_permissions', 'user_auth_profile')

    # URLs use the non-sequential public UUID, never the auth_user primary key.
    lookup_field = "user_auth_profile__public_id"
    lookup_url_kwarg = "public_id"
    lookup_value_regex = "[0-9a-fA-F-]{36}"

    def get_permissions(self):
        if self.request.method in permissions.SAFE_METHODS and self.request.user.is_active:
            return [permissions.IsAuthenticated()]
        return super().get_permissions()

    def get_queryset(self):
        rows = super().get_queryset()
        user = self.request.user
        return rows if user.is_staff or user.is_superuser else rows.filter(pk=user.pk)

    def perform_create(self, serializer):
        enforce_user_change_policy(self.request.user, None, serializer.validated_data)
        super().perform_create(serializer)

    def perform_update(self, serializer):
        enforce_user_change_policy(self.request.user, serializer.instance, serializer.validated_data)
        super().perform_update(serializer)

    def perform_destroy(self, instance):
        enforce_user_change_policy(self.request.user, instance, deleting=True)
        super().perform_destroy(instance)

    @action(detail=True, methods=["post"], url_path="reset-password")
    @transaction.atomic
    def reset_password(self, request, public_id=None):
        """Admin sets a new password for another user; the user's API tokens are revoked."""
        target = self.get_object()
        actor = request.user
        if target.pk == actor.pk:
            return Response({"detail": "Use the change-password endpoint for your own account."}, status=status.HTTP_400_BAD_REQUEST)
        if target.is_superuser and not actor.is_superuser:
            raise PermissionDenied("Only a superuser can reset a superuser's password.")
        serializer = UserPasswordResetSerializer(data=request.data, context={"target": target})
        if not serializer.is_valid():
            AuditService.log_from_request(
                request,
                event_type=AuditLog.EventType.ACTIVITY,
                status=AuditLog.Status.FAILURE,
                user_email=target.email,
                admin_email=actor.email,
                failure_reason="password reset rejected by validation",
                metadata={"action": "password_reset"},
            )
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        target.set_password(serializer.validated_data["new_password"])
        target.save(update_fields=["password"])
        Token.objects.filter(user=target).delete()
        AuditService.log_from_request(
            request,
            event_type=AuditLog.EventType.ACTIVITY,
            status=AuditLog.Status.SUCCESS,
            user_email=target.email,
            admin_email=actor.email,
            metadata={"action": "password_reset"},
        )
        return Response({"message": "Password reset successfully."}, status=status.HTTP_200_OK)


class GroupAdminViewSet(AccessAdminViewSet):
    queryset = Group.objects.prefetch_related('permissions')
    serializer_class = GroupSerializer
