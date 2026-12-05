"""Isolated detection tests: no dotenv, shared databases or background services."""

SECRET_KEY = 'synthetic-detection-test-key-not-for-deployment'
USE_TZ = True
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'
INSTALLED_APPS = [
    'django.contrib.auth', 'django.contrib.contenttypes', 'rest_framework',
    'accounts', 'integrations', 'detections',
]
DATABASES = {'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}}
MIGRATION_MODULES = {app: None for app in ('accounts', 'integrations', 'detections')}
ROOT_URLCONF = __name__
urlpatterns = []
PASSWORD_HASHERS = ['django.contrib.auth.hashers.MD5PasswordHasher']
REST_FRAMEWORK = {'DEFAULT_AUTHENTICATION_CLASSES': [], 'UNAUTHENTICATED_USER': None}
