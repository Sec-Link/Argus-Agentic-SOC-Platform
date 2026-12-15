from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('detections', '0010_clickstack_rule_publication')]

    operations = [
        migrations.AddField(
            model_name='localdetectionfieldmapping',
            name='clickstack_field',
            field=models.CharField(max_length=255, blank=True, default=''),
        ),
    ]
