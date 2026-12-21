from django.contrib import admin

from .models import AlertTriageModel, AlertTriagePrediction


@admin.register(AlertTriageModel)
class AlertTriageModelAdmin(admin.ModelAdmin):
    list_display = ('id', 'name', 'algorithm', 'n_samples', 'n_positive', 'is_active', 'created_at')
    exclude = ('artifact',)
    readonly_fields = ('artifact_sha256', 'sklearn_version', 'metrics', 'params', 'feature_names')


@admin.register(AlertTriagePrediction)
class AlertTriagePredictionAdmin(admin.ModelAdmin):
    list_display = ('id', 'alert', 'model', 'score', 'verdict', 'created_at')
    list_select_related = ('alert', 'model')
    raw_id_fields = ('alert', 'model')
