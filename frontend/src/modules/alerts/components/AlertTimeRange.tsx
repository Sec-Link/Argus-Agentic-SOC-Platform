import React, { useState } from 'react';
import { Button, DatePicker, Popover, Typography } from 'antd';
import { ClockCircleOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';

export type AlertRangePreset = 'default' | '1h' | '24h' | '7d' | '30d' | 'all' | 'custom';

export type AlertTimeRangeValue = {
  preset: AlertRangePreset;
  custom?: [Dayjs, Dayjs];
};

export const DEFAULT_ALERT_RANGE: AlertTimeRangeValue = { preset: 'default' };

const PRESETS: Array<{ key: Exclude<AlertRangePreset, 'custom'>; label: string; long: string }> = [
  { key: 'default', label: 'DEFAULT', long: 'Default window' },
  { key: '1h', label: '1H', long: 'Last 1 Hour' },
  { key: '24h', label: '24H', long: 'Last 24 Hours' },
  { key: '7d', label: '7D', long: 'Last 7 Days' },
  { key: '30d', label: '30D', long: 'Last 30 Days' },
  { key: 'all', label: 'ALL TIME', long: 'All Time' },
];

const PRESET_MS: Partial<Record<AlertRangePreset, number>> = {
  '1h': 3_600_000,
  '24h': 86_400_000,
  '7d': 7 * 86_400_000,
  '30d': 30 * 86_400_000,
};

export function alertRangeLabel(value: AlertTimeRangeValue): string {
  if (value.preset === 'custom' && value.custom) {
    return `${value.custom[0].format('YYYY-MM-DD HH:mm')} ~ ${value.custom[1].format('YYYY-MM-DD HH:mm')}`;
  }
  return PRESETS.find((p) => p.key === value.preset)?.long || 'Default window';
}

/** Query params for the alerts list. Relative presets resolve to "now" each time this is called. */
export function alertRangeParams(value: AlertTimeRangeValue): { start_time?: string; end_time?: string; all_time?: boolean } {
  if (value.preset === 'all') return { all_time: true };
  if (value.preset === 'custom' && value.custom) {
    return { start_time: value.custom[0].toISOString(), end_time: value.custom[1].toISOString() };
  }
  const ms = PRESET_MS[value.preset];
  return ms ? { start_time: new Date(Date.now() - ms).toISOString() } : {};
}

type Props = {
  value: AlertTimeRangeValue;
  onChange: (value: AlertTimeRangeValue) => void;
};

const AlertTimeRange: React.FC<Props> = ({ value, onChange }) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<[Dayjs | null, Dayjs | null]>(value.custom || [null, null]);
  const draftValid = !!draft[0] && !!draft[1] && !draft[0].isAfter(draft[1]) && !draft[1].isAfter(dayjs().add(1, 'minute'));
  const draftError = draft[0] && draft[1]
    ? (draft[0].isAfter(draft[1]) ? 'Start must be before end' : draft[1].isAfter(dayjs().add(1, 'minute')) ? 'End cannot be in the future' : '')
    : '';

  const pick = (preset: Exclude<AlertRangePreset, 'custom'>) => {
    onChange({ preset });
    setOpen(false);
  };

  const content = (
    <div className="alerts-time-popover" role="dialog" aria-label="Alerts time range selector">
      <div className="alerts-time-popover-header">
        <ClockCircleOutlined />
        <span>Time Range</span>
      </div>
      <div className="alerts-time-preset-grid" role="group" aria-label="Alerts time presets">
        {PRESETS.map((p) => (
          <Button key={p.key} type={value.preset === p.key ? 'primary' : 'default'} onClick={() => pick(p.key)}>
            {p.label}
          </Button>
        ))}
      </div>
      <div className="alerts-time-custom">
        <Typography.Text type="secondary">Custom</Typography.Text>
        <DatePicker.RangePicker
          showTime={{ format: 'HH:mm' }}
          format="YYYY-MM-DD HH:mm"
          allowClear={false}
          value={draft as [Dayjs, Dayjs]}
          onChange={(v) => setDraft(v ? [v[0], v[1]] : [null, null])}
          getPopupContainer={(trigger) => trigger.parentElement || document.body}
          style={{ width: '100%', marginTop: 4 }}
        />
        {draftError ? <Typography.Text type="danger" style={{ fontSize: 12 }}>{draftError}</Typography.Text> : null}
        <Button
          block
          type={value.preset === 'custom' ? 'primary' : 'default'}
          disabled={!draftValid}
          style={{ marginTop: 8 }}
          onClick={() => {
            if (!draft[0] || !draft[1]) return;
            onChange({ preset: 'custom', custom: [draft[0], draft[1]] });
            setOpen(false);
          }}
        >
          Apply
        </Button>
      </div>
    </div>
  );

  return (
    <Popover
      trigger="click"
      placement="bottomLeft"
      open={open}
      onOpenChange={setOpen}
      content={content}
      overlayClassName="alerts-time-popover-overlay"
      arrow={false}
    >
      <button type="button" className={`alerts-time-trigger${open ? ' is-open' : ''}`} aria-haspopup="dialog" aria-expanded={open} data-tour="al-time">
        <ClockCircleOutlined />
        <span className="alerts-time-trigger-label">{alertRangeLabel(value)}</span>
        <span className="alerts-time-trigger-caret">{open ? '▴' : '▾'}</span>
      </button>
    </Popover>
  );
};

export default AlertTimeRange;
