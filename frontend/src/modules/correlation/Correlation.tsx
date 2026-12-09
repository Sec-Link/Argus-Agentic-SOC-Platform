import React, { useEffect, useMemo, useState } from 'react'
import { Card, Form, InputNumber, Select, Switch, Button, Space, message, Table, Tag, Divider, Typography, Input, Tabs } from 'antd'
import StackedBarChart from '../dashboards/StackedBarChart'
import { formatDateTime } from 'utils/time'
import { getCorrelationPolicy, saveCorrelationPolicy, getCorrelationEvents, getCorrelationRiskEntities } from 'services/correlation'
import { listIntegrations, integrationsPreviewEsMapping } from 'services/integrations'
import { useGuide, type GuideStep } from 'components/layout/useGuide'

const { Title, Text } = Typography

const RANGE_OPTIONS: Array<{ key: string; label: string; minutes: number; bucket: string }> = [
  { key: '1h', label: 'Last 1 hour', minutes: 60, bucket: '5m' },
  { key: '6h', label: 'Last 6 hours', minutes: 360, bucket: '15m' },
  { key: '24h', label: 'Last 24 hours', minutes: 1440, bucket: '1h' },
  { key: '7d', label: 'Last 7 days', minutes: 10080, bucket: '3h' },
]

const defaultPolicy = {
  enabled: false,
  window_minutes: 30,
  match_keys: [],
  rules_expression: {
    window_minutes: 30,
    order_by: [],
    es_source: { integration_id: null, index: null },
  },
}

function exportCsv(rows: any[], filename: string) {
  const header = ['ticket_id', 'alert_count', 'last_alert_time', 'top_threat_object', 'top_rule']
  const lines = [header.join(',')]
  rows.forEach(r => {
    lines.push(header.map(k => (r[k] !== undefined ? JSON.stringify(String(r[k])) : '')).join(','))
  })
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = filename
  link.click()
}

const GUIDE_STEPS: GuideStep[] = [
  {
    selector: '[data-node-key="policy"]',
    title: '1. Correlation Policy',
    description: 'Correlation groups related alerts into tickets. Use the tabs to switch between the Policy, Activity and Risk Entities views.',
    placement: 'bottom',
  },
  {
    selector: '[data-tour="co-policy"]',
    title: '2. Configure the policy',
    description: 'Turn correlation on, set the time window in minutes, and pick the Elasticsearch integration and index that hold your alerts.',
    placement: 'right',
  },
  {
    selector: '[data-tour="co-es-fields"]',
    title: '3. Load ES Fields',
    description: 'Load the field list from your alerts index first. The Order By Fields selector stays disabled until fields are loaded.',
    placement: 'right',
  },
  {
    selector: '[data-tour="co-save"]',
    title: '4. Save the policy',
    description: 'Save applies the window and Order By Fields. Reset reloads the form back to its initial state.',
    placement: 'top',
  },
  {
    selector: '[data-node-key="activity"]',
    title: '5. Correlation Activity',
    description: 'See how many correlated alerts arrived over time, and which tickets they belong to.',
    placement: 'bottom',
  },
  {
    selector: '[data-tour="co-activity-controls"]',
    title: '6. Time range and export',
    description: 'Choose the time range and bucket size, Refresh the data, or Export CSV of the table. Seed Data generates sample events for a demo.',
    placement: 'bottom',
  },
  {
    selector: '[data-node-key="risk_entities"]',
    title: '7. Risk Entities',
    description: 'Lists IP, user and host risk objects that link multiple alerts or detection rules within the window.',
    placement: 'bottom',
  },
  {
    selector: '[data-tour="co-entity-controls"]',
    title: '8. Filter entities',
    description: 'Set the minimum number of alerts and the time range to focus on the entities that matter, then click Refresh.',
    placement: 'bottom',
  },
]

type Props = {
  onNavigate?: (path: string) => void
}

const Correlation: React.FC<Props> = ({ onNavigate }) => {
  const [form] = Form.useForm()
  const [loadingPolicy, setLoadingPolicy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [policy, setPolicy] = useState<any>(defaultPolicy)
  const [rangeKey, setRangeKey] = useState<string>('6h')
  const [bucket, setBucket] = useState<string>('15m')
  const [eventsLoading, setEventsLoading] = useState(false)
  const [series, setSeries] = useState<any[]>([])
  const [tableData, setTableData] = useState<any[]>([])
  const [integrations, setIntegrations] = useState<any[]>([])
  const [esFields, setEsFields] = useState<string[]>([])
  const [loadingFields, setLoadingFields] = useState(false)
  const [entities, setEntities] = useState<any[]>([])
  const [entitiesLoading, setEntitiesLoading] = useState(false)
  const [minAlerts, setMinAlerts] = useState<number>(2)
  const guide = useGuide(GUIDE_STEPS)

  useEffect(() => {
    setLoadingPolicy(true)
    getCorrelationPolicy()
      .then((res) => {
        const rules = res?.rules_expression || {}
        const orderBy = rules.order_by || res.match_keys || []
        const windowMinutes = rules.window_minutes ?? res.window_minutes ?? 30
        const esSource = rules.es_source || {}
        setPolicy(res)
        form.setFieldsValue({
          enabled: res.enabled,
          window_minutes: windowMinutes,
          order_by: orderBy,
          alerts_id: esSource.integration_id ?? null,
          es_index: esSource.index ?? null,
        })
      })
      .catch(() => {
        form.setFieldsValue({
          enabled: defaultPolicy.enabled,
          window_minutes: defaultPolicy.window_minutes,
          order_by: defaultPolicy.rules_expression.order_by,
          alerts_id: defaultPolicy.rules_expression.es_source.integration_id,
          es_index: defaultPolicy.rules_expression.es_source.index,
        })
      })
      .finally(() => setLoadingPolicy(false))
  }, [form])

  useEffect(() => {
    const load = async () => {
      try {
        const res = await listIntegrations()
        setIntegrations(Array.isArray(res) ? res : (res?.results ?? []))
      } catch {
        setIntegrations([])
      }
    }
    load()
  }, [])

  const loadEsFields = async () => {
    const values = form.getFieldsValue(['alerts_id', 'es_index'])
    if (!values.alerts_id || !values.es_index) {
      message.error('Select ES integration and index first')
      return
    }
    setLoadingFields(true)
    try {
      const res = await integrationsPreviewEsMapping({
        alerts: values.alerts_id,
        index: values.es_index,
        size: 1,
      })
      const cols = Array.isArray(res?.columns) ? res.columns : []
      const fields = cols.map((c: any) => c.orig_name).filter(Boolean)
      setEsFields(Array.from(new Set(fields)))
      if (!fields.length) message.warning('No fields returned from ES mapping')
    } catch (e: any) {
      message.error(e?.message || 'Failed to load ES fields')
      setEsFields([])
    } finally {
      setLoadingFields(false)
    }
  }

  const refreshEvents = async (options?: { seed?: boolean }) => {
    setEventsLoading(true)
    const opt = RANGE_OPTIONS.find(o => o.key === rangeKey) || RANGE_OPTIONS[1]
    const to = new Date()
    const from = new Date(to.getTime() - opt.minutes * 60 * 1000)
    const effectiveBucket = bucket || opt.bucket
    if (!bucket) setBucket(opt.bucket)
    try {
      const res = await getCorrelationEvents({ from: from.toISOString(), to: to.toISOString(), bucket: effectiveBucket, seed: options?.seed })
      setSeries(res.series || [])
      setTableData(res.table || [])
      if (options?.seed && res?.seeded) {
        const created = res.seeded.created ?? 0
        const tickets = res.seeded.tickets ?? 0
        message.success(`Seeded ${created} correlation events across ${tickets} tickets`)
      }
    } catch (e) {
      message.error('Failed to load correlation data')
      setSeries([])
      setTableData([])
    } finally {
      setEventsLoading(false)
    }
  }

  const refreshEntities = async () => {
    setEntitiesLoading(true)
    const opt = RANGE_OPTIONS.find(o => o.key === rangeKey) || RANGE_OPTIONS[1]
    const to = new Date()
    const from = new Date(to.getTime() - opt.minutes * 60 * 1000)
    try {
      const res = await getCorrelationRiskEntities({ from: from.toISOString(), to: to.toISOString(), min_alerts: minAlerts })
      setEntities(res.entities || [])
    } catch {
      message.error('Failed to load risk entity correlation')
      setEntities([])
    } finally {
      setEntitiesLoading(false)
    }
  }

  useEffect(() => {
    refreshEvents().catch(() => {})
    refreshEntities().catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeKey])

  const onSave = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      const orderBy = values.order_by || []
      const payload = {
        enabled: values.enabled,
        window_minutes: values.window_minutes,
        match_keys: orderBy,
        rules_expression: {
          window_minutes: values.window_minutes,
          order_by: orderBy,
          es_source: {
            integration_id: values.alerts_id || null,
            index: values.es_index || null,
          },
        },
      }
      const res = await saveCorrelationPolicy(payload)
      setPolicy(res)
      message.success('Policy saved')
    } catch (e: any) {
      if (e?.errorFields) return
      message.error(e?.message || 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const columns = [
    { title: 'Ticket', dataIndex: 'ticket_id', key: 'ticket_id', render: (v: string) => (
      v ? <Button type="link" onClick={() => onNavigate && onNavigate(`/tickets/${encodeURIComponent(v)}`)}>{v}</Button> : '-'
    ) },
    { title: 'Alerts', dataIndex: 'alert_count', key: 'alert_count' },
    { title: 'Last Alert', dataIndex: 'last_alert_time', key: 'last_alert_time', render: (v: string) => <Text style={{ whiteSpace: 'nowrap' }}>{formatDateTime(v)}</Text> },
    { title: 'Risk Objects', dataIndex: 'risk_objects', key: 'risk_objects', render: (arr: any[], row: any) => {
      const list = Array.isArray(arr) ? arr : []
      if (!list.length) return <Text>{row.top_threat_object || '-'}</Text>
      const color = (t: string) => ({ ip: 'blue', user: 'purple', host: 'cyan', hash: 'orange' } as Record<string,string>)[t] || 'default'
      return <Space size={4} wrap>{list.map((e, i) => <Tag key={i} color={color(e.type)}>{e.value}</Tag>)}</Space>
    } },
    { title: 'Rule', dataIndex: 'top_rule', key: 'top_rule' },
    { title: 'Alert IDs', dataIndex: 'alert_ids', key: 'alert_ids', render: (arr: string[]) => (arr || []).map(id => <Tag key={id} className="co-id-tag">{id}</Tag>) },
  ]

  return (
    <div>
      {guide}

      <Tabs
        defaultActiveKey="policy"
        items={[
          {
            key: 'policy',
            label: 'Correlation Policy',
            children: (
              <Card data-tour="co-policy" title="Policy" loading={loadingPolicy} className="co-card">
                <Form form={form} layout="vertical" className="co-form">
                  <section className="co-section">
                    <div className="co-section-head">
                      <div className="co-section-title">General</div>
                      <div className="co-section-desc">Turn correlation on and set how far apart alerts can be to be grouped.</div>
                    </div>
                    <div className="co-grid">
                      <Form.Item label="Enabled" name="enabled" valuePropName="checked">
                        <Switch />
                      </Form.Item>
                      <Form.Item label="Window (minutes)" name="window_minutes" rules={[{ required: true, message: "Window minutes required" }]}>
                        <InputNumber min={1} max={1440} style={{ width: '100%' }} />
                      </Form.Item>
                    </div>
                  </section>

                  <section className="co-section">
                    <div className="co-section-head">
                      <div className="co-section-title">Data source</div>
                      <div className="co-section-desc">Where correlated alerts are read from.</div>
                    </div>
                    <div className="co-grid">
                      <Form.Item name="alerts_id" label="ES Integration">
                        <Select
                          allowClear
                          placeholder="Select integration"
                          options={integrations.filter((i) => (i.type || "").toString().toLowerCase() === "elasticsearch").map((i) => ({
                            value: i.id,
                            label: i.name || i.id,
                          }))}
                        />
                      </Form.Item>
                      <Form.Item name="es_index" label="ES Index">
                        <Input placeholder="alerts" />
                      </Form.Item>
                    </div>
                  </section>

                  <section className="co-section">
                    <div className="co-section-head">
                      <div className="co-section-title">Ordering</div>
                      <div className="co-section-desc">Fields used to order alerts inside a correlation window. Load the index fields first, then pick one or more.</div>
                    </div>
                    <Space data-tour="co-es-fields" className="co-fields-load">
                      <Button onClick={loadEsFields} loading={loadingFields}>Load ES Fields</Button>
                      <Text type="secondary">{esFields.length ? `${esFields.length} fields loaded` : "No fields loaded"}</Text>
                    </Space>
                    <Form.Item label="Order By Fields" name="order_by" rules={[{ required: true, message: "Select fields" }]}>
                      <Select
                        mode="multiple"
                        showSearch
                        placeholder={esFields.length ? "Select fields" : "Load ES fields first"}
                        options={esFields.map((f) => ({ label: f, value: f }))}
                        disabled={!esFields.length}
                        style={{ width: '100%' }}
                      />
                    </Form.Item>
                  </section>

                  <footer className="co-foot">
                    <Space data-tour="co-save">
                      <Button onClick={() => form.resetFields()}>Reset</Button>
                      <Button type="primary" onClick={onSave} loading={saving}>Save</Button>
                    </Space>
                  </footer>
                </Form>
              </Card>
            ),
          },
          {
            key: 'activity',
            label: 'Correlation Activity',
            children: (
              <Card title="Activity" extra={
                <Space data-tour="co-activity-controls">
                  <Select value={rangeKey} style={{ width: 140 }} onChange={setRangeKey} options={RANGE_OPTIONS.map(r => ({ label: r.label, value: r.key }))} />
                  <Select value={bucket} style={{ width: 110 }} onChange={setBucket} options={['5m','15m','1h','3h','6h'].map(v => ({ label: v, value: v }))} />
                  <Button onClick={() => refreshEvents()} loading={eventsLoading}>Refresh</Button>
                  <Button onClick={() => refreshEvents({ seed: true })} loading={eventsLoading}>Seed Data</Button>
                  <Button onClick={() => exportCsv(tableData, 'correlation.csv')}>Export CSV</Button>
                </Space>
              }>
                <div style={{ marginBottom: 16 }}>
                  <StackedBarChart rows={(series || []).map((p: any) => ({ time: String(p.time), series: 'Alerts', value: Number(p.count) || 0 }))} height={260} valueLabel="Alerts" />
                </div>
                <Table
                  size="small"
                  loading={eventsLoading}
                  dataSource={tableData}
                  columns={columns}
                  rowKey={(r) => r.ticket_id + (r.last_alert_time || '')}
                />
              </Card>
            ),
          },
          {
            key: 'risk_entities',
            label: 'Risk Entities',
            children: (
              <Card
                title="Entity-Centric Correlation"
                extra={
                  <Space data-tour="co-entity-controls">
                    <Text type="secondary">Min alerts</Text>
                    <Select value={minAlerts} style={{ width: 90 }} onChange={setMinAlerts} options={[1,2,3,5].map(v => ({ label: `≥ ${v}`, value: v }))} />
                    <Select value={rangeKey} style={{ width: 140 }} onChange={setRangeKey} options={RANGE_OPTIONS.map(r => ({ label: r.label, value: r.key }))} />
                    <Button onClick={() => refreshEntities()} loading={entitiesLoading}>Refresh</Button>
                  </Space>
                }
              >
                <Text type="secondary">
                  Risk objects (IP / user / host) that link multiple alerts or detection rules within the window — the core RBA correlation signal.
                </Text>
                <Divider style={{ margin: '12px 0' }} />
                <Table
                  size="small"
                  loading={entitiesLoading}
                  dataSource={entities}
                  rowKey={(r) => `${r.entity_type}:${r.entity}`}
                  columns={[
                    { title: 'Risk Entity', dataIndex: 'entity', key: 'entity', render: (v: string, r: any) => {
                      const color = ({ ip: 'blue', user: 'purple', host: 'cyan', hash: 'orange' } as Record<string,string>)[r.entity_type] || 'default'
                      return <Tag color={color} style={{ fontFamily: 'monospace' }}>{v}</Tag>
                    } },
                    { title: 'Type', dataIndex: 'entity_type', key: 'entity_type' },
                    { title: 'Alerts', dataIndex: 'alert_count', key: 'alert_count', sorter: (a: any, b: any) => a.alert_count - b.alert_count, defaultSortOrder: 'descend' as const },
                    { title: 'Rules', dataIndex: 'rule_count', key: 'rule_count' },
                    { title: 'Tickets', dataIndex: 'ticket_count', key: 'ticket_count', render: (n: number, r: any) => (
                      r.tickets?.length ? <Space size={4} wrap>{r.tickets.map((t: string) => (
                        <Button key={t} size="small" type="link" style={{ padding: 0 }} onClick={() => onNavigate && onNavigate(`/tickets/${encodeURIComponent(t)}`)}>{t}</Button>
                      ))}</Space> : n
                    ) },
                    { title: 'Severities', dataIndex: 'severities', key: 'severities', render: (arr: string[]) => (arr || []).map(s => <Tag key={s}>{s}</Tag>) },
                    { title: 'Last Seen', dataIndex: 'last_seen', key: 'last_seen' },
                  ]}
                />
              </Card>
            ),
          },
        ]}
      />
    </div>
  )
}

export default Correlation

