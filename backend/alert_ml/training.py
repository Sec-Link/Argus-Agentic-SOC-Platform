"""Model fitting and evaluation (scikit-learn), independent of the ORM.

Evaluation uses a time-ordered holdout: the model is fitted on the oldest
part of the data and scored on the newest part, mirroring how it is used
(trained on the past, applied to future alerts). The final estimator is then
refitted on all samples; the stored metrics come from the holdout.
"""
from __future__ import annotations

import hashlib
import math
# Only artifacts produced by train() are loaded, and only after a hash check.
import pickle  # nosec B403
from dataclasses import dataclass, field
from typing import Optional, Sequence

from .features import FEATURE_NAMES

ALGORITHM = 'sklearn.HistGradientBoostingClassifier'

MIN_SAMPLES = 50
MIN_PER_CLASS = 10
DEFAULT_HOLDOUT_FRACTION = 0.2
DEFAULT_PARAMS = {
    'learning_rate': 0.05,
    'max_iter': 200,
    'max_leaf_nodes': 15,
    'min_samples_leaf': 10,
    'l2_regularization': 1.0,
    'random_state': 42,
}
# Baseline: the rule's historical TP rate alone. A model that cannot beat it
# adds complexity without value; the comparison is stored with the metrics.
BASELINE_FEATURE = 'rule_prior_tp_rate'


class InsufficientDataError(ValueError):
    """Not enough labeled data to train or evaluate honestly."""


@dataclass
class TrainResult:
    estimator: object
    metrics: dict
    params: dict
    n_samples: int
    n_positive: int
    artifact: bytes = field(repr=False, default=b'')
    artifact_sha256: str = ''
    sklearn_version: str = ''


def _require_sklearn():
    try:
        import sklearn  # noqa: F401
    except ImportError as exc:  # pragma: no cover - depends on the environment
        raise RuntimeError('scikit-learn is required for alert_ml; install backend/requirements.txt') from exc


def _check_classes(y: Sequence[int], where: str) -> None:
    pos = sum(y)
    neg = len(y) - pos
    if pos == 0 or neg == 0:
        raise InsufficientDataError(f'{where} needs both true- and false-positive labels (got {pos} TP, {neg} FP).')


def _binary_metrics(y_true, scores, threshold: float) -> dict:
    from sklearn.metrics import (
        average_precision_score, brier_score_loss, f1_score, precision_score, recall_score, roc_auc_score,
    )
    pred = [1 if s >= threshold else 0 for s in scores]
    return {
        'roc_auc': round(float(roc_auc_score(y_true, scores)), 4),
        'pr_auc': round(float(average_precision_score(y_true, scores)), 4),
        'brier': round(float(brier_score_loss(y_true, scores)), 4),
        'precision': round(float(precision_score(y_true, pred, zero_division=0)), 4),
        'recall': round(float(recall_score(y_true, pred, zero_division=0)), 4),
        'f1': round(float(f1_score(y_true, pred, zero_division=0)), 4),
        'threshold': threshold,
    }


def _new_estimator(params: dict):
    from sklearn.ensemble import HistGradientBoostingClassifier
    return HistGradientBoostingClassifier(**params)


def train(
    X: list[list[float]],
    y: list[int],
    threshold: float = 0.5,
    holdout_fraction: float = DEFAULT_HOLDOUT_FRACTION,
    params: Optional[dict] = None,
) -> TrainResult:
    """Fit and evaluate. X/y must already be in chronological order."""
    _require_sklearn()
    import numpy as np
    import sklearn
    from sklearn.inspection import permutation_importance

    if len(X) != len(y):
        raise ValueError('X and y must have the same length')
    if not 0.05 <= holdout_fraction <= 0.5:
        raise ValueError('holdout_fraction must be between 0.05 and 0.5')
    n = len(y)
    pos = int(sum(y))
    if n < MIN_SAMPLES or pos < MIN_PER_CLASS or n - pos < MIN_PER_CLASS:
        raise InsufficientDataError(
            f'Need at least {MIN_SAMPLES} labeled alerts with {MIN_PER_CLASS}+ of each class '
            f'(got {n} samples: {pos} TP, {n - pos} FP).'
        )

    params = {**DEFAULT_PARAMS, **(params or {})}
    X_arr = np.asarray(X, dtype=float)
    y_arr = np.asarray(y, dtype=int)

    split = int(round(n * (1 - holdout_fraction)))
    X_tr, X_te, y_tr, y_te = X_arr[:split], X_arr[split:], y_arr[:split], y_arr[split:]
    _check_classes(y_tr.tolist(), 'The training split')
    _check_classes(y_te.tolist(), 'The holdout split (newest alerts)')

    holdout_model = _new_estimator(params).fit(X_tr, y_tr)
    scores = holdout_model.predict_proba(X_te)[:, 1].tolist()
    metrics = {'holdout': _binary_metrics(y_te.tolist(), scores, threshold)}

    baseline_idx = FEATURE_NAMES.index(BASELINE_FEATURE)
    baseline = [0.5 if math.isnan(v) else v for v in X_te[:, baseline_idx].tolist()]
    metrics['baseline_rule_tp_rate'] = _binary_metrics(y_te.tolist(), baseline, threshold)

    importance = permutation_importance(
        holdout_model, X_te, y_te, scoring='roc_auc', n_repeats=5, random_state=params.get('random_state'),
    )
    ranked = sorted(zip(FEATURE_NAMES, importance.importances_mean.tolist()), key=lambda kv: kv[1], reverse=True)
    metrics['feature_importance'] = [{'feature': k, 'importance': round(v, 5)} for k, v in ranked]
    metrics['split'] = {
        'train_samples': int(split), 'holdout_samples': int(n - split),
        'train_positive_rate': round(float(y_tr.mean()), 4),
        'holdout_positive_rate': round(float(y_te.mean()), 4),
    }

    final = _new_estimator(params).fit(X_arr, y_arr)
    artifact = pickle.dumps(final, protocol=pickle.HIGHEST_PROTOCOL)
    return TrainResult(
        estimator=final,
        metrics=metrics,
        params=params,
        n_samples=n,
        n_positive=pos,
        artifact=artifact,
        artifact_sha256=hashlib.sha256(artifact).hexdigest(),
        sklearn_version=sklearn.__version__,
    )


def load_estimator(artifact: bytes, expected_sha256: str):
    """Deserialize an artifact written by train(), refusing tampered bytes."""
    _require_sklearn()
    actual = hashlib.sha256(bytes(artifact)).hexdigest()
    if actual != expected_sha256:
        raise ValueError('Model artifact hash mismatch; refusing to load it.')
    # Integrity-checked artifact written by train() through this service only.
    return pickle.loads(bytes(artifact))  # nosec B301


def predict_scores(estimator, X: list[list[float]]) -> list[float]:
    import numpy as np
    if not X:
        return []
    return estimator.predict_proba(np.asarray(X, dtype=float))[:, 1].tolist()


__all__ = [
    'ALGORITHM', 'InsufficientDataError', 'MIN_PER_CLASS', 'MIN_SAMPLES', 'TrainResult',
    'load_estimator', 'predict_scores', 'train',
]
