"""Resource permissions shared by internal tool entry points."""

from ai_assistant.builtin_access import BUILTIN_RESOURCE_PERMISSIONS, require_builtin_access
from ai_assistant.models import SkillConfig
from ai_assistant.tool_access import allowed_tools


def _check_internal(user, name, arguments):
    require_builtin_access(user, name)
    required = set()
    if resource_permission := BUILTIN_RESOURCE_PERMISSIONS.get(name):
        required.add(resource_permission)
    if arguments.get("ticket_number"):
        required.add("tickets.view_eventticket")
    if name in {"list_knowledge_risk_types", "search_knowledge_base"}:
        required.add("ai_assistant.view_knowledgebaseitem")
    if not all(user.has_perm(perm) for perm in required):
        raise PermissionError("Your account does not have permission to read this resource.")
    if name == "read_skill" and not allowed_tools(SkillConfig.objects.all(), user).filter(
        name=arguments.get("skill_name"),
    ).exists():
        raise PermissionError("This skill is unavailable to your account.")
