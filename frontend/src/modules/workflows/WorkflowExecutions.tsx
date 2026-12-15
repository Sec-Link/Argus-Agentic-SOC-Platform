import React, { useState, useEffect, useCallback, useRef } from 'react';
import { isAxiosError } from 'axios';
import {
  Card,
  Table,
  Button,
  Space,
  Tag,
  Select,
  Row,
  Col,
  Progress,
  Badge,
  message,
  Descriptions,
  Timeline,
  Collapse,
  Typography,
  Tooltip,
  Popconfirm,
} from 'antd';
import {
  ArrowLeftOutlined,
  ReloadOutlined,
  StopOutlined,
  ClockCircleOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  SyncOutlined,
  ExclamationCircleOutlined,
  FileTextOutlined,
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import {
  listWorkflowExecutions,
  getWorkflowExecution,
  cancelWorkflowExecution,
  listWorkflows,
  WorkflowExecution,
  StepExecution,
  Workflow,
} from 'services/workflows';
import { startWorkflowPolling } from 'services/workflows/polling';
import { ExecutionLogViewer } from './components';
import { useGuide } from 'components/layout/useGuide';
import type { GuideStep } from 'components/layout/useGuide';
import { formatDateTime } from 'utils/time';
import { titleCase } from 'utils/text';

const { Text, Paragraph } = Typography;
const { Panel } = Collapse;

interface WorkflowExecutionsProps {
  workflowId?: string;
  onBack?: () => void;
}

const statusConfig: Record<string, { color: string; icon: React.ReactNode }> = {
  completed: { color: 'success', icon: <CheckCircleOutlined /> },
  running: { color: 'processing', icon: <SyncOutlined spin /> },
  pending: { color: 'warning', icon: <ClockCircleOutlined /> },
  failed: { color: 'error', icon: <CloseCircleOutlined /> },
  cancelled: { color: 'default', icon: <StopOutlined /> },
  paused: { color: 'warning', icon: <ExclamationCircleOutlined /> },
  skipped: { color: 'default', icon: <StopOutlined /> },
};

const GUIDE_STEPS: GuideStep[] = [
  {
    selector: '[data-tour="wx-filters"]',
    title: '1. Filter executions',
    description: 'Pick a workflow and/or a status such as Failed or Running to narrow the list. Refresh reloads it.',
    placement: 'bottomRight',
  },
  {
    selector: '[data-tour="wx-table"]',
    title: '2. Execution history',
    description: 'Each row is one run with its status, step progress, trigger, start time and duration. Click a row to open its details.',
    placement: 'top',
  },
  {
    selector: '[data-tour="wx-actions"]',
    title: '3. Row actions',
    description: 'View Logs opens the full log viewer, Details shows the step-by-step breakdown, and the stop button cancels a pending or running execution.',
    placement: 'left',
  },
  {
    selector: '[data-tour="wx-detail"]',
    title: '4. Execution details',
    description: 'See who ran it, any error, and each step with its status, output and logs. Use Full Logs for the complete log, or Close to hide this panel.',
    placement: 'left',
  },
];

const WorkflowExecutions: React.FC<WorkflowExecutionsProps> = ({ workflowId, onBack }) => {
  const guide = useGuide(GUIDE_STEPS);
  const [executions, setExecutions] = useState<WorkflowExecution[]>([]);
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedExecution, setSelectedExecution] = useState<WorkflowExecution | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [filterWorkflow, setFilterWorkflow] = useState<string>(workflowId || '');
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [logViewerVisible, setLogViewerVisible] = useState(false);
  const [logViewerExecutionId, setLogViewerExecutionId] = useState<string | null>(null);
  const executionRequestId = useRef(0);
  const executionRequestInFlight = useRef<Promise<unknown> | null>(null);
  const detailRequestId = useRef(0);
  const detailExecutionId = useRef<string | null>(null);
  const detailRequestInFlight = useRef<Promise<WorkflowExecution> | null>(null);

  const fetchExecutions = useCallback(async (silent = false) => {
    if (silent && executionRequestInFlight.current) return;
    const requestId = ++executionRequestId.current;
    if (!silent) setLoading(true);
    const previousRequest = executionRequestInFlight.current;
    if (previousRequest) {
      try {
        await previousRequest;
      } catch {
        // The latest queued request still needs a chance to refresh the list.
      }
    }
    if (requestId !== executionRequestId.current) return;

    try {
      const request = listWorkflowExecutions({
        workflow: filterWorkflow,
        status: filterStatus,
        page,
        page_size: pageSize,
      });
      executionRequestInFlight.current = request;
      const data = await request;
      if (requestId !== executionRequestId.current) return;
      const items = data.results;
      setTotal(data.count);
      setExecutions(items);
      setSelectedExecution(current => {
        const updated = current && items.find(item => item.id === current.id);
        return updated ? { ...current, ...updated } : current;
      });
    } catch (err) {
      if (requestId !== executionRequestId.current) return;
      // A filtered page can disappear while polling as runs change status.
      if (page > 1 && isAxiosError(err) && err.response?.status === 404) {
        setPage(1);
      } else if (!silent) {
        message.error('Failed to load executions');
      }
    } finally {
      if (requestId === executionRequestId.current) {
        executionRequestInFlight.current = null;
      }
      if (requestId === executionRequestId.current) setLoading(false);
    }
  }, [filterWorkflow, filterStatus, page, pageSize]);

  const fetchWorkflows = useCallback(async () => {
    try {
      const data = await listWorkflows();
      setWorkflows(Array.isArray(data) ? data : []);
    } catch (err) {
      // ignore
    }
  }, []);

  useEffect(() => {
    fetchExecutions();
    return () => {
      executionRequestId.current += 1;
    };
  }, [fetchExecutions]);

  useEffect(() => {
    fetchWorkflows();
  }, [fetchWorkflows]);

  const loadExecutionDetail = useCallback(async (id: string, silent = false) => {
    if (silent && (detailExecutionId.current !== id || detailRequestInFlight.current)) return;
    detailExecutionId.current = id;
    const requestId = ++detailRequestId.current;
    if (!silent) setDetailLoading(true);
    const previousRequest = detailRequestInFlight.current;
    if (previousRequest) await previousRequest.catch(() => {});
    if (requestId !== detailRequestId.current) return;
    const request = getWorkflowExecution(id);
    detailRequestInFlight.current = request;
    try {
      const data = await request;
      if (requestId === detailRequestId.current) setSelectedExecution(data);
    } catch (err) {
      if (!silent && requestId === detailRequestId.current) message.error('Failed to load execution details');
    } finally {
      if (detailRequestInFlight.current === request) detailRequestInFlight.current = null;
      if (requestId === detailRequestId.current) setDetailLoading(false);
    }
  }, []);

  const selectedExecutionId = selectedExecution?.id;
  useEffect(() => startWorkflowPolling(() => Promise.all([
    fetchExecutions(true),
    selectedExecutionId ? loadExecutionDetail(selectedExecutionId, true) : undefined,
  ])), [fetchExecutions, selectedExecutionId, loadExecutionDetail]);

  useEffect(() => () => {
    detailRequestId.current += 1;
    detailExecutionId.current = null;
  }, []);

  const handleCancel = async (id: string) => {
    try {
      await cancelWorkflowExecution(id);
      message.success('Execution cancelled');
      fetchExecutions();
      if (selectedExecution?.id === id) {
        loadExecutionDetail(id);
      }
    } catch (err: any) {
      message.error(err.response?.data?.error || 'Failed to cancel execution');
    }
  };

  const columns: ColumnsType<WorkflowExecution> = [
    {
      title: 'Workflow',
      dataIndex: 'workflow_name',
      key: 'workflow_name',
      render: (name: string) => <strong>{name}</strong>,
    },
    {
      title: 'Status',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (status: string) => {
        const config = statusConfig[status] || statusConfig.pending;
        return (
          <Badge status={config.color as any} text={status} />
        );
      },
    },
    {
      title: 'Progress',
      key: 'progress',
      width: 180,
      render: (_: any, record: WorkflowExecution) => (
        <Space direction="vertical" size={0} style={{ width: '100%' }}>
          <Progress
            percent={Math.round(record.progress_percent)}
            size="small"
            status={record.status === 'failed' ? 'exception' : record.status === 'running' ? 'active' : undefined}
          />
          <Text type="secondary" style={{ fontSize: 11 }}>
            {record.completed_steps}/{record.total_steps} steps
          </Text>
        </Space>
      ),
    },
    {
      title: 'Trigger',
      dataIndex: 'trigger_source',
      key: 'trigger_source',
      width: 120,
      render: (source: string) => <Tag>{source || 'manual'}</Tag>,
    },
    {
      title: 'Started',
      dataIndex: 'started_at',
      key: 'started_at',
      width: 160,
      render: (date: string) => date ? formatDateTime(date) : '-',
    },
    {
      title: 'Duration',
      dataIndex: 'duration',
      key: 'duration',
      width: 100,
      render: (duration: string) => duration || '-',
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 180,
      render: (_: any, record: WorkflowExecution) => (
        <Space data-tour={executions[0]?.id === record.id ? 'wx-actions' : undefined}>
          <Tooltip title="View Logs">
            <Button
              size="small"
              icon={<FileTextOutlined />}
              onClick={(e) => {
                e.stopPropagation();
                setLogViewerExecutionId(record.id);
                setLogViewerVisible(true);
              }}
            />
          </Tooltip>
          <Button size="small" onClick={() => loadExecutionDetail(record.id)}>
            Details
          </Button>
          {(record.status === 'running' || record.status === 'pending') && (
            <Popconfirm
              title="Cancel this execution?"
              onConfirm={() => handleCancel(record.id)}
            >
              <Button size="small" danger icon={<StopOutlined />} />
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div>
      {/* Header */}
      <Card style={{ marginBottom: 16 }}>
        <Row justify="space-between" align="middle">
          <Col>
            <Space>
              {onBack && (
                <Button icon={<ArrowLeftOutlined />} onClick={onBack}>
                  Back
                </Button>
              )}
              <span style={{ fontSize: 18, fontWeight: 600 }}>
                Workflow Executions
              </span>
            </Space>
          </Col>
          <Col>
            <Space data-tour="wx-filters">
              <Select
                placeholder="Filter by Workflow"
                value={filterWorkflow || undefined}
                onChange={value => { setFilterWorkflow(value ?? ''); setPage(1); }}
                style={{ width: 200 }}
                allowClear
              >
                {workflows.map(wf => (
                  <Select.Option key={wf.id} value={wf.id}>{wf.name}</Select.Option>
                ))}
              </Select>
              <Select
                placeholder="Filter by Status"
                value={filterStatus || undefined}
                onChange={value => { setFilterStatus(value ?? ''); setPage(1); }}
                style={{ width: 140 }}
                allowClear
              >
                <Select.Option value="completed">Completed</Select.Option>
                <Select.Option value="running">Running</Select.Option>
                <Select.Option value="pending">Pending</Select.Option>
                <Select.Option value="failed">Failed</Select.Option>
                <Select.Option value="cancelled">Cancelled</Select.Option>
              </Select>
              <Button icon={<ReloadOutlined />} onClick={() => fetchExecutions()}>
                Refresh
              </Button>
            </Space>
          </Col>
        </Row>
      </Card>

      <Row gutter={16}>
        {/* Executions List */}
        <Col span={selectedExecution ? 14 : 24}>
          <Card extra={<span>{total} items</span>}>
            <Table
              data-tour="wx-table"
              columns={columns}
              dataSource={executions}
              rowKey="id"
              loading={loading}
              pagination={{
                current: page,
                pageSize,
                total,
                onChange: (next, size) => {
                  setPage(size === pageSize ? next : 1);
                  setPageSize(size);
                },
              }}
              size="small"
              onRow={(record) => ({
                onClick: () => loadExecutionDetail(record.id),
                style: { cursor: 'pointer' },
              })}
            />
          </Card>
        </Col>

        {/* Execution Detail */}
        {selectedExecution && (
          <Col span={10}>
            <Card
              data-tour="wx-detail"
              title="Execution Details"
              loading={detailLoading}
              extra={
                <Space>
                  <Button
                    size="small"
                    icon={<FileTextOutlined />}
                    onClick={() => {
                      setLogViewerExecutionId(selectedExecution.id);
                      setLogViewerVisible(true);
                    }}
                  >
                    Full Logs
                  </Button>
                  <Button size="small" onClick={() => {
                    detailRequestId.current += 1;
                    detailExecutionId.current = null;
                    setSelectedExecution(null);
                  }}>
                    Close
                  </Button>
                </Space>
              }
            >
              <Descriptions column={1} size="small">
                <Descriptions.Item label="Workflow">
                  {selectedExecution.workflow_name}
                </Descriptions.Item>
                <Descriptions.Item label="Status">
                  <Badge
                    status={statusConfig[selectedExecution.status]?.color as any || 'default'}
                    text={selectedExecution.status}
                  />
                </Descriptions.Item>
                <Descriptions.Item label="Progress">
                  <Progress
                    percent={Math.round(selectedExecution.progress_percent)}
                    size="small"
                    style={{ width: 150 }}
                  />
                </Descriptions.Item>
                <Descriptions.Item label="Trigger">
                  {selectedExecution.trigger_source || 'manual'}
                </Descriptions.Item>
                <Descriptions.Item label="Started">
                  {selectedExecution.started_at
                    ? formatDateTime(selectedExecution.started_at)
                    : '-'}
                </Descriptions.Item>
                <Descriptions.Item label="Duration">
                  {selectedExecution.duration || '-'}
                </Descriptions.Item>
                {selectedExecution.executed_by_username && (
                  <Descriptions.Item label="Executed By">
                    {selectedExecution.executed_by_username}
                  </Descriptions.Item>
                )}
              </Descriptions>

              {selectedExecution.error_message && (
                <Card size="small" style={{ marginTop: 16, background: 'rgba(255, 77, 79, 0.1)' }}>
                  <Text type="danger">
                    <strong>Error:</strong> {selectedExecution.error_message}
                  </Text>
                </Card>
              )}

              {/* Step Executions */}
              <div style={{ marginTop: 16 }}>
                <Text strong>Step Executions</Text>
                <Timeline style={{ marginTop: 12 }}>
                  {selectedExecution.step_executions?.map((step, index) => {
                    const config = statusConfig[step.status] || statusConfig.pending;
                    return (
                      <Timeline.Item
                        key={step.id}
                        color={config.color}
                        dot={config.icon}
                      >
                        <Collapse ghost size="small">
                          <Panel
                            header={
                              <Space>
                                <Tag>{index + 1}</Tag>
                                <span>{step.step_name}</span>
                                <Tag color={config.color}>{titleCase(step.status)}</Tag>
                                {step.duration_seconds !== undefined && (
                                  <Text type="secondary" style={{ fontSize: 11 }}>
                                    {step.duration_seconds.toFixed(2)}s
                                  </Text>
                                )}
                              </Space>
                            }
                            key={step.id}
                          >
                            <Space direction="vertical" style={{ width: '100%' }}>
                              <div>
                                <Text type="secondary">Action: </Text>
                                <Tag>{step.action_type}</Tag>
                              </div>
                              {step.error_message && (
                                <div>
                                  <Text type="danger">Error: {step.error_message}</Text>
                                </div>
                              )}
                              {step.logs && (
                                <div>
                                  <Text type="secondary">Logs:</Text>
                                  <pre style={{
                                    background: 'rgba(127, 127, 127, 0.14)',
                                    padding: 8,
                                    borderRadius: 4,
                                    fontSize: 11,
                                    maxHeight: 100,
                                    overflow: 'auto',
                                  }}>
                                    {step.logs}
                                  </pre>
                                </div>
                              )}
                              {step.output_data && Object.keys(step.output_data).length > 0 && (
                                <div>
                                  <Text type="secondary">Output:</Text>
                                  <pre style={{
                                    background: 'rgba(127, 127, 127, 0.14)',
                                    padding: 8,
                                    borderRadius: 4,
                                    fontSize: 11,
                                    maxHeight: 100,
                                    overflow: 'auto',
                                  }}>
                                    {JSON.stringify(step.output_data, null, 2)}
                                  </pre>
                                </div>
                              )}
                            </Space>
                          </Panel>
                        </Collapse>
                      </Timeline.Item>
                    );
                  })}
                </Timeline>
              </div>
            </Card>
          </Col>
        )}
      </Row>

      {/* Execution Log Viewer Modal */}
      <ExecutionLogViewer
        visible={logViewerVisible}
        executionId={logViewerExecutionId}
        onClose={() => {
          setLogViewerVisible(false);
          setLogViewerExecutionId(null);
        }}
      />
      {guide}
    </div>
  );
};

export default WorkflowExecutions;

