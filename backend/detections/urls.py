from django.urls import path

from .kibana_views import KibanaConnectorsView, KibanaDetectionRuleDetailView, KibanaDetectionRulePreviewView, KibanaDetectionRuleVersionsView, KibanaDetectionRulesView, KibanaRulesSyncView
from .splunk_views import SplunkPublicationDetailView, SplunkPublicationsView
from .clickstack_views import ClickStackPublicationDetailView, ClickStackPublicationsView
from .views import (
    DetectionDeploymentListCreateView,
    DetectionMappingExportView,
    DetectionMappingListView,
    DetectionMappingUploadView,
    DetectionRuleDetailView,
    DetectionRuleCompileView,
    DetectionRuleExportView,
    DetectionRulesView,
    DetectionRuleUploadView,
)

urlpatterns = [
    # Publish/remote rule APIs (legacy `kibana/*` paths kept for compatibility)
    path("publish/rules/", KibanaDetectionRulesView.as_view(), name="publish-detection-rules"),
    path("publish/rules/sync/", KibanaRulesSyncView.as_view(), name="publish-detection-rules-sync"),
    path("publish/rules/preview/", KibanaDetectionRulePreviewView.as_view(), name="publish-detection-rule-preview"),
    path("publish/rules/<str:rule_id>/", KibanaDetectionRuleDetailView.as_view(), name="publish-detection-rule-detail"),
    path("publish/rules/<str:rule_id>", KibanaDetectionRuleDetailView.as_view()),
    path("publish/rules/<str:rule_id>/versions/", KibanaDetectionRuleVersionsView.as_view(), name="publish-detection-rule-versions"),
    path("publish/rules/<str:rule_id>/rollback/", KibanaDetectionRuleVersionsView.as_view()),
    path("publish/connectors/", KibanaConnectorsView.as_view(), name="publish-connectors"),

    # Local rule APIs
    path("rules/", DetectionRulesView.as_view(), name="detection-rules"),
    path("rules/upload/", DetectionRuleUploadView.as_view(), name="detection-rules-upload"),
    path("rules/export/", DetectionRuleExportView.as_view(), name="detection-rules-export"),
    path("rules/compile/", DetectionRuleCompileView.as_view(), name="detection-rule-compile"),
    path("mappings/", DetectionMappingListView.as_view(), name="detection-mappings"),
    path("mappings/upload/", DetectionMappingUploadView.as_view(), name="detection-mappings-upload"),
    path("mappings/export/", DetectionMappingExportView.as_view(), name="detection-mappings-export"),
    path("deployments/", DetectionDeploymentListCreateView.as_view(), name="detection-deployments"),
    path("rules/<path:rule_id>/clickstack/", ClickStackPublicationsView.as_view(), name="clickstack-rule-publications"),
    path("rules/<path:rule_id>/clickstack/<uuid:publication_id>/", ClickStackPublicationDetailView.as_view(), name="clickstack-rule-publication"),
    path("rules/<path:rule_id>/splunk/", SplunkPublicationsView.as_view(), name="splunk-rule-publications"),
    path("rules/<path:rule_id>/splunk/<uuid:publication_id>/", SplunkPublicationDetailView.as_view(), name="splunk-rule-publication"),
    path("rules/<path:rule_id>/", DetectionRuleDetailView.as_view(), name="detection-rule-detail"),
    path("rules/<path:rule_id>", DetectionRuleDetailView.as_view()),
]
