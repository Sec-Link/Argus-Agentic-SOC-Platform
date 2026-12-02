import uuid

from django.conf import settings
from django.db import migrations


def backfill_public_ids(apps, schema_editor):
    User = apps.get_model(*settings.AUTH_USER_MODEL.split("."))
    Profile = apps.get_model("accounts", "UserAuthProfile")
    for user in User.objects.filter(user_auth_profile__isnull=True).iterator():
        Profile.objects.create(user=user, public_id=uuid.uuid4())
    # AddField gave every existing row the same default value; give each profile its own.
    for profile in Profile.objects.all().iterator():
        profile.public_id = uuid.uuid4()
        profile.save(update_fields=["public_id"])


class Migration(migrations.Migration):
    # Data changes and the ALTER TABLE that follows must not share a transaction on PostgreSQL
    # ("pending trigger events"), so this step lives in its own migration.
    dependencies = [
        ("accounts", "0008_userauthprofile_public_id"),
    ]

    operations = [
        migrations.RunPython(backfill_public_ids, migrations.RunPython.noop),
    ]
