import re
from uuid import UUID

from django.db import migrations, transaction


UNKNOWN = "skill:unresolved"


def successful_read(event):
    return (isinstance(event, dict) and event.get("type") == "tool_result"
            and event.get("tool") == "read_skill" and event.get("success") is True
            and event.get("source") in ("internal", None))


def resolve_read(event, executions, configs):
    # skill_access on a server-recorded result is the identity of that read.
    # Permission sets on tool/model receipts may also contain earlier reads.
    content = event.get("content")
    header = content.split("\n", 1)[0][7:] if isinstance(content, str) and content.startswith("Skill: ") else None
    marker = event.get("skill_access")
    if marker is not None and marker != UNKNOWN:
        identity = re.fullmatch(r"skill:[1-9][0-9]*:(.+)", marker) if isinstance(marker, str) else None
        return marker if identity and header in (None, identity.group(1)) else None
    try:
        execution_id = UUID(str(event.get("execution_id")))
    except ValueError:
        return None
    execution = executions.filter(pk=execution_id).values("arguments", "start_time").first()
    if not execution or not isinstance(execution["arguments"], dict):
        return None
    name = execution["arguments"].get("skill_name")
    if not isinstance(name, str) or not name:
        return None
    if header is not None and header != name:
        return None
    # updated_at covers renames as well as other configuration edits. Creation
    # time alone cannot distinguish another configuration that once used name.
    pk = configs.filter(name=name, updated_at__lte=execution["start_time"]).values_list("pk", flat=True).first()
    return f"skill:{pk}:{name}" if pk is not None else None


def repair(apps, schema_editor):
    alias = schema_editor.connection.alias

    def rows(name):
        return apps.get_model("ai_assistant", name).objects.using(alias)

    configs = rows("SkillConfig")
    reads = rows("MCPToolExecution").filter(tool_name="read_skill", tool_source="internal", status="completed",
                                            end_time__isnull=False)
    conversations = rows("PageChatConversation").filter(required_permissions__icontains='"skill:unresolved"')
    for pk in conversations.values_list("pk", flat=True).iterator(chunk_size=100):
        with transaction.atomic(using=alias):
            chat = conversations.select_for_update().filter(pk=pk, active_request_id=None).first()
            if (not chat or not isinstance(chat.required_permissions, list) or UNKNOWN not in chat.required_permissions
                    or not all(isinstance(value, str) for value in chat.required_permissions)):
                continue
            turns = rows("PageChatTurn").filter(conversation_id=pk).order_by("sequence").only(
                "sequence", "status", "request_id", "events", "created_at"
            )
            executions = reads.filter(conversation_id=pk, actor_id=chat.owner_id, source="page_chat")
            resolved = set()
            repaired_read = False
            count = 0
            for count, turn in enumerate(turns.iterator(chunk_size=20), 1):
                if (count != turn.sequence or turn.status not in ("done", "stopped", "error") or not isinstance(turn.events, list)
                        or any(not isinstance(event, dict) for event in turn.events)):
                    break
                scoped = executions.filter(request_id=turn.request_id, start_time__gte=turn.created_at)
                for event in turn.events:
                    if successful_read(event):
                        if event.get("skill_access") in (None, UNKNOWN):
                            repaired_read = True
                        resolved.add(resolve_read(event, scoped, configs))
                if None in resolved:
                    break
            else:
                if count == chat.revision and repaired_read:
                    # Only the conversation gate changes. Receipts also protect
                    # inherited evidence and their UNKNOWN has no per-read origin.
                    permissions = set(chat.required_permissions) - {UNKNOWN}
                    conversations.filter(pk=pk).update(required_permissions=sorted(permissions | resolved))

    tickets = rows("TicketAIChatMessage").filter(role="assistant", created_by__isnull=False,
                                                 trace__icontains='"skill:unresolved"')
    for pk in tickets.values_list("pk", flat=True).iterator(chunk_size=100):
        with transaction.atomic(using=alias):
            message = tickets.select_for_update().filter(pk=pk).only("created_by_id", "created_at", "trace").first()
            if (not message or not isinstance(message.trace, list)
                    or any(not isinstance(event, dict) for event in message.trace)):
                continue
            # Ticket messages store the server-generated trace with execution UUIDs,
            # but no request or conversation FK. Require the same actor and a
            # completed internal chat read that predates the stored reply.
            executions = reads.filter(actor_id=message.created_by_id, conversation_id=None,
                                      source__in=("ticket_chat", "internal"), end_time__lte=message.created_at)
            changed = False
            for event in message.trace:
                if successful_read(event) and event.get("skill_access") == UNKNOWN:
                    marker = resolve_read(event, executions, configs)
                    if marker:
                        event["skill_access"] = marker
                        changed = True
            if changed:
                tickets.filter(pk=pk).update(trace=message.trace)


class Migration(migrations.Migration):
    atomic = False
    dependencies = [("ai_assistant", "0024_merge_skill_history_and_investigation")]
    operations = [migrations.RunPython(repair, migrations.RunPython.noop)]
