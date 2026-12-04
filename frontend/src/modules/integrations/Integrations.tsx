import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Divider,
  Input,
  InputNumber,
  Modal,
  Row,
  Select,
  Space,
  Typography,
  message,
} from 'antd';
import {
  createIntegration,
  deleteIntegration,
  listIntegrations,
  testEsIntegration,
  updateIntegration,
} from 'services/integrations';
import { getIsReadonly } from 'lib/auth';
import SplunkIntegrations from './SplunkIntegrations';
import { useGuide } from 'components/layout/useGuide';
import type { GuideStep } from 'components/layout/useGuide';
import ClickHouseIntegrations from './ClickHouseIntegrations';
import ClickStackIntegrations from './ClickStackIntegrations';
import { Database } from 'lucide-react';
import type { ClickHouseIntegration, ClickStackIntegration } from 'services/integrations';

const { Title, Text } = Typography;

type AuthType = 'none' | 'basic' | 'api_key';
type ProtocolType = 'https' | 'http';
type ConnectorKind = 'elasticsearch' | 'kibana';

type ElasticFormData = {
  name: string;
  protocol: ProtocolType;
  host: string;
  port: number;
  authType: AuthType;
  username: string;
  password: string;
  apiKey: string;
  index: string;
  path: string;
};

const CONNECTOR_DEFAULTS: Record<ConnectorKind, ElasticFormData> = {
  elasticsearch: {
    name: 'Elastic Stack (ELK)',
    protocol: 'https',
    host: '',
    port: 9200,
    authType: 'none',
    username: '',
    password: '',
    apiKey: '',
    index: 'alerts',
    path: '/_cluster/health',
  },
  kibana: {
    name: 'Kibana',
    protocol: 'https',
    host: '',
    port: 5601,
    authType: 'none',
    username: '',
    password: '',
    apiKey: '',
    index: '',
    path: '/api/status',
  },
};

const GUIDE_STEPS: GuideStep[] = [
  {
    selector: '[data-tour="in-intro"]',
    title: '1. Connect your SIEM',
    description: 'This page manages the connectors that bring data and detection rules in and out of the platform.',
    placement: 'bottom',
  },
  {
    selector: '[data-tour="in-grid"]',
    title: '2. Available connectors',
    description: 'Each card is one connector, such as Elasticsearch, Kibana, Splunk or the Splunk Rule Publisher. Click a card to open its settings.',
    placement: 'top',
  },
  {
    selector: '[data-tour="in-status"]',
    title: '3. Check the status',
    description: 'A card is marked Installed once it has been configured, and Available if it has not been set up yet.',
    placement: 'left',
  },
  {
    selector: '[data-tour="in-actions"]',
    title: '4. Setup or configure',
    description: 'Use Setup Integration to add a connector, or Configure to change its connection details. Delete removes an installed connector (not shown for read-only accounts).',
    placement: 'top',
  },
];

const HOST_PATTERN = /^(localhost|(([a-zA-Z0-9-]+\.)*[a-zA-Z0-9-]+)|(\d{1,3}(\.\d{1,3}){3}))$/;

const Integrations: React.FC = () => {
  const [items, setItems] = useState<any[]>([]);
  const [splunkOpen, setSplunkOpen] = useState(false);
  const [clickhouseOpen, setClickhouseOpen] = useState(false);
  const [clickhouseId, setClickhouseId] = useState('');
  const [clickstackOpen, setClickstackOpen] = useState(false);
  const [clickstackId, setClickstackId] = useState('');
  const [publisherOpen, setPublisherOpen] = useState(false);
  const [publisherId, setPublisherId] = useState('');
  const [isReadonly, setIsReadonly] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [connectorKind, setConnectorKind] = useState<ConnectorKind>('elasticsearch');
  const [editingItem, setEditingItem] = useState<any | null>(null);
  const [formData, setFormData] = useState<ElasticFormData>(CONNECTOR_DEFAULTS.elasticsearch);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hostTouched, setHostTouched] = useState(false);
  // Dynamic index fetching lifecycle states:
  // - indicesLoading: async in-flight state for "Fetch Indices"
  // - indicesList: fetched index options to populate combobox
  const [indicesLoading, setIndicesLoading] = useState(false);
  const [indicesList, setIndicesList] = useState<string[]>([]);
  const guide = useGuide(GUIDE_STEPS);
  const [testResult, setTestResult] = useState({
    open: false,
    ok: true,
    title: '',
    detail: '',
  });

  useEffect(() => {
    setIsReadonly(getIsReadonly());
    fetchList();
  }, []);

  const elkItems = useMemo(
    () => (Array.isArray(items) ? items.filter((item: any) => item?.type === 'elasticsearch') : []),
    [items]
  );
  const kibanaItems = useMemo(
    () => (Array.isArray(items) ? items.filter((item: any) => item?.type === 'kibana') : []),
    [items]
  );

  const getErrorText = (e: any) => {
    const detail = e?.response?.data?.detail;
    const error = e?.response?.data?.error;
    const body = e?.response?.data?.body;
    const msg = e?.message;
    if (typeof detail === 'string' && detail) return detail;
    if (typeof error === 'string' && error) return error;
    if (typeof body === 'string' && body) return body;
    if (body && typeof body === 'object') return JSON.stringify(body, null, 2);
    if (typeof msg === 'string' && msg) return msg;
    return String(e);
  };

  const fetchList = async () => {
    try {
      const r = await listIntegrations();
      setItems(Array.isArray(r) ? r : []);
    } catch {
      setItems([]);
    }
  };

  // Parse persisted integration config into UI-friendly fields.
  const normalizeFromItem = (item: any, kind: ConnectorKind): ElasticFormData => {
    const defaults = CONNECTOR_DEFAULTS[kind];
    const cfg = item?.config || {};
    const hostRaw = String(cfg.host || item?.host || '').trim();
    let protocol: ProtocolType = defaults.protocol;
    let host = '';
    let port = defaults.port;
    try {
      const parsed = new URL(hostRaw);
      protocol = parsed.protocol === 'http:' ? 'http' : 'https';
      host = parsed.hostname;
      port = parsed.port ? Number(parsed.port) : defaults.port;
    } catch {
      host = hostRaw.replace(/^https?:\/\//, '').split(':')[0] || '';
      const maybePort = Number(hostRaw.split(':').pop());
      port = Number.isFinite(maybePort) && maybePort > 0 ? maybePort : defaults.port;
    }

    const authType: AuthType = cfg.auth_type === 'basic' || cfg.auth_type === 'api_key' ? cfg.auth_type : 'none';

    return {
      name: item?.name || defaults.name,
      protocol,
      host,
      port: port >= 1 && port <= 65535 ? port : defaults.port,
      authType,
      username: String(cfg.username || ''),
      password: String(cfg.password || ''),
      apiKey: String(cfg.api_key || ''),
      index: String(cfg.index || defaults.index),
      path: String(cfg.path || defaults.path),
    };
  };

  const resetModalState = () => {
    setEditingItem(null);
    setConnectorKind('elasticsearch');
    setFormData(CONNECTOR_DEFAULTS.elasticsearch);
    setHostTouched(false);
    setTesting(false);
    setSaving(false);
  };

  // Clicking a connector card opens modal with existing values if available.
  const openFromCard = (kind: ConnectorKind, item?: any) => {
    const defaults = CONNECTOR_DEFAULTS[kind];
    setConnectorKind(kind);
    setHostTouched(false);
    if (item) {
      setEditingItem(item);
      const normalized = normalizeFromItem(item, kind);
      setFormData(normalized);
      setIndicesList(normalized.index ? [normalized.index] : []);
    } else {
      setEditingItem(null);
      setFormData(defaults);
      setIndicesList(defaults.index ? [defaults.index] : []);
    }
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    resetModalState();
  };

  const setField = <K extends keyof ElasticFormData>(key: K, value: ElasticFormData[K]) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
  };

  const buildHostUrl = () => `${formData.protocol}://${formData.host.trim()}:${formData.port}`;
  const hostValid = HOST_PATTERN.test(formData.host.trim());
  const portValid = Number.isFinite(formData.port) && formData.port >= 1 && formData.port <= 65535;

  const validateForm = (forTesting = false) => {
    const host = formData.host.trim();
    if (!host) {
      message.warning('Host is required.');
      return false;
    }
    if (!HOST_PATTERN.test(host)) {
      message.warning('Host format is invalid.');
      return false;
    }
    if (!portValid) {
      message.warning('Port must be between 1 and 65535.');
      return false;
    }
    if (!forTesting) {
      if (connectorKind === 'elasticsearch' && !formData.index.trim()) {
        message.warning('Target index is required.');
        return false;
      }
      // Conditional auth validation is driven by selected authType.
      if (formData.authType === 'basic') {
        if (!formData.username.trim()) {
          message.warning('Username is required for Basic Authentication.');
          return false;
        }
        if (!formData.password.trim()) {
          message.warning('Password is required for Basic Authentication.');
          return false;
        }
      }
      if (formData.authType === 'api_key' && !formData.apiKey.trim()) {
        message.warning('API Key token is required for API Key authentication.');
        return false;
      }
    }
    return true;
  };

  // Serialize form into backend payload contract.
  const toIntegrationPayload = () => {
    const defaults = CONNECTOR_DEFAULTS[connectorKind];
    const host = buildHostUrl();
    const cfg: any = {
      host,
      path: formData.path.trim() || defaults.path,
      protocol: formData.protocol,
      port: formData.port,
      auth_type: formData.authType,
      verify_certs: formData.protocol === 'https',
    };
    if (connectorKind === 'elasticsearch') {
      cfg.index = formData.index.trim() || defaults.index;
    }

    if (formData.authType === 'basic') {
      cfg.username = formData.username.trim();
      cfg.password = formData.password;
      cfg.api_key = '';
    } else if (formData.authType === 'api_key') {
      cfg.username = '';
      cfg.password = '';
      cfg.api_key = formData.apiKey.trim();
    } else {
      cfg.username = '';
      cfg.password = '';
      cfg.api_key = '';
    }

    return {
      name: formData.name.trim() || defaults.name,
      type: connectorKind,
      config: cfg,
    };
  };

  // Test endpoint call without persisting configuration.
  const handleTestConnection = async () => {
    if (!validateForm(true)) return;
    setTesting(true);
    try {
      const payload = toIntegrationPayload();
      const testPayload: any = {
        host: payload.config.host,
        path: payload.config.path,
        auth_type: payload.config.auth_type,
        api_key: payload.config.api_key,
      };
      if (formData.authType === 'basic') {
        testPayload.username = payload.config.username;
        testPayload.password = payload.config.password;
      }
      const res = await testEsIntegration(testPayload);
      setTestResult({
        open: true,
        ok: true,
        title: 'Connection OK',
        detail: typeof res === 'string' ? res : JSON.stringify(res, null, 2),
      });
    } catch (e: any) {
      setTestResult({
        open: true,
        ok: false,
        title: 'Connection failed',
        detail: getErrorText(e),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (!validateForm(false)) return;
    setSaving(true);
    try {
      const payload = toIntegrationPayload();
      if (editingItem?.id) {
        await updateIntegration(editingItem.id, payload);
      } else {
        await createIntegration(payload);
      }
      message.success('Integration saved.');
      try {
        window.dispatchEvent(new Event('siem_es_connector_switched'));
      } catch {}
      closeModal();
      fetchList();
    } catch (e: any) {
      message.error(`Save failed: ${getErrorText(e)}`);
    } finally {
      setSaving(false);
    }
  };

  // Fetch live indices using current protocol/host/port/auth form state.
  // Uses existing backend ES test proxy with _cat endpoint and maps response into dropdown options.
  const handleFetchIndices = async () => {
    if (!validateForm(true)) return;
    setIndicesLoading(true);
    try {
      const payload = toIntegrationPayload();
      const testPayload: any = {
        host: payload.config.host,
        path: '/_cat/indices?format=json&h=index',
      };
      if (formData.authType === 'basic') {
        testPayload.username = payload.config.username;
        testPayload.password = payload.config.password;
      }
      // API-key auth depends on backend proxy support; included for forward compatibility.
      if (formData.authType === 'api_key') {
        testPayload.api_key = payload.config.api_key;
      }

      const res = await testEsIntegration(testPayload);
      let parsed: any = res?.body ?? res;
      if (typeof parsed === 'string') {
        try {
          parsed = JSON.parse(parsed);
        } catch {
          parsed = [];
        }
      }
      const extracted = Array.isArray(parsed)
        ? parsed.map((row: any) => String(row?.index || '').trim()).filter(Boolean)
        : [];
      const unique = Array.from(new Set(extracted));
      setIndicesList(unique);
      if (unique.length > 0 && !unique.includes(formData.index)) {
        setField('index', unique[0]);
      }
      if (unique.length === 0) {
        message.info('No indices returned from the current endpoint.');
      }
    } catch (e: any) {
      message.error(`Failed to fetch indices: ${getErrorText(e)}`);
    } finally {
      setIndicesLoading(false);
    }
  };

  const handleDelete = async (item: any) => {
    const name = item?.name || item?.id || 'this integration';
    const ok = window.confirm(`Delete ${name}? This cannot be undone.`);
    if (!ok) return;
    try {
      await deleteIntegration(item.id);
      message.success('Deleted');
      fetchList();
    } catch (e: any) {
      message.error(`Delete failed: ${getErrorText(e)}`);
    }
  };

  const splunkItem = items.find((item: any) => item?.type === 'splunk_search');
  const clickhouseItems = items.filter((item: any) => item?.type === 'clickhouse') as ClickHouseIntegration[];
  const clickhouseItem = clickhouseId === 'new' ? undefined : clickhouseItems.find(item => item.id === clickhouseId) || clickhouseItems[0];
  const publisherItems = items.filter((item: any) => item?.type === 'splunk_rule_publisher');
  const clickstackItems = items.filter(item => item?.type === 'clickstack_rule_publisher') as ClickStackIntegration[];
  const clickstackItem = clickstackId === 'new' ? undefined : clickstackItems.find(item => item.id === clickstackId) || clickstackItems[0];
  const publisherItem = publisherId === 'new' ? undefined : publisherItems.find((item: any) => item.id === publisherId) || publisherItems[0];

  type IntegrationCardConfig = {
    key: 'elastic' | 'kibana' | 'splunk' | 'splunk-publisher' | 'clickhouse' | 'clickstack-publisher';
    title: string;
    subtitle: string;
    description: string;
    logo?: string;
    icon?: React.ReactNode;
    isInstalled: boolean;
    onConfigure: () => void;
    onUninstall?: () => void;
    onUnavailable?: () => void;
  };

  const elasticInstalled = Boolean(elkItems[0]?.id && elkItems[0]?.config?.host);
  const kibanaInstalled = Boolean(kibanaItems[0]?.id && kibanaItems[0]?.config?.host);
  const integrationCards: IntegrationCardConfig[] = [
    {
      key: 'clickstack-publisher', title: 'ClickStack / HyperDX', subtitle: 'Rule Publisher', description: 'HyperDX External API v2',
      icon: <Database size={46} color="#db456c" />, isInstalled: Boolean(clickstackItems.length),
      onConfigure: () => { setClickstackId(clickstackItems[0]?.id || 'new'); setClickstackOpen(true); },
      onUninstall: clickstackItem?.id ? () => handleDelete(clickstackItem) : undefined,
    },
    {
      key: 'clickhouse', title: 'ClickHouse', subtitle: 'Alert Data Connector', description: 'ClickHouse HTTP API',
      icon: <Database size={46} color="#f4d338" />, isInstalled: Boolean(clickhouseItems.length),
      onConfigure: () => { setClickhouseId(clickhouseItems[0]?.id || 'new'); setClickhouseOpen(true); },
      onUninstall: clickhouseItem?.id ? () => handleDelete(clickhouseItem) : undefined,
    },
    {
      key: 'elastic',
      title: 'Elastic Stack',
      subtitle: 'ELK Connector',
      description: 'Ingest and analyze security event logs and system metrics via automated cluster pipelines.',
      logo: '/elastic-logo.png',
      isInstalled: elasticInstalled,
      onConfigure: () => openFromCard('elasticsearch', elkItems[0]),
      onUninstall: elkItems[0]?.id ? () => handleDelete(elkItems[0]) : undefined,
    },
    {
      key: 'kibana',
      title: 'Kibana',
      subtitle: 'Kibana Connector',
      description: 'Publish detection rules and actions through Kibana APIs without configuring an ingestion target mapping.',
      logo: '/elastic-logo.png',
      isInstalled: kibanaInstalled,
      onConfigure: () => openFromCard('kibana', kibanaItems[0]),
      onUninstall: kibanaItems[0]?.id ? () => handleDelete(kibanaItems[0]) : undefined,
    },
    {
      key: 'splunk',
      title: 'Splunk',
      subtitle: 'SIEM Sync Connector',
      description: 'Splunk management API',
      logo: '/splunk-logo.svg',
      isInstalled: Boolean(splunkItem?.id),
      onConfigure: () => setSplunkOpen(true),
      onUninstall: splunkItem?.id ? () => handleDelete(splunkItem) : undefined,
    },
    {
      key: 'splunk-publisher',
      title: 'Splunk Rule Publisher',
      subtitle: 'Splunk Enterprise',
      description: 'Detection rule publishing',
      logo: '/splunk-logo.svg',
      isInstalled: Boolean(publisherItem?.id),
      onConfigure: () => { setPublisherId(publisherItems[0]?.id || 'new'); setPublisherOpen(true); },
      onUninstall: publisherItem?.id ? () => handleDelete(publisherItem) : undefined,
    },
  ];

  const renderIntegrationCard = (card: IntegrationCardConfig) => {
    const badgeStyle: React.CSSProperties = card.isInstalled
      ? {
          background: '#ecfdf3',
          border: '1px solid #86efac',
          color: '#166534',
        }
      : {
          background: '#f8fafc',
          border: '1px solid #cbd5e1',
          color: '#475569',
        };

    return (
      <Card
        key={card.key}
        data-tour="in-card"
        hoverable
        onClick={card.onConfigure}
        style={{
          width: '100%',
          maxWidth: 440,
          minHeight: 276,
          position: 'relative',
          borderRadius: 8,
          border: '1px solid rgba(100,116,139,0.58)',
          background: 'rgba(15,23,42,0.46)',
          boxShadow: '0 1px 0 rgba(148,163,184,0.12) inset',
          transition: 'border-color 180ms ease, box-shadow 180ms ease, transform 180ms ease',
        }}
        styles={{
          body: {
            height: '100%',
            padding: 24,
            display: 'flex',
            flexDirection: 'column',
          },
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.borderColor = 'rgba(148,163,184,0.9)';
          e.currentTarget.style.boxShadow = '0 0 0 1px rgba(59,130,246,0.22), 0 18px 38px rgba(2,6,23,0.34)';
          e.currentTarget.style.transform = 'translateY(-2px)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.borderColor = 'rgba(100,116,139,0.58)';
          e.currentTarget.style.boxShadow = '0 1px 0 rgba(148,163,184,0.12) inset';
          e.currentTarget.style.transform = 'translateY(0)';
        }}
      >
        {/* Pill badge is absolutely positioned so Ant Design card layout cannot stretch it into a distorted circle. */}
        <span
          data-tour="in-status"
          style={{
            ...badgeStyle,
            position: 'absolute',
            top: 18,
            right: 18,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: 24,
            padding: '2px 10px',
            borderRadius: 999,
            fontSize: 12,
            fontWeight: 600,
            lineHeight: 1,
            whiteSpace: 'nowrap',
          }}
        >
          {card.isInstalled ? 'Installed' : 'Available'}
        </span>

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, paddingRight: 96 }}>
          <div
            style={{
              width: 78,
              height: 78,
              borderRadius: 8,
              border: '1px solid rgba(148,163,184,0.34)',
              background: 'rgba(2,6,23,0.32)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {card.icon || <img src={card.logo} alt={`${card.title} logo`} style={{ width: 54, height: 54, objectFit: 'contain' }} />}
          </div>
        </div>

        <div style={{ marginTop: 16 }}>
          <Title level={4} style={{ margin: 0, fontSize: 22, lineHeight: 1.2 }}>
            {card.title}
          </Title>
          <Text type="secondary" style={{ display: 'block', marginTop: 4 }}>
            {card.subtitle}
          </Text>
        </div>

        <Text style={{ display: 'block', marginTop: 12, lineHeight: 1.55, color: 'var(--text-secondary)' }}>
          {card.description}
        </Text>

        <div style={{ flex: 1 }} />

        {/* Conditional lifecycle actions: installed cards can be configured and uninstalled; available cards only start setup. */}
        <Space style={{ marginTop: 18 }} data-tour="in-actions">
          <Button type="primary" onClick={(e) => { e.stopPropagation(); card.onConfigure(); }}>
            {card.isInstalled ? 'Configure' : 'Setup Integration'}
          </Button>
          {card.isInstalled && card.onUninstall && !isReadonly ? (
            <Button danger onClick={(e) => { e.stopPropagation(); card.onUninstall?.(); }}>
              Delete
            </Button>
          ) : null}
        </Space>
      </Card>
    );
  };

  return (
    <div style={{ padding: 12 }}>
      <Card title="Integrations">
        {isReadonly && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message="Read-only view"
            description="Guest accounts can view configured integrations but cannot edit credentials."
          />
        )}

        <Text type="secondary" data-tour="in-intro">
          Manage and configure your SIEM data ingestion pipelines and connectors.
        </Text>

        <div
          data-tour="in-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 440px))',
            gap: 20,
            marginTop: 10,
            alignItems: 'stretch',
            justifyContent: 'start',
          }}
        >
          {integrationCards.map(renderIntegrationCard)}
        </div>
      </Card>
      {guide}

      <SplunkIntegrations open={splunkOpen} item={splunkItem} isReadonly={isReadonly} onClose={() => setSplunkOpen(false)} onChanged={fetchList} />
      <ClickHouseIntegrations open={clickhouseOpen} item={clickhouseItem} items={clickhouseItems} onSelect={setClickhouseId}
        isReadonly={isReadonly} onClose={() => setClickhouseOpen(false)} onChanged={fetchList} />
      <ClickStackIntegrations open={clickstackOpen} item={clickstackItem} items={clickstackItems} onSelect={setClickstackId}
        isReadonly={isReadonly} onClose={() => setClickstackOpen(false)} onChanged={fetchList} />
      <SplunkIntegrations publisher open={publisherOpen} item={publisherItem} publisherItems={publisherItems}
        onSelectPublisher={setPublisherId} isReadonly={isReadonly} onClose={() => setPublisherOpen(false)} onChanged={fetchList} />

      <Modal
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img src="/elastic-logo.png" alt="Elastic logo" style={{ width: 22, height: 22, objectFit: 'contain' }} />
            <span>{connectorKind === 'kibana' ? 'Configure Kibana' : 'Configure Elasticsearch'}</span>
          </div>
        }
        open={modalOpen && !isReadonly}
        onCancel={closeModal}
        footer={[
          <Button key="cancel" onClick={closeModal} disabled={testing || saving}>
            Cancel
          </Button>,
          <Button key="test" onClick={handleTestConnection} loading={testing} disabled={saving}>
            Test Connection
          </Button>,
          <Button key="save" type="primary" onClick={handleSave} loading={saving} disabled={testing}>
            Save Configuration
          </Button>,
        ]}
        width={820}
        styles={{
          body: {
            paddingTop: 10,
          },
        }}
      >
        {/* Controlled form state (formData) keeps all values parameterized and reactive. */}
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <div style={{ maxWidth: 420 }}>
            <Text strong>Integration Name</Text>
            <Input
              value={formData.name}
              onChange={(e) => setField('name', e.target.value)}
              placeholder="e.g., production-logs"
              disabled={testing || saving}
              style={{ marginTop: 6, borderRadius: 10 }}
            />
          </div>

          <Row gutter={12}>
            <Col xs={24} md={8}>
              <Text strong>Connection Protocol</Text>
              <Select
                value={formData.protocol}
                onChange={(v) => setField('protocol', v as ProtocolType)}
                options={[
                  { label: 'HTTPS', value: 'https' },
                  { label: 'HTTP', value: 'http' },
                ]}
                disabled={testing || saving}
                style={{ width: '100%', marginTop: 6 }}
              />
            </Col>
            <Col xs={24} md={10}>
              <Text strong>Host</Text>
              <Input
                value={formData.host}
                onChange={(e) => setField('host', e.target.value)}
                onBlur={() => setHostTouched(true)}
                placeholder="e.g., localhost or 10.0.0.1"
                disabled={testing || saving}
                status={hostTouched && !hostValid ? 'error' : ''}
                style={{ marginTop: 6, borderRadius: 10 }}
              />
              {hostTouched && !hostValid && (
                <Text type="danger" style={{ fontSize: 12 }}>
                  Enter a valid hostname or IPv4 address.
                </Text>
              )}
            </Col>
            <Col xs={24} md={6}>
              <Text strong>Port</Text>
              <InputNumber
                min={1}
                max={65535}
                value={formData.port}
                onChange={(v) => setField('port', Number(v || 9200))}
                disabled={testing || saving}
                style={{ width: '100%', marginTop: 6, borderRadius: 10 }}
              />
            </Col>
          </Row>

          <Divider style={{ margin: '2px 0' }}>Authentication</Divider>

          <Row gutter={12}>
            <Col xs={24} md={12}>
              <Text strong>Authentication Type</Text>
              <Select
                value={formData.authType}
                onChange={(v) => setField('authType', v as AuthType)}
                disabled={testing || saving}
                style={{ width: '100%', marginTop: 6 }}
                options={[
                  { label: 'No Authentication', value: 'none' },
                  { label: 'Basic Authentication', value: 'basic' },
                  { label: 'API Key', value: 'api_key' },
                ]}
              />
            </Col>
          </Row>

          {/* Conditional rendering: credentials shown only for selected auth mode. */}
          {formData.authType === 'basic' && (
            <Row gutter={12}>
              <Col xs={24} md={12}>
                <Text strong>Username</Text>
                <Input
                  value={formData.username}
                  onChange={(e) => setField('username', e.target.value)}
                  disabled={testing || saving}
                  style={{ marginTop: 6, borderRadius: 10 }}
                />
              </Col>
              <Col xs={24} md={12}>
                <Text strong>Password</Text>
                <Input.Password
                  value={formData.password}
                  onChange={(e) => setField('password', e.target.value)}
                  disabled={testing || saving}
                  style={{ marginTop: 6, borderRadius: 10 }}
                />
              </Col>
            </Row>
          )}

          {formData.authType === 'api_key' && (
            <div>
              <Text strong>API Key Token</Text>
              <Input.Password
                value={formData.apiKey}
                onChange={(e) => setField('apiKey', e.target.value)}
                disabled={testing || saving}
                placeholder="Paste API key token"
                style={{ marginTop: 6, borderRadius: 10 }}
              />
            </div>
          )}

          {connectorKind === 'elasticsearch' && (
            <>
              <Divider style={{ margin: '2px 0' }}>Target Mapping</Divider>

              <div style={{ maxWidth: 560 }}>
                <Text strong>Target Index / Index Pattern</Text>
                <Space.Compact style={{ width: '100%', marginTop: 6 }}>
                  <Select
                    showSearch
                    allowClear
                    value={formData.index || undefined}
                    placeholder="e.g., alerts-linux-*"
                    disabled={testing || saving}
                    loading={indicesLoading}
                    style={{ width: '100%' }}
                    options={indicesList.map((idx) => ({ label: idx, value: idx }))}
                    onChange={(v) => setField('index', String(v || ''))}
                    onSearch={(v) => setField('index', v)}
                    filterOption={(input, option) =>
                      String(option?.label || '')
                        .toLowerCase()
                        .includes(input.toLowerCase())
                    }
                  />
                  <Button onClick={handleFetchIndices} loading={indicesLoading} disabled={testing || saving}>
                    Fetch Indices
                  </Button>
                </Space.Compact>
              </div>
            </>
          )}

          <div>
            <Text type="secondary" style={{ fontSize: 12, opacity: 0.8 }}>
              Preview endpoint
            </Text>
            <div style={{ marginTop: 6, opacity: 0.9 }}>
              <Text code style={{ fontSize: 12, fontWeight: 500 }}>
                {`${buildHostUrl()}${formData.path}`}
              </Text>
            </div>
          </div>
        </Space>
      </Modal>

      <Modal
        title={testResult.title}
        open={testResult.open}
        footer={null}
        onCancel={() => setTestResult((prev) => ({ ...prev, open: false }))}
      >
        <Alert
          type={testResult.ok ? 'success' : 'error'}
          showIcon
          message={testResult.ok ? 'Connection succeeded' : 'Connection failed'}
          style={{ marginBottom: 12 }}
        />
        <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 320, overflow: 'auto', margin: 0 }}>{testResult.detail}</pre>
      </Modal>
    </div>
  );
};

export default Integrations;
