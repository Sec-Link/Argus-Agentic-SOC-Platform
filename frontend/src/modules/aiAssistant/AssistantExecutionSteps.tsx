'use client';

import React, { useState } from 'react';
import { ThoughtChain, type ThoughtChainItem } from '@ant-design/x';
import { Tag, Typography } from 'antd';
import { Bot, GitBranch, TextSearch, Wrench } from 'lucide-react';
import type { ChatStep } from './chatState';
import { executionStepTree, type ExecutionStepNode } from './executionStepTree';
import styles from './FloatingAssistant.module.css';

const stepIcons = {
  agent: <GitBranch size={12} />, model: <Bot size={12} />,
  analysis: <TextSearch size={12} />, tool: <Wrench size={12} />,
};

export function StepContent({ step }: { step: ChatStep }) {
  return <div className={styles.stepContent}>
    {step.task && <><Typography.Text strong>Assigned task</Typography.Text><pre>{step.task}</pre></>}
    {step.endpoint && <Typography.Text type="secondary">Endpoint: {step.endpoint}</Typography.Text>}
    {step.arguments !== undefined && <><Typography.Text strong>Arguments</Typography.Text><pre>{JSON.stringify(step.arguments, null, 2)}</pre></>}
    {step.request && <><Typography.Text strong>HTTP request</Typography.Text><pre>{JSON.stringify(step.request, null, 2)}</pre><Typography.Text type="secondary">Authentication is added by the server. This request is sent to the configured provider when the tool runs.</Typography.Text></>}
    {step.content && <><Typography.Text strong>{step.kind === 'analysis' ? 'Analysis summary' : step.kind === 'tool' || step.kind === 'agent' ? 'Result' : 'Response'}</Typography.Text><pre>{step.content}</pre></>}
    {step.kind === 'analysis' && <Typography.Text type="secondary">A concise explanation, when provided by the model.</Typography.Text>}
  </div>;
}

function StepChain({ nodes, specialist }: { nodes: ExecutionStepNode[]; specialist?: string }) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const expandedKeys: string[] = [];
  const items = nodes.map(({ step, children }): ThoughtChainItem & { key: string } => {
    // A newly requested approval should open even when its tool call was collapsed.
    const approval = step.status === 'approval';
    const key = `${approval ? 'approval' : 'step'}:${step.id}`;
    const delegation = step.kind === 'agent';
    const hasDetails = !!(step.task || step.content || step.endpoint || step.request || step.arguments !== undefined);
    const expandable = hasDetails || children.length > 0;
    const open = expandable && (expanded[key] ?? (approval || delegation));
    if (open) expandedKeys.push(key);
    const statusLabel = approval ? 'Approval required' : step.status === 'unconfirmed' ? 'Result unavailable' : step.status;
    const agentName = step.agentTitle || step.agent;
    const title = delegation && agentName ? agentName : step.label;
    const content = children.length ? <>
      <StepChain nodes={children} specialist={agentName || title} />
      {hasDetails && <details className={styles.steps}>
        <summary>Delegation details</summary>
        <StepContent step={step} />
      </details>}
    </> : <StepContent step={step} />;
    return {
      key,
      icon: <span className={styles.stepIcon} aria-hidden="true">{stepIcons[step.kind]}</span>,
      title: expandable ? <button type="button" className={styles.stepTitle} aria-expanded={open}
        aria-label={specialist ? `${specialist} · ${title}` : undefined}>{title}</button> : title,
      description: <>{delegation ? `${step.label} · ` : !specialist && agentName && <Tag color="blue">{agentName}</Tag>}
        {approval ? <Tag color="warning">{statusLabel}</Tag> : statusLabel}</>,
      status: step.status === 'failed' ? 'error' : step.status === 'completed' ? 'success'
        : approval || step.status === 'running' || step.status === 'approved' ? 'pending' : undefined,
      content: expandable ? <>{open && content}</> : undefined,
    };
  });
  return <ThoughtChain size="small" aria-label={specialist ? `${specialist} steps` : 'Execution steps'} items={items}
    styles={{ itemContent: { display: 'block', maxWidth: 'none', marginInlineStart: '2em' } }} collapsible={{
    expandedKeys,
    onExpand: (keys) => setExpanded(Object.fromEntries(items.filter((item) => item.content).map(({ key }) => [key, keys.includes(key)]))),
  }} />;
}

export default React.memo(function AssistantExecutionSteps({ steps, running }: { steps: ChatStep[]; running: boolean }) {
  const [visible, setVisible] = useState(running);
  return <details className={styles.steps} open={running} onToggle={(event) => setVisible(event.currentTarget.open)}>
    <summary>Execution steps · {steps.length}</summary>
    {visible && <StepChain nodes={executionStepTree(steps)} />}
  </details>;
});
