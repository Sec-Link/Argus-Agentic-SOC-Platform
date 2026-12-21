"""Train, activate and apply the alert true-positive classifier.

Predictions are advisory: nothing here changes an alert, ticket or asset.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import timedelta
from typing import Optional

from django.db import transaction
from django.utils import timezone

from . import training
from .dataset import load_inference_records, load_training_records
from .features import (
    BENIGN_AS_NEGATIVE, BENIGN_POLICIES, FEATURE_NAMES, FEATURE_SCHEMA_VERSION, json_safe, replay, vectorize,
)
from .models import AlertTriageModel, AlertTriagePrediction

logger = logging.getLogger(__name__)

DEFAULT_WINDOW_DAYS = 180
DEFAULT_LABEL_WINDOW_DAYS = 90
MAX_WINDOW_DAYS = 730
MAX_TRAINING_ROWS = 500_000
MAX_PREDICT_BATCH = 500


class NoActiveModelError(LookupError):
    pass


@dataclass(frozen=True)
class TrainingConfig:
    window_days: int = DEFAULT_WINDOW_DAYS
    label_window_days: int = DEFAULT_LABEL_WINDOW_DAYS
    benign_policy: str = BENIGN_AS_NEGATIVE
    threshold: float = 0.5
    holdout_fraction: float = training.DEFAULT_HOLDOUT_FRACTION
    max_rows: int = MAX_TRAINING_ROWS

    def validate(self) -> None:
        if not 1 <= self.window_days <= MAX_WINDOW_DAYS:
            raise ValueError(f'window_days must be between 1 and {MAX_WINDOW_DAYS}')
        if not 7 <= self.label_window_days <= MAX_WINDOW_DAYS:
            raise ValueError(f'label_window_days must be between 7 and {MAX_WINDOW_DAYS}')
        if self.benign_policy not in BENIGN_POLICIES:
            raise ValueError(f'benign_policy must be one of {", ".join(BENIGN_POLICIES)}')
        if not 0.0 < self.threshold < 1.0:
            raise ValueError('threshold must be between 0 and 1')
        if not 1 <= self.max_rows <= MAX_TRAINING_ROWS:
            raise ValueError(f'max_rows must be between 1 and {MAX_TRAINING_ROWS}')


def build_training_set(config: TrainingConfig, now=None):
    """Return (X, y, timestamps, truncated) in chronological order."""
    now = now or timezone.now()
    since = now - timedelta(days=config.window_days)
    label_window = timedelta(days=config.label_window_days)
    records, truncated = load_training_records(
        since=since, until=now, history=label_window,
        benign_policy=config.benign_policy, max_rows=config.max_rows,
    )
    X, y, ts = [], [], []
    for alert, feats in replay(records, label_window=label_window):
        if alert.timestamp < since:
            continue  # history only: gives context to the first training alerts
        X.append(vectorize(feats))
        y.append(int(alert.label))
        ts.append(alert.timestamp)
    return X, y, ts, truncated


def train_model(config: TrainingConfig, created_by: str = '', now=None) -> AlertTriageModel:
    """Train a new, inactive model version. Raises InsufficientDataError."""
    config.validate()
    X, y, ts, truncated = build_training_set(config, now=now)
    result = training.train(X, y, threshold=config.threshold, holdout_fraction=config.holdout_fraction)
    metrics = dict(result.metrics)
    metrics['history_truncated'] = truncated
    return AlertTriageModel.objects.create(
        algorithm=training.ALGORITHM,
        feature_schema_version=FEATURE_SCHEMA_VERSION,
        feature_names=list(FEATURE_NAMES),
        params={
            'estimator': result.params,
            'window_days': config.window_days,
            'label_window_days': config.label_window_days,
            'benign_policy': config.benign_policy,
            'holdout_fraction': config.holdout_fraction,
        },
        metrics=metrics,
        n_samples=result.n_samples,
        n_positive=result.n_positive,
        data_start=ts[0] if ts else None,
        data_end=ts[-1] if ts else None,
        threshold=config.threshold,
        artifact=result.artifact,
        artifact_sha256=result.artifact_sha256,
        sklearn_version=result.sklearn_version,
        created_by=created_by[:150],
    )


@transaction.atomic
def activate_model(model_id: int, activated_by: str = '') -> AlertTriageModel:
    model = AlertTriageModel.objects.select_for_update().get(pk=model_id)
    if model.feature_schema_version != FEATURE_SCHEMA_VERSION:
        raise ValueError('This model was trained with an outdated feature schema; retrain it.')
    AlertTriageModel.objects.filter(is_active=True).exclude(pk=model.pk).update(is_active=False)
    model.is_active = True
    model.activated_at = timezone.now()
    model.activated_by = activated_by[:150]
    model.save(update_fields=['is_active', 'activated_at', 'activated_by'])
    return model


def get_active_model() -> AlertTriageModel:
    model = AlertTriageModel.objects.filter(is_active=True).first()
    if model is None:
        raise NoActiveModelError('No active alert triage model. Train one and activate it first.')
    return model


def predict_alerts(alert_pks: list[int], model: Optional[AlertTriageModel] = None) -> list[AlertTriagePrediction]:
    """Score alerts with the given (default: active) model and store results."""
    if len(alert_pks) > MAX_PREDICT_BATCH:
        raise ValueError(f'At most {MAX_PREDICT_BATCH} alerts can be scored per call.')
    model = model or get_active_model()
    if model.feature_schema_version != FEATURE_SCHEMA_VERSION:
        raise ValueError('The model uses an outdated feature schema; retrain it.')
    if model.sklearn_version != _installed_sklearn_version():
        logger.warning('alert_ml: model %s trained with scikit-learn %s, running %s',
                       model.pk, model.sklearn_version, _installed_sklearn_version())
    estimator = training.load_estimator(model.artifact, model.artifact_sha256)

    # Rebuild features with the exact configuration the model was trained on.
    params = model.params or {}
    label_window = timedelta(days=int(params.get('label_window_days', DEFAULT_LABEL_WINDOW_DAYS)))
    records, target_pks = load_inference_records(
        alert_pks, history=label_window, benign_policy=params.get('benign_policy', BENIGN_AS_NEGATIVE),
    )
    scored = list(replay(records, targets=target_pks, label_window=label_window))
    scores = training.predict_scores(estimator, [vectorize(f) for _, f in scored])

    out = []
    with transaction.atomic():
        for (alert, feats), score in zip(scored, scores):
            verdict = (AlertTriagePrediction.VERDICT_LIKELY_TP if score >= model.threshold
                       else AlertTriagePrediction.VERDICT_LIKELY_FP)
            pred, _ = AlertTriagePrediction.objects.update_or_create(
                alert_id=alert.pk, model=model,
                defaults={'score': round(score, 6), 'threshold': model.threshold,
                          'verdict': verdict, 'features': json_safe(feats)},
            )
            out.append(pred)
    return out


def _installed_sklearn_version() -> str:
    try:
        import sklearn
        return sklearn.__version__
    except ImportError:  # pragma: no cover
        return ''
