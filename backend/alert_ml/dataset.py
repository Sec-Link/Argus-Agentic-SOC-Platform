"""Load alerts and their ticket verdicts from the database as AlertRecords.

Only the columns the feature engine needs are read; raw alert content
(source_data, message) is never loaded here.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta
from functools import reduce
from operator import or_
from typing import Iterable, Optional

from django.db.models import Q

from alerts.models import Alert
from tickets.models import EventTicket

from .features import AlertRecord, map_label, normalize_entities

logger = logging.getLogger(__name__)

_ALERT_FIELDS = ('pk', 'timestamp', 'created_at', 'rule_id', 'severity', 'risk_objects', 'ticket_number')
_CHUNK = 1000
# Upper bound on history rows pulled for one inference batch.
MAX_INFERENCE_HISTORY_ROWS = 200_000
MAX_INFERENCE_ENTITY_FILTERS = 200


def _live_alerts():
    # deleted_at is an int soft-delete marker; 0/NULL means "not deleted".
    return Alert.objects.filter(Q(deleted_at__isnull=True) | Q(deleted_at=0))


def _in_time_range(lo: datetime, hi: datetime) -> Q:
    # Alerts without an event timestamp fall back to created_at, as in _to_records.
    return (Q(timestamp__gte=lo, timestamp__lte=hi)
            | Q(timestamp__isnull=True, created_at__gte=lo, created_at__lte=hi))


def _ticket_labels(ticket_numbers: Iterable[str], benign_policy: str) -> dict[str, tuple[int, datetime]]:
    """ticket_number -> (label, label_time) for tickets with a usable verdict."""
    numbers = sorted({n for n in ticket_numbers if n})
    out: dict[str, tuple[int, datetime]] = {}
    for i in range(0, len(numbers), _CHUNK):
        rows = EventTicket.objects.filter(
            ticket_number__in=numbers[i:i + _CHUNK], is_deleted=False,
        ).values_list(
            'ticket_number', 'event_result', 'ticket_closed_time', 'ticket_resolved_time',
            'event_analysis_time', 'updated_time',
        )
        for number, result, closed, resolved, analysed, updated in rows:
            label = map_label(result, benign_policy)
            if label is None:
                continue
            # The verdict is known at the earliest point we can prove it was set;
            # updated_time is the conservative (latest) fallback.
            label_time = closed or resolved or analysed or updated
            if label_time is not None:
                out[number] = (label, label_time)
    return out


def _to_records(rows: list[dict], benign_policy: str) -> list[AlertRecord]:
    labels = _ticket_labels((r['ticket_number'] for r in rows), benign_policy)
    records = []
    for r in rows:
        ts = r['timestamp'] or r['created_at']
        if ts is None:
            continue
        label, label_time = labels.get(r['ticket_number'] or '', (None, None))
        records.append(AlertRecord(
            pk=r['pk'],
            timestamp=ts,
            rule_id=str(r['rule_id'] or '').strip(),
            severity=str(r['severity'] or ''),
            entities=normalize_entities(r['risk_objects']),
            label=label,
            label_time=label_time,
        ))
    records.sort(key=lambda a: (a.timestamp, a.pk))
    return records


def load_training_records(
    since: datetime,
    until: datetime,
    history: timedelta,
    benign_policy: str,
    max_rows: int,
) -> tuple[list[AlertRecord], bool]:
    """Alerts in [since - history, until], newest first if capped.

    Returns (records, truncated). History before ``since`` is loaded so the
    earliest training alerts still have context; callers only train on
    labeled records with timestamp >= since.
    """
    qs = (
        _live_alerts()
        .filter(_in_time_range(since - history, until))
        .order_by('-timestamp', '-pk')
        .values(*_ALERT_FIELDS)
    )
    rows = list(qs[:max_rows + 1])
    truncated = len(rows) > max_rows
    if truncated:
        logger.warning('alert_ml: training history truncated to the newest %s alerts', max_rows)
        rows = rows[:max_rows]
    return _to_records(rows, benign_policy), truncated


def load_inference_records(
    alert_pks: list[int],
    history: timedelta,
    benign_policy: str,
) -> tuple[list[AlertRecord], set[int]]:
    """Targets plus every earlier alert that shares a rule or risk object.

    Feature values depend only on alerts sharing the target's rule or one of
    its entities, so this filter reproduces exactly what training computed
    (up to the row/entity caps, which are logged when hit).
    """
    targets = list(_live_alerts().filter(pk__in=alert_pks).values(*_ALERT_FIELDS))
    if not targets:
        return [], set()
    target_pks = {r['pk'] for r in targets}
    times = [r['timestamp'] or r['created_at'] for r in targets]
    times = [t for t in times if t is not None]
    if not times:
        return [], set()

    rules = {str(r['rule_id']).strip() for r in targets if r['rule_id']}
    entities: list[tuple[str, str]] = []
    for r in targets:
        for ent in normalize_entities(r['risk_objects']):
            if ent not in entities:
                entities.append(ent)
    if len(entities) > MAX_INFERENCE_ENTITY_FILTERS:
        logger.warning('alert_ml: inference entity filter capped at %s', MAX_INFERENCE_ENTITY_FILTERS)
        entities = entities[:MAX_INFERENCE_ENTITY_FILTERS]

    related = [Q(rule_id__in=rules)] if rules else []
    related += [Q(risk_objects__contains=[{'type': t, 'value': v}]) for t, v in entities]

    rows = {r['pk']: r for r in targets}
    if related:
        lo, hi = min(times) - history, max(times)
        qs = (
            _live_alerts()
            .filter(_in_time_range(lo, hi))
            .filter(reduce(or_, related))
            .order_by('-timestamp', '-pk')
            .values(*_ALERT_FIELDS)
        )
        history_rows = list(qs[:MAX_INFERENCE_HISTORY_ROWS + 1])
        if len(history_rows) > MAX_INFERENCE_HISTORY_ROWS:
            logger.warning('alert_ml: inference history truncated to %s rows', MAX_INFERENCE_HISTORY_ROWS)
            history_rows = history_rows[:MAX_INFERENCE_HISTORY_ROWS]
        for r in history_rows:
            rows.setdefault(r['pk'], r)
    return _to_records(list(rows.values()), benign_policy), target_pks


def resolve_alert_pks(
    alert_ids: Optional[list[str]] = None,
    since: Optional[datetime] = None,
    limit: int = 500,
) -> list[int]:
    """Map external alert_id strings (and/or a time filter) to Alert pks."""
    qs = _live_alerts()
    if alert_ids is not None:
        qs = qs.filter(alert_id__in=alert_ids)
    if since is not None:
        qs = qs.filter(timestamp__gte=since)
    return list(qs.order_by('-timestamp', '-pk').values_list('pk', flat=True)[:limit])
