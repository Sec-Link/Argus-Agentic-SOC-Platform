from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from django.test import SimpleTestCase

from ai_assistant.ticket_investigation_agent import run_investigation_turn


class TicketInvestigationSettingsTests(SimpleTestCase):
    @patch("ai_assistant.ticket_investigation_agent.run_chat_agent")
    @patch("ai_assistant.ticket_investigation_agent.readers", return_value=[])
    @patch("ai_assistant.ticket_investigation_agent.pending_results", return_value=[])
    @patch("ai_assistant.ticket_investigation_agent.snapshot", return_value={})
    @patch("ai_assistant.ticket_investigation_agent.session_findings", return_value="")
    @patch("ai_assistant.ticket_investigation_agent.saved_mcp_config", return_value={"enabled": True})
    @patch("ai_assistant.ticket_investigation_agent.get_execution_limits")
    def test_role_turn_receives_execution_limit_and_actor(
        self, get_limits, saved_mcp, _findings, _snapshot, _pending, _readers, run_chat
    ):
        get_limits.return_value.max_iterations = 30
        actor = SimpleNamespace(pk=7)
        ticket = SimpleNamespace(
            ticket_number="SEC0001", title="Example alert", status="new", priority="medium",
            event_category="system_anomalies", event_result="", event_platform="Windows",
            event_sources="Wazuh", description="", alert_message="{}",
        )
        session = SimpleNamespace(ticket=ticket)
        messages = MagicMock()
        messages.filter.return_value.order_by.return_value.__getitem__.return_value = []
        run = SimpleNamespace(id="planner-1", role="planner", objective="", session=session, messages=messages)
        run_chat.return_value = {"response": "planned", "trace": []}

        result = run_investigation_turn(
            run=run, actor=actor, message="Investigate", overrides={"model": "example"},
        )

        self.assertEqual(result["response"], "planned")
        kwargs = run_chat.call_args.kwargs
        self.assertIs(kwargs["user"], actor)
        self.assertEqual(kwargs["overrides"]["max_iterations"], 30)
        self.assertEqual(kwargs["overrides"]["mcp"], {"enabled": True})
        saved_mcp.assert_called_once_with(actor)
