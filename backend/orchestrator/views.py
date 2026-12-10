import os
import json
import uuid
from django.conf import settings
from django.db import transaction
from rest_framework import mixins, viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response
from .models import Task, TaskRun
from .serializers import TaskSerializer, TaskRunSerializer, TaskRequestLogSerializer
from .models import TaskRequestLog
from integrations.views import sync_es_to_db
from integrations.models import Integration
from django.db.models import F, OuterRef, Subquery
from django.utils import timezone


GENERATED_DIR = os.path.join(settings.BASE_DIR, 'generated_tasks')
os.makedirs(GENERATED_DIR, exist_ok=True)
TASK_REQUESTS_DIR = os.path.join(settings.BASE_DIR, 'orchestrator_task_requests')
os.makedirs(TASK_REQUESTS_DIR, exist_ok=True)

# -----------------------------
# 中文注释（文件级别说明）
#
# 该模块负责调度/任务（Task）相关的 REST 接口：
# - `TaskViewSet` 提供 CRUD，创建/更新 Task 时会在磁盘上生成任务配置文件和运行脚本（存放在 generated_tasks 目录）
# - `TaskViewSet.run` 提供触发任务执行的 API（调用 orchestrator.utils.execute_task），并返回 TaskRun 记录
# - `TaskRunViewSet` 提供只读的任务运行记录查询
#
# 生成的 runner 脚本和 config 主要用于在外部运行器（例如 CI、cron 或流水线）执行任务。注意：为保持原样行为，本文件仅添加注释，未改变现有逻辑或文件写入策略。
# -----------------------------


class TaskViewSet(viewsets.ModelViewSet):
    queryset = Task.objects.all().order_by('-created_at')
    serializer_class = TaskSerializer
    DEST_TABLE = "alerts_alert"

    def get_queryset(self):
        # Latest run per task is resolved in SQL so it never depends on a capped, shared run list.
        newest = TaskRun.objects.filter(task=OuterRef('pk')).order_by(
            F('started_at').desc(nulls_last=True), F('finished_at').desc(nulls_last=True)
        )
        return super().get_queryset().annotate(
            latest_run_id=Subquery(newest.values('id')[:1]),
            latest_run_status=Subquery(newest.values('status')[:1]),
            latest_run_started_at=Subquery(newest.values('started_at')[:1]),
            latest_run_finished_at=Subquery(newest.values('finished_at')[:1]),
        )

    def _normalize_config(self, config):
        cfg = dict(config or {})
        cfg["table"] = self.DEST_TABLE
        return cfg

    def _get_deleted_history_task(self, task: Task) -> Task:
        """Return a stable archive task used to preserve run history on delete.

        This avoids relying on the live database FK behavior during rollout,
        which may still be using older constraints until migrations are applied.
        """
        archive_name = f"[deleted] {task.name} {task.id}"
        archive_defaults = {
            "task_type": task.task_type or "deleted_task_history",
            "schedule": task.schedule or "@deleted",
            "config": {
                "archived_task_id": str(task.id),
                "archived_task_name": task.name,
                "archived": True,
                "table": self.DEST_TABLE,
            },
        }
        archive_task, _ = Task.objects.get_or_create(
            name=archive_name[:200],
            defaults=archive_defaults,
        )
        return archive_task

    def perform_create(self, serializer):
        task = serializer.save(config=self._normalize_config(serializer.validated_data.get("config")))
        # generate task config and DAG immediately
        self._generate_task_files(task)
        # persist the incoming request payload to disk for auditing/debug
        try:
            # Persist audit log to database instead of writing to disk
            TaskRequestLog.objects.create(task=task, user=str(self.request.user) if getattr(self.request, 'user', None) else None, request_body=self.request.data)
        except Exception:
            pass

    def perform_update(self, serializer):
        task = serializer.save(config=self._normalize_config(serializer.validated_data.get("config")))
        self._generate_task_files(task)
        # persist update payload
        try:
            TaskRequestLog.objects.create(task=task, user=str(self.request.user) if getattr(self.request, 'user', None) else None, request_body=self.request.data)
        except Exception:
            pass

    def perform_destroy(self, instance):
        with transaction.atomic():
            archive_task = self._get_deleted_history_task(instance)
            TaskRun.objects.filter(task=instance).update(task=archive_task)
            TaskRequestLog.objects.filter(task=instance).update(task=None)
            instance.delete()

    def _write_task_request_log(self, request_data, task: Task = None):
        try:
            ts = timezone.now().strftime('%Y%m%dT%H%M%S')
            tid = getattr(task, 'id', None)
            tname = getattr(task, 'name', None) or 'task'
            filename = f"task_request_{tid or 'new'}_{ts}.json"
            path = os.path.join(TASK_REQUESTS_DIR, filename)
            payload = {
                'logged_at': timezone.now().isoformat(),
                'user': str(self.request.user) if hasattr(self, 'request') and getattr(self.request, 'user', None) else None,
                'task_id': str(tid) if tid else None,
                'task_name': tname,
                'request_body': request_data,
            }
            # For backward compatibility keep a disk copy if configured
            try:
                with open(path, 'w', encoding='utf-8') as f:
                    json.dump(payload, f, indent=2, ensure_ascii=False)
            except Exception:
                # ignore disk write errors
                pass
            return path
        except Exception:
            return None

    def _generate_task_files(self, task: Task):
        # write config JSON to disk only if enabled. Task.config remains the primary persistent source.
        cfg_path = os.path.join(GENERATED_DIR, f"task_{task.id}.json")
        try:
            from django.conf import settings as _dj_settings
            write_disk = getattr(_dj_settings, 'WRITE_CONFIG_TO_DISK', False)
        except Exception:
            write_disk = False

        if write_disk:
            try:
                with open(cfg_path, 'w', encoding='utf-8') as f:
                    json.dump(
                        {'id': str(task.id), 'name': task.name, 'type': task.task_type, 'config': task.config},
                        f,
                        indent=2,
                    )
            except Exception:
                pass

        # generate a generic task runner shell script (executes appropriate tool based on task type)
        runner_sh = os.path.join(GENERATED_DIR, f"task_runner_{task.id}.sh")
        if task.task_type == 'logstash':
            # assume Logstash is available on PATH; run logstash with generated config
            conf_path = os.path.join(GENERATED_DIR, f"logstash_{task.id}.conf")
            try:
                from django.conf import settings as _dj_settings
                write_disk = getattr(_dj_settings, 'WRITE_CONFIG_TO_DISK', False)
            except Exception:
                write_disk = False
            if write_disk:
                try:
                    with open(conf_path, 'w', encoding='utf-8') as fconf:
                        # naive rendering: for tasks with config.inputs/filters/outputs
                        cfg = task.config or {}
                        ins = cfg.get('inputs', [])
                        fil = cfg.get('filters', [])
                        outs = cfg.get('outputs', [])
                        for i in ins:
                            fconf.write(f"input {{ {i.get('type')} {{ {i.get('path','')} }} }}\n")
                        for ff in fil:
                            fconf.write(f"filter {{ {ff.get('type')} {{ {ff.get('pattern','')} }} }}\n")
                        for o in outs:
                            fconf.write(f"output {{ {o.get('type')} {{ {o.get('config','')} }} }}\n")
                except Exception:
                    pass
                runner_content = f"#!/bin/sh\necho Running logstash for task {task.id}\nlogstash -f {conf_path}\n"
            else:
                runner_content = f"#!/bin/sh\necho Running logstash for task {task.id} (no conf file written)\n"
        else:
            runner_content = (
                f"#!/bin/sh\n"
                f"echo Running task {task.id} (type: {task.task_type})\n"
                f"echo Config file: {cfg_path}\n"
                f"cat {cfg_path}\n"
            )

        try:
            from django.conf import settings as _dj_settings
            if getattr(_dj_settings, 'WRITE_CONFIG_TO_DISK', False):
                with open(runner_sh, 'w', encoding='utf-8') as fr:
                    fr.write(runner_content)
        except Exception:
            pass

    @action(detail=True, methods=['post'])
    def run(self, request, pk=None):
        task = self.get_object()
        # delegate execution to helper so scheduler and API share behavior
        try:
            from .utils import execute_task
            run = execute_task(task)
            return Response(TaskRunSerializer(run).data)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class TaskRunViewSet(mixins.DestroyModelMixin, viewsets.ReadOnlyModelViewSet):
    queryset = TaskRun.objects.all().order_by('-started_at')
    serializer_class = TaskRunSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        task_id = (self.request.query_params.get('task') or '').strip()
        include_deleted = (self.request.query_params.get('include_deleted') or '').strip().lower()
        if task_id:
            qs = qs.filter(task_id=task_id)
        elif include_deleted not in {'1', 'true', 'yes'}:
            qs = qs.filter(task__isnull=False)
            qs = qs.exclude(task__name__startswith='[deleted] ')
        # Optional cap for list calls (newest first); the UI polls this endpoint, so it must stay bounded.
        if self.action == 'list':
            try:
                limit = int(self.request.query_params.get('limit') or 0)
            except ValueError:
                limit = 0
            if limit > 0:
                qs = qs.select_related('task')[:min(limit, 1000)]
        return qs

    @action(detail=False, methods=['delete'], url_path='clear')
    def clear(self, request):
        task_id = (request.query_params.get('task') or '').strip()
        if not task_id:
            return Response({'detail': 'task query parameter is required'}, status=status.HTTP_400_BAD_REQUEST)
        deleted_count, _ = TaskRun.objects.filter(task_id=task_id).delete()
        return Response({'deleted': deleted_count}, status=status.HTTP_200_OK)


class TaskRequestLogViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = TaskRequestLog.objects.all().order_by('-logged_at')
    serializer_class = TaskRequestLogSerializer
