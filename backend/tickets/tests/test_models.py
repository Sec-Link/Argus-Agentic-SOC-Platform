"""Tests for EventTicket ticket_number allocation.

Covers the two failure modes from issue #94:
- a concurrent create computing the same number silently UPDATEd (overwrote)
  the winning row instead of failing, and
- string ordering of the daily max breaking once a day passes 99,999 tickets.
"""

from unittest import mock

from django.db import IntegrityError
from django.test import TestCase
from django.utils import timezone

from tickets.models import TICKET_NUMBER_ALLOC_MAX_ATTEMPTS, EventTicket


def _today_prefix():
    return "SEC" + timezone.localdate().strftime("%Y%m%d")


class TicketNumberAllocationTests(TestCase):
    def test_first_ticket_of_the_day_gets_00001(self):
        ticket = EventTicket(title="first")
        ticket.save()
        self.assertEqual(ticket.ticket_number, f"{_today_prefix()}00001")

    def test_allocation_continues_after_existing_rows(self):
        prefix = _today_prefix()
        EventTicket(ticket_number=f"{prefix}00001", title="existing").save()
        EventTicket(ticket_number=f"{prefix}00007", title="existing").save()

        ticket = EventTicket(title="next")
        ticket.save()
        self.assertEqual(ticket.ticket_number, f"{prefix}00008")

    def test_sequence_continues_beyond_five_digits(self):
        """The daily max lookup must not get stuck at ...99999 (string order)."""
        prefix = _today_prefix()
        EventTicket(ticket_number=f"{prefix}99999", title="five digit max").save()

        first = EventTicket(title="overflow one")
        first.save()
        second = EventTicket(title="overflow two")
        second.save()

        self.assertEqual(first.ticket_number, f"{prefix}100000")
        self.assertEqual(second.ticket_number, f"{prefix}100001")
        self.assertEqual(EventTicket.objects.count(), 3)

    def test_concurrent_duplicate_number_is_not_silently_overwritten(self):
        """Two creators that computed the same number: the loser retries.

        Simulates the race by making every first allocation attempt return
        the same already-planned number; the real lookup is used on retry.
        """
        prefix = _today_prefix()
        EventTicket(ticket_number=f"{prefix}00042", title="existing row").save()
        raced_number = f"{prefix}00043"  # what both creators compute from one snapshot

        real_allocate = EventTicket._allocate_ticket_number

        def racing_allocate(ticket):
            if getattr(ticket, "_test_raced", False):
                real_allocate(ticket)
            else:
                ticket._test_raced = True
                ticket.ticket_number = raced_number

        with mock.patch.object(EventTicket, "_allocate_ticket_number", racing_allocate):
            first = EventTicket(title="creator A")
            first.save()
            second = EventTicket(title="creator B")
            second.save()

        # The first creator keeps its row; the second one retries with the
        # next free number instead of updating (and replacing) the first row.
        self.assertEqual(first.ticket_number, raced_number)
        self.assertEqual(second.ticket_number, f"{prefix}00044")
        self.assertEqual(EventTicket.objects.count(), 3)
        self.assertEqual(
            EventTicket.objects.get(ticket_number=raced_number).title, "creator A"
        )
        self.assertEqual(
            EventTicket.objects.get(ticket_number=f"{prefix}00044").title, "creator B"
        )

    def test_persistent_conflict_raises_after_retries(self):
        """A number that stays taken must fail loudly, not loop forever."""
        prefix = _today_prefix()
        taken = f"{prefix}00042"
        EventTicket(ticket_number=taken, title="existing row").save()

        calls = {"n": 0}

        def always_taken(ticket):
            calls["n"] += 1
            ticket.ticket_number = taken

        with mock.patch.object(EventTicket, "_allocate_ticket_number", always_taken):
            ticket = EventTicket(title="always collides")
            with self.assertRaises(IntegrityError):
                ticket.save()

        self.assertEqual(calls["n"], TICKET_NUMBER_ALLOC_MAX_ATTEMPTS)

    def test_save_with_explicit_number_still_updates(self):
        """Regression: the update path for existing tickets is untouched."""
        prefix = _today_prefix()
        ticket = EventTicket(ticket_number=f"{prefix}00001", title="original")
        ticket.save()

        ticket.title = "updated"
        ticket.save()

        self.assertEqual(EventTicket.objects.count(), 1)
        self.assertEqual(
            EventTicket.objects.get(ticket_number=f"{prefix}00001").title, "updated"
        )