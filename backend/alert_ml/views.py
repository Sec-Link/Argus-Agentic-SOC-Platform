"""Alert ML triage API.

Scores are advisory. No endpoint here changes alerts, tickets or assets;
training only creates an inactive version, and activation is a separate,
separately-permissioned step.
"""
import logging

from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import HasDjangoPermissions

from .dataset import resolve_alert_pks
from .models import AlertTriageModel, AlertTriagePrediction
from .serializers import (
    AlertTriageModelSerializer,
    AlertTriagePredictionSerializer,
    PredictRequestSerializer,
    TrainRequestSerializer,
)
from .services import (
    NoActiveModelError,
    TrainingConfig,
    activate_model,
    predict_alerts,
    train_model,
)
from .training import InsufficientDataError

logger = logging.getLogger(__name__)

MAX_LIST = 100


class ModelListView(APIView):
    permission_classes = [IsAuthenticated, HasDjangoPermissions]
    required_permissions = {'GET': 'alert_ml.view_alerttriagemodel'}

    def get(self, request):
        models = AlertTriageModel.objects.defer('artifact')[:MAX_LIST]
        return Response(AlertTriageModelSerializer(models, many=True).data)


class ModelTrainView(APIView):
    permission_classes = [IsAuthenticated, HasDjangoPermissions]
    required_permissions = {'POST': 'alert_ml.add_alerttriagemodel'}

    def post(self, request):
        body = TrainRequestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            model = train_model(TrainingConfig(**body.validated_data), created_by=str(request.user))
        except InsufficientDataError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_422_UNPROCESSABLE_ENTITY)
        except Exception:
            logger.exception('alert_ml: training failed')
            return Response({'detail': 'Model training failed.'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
        return Response(AlertTriageModelSerializer(model).data, status=status.HTTP_201_CREATED)


class ModelActivateView(APIView):
    permission_classes = [IsAuthenticated, HasDjangoPermissions]
    required_permissions = {'POST': 'alert_ml.change_alerttriagemodel'}

    def post(self, request, pk):
        try:
            model = activate_model(pk, activated_by=str(request.user))
        except AlertTriageModel.DoesNotExist:
            return Response({'detail': 'Not found'}, status=status.HTTP_404_NOT_FOUND)
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_409_CONFLICT)
        return Response(AlertTriageModelSerializer(model).data)


class PredictView(APIView):
    permission_classes = [IsAuthenticated, HasDjangoPermissions]
    required_permissions = {'POST': 'alert_ml.add_alerttriageprediction'}

    def post(self, request):
        body = PredictRequestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        pks = resolve_alert_pks(alert_ids=body.validated_data['alert_ids'])
        if not pks:
            return Response({'detail': 'No matching alerts.'}, status=status.HTTP_404_NOT_FOUND)
        try:
            predictions = predict_alerts(pks)
        except NoActiveModelError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_409_CONFLICT)
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception:
            logger.exception('alert_ml: prediction failed')
            return Response({'detail': 'Alert scoring failed.'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
        return Response(AlertTriagePredictionSerializer(predictions, many=True).data)


class PredictionListView(APIView):
    permission_classes = [IsAuthenticated, HasDjangoPermissions]
    required_permissions = {'GET': 'alert_ml.view_alerttriageprediction'}

    def get(self, request):
        alert_id = (request.query_params.get('alert_id') or '').strip()
        if not alert_id:
            return Response({'detail': 'alert_id is required'}, status=status.HTTP_400_BAD_REQUEST)
        qs = (
            AlertTriagePrediction.objects.select_related('alert')
            .filter(alert__alert_id=alert_id)
            .order_by('-created_at')[:MAX_LIST]
        )
        return Response(AlertTriagePredictionSerializer(qs, many=True).data)
