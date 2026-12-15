import React, { useEffect, useState } from 'react';
import { Alert, Button, Card, Form, Modal, Table } from 'antd';
import { listBuiltinMcpAccess, updateBuiltinMcpAccess, type BuiltinMcpAccess, type ToolAccessRole } from '../../api';
import UseRolesField, { allowedRoleNames } from './UseRolesField';

export default function BuiltinMcpSettings({ roles, canEdit }: { roles: ToolAccessRole[]; canEdit: boolean }) {
  const [rows, setRows] = useState<BuiltinMcpAccess[]>([]);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<BuiltinMcpAccess | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [form] = Form.useForm<{ use_group_ids: number[] }>();

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    listBuiltinMcpAccess().then((data) => { if (active) setRows(data); })
      .catch(() => { if (active) { setRows([]); setError('Could not load built-in MCP access.'); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt]);

  const save = async () => {
    if (!canEdit || !editing || saving) return;
    const { use_group_ids } = await form.validateFields();
    if (!Array.isArray(use_group_ids)) return;
    setSaving(true);
    setSaveError('');
    try {
      await updateBuiltinMcpAccess(editing.name, use_group_ids);
      setEditing(null);
      setAttempt((value) => value + 1);
    } catch {
      setSaveError('Could not save the allowed roles. Check your permissions and try again.');
    } finally { setSaving(false); }
  };

  return <Card title="Built-in MCP tools" extra={<Button onClick={() => setAttempt((value) => value + 1)} loading={loading}>Refresh</Button>}>
    {error && <Alert type="error" showIcon message={error} />}
    <Table rowKey="name" size="small" dataSource={rows} pagination={false} loading={loading} columns={[
      { title: 'Tool', dataIndex: 'name' }, { title: 'Description', dataIndex: 'description' },
      { title: 'Allowed roles', render: (_, row) => allowedRoleNames(row, roles) },
      { title: 'Access', render: (_, row) => canEdit && <Button size="small" onClick={() => {
        setSaveError('');
        setEditing(row);
        form.setFieldsValue({ use_group_ids: row.use_group_ids });
      }}>Edit roles</Button> },
    ]} />
    <Modal title={`Allowed roles for ${editing?.name || 'tool'}`} open={!!editing && canEdit} forceRender
      onOk={save} onCancel={() => { if (!saving) setEditing(null); }} confirmLoading={saving} okText="Save">
      {saveError && <Alert type="error" message={saveError} />}
      <Form form={form} layout="vertical" disabled={saving}><UseRolesField roles={roles} resource="tool" /></Form>
    </Modal>
  </Card>;
}
