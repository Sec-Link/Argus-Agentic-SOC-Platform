"""Bounded HyperDX External API v2 requests, separate from ClickHouse SQL."""

import json
import re
import time

import requests
from rest_framework.exceptions import APIException

from .http_client import ConnectorHttpError, connector_request


RESOURCE_ID = r'^[a-fA-F0-9]{24}$'


class ClickStackError(APIException):
    status_code = 502
    default_detail = 'ClickStack request failed. Refresh the remote state before retrying.'

    def __init__(self, detail=None, *, uncertain=True):
        super().__init__(detail)
        self.uncertain = uncertain


def resource_id(value):
    if not isinstance(value, str) or not re.fullmatch(RESOURCE_ID, value):
        raise ClickStackError('ClickStack returned an invalid resource ID.')
    return value


class ClickStackClient:
    def __init__(self, config):
        self.config = config

    def request(self, method, path, *, payload=None, params=None, missing_ok=False):
        started = time.monotonic()
        try:
            with connector_request(
                method, self.config['host'] + '/api/v2/' + path,
                headers={'Authorization': 'Bearer ' + self.config['api_key'], 'Accept': 'application/json'},
                json=payload, params=params, verify=self.config['verify_certs'],
                timeout=(5, 15), stream=True,
            ) as response:
                if response.status_code == 404 and missing_ok and method == 'GET':
                    return None
                if not 200 <= response.status_code < 300:
                    raise ClickStackError(
                        f'ClickStack returned HTTP {response.status_code}. Check the API v2 URL, permissions and resource configuration.',
                        uncertain=not (400 <= response.status_code < 500 and response.status_code != 408),
                    )
                raw = bytearray()
                for chunk in response.iter_content(65536):
                    raw.extend(chunk)
                    if len(raw) > 2 * 1024 * 1024 or time.monotonic() - started > 20:
                        raise ClickStackError('ClickStack response exceeded the size or time limit.')
                if method == 'DELETE':
                    return None
                result = json.loads(raw)
                if not isinstance(result, dict) or 'data' not in result:
                    raise ValueError
                return result
        except ConnectorHttpError as exc:
            raise ClickStackError(str(exc)) from None
        except requests.exceptions.SSLError:
            raise ClickStackError('ClickStack TLS certificate verification failed.') from None
        except (requests.RequestException, OSError, ValueError):
            raise ClickStackError('ClickStack request failed or returned invalid JSON. Refresh before retrying.') from None

    def get(self, collection, identifier):
        result = self.request('GET', f'{collection}/{resource_id(identifier)}', missing_ok=True)
        if result is None:
            return None
        data = result['data']
        if not isinstance(data, dict) or data.get('id') != identifier:
            raise ClickStackError('ClickStack returned an unexpected resource.')
        return data

    def list(self, collection):
        rows = []
        started = time.monotonic()
        for offset in range(0, 10000, 1000):
            if time.monotonic() - started > 25:
                raise ClickStackError('ClickStack resource discovery exceeded the time limit.')
            result = self.request('GET', collection, params={'limit': 1000, 'offset': offset})
            page = result['data']
            if not isinstance(page, list) or len(page) > 1000 or any(not isinstance(row, dict) for row in page):
                raise ClickStackError('ClickStack returned an invalid resource list.')
            for row in page:
                resource_id(row.get('id'))
            rows.extend(page)
            meta = result.get('meta')
            if meta is not None and not isinstance(meta, dict):
                raise ClickStackError('ClickStack returned invalid pagination metadata.')
            total = (meta or {}).get('total')
            if total is not None and (type(total) is not int or total < 0):
                raise ClickStackError('ClickStack returned invalid pagination metadata.')
            if total is not None and len(rows) >= total:
                return rows
            if len(page) < 1000 and total is None:
                return rows
            if len(page) == 0:
                raise ClickStackError('ClickStack pagination changed. Retry discovery.')
        raise ClickStackError('ClickStack resource discovery exceeded 10000 entries. Narrow the API key scope.')


def discover(config):
    client = ClickStackClient(config)
    # Never expose connection settings, webhook URLs, headers or raw upstream bodies.
    return {
        'ok': True, 'status': 200,
        'sources': [{'id': row['id'], 'name': str(row.get('name') or row['id'])[:512]}
                    for row in client.list('sources') if row.get('kind', 'log') == 'log'],
        'webhooks': [{'id': row['id'], 'name': str(row.get('name') or row['id'])[:512]}
                     for row in client.list('webhooks')],
    }
