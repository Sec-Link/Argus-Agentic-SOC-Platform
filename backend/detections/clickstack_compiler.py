"""Compile a deliberately limited Sigma subset for HyperDX's Lucene dialect."""

import hashlib
import logging
import re

import yaml
from rest_framework import serializers
from rest_framework.exceptions import ValidationError

from .models import LocalDetectionFieldMapping
from .sigma import _mapping_candidates, _normalize_yaml_for_pysigma

logger = logging.getLogger(__name__)
FIELD = r'^[A-Za-z_][A-Za-z0-9_.]*$'


class ClickStackFieldMappingSerializer(serializers.DictField):
    def __init__(self, **kwargs):
        super().__init__(child=serializers.RegexField(FIELD, max_length=255), **kwargs)

    def to_internal_value(self, data):
        result = super().to_internal_value(data)
        if len(result) > 200 or any(not re.fullmatch(FIELD, key) for key in result):
            raise ValidationError('Use at most 200 literal Sigma field paths.')
        return result


def compile_clickstack(yaml_text, *, field_mapping=None):
    try:
        documents = list(yaml.safe_load_all(yaml_text))
    except (yaml.YAMLError, RecursionError):
        raise ValidationError('Invalid Sigma YAML.') from None
    if (len(documents) != 1 or not isinstance(documents[0], dict) or 'correlation' in documents[0]
            or not isinstance(documents[0].get('detection'), dict)):
        raise ValidationError('ClickStack publishing supports one Sigma event rule, not correlation or multi-document rules.')
    # Older bindings retain per-rule mappings until explicitly replaced centrally.
    mapping = ClickStackFieldMappingSerializer().run_validation(field_mapping or {})
    profiles = [*_mapping_candidates(documents[0]), 'common']
    rows = LocalDetectionFieldMapping.objects.filter(mapping_profile__in=profiles).exclude(clickstack_field='').order_by('id')
    by_profile = {profile: {} for profile in profiles}
    for row in rows:
        by_profile[row.mapping_profile][row.sigma_field] = row.clickstack_field
    for profile in reversed(profiles):
        mapping.update(by_profile[profile])
    mapping = ClickStackFieldMappingSerializer().run_validation(mapping)
    selections = documents[0]['detection']
    condition = selections.get('condition')
    if condition is None or (isinstance(condition, str) and not condition.strip()):
        raise ValidationError('Sigma detection.condition is required. Provide an expression referencing the detection selections.')
    nodes = 0

    def validate_selection(node, depth=0):
        nonlocal nodes
        nodes += 1
        if nodes > 5000:
            raise ValidationError('Sigma detection exceeds the supported complexity.')
        if depth > 20:
            raise ValidationError('Sigma detection nesting exceeds the supported depth.')
        if isinstance(node, dict):
            for key, value in node.items():
                parts = str(key).split('|')
                # Sigma's modifier-only |all key represents AND-linked, unbound keywords.
                keyword_all = parts == ['', 'all']
                if not keyword_all and (len(parts[0]) > 255 or not re.fullmatch(FIELD, parts[0]) or set(parts[1:]) - {'contains', 'startswith', 'endswith', 'all'}):
                    raise ValidationError('ClickStack supports literal field paths and contains/startswith/endswith/all modifiers only.')
                validate_selection(value, depth + 1)
        elif isinstance(node, list):
            if not node or len(node) > 1000:
                raise ValidationError('Sigma lists must contain between 1 and 1000 values.')
            for item in node:
                validate_selection(item, depth + 1)
        elif node is None or not isinstance(node, (str, int, float, bool)):
            raise ValidationError('Null and complex Sigma values are not supported by the ClickStack publisher.')
        elif isinstance(node, str) and not node.strip().strip('*? '):
            raise ValidationError('Empty or match-all detection values cannot be published.')

    for key, value in selections.items():
        if key not in {'condition', 'timeframe'}:
            validate_selection(value)
    if isinstance(selections.get('condition'), list) or 'timeframe' in selections:
        raise ValidationError('Use one event condition; scheduling belongs to the ClickStack alert configuration.')
    try:
        from sigma.backends.elasticsearch.elasticsearch_lucene import LuceneBackend
        from sigma.collection import SigmaCollection
        from sigma.processing.pipeline import ProcessingItem, ProcessingPipeline
        from sigma.processing.transformations import FieldMappingTransformation

        items = [ProcessingItem(transformation=FieldMappingTransformation(mapping=mapping))] if mapping else []
        backend = LuceneBackend(processing_pipeline=ProcessingPipeline(name='Argus ClickStack mappings', items=items))
        queries = backend.convert(SigmaCollection.from_yaml(_normalize_yaml_for_pysigma(yaml_text)))
    except ImportError:
        raise ValidationError('Lucene compiler unavailable. Install the backend requirements.') from None
    except Exception as exc:
        # Compiler messages may contain the full rule and sensitive detection values.
        logger.warning('ClickStack compilation failed: error_type=%s', type(exc).__name__)
        raise ValidationError('Sigma could not be compiled to ClickStack Lucene. Check the rule and field mappings.') from None
    if not isinstance(queries, list) or len(queries) != 1 or not isinstance(queries[0], str) or not queries[0].strip():
        raise ValidationError('The rule must compile to exactly one non-empty Lucene query.')
    query = queries[0].strip()
    if query.strip('()" ') == '*' or len(query) > 8192:
        raise ValidationError('An unrestricted or oversized Lucene query cannot be published.')
    return {'language': 'lucene', 'lucene': query, 'profiles': profiles,
            'query_hash': hashlib.sha256(query.encode('utf-8')).hexdigest()}
