from rest_framework import serializers
from django.contrib.auth.models import User, Group, Permission
from django.contrib.auth.password_validation import validate_password
from accounts.models import UserAuthProfile
from .permissions_serializers import check_expected_ids, expected_ids_field


class UserAdminSerializer(serializers.ModelSerializer):
    # Allow setting groups by ID in admin API
    groups = serializers.PrimaryKeyRelatedField(many=True, queryset=Group.objects.all())
    expected_group_ids = expected_ids_field()
    is_readonly = serializers.SerializerMethodField()
    auth_method = serializers.SerializerMethodField()
    public_id = serializers.UUIDField(source='user_auth_profile.public_id', read_only=True)

    class Meta:
        model = User
        fields = (
            'id', 'public_id', 'username', 'email', 'first_name', 'last_name',
            'is_active', 'is_staff', 'is_superuser', 'date_joined', 'groups', 'expected_group_ids',
            'is_readonly', 'auth_method',
        )
        read_only_fields = ('date_joined',)

    def validate(self, attrs):
        expected = attrs.pop('expected_group_ids', None)
        if self.instance is not None:
            check_expected_ids(self.instance.groups, expected)
        return attrs

    def get_is_readonly(self, obj: User) -> bool:
        profile = getattr(obj, "user_auth_profile", None)
        return bool(profile and profile.is_readonly)

    def get_auth_method(self, obj: User) -> str:
        profile = getattr(obj, "user_auth_profile", None)
        if profile is None:
            return UserAuthProfile.AuthMethod.PASSWORD
        return profile.auth_method


class UserPasswordResetSerializer(serializers.Serializer):
    """Admin sets a new password for another user (context['target'])."""

    new_password = serializers.CharField(write_only=True)
    confirm_password = serializers.CharField(write_only=True)

    def validate_new_password(self, value):
        validate_password(value, user=self.context.get('target'))
        return value

    def validate(self, data):
        if data['new_password'] != data['confirm_password']:
            raise serializers.ValidationError({'confirm_password': 'Passwords do not match.'})
        return data


class GroupSerializer(serializers.ModelSerializer):
    permissions = serializers.PrimaryKeyRelatedField(many=True, queryset=Permission.objects.all())
    expected_permission_ids = expected_ids_field()

    class Meta:
        model = Group
        fields = ('id', 'name', 'permissions', 'expected_permission_ids')

    def validate(self, attrs):
        expected = attrs.pop('expected_permission_ids', None)
        if self.instance is not None:
            check_expected_ids(self.instance.permissions, expected)
        return attrs
