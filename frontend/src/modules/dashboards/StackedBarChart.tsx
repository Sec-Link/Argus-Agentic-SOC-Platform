import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { SEVERITY_COLORS } from './DonutBreakdown';

export type StackRow = { time: string; series: string; value: number };

const SERIES_ORDER = ['low', 'medium', 'high', 'critical', 'unknown'];
const FALLBACK = '#4c8dff';
const LEGEND_H = 26;
const MARGIN = { top: 8, right: 8, bottom: 30, left: 40 };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const colorOf = (s: string) => SEVERITY_COLORS[s.toLowerCase()] ?? FALLBACK;
const compact = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : String(n));

const parseTime = (t: string) => /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2})(?::(\d{2}))?)?/.exec(t);
const tickLabel = (t: string) => {
  const m = parseTime(t);
  if (!m) return t;
  const day = `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}`;
  return m[4] != null ? `${day} ${m[4]}:${m[5] ?? '00'}` : day;
};
const fullLabel = (t: string) => {
  const m = parseTime(t);
  if (!m) return t;
  return `${m[1]}-${m[2]}-${m[3]}${m[4] != null ? ` ${m[4]}:${m[5] ?? '00'}` : ''}`;
};

const niceMax = (v: number) => {
  if (v <= 0) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const f = v / pow;
  const n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return n * pow;
};

const StackedBarChart: React.FC<{ rows: StackRow[]; height?: number; valueLabel?: string }> = ({
  rows,
  height = 320,
  valueLabel = 'Total',
}) => {
  const uid = useId().replace(/:/g, '');
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { buckets, series, max } = useMemo(() => {
    const byTime = new Map<string, Record<string, number>>();
    const seen = new Set<string>();
    for (const r of rows) {
      const s = r.series || 'unknown';
      seen.add(s);
      const rec = byTime.get(r.time) ?? {};
      rec[s] = (rec[s] || 0) + (Number(r.value) || 0);
      byTime.set(r.time, rec);
    }
    const ser = [...seen].sort((a, b) => {
      const ia = SERIES_ORDER.indexOf(a.toLowerCase());
      const ib = SERIES_ORDER.indexOf(b.toLowerCase());
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    const list = [...byTime.entries()]
      .sort(([a], [b]) => (a > b ? 1 : a < b ? -1 : 0))
      .map(([time, vals]) => ({ time, vals, total: Object.values(vals).reduce((s, v) => s + v, 0) }));
    return { buckets: list, series: ser, max: niceMax(Math.max(0, ...list.map((b) => b.total))) };
  }, [rows]);

  const svgH = height - LEGEND_H;
  const plotW = width - MARGIN.left - MARGIN.right;
  const plotH = svgH - MARGIN.top - MARGIN.bottom;
  const n = buckets.length;
  const step = plotW / Math.max(n, 1);
  const barW = Math.min(Math.max(step * 0.62, 3), 30);
  const y = (v: number) => MARGIN.top + plotH - (v / max) * plotH;
  const stride = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(plotW / 84))));
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const hb = hover != null ? buckets[hover] : null;
  const hx = hover != null ? MARGIN.left + step * hover + step / 2 : 0;

  return (
    <div className="sbc" ref={boxRef} style={{ height }}>
      <div className="sbc-legend" style={{ height: LEGEND_H }}>
        {series.map((s) => (
          <span key={s} className="sbc-legend-item">
            <i style={{ background: colorOf(s) }} />
            {s}
          </span>
        ))}
      </div>
      <svg width={width} height={svgH} onMouseLeave={() => setHover(null)} style={{ display: 'block' }}>
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(t)} y2={y(t)} className={t === 0 ? 'sbc-base' : 'sbc-grid'} />
            <text x={MARGIN.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" className="sbc-tick">
              {compact(Math.round(t * 100) / 100)}
            </text>
          </g>
        ))}
        {hover != null ? (
          <rect x={MARGIN.left + step * hover} y={MARGIN.top} width={step} height={plotH} className="sbc-hover" rx={6} />
        ) : null}
        {buckets.map((b, i) => {
          const cx = MARGIN.left + step * i + step / 2;
          const x = cx - barW / 2;
          const totalH = Math.max((b.total / max) * plotH, b.total > 0 ? 2 : 0);
          let acc = 0;
          return (
            <g key={b.time} opacity={hover == null || hover === i ? 1 : 0.55}>
              <clipPath id={`${uid}-${i}`}>
                <rect x={x} y={MARGIN.top + plotH - totalH} width={barW} height={totalH} rx={Math.min(4, barW / 2)} />
              </clipPath>
              <g clipPath={`url(#${uid}-${i})`}>
                {series.map((s) => {
                  const v = b.vals[s] || 0;
                  if (!v) return null;
                  const h = (v / b.total) * totalH;
                  const top = MARGIN.top + plotH - acc - h;
                  acc += h;
                  return <rect key={s} x={x} y={top} width={barW} height={h} fill={colorOf(s)} />;
                })}
              </g>
              {i % stride === 0 ? (
                <text x={cx} y={svgH - MARGIN.bottom + 18} textAnchor="middle" className="sbc-tick">
                  {tickLabel(b.time)}
                </text>
              ) : null}
              <rect
                x={MARGIN.left + step * i}
                y={MARGIN.top}
                width={step}
                height={plotH + MARGIN.bottom}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
              />
            </g>
          );
        })}
      </svg>
      {hb ? (
        <div className="sbc-tip" style={{ left: Math.min(Math.max(hx, 90), width - 90), top: LEGEND_H + 8 }}>
          <div className="sbc-tip-title">{fullLabel(hb.time)}</div>
          {[...series].reverse().filter((s) => hb.vals[s]).map((s) => (
            <div key={s} className="sbc-tip-row">
              <i style={{ background: colorOf(s) }} />
              <span>{s}</span>
              <b>{hb.vals[s].toLocaleString()}</b>
            </div>
          ))}
          {series.length > 1 ? (
            <div className="sbc-tip-row sbc-tip-total">
              <span>{valueLabel}</span>
              <b>{hb.total.toLocaleString()}</b>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export default StackedBarChart;
