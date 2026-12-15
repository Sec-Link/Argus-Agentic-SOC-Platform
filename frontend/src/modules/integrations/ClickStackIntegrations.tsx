import React, { useEffect, useState } from 'react';
import { Alert, Button, Descriptions, Form, Input, Modal, Select, Switch, message } from 'antd';
import { FlaskConical, Save } from 'lucide-react';
import {
  createIntegration, updateIntegration, testClickStackIntegration, discoverClickStackIntegration,
  type ClickStackConfig, type ClickStackDiscovery, type ClickStackIntegration,
} from 'services/integrations';

type Values = ClickStackConfig & { name: string };
const defaults: Values = { name: 'ClickStack Rule Publisher', host: '', api_key: '', verify_certs: true, source_id: '', webhook_id: '' };

export default function ClickStackIntegrations({ open, item, items, isReadonly, onSelect, onClose, onChanged }: {
  open: boolean; item?: ClickStackIntegration; items: ClickStackIntegration[]; isReadonly: boolean;
  onSelect: (id: string) => void; onClose: () => void; onChanged: () => Promise<void>;
}) {
  const [form] = Form.useForm<Values>();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [discovery, setDiscovery] = useState<ClickStackDiscovery | null>(null);
  const host = Form.useWatch('host', form);
  const verify = Form.useWatch('verify_certs', form);
  const changedHost = Boolean(item && host?.replace(/\/+$/, '') !== item.config.host);
  useEffect(() => {
    if (!open) return;
    form.resetFields();
    form.setFieldsValue({ ...defaults, ...item?.config, name: item?.name || defaults.name, api_key: '' });
    setError(''); setDiscovery(null);
  }, [open, item, form]);

  const run = async (action: 'save' | 'test') => {
    let values: Values;
    try { values = await form.validateFields(); } catch { return; }
    const { name, ...rawConfig } = values;
    const config = { ...rawConfig, source_id: rawConfig.source_id || '', webhook_id: rawConfig.webhook_id || '' };
    setBusy(action); setError('');
    try {
      if (action === 'test') {
        setDiscovery(null);
        setDiscovery(item?.id ? await discoverClickStackIntegration(item.id, config) : await testClickStackIntegration(config));
      } else {
        const body = { name: name.trim(), type: 'clickstack_rule_publisher', config };
        const saved = item?.id ? await updateIntegration(item.id, body) : await createIntegration(body);
        form.setFieldsValue({ api_key: '' });
        await onChanged(); onSelect(saved.id);
        message.success('ClickStack publisher saved.');
      }
    } catch (cause: any) {
      const detail = cause?.response?.data;
      setError(typeof detail?.detail === 'string' ? detail.detail : detail && typeof detail === 'object'
        ? JSON.stringify(detail) : 'ClickStack request failed. Check the API URL and permissions.');
    } finally { setBusy(''); }
  };

  return <Modal open={open} title="ClickStack / HyperDX Rule Publisher" width={640} onCancel={busy ? undefined : onClose}
    maskClosable={!busy} footer={[
      <Button key="close" disabled={Boolean(busy)} onClick={onClose}>Close</Button>,
      <Button key="test" icon={<FlaskConical size={16} />} disabled={isReadonly || Boolean(busy)} loading={busy === 'test'} onClick={() => run('test')}>Test Connection</Button>,
      <Button key="save" type="primary" icon={<Save size={16} />} disabled={isReadonly || Boolean(busy)} loading={busy === 'save'} onClick={() => run('save')}>Save Configuration</Button>,
    ]}>
    <Select aria-label="ClickStack configuration" value={item?.id || 'new'} disabled={Boolean(busy)} onChange={onSelect}
      style={{ width: '100%', marginBottom: 16 }} options={[{ value: 'new', label: 'New connection' }, ...items.map(row => ({ value: row.id, label: row.name }))]} />
    <Form form={form} layout="vertical" initialValues={defaults} disabled={isReadonly || Boolean(busy)}
      onValuesChange={changes => { setError(''); if ('host' in changes || 'api_key' in changes || 'verify_certs' in changes) setDiscovery(null); }}>
      <Form.Item name="name" label="Integration name" rules={[{ required: true, whitespace: true }, { max: 200 }]}><Input /></Form.Item>
      <Form.Item name="host" label="HyperDX API origin" rules={[{ required: true }, { type: 'url' }]}><Input placeholder="https://hyperdx.example.com" /></Form.Item>
      <Form.Item name="api_key" label="Personal API Access Key" rules={[{ required: !item?.config.api_key_configured || changedHost }]}>
        <Input.Password autoComplete="new-password" placeholder={item?.config.api_key_configured && !changedHost ? 'Configured; leave blank to keep' : ''} />
      </Form.Item>
      <Form.Item name="verify_certs" label="Verify TLS certificate" valuePropName="checked"><Switch /></Form.Item>
      {verify === false && <Alert type="warning" showIcon message="TLS certificate verification is disabled." style={{ marginBottom: 16 }} />}
      <Form.Item name="source_id" label="Default log Source"><Select allowClear showSearch optionFilterProp="label"
        options={discovery?.sources.map(row => ({ value: row.id, label: row.name })) || (item?.config.source_id ? [{ value: item.config.source_id, label: item.config.source_id }] : [])} /></Form.Item>
      <Form.Item name="webhook_id" label="Default Webhook"><Select allowClear showSearch optionFilterProp="label"
        options={discovery?.webhooks.map(row => ({ value: row.id, label: row.name })) || (item?.config.webhook_id ? [{ value: item.config.webhook_id, label: item.config.webhook_id }] : [])} /></Form.Item>
    </Form>
    {error && <Alert type="error" showIcon message={error} style={{ marginTop: 12, overflowWrap: 'anywhere' }} />}
    {discovery && <Descriptions title="Connection succeeded" column={1} size="small" items={[
      { key: 'status', label: 'HTTP status', children: discovery.status },
      { key: 'sources', label: 'Log Sources', children: discovery.sources.length },
      { key: 'webhooks', label: 'Webhooks', children: discovery.webhooks.length },
    ]} />}
  </Modal>;
}
