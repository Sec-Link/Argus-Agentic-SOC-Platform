from django.db import models
from django.db.models import Q


class AlertTriageModel(models.Model):
    """One trained version of the alert true-positive classifier.

    Training never activates a version on its own: an operator reviews the
    holdout metrics and activates it explicitly (at most one active version).
    """

    name = models.CharField(max_length=128, default='alert-tp-classifier')
    algorithm = models.CharField(max_length=64)
    feature_schema_version = models.IntegerField()
    feature_names = models.JSONField(default=list)
    # Training configuration: label policy, windows, hyper-parameters.
    params = models.JSONField(default=dict)
    # Holdout metrics, baseline comparison, feature importances.
    metrics = models.JSONField(default=dict)
    n_samples = models.IntegerField(default=0)
    n_positive = models.IntegerField(default=0)
    data_start = models.DateTimeField(null=True, blank=True)
    data_end = models.DateTimeField(null=True, blank=True)
    # Default decision threshold for the verdict shown with a score.
    threshold = models.FloatField(default=0.5)

    # Serialized estimator. Only this service writes it; the hash is checked
    # before every load to detect corruption or out-of-band edits.
    artifact = models.BinaryField()
    artifact_sha256 = models.CharField(max_length=64)
    sklearn_version = models.CharField(max_length=32)

    is_active = models.BooleanField(default=False, db_index=True)
    activated_at = models.DateTimeField(null=True, blank=True)
    activated_by = models.CharField(max_length=150, blank=True, default='')
    created_by = models.CharField(max_length=150, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'alert_ml_model'
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['is_active'], condition=Q(is_active=True), name='alert_ml_single_active_model',
            ),
        ]

    def __str__(self):
        return f'{self.name} v{self.pk} ({"active" if self.is_active else "inactive"})'


class AlertTriagePrediction(models.Model):
    """Advisory true-positive score for one alert from one model version."""

    VERDICT_LIKELY_TP = 'likely_true_positive'
    VERDICT_LIKELY_FP = 'likely_false_positive'
    VERDICT_CHOICES = [
        (VERDICT_LIKELY_TP, 'Likely True Positive'),
        (VERDICT_LIKELY_FP, 'Likely False Positive'),
    ]

    alert = models.ForeignKey('alerts.Alert', on_delete=models.CASCADE, related_name='ml_predictions')
    model = models.ForeignKey(AlertTriageModel, on_delete=models.CASCADE, related_name='predictions')
    score = models.FloatField()
    threshold = models.FloatField()
    verdict = models.CharField(max_length=32, choices=VERDICT_CHOICES)
    # Numeric feature values used for the score (no raw alert content).
    features = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'alert_ml_prediction'
        constraints = [
            models.UniqueConstraint(fields=['alert', 'model'], name='alert_ml_unique_alert_model'),
        ]
        indexes = [models.Index(fields=['alert', '-created_at'])]
