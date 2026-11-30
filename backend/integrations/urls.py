"""integrations URLs — mounted at /api/v1/integrations/."""
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    IntegrationViewSet,
    integrations_preview_es_mapping,
    preview_es_index,
    test_es_connection,
    test_clickhouse_connection,
    test_clickstack_connection,
    test_splunk_connection,
    test_splunk_publisher_connection,
)

app_name = 'integrations'

router = DefaultRouter()
router.register(r'', IntegrationViewSet, basename='integration')

# Custom function-view endpoints intentionally have no trailing slash to match
# existing client URLs and to avoid colliding with the router's detail route
# (which requires a trailing slash).
urlpatterns = [
    path('test_es', test_es_connection, name='test_es'),
    path('test_clickhouse', test_clickhouse_connection, name='test_clickhouse'),
    path('test_clickstack', test_clickstack_connection, name='test_clickstack'),
    path('test_splunk', test_splunk_connection, name='test_splunk'),
    path('test_splunk_publisher', test_splunk_publisher_connection, name='test_splunk_publisher'),
    path('preview_es', preview_es_index, name='preview_es'),
    path('preview_es_mapping', integrations_preview_es_mapping, name='preview_es_mapping'),
    path('', include(router.urls)),
]
