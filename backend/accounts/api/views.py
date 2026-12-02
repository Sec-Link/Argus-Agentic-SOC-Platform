from django.contrib.auth.models import User, Group
from rest_framework import viewsets, permissions, status
from rest_framework.authtoken.models import Token
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from accounts.audit import AuditService
from accounts.models import AuditLog
from .serializers import UserAdminSerializer, UserPasswordResetSerializer, GroupSerializer

PRIVILEGE_FLAGS = ("is_staff", "is_superuser")


def _is_admin(user) -> bool:
    return bool(user.is_staff or user.is_superuser)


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


class UserAdminViewSet(viewsets.ModelViewSet):
    serializer_class = UserAdminSerializer
    permission_classes = [permissions.IsAuthenticated]
    # URLs use the non-sequential public UUID, never the auth_user primary key.
    lookup_field = "user_auth_profile__public_id"
    lookup_url_kwarg = "public_id"
    lookup_value_regex = "[0-9a-fA-F-]{36}"

    def get_queryset(self):
        user = self.request.user
        # Staff/superusers see all users; standard users see only themselves
        qs = User.objects.select_related("user_auth_profile").prefetch_related("groups", "user_permissions")
        if user.is_staff or user.is_superuser:
            return qs.all()
        return qs.filter(pk=user.pk)

    def get_object(self):
        obj = super().get_object()
        user = self.request.user
        # Object-level: non-staff may only access their own profile
        if not _is_admin(user) and obj.pk != user.pk:
            raise PermissionDenied()
        return obj

    def _require_admin(self, request):
        if not _is_admin(request.user):
            raise PermissionDenied()

    def create(self, request, *args, **kwargs):
        self._require_admin(request)
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        enforce_user_change_policy(self.request.user, None, serializer.validated_data)
        serializer.save()

    def update(self, request, *args, **kwargs):
        self._require_admin(request)
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        self._require_admin(request)
        return super().partial_update(request, *args, **kwargs)

    def perform_update(self, serializer):
        enforce_user_change_policy(self.request.user, serializer.instance, serializer.validated_data)
        serializer.save()

    def destroy(self, request, *args, **kwargs):
        self._require_admin(request)
        return super().destroy(request, *args, **kwargs)

    def perform_destroy(self, instance):
        enforce_user_change_policy(self.request.user, instance, deleting=True)
        instance.delete()

    @action(detail=True, methods=["post"], url_path="reset-password")
    def reset_password(self, request, public_id=None):
        """Admin sets a new password for another user; the user's API tokens are revoked."""
        self._require_admin(request)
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


class GroupAdminViewSet(viewsets.ModelViewSet):
    queryset = Group.objects.all().prefetch_related('permissions')
    serializer_class = GroupSerializer
    permission_classes = [permissions.IsAdminUser]
