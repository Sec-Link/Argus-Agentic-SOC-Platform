"""Publish a Sigma rule as two journaled, target-owned HyperDX resources."""

import hashlib
import uuid
from datetime import timedelta

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import APIException

from accounts.audit import AuditService
from accounts.models import AuditLog
from integrations.clickstack import ClickStackClient, ClickStackError, resource_id
from integrations.serializers import validate_clickstack_config
from integrations.models import Integration

from .clickstack_compiler import compile_clickstack
from .models import ClickStackRulePublication, LocalDetectionDeployment, LocalDetectionRule
from .services import user_name_from_request


class ClickStackConflict(APIException):
    status_code = 409
    default_detail = 'ClickStack publication changed. Refresh before retrying.'


def _idle(publication):
    if publication.busy_until and publication.busy_until > timezone.now():
        raise ClickStackConflict('A ClickStack operation is in progress. Retry after it finishes.')


def _marker(publication):
    return f'Argus:{publication.pk.hex} '


def _snapshot(publication):
    source = str(publication.rule.payload.get('yaml') or '')
    query = compile_clickstack(source, field_mapping=publication.config.get('field_mapping', {}))['lucene']
    name = _marker(publication) + publication.rule.name[:200]
    config = publication.config
    return {
        'version': publication.rule.version, 'source_hash': hashlib.sha256(source.encode()).hexdigest(),
        'config': config, 'query': query,
        'search': {'name': name, 'sourceId': config['source_id'], 'whereLanguage': 'lucene',
                   'where': query, 'select': '', 'orderBy': '', 'filters': [], 'tags': ['argus', publication.pk.hex]},
        'alert': {'name': name, 'message': 'Argus Sigma rule: ' + publication.rule.rule_uuid,
                  'source': 'saved_search', 'interval': config['interval'],
                  'thresholdType': config['threshold_type'], 'threshold': config['threshold'],
                  'channel': {'type': 'webhook', 'webhookId': config['webhook_id']}},
    }


def save_publication(rule, integration, config, actor):
    with transaction.atomic():
        # Serialize the first binding against publisher target updates.
        integration = get_object_or_404(Integration.objects.select_for_update(), pk=integration.pk, type='clickstack_rule_publisher')
        rule = LocalDetectionRule.objects.select_for_update().get(pk=rule.pk)
        if rule.is_deleted:
            raise ClickStackConflict('The local rule was deleted.')
        publication, _ = ClickStackRulePublication.objects.select_for_update().get_or_create(rule=rule, integration=integration)
        _idle(publication)
        if publication.pending_payload or publication.status in {'pending', 'pending_sync'}:
            raise ClickStackConflict('Refresh the uncertain remote state before editing this configuration.')
        if 'field_mapping' not in config and 'field_mapping' in publication.config:
            config = {**config, 'field_mapping': publication.config['field_mapping']}
        publication.config = config
        publication.updated_by = actor
        publication.save()
        return publication


def _owned(publication, collection, row):
    if not str(row.get('name') or '').startswith(_marker(publication)):
        raise ClickStackConflict('The remote resource is not owned by this Argus publication.')
    if collection == 'saved-searches' and publication.pk.hex not in (row.get('tags') or []):
        raise ClickStackConflict('The remote saved search ownership marker is missing.')
    if collection == 'alerts' and (row.get('source') != 'saved_search' or row.get('savedSearchId') != publication.saved_search_id):
        raise ClickStackConflict('The remote alert no longer refers to this publication saved search.')
    return row


def _checkpoint(publication, **changes):
    changes['busy_until'] = timezone.now() + timedelta(seconds=600)
    if not ClickStackRulePublication.objects.filter(pk=publication.pk, operation_id=publication.operation_id).update(**changes):
        raise ClickStackConflict()
    for key, value in changes.items():
        setattr(publication, key, value)


def _read(publication, client, collection, field):
    identifier = getattr(publication, field)
    row = client.get(collection, identifier) if identifier else None
    if identifier:
        return _owned(publication, collection, row) if row else None
    if not publication.pending_payload:
        return None
    matches = [item for item in client.list(collection) if str(item.get('name') or '').startswith(_marker(publication))]
    if len(matches) > 1:
        raise ClickStackConflict('Multiple remote resources match this publication. Resolve duplicates before retrying.')
    if not matches:
        return None
    row = _owned(publication, collection, matches[0])
    identifier = resource_id(row.get('id'))
    _checkpoint(publication, **{field: identifier})
    return row


def _matches(search, alert, snapshot):
    if not search or not alert or not snapshot:
        return False
    expected = snapshot.get('search', {})
    if any(search.get(key, '' if key in {'select', 'orderBy'} else []) != value for key, value in expected.items()):
        return False
    expected_alert = snapshot.get('alert', {})
    if any(alert.get(key) != value for key, value in expected_alert.items() if key != 'channel'):
        return False
    channels = alert.get('channels') or [alert.get('channel')]
    if channels != [expected_alert.get('channel')]:
        return False
    # Do not call a remotely expanded/grouped query equivalent to our count alert.
    return not any(alert.get(key) for key in ('groupBy', 'dashboardId', 'tileId', 'chartConfig', 'scheduleStartAt', 'scheduleOffsetMinutes')) and alert.get('numConsecutiveWindows', 1) in {None, 1}


def _write(publication, client, collection, field, payload, exists):
    identifier = getattr(publication, field)
    snapshot = {**publication.pending_payload, 'creating': '' if exists else collection}
    _checkpoint(publication, pending_payload=snapshot, **({field: ''} if not exists else {}))
    path = f'{collection}/{identifier}' if exists else collection
    try:
        result = client.request('PUT' if exists else 'POST', path, payload=payload)
    except ClickStackError as exc:
        if not exc.uncertain:
            _checkpoint(publication, pending_payload={**snapshot, 'creating': ''})
        raise
    data = result['data']
    if not isinstance(data, dict):
        raise ClickStackError('ClickStack returned an invalid creation response. Refresh before retrying.')
    remote_id = resource_id(data.get('id'))
    if exists and remote_id != identifier:
        raise ClickStackError('ClickStack returned a different resource ID. Refresh before retrying.')
    _checkpoint(publication, **{field: remote_id, 'pending_payload': {**snapshot, 'creating': ''}})
    row = client.get(collection, remote_id)
    if not row:
        raise ClickStackError('ClickStack did not confirm the written resource. Refresh before retrying.')
    return _owned(publication, collection, row)


def execute_publication(publication, action, request, expected_version=None, expected_query_hash=None, expected_source_id=None):
    actor = user_name_from_request(request)
    with transaction.atomic():
        # Integration -> rule -> publication is also the binding-save lock order.
        Integration.objects.select_for_update().get(pk=publication.integration_id)
        LocalDetectionRule.objects.select_for_update().get(pk=publication.rule_id)
        publication = ClickStackRulePublication.objects.select_for_update(of=('self',)).select_related('rule', 'integration').get(pk=publication.pk)
        _idle(publication)
        if action == 'publish' and (publication.rule.is_deleted or publication.rule.version != expected_version):
            raise ClickStackConflict('The local rule changed or was deleted. Reload before publishing.')
        if action == 'publish' and publication.config.get('source_id') != expected_source_id:
            raise ClickStackConflict('The selected Source changed. Refresh and preview before publishing.')
        if action == 'publish' and (publication.pending_payload or publication.status in {'pending', 'pending_sync'}):
            raise ClickStackConflict('Refresh the uncertain remote state before publishing again.')
        local_only = action == 'delete' and publication.status == 'draft' and not publication.pending_payload and not publication.saved_search_id and not publication.alert_id
        connection = None if local_only else validate_clickstack_config({}, publication.integration.config)
        snapshot = _snapshot(publication) if action == 'publish' else dict(publication.pending_payload)
        if action == 'publish' and hashlib.sha256(snapshot['query'].encode('utf-8')).hexdigest() != expected_query_hash:
            raise ClickStackConflict('The compiled query changed. Preview it again before publishing.')
        if publication.operation_id:
            LocalDetectionDeployment.objects.filter(target=f'clickstack:{publication.integration_id}', status='pending',
                payload__publication_id=str(publication.pk)).update(status='pending_sync', message='Operation lease expired; remote state is being reconciled.')
        publication.operation_id = uuid.uuid4()
        publication.busy_until = timezone.now() + timedelta(seconds=600)
        publication.pending_payload = snapshot
        publication.status = 'pending'
        publication.message = ''
        publication.save()
        record = LocalDetectionDeployment.objects.create(
            rule=publication.rule, rule_name=publication.rule.name, target=f'clickstack:{publication.integration_id}',
            action=action, status='pending', created_by=actor,
            payload={'publication_id': str(publication.pk), 'rule_version': publication.rule.version},
        )
    try:
        client = ClickStackClient(connection) if connection else None
        search = _read(publication, client, 'saved-searches', 'saved_search_id') if client else None
        alert = _read(publication, client, 'alerts', 'alert_id') if client else None
        creating = publication.pending_payload.get('creating')
        if creating and not (search if creating == 'saved-searches' else alert):
            raise ClickStackConflict('A create request had an uncertain outcome. Resource discovery has not confirmed it; do not recreate it blindly.')
        if action == 'publish':
            config = publication.config
            # Use the same team-scoped lists as discovery: Webhooks have no detail GET,
            # and older HyperDX versions also expose Sources through the list only.
            source = next((row for row in client.list('sources') if row['id'] == config['source_id']), None)
            if source is None:
                raise ClickStackError('The selected Source is not visible in this API key\'s source list. Refresh Sources / Webhooks, select the Source and save the configuration.')
            if source.get('kind', 'log') != 'log':
                raise ClickStackError('The selected Source is not a log Source. Select a log Source and save the configuration.')
            if not any(row['id'] == config['webhook_id'] for row in client.list('webhooks')):
                raise ClickStackError('The selected Webhook is not visible in this API key\'s webhook list. Refresh Sources / Webhooks, select the Webhook and save the configuration.')
            if search:
                attached = [row for row in client.list('alerts') if row.get('savedSearchId') == publication.saved_search_id]
                if any(row.get('id') != publication.alert_id for row in attached):
                    raise ClickStackConflict('Another alert uses this saved search. Detach it before changing the search.')
            snapshot = publication.pending_payload
            search = _write(publication, client, 'saved-searches', 'saved_search_id', snapshot['search'], search is not None)
            snapshot = {**publication.pending_payload, 'alert': {**snapshot['alert'], 'savedSearchId': publication.saved_search_id}}
            _checkpoint(publication, pending_payload=snapshot)
            alert = _write(publication, client, 'alerts', 'alert_id', snapshot['alert'], alert is not None)
            if not _matches(search, alert, snapshot):
                raise ClickStackError('ClickStack did not confirm the complete published configuration. Refresh before retrying.')
        elif action == 'delete':
            if alert:
                client.request('DELETE', f'alerts/{publication.alert_id}')
                if client.get('alerts', publication.alert_id):
                    raise ClickStackError('ClickStack did not confirm alert deletion.')
            if search:
                if any(row.get('savedSearchId') == publication.saved_search_id for row in client.list('alerts')):
                    raise ClickStackConflict('Other alerts use this saved search. It was not deleted.')
                client.request('DELETE', f'saved-searches/{publication.saved_search_id}')
                if client.get('saved-searches', publication.saved_search_id):
                    raise ClickStackError('ClickStack did not confirm saved search deletion.')

        with transaction.atomic():
            current = ClickStackRulePublication.objects.select_for_update().get(pk=publication.pk)
            if current.operation_id != publication.operation_id:
                raise ClickStackConflict()
            if action == 'delete':
                current.delete()
            else:
                snapshot = current.pending_payload
                if snapshot and _matches(search, alert, snapshot):
                    current.published_version = snapshot['version']
                    current.published_source_hash = snapshot['source_hash']
                    current.published_config = snapshot['config']
                    current.published_query = snapshot['query']
                    current.published_parameters = {'search': snapshot['search'], 'alert': snapshot['alert']}
                current.status = ('synced' if _matches(search, alert, current.published_parameters)
                                  else 'partial' if search and not alert else 'missing' if not search and not alert else 'drifted')
                current.message = '' if current.status == 'synced' else 'Remote resources are missing or differ from the published configuration.'
                current.pending_payload = {}
                current.operation_id = None
                current.busy_until = None
                current.updated_by = actor
                current.save()
            record.status = 'success'
            record.remote_id = publication.saved_search_id
            record.remote_rule_id = publication.alert_id
            record.save(update_fields=['status', 'remote_id', 'remote_rule_id'])
            AuditService.log_from_request(request, event_type=AuditLog.EventType.ACTIVITY,
                status=AuditLog.Status.SUCCESS, user_email=getattr(request.user, 'email', ''),
                metadata={'action': f'clickstack_rule_{action}', **record.payload, 'integration_id': str(publication.integration_id)})
        return None if action == 'delete' else current
    except (ClickStackError, ClickStackConflict) as exc:
        message = str(exc.detail)[:255]
        with transaction.atomic():
            ClickStackRulePublication.objects.filter(pk=publication.pk, operation_id=publication.operation_id).update(
                status='pending_sync', message=message, operation_id=None, busy_until=None,
            )
            record.status, record.message = 'failed', message
            record.save(update_fields=['status', 'message'])
            AuditService.log_from_request(request, event_type=AuditLog.EventType.ACTIVITY,
                status=AuditLog.Status.FAILURE, user_email=getattr(request.user, 'email', ''),
                metadata={'action': f'clickstack_rule_{action}', **record.payload, 'integration_id': str(publication.integration_id)})
        raise
