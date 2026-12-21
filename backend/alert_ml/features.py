"""Point-in-time feature engineering for alert true-positive prediction.

This module is pure Python (no ORM, no numpy) so it can be unit-tested in
isolation and is shared, unchanged, by training and inference.

Leakage rules (the reason this module exists):

* An alert's features only use alerts that happened **before** it.
* A historical label is only used once it was **known**: a ticket's verdict
  becomes visible at its ``label_time`` (when it was resolved/closed), not at
  the time of the alert it belongs to.

Both rules are enforced by replaying alerts in timestamp order through a
``HistoryIndex``: features for an alert are computed first, and the alert is
added to the index afterwards; its label is queued and released only when the
replay clock passes ``label_time``.
"""
from __future__ import annotations

import heapq
import math
from collections import defaultdict, deque
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Iterable, Iterator, Optional

# Bump when FEATURE_NAMES or their meaning changes: a stored model only scores
# alerts with the schema it was trained on.
FEATURE_SCHEMA_VERSION = 1

LABEL_POSITIVE = 1
LABEL_NEGATIVE = 0

# EventTicket.event_result -> training label. true_positive_benign is real
# activity that needed no action; by default it is a negative for "does this
# alert need a response" (see BENIGN_POLICIES).
BENIGN_AS_NEGATIVE = 'negative'
BENIGN_AS_POSITIVE = 'positive'
BENIGN_EXCLUDE = 'exclude'
BENIGN_POLICIES = (BENIGN_AS_NEGATIVE, BENIGN_AS_POSITIVE, BENIGN_EXCLUDE)

SEVERITY_LEVELS = {
    'informational': 0, 'info': 0,
    'low': 1,
    'medium': 2, 'moderate': 2,
    'high': 3,
    'critical': 4,
}

ENTITY_TYPES = ('ip', 'user', 'host', 'hash', 'domain')

# Bound per-alert work and per-entity memory against pathological inputs
# (e.g. an alert listing thousands of IOCs, or one noisy scanner IP).
MAX_ENTITIES_PER_ALERT = 20
MAX_TIMELINE_PER_KEY = 5000

FEATURE_NAMES: tuple[str, ...] = (
    'severity_level',
    'hour_of_day',
    'day_of_week',
    'n_risk_objects',
    *(f'has_type_{t}' for t in ENTITY_TYPES),
    'rule_prior_labeled',
    'rule_prior_tp_rate',
    'rule_alerts_24h',
    'rule_alerts_7d',
    'entity_prior_labeled_max',
    'entity_prior_tp_rate_max',
    'entity_prior_tp_rate_mean',
    'entity_prior_tp_sum',
    'entity_prior_fp_sum',
    'entity_alerts_24h_max',
    'entity_alerts_7d_max',
    'entity_distinct_rules_7d_max',
    'entity_seen_ratio',
)

NAN = float('nan')
_DAY = timedelta(days=1)
_WEEK = timedelta(days=7)


def map_label(event_result: Optional[str], benign_policy: str = BENIGN_AS_NEGATIVE) -> Optional[int]:
    """Map a ticket verdict to a training label; None means "not usable"."""
    if benign_policy not in BENIGN_POLICIES:
        raise ValueError(f'benign_policy must be one of {BENIGN_POLICIES}')
    value = (event_result or '').strip().lower()
    if value == 'true_positive':
        return LABEL_POSITIVE
    if value == 'false_positive':
        return LABEL_NEGATIVE
    if value == 'true_positive_benign':
        if benign_policy == BENIGN_AS_POSITIVE:
            return LABEL_POSITIVE
        if benign_policy == BENIGN_AS_NEGATIVE:
            return LABEL_NEGATIVE
    return None


def normalize_entities(risk_objects) -> tuple[tuple[str, str], ...]:
    """Turn Alert.risk_objects into unique (type, value) keys.

    Expected shape (see risk.services._extract_risk_objects):
    ``[{"field": "source.ip", "type": "ip", "value": "1.2.3.4"}, ...]``.
    Malformed entries are skipped rather than failing the whole alert.
    Values are compared exactly (after trimming) so that the database lookup
    used at inference time matches what training saw.
    """
    if not isinstance(risk_objects, list):
        return ()
    seen: dict[tuple[str, str], None] = {}
    for item in risk_objects:
        if not isinstance(item, dict):
            continue
        value = item.get('value')
        if value is None or isinstance(value, (dict, list)):
            continue
        value = str(value).strip()
        if not value:
            continue
        etype = str(item.get('type') or 'other').strip().lower() or 'other'
        seen[(etype, value)] = None
        if len(seen) >= MAX_ENTITIES_PER_ALERT:
            break
    return tuple(seen)


@dataclass(frozen=True)
class AlertRecord:
    """The fields of one alert the feature engine needs."""

    pk: int
    timestamp: datetime
    rule_id: str = ''
    severity: str = ''
    entities: tuple[tuple[str, str], ...] = ()
    label: Optional[int] = None
    label_time: Optional[datetime] = None


def _smoothed_rate(tp: int, total: int) -> float:
    # Beta(1, 1) prior: 0.5 with no evidence, moves toward the observed rate.
    return (tp + 1.0) / (total + 2.0)


@dataclass
class _LabelStats:
    """Labels released within the lookback window, with running counts."""

    items: deque = field(default_factory=deque)  # (label_time, label)
    tp: int = 0
    total: int = 0

    def add(self, label_time: datetime, label: int) -> None:
        self.items.append((label_time, label))
        self.total += 1
        self.tp += label
        if len(self.items) > MAX_TIMELINE_PER_KEY:
            self._pop()

    def trim(self, cutoff: datetime) -> None:
        while self.items and self.items[0][0] < cutoff:
            self._pop()

    def _pop(self) -> None:
        _, label = self.items.popleft()
        self.total -= 1
        self.tp -= label


class HistoryIndex:
    """Replays alerts in time order and answers point-in-time features.

    Usage: for each alert, in non-decreasing timestamp order, call
    ``features(alert)`` and then ``observe(alert)``.
    """

    def __init__(self, label_window: timedelta = timedelta(days=90)):
        self.label_window = label_window
        self._clock: Optional[datetime] = None
        self._pending: list = []  # heap of (label_time, seq, entities, rule_id, label)
        self._seq = 0
        self._entity_labels: dict = defaultdict(_LabelStats)
        self._rule_labels: dict = defaultdict(_LabelStats)
        self._entity_seen: dict = defaultdict(deque)  # key -> deque[(ts, rule_id)]
        self._rule_seen: dict = defaultdict(deque)  # rule -> deque[ts]

    # -- clock ---------------------------------------------------------------
    def _advance(self, now: datetime) -> None:
        if self._clock is not None and now < self._clock:
            raise ValueError('alerts must be replayed in non-decreasing timestamp order')
        self._clock = now
        while self._pending and self._pending[0][0] <= now:
            label_time, _, entities, rule_id, label = heapq.heappop(self._pending)
            for key in entities:
                self._entity_labels[key].add(label_time, label)
            if rule_id:
                self._rule_labels[rule_id].add(label_time, label)

    # -- public API ----------------------------------------------------------
    def observe(self, alert: AlertRecord) -> None:
        self._advance(alert.timestamp)
        for key in alert.entities:
            timeline = self._entity_seen[key]
            timeline.append((alert.timestamp, alert.rule_id))
            if len(timeline) > MAX_TIMELINE_PER_KEY:
                timeline.popleft()
        if alert.rule_id:
            timeline = self._rule_seen[alert.rule_id]
            timeline.append(alert.timestamp)
            if len(timeline) > MAX_TIMELINE_PER_KEY:
                timeline.popleft()
        if alert.label is not None and alert.label_time is not None:
            # A verdict can never be known before the alert existed.
            label_time = max(alert.label_time, alert.timestamp)
            self._seq += 1
            heapq.heappush(
                self._pending,
                (label_time, self._seq, alert.entities, alert.rule_id, int(alert.label)),
            )

    def features(self, alert: AlertRecord) -> dict[str, float]:
        now = alert.timestamp
        self._advance(now)
        label_cutoff = now - self.label_window

        out: dict[str, float] = {}
        sev = SEVERITY_LEVELS.get((alert.severity or '').strip().lower())
        out['severity_level'] = float(sev) if sev is not None else NAN
        out['hour_of_day'] = float(now.hour)
        out['day_of_week'] = float(now.weekday())
        out['n_risk_objects'] = float(len(alert.entities))
        types = {etype for etype, _ in alert.entities}
        for t in ENTITY_TYPES:
            out[f'has_type_{t}'] = 1.0 if t in types else 0.0

        # Rule history.
        if alert.rule_id:
            stats = self._rule_labels.get(alert.rule_id)
            if stats is not None:
                stats.trim(label_cutoff)
            tp, total = (stats.tp, stats.total) if stats else (0, 0)
            out['rule_prior_labeled'] = float(total)
            out['rule_prior_tp_rate'] = _smoothed_rate(tp, total)
            seen = self._rule_seen.get(alert.rule_id, ())
            out['rule_alerts_24h'] = float(_count_since(seen, now - _DAY, key=None))
            out['rule_alerts_7d'] = float(_count_since(seen, now - _WEEK, key=None))
        else:
            for name in ('rule_prior_labeled', 'rule_prior_tp_rate', 'rule_alerts_24h', 'rule_alerts_7d'):
                out[name] = NAN

        # Risk-object (entity) history, aggregated across the alert's entities.
        if alert.entities:
            labeled, rates, tp_sum, fp_sum = [], [], 0, 0
            vol_24h, vol_7d, distinct_rules, seen_count = [], [], [], 0
            for key in alert.entities:
                stats = self._entity_labels.get(key)
                if stats is not None:
                    stats.trim(label_cutoff)
                tp, total = (stats.tp, stats.total) if stats else (0, 0)
                labeled.append(total)
                rates.append(_smoothed_rate(tp, total))
                tp_sum += tp
                fp_sum += total - tp

                timeline = self._entity_seen.get(key, ())
                week = [rule for ts, rule in timeline if ts >= now - _WEEK]
                vol_7d.append(len(week))
                vol_24h.append(_count_since(timeline, now - _DAY, key=0))
                distinct_rules.append(len({r for r in week if r}))
                if timeline:
                    seen_count += 1
            out['entity_prior_labeled_max'] = float(max(labeled))
            out['entity_prior_tp_rate_max'] = max(rates)
            out['entity_prior_tp_rate_mean'] = sum(rates) / len(rates)
            out['entity_prior_tp_sum'] = float(tp_sum)
            out['entity_prior_fp_sum'] = float(fp_sum)
            out['entity_alerts_24h_max'] = float(max(vol_24h))
            out['entity_alerts_7d_max'] = float(max(vol_7d))
            out['entity_distinct_rules_7d_max'] = float(max(distinct_rules))
            out['entity_seen_ratio'] = seen_count / len(alert.entities)
        else:
            for name in FEATURE_NAMES:
                if name.startswith('entity_'):
                    out[name] = NAN

        # Volume windows are bounded by a week; drop older timeline entries.
        self._trim_seen(alert, now - _WEEK)
        return out

    def _trim_seen(self, alert: AlertRecord, cutoff: datetime) -> None:
        for key in alert.entities:
            timeline = self._entity_seen.get(key)
            while timeline and timeline[0][0] < cutoff:
                timeline.popleft()
        timeline = self._rule_seen.get(alert.rule_id)
        while timeline and timeline[0] < cutoff:
            timeline.popleft()


def _count_since(timeline, cutoff: datetime, key: Optional[int]) -> int:
    """Count entries at or after cutoff, scanning from the newest end."""
    count = 0
    for item in reversed(timeline):
        ts = item if key is None else item[key]
        if ts < cutoff:
            break
        count += 1
    return count


def vectorize(features: dict[str, float]) -> list[float]:
    return [features[name] for name in FEATURE_NAMES]


def replay(
    alerts: Iterable[AlertRecord],
    targets: Optional[set[int]] = None,
    label_window: timedelta = timedelta(days=90),
) -> Iterator[tuple[AlertRecord, dict[str, float]]]:
    """Replay time-sorted alerts and yield (alert, features) for targets.

    With ``targets=None`` every labeled alert is a target (training).
    """
    index = HistoryIndex(label_window=label_window)
    for alert in alerts:
        wanted = alert.label is not None if targets is None else alert.pk in targets
        if wanted:
            yield alert, index.features(alert)
        index.observe(alert)


def json_safe(features: dict[str, float]) -> dict[str, Optional[float]]:
    """NaN is not valid JSON; store missing values as null."""
    return {k: (None if isinstance(v, float) and math.isnan(v) else round(v, 6)) for k, v in features.items()}
