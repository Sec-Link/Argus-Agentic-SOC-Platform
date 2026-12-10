from django.test import SimpleTestCase
from django.urls import NoReverseMatch, resolve, reverse

from tickets.views import EventTicketViewSet, TicketSLAViewSet


class TicketRouteResolutionTests(SimpleTestCase):
    def test_sla_list_reaches_sla_viewset(self):
        match = resolve("/api/v1/tickets/sla/")
        self.assertIs(match.func.cls, TicketSLAViewSet)
        self.assertEqual(match.url_name, "api-sla-list")
        self.assertEqual(match.func.actions, {"get": "list"})
        self.assertEqual(match.kwargs, {})

    def test_sla_summary_reaches_sla_viewset(self):
        match = resolve("/api/v1/tickets/sla/summary/")
        self.assertIs(match.func.cls, TicketSLAViewSet)
        self.assertEqual(match.url_name, "api-sla-summary")

    def test_sla_detail_reaches_sla_viewset(self):
        match = resolve("/api/v1/tickets/sla/SEC2026010100001/")
        self.assertIs(match.func.cls, TicketSLAViewSet)
        self.assertEqual(match.url_name, "api-sla-detail")
        self.assertEqual(match.kwargs["ticket_number"], "SEC2026010100001")

    def test_ticket_list_reaches_ticket_viewset(self):
        match = resolve("/api/v1/tickets/")
        self.assertIs(match.func.cls, EventTicketViewSet)
        self.assertEqual(match.url_name, "api-ticket-list")
        self.assertEqual(match.func.actions, {"get": "list", "post": "create"})

    def test_ticket_detail_reaches_ticket_viewset(self):
        match = resolve("/api/v1/tickets/SEC2026010100001/")
        self.assertIs(match.func.cls, EventTicketViewSet)
        self.assertEqual(match.url_name, "api-ticket-detail")
        self.assertEqual(match.kwargs["ticket_number"], "SEC2026010100001")

    def test_ticket_list_actions_reach_ticket_viewset(self):
        for path, name in (
            ("/api/v1/tickets/batch-update/", "api-ticket-batch-update"),
            ("/api/v1/tickets/batch-delete/", "api-ticket-batch-delete"),
        ):
            with self.subTest(path=path):
                match = resolve(path)
                self.assertIs(match.func.cls, EventTicketViewSet)
                self.assertEqual(match.url_name, name)
                self.assertEqual(list(match.func.actions), ["post"])

    def test_ticket_numbered_sla_keeps_detail_actions(self):
        # Only the bare "sla/" path belongs to the SLA list; a ticket whose
        # number is literally "sla" must still reach its detail actions.
        for path, name, method in (
            ("/api/v1/tickets/sla/timeline/", "api-ticket-timeline", "get"),
            ("/api/v1/tickets/sla/update_status/", "api-ticket-update-status", "post"),
        ):
            with self.subTest(path=path):
                match = resolve(path)
                self.assertIs(match.func.cls, EventTicketViewSet)
                self.assertEqual(match.url_name, name)
                self.assertEqual(match.kwargs["ticket_number"], "sla")
                self.assertIn(method, match.func.actions)

    def test_ticket_numbers_starting_with_sla_reach_ticket_detail(self):
        for number in ("sla1", "sla-2026", "SLA", "slas", "sla_1"):
            with self.subTest(number=number):
                match = resolve(f"/api/v1/tickets/{number}/")
                self.assertIs(match.func.cls, EventTicketViewSet)
                self.assertEqual(match.url_name, "api-ticket-detail")
                self.assertEqual(match.kwargs["ticket_number"], number)

    def test_reverse_bare_sla_ticket_detail_is_not_possible(self):
        # Contract: "sla" is reserved for the SLA list at this path, so the
        # ticket detail route cannot be reversed for that exact number.
        with self.assertRaises(NoReverseMatch):
            reverse("tickets:api-ticket-detail", kwargs={"ticket_number": "sla"})

    def test_reverse_names_unchanged(self):
        self.assertEqual(reverse("tickets:api-sla-list"), "/api/v1/tickets/sla/")
        self.assertEqual(reverse("tickets:api-sla-summary"), "/api/v1/tickets/sla/summary/")
        self.assertEqual(
            reverse("tickets:api-sla-detail", kwargs={"ticket_number": "SEC1"}),
            "/api/v1/tickets/sla/SEC1/",
        )
        self.assertEqual(reverse("tickets:api-ticket-list"), "/api/v1/tickets/")
        self.assertEqual(
            reverse("tickets:api-ticket-detail", kwargs={"ticket_number": "SEC1"}),
            "/api/v1/tickets/SEC1/",
        )
        self.assertEqual(
            reverse("tickets:api-ticket-timeline", kwargs={"ticket_number": "sla"}),
            "/api/v1/tickets/sla/timeline/",
        )
