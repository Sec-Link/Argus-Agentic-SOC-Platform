import uuid

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('detections', '0009_splunk_rule_publication')]

    operations = [migrations.CreateModel(
        name='ClickStackRulePublication',
        fields=[
            ('id', models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False, serialize=False)),
            ('config', models.JSONField(default=dict)),
            ('saved_search_id', models.CharField(max_length=24, blank=True, default='')),
            ('alert_id', models.CharField(max_length=24, blank=True, default='')),
            ('published_version', models.IntegerField(null=True, blank=True)),
            ('published_source_hash', models.CharField(max_length=64, blank=True, default='')),
            ('published_config', models.JSONField(default=dict)),
            ('published_query', models.TextField(blank=True, default='')),
            ('published_parameters', models.JSONField(default=dict)),
            ('pending_payload', models.JSONField(default=dict)),
            ('status', models.CharField(max_length=32, default='draft')),
            ('message', models.CharField(max_length=255, blank=True, default='')),
            ('operation_id', models.UUIDField(null=True, blank=True)),
            ('busy_until', models.DateTimeField(null=True, blank=True)),
            ('updated_by', models.CharField(max_length=150, blank=True, default='')),
            ('updated_at', models.DateTimeField(auto_now=True)),
            ('rule', models.ForeignKey(to='detections.localdetectionrule', on_delete=django.db.models.deletion.PROTECT, related_name='clickstack_publications')),
            ('integration', models.ForeignKey(to='integrations.integration', on_delete=django.db.models.deletion.PROTECT, related_name='clickstack_publications')),
        ],
        options={
            'db_table': 'detection_clickstack_publication',
            'constraints': [models.UniqueConstraint(fields=('rule', 'integration'), name='unique_clickstack_rule_target')],
        },
    )]
