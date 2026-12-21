"""Train a new alert true-positive model version from labeled tickets.

The new version is inactive unless --activate is given explicitly.
"""
import json

from django.core.management.base import BaseCommand, CommandError

from alert_ml.features import BENIGN_AS_NEGATIVE, BENIGN_POLICIES
from alert_ml.services import (
    DEFAULT_LABEL_WINDOW_DAYS, DEFAULT_WINDOW_DAYS, TrainingConfig, activate_model, train_model,
)
from alert_ml.training import InsufficientDataError


class Command(BaseCommand):
    help = 'Train an alert true-positive classifier from labeled alerts/tickets.'

    def add_arguments(self, parser):
        parser.add_argument('--window-days', type=int, default=DEFAULT_WINDOW_DAYS)
        parser.add_argument('--label-window-days', type=int, default=DEFAULT_LABEL_WINDOW_DAYS)
        parser.add_argument('--benign-policy', choices=BENIGN_POLICIES, default=BENIGN_AS_NEGATIVE)
        parser.add_argument('--threshold', type=float, default=0.5)
        parser.add_argument('--activate', action='store_true', help='Activate the new version after training.')

    def handle(self, *args, **opts):
        config = TrainingConfig(
            window_days=opts['window_days'], label_window_days=opts['label_window_days'],
            benign_policy=opts['benign_policy'], threshold=opts['threshold'],
        )
        try:
            model = train_model(config, created_by='manage.py train_alert_model')
        except (InsufficientDataError, ValueError) as exc:
            raise CommandError(str(exc)) from exc

        holdout = model.metrics.get('holdout', {})
        baseline = model.metrics.get('baseline_rule_tp_rate', {})
        self.stdout.write(self.style.SUCCESS(
            f'Trained model v{model.pk}: {model.n_samples} samples ({model.n_positive} TP)'
        ))
        self.stdout.write(json.dumps({'holdout': holdout, 'baseline_rule_tp_rate': baseline}, indent=2))
        if opts['activate']:
            activate_model(model.pk, activated_by='manage.py train_alert_model')
            self.stdout.write(self.style.SUCCESS(f'Model v{model.pk} is now active.'))
        else:
            self.stdout.write('Model is inactive. Review the metrics and activate it from the API when ready.')
