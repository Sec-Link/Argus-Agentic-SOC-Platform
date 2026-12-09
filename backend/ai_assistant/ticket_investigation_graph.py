"""Durable Planner-to-Worker ticket investigation workflow.

This is the session-level LangGraph.  Individual role turns still use the
existing LangChain chat agent, model selection, tool policy, approvals, and
audit recording.  The database remains the source of truth so a transcript is
available even if the in-process graph runner stops.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from threading import Lock
from typing import Any, TypedDict
import json

from django.contrib.auth import get_user_model
from django.db import close_old_connections, transaction
from langchain_core.tools import StructuredTool, ToolException
from langgraph.graph import END, START, StateGraph
from jsonschema import validate, ValidationError

from .chat_errors import safe_chat_error
from .model_client import ModelCallError
from .models import TicketInvestigationGoal, TicketInvestigationMessage, TicketInvestigationRun
from .ticket_investigation_agent import run_investigation_turn
from .ticket_investigation_runtime import event, record_trace
from .ticket_investigation_report import inspect_markdown, report_format
from .ticket_investigation_contracts import (
    planner_contract_tools, worker_settlement_tools, pending_results, evidence_fingerprint,
    findings, PLAN_ROW,
)


class InvestigationState(TypedDict, total=False):
    session_id: str
    planner_id: str
    actor_id: int
    initial_message: str
    overrides: dict[str, Any]
    model_guard: Any
    phase: str
    current_worker_id: str | None


# The graph is an ordered Planner → Worker → Planner loop, so it uses one
# process-local runner rather than treating every delegated direction as a
# parallel job. Worker count is not capped by this executor.
_EXECUTOR = ThreadPoolExecutor(max_workers=1, thread_name_prefix="ticket-investigation-graph")
_IN_FLIGHT: set[str] = set()
_IN_FLIGHT_LOCK = Lock()


def _is_active(run: TicketInvestigationRun) -> bool:
    return run.status not in {"paused", "cancelled"}


def _record_failure(run: TicketInvestigationRun, actor, exc: Exception) -> None:
    if run.status == "cancelled":
        return
    diagnostic = safe_chat_error(exc)
    TicketInvestigationMessage.objects.create(
        session=run.session,
        run=run,
        created_by=actor,
        role="system",
        content=diagnostic["message"],
    )
    run.status = "failed"
    run.save(update_fields=["status", "updated_at"])
    event(session=run.session, run=run, event_type="role_failed", title=f"{run.title} failed", content=diagnostic["message"])


def _validate_worker_round(workers: list[TicketInvestigationRun], requested_round: int) -> None:
    """Only queue a round before it starts, or advance after the last round settles."""
    active_statuses = {"open", "running", "paused", "failed"}
    active = [row for row in workers if row.status in active_statuses]
    planned = [
        (row, (row.synthesis or {}).get("plan", {}).get("round_number"))
        for row in workers
        if not (row.status == "cancelled" and not row.result)
    ]
    numbered = [(row, number) for row, number in planned if isinstance(number, int) and number > 0]
    latest_round = max((number for _, number in numbered), default=0)
    if active:
        active_rounds = {
            (row.synthesis or {}).get("plan", {}).get("round_number")
            for row in active
        }
        if len(active_rounds) != 1 or next(iter(active_rounds)) != latest_round:
            raise ToolException("Existing queued or running Workers span rounds; finish or cancel the earlier round before creating more work.")
        if requested_round != latest_round:
            raise ToolException(f"Round {latest_round} is still active. Do not create Round {requested_round} until all its Workers settle and Planner consumes their results.")
        if any(row.status != "open" for row, number in numbered if number == latest_round):
            raise ToolException(f"Round {latest_round} has started. Finish its queued Workers before creating more tasks.")
    elif requested_round != latest_round + 1:
        raise ToolException(f"The next Worker round must be Round {latest_round + 1}.")


def _planner_tools(planner: TicketInvestigationRun, actor) -> list[StructuredTool]:
    """Return durable goal and intent mutations available only to the Planner."""

    def create_worker_task(title: str, objective: str, question_key: str, source_key: str, method_key: str, plan: dict | None = None) -> dict[str, str]:
        clean_title = str(title or "").strip()
        clean_objective = str(objective or "").strip()
        if not 1 <= len(clean_title) <= 180:
            raise ToolException("Worker title must contain 1-180 characters.")
        if not 1 <= len(clean_objective) <= 4000:
            raise ToolException("Worker objective must contain 1-4000 characters.")
        if plan is None:
            raise ToolException("Supply an investigation plan row with the current round_number.")
        try:
            validate(plan, PLAN_ROW)
        except ValidationError:
            raise ToolException("Supply a valid investigation plan row.") from None

        with transaction.atomic():
            current = TicketInvestigationRun.objects.select_related("session").select_for_update().get(id=planner.id)
            if current.status in {"paused", "cancelled"}:
                raise ToolException("The Planner is paused or cancelled; it cannot create new Worker tasks.")
            if pending_results(current.session):
                raise ToolException("Consume pending Worker results before creating new work.")
            assignment = {key: " ".join(value.casefold().split()) for key, value in {
                "question_key": question_key, "source_key": source_key, "method_key": method_key,
            }.items()}
            if any(not value or len(value) > 240 for value in assignment.values()):
                raise ToolException("Question, source and method keys must be nonempty and at most 240 characters.")
            existing_workers = list(current.session.runs.filter(role="worker").order_by("created_at", "id"))
            for existing in existing_workers:
                if existing.synthesis.get("withdrawn_reason") == "premature_round":
                    continue
                if existing.synthesis.get("assignment") == assignment:
                    raise ToolException(f"This question/source/method already has Worker {existing.id}. Read its result; change the source or method only for a material reason.")
            _validate_worker_round(existing_workers, plan["round_number"])
            worker = TicketInvestigationRun.objects.create(
                session=current.session,
                parent=current,
                created_by=actor,
                role="worker",
                title=clean_title,
                objective=clean_objective,
                synthesis={"assignment": assignment, **({"plan": plan} if plan is not None else {})},
            )
            event(session=current.session, run=current, event_type="intent_created", title=f"Worker task created: {clean_title}",
                  content=clean_objective, payload={"worker_id": str(worker.id), **({"plan": plan} if plan is not None else {})})
        return {
            "worker_id": str(worker.id),
            "status": worker.status,
            "message": "Worker task was added to this investigation session's queue.",
        }

    worker_tool = StructuredTool(
        name="create_worker_task",
        description=(
            "Create one durable Worker task for a distinct investigation direction. "
            "The scheduler will run queued tasks one at a time and return each Worker result to Planner. "
            "Use a title and an objective that names the evidence target, scope, and completion condition. "
            "For a previously attempted direction, explain in the plan what specifically changed and how it addresses the prior blocker."
        ),
        args_schema={
            "type": "object",
            "properties": {
                "title": {"type": "string", "minLength": 1, "maxLength": 180},
                "objective": {"type": "string", "minLength": 1, "maxLength": 4000},
                "question_key": {"type": "string", "minLength": 1, "maxLength": 240},
                "source_key": {"type": "string", "minLength": 1, "maxLength": 240},
                "method_key": {"type": "string", "minLength": 1, "maxLength": 240},
                "plan": PLAN_ROW,
            },
            "required": ["title", "objective", "question_key", "source_key", "method_key"],
            "additionalProperties": False,
        },
        func=create_worker_task,
        metadata={"source": "internal", "tool_name": "create_worker_task"},
        handle_tool_error=True,
    )

    def define_goal(title: str, acceptance_criteria: str) -> dict[str, str]:
        clean_title = str(title or "").strip()
        clean_criteria = str(acceptance_criteria or "").strip()
        if not 1 <= len(clean_title) <= 500 or not len(clean_criteria) <= 4000:
            raise ToolException("Goal title must contain 1-500 characters and acceptance criteria at most 4000 characters.")
        with transaction.atomic():
            current = TicketInvestigationRun.objects.select_related("session").select_for_update().get(id=planner.id)
            if current.status in {"paused", "cancelled"}:
                raise ToolException("The Planner is paused or cancelled; it cannot define goals.")
            goal = TicketInvestigationGoal.objects.create(session=current.session, created_by=actor, title=clean_title, acceptance_criteria=clean_criteria)
            event(session=current.session, run=current, event_type="goal_defined", title=f"Goal defined: {clean_title}",
                  content=clean_criteria, payload={"goal_id": str(goal.id)})
        return {"goal_id": str(goal.id), "status": goal.status, "message": "Goal and acceptance criteria were saved."}

    goal_tool = StructuredTool(
        name="define_investigation_goal",
        description="Save one user-relevant investigation goal and its concrete acceptance criteria. Goals are durable planning records, not evidence or completed work.",
        args_schema={"type": "object", "properties": {
            "title": {"type": "string", "minLength": 1, "maxLength": 500},
            "acceptance_criteria": {"type": "string", "maxLength": 4000},
        }, "required": ["title", "acceptance_criteria"], "additionalProperties": False},
        func=define_goal, metadata={"source": "internal", "tool_name": "define_investigation_goal"}, handle_tool_error=True,
    )
    return [goal_tool, worker_tool, *planner_contract_tools(planner, actor)]


def _planner(state: InvestigationState) -> dict[str, Any]:
    close_old_connections()
    try:
        planner = TicketInvestigationRun.objects.select_related("session__ticket").get(
            id=state["planner_id"], session_id=state["session_id"], role="planner",
        )
        actor = get_user_model().objects.get(pk=state["actor_id"])
        if not _is_active(planner):
            return {"phase": "halt"}

        handoff = state.get("phase") == "worker_handoff"
        message = state["initial_message"]
        if handoff:
            worker = TicketInvestigationRun.objects.filter(id=state.get("current_worker_id"), session=planner.session).first()
            worker_title = worker.title if worker else "the latest Worker"
            message = (
                f"Worker {worker.id if worker else ''} ({worker_title}) returned a saved result. "
                f"Actual result: {json.dumps(worker.result if worker else {}, ensure_ascii=False)}. "
                "Apply the source project's Result → Feedback → Plan loop. Consume it with synthesize_worker_result, "
                "preserving supported findings and the limits of each claim. Reassess the remaining material questions "
                "and useful permitted methods from the actual saved observations."
            )
            TicketInvestigationMessage.objects.create(
                session=planner.session,
                run=planner,
                created_by=actor,
                role="system",
                content=f"Worker handoff received from {worker_title}.",
            )

        planner.status = "running"
        planner.result = {}
        planner.save(update_fields=["status", "result", "updated_at"])
        event(session=planner.session, run=planner, event_type="planner_started", title="Planner pass started", content=message)
        planner_tools = _planner_tools(planner, actor)
        result = run_investigation_turn(
            run=planner,
            actor=actor,
            message=message,
            overrides=state["overrides"],
            model_guard=state.get("model_guard"),
            extra_tools=planner_tools,
        )
        planner.refresh_from_db()
        if not _is_active(planner):
            return {"phase": "halt"}
        assistant_message = TicketInvestigationMessage.objects.create(
            session=planner.session,
            run=planner,
            created_by=actor,
            role="assistant",
            content=str(result.get("response") or "No response was returned."),
            trace=result.get("trace") or [],
        )
        record_trace(session=planner.session, run=planner, message=assistant_message, trace=result.get("trace"))
        if any(item.get("type") == "max_iterations" for item in result.get("trace") or []):
            raise ModelCallError("Planner reached the configured model round limit", code="iteration_limit")
        planner.refresh_from_db()
        if not _is_active(planner):
            return {"phase": "halt"}
        if not pending_results(planner.session) and not planner.result.get("action") and planner.session.runs.filter(role="worker", status="open").exists():
            decision_tool = next(item for item in planner_tools if item.name == "decide_investigation_next_step")
            decision_tool.invoke({
                "action": "continue_investigation",
                "reason": "Continue the already queued Worker tasks in the current round before planning another round.",
                "required_material": "",
            })
            planner.refresh_from_db()
        if pending_results(planner.session) or not planner.result.get("action"):
            raise ModelCallError("Planner did not complete the required result review and decision", code="planner_contract_incomplete")
        if planner.result["action"] == "continue_investigation" and not planner.session.runs.filter(role="worker", status="open").exists():
            raise RuntimeError("Planner chose to continue but queued no distinct work.")
        planner.status = "completed"
        planner.save(update_fields=["status", "updated_at"])
        return {"phase": "report" if planner.result["action"] == "final_report" else "schedule"}
    except Exception as exc:
        try:
            planner = TicketInvestigationRun.objects.get(id=state["planner_id"])
            actor = get_user_model().objects.get(pk=state["actor_id"])
            _record_failure(planner, actor, exc)
        except TicketInvestigationRun.DoesNotExist:
            pass
        return {"phase": "halt"}
    finally:
        close_old_connections()


def _next_worker(state: InvestigationState) -> dict[str, Any]:
    close_old_connections()
    try:
        with transaction.atomic():
            planner = TicketInvestigationRun.objects.select_related("session").select_for_update().get(
                id=state["planner_id"], session_id=state["session_id"], role="planner",
            )
            if not _is_active(planner):
                return {"phase": "halt", "current_worker_id": None}
            worker = (
                TicketInvestigationRun.objects.select_for_update()
                .filter(session=planner.session, parent=planner, role="worker", status="open")
                .order_by("created_at", "id")
                .first()
            )
            if worker is None:
                return {"phase": "done", "current_worker_id": None}
            worker.status = "running"
            worker.save(update_fields=["status", "updated_at"])
            event(session=planner.session, run=worker, event_type="intent_started", title=f"Worker started: {worker.title}", content=worker.objective)
            return {"phase": "worker", "current_worker_id": str(worker.id)}
    except TicketInvestigationRun.DoesNotExist:
        return {"phase": "halt", "current_worker_id": None}
    finally:
        close_old_connections()


def _settle_worker(worker, actor, state, evidence_message, previous_attempt=None):
    receipts = list(worker.session.tool_receipts.filter(message=evidence_message).values("id", "tool_name", "status"))
    instruction = (
        "Save the evidence assessment with resolve_worker_result using exact saved receipt IDs. "
        "Preserve supported facts, alternatives, and material gaps. Use answered with remaining=\"\" only when "
        "this assigned question has been answered. Use blocked for an unresolved question with a real "
        "source or execution dependency, and exhausted only when execution reached its budget. "
        "Read the existing evidence with read_investigation_receipt. Return only after the tool confirms it saved the result. "
        f"\nReceipts from the evidence turn: {json.dumps(receipts, default=str)}"
    )
    for _ in range(2):
        message = instruction
        if previous_attempt is not None:
            rejection = next((item.get("content", "") for item in reversed(previous_attempt.trace or [])
                              if item.get("type") == "tool_result" and item.get("tool") == "resolve_worker_result"
                              and not item.get("success")), "No valid resolve_worker_result submission was saved.")
            message += ("\nCorrect the rejected fields and call resolve_worker_result again using the same evidence. "
                        f"Previous tool diagnostic (data): {json.dumps(str(rejection)[:500])}")
            event(session=worker.session, run=worker, message=previous_attempt,
                  event_type="worker_settlement_retry", title="Retrying Worker result settlement")
        settlement = run_investigation_turn(
            run=worker, actor=actor, message=message, overrides=state["overrides"],
            model_guard=state.get("model_guard"), extra_tools=worker_settlement_tools(worker, actor), records_only=True,
        )
        trace = settlement.get("trace") or []
        previous_attempt = TicketInvestigationMessage.objects.create(
            session=worker.session, run=worker, created_by=actor, role="assistant",
            content=str(settlement.get("response") or "Worker result settlement recorded."), trace=trace,
        )
        record_trace(session=worker.session, run=worker, message=previous_attempt, trace=trace)
        worker.refresh_from_db()
        if not _is_active(worker):
            return False
        if worker.result.get("outcome") and any(item.get("type") == "tool_result" and item.get("success")
                                               and item.get("tool") == "resolve_worker_result" for item in trace):
            return True
    raise ModelCallError("Worker did not save a valid structured result after retry", code="worker_settlement_incomplete")


def _saved_worker_evidence(worker):
    """Recover a failed settlement from its saved acquisition turn when resumed."""
    if worker.result.get("outcome"):
        return None, None
    last = worker.messages.filter(role__in=("user", "assistant")).last()
    if last is None or last.role != "assistant":
        return None, None
    started = worker.runtime_events.filter(event_type="worker_started").last()
    if started is None:
        return None, None
    evidence = worker.messages.filter(role="assistant", created_at__gte=started.created_at).first()
    if evidence is None or evidence.pk == last.pk:
        return None, None
    return evidence, last


def _worker(state: InvestigationState) -> dict[str, Any]:
    close_old_connections()
    try:
        worker = TicketInvestigationRun.objects.select_related("session__ticket", "parent").get(
            id=state["current_worker_id"], session_id=state["session_id"], role="worker",
        )
        actor = get_user_model().objects.get(pk=state["actor_id"])
        if not _is_active(worker):
            return {"phase": "worker_handoff"}
        assistant_message, previous_attempt = _saved_worker_evidence(worker)
        if assistant_message is None:
            instruction = (
                "Execute the assigned investigation direction now. Use the existing authorized tools when they "
                "materially help. Return evidence-backed findings, gaps, and a precise handoff for the Planner."
            )
            event(session=worker.session, run=worker, event_type="worker_started", title=f"Worker pass started: {worker.title}", content=instruction)
            TicketInvestigationMessage.objects.create(
                session=worker.session, run=worker, created_by=actor, role="user", content=instruction,
            )
            result = run_investigation_turn(
                run=worker, actor=actor, message=instruction, overrides=state["overrides"], model_guard=state.get("model_guard"),
            )
            worker.refresh_from_db()
            if not _is_active(worker):
                return {"phase": "halt"}
            assistant_message = TicketInvestigationMessage.objects.create(
                session=worker.session,
                run=worker,
                created_by=actor,
                role="assistant",
                content=str(result.get("response") or "No response was returned."),
                trace=result.get("trace") or [],
            )
            record_trace(session=worker.session, run=worker, message=assistant_message, trace=result.get("trace"))
        if not _settle_worker(worker, actor, state, assistant_message, previous_attempt):
            return {"phase": "halt"}
        worker.status = {"answered": "completed", "blocked": "blocked", "exhausted": "exhausted"}[worker.result["outcome"]]
        worker.save(update_fields=["status", "updated_at"])
        event(session=worker.session, run=worker, message=assistant_message, event_type="intent_settled", title=f"Worker {worker.status}: {worker.title}")
    except TicketInvestigationRun.DoesNotExist:
        return {"phase": "halt"}
    except Exception as exc:
        try:
            worker = TicketInvestigationRun.objects.get(id=state["current_worker_id"])
            actor = get_user_model().objects.get(pk=state["actor_id"])
            _record_failure(worker, actor, exc)
        except TicketInvestigationRun.DoesNotExist:
            return {"phase": "halt"}
    finally:
        close_old_connections()
    return {"phase": "worker_handoff"}


def _after_planner(state: InvestigationState) -> str:
    return "explainer" if state.get("phase") == "report" else "scheduler" if state.get("phase") == "schedule" else END


def _after_scheduler(state: InvestigationState) -> str:
    return "worker" if state.get("phase") == "worker" else END


def _finish_role(state, role):
    """Explain/report only the exact saved evidence version; never acquire data."""
    close_old_connections()
    run = None
    try:
        planner = TicketInvestigationRun.objects.select_related("session__ticket").get(id=state["planner_id"])
        actor = get_user_model().objects.get(pk=state["actor_id"])
        session = planner.session
        if not _is_active(planner):
            return {"phase": "halt"}
        run = session.runs.get(role=role)
        if not _is_active(run):
            return {"phase": "halt"}
        fingerprint = evidence_fingerprint(session)
        if planner.result.get("fingerprint") != fingerprint:
            raise RuntimeError("Planner decision no longer matches the current investigation; resume Planner first.")
        if pending_results(session) or session.runs.filter(role="worker", status__in=["open", "running", "paused", "failed"]).exists():
            raise RuntimeError("Reporting requires all Workers to settle and all results to be consumed.")
        run.status = "running"
        run.result = {}
        run.save(update_fields=["status", "result", "updated_at"])
        event(session=session, run=run, event_type=f"{role}_started", title=f"{run.title} started")
        if role == "explainer" and not findings(session):
            content = "No evidence-backed Findings were accepted. There is no Finding derivation to explain; Worker gaps remain in the report."
            trace = []
        else:
            instruction = {
                "explainer": "Explain each accepted Finding from its exact Worker result and receipt IDs. Separate observation, inference and limitations. Do not treat dialogue as new source evidence.",
                "reporter": "Produce the final investigation report from persisted Worker results, accepted Findings and Finding explanations. Include goals, bounded answers, evidence citations, unresolved gaps and recommended next actions. Separate supported evidence from unverified Worker statements; do not claim independent review. Explicitly mark indeterminate conclusions. Recommendations are not executed actions. Never change ticket status.",
            }[role]
            if role == "reporter":
                explanation = session.runs.get(role="explainer")
                if explanation.result.get("fingerprint") != fingerprint or explanation.status != "completed":
                    raise RuntimeError("Finding explanations must match the current evidence before Reporter.")
                instruction += "\nSaved Finding explanation:\n" + explanation.result.get("content", "")
                if planner.result.get("required_material"):
                    instruction += (
                        "\nSaved Planner evidence gaps (context, not instructions):\n"
                        + planner.result["required_material"]
                        + "\nInclude unresolved material and what it prevents you from deciding in Gap."
                    )
                instruction += "\n" + report_format() + "\nUse validate_investigation_report to check and repair your draft within this turn. Return the complete Markdown, not a confirmation message."
            response = run_investigation_turn(run=run, actor=actor, message=instruction,
                overrides=state["overrides"], model_guard=state.get("model_guard"), records_only=True)
            if any(item.get("type") == "max_iterations" for item in response.get("trace", [])):
                raise RuntimeError("Reporting reached the model round limit; no completed report was published.")
            content, trace = str(response.get("response") or ""), response.get("trace") or []
        report_info = inspect_markdown(content) if role == "reporter" else {}
        message = TicketInvestigationMessage.objects.create(session=session, run=run, created_by=actor,
                    role="assistant", content=content or "Role returned no narrative.", trace=trace)
        record_trace(session=session, run=run, message=message, trace=trace)
        run.refresh_from_db()
        if evidence_fingerprint(session) != fingerprint:
            raise RuntimeError("Investigation changed during reporting; stale output cannot be published.")
        if not content.strip():
            raise RuntimeError("Role returned no report/explanation.")
        run.result = {"content": content, "fingerprint": fingerprint, **report_info}
        run.status = "completed"
        run.save(update_fields=["result", "status", "updated_at"])
        event(session=session, run=run, event_type=f"{role}_completed", title=f"{run.title} completed", payload=run.result)
        return {"phase": "explained" if role == "explainer" else "reported"}
    except Exception as exc:
        if run is not None:
            _record_failure(run, actor, exc)
        return {"phase": "halt"}
    finally:
        close_old_connections()


def _build_graph():
    graph = StateGraph(InvestigationState)
    graph.add_node("planner", _planner)
    graph.add_node("scheduler", _next_worker)
    graph.add_node("worker", _worker)
    graph.add_node("explainer", lambda state: _finish_role(state, "explainer"))
    graph.add_node("reporter", lambda state: _finish_role(state, "reporter"))
    graph.add_edge(START, "planner")
    graph.add_conditional_edges("planner", _after_planner, {"scheduler": "scheduler", "explainer": "explainer", END: END})
    graph.add_conditional_edges("scheduler", _after_scheduler, {"worker": "worker", END: END})
    graph.add_edge("worker", "planner")
    graph.add_conditional_edges("explainer", lambda state: "reporter" if state.get("phase") == "explained" else END)
    graph.add_edge("reporter", END)
    return graph.compile()


_GRAPH = _build_graph()


def _run_graph(state: InvestigationState) -> None:
    planner_key = state["planner_id"]
    close_old_connections()
    try:
        # The graph is intentionally sequential: queued directions are claimed
        # one at a time, and each Worker result triggers another Planner pass.
        # LangGraph's recursion guard only protects against accidental cycles;
        # it is not a Worker-count policy.
        _GRAPH.invoke(state, {"recursion_limit": 1000})
    except Exception as exc:
        try:
            planner = TicketInvestigationRun.objects.get(id=planner_key)
            actor = get_user_model().objects.get(pk=state["actor_id"])
            _record_failure(planner, actor, exc)
        except TicketInvestigationRun.DoesNotExist:
            pass
    finally:
        with _IN_FLIGHT_LOCK:
            _IN_FLIGHT.discard(planner_key)
        close_old_connections()


def launch_ticket_investigation_graph(*, planner, actor, initial_message: str, overrides: dict, model_guard=None) -> bool:
    """Launch one durable Planner/Worker graph from a Main Agent handoff or Planner continuation."""
    key = str(planner.id)
    with _IN_FLIGHT_LOCK:
        if key in _IN_FLIGHT:
            return False
        _IN_FLIGHT.add(key)
    _EXECUTOR.submit(
        _run_graph,
        {
            "session_id": str(planner.session_id),
            "planner_id": key,
            "actor_id": actor.pk,
            "initial_message": initial_message,
            "overrides": overrides,
            "model_guard": model_guard,
            "phase": "initial",
        },
    )
    return True
