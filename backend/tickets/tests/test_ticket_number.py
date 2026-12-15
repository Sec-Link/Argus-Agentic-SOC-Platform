import datetime
from unittest.mock import patch

from django.db import IntegrityError, models, transaction
from django.test import TestCase

from tickets.models import EventTicket


FIXED_DATE = datetime.date(2026, 3, 15)


def _prefix():
    return f"SEC{FIXED_DATE.strftime('%Y%m%d')}"


class TicketNumberAllocationTests(TestCase):
    def setUp(self):
        patcher = patch('tickets.models.timezone.localdate', return_value=FIXED_DATE)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_collision_does_not_overwrite_existing_ticket(self):
        first = EventTicket(title="first", description="original")
        first.save()
        self.assertEqual(first.ticket_number, f"{_prefix()}00001")

        real = EventTicket._next_ticket_number
        calls = []

        def stale_then_real(using=None):
            calls.append(1)
            if len(calls) == 1:
                return first.ticket_number  # stale max lookup
            return real(using=using)

        second = EventTicket(title="second", description="other")
        with patch.object(EventTicket, '_next_ticket_number', side_effect=stale_then_real):
            second.save()

        self.assertEqual(len(calls), 2)
        self.assertNotEqual(second.ticket_number, first.ticket_number)
        self.assertEqual(second.ticket_number, f"{_prefix()}00002")
        self.assertEqual(EventTicket.objects.count(), 2)
        first.refresh_from_db()
        self.assertEqual(first.title, "first")
        self.assertEqual(first.description, "original")
        self.assertEqual(EventTicket.objects.get(pk=second.ticket_number).title, "second")

    def test_numbers_continue_past_99999(self):
        EventTicket.objects.create(ticket_number=f"{_prefix()}99999", title="max")
        EventTicket.objects.create(ticket_number=f"{_prefix()}00005", title="low")
        a = EventTicket(title="a")
        a.save()
        b = EventTicket(title="b")
        b.save()
        self.assertEqual(a.ticket_number, f"{_prefix()}100000")
        self.assertEqual(b.ticket_number, f"{_prefix()}100001")
        self.assertEqual(EventTicket.objects.count(), 4)

    def test_update_in_place_keeps_number(self):
        t = EventTicket(title="old")
        t.save()
        number = t.ticket_number
        with patch.object(EventTicket, '_next_ticket_number') as alloc:
            t.title = "new"
            t.save()
            alloc.assert_not_called()
        self.assertEqual(t.ticket_number, number)
        self.assertEqual(EventTicket.objects.count(), 1)
        self.assertEqual(EventTicket.objects.get(pk=number).title, "new")

    def test_explicit_ticket_number_is_used(self):
        t = EventTicket(ticket_number="CUSTOM-1", title="custom")
        t.save()
        self.assertEqual(EventTicket.objects.get(pk="CUSTOM-1").title, "custom")
        t2 = EventTicket.objects.create(ticket_number="CUSTOM-2", title="custom2")
        self.assertEqual(t2.ticket_number, "CUSTOM-2")

    def test_retries_are_bounded(self):
        existing = EventTicket.objects.create(title="keep", description="untouched")
        number = existing.ticket_number
        new = EventTicket(title="clobber")
        with patch.object(EventTicket, '_next_ticket_number', return_value=number) as alloc:
            with self.assertRaises(IntegrityError):
                new.save()
        self.assertEqual(alloc.call_count, EventTicket.NUMBER_ALLOCATION_ATTEMPTS)
        self.assertEqual(new.ticket_number, '')
        self.assertTrue(new._state.adding)
        self.assertIsNone(new._state.db)
        self.assertEqual(EventTicket.objects.count(), 1)
        existing.refresh_from_db()
        self.assertEqual(existing.title, "keep")
        self.assertEqual(existing.description, "untouched")

    def test_non_collision_integrity_error_is_not_retried(self):
        new = EventTicket(title="x")
        with patch.object(models.Model, 'save', side_effect=IntegrityError("not null")) as sv:
            with self.assertRaises(IntegrityError):
                new.save()
        self.assertEqual(sv.call_count, 1)
        self.assertEqual(new.ticket_number, '')
        self.assertTrue(new._state.adding)

    def test_other_exception_restores_state(self):
        new = EventTicket(title="x")
        with patch.object(models.Model, 'save', side_effect=RuntimeError("boom")):
            with self.assertRaises(RuntimeError):
                new.save()
        self.assertEqual(new.ticket_number, '')
        self.assertTrue(new._state.adding)

    def test_non_numeric_suffixes_do_not_poison_allocation(self):
        EventTicket.objects.create(ticket_number=f"{_prefix()}00007", title="seven")
        EventTicket.objects.create(ticket_number=f"{_prefix()}-TEST", title="odd")
        EventTicket.objects.create(ticket_number=f"{_prefix()}ZZZZZZZZ", title="odd2")
        t = EventTicket(title="auto")
        t.save()
        self.assertEqual(t.ticket_number, f"{_prefix()}00008")

    def test_leading_zero_six_digit_suffix_does_not_reset_sequence(self):
        EventTicket.objects.create(ticket_number=f"{_prefix()}00007", title="seven")
        EventTicket.objects.create(ticket_number=f"{_prefix()}000001", title="odd")
        t = EventTicket(title="auto")
        t.save()
        self.assertEqual(t.ticket_number, f"{_prefix()}00008")

    def test_force_update_without_number_is_not_allocated(self):
        new = EventTicket(title="x")
        with patch.object(EventTicket, '_next_ticket_number') as alloc:
            # The pk is '' (not None), so Django attempts the forced UPDATE,
            # matches no row and raises NotUpdated.
            # (atomic() keeps the TestCase transaction usable afterwards.)
            with self.assertRaises(EventTicket.NotUpdated), transaction.atomic():
                new.save(force_update=True)
            alloc.assert_not_called()
        self.assertEqual(new.ticket_number, '')
        self.assertEqual(EventTicket.objects.count(), 0)
