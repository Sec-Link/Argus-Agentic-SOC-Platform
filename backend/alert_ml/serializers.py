from rest_framework import serializers

from .features import BENIGN_AS_NEGATIVE, BENIGN_POLICIES
from .models import AlertTriageModel, AlertTriagePrediction
from .services import DEFAULT_LABEL_WINDOW_DAYS, DEFAULT_WINDOW_DAYS, MAX_PREDICT_BATCH, MAX_WINDOW_DAYS


class AlertTriageModelSerializer(serializers.ModelSerializer):
    class Meta:
        model = AlertTriageModel
        # The artifact itself is never exposed through the API.
        fields = [
            'id', 'name', 'algorithm', 'feature_schema_version', 'feature_names', 'params', 'metrics',
            'n_samples', 'n_positive', 'data_start', 'data_end', 'threshold', 'artifact_sha256',
            'sklearn_version', 'is_active', 'activated_at', 'activated_by', 'created_by', 'created_at',
        ]
        read_only_fields = fields


class TrainRequestSerializer(serializers.Serializer):
    window_days = serializers.IntegerField(min_value=1, max_value=MAX_WINDOW_DAYS, default=DEFAULT_WINDOW_DAYS)
    label_window_days = serializers.IntegerField(
        min_value=7, max_value=MAX_WINDOW_DAYS, default=DEFAULT_LABEL_WINDOW_DAYS,
    )
    benign_policy = serializers.ChoiceField(choices=BENIGN_POLICIES, default=BENIGN_AS_NEGATIVE)
    threshold = serializers.FloatField(min_value=0.01, max_value=0.99, default=0.5)


class PredictRequestSerializer(serializers.Serializer):
    alert_ids = serializers.ListField(
        child=serializers.CharField(max_length=64), allow_empty=False, max_length=MAX_PREDICT_BATCH,
    )


class AlertTriagePredictionSerializer(serializers.ModelSerializer):
    alert_id = serializers.CharField(source='alert.alert_id', read_only=True)
    model_id = serializers.IntegerField(read_only=True)

    class Meta:
        model = AlertTriagePrediction
        fields = ['id', 'alert_id', 'model_id', 'score', 'threshold', 'verdict', 'features', 'created_at']
        read_only_fields = fields
