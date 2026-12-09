'use client';

import React, { useMemo } from 'react';
import dynamic from 'next/dynamic';
import { theme } from 'antd';
import { parseDataChart, type DataChart } from './parseAssistantDataChart';
import styles from './AssistantDataChart.module.css';

const DataPlot = dynamic(async () => {
  const { Area, Bar, Column, Line, Pie } = await import('@ant-design/plots');
  return function DataPlot({ chart }: { chart: DataChart }) {
    const { token } = theme.useToken();
    const axisStyle = { title: false, labelFill: token.colorText, labelOpacity: 1, gridStroke: token.colorBorderSecondary };
    const common = {
      data: chart.rows,
      autoFit: true,
      height: 188,
      animate: false,
      tooltip: false,
      interaction: { tooltip: false },
      legend: { color: { position: 'bottom', itemLabelFill: token.colorTextSecondary, maxRows: 1 } },
    } as const;
    if (chart.type === 'pie') return <Pie {...common} angleField="value" colorField="label" />;
    const cartesian = {
      ...common, xField: 'label', yField: 'value', axis: { x: axisStyle, y: axisStyle },
      ...(chart.grouped ? { colorField: 'group' } : { style: { fill: token.colorPrimary } }),
    };
    if (chart.type === 'line') return <Line {...cartesian}
      style={chart.grouped ? undefined : { stroke: token.colorPrimary }} point={{ size: 3 }} />;
    if (chart.type === 'area') return <Area {...cartesian} stack={chart.stacked} />;
    const Plot = chart.type === 'bar' ? Bar : Column;
    return <Plot {...cartesian} group={chart.grouped && !chart.stacked} stack={chart.stacked} />;
  };
}, { ssr: false });

export default function AssistantDataChart({ source }: { source: string }) {
  const chart = useMemo(() => parseDataChart(source), [source]);
  if (!chart) return <pre><code className="language-vis-chart">{source}</code></pre>;
  const label = chart.type === 'line' || chart.type === 'area' ? 'Time' : 'Category';
  return <figure className={styles.chart} aria-label={chart.title}>
    <figcaption>{chart.title}</figcaption>
    <div className={styles.plot} aria-hidden="true"><DataPlot chart={chart} /></div>
    <details className={styles.data}>
      <summary>View chart data</summary>
      <div className={styles.tableScroll}>
        <table>
          <thead><tr><th scope="col">{label}</th>{chart.grouped && <th scope="col">Group</th>}<th scope="col">Value</th></tr></thead>
          <tbody>{chart.rows.map((row, index) => (
            <tr key={index}><th scope="row">{row.label}</th>{chart.grouped && <td>{row.group}</td>}<td>{row.value}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </details>
  </figure>;
}
