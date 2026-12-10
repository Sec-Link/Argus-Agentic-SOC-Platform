from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIRequestFactory

from .models import Task, TaskRun
from .serializers import TaskSerializer
from .views import TaskRunViewSet, TaskViewSet


class LatestRunTests(TestCase):
    def setUp(self):
        self.now = timezone.now()
        self.quiet = Task.objects.create(name='quiet-task', task_type='sync', schedule='0 0 * * *', config={})
        self.busy = Task.objects.create(name='busy-task', task_type='sync', schedule='* * * * *', config={})
        TaskRun.objects.create(task=self.quiet, status='success', started_at=self.now - timedelta(days=30))
        for i in range(5):
            TaskRun.objects.create(task=self.busy, status='failed', started_at=self.now - timedelta(minutes=i))

    def test_latest_run_survives_other_tasks_flooding_the_global_list(self):
        view = TaskViewSet(request=APIRequestFactory().get('/'), action='list', format_kwarg=None)
        rows = {t.name: TaskSerializer(t).data for t in view.get_queryset()}
        self.assertEqual(rows['quiet-task']['latest_run']['status'], 'success')
        self.assertEqual(rows['busy-task']['latest_run']['status'], 'failed')

    def test_task_without_runs_has_no_latest_run(self):
        empty = Task.objects.create(name='empty-task', task_type='sync', schedule='0 0 * * *', config={})
        self.assertIsNone(TaskSerializer(empty).data['latest_run'])

    def test_runs_can_be_requested_per_task_beyond_a_global_cap(self):
        request = APIRequestFactory().get('/', {'task': str(self.quiet.id), 'limit': '2'})
        response = TaskRunViewSet.as_view({'get': 'list'})(request)
        self.assertEqual([r['status'] for r in response.data], ['success'])
