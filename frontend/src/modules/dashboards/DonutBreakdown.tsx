import React, { useMemo, useState } from 'react';

export type DonutDatum = { type: string; value: number };

const CATEGORY_PALETTE = [
  '#4c8dff', '#2dd4bf', '#f59e0b', '#a78bfa', '#f472b6', '#84cc16', '#38bdf8', '#fb7185',
];
export const SEVERITY_COLORS: Record<string, string> = {
  critical: '#ef4444',
  high: '#f97316',
  medium: '#eab308',
  low: '#3b82f6',
  info: '#06b6d4',
  unknown: '#94a3b8',
};
const OTHER_COLOR = '#64748b';
const SIZE = 176;
const STROKE = 22;
const RADIUS = (SIZE - STROKE) / 2;
const CIRC = 2 * Math.PI * RADIUS;
const GAP = 2;

type Props = {
  data: DonutDatum[];
  centerLabel?: string;
  mode?: 'category' | 'severity';
  maxItems?: number;
  /** keep the given order instead of sorting by value */
  keepOrder?: boolean;
  colorFor?: (type: string) => string | undefined;
  selected?: string[];
  onSelect?: (type: string) => void;
  compact?: boolean;
};

const DonutBreakdown: React.FC<Props> = ({ data, centerLabel = 'Total', mode = 'category', maxItems = 7, keepOrder = false, colorFor, selected, onSelect, compact = false }) => {
  const [active, setActive] = useState<number | null>(null);

  const { items, total } = useMemo(() => {
    const filtered = data.filter((d) => d.value > 0);
    const sorted = keepOrder ? filtered : filtered.sort((a, b) => b.value - a.value);
    let list = sorted;
    if (mode === 'category' && sorted.length > maxItems) {
      const rest = sorted.slice(maxItems - 1).reduce((s, d) => s + d.value, 0);
      list = [...sorted.slice(0, maxItems - 1), { type: 'Other', value: rest }];
    }
    const sum = list.reduce((s, d) => s + d.value, 0);
    return {
      total: sum,
      items: list.map((d, i) => ({
        ...d,
        pct: sum ? (d.value / sum) * 100 : 0,
        color:
          colorFor?.(d.type) ??
          (mode === 'severity'
            ? SEVERITY_COLORS[d.type.toLowerCase()] ?? CATEGORY_PALETTE[i % CATEGORY_PALETTE.length]
            : d.type === 'Other'
              ? OTHER_COLOR
              : CATEGORY_PALETTE[i % CATEGORY_PALETTE.length]),
      })),
    };
  }, [data, mode, maxItems, keepOrder, colorFor]);

  let offset = 0;
  const shown = active != null ? items[active] : null;
  const hasSel = !!selected && selected.length > 0;
  const isSel = (t: string) => !!selected?.includes(t);

  return (
    <div className={`dn-wrap${compact ? ' is-compact' : ''}`}>
      <div className="dn-chart">
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} onMouseLeave={() => setActive(null)}>
          <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" className="dn-track" strokeWidth={STROKE} />
          <g transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}>
            {items.map((it, i) => {
              const len = (it.value / total) * CIRC;
              const dash = Math.max(len - (items.length > 1 ? GAP : 0), 0.5);
              const el = (
                <circle
                  key={it.type}
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={RADIUS}
                  fill="none"
                  stroke={it.color}
                  strokeWidth={active === i ? STROKE + 4 : STROKE}
                  strokeDasharray={`${dash} ${CIRC - dash}`}
                  strokeDashoffset={-offset}
                  className="dn-seg"
                  opacity={hasSel ? (isSel(it.type) ? 1 : 0.3) : active == null || active === i ? 1 : 0.35}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => onSelect?.(it.type)}
                />
              );
              offset += len;
              return el;
            })}
          </g>
        </svg>
        <div className="dn-center">
          <div className="dn-center-value">{(shown ? shown.value : total).toLocaleString()}</div>
          <div className="dn-center-label">{shown ? `${shown.pct.toFixed(1)}%` : centerLabel}</div>
        </div>
      </div>
      <ul className="dn-legend">
        {items.map((it, i) => (
          <li
            key={it.type}
            className={`dn-row${active === i || isSel(it.type) ? ' is-active' : ''}${onSelect ? ' is-clickable' : ''}`}
            onClick={() => onSelect?.(it.type)}
            onMouseEnter={() => setActive(i)}
            onMouseLeave={() => setActive(null)}
          >
            <span className="dn-dot" style={{ background: it.color }} />
            <span className="dn-name" title={it.type}>{it.type}</span>
            <span className="dn-count">{it.value.toLocaleString()}</span>
            <span className="dn-pct">{it.pct < 0.1 ? '<0.1' : it.pct.toFixed(1)}%</span>
            <span className="dn-bar"><i style={{ width: `${Math.max(it.pct, 1.5)}%`, background: it.color }} /></span>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default DonutBreakdown;
