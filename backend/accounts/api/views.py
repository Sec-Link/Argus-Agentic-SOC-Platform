from django.contrib.auth.models import Group, User
from django.db import transaction
from rest_framework import permissions, viewsets

from accounts.audit import AuditService, access_state
from accounts.permissions import AccessManagementPermission
from .serializers import GroupSerializer, UserAdminSerializer


class AccessAdminViewSet(viewsets.ModelViewSet):
    permission_classes = [AccessManagementPermission]

    def get_queryset(self):
        rows = super().get_queryset()
        if self.action in {'update', 'partial_update', 'destroy'}:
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

    def get_permissions(self):
        if self.request.method in permissions.SAFE_METHODS and self.request.user.is_active:
            return [permissions.IsAuthenticated()]
        return super().get_permissions()

    def get_queryset(self):
        rows = super().get_queryset()
        user = self.request.user
        return rows if user.is_staff or user.is_superuser else rows.filter(pk=user.pk)


class GroupAdminViewSet(AccessAdminViewSet):
    queryset = Group.objects.prefetch_related('permissions')
    serializer_class = GroupSerializer
