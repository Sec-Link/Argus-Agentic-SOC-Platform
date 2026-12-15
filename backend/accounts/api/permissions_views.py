from django.contrib.auth.models import Group, Permission, User
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.audit import AuditService, access_state
from accounts.permissions import AccessManagementPermission

from .permissions_serializers import (
    GroupPermissionUpdateSerializer,
    PermissionSerializer,
    UserGroupUpdateSerializer,
    UserPermissionUpdateSerializer,
    check_expected_ids,
)


COMMON_APP_LABELS = {
    'ai_assistant',
    'tickets',
    'accounts',
    'integrations',
    'alerts',
    'cmdb',
    # Legacy "datasource" permissions are intentionally hidden from the
    # common RBAC matrix; Integrations is the current data-pipeline domain.
    'orchestrator',
    'correlation',
    'users',
}


def _guard_superuser_target(request, user):
    if user.is_superuser and not request.user.is_superuser:
        raise PermissionDenied('Only a superuser can modify a superuser account.')


class PermissionListAPIView(APIView):
    """List Django auth permissions. Supports filtering by app labels."""

    permission_classes = [AccessManagementPermission]

    def get(self, request):
        app_labels_param = request.query_params.get('app_labels')
        common_only = request.query_params.get('common_only')

        qs = Permission.objects.select_related('content_type').all()

        if app_labels_param:
            labels = [x.strip() for x in app_labels_param.split(',') if x.strip()]
            if labels:
                qs = qs.filter(content_type__app_label__in=labels)

        if common_only and str(common_only).lower() in {'1', 'true', 'yes'}:
            qs = qs.filter(content_type__app_label__in=COMMON_APP_LABELS)

        qs = qs.order_by('content_type__app_label', 'codename')
        return Response(PermissionSerializer(qs, many=True).data)


class GroupPermissionsAPIView(APIView):
    """Get or set permissions for a Django Group."""

    permission_classes = [AccessManagementPermission]

    def get(self, request, group_id: int):
        group = get_object_or_404(Group.objects.prefetch_related('permissions__content_type'), pk=group_id)
        perms = group.permissions.all().order_by('content_type__app_label', 'codename')
        return Response(
            {
                'group_id': group.id,
                'group_name': group.name,
                'permission_ids': list(perms.values_list('id', flat=True)),
                'permissions': PermissionSerializer(perms, many=True).data,
            }
        )

    @transaction.atomic
    def put(self, request, group_id: int):
        group = get_object_or_404(Group.objects.select_for_update(), pk=group_id)
        serializer = GroupPermissionUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        perm_ids = serializer.validated_data['permission_ids']
        perms = Permission.objects.filter(id__in=perm_ids)

        found_ids = set(perms.values_list('id', flat=True))
        missing = sorted(set(perm_ids) - found_ids)
        if missing:
            return Response(
                {'detail': 'Some permission_ids do not exist.', 'missing_permission_ids': missing},
                status=status.HTTP_400_BAD_REQUEST,
            )

        check_expected_ids(group.permissions, serializer.validated_data.get('expected_permission_ids'))
        before = access_state(group)
        group.permissions.set(perms)
        AuditService.log_access_change(request, group, 'update', before, ['permissions'])
        return Response({'detail': 'Group permissions updated.', 'group_id': group.id})


class UserPermissionsAPIView(APIView):
    """Get or set direct permissions for a Django User."""

    permission_classes = [AccessManagementPermission]

    def get(self, request, public_id):
        user = get_object_or_404(User.objects.prefetch_related('user_permissions__content_type'), user_auth_profile__public_id=public_id)
        perms = user.user_permissions.all().order_by('content_type__app_label', 'codename')
        return Response(
            {
                'user_id': user.id,
                'public_id': str(public_id),
                'username': user.username,
                'permission_ids': list(perms.values_list('id', flat=True)),
                'permissions': PermissionSerializer(perms, many=True).data,
            }
        )

    @transaction.atomic
    def put(self, request, public_id):
        user = get_object_or_404(User.objects.select_for_update(), user_auth_profile__public_id=public_id)
        _guard_superuser_target(request, user)
        serializer = UserPermissionUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        perm_ids = serializer.validated_data['permission_ids']
        perms = Permission.objects.filter(id__in=perm_ids)

        found_ids = set(perms.values_list('id', flat=True))
        missing = sorted(set(perm_ids) - found_ids)
        if missing:
            return Response(
                {'detail': 'Some permission_ids do not exist.', 'missing_permission_ids': missing},
                status=status.HTTP_400_BAD_REQUEST,
            )

        check_expected_ids(user.user_permissions, serializer.validated_data.get('expected_permission_ids'))
        before = access_state(user)
        user.user_permissions.set(perms)
        AuditService.log_access_change(request, user, 'update', before, ['user_permissions'])
        return Response({'detail': 'User direct permissions updated.', 'user_id': user.id})


class UserGroupsAPIView(APIView):
    """Get or set group membership for a Django User."""

    permission_classes = [AccessManagementPermission]

    def get(self, request, public_id):
        user = get_object_or_404(User.objects.prefetch_related('groups'), user_auth_profile__public_id=public_id)
        groups = user.groups.all().order_by('name')
        return Response(
            {
                'user_id': user.id,
                'public_id': str(public_id),
                'username': user.username,
                'group_ids': list(groups.values_list('id', flat=True)),
                'groups': [{'id': g.id, 'name': g.name} for g in groups],
            }
        )

    @transaction.atomic
    def put(self, request, public_id):
        user = get_object_or_404(User.objects.select_for_update(), user_auth_profile__public_id=public_id)
        _guard_superuser_target(request, user)
        serializer = UserGroupUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        group_ids = serializer.validated_data['group_ids']
        groups = Group.objects.filter(id__in=group_ids)

        found_ids = set(groups.values_list('id', flat=True))
        missing = sorted(set(group_ids) - found_ids)
        if missing:
            return Response(
                {'detail': 'Some group_ids do not exist.', 'missing_group_ids': missing},
                status=status.HTTP_400_BAD_REQUEST,
            )

        check_expected_ids(user.groups, serializer.validated_data.get('expected_group_ids'))
        before = access_state(user)
        user.groups.set(groups)
        AuditService.log_access_change(request, user, 'update', before, ['groups'])
        return Response({'detail': 'User groups updated.', 'user_id': user.id})
