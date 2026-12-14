"""
Workflow API Views

REST API endpoints for managing workflows, executions, and actions.
"""
import os
import re
import logging
from typing import Any, Dict

from django.db import transaction
from django.db.models import Count, OuterRef, Prefetch, Q, Subquery
from django.db.models.functions import Coalesce
from django.utils import timezone
from django.utils.text import slugify

from rest_framework import permissions, status, viewsets
from rest_framework.authentication import TokenAuthentication, get_authorization_header
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from .actions import ActionRegistry
from .engine import WorkflowExecutionUnavailable, execute_workflow
from .models import (
    ActionTemplate,
    PrefectDeployment,
    SavedWorkflowNode,
    Workflow,
    WorkflowExecution,
    WorkflowStep,
    WorkflowSchedule,
    TicketWorkflowBinding,
)
from .serializers import (
    ActionTemplateSerializer,
    SavedWorkflowNodeSerializer,
    WorkflowCreateSerializer,
    WorkflowDetailSerializer,
    WorkflowExecuteSerializer,
    WorkflowExecutionDetailSerializer,
    WorkflowExecutionFilterSerializer,
    WorkflowExecutionListSerializer,
    RuntimeRegistrationSerializer,
    RuntimeSnapshotSerializer,
    WorkflowListSerializer,
    WorkflowStepCreateSerializer,
    WorkflowStepSerializer,
    WorkflowScheduleSerializer,
    TicketWorkflowBindingSerializer,
)
from . import prefect_client
from .deployment_registry import require_deployment
from .parameter_binder import bind_workflow_parameters
from .ticket_invocation import dispatch_ticket_event, find_callable_workflows, get_ticket_workplan, invoke_workflow_from_ticket
from .worker_auth import IsWorkflowWorkerOrAdmin, WorkflowWorkerAuthentication


logger = logging.getLogger(__name__)


def _workflow_list_queryset(queryset):
    # Separate counts avoid multiplying steps by executions in a joined aggregate.
    step_counts = (WorkflowStep.objects.filter(workflow_id=OuterRef('pk')).order_by()
                   .values('workflow_id').annotate(total=Count('pk')).values('total'))
    execution_counts = (WorkflowExecution.objects.filter(workflow_id=OuterRef('pk')).order_by()
                        .values('workflow_id').annotate(total=Count('pk')).values('total'))
    latest_execution = WorkflowExecution.objects.order_by('-created_at').only(
        'id', 'workflow_id', 'status', 'started_at', 'completed_at',
    )[:1]
    return (queryset.select_related('created_by', 'published_revision')
            .defer('published_revision__manifest')
            .annotate(_step_count=Coalesce(Subquery(step_counts), 0),
                      _execution_count=Coalesce(Subquery(execution_counts), 0))
            .prefetch_related(Prefetch('executions', queryset=latest_execution, to_attr='_latest_executions')))


def _sync_schedule(schedule):
    from .prefect_dispatcher import sync_schedule

    try:
        sync_schedule(schedule)
    except (OSError, ValueError, TypeError, KeyError, prefect_client.PrefectAPIError, prefect_client.PrefectConfigError) as exc:
        raise ValidationError({'schedule': str(exc)}) from exc


def _sync_saved_schedule(schedule_id):
    try:
        _sync_schedule(schedule_id)
    except ValidationError as exc:
        raise ValidationError({
            'schedule': f'Plan {schedule_id} was saved but Prefect synchronization failed. Retry or delete this plan. {exc.detail["schedule"]}'
        }) from exc


def _sync_saved_schedules(schedule_ids):
    errors = []
    for schedule_id in schedule_ids:
        try:
            _sync_saved_schedule(schedule_id)
        except ValidationError as exc:
            errors.append(str(exc.detail['schedule']))
    if errors:
        raise ValidationError({'schedule': errors})


class StaffTokenAuthentication(TokenAuthentication):
    """Keep internal endpoint authentication failures consistently at 403."""

    def authenticate_header(self, request):
        header = get_authorization_header(request).split()
        if header and header[0].lower() == b'workflowworker':
            return 'WorkflowWorker'
        return None


class ActionTemplateViewSet(viewsets.ModelViewSet):
    queryset = ActionTemplate.objects.all()
    serializer_class = ActionTemplateSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        queryset = ActionTemplate.objects.all()

        category = self.request.query_params.get('category')
        if category:
            queryset = queryset.filter(category=category)

        is_active = self.request.query_params.get('is_active')
        if is_active is not None:
            queryset = queryset.filter(is_active=is_active.lower() == 'true')

        return queryset

    @action(detail=False, methods=['get'])
    def available_actions(self, request):
        return Response(ActionRegistry.get_action_info())

    @action(detail=False, methods=['post'], url_path='bootstrap-presets')
    def bootstrap_presets(self, request):
        presets = [
            {
                'action_type': 'block_ip',
                'name': 'Block IP (Isolation)',
                'description': 'Block a suspicious IP on the security device',
                'category': 'containment',
            },
            {
                'action_type': 'disable_user',
                'name': 'Disable User (Isolation)',
                'description': 'Disable a compromised user account',
                'category': 'containment',
            },
            {
                'action_type': 'send_email',
                'name': 'Security Alert Email',
                'description': 'Send a security notification email',
                'category': 'notification',
            },
            {
                'action_type': 'send_notification',
                'name': 'Slack / Feishu / Wecom Notification',
                'description': 'Send a security notification to Slack, Feishu, or Wecom',
                'category': 'notification',
            },
            {
                'action_type': 'api_call',
                'name': 'API Call',
                'description': 'Call an HTTP API with configurable request data',
                'category': 'notification',
            },
        ]

        info = {item['action_type']: item for item in ActionRegistry.get_action_info()}
        created = 0
        updated = 0
        for preset in presets:
            action_type = preset['action_type']
            meta = info.get(action_type, {})
            defaults = {
                'name': preset['name'],
                'description': preset['description'],
                'category': preset['category'],
                'config_schema': meta.get('config_schema', {}),
                'is_active': True,
            }
            obj, was_created = ActionTemplate.objects.update_or_create(
                action_type=action_type,
                defaults=defaults,
            )
            if was_created:
                created += 1
            else:
                updated += 1

        return Response({'created': created, 'updated': updated})


class WorkflowViewSet(viewsets.ModelViewSet):
    queryset = Workflow.objects.all()
    permission_classes = [permissions.IsAuthenticated]

    def get_serializer_class(self):
        if self.action == 'list':
            return WorkflowListSerializer
        if self.action in ['create', 'update', 'partial_update']:
            return WorkflowCreateSerializer
        return WorkflowDetailSerializer

    def get_queryset(self):
        queryset = Workflow.objects.select_related('published_revision').defer('published_revision__manifest')

        trigger_type = self.request.query_params.get('trigger_type')
        if trigger_type:
            queryset = queryset.filter(trigger_type=trigger_type)

        is_active = self.request.query_params.get('is_active')
        if is_active is not None:
            queryset = queryset.filter(is_active=is_active.lower() == 'true')

        is_draft = self.request.query_params.get('is_draft')
        if is_draft is not None:
            queryset = queryset.filter(is_draft=is_draft.lower() == 'true')

        search = self.request.query_params.get('search')
        if search:
            queryset = queryset.filter(Q(name__icontains=search) | Q(description__icontains=search))

        if self.action == 'list':
            queryset = _workflow_list_queryset(queryset)
        return queryset

    @action(detail=True, methods=['post'])
    def clone(self, request, pk=None):
        if not isinstance(request.data, dict):
            raise ValidationError({'name': 'Expected an object.'})
        name = request.data.get('name')
        if name is not None:
            if not isinstance(name, str) or not name.strip() or len(name.strip()) > 200:
                raise ValidationError({'name': 'Enter a name of 1 to 200 characters.'})
            name = name.strip()
        workflow = self.get_object().clone(new_name=name, user=request.user)
        return Response(WorkflowDetailSerializer(workflow).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], url_path='set-schedule-active')
    @transaction.atomic
    def set_schedule_active(self, request, pk=None):
        if not isinstance(request.data, dict):
            raise ValidationError({'error': 'Expected an object.'})
        active = request.data.get('is_active')
        if not isinstance(active, bool):
            raise ValidationError({'error': 'is_active must be a boolean.'})
        workflow = Workflow.objects.select_for_update().get(pk=self.get_object().pk)
        if workflow.trigger_type != 'scheduled':
            raise ValidationError({'error': 'Only scheduled workflows can use this switch.'})
        if active:
            if workflow.execution_engine != 'prefect':
                return Response({'error': 'Scheduled workflows require Prefect execution.'}, status=409)
            if not workflow.published_revision_id:
                return Response({'error': 'Publish the workflow once before enabling its schedule.'}, status=409)
            try:
                require_deployment(workflow.prefect_deployment_id)
            except ValueError as exc:
                return Response({'error': str(exc)}, status=409)
            if not workflow.schedule_cron and not workflow.schedules.filter(is_active=True).exists():
                return Response({'error': 'Configure and enable a schedule before enabling this workflow.'}, status=409)
        if workflow.is_active != active:
            workflow.is_active = active
            workflow.save(update_fields=['is_active'])
        self._sync_default_schedule(workflow, sync=False)
        if active and not workflow.schedules.filter(is_active=True).exists():
            raise ValidationError({'error': 'No enabled schedule is available for this workflow.'})
        schedule_ids = list(workflow.schedules.values_list('pk', flat=True))
        transaction.on_commit(lambda: _sync_saved_schedules(schedule_ids))
        return Response(WorkflowListSerializer(workflow).data)

    @action(detail=True, methods=['post'], url_path='execute')
    def execute(self, request, pk=None):
        workflow = self.get_object()
        serializer = WorkflowExecuteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            execution = execute_workflow(
                workflow=workflow,
                trigger_source=serializer.validated_data.get('trigger_source', 'manual'),
                trigger_data=serializer.validated_data.get('trigger_data', {}),
                executed_by=request.user if request.user.is_authenticated else None,
            )
        except WorkflowExecutionUnavailable as exc:
            return Response({'error': str(exc)}, status=status.HTTP_409_CONFLICT)
        response = WorkflowExecutionDetailSerializer(execution)
        return Response(response.data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['get'], url_path='export')
    def export_published(self, request, pk=None):
        """Download the last published manifest with secrets kept encrypted."""
        workflow = self.get_object()
        from .publisher import build_published_export

        try:
            payload, pointer = build_published_export(workflow)
        except FileNotFoundError:
            return Response(
                {'error': 'Workflow must be published before it can be exported.'},
                status=status.HTTP_409_CONFLICT,
            )
        except (OSError, ValueError, TypeError, KeyError) as exc:
            return Response(
                {'error': f'Published workflow manifest is unavailable or invalid: {exc}'},
                status=status.HTTP_409_CONFLICT,
            )

        version = int(pointer.get('current_version') or 0)
        filename = f'{slugify(workflow.name) or "workflow"}-published-v{version}.json'
        response = Response(payload, content_type='application/json')
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        return response

    def _sync_default_schedule(self, workflow: Workflow, *, sync=True) -> None:
        schedule = WorkflowSchedule.objects.filter(workflow=workflow, name='default').first()
        if workflow.trigger_type != 'scheduled' or not workflow.schedule_cron:
            if schedule and schedule.is_active:
                schedule.is_active = False
                schedule.sync_status = 'pending'
                schedule.last_error = ''
                schedule.save(update_fields=['is_active', 'sync_status', 'last_error'])
                if sync:
                    transaction.on_commit(lambda: _sync_saved_schedule(schedule.pk))
            return

        if schedule and schedule.cron == workflow.schedule_cron and schedule.is_active == workflow.is_active:
            return
        if schedule is None:
            from .publisher import get_published_state

            # A draft can hold its Cron before it has an executable published version.
            if not workflow.prefect_deployment_id or not get_published_state(workflow)['published_version']:
                return
            schedule = WorkflowSchedule(workflow=workflow, name='default', created_by=workflow.created_by)
        schedule.schedule_type = 'cron'
        schedule.cron = workflow.schedule_cron
        schedule.interval_seconds = None
        schedule.timezone = 'UTC'
        schedule.is_active = workflow.is_active
        schedule.sync_status = 'pending'
        schedule.last_error = ''
        try:
            require_deployment(workflow.prefect_deployment_id)
        except ValueError as exc:
            raise ValidationError({'prefect_deployment_id': str(exc)}) from exc
        schedule.save()
        # Keep the stable UUID if Prefect accepts creation but its response is lost.
        if sync:
            transaction.on_commit(lambda: _sync_saved_schedule(schedule.pk))

    @transaction.atomic
    def perform_create(self, serializer):
        workflow = serializer.save(created_by=self.request.user)
        self._sync_default_schedule(workflow)

    @transaction.atomic
    def perform_update(self, serializer):
        serializer.instance = Workflow.objects.select_for_update().get(pk=serializer.instance.pk)
        active_changed = (
            'is_active' in serializer.validated_data
            and serializer.validated_data['is_active'] != serializer.instance.is_active
        )
        workflow = serializer.save()
        self._sync_default_schedule(workflow, sync=not active_changed)
        if active_changed:
            schedule_ids = list(workflow.schedules.values_list('pk', flat=True))
            transaction.on_commit(lambda: _sync_saved_schedules(schedule_ids))


class PrefectDeploymentListView(APIView):
    """Expose only deployment registry metadata; no Prefect parameters or secrets."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response({'deployments': list(PrefectDeployment.objects.values(
            'id', 'name', 'work_pool_name', 'work_queue_name', 'status', 'is_available', 'last_synced_at',
        ))})


class PrefectDeploymentSyncView(APIView):
    """Retired: deployments are automatically registered, never imported as workflows."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        return Response({'error': 'Deployments are registered automatically. Use prefect/deployments/ to list them.'},
                        status=status.HTTP_410_GONE)


class WorkflowScheduleViewSet(viewsets.ModelViewSet):
    queryset = WorkflowSchedule.objects.select_related('workflow')
    serializer_class = WorkflowScheduleSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        queryset = WorkflowSchedule.objects.select_related('workflow')
        workflow_id = self.request.query_params.get('workflow')
        if workflow_id:
            queryset = queryset.filter(workflow_id=workflow_id)
        is_active = self.request.query_params.get('is_active')
        if is_active is not None:
            queryset = queryset.filter(is_active=is_active.lower() == 'true')
        return queryset

    @staticmethod
    def _locked_schedule(instance):
        workflow = Workflow.objects.select_for_update().get(pk=instance.workflow_id)
        schedule = WorkflowSchedule.objects.select_for_update().get(pk=instance.pk)
        schedule.workflow = workflow
        return schedule

    @transaction.atomic
    def perform_create(self, serializer):
        workflow = Workflow.objects.select_for_update().get(pk=serializer.validated_data['workflow'].pk)
        try:
            require_deployment(workflow.prefect_deployment_id)
        except ValueError as exc:
            raise ValidationError({'workflow': str(exc)}) from exc
        schedule = serializer.save(workflow=workflow, created_by=self.request.user, sync_status='pending', last_error='')

        def sync_saved():
            _sync_saved_schedule(schedule.pk)
            schedule.refresh_from_db()

        transaction.on_commit(sync_saved)

    @transaction.atomic
    def perform_update(self, serializer):
        serializer.instance = self._locked_schedule(serializer.instance)
        schedule = serializer.save(sync_status='pending', last_error='')

        def sync_saved():
            _sync_saved_schedule(schedule.pk)
            schedule.refresh_from_db()

        transaction.on_commit(sync_saved)

    @transaction.atomic
    def perform_destroy(self, instance):
        from .prefect_dispatcher import delete_schedule

        instance = self._locked_schedule(instance)
        try:
            delete_schedule(instance)
        except (OSError, ValueError, prefect_client.PrefectAPIError, prefect_client.PrefectConfigError) as exc:
            raise ValidationError({'schedule': f'Could not remove the Prefect schedule; the local plan was kept. {exc}'}) from exc
        if instance.name == 'default':
            Workflow.objects.filter(pk=instance.workflow_id).update(schedule_cron=None, is_draft=True)
        instance.delete()

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def pause(self, request, pk=None):
        schedule = self._locked_schedule(self.get_object())
        schedule.is_active = False
        schedule.sync_status = 'pending'
        schedule.last_error = ''
        schedule.save(update_fields=['is_active', 'sync_status', 'last_error'])
        transaction.on_commit(lambda: _sync_saved_schedule(schedule.pk))
        return Response({'status': 'paused'})

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def resume(self, request, pk=None):
        schedule = self._locked_schedule(self.get_object())
        schedule.is_active = True
        schedule.sync_status = 'pending'
        schedule.last_error = ''
        schedule.save(update_fields=['is_active', 'sync_status', 'last_error'])
        transaction.on_commit(lambda: _sync_saved_schedule(schedule.pk))
        return Response({'status': 'resumed'})

    @action(detail=True, methods=['post'], url_path='execute')
    def execute_plan(self, request, pk=None):
        schedule = self.get_object()
        try:
            execution = execute_workflow(
                workflow=schedule.workflow,
                trigger_data=schedule.trigger_data or {},
                trigger_source=schedule.trigger_source or 'schedule',
                executed_by=request.user,
            )
        except WorkflowExecutionUnavailable as exc:
            return Response({'error': str(exc)}, status=status.HTTP_409_CONFLICT)
        return Response(WorkflowExecutionDetailSerializer(execution).data, status=status.HTTP_201_CREATED)



class WorkflowStepViewSet(viewsets.ModelViewSet):
    serializer_class = WorkflowStepSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        queryset = WorkflowStep.objects.all()
        workflow_id = self.request.query_params.get('workflow')
        if workflow_id:
            queryset = queryset.filter(workflow_id=workflow_id)

        node_category = self.request.query_params.get('node_category')
        if node_category:
            queryset = queryset.filter(node_category=node_category)

        return queryset.order_by('workflow', 'order')

    def get_serializer_class(self):
        if self.action in ['create', 'update', 'partial_update']:
            return WorkflowStepCreateSerializer
        return WorkflowStepSerializer

    @action(detail=False, methods=['post'])
    @transaction.atomic
    def reorder(self, request):
        from .serializers import WorkflowStepOrderSerializer

        serializer = WorkflowStepOrderSerializer(data=request.data.get('step_orders', []), many=True)
        serializer.is_valid(raise_exception=True)
        items = serializer.validated_data
        step_ids = {item['id'] for item in items}
        if len(step_ids) != len(items):
            raise ValidationError({'step_orders': 'Duplicate step IDs are not allowed.'})
        steps = self.get_queryset().filter(pk__in=step_ids)
        workflow_ids = set(steps.values_list('workflow_id', flat=True))
        list(Workflow.objects.select_for_update().filter(pk__in=workflow_ids).order_by('pk'))
        if steps.count() != len(items):
            raise ValidationError({'step_orders': 'One or more steps no longer exist.'})
        for item in items:
            steps.filter(pk=item['id']).update(order=item['order'])
        Workflow.objects.filter(pk__in=workflow_ids).update(is_draft=True, updated_at=timezone.now())

        return Response({'status': 'reordered'})


class WorkflowExecutionPagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = 'page_size'
    max_page_size = 500

    def paginate_queryset(self, queryset, request, view=None):
        # Older clients expect a bare array unless they explicitly request a page.
        if self.page_query_param not in request.query_params:
            return None
        return super().paginate_queryset(queryset, request, view)


class WorkflowExecutionViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = WorkflowExecution.objects.all()
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = WorkflowExecutionPagination

    def get_serializer_class(self):
        if self.action == 'list':
            return WorkflowExecutionListSerializer
        return WorkflowExecutionDetailSerializer

    def get_queryset(self):
        queryset = super().get_queryset()
        if self.action == 'list':
            queryset = queryset.select_related('workflow', 'executed_by').order_by('-created_at', '-pk')

        filters = WorkflowExecutionFilterSerializer(data=self.request.query_params)
        filters.is_valid(raise_exception=True)
        return queryset.filter(**filters.validated_data)

    @action(
        detail=False,
        methods=['post'],
        url_path='register-runtime',
        authentication_classes=[StaffTokenAuthentication],
        permission_classes=[permissions.IsAdminUser],
    )
    def register_runtime(self, request):
        serializer = RuntimeRegistrationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            from .prefect_dispatcher import register_runtime_execution

            execution = register_runtime_execution(serializer.data)
        except Workflow.DoesNotExist:
            return Response(
                {'error': 'Prefect workflow not found.'},
                status=status.HTTP_409_CONFLICT,
            )
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_409_CONFLICT)
        return Response(
            {'execution_id': str(execution.id)},
            status=status.HTTP_201_CREATED,
        )

    @action(
        detail=False,
        methods=['get'],
        url_path='runtime-policy',
        authentication_classes=[StaffTokenAuthentication, WorkflowWorkerAuthentication],
        permission_classes=[IsWorkflowWorkerOrAdmin],
    )
    def runtime_policy(self, request):
        from accounts.models import SystemSettings

        return Response({
            'workflow_http_allowlist': SystemSettings.get_solo().workflow_http_allowlist,
        })

    @action(
        detail=True,
        methods=['post'],
        url_path='runtime-sync',
        authentication_classes=[StaffTokenAuthentication],
        permission_classes=[permissions.IsAdminUser],
    )
    def runtime_sync(self, request, pk=None):
        serializer = RuntimeSnapshotSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            from .prefect_dispatcher import apply_runtime_snapshot

            execution = apply_runtime_snapshot(self.get_object(), serializer.data)
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_409_CONFLICT)
        return Response(WorkflowExecutionDetailSerializer(execution).data)

    @action(detail=True, methods=['post'])
    def cancel(self, request, pk=None):
        execution = self.get_object()

        if execution.status not in ['pending', 'running', 'paused']:
            return Response({'error': 'Cannot cancel execution in current state'}, status=status.HTTP_400_BAD_REQUEST)

        # For Prefect-backed runs we forward the cancel to Prefect first; the
        # local DB row is then marked cancelled regardless so the UI reflects
        # the operator's intent immediately even if Prefect is slow.
        if execution.workflow.execution_engine == 'prefect' and execution.task_result_id:
            try:
                from . import prefect_dispatcher
                prefect_dispatcher.cancel(execution)
            except Exception:  # pragma: no cover - defensive
                pass

        execution.status = 'cancelled'
        execution.completed_at = timezone.now()
        execution.save(update_fields=['status', 'completed_at'])

        return Response(
            {
                'status': 'cancelled',
                'execution_id': str(execution.id),
                'task_result_id': execution.task_result_id or None,
            }
        )

    @action(detail=True, methods=['post'], url_path='refresh-prefect-status')
    def refresh_prefect_status(self, request, pk=None):
        """
        Force-sync a Prefect-backed execution from the Prefect Server.

        Used by the executions UI when the operator clicks 'Refresh from
        Prefect'. Returns the up-to-date detail payload.
        """
        execution = self.get_object()
        if execution.workflow.execution_engine != 'prefect':
            return Response(
                {'error': 'Execution is not running on the Prefect engine.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not execution.task_result_id:
            return Response(
                {'error': 'No Prefect flow run id recorded for this execution.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            from . import prefect_dispatcher
            prefect_dispatcher.sync_status(execution)
            execution.refresh_from_db()
        except Exception as exc:
            return Response(
                {'error': f'Prefect sync failed: {exc}'},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        return Response(WorkflowExecutionDetailSerializer(execution).data)

    @action(detail=True, methods=['get'])
    def steps(self, request, pk=None):
        execution = self.get_object()
        from .serializers import StepExecutionSerializer
        steps = execution.step_executions.all()
        serializer = StepExecutionSerializer(steps, many=True)
        return Response(serializer.data)


class SavedWorkflowNodeViewSet(viewsets.ModelViewSet):
    serializer_class = SavedWorkflowNodeSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        queryset = SavedWorkflowNode.objects.filter(created_by=self.request.user)

        node_category = self.request.query_params.get('node_category')
        if node_category:
            queryset = queryset.filter(node_category=node_category)

        search = self.request.query_params.get('search')
        if search:
            queryset = queryset.filter(Q(name__icontains=search) | Q(action_type__icontains=search))

        return queryset

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)



class WorkflowStatsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        total_workflows = Workflow.objects.count()
        active_workflows = Workflow.objects.filter(is_active=True).count()

        total_executions = WorkflowExecution.objects.count()
        completed_executions = WorkflowExecution.objects.filter(status='completed').count()
        failed_executions = WorkflowExecution.objects.filter(status='failed').count()
        running_executions = WorkflowExecution.objects.filter(status='running').count()

        recent_executions = WorkflowExecution.objects.order_by('-created_at')[:10]
        status_counts = WorkflowExecution.objects.values('status').annotate(count=Count('id'))

        return Response(
            {
                'workflows': {
                    'total': total_workflows,
                    'active': active_workflows,
                    'inactive': total_workflows - active_workflows,
                },
                'executions': {
                    'total': total_executions,
                    'completed': completed_executions,
                    'failed': failed_executions,
                    'running': running_executions,
                    'success_rate': (completed_executions / total_executions * 100) if total_executions > 0 else 0,
                },
                'status_breakdown': {item['status']: item['count'] for item in status_counts},
                'recent_executions': WorkflowExecutionListSerializer(recent_executions, many=True).data,
            }
        )


class WorkflowPublishView(APIView):
    """Publish a Django workflow to persistent Prefect flow files and deployment."""

    permission_classes = [permissions.IsAuthenticated]

    @transaction.atomic
    def post(self, request, pk=None):
        try:
            workflow = Workflow.objects.select_for_update().get(pk=pk)
        except Workflow.DoesNotExist:
            return Response({'error': 'Workflow not found'}, status=status.HTTP_404_NOT_FOUND)

        if not workflow.steps.filter(is_active=True).exists():
            return Response(
                {'error': 'Cannot publish a workflow with no active steps.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if workflow.is_active:
            try:
                require_deployment(workflow.prefect_deployment_id)
            except ValueError as exc:
                raise ValidationError({'prefect_deployment_id': str(exc)}) from exc

        from .publisher import publish_workflow
        try:
            result = publish_workflow(workflow)
        except ValueError as exc:
            return Response(
                {'error': str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except Exception as exc:
            logger.exception('Workflow publish failed for workflow %s', workflow.id)
            return Response(
                {'error': f'Workflow publish failed: {exc}'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        schedule_errors = []
        try:
            WorkflowViewSet()._sync_default_schedule(workflow, sync=False)
        except ValidationError as exc:
            schedule_errors.append(str(next(iter(exc.detail.values()))))
        schedule_ids = list(workflow.schedules.values_list('id', flat=True))

        def sync_published_schedules():
            for schedule_id in schedule_ids:
                try:
                    _sync_saved_schedule(schedule_id)
                except ValidationError as exc:
                    logger.warning('Published workflow schedule sync failed for %s: %s', schedule_id, exc.detail)
                    schedule_errors.append(str(exc.detail['schedule']))

        transaction.on_commit(sync_published_schedules)

        return Response({
            'status': 'published',
            'workflow_id': str(workflow.id),
            'workflow_name': workflow.name,
            'schedule_errors': schedule_errors,
            **result,
        }, status=status.HTTP_200_OK)


class WorkflowImportView(APIView):
    """Import uploaded JSON as an inactive database draft."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        from .publisher import import_workflow_from_json_payload

        update_existing = str(request.data.get('update_existing', 'true')).lower() == 'true'

        uploaded_file = request.FILES.get('file')
        if uploaded_file:
            import json
            try:
                content = uploaded_file.read().decode('utf-8')
                payload = json.loads(content)
            except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                return Response(
                    {'error': f'Invalid JSON file: {exc}'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            import_report = {}
            workflow = import_workflow_from_json_payload(
                payload,
                created_by=request.user,
                update_existing=update_existing,
                import_report=import_report,
            )
            return Response({
                'status': 'imported',
                'source': 'upload',
                'workflow_id': str(workflow.id),
                'workflow_name': workflow.name,
                'removed_secret_fields': import_report.get('removed_secret_fields', []),
            }, status=status.HTTP_201_CREATED)

        workflow_definition = request.data.get('workflow_definition')
        if isinstance(workflow_definition, dict):
            import_report = {}
            workflow = import_workflow_from_json_payload(
                workflow_definition,
                created_by=request.user,
                update_existing=update_existing,
                import_report=import_report,
            )
            return Response({
                'status': 'imported',
                'source': 'payload',
                'workflow_id': str(workflow.id),
                'workflow_name': workflow.name,
                'removed_secret_fields': import_report.get('removed_secret_fields', []),
            }, status=status.HTTP_201_CREATED)

        return Response(
            {'error': 'Provide either a JSON file upload or workflow_definition payload.'},
            status=status.HTTP_400_BAD_REQUEST,
        )


class TicketWorkflowBindingViewSet(viewsets.ModelViewSet):
    serializer_class = TicketWorkflowBindingSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        queryset = TicketWorkflowBinding.objects.select_related('workflow', 'created_by')
        workflow_id = self.request.query_params.get('workflow')
        if workflow_id:
            queryset = queryset.filter(workflow_id=workflow_id)
        return queryset

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)


class TicketCallablePlaybookSuggestView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        workflows = _workflow_list_queryset(find_callable_workflows())
        serializer = WorkflowListSerializer(workflows, many=True)
        return Response({'results': serializer.data, 'count': workflows.count()})


class TicketCallablePlaybookSchemaView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workflow_id):
        workflow = find_callable_workflows().filter(id=workflow_id).first()
        if not workflow:
            return Response({'error': 'Workflow not found or not callable from ticket'}, status=status.HTTP_404_NOT_FOUND)
        return Response({
            'workflow_id': str(workflow.id),
            'workflow_name': workflow.name,
            'inputs_schema': workflow.inputs_schema,
            'allowed_invoker_roles': workflow.allowed_invoker_roles,
        })


class TicketCallablePlaybookInvokeView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = 'ticket_playbook_invoke'

    def post(self, request, workflow_id):
        workflow = find_callable_workflows().filter(id=workflow_id).first()
        if not workflow:
            return Response({'error': 'Workflow not found or not callable from ticket'}, status=status.HTTP_404_NOT_FOUND)

        allowed_roles = workflow.allowed_invoker_roles or []
        if allowed_roles:
            user_roles = set(request.user.groups.values_list('name', flat=True))
            if not user_roles.intersection(set(allowed_roles)):
                return Response({'error': 'You do not have permission to invoke this playbook'}, status=status.HTTP_403_FORBIDDEN)

        ticket_data = request.data.get('ticket') or {}
        if not isinstance(ticket_data, dict) or not ticket_data.get('ticket_number'):
            return Response({'error': 'ticket.ticket_number is required'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            execution = invoke_workflow_from_ticket(
                workflow=workflow,
                ticket_data=ticket_data,
                user_inputs=request.data.get('inputs') or {},
                executed_by=request.user,
                comment=request.data.get('comment', ''),
            )
        except Exception as exc:
            return Response({'error': f'Workflow invocation failed: {exc}'}, status=status.HTTP_400_BAD_REQUEST)

        return Response({
            'execution_id': str(execution.id),
            'status': execution.status,
            'trigger_source': execution.trigger_source,
        }, status=status.HTTP_201_CREATED)


class TicketWorkflowDispatchView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        trigger_event = request.data.get('trigger_event')
        if trigger_event not in ('on_create', 'on_status_change'):
            return Response({'error': "trigger_event must be 'on_create' or 'on_status_change'"}, status=status.HTTP_400_BAD_REQUEST)

        ticket_data = request.data.get('ticket') or {}
        if not isinstance(ticket_data, dict) or not ticket_data.get('ticket_number'):
            return Response({'error': 'ticket.ticket_number is required'}, status=status.HTTP_400_BAD_REQUEST)

        result = dispatch_ticket_event(trigger_event, ticket_data, executed_by=request.user)
        return Response(result, status=status.HTTP_202_ACCEPTED)


class TicketWorkflowWorkplanView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        ticket_number = str(request.query_params.get('ticket_number') or '').strip()
        if not ticket_number:
            return Response({'error': 'ticket_number is required'}, status=status.HTTP_400_BAD_REQUEST)
        items = get_ticket_workplan(ticket_number)
        return Response({'ticket_number': ticket_number, 'results': items, 'count': len(items)})
