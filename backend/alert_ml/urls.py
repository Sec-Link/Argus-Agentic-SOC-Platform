from django.urls import path

from .views import ModelActivateView, ModelListView, ModelTrainView, PredictionListView, PredictView

urlpatterns = [
    path('models/', ModelListView.as_view(), name='alert-ml-models'),
    path('models/train/', ModelTrainView.as_view(), name='alert-ml-train'),
    path('models/<int:pk>/activate/', ModelActivateView.as_view(), name='alert-ml-activate'),
    path('predict/', PredictView.as_view(), name='alert-ml-predict'),
    path('predictions/', PredictionListView.as_view(), name='alert-ml-predictions'),
]
