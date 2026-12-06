from django.contrib.auth.models import Permission
from rest_framework import serializers
from rest_framework.exceptions import APIException


class AccessUpdateConflict(APIException):
    status_code = 409
    default_detail = 'Access assignments changed. Reload and review the current assignments before saving.'


def expected_ids_field():
    return serializers.ListField(child=serializers.IntegerField(min_value=1), required=False, write_only=True)


def check_expected_ids(relation, expected):
    if expected is not None and set(relation.values_list('pk', flat=True)) != set(expected):
        raise AccessUpdateConflict()


class PermissionSerializer(serializers.ModelSerializer):
    app_label = serializers.CharField(source='content_type.app_label', read_only=True)
    model = serializers.CharField(source='content_type.model', read_only=True)

    class Meta:
        model = Permission
        fields = ['id', 'name', 'codename', 'app_label', 'model']


class GroupPermissionUpdateSerializer(serializers.Serializer):
    expected_permission_ids = expected_ids_field()
    permission_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        allow_empty=True,
        required=True,
        help_text='List of Permission IDs to set on the group (replaces existing group permissions).',
    )


class UserPermissionUpdateSerializer(serializers.Serializer):
    expected_permission_ids = expected_ids_field()
    permission_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        allow_empty=True,
        required=True,
        help_text='List of Permission IDs to set on the user (replaces existing user direct permissions).',
    )


class UserGroupUpdateSerializer(serializers.Serializer):
    expected_group_ids = expected_ids_field()
    group_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        allow_empty=True,
        required=True,
        help_text='List of Group IDs to set on the user (replaces existing user groups).',
    )

