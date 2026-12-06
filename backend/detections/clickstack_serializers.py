import hashlib

from rest_framework import serializers

from integrations.clickstack import RESOURCE_ID
from .clickstack_compiler import ClickStackFieldMappingSerializer
from .models import ClickStackRulePublication


class ClickStackRuleConfigSerializer(serializers.Serializer):
    source_id = serializers.RegexField(RESOURCE_ID)
    webhook_id = serializers.RegexField(RESOURCE_ID)
    interval = serializers.ChoiceField(choices=['1m', '5m', '15m', '30m', '1h', '6h', '12h', '1d'], default='5m')
    threshold_type = serializers.ChoiceField(choices=['above', 'above_exclusive', 'below', 'below_or_equal', 'equal', 'not_equal'], default='above')
    threshold = serializers.IntegerField(min_value=0, max_value=1000000, default=1)
    field_mapping = ClickStackFieldMappingSerializer(required=False)


class ClickStackPublicationSaveSerializer(serializers.Serializer):
    integration_id = serializers.UUIDField()
    config = ClickStackRuleConfigSerializer()


class ClickStackPublicationActionSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=['publish', 'refresh'])
    expected_version = serializers.IntegerField(min_value=1, required=False)
    expected_query_hash = serializers.RegexField(r'^[a-f0-9]{64}$', required=False)
    expected_source_id = serializers.RegexField(RESOURCE_ID, required=False)
    confirm_active = serializers.BooleanField(default=False)

    def validate(self, data):
        if data['action'] == 'publish':
            if 'expected_version' not in data:
                raise serializers.ValidationError({'expected_version': 'The current local rule version is required.'})
            if not data['confirm_active']:
                raise serializers.ValidationError({'confirm_active': 'Confirm that publishing can immediately evaluate and send notifications.'})
            if 'expected_query_hash' not in data:
                raise serializers.ValidationError({'expected_query_hash': 'Preview the query before publishing.'})
            if 'expected_source_id' not in data:
                raise serializers.ValidationError({'expected_source_id': 'Confirm the selected Source before publishing.'})
        return data


class ClickStackPublicationSerializer(serializers.ModelSerializer):
    integration_id = serializers.UUIDField(read_only=True)
    integration_name = serializers.CharField(source='integration.name', read_only=True)
    rule_version = serializers.IntegerField(source='rule.version', read_only=True)
    config_changed = serializers.SerializerMethodField()
    rule_changed = serializers.SerializerMethodField()

    class Meta:
        model = ClickStackRulePublication
        fields = ['id', 'integration_id', 'integration_name', 'rule_version', 'config',
                  'saved_search_id', 'alert_id', 'published_version', 'published_query',
                  'status', 'message', 'config_changed', 'rule_changed', 'updated_at']

    def get_config_changed(self, instance):
        return instance.config != instance.published_config

    def get_rule_changed(self, instance):
        source = str(instance.rule.payload.get('yaml') or '')
        return hashlib.sha256(source.encode()).hexdigest() != instance.published_source_hash
