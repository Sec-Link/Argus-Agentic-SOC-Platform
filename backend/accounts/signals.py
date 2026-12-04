from django.contrib.auth import get_user_model
from django.db.models.signals import post_save
from django.dispatch import receiver

from .models import UserAuthProfile


@receiver(post_save, sender=get_user_model())
def ensure_auth_profile(sender, instance, created, raw=False, **kwargs):
    """Every user gets a profile so it always has a public_id for URLs."""
    if created and not raw:
        UserAuthProfile.objects.get_or_create(user=instance)
