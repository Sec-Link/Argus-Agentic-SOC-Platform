import React, { useEffect, useState } from 'react';
import { Alert, App, Button, Descriptions, Empty, Form, Input, InputNumber, Popconfirm, Select, Space, Spin, Table, Tabs, Tag } from 'antd';
import { Code, Plus, RefreshCw, Save, Trash2, Upload } from 'lucide-react';
import { getIsReadonly } from 'lib/auth';
import { discoverClickStackIntegration, listIntegrations, type ClickStackDiscovery, type ClickStackIntegration } from 'services/integrations';
import {
  compileDetectionRule, deleteClickStackRulePublication, listClickStackRulePublications,
  runClickStackRulePublication, saveClickStackRulePublication,
  type ClickStackRuleConfig, type ClickStackRulePublication, type DetectionRuleDetail,
} from 'services/detections';

type Values = Omit<ClickStackRuleConfig, 'field_mapping'> & { mappings: Array<{ sigma: string; field: string }> };
const defaults: Values = { source_id: '', webhook_id: '', interval: '5m', threshold_type: 'above', threshold: 1, mappings: [] };
const fieldPattern = /^[A-Za-z_][A-Za-z0-9_.]*$/;
function errorText(cause: any): string {
  const data = cause?.response?.data;
  if (typeof data?.detail === 'string') return data.detail;
  if (data && typeof data === 'object') return JSON.stringify(data);
  return 'ClickStack request failed. Refresh the publication before retrying.';
}

export default function ClickStackRulePanel({ rule, versions, onChanged }: {
  rule: DetectionRuleDetail; versions: any[]; onChanged?: () => Promise<void>;
}) {
  const { message } = App.useApp();
  const [form] = Form.useForm<Values>();
  const [integrations, setIntegrations] = useState<ClickStackIntegration[]>([]);
  const [publications, setPublications] = useState<ClickStackRulePublication[]>([]);
  const [integrationId, setIntegrationId] = useState('');
  const [discovery, setDiscovery] = useState<ClickStackDiscovery | null>(null);
  const [loading, setLoading] = useState(true);
  const [discovering, setDiscovering] = useState(false);
  const [busy, setBusy] = useState('');
  const [dirty, setDirty] = useState(false);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [readonly, setReadonly] = useState(true);
  const [reload, setReload] = useState(0);
  const [discoveryReload, setDiscoveryReload] = useState(0);
  const integration = integrations.find(row => row.id === integrationId);
  const publication = publications.find(row => row.integration_id === integrationId);
  const configKey = JSON.stringify(publication?.config || null);
  const defaultSource = integration?.config.source_id || '';
  const defaultWebhook = integration?.config.webhook_id || '';

  useEffect(() => {
    let active = true;
    setLoading(true); setError(''); setReadonly(getIsReadonly());
    Promise.all([listIntegrations(), listClickStackRulePublications(rule.id)]).then(([items, rows]) => {
      if (!active) return;
      const publishers: ClickStackIntegration[] = items.filter((row: { type: string }) => row.type === 'clickstack_rule_publisher');
      setIntegrations(publishers); setPublications(rows);
      setIntegrationId(rows[0]?.integration_id || publishers[0]?.id || '');
    }).catch(cause => { if (active) setError(errorText(cause)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [rule.id, reload]);

  useEffect(() => {
    const config: ClickStackRuleConfig | null = JSON.parse(configKey);
    form.setFieldsValue({ ...defaults, source_id: defaultSource, webhook_id: defaultWebhook,
      ...config, mappings: Object.entries(config?.field_mapping || {}).map(([sigma, field]) => ({ sigma, field })) });
    setDirty(false); setQuery('');
  }, [integrationId, configKey, defaultSource, defaultWebhook, form, rule.version]);

  useEffect(() => {
    let active = true;
    setDiscovery(null);
    if (!integrationId || readonly) return;
    setDiscovering(true);
    discoverClickStackIntegration(integrationId).then(result => { if (active) setDiscovery(result); })
      .catch(cause => { if (active) setError(errorText(cause)); })
      .finally(() => { if (active) setDiscovering(false); });
    return () => { active = false; };
  }, [integrationId, readonly, discoveryReload]);

  const run = async (action: 'save' | 'compile' | 'publish' | 'refresh' | 'delete') => {
    setBusy(action); setError('');
    try {
      if (action === 'save' || action === 'compile') {
        const { mappings, ...values } = await form.validateFields();
        if (new Set(mappings.map(row => row.sigma)).size !== mappings.length) {
          setError('Each Sigma field can have only one ClickStack mapping.'); return;
        }
        const config: ClickStackRuleConfig = { ...values, field_mapping: Object.fromEntries(mappings.map(row => [row.sigma, row.field])) };
        if (action === 'compile') {
          const compiled = await compileDetectionRule(rule.yaml || '', { target: 'clickstack', clickstack_field_mapping: config.field_mapping });
          setQuery(compiled.lucene || ''); return;
        }
        await saveClickStackRulePublication(rule.id, integrationId, config);
        setDirty(false);
      } else if (publication) {
        if (action === 'delete') await deleteClickStackRulePublication(rule.id, publication.id);
        else await runClickStackRulePublication(rule.id, publication.id, action, rule.version);
      }
      setPublications(await listClickStackRulePublications(rule.id));
      await onChanged?.();
      message.success(action === 'publish' ? 'Saved Search and active Alert published to ClickStack.' : 'ClickStack publication updated.');
    } catch (cause: any) {
      if (!cause?.errorFields) setError(errorText(cause));
      // A failed create/update may have succeeded remotely. Preserve the server journal in the UI.
      if (['publish', 'refresh', 'delete'].includes(action)) {
        try { setPublications(await listClickStackRulePublications(rule.id)); } catch { /* Keep the original error visible. */ }
      }
    } finally { setBusy(''); }
  };

  const disabled = readonly || loading || Boolean(busy);
  const uncertain = publication && ['pending', 'pending_sync'].includes(publication.status);
  const sourceId = Form.useWatch('source_id', form);
  const webhookId = Form.useWatch('webhook_id', form);
  const options = (rows: Array<{ id: string; name: string }> | undefined, current: string) => {
    const result = (rows || []).map(row => ({ value: row.id, label: row.name }));
    return current && !result.some(row => row.value === current) ? [...result, { value: current, label: current }] : result;
  };

  return <Spin spinning={loading}>
    {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12, overflowWrap: 'anywhere' }} />}
    {!loading && !integrations.length ? error ? <Button icon={<RefreshCw size={16} />} onClick={() => setReload(value => value + 1)}>Retry</Button>
      : <Empty description="No ClickStack Rule Publisher configured"><Button href="/settings/integrations">Integrations</Button></Empty> : <>
      <Space wrap style={{ marginBottom: 16 }}>
        <Select aria-label="ClickStack publisher" value={integrationId || undefined} disabled={Boolean(busy)} onChange={value => { setError(''); setIntegrationId(value); }}
          style={{ width: 280, maxWidth: '100%' }} options={integrations.map(row => ({ value: row.id, label: row.name }))} />
        <Tag>{publication?.status || 'Not configured'}</Tag>
        {publication?.published_version && <Tag>Published v{publication.published_version}</Tag>}
        {publication && (publication.config_changed || publication.rule_changed) && <Tag color="gold">Unpublished changes</Tag>}
        <Button icon={<RefreshCw size={16} />} disabled={disabled || discovering || !integrationId} loading={discovering}
          onClick={() => { setError(''); setDiscoveryReload(value => value + 1); }}>Refresh Sources / Webhooks</Button>
      </Space>
      {publication?.message && <Alert type="warning" showIcon message={publication.message} style={{ marginBottom: 12 }} />}
      {publication && <Descriptions size="small" column={1} style={{ marginBottom: 12, overflowWrap: 'anywhere' }} items={[
        { key: 'search', label: 'Saved Search ID', children: publication.saved_search_id || '-' },
        { key: 'alert', label: 'Alert ID', children: publication.alert_id || '-' },
        { key: 'time', label: 'Last updated', children: publication.updated_at },
      ]} />}
      <Form form={form} layout="vertical" initialValues={defaults} disabled={disabled}
        onValuesChange={() => { setDirty(true); setQuery(''); setError(''); }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '0 20px' }}>
          <Form.Item name="source_id" label="Log Source" rules={[{ required: true }]}><Select showSearch optionFilterProp="label" loading={discovering} options={options(discovery?.sources, sourceId)} /></Form.Item>
          <Form.Item name="webhook_id" label="Webhook" rules={[{ required: true }]}><Select showSearch optionFilterProp="label" loading={discovering} options={options(discovery?.webhooks, webhookId)} /></Form.Item>
          <Form.Item name="interval" label="Evaluation interval"><Select options={['1m', '5m', '15m', '30m', '1h', '6h', '12h', '1d'].map(value => ({ value, label: value }))} /></Form.Item>
          <Form.Item name="threshold_type" label="Trigger comparison"><Select options={[
            { value: 'above', label: '>=' }, { value: 'above_exclusive', label: '>' }, { value: 'below', label: '<' },
            { value: 'below_or_equal', label: '<=' }, { value: 'equal', label: '=' }, { value: 'not_equal', label: '!=' },
          ]} /></Form.Item>
          <Form.Item name="threshold" label="Result count" rules={[{ required: true }]}><InputNumber min={0} max={1000000} precision={0} /></Form.Item>
        </div>
        <Form.Item label="ClickStack field mappings">
          <Form.List name="mappings">{(fields, { add, remove }) => <>
            {fields.map(field => <div key={field.key} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) 32px', gap: 8 }}>
              <Form.Item name={[field.name, 'sigma']} rules={[{ required: true }, { pattern: fieldPattern }, { max: 255 }]}><Input aria-label="Sigma field" placeholder="Sigma field" /></Form.Item>
              <Form.Item name={[field.name, 'field']} rules={[{ required: true }, { pattern: fieldPattern }, { max: 255 }]}><Input aria-label="ClickStack field" placeholder="ClickStack field" /></Form.Item>
              <Button aria-label="Remove field mapping" title="Remove field mapping" icon={<Trash2 size={16} />} onClick={() => remove(field.name)} />
            </div>)}
            <Button icon={<Plus size={16} />} disabled={disabled || fields.length >= 200} onClick={() => add({ sigma: '', field: '' })}>Add Mapping</Button>
          </>}</Form.List>
        </Form.Item>
      </Form>
      <Space wrap style={{ marginBottom: 16 }}>
        <Button icon={<Save size={16} />} disabled={disabled || !integrationId || Boolean(uncertain)} loading={busy === 'save'} onClick={() => run('save')}>Save Configuration</Button>
        <Button icon={<Code size={16} />} disabled={disabled || !integrationId} loading={busy === 'compile'} onClick={() => run('compile')}>Compile Lucene</Button>
        <Popconfirm title="Publish an active ClickStack Alert?" description="It can immediately evaluate data and send Webhook notifications."
          disabled={disabled || !publication || dirty || Boolean(uncertain)} onConfirm={() => run('publish')}>
          <Button type="primary" icon={<Upload size={16} />} disabled={disabled || !publication || dirty || Boolean(uncertain)} loading={busy === 'publish'}>Publish to ClickStack</Button>
        </Popconfirm>
        <Button icon={<RefreshCw size={16} />} disabled={disabled || !publication} loading={busy === 'refresh'} onClick={() => run('refresh')}>Refresh Status</Button>
        <Popconfirm title="Delete the ClickStack Alert, Saved Search and binding?" description="The local Sigma rule will be kept."
          disabled={disabled || !publication} onConfirm={() => run('delete')}>
          <Button danger icon={<Trash2 size={16} />} disabled={disabled || !publication}>Delete Remote Rule</Button>
        </Popconfirm>
      </Space>
      <Tabs items={[
        { key: 'lucene', label: 'Lucene', children: <Input.TextArea aria-label="ClickStack Lucene query" readOnly rows={12} value={query || publication?.published_query || ''} style={{ fontFamily: 'monospace' }} /> },
        { key: 'sigma', label: 'Sigma', children: <Input.TextArea aria-label="ClickStack Sigma rule" readOnly rows={12} value={rule.yaml} style={{ fontFamily: 'monospace' }} /> },
        { key: 'versions', label: 'Versions', children: <Table rowKey="version" size="small" dataSource={versions} pagination={{ pageSize: 10 }} columns={[
          { title: 'Version', dataIndex: 'version' }, { title: 'Change', dataIndex: 'change_type' },
          { title: 'Author', dataIndex: 'changed_by' }, { title: 'Time', dataIndex: 'created_at' },
        ]} /> },
      ]} />
    </>}
  </Spin>;
}
