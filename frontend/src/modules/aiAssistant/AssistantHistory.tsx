'use client';

import React from 'react';
import { Conversations } from '@ant-design/x';
import { Alert, Button, Empty, Input, Spin, Tag } from 'antd';
import { ChevronLeft, ChevronRight, Ellipsis, MessageSquare, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import type { ConversationSummary } from 'services/aiAssistant';
import styles from './AssistantHistory.module.css';

interface HistoryProps {
  rows: ConversationSummary[];
  activeId?: string;
  busy: boolean;
  readonly: boolean;
  error: string;
  page: number;
  hasNext: boolean;
  filters?: React.ReactNode;
  editing: {
    id: string | null;
    title: string;
    change: (title: string) => void;
    cancel: () => void;
    save: (id: string) => void;
  };
  onOpen: (id: string) => void;
  onRename: (row: ConversationSummary) => void;
  onDelete: (row: ConversationSummary) => void;
  onPageChange: (page: number) => void;
  onRefresh: () => void;
}

export default function AssistantHistory({
  rows, activeId, busy, readonly, error, page, hasNext, filters, editing,
  onOpen, onRename, onDelete, onPageChange, onRefresh,
}: HistoryProps) {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const canManage = (row: ConversationSummary) => !readonly && row.can_manage && !row.active && !row.readonly;

  return <section className={styles.history} aria-label="Saved conversations" aria-busy={busy}>
    {filters && <div className={styles.filters}>{filters}</div>}
    {error && <Alert type="error" showIcon message={error} />}
    <div className={styles.body}>
      {busy && <div className={styles.loading}><Spin size="small" aria-label="Loading conversations" /></div>}
      {!busy && !error && rows.length === 0 && <Empty className={styles.empty} image={Empty.PRESENTED_IMAGE_SIMPLE}
        description="No saved conversations" />}
      {rows.length > 0 && <Conversations className={styles.list} groupable activeKey={activeId ?? ''}
        classNames={{ item: styles.row }}
        onActiveChange={onOpen}
        items={rows.map((row) => {
          const updated = new Date(row.updated_at);
          const day = updated.toDateString();
          const group = day === today.toDateString() ? 'Today' : day === yesterday.toDateString() ? 'Yesterday'
            : updated.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
          const title = row.title || 'New conversation';
          const editingRow = editing.id === row.id && canManage(row);
          return {
            key: row.id, group, disabled: busy || editingRow,
            icon: <MessageSquare size={16} aria-hidden="true" />,
            label: editingRow ? <span className={styles.editor} onKeyDown={(event) => {
              if (event.key === 'Escape') { event.stopPropagation(); editing.cancel(); }
            }}>
              <Input autoFocus aria-label="Conversation title" value={editing.title} maxLength={120} disabled={busy}
                onChange={(event) => editing.change(event.target.value)}
                onPressEnter={(event) => { if (!event.nativeEvent.isComposing && event.keyCode !== 229) editing.save(row.id); }} />
              <span className={styles.editActions}>
                <Button size="small" disabled={busy} onClick={editing.cancel}>Cancel</Button>
                <Button size="small" type="primary" disabled={busy || !editing.title.trim()} onClick={() => editing.save(row.id)}>Save title</Button>
              </span>
            </span> : <span className={styles.summary}>
              <button className={styles.title} type="button" disabled={busy} title={title}
                aria-current={row.id === activeId ? 'true' : undefined}>{title}</button>
              <span className={styles.meta}>
                <span className={styles.owner} title={row.owner.username}>{row.owner.username}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={row.updated_at} title={updated.toLocaleString()}>{updated.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time>
                {row.active && <Tag color="processing">Running</Tag>}
                {row.readonly && <Tag>Read-only</Tag>}
              </span>
            </span>,
          };
        })}
        menu={({ key }) => {
          const row = byId.get(key);
          if (!row || busy || !canManage(row)) return undefined;
          return {
            trigger: <Button size="small" type="text" icon={<Ellipsis size={17} />} aria-label={`Actions for ${row.title || 'New conversation'}`} />,
            items: [
              { key: 'rename', label: 'Rename', icon: <Pencil size={14} /> },
              { key: 'delete', label: 'Delete', icon: <Trash2 size={14} />, danger: true },
            ],
            onClick: ({ key: action }) => { if (action === 'rename') onRename(row); else if (action === 'delete') onDelete(row); },
          };
        }} />}
    </div>
    <div className={styles.footer}>
      <Button type="text" size="small" icon={<RefreshCw size={14} />} disabled={busy} onClick={onRefresh}>Refresh</Button>
      <div className={styles.pagination}>
        <Button type="text" size="small" aria-label="Previous page" icon={<ChevronLeft size={16} />} disabled={busy || page <= 1} onClick={() => onPageChange(page - 1)} />
        <span>Page {page}</span>
        <Button type="text" size="small" aria-label="Next page" icon={<ChevronRight size={16} />} disabled={busy || !hasNext} onClick={() => onPageChange(page + 1)} />
      </div>
    </div>
  </section>;
}
