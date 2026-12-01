from django.contrib import admin
from django.contrib.admin.models import ADDITION, CHANGE, DELETION, LogEntry
from django.contrib.auth.admin import GroupAdmin, UserAdmin
from django.contrib.auth.models import Group, User
from django.contrib.contenttypes.models import ContentType
from rest_framework.authtoken.admin import TokenAdmin
from rest_framework.authtoken.models import TokenProxy


class SuperuserWritesMixin:
    def has_add_permission(self, request):
        return request.user.is_active and request.user.is_superuser

    def has_change_permission(self, request, obj=None):
        return request.user.is_active and request.user.is_superuser

    def has_delete_permission(self, request, obj=None):
        return request.user.is_active and request.user.is_superuser


admin.site.unregister([User, Group, TokenProxy])


@admin.register(User)
class AccessUserAdmin(SuperuserWritesMixin, UserAdmin):
    pass


@admin.register(Group)
class AccessGroupAdmin(SuperuserWritesMixin, GroupAdmin):
    pass


@admin.register(TokenProxy)
class AccessTokenAdmin(SuperuserWritesMixin, TokenAdmin):
    def has_view_permission(self, request, obj=None):
        # The token changelist displays usable credentials.
        return request.user.is_active and request.user.is_superuser

    def _log_token_action(self, request, obj, action):
        # Django normally stores str(obj) in admin history, which is the token key.
        return LogEntry.objects.create(
            user_id=request.user.pk, content_type=ContentType.objects.get_for_model(obj, for_concrete_model=False),
            object_id=str(obj.user_id), object_repr=f"Token for user {obj.user_id}", action_flag=action,
        )

    def log_addition(self, request, obj, message):
        return self._log_token_action(request, obj, ADDITION)

    def log_change(self, request, obj, message):
        return self._log_token_action(request, obj, CHANGE)

    def log_deletions(self, request, queryset):
        return [self._log_token_action(request, obj, DELETION) for obj in queryset]
