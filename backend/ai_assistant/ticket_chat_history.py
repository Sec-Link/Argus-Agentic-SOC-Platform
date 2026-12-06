"""Visibility and replay for an owner's legacy ticket chat."""
from collections import Counter

from django.db.models import Q
from django.utils import timezone

from .conversation_history import event_permissions, has_history_permissions, require_history_permissions
from .skill_evidence import INVALID_SKILL, UNKNOWN_SKILL, trace_skill_permissions


# Private provenance written by the ticket endpoint, stripped from outgoing traces.
_CONTEXT_EVENT = "ticket_chat_history_context"


def _is_context(event):
    return isinstance(event, dict) and event.get("type") == _CONTEXT_EVENT


def public_ticket_trace(trace):
    return [event for event in trace if not _is_context(event)] if isinstance(trace, list) else []


def saved_ticket_trace(trace, *, clean_context, inherited):
    events = public_ticket_trace(trace)
    # An in-flight answer can outlast a clear of its source rows. Preserve
    # its inherited restrictions on the saved answer itself.
    clean = clean_context and UNKNOWN_SKILL not in inherited and UNKNOWN_SKILL not in trace_skill_permissions(events)
    if clean or inherited:
        return [{"type": _CONTEXT_EVENT, "clean": clean, "permissions": sorted(inherited)}, *events]
    return events


def _ticket_trace_permissions(trace):
    if not isinstance(trace, list):
        return set()
    events = [event for event in trace if isinstance(event, dict) and isinstance(event.get("tool"), str)]
    required = trace_skill_permissions(events)
    if trace and _is_context(trace[0]):
        inherited = trace[0].get("permissions")
        if isinstance(inherited, list) and all(isinstance(value, str) for value in inherited):
            required.update(inherited)
        else:
            required.add(INVALID_SKILL)
        if trace[0].get("clean") is True and UNKNOWN_SKILL in required:
            required.add(INVALID_SKILL)
    failed = {
        (event["tool"], event["execution_id"]) for event in events
        if event.get("type") == "tool_result" and event.get("success") is False
        and isinstance(event.get("execution_id"), str)
    }
    for event in events:
        if event.get("type") == "tool_result" and event.get("success") is False:
            continue
        # Retain the protection on old attempts for which no outcome was recorded.
        execution_id = event.get("execution_id")
        if (event.get("type") == "tool_call" and isinstance(execution_id, str)
                and (event["tool"], execution_id) in failed):
            continue
        required.update(event_permissions({"tool": event["tool"]}))
    return required


def visible_ticket_history(actor, rows):
    rows = rows.filter(created_at__lte=timezone.now())
    traces = rows.exclude(trace=[]).order_by("created_at").values_list("created_at", "trace")
    required = set()
    first_unknown = None
    for when, trace in traces.iterator(chunk_size=200):
        permissions = _ticket_trace_permissions(trace)
        required.update(permissions)
        if first_unknown is None and UNKNOWN_SKILL in permissions:
            first_unknown = when

    redacted = first_unknown is not None and not has_history_permissions(actor, {UNKNOWN_SKILL})
    if redacted:
        # An unmarked answer after an ambiguous read can repeat its contents.
        required.remove(UNKNOWN_SKILL)
        rows = rows.filter(Q(created_at__lt=first_unknown) | Q(trace__0__type=_CONTEXT_EVENT, trace__0__clean=True))
    require_history_permissions(actor, required)
    return rows, required, redacted


def verified_ticket_replay(visible, requested, normalize):
    # Match the requested role and text to visible stored messages. A stale
    # browser can still submit messages after a clear or a permission change.
    wanted = Counter((msg["role"], msg["content"]) for msg in requested if isinstance(msg["content"], str))
    if not wanted:
        return []
    replay = []
    for role, text in visible.order_by("-created_at", "-pk").values_list("role", "content").iterator(chunk_size=200):
        key = role, normalize(text)
        if key in wanted:
            replay.append({"role": role, "content": key[1]})
            wanted[key] -= 1
            if not wanted[key]:
                del wanted[key]
            if not wanted:
                break
    return list(reversed(replay))
