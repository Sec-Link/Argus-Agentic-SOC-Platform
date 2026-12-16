"""Isolated ticket tests: no dotenv, shared databases or background services."""

SECRET_KEY = 'synthetic-ticket-test-key-not-for-deployment'
USE_TZ = True
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'
INSTALLED_APPS = [
    'django.contrib.auth', 'django.contrib.contenttypes',
    'tickets',
]
DATABASES = {'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}}
ROOT_URLCONF = __name__
urlpatterns = []
PASSWORD_HASHERS = ['django.contrib.auth.hashers.MD5PasswordHasher']