'use client';

import React from 'react';
import { Bubble } from '@ant-design/x';
import { Alert, Button, Spin, Tag, Typography } from 'antd';
import { Check, Sparkles } from 'lucide-react';
import type { PageChatDiagnostic } from 'services/aiAssistant';
import type { ChatStep } from './chatState';
import type { HistoryMessage } from './conversationHistory';
import AssistantExecutionSteps, { StepContent } from './AssistantExecutionSteps';
import AssistantMessageText from './AssistantMessageText';
import styles from './AssistantMessages.module.css';

const roles: React.ComponentProps<typeof Bubble.List>['roles'] = {
  user: {
    placement: 'end', shape: 'corner',
    className: styles.user, classNames: { content: styles.question },
  },
  assistant: {
    placement: 'start', variant: 'borderless',
    className: styles.assistant, classNames: { content: styles.response },
  },
};

type Decision = 'approve' | 'reject';
interface AssistantMessagesProps {
  messages: HistoryMessage[];
  userLabel: string;
  reviewing: boolean;
  readonly: boolean;
  approvalBusy: Set<string>;
  onDecide: (index: number, step: ChatStep, decision: Decision) => void;
}

function FailureDetails({ diagnostic, specialist = false }: { diagnostic: PageChatDiagnostic; specialist?: boolean }) {
  const context = [
    `Code: ${diagnostic.code}`,
    diagnostic.stage && `Last reported stage: ${diagnostic.stage}`,
    diagnostic.agent && `Agent: ${diagnostic.agent_title || diagnostic.agent}`,
    diagnostic.iteration !== undefined && `Step: ${diagnostic.iteration}`,
    diagnostic.status_code !== undefined && `HTTP status: ${diagnostic.status_code}`,
  ].filter(Boolean).join(' · ');
  return <Alert type={specialist ? 'warning' : 'error'} showIcon message={diagnostic.message} description={<>
    <div>{context}</div>
    {diagnostic.request_id && <div>Request reference: <code>{diagnostic.request_id}</code></div>}
    <div>Completed steps and partial output are preserved. This request was not automatically retried.</div>
  </>} />;
}

function PendingApproval({ step, busy, readonly, onDecide }: {
  step: ChatStep;
  busy: boolean;
  readonly: boolean;
  onDecide: (decision: Decision) => void;
}) {
  const agent = step.agentTitle || step.agent;
  return <section aria-label={`Approval required: ${agent || 'AI'} · ${step.label}`}>
    <Alert type="warning" showIcon message={<strong>Approval required</strong>} description={
      <div className={styles.approvalDetails}>
        <div>{agent && <Tag color="blue">{agent}</Tag>}<strong>{step.label}</strong></div>
        <StepContent step={step} />
        <Typography.Text type="secondary">Review this tool and its arguments before allowing it to run.</Typography.Text>
        <div className={styles.approvalActions}>
          <Button size="small" disabled={readonly || busy} onClick={() => onDecide('reject')}>Reject</Button>
          <Button size="small" type="primary" disabled={readonly || busy} loading={busy} onClick={() => onDecide('approve')}>Approve call</Button>
        </div>
      </div>
    } />
  </section>;
}

export default function AssistantMessages({ messages, userLabel, reviewing, readonly, approvalBusy, onDecide }: AssistantMessagesProps) {
  const items = messages.map((message, index) => {
    const { content, pageContext, modelSnapshot, steps, status, phase } = message;
    const user = message.role === 'user';
    const header = user ? <span className={styles.userLabel}>{userLabel}</span> : (
      <div className={styles.byline}>
        <span className={styles.author}><Sparkles size={14} aria-hidden="true" />Argus AI</span>
        {modelSnapshot && <span className={styles.model} title={`${modelSnapshot.name} · ${modelSnapshot.model}`}>
          {modelSnapshot.name}
        </span>}
      </div>
    );
    return {
      key: `${message.role}-${index}`,
      role: message.role,
      header,
      content: <>
        {content && <AssistantMessageText content={content} assistant={!user} />}
        {pageContext && <details className={styles.snapshot}>
          <summary>Shared page snapshot: {pageContext.title || pageContext.path}</summary>
          <pre>{pageContext.path}{'\n'}{pageContext.content || 'No page text was shared.'}</pre>
        </details>}
        {message.warnings?.map((warning, i) => <Alert key={i} type="warning" showIcon message={warning} />)}
        {message.diagnostic && <FailureDetails diagnostic={message.diagnostic} />}
        {steps?.map((step) => step.diagnostic && <FailureDetails key={step.id} diagnostic={step.diagnostic} specialist />)}
        {!reviewing && status === 'running' && steps?.map((step) => step.status === 'approval' && (
          <PendingApproval key={step.id} step={step} readonly={readonly} busy={approvalBusy.has(step.id)}
            onDecide={(decision) => onDecide(index, step, decision)} />
        ))}
        {!!steps?.length && <AssistantExecutionSteps steps={steps} running={status === 'running'} />}
      </>,
      footer: status && phase && <div className={styles.state} role="status">
        {status === 'running' && <Spin size="small" />}
        {status === 'done' && <Check size={12} aria-hidden="true" />}
        <Typography.Text type={status === 'error' ? 'danger' : 'secondary'}>{phase}</Typography.Text>
      </div>,
    };
  });
  // The surrounding transcript owns scrolling, including when a reader pauses follow mode.
  return <Bubble.List className={styles.messageList} roles={roles} items={items} autoScroll={false} />;
}
