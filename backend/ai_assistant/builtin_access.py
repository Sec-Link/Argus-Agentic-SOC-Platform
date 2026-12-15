"""Use roles and resource permissions for Argus's built-in MCP tools."""

from django.db import transaction
from rest_framework import serializers, viewsets
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from accounts.audit import AuditService, request_ip, request_user_agent
from accounts.models import AuditLog
from accounts.permissions import DenyReadonlyUser, RbacModelPermissions
from .models import BuiltinMCPToolAccess
from .tool_access import AssignedRolesSerializer, role_scoped


BUILTIN_RESOURCE_PERMISSIONS = {
    "ticket_context": "tickets.view_eventticket",
    "ticket_search_similar_cases": "tickets.view_eventticket",
    "cmdb_asset_lookup": "cmdb.view_asset",
    "observables_extract": None,
}


def usable_builtin_names(user):
    readable = [name for name, perm in BUILTIN_RESOURCE_PERMISSIONS.items() if not perm or user.has_perm(perm)]
    return set(role_scoped(BuiltinMCPToolAccess.objects.filter(name__in=readable), user).values_list("name", flat=True))


def require_builtin_access(user, name):
    if name in BUILTIN_RESOURCE_PERMISSIONS and not role_scoped(BuiltinMCPToolAccess.objects.filter(pk=name), user).exists():
        raise PermissionError("Your account cannot use this built-in MCP tool.")


class BuiltinAccessSerializer(AssignedRolesSerializer):
    class Meta:
        model = BuiltinMCPToolAccess
        fields = ("name", "use_group_ids", "use_roles")
        read_only_fields = ("name",)


class BuiltinAccessViewSet(viewsets.GenericViewSet):
    queryset = BuiltinMCPToolAccess.objects.filter(name__in=BUILTIN_RESOURCE_PERMISSIONS)
    serializer_class = BuiltinAccessSerializer
    permission_classes = (IsAuthenticated, DenyReadonlyUser, RbacModelPermissions)
    lookup_field = "name"

    def list(self, request):
        from .mcp_protocol_views import _tool_defs

        descriptions = {tool["name"]: tool["description"] for tool in _tool_defs()}
        rows = self.get_queryset().order_by("name").prefetch_related("use_groups")
        data = [dict(row, description=descriptions[row["name"]]) for row in self.get_serializer(rows, many=True).data]
        return Response(data, headers={"Cache-Control": "private, no-store"})

    def get_queryset(self):
        rows = super().get_queryset()
        return rows.select_for_update() if self.action == "partial_update" else rows

    @transaction.atomic
    def partial_update(self, request, name=None):
        if not isinstance(request.data, dict) or set(request.data) != {"use_group_ids"}:
            raise serializers.ValidationError({"use_group_ids": "Supply the allowed group IDs."})
        row = self.get_object()
        serializer = self.get_serializer(row, data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        AuditService.log_event(
            event_type=AuditLog.EventType.ACTIVITY, status=AuditLog.Status.SUCCESS,
            action_type=AuditLog.ActionType.FEATURE_EXEC, user_email=request.user.email, ip_address=request_ip(request),
            user_agent=request_user_agent(request), path=request.path, method=request.method,
            metadata={"resource": "builtin_mcp_tool_access", "action": "update", "name": row.pk,
                      "actor_id": request.user.pk, "use_group_ids": list(row.use_groups.values_list("pk", flat=True))},
        )
        return Response(serializer.data, headers={"Cache-Control": "private, no-store"})
