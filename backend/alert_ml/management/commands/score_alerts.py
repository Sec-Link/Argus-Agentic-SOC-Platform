"""Score recent alerts with the active model (advisory scores only)."""
from datetime import timedelta

from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from alert_ml.dataset import resolve_alert_pks
from alert_ml.services import MAX_PREDICT_BATCH, NoActiveModelError, predict_alerts


class Command(BaseCommand):
    help = 'Score alerts from the last N hours with the active alert triage model.'

    def add_arguments(self, parser):
        parser.add_argument('--since-hours', type=int, default=24)
        parser.add_argument('--limit', type=int, default=MAX_PREDICT_BATCH)

    def handle(self, *args, **opts):
        if not 1 <= opts['limit'] <= MAX_PREDICT_BATCH:
            raise CommandError(f'--limit must be between 1 and {MAX_PREDICT_BATCH}')
        since = timezone.now() - timedelta(hours=max(1, opts['since_hours']))
        pks = resolve_alert_pks(since=since, limit=opts['limit'])
        try:
            predictions = predict_alerts(pks)
        except NoActiveModelError as exc:
            raise CommandError(str(exc)) from exc
        likely_tp = sum(1 for p in predictions if p.verdict == p.VERDICT_LIKELY_TP)
        self.stdout.write(self.style.SUCCESS(
            f'Scored {len(predictions)} alerts; {likely_tp} likely true positive.'
        ))
