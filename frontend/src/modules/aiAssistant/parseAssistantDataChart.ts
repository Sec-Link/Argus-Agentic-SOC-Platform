export type DataChartKind = 'bar' | 'column' | 'line' | 'area' | 'pie';

export interface DataChart {
  type: DataChartKind;
  title: string;
  rows: { label: string; value: number; group?: string }[];
  grouped: boolean;
  stacked: boolean;
}

const titles: Record<DataChartKind, string> = {
  bar: 'Bar chart', column: 'Column chart', line: 'Line chart', area: 'Area chart', pie: 'Pie chart',
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function shortText(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
}

export function parseDataChart(source: string): DataChart | null {
  if (source.length > 32_768) return null;
  let spec: unknown;
  try {
    spec = JSON.parse(source);
  } catch {
    return null;
  }
  if (!record(spec) || typeof spec.type !== 'string' || !Object.hasOwn(titles, spec.type)) return null;
  if (!Array.isArray(spec.data) || !spec.data.length || spec.data.length > 100) return null;
  if (spec.title !== undefined && !shortText(spec.title, 180)) return null;

  const type = spec.type as DataChartKind;
  const temporal = type === 'line' || type === 'area';
  const rows: DataChart['rows'] = [];
  for (const point of spec.data) {
    if (!record(point) || typeof point.value !== 'number' || !Number.isFinite(point.value)
      || Math.abs(point.value) > Number.MAX_SAFE_INTEGER || (type === 'pie' && point.value < 0)) return null;
    const label = point[temporal ? 'time' : 'category'];
    const numericLabel = (temporal || type === 'bar') && typeof label === 'number' && Number.isFinite(label);
    if (!shortText(label, 120) && !numericLabel) return null;
    if (point.group !== undefined && (type === 'pie' || !shortText(point.group, 80))) return null;
    rows.push({ label: String(label), value: point.value, ...(point.group !== undefined ? { group: point.group } : {}) });
  }
  const grouped = rows.some((row) => row.group !== undefined);
  if (grouped && rows.some((row) => row.group === undefined)) return null;
  if ((spec.group === true || spec.stack === true) && !grouped) return null;
  if (type === 'pie' && rows.every((row) => row.value === 0)) return null;

  // Only pass explicitly selected data fields into the plotting library.
  return { type, title: spec.title ?? titles[type], rows, grouped, stacked: spec.stack === true };
}
