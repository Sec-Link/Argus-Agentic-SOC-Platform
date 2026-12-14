'use client';

import React from 'react';
import { Sender } from '@ant-design/x';
import { Button, Dropdown, Mentions, type Input } from 'antd';
import type { MentionsRef } from 'antd/es/mentions';
import { ArrowUp, AtSign, Square } from 'lucide-react';
import type { AssistantAgentCatalogEntry } from 'services/aiAssistant';
import { MAX_MENTIONED_AGENTS, parseAgentMentions } from './agentMentions';
import styles from './FloatingAssistant.module.css';

interface ComposerProps {
  inputRef: React.RefObject<MentionsRef>;
  value: string;
  onChange: (value: string) => void;
  agents: AssistantAgentCatalogEntry[];
  agentsLoading: boolean;
  agentsError: string;
  disabled: boolean;
  loading: boolean;
  sendDisabled: boolean;
  onSend: () => void;
  onStop: () => void;
  modelControl: React.ReactNode;
}

const MentionContext = React.createContext<ComposerProps | null>(null);
type TextAreaProps = React.ComponentProps<typeof Input.TextArea>;

const MentionInput = React.forwardRef<Pick<MentionsRef, 'focus' | 'blur'>, TextAreaProps>(function MentionInput(
  { value, className, autoSize, disabled, placeholder, onPressEnter, onCompositionStart, onCompositionEnd }, ref,
) {
  const { inputRef, agents, agentsLoading, agentsError, onChange } = React.useContext(MentionContext)!;
  React.useImperativeHandle(ref, () => ({
    focus: () => inputRef.current?.focus(),
    blur: () => inputRef.current?.blur(),
  }), [inputRef]);

  return <Mentions
    ref={inputRef} className={className} variant="borderless" aria-label="Message to AI"
    value={String(value ?? '')} maxLength={4000} autoSize={autoSize} disabled={disabled} placeholder={placeholder}
    onChange={(text) => { if (text.length <= 4000) onChange(text); }}
    options={agents.map((agent) => ({ value: agent.name, label: <span title={agent.role}>@{agent.name} · {agent.title}</span> }))}
    loading={agentsLoading} placement="top" notFoundContent={agentsError ? 'Agents unavailable' : 'No matching enabled agents'}
    onCompositionStart={onCompositionStart} onCompositionEnd={onCompositionEnd}
    onPressEnter={(event) => {
      if (!event.nativeEvent.isComposing && event.keyCode !== 229) onPressEnter?.(event);
    }}
    // Sender's click-to-focus targets the input class, which Mentions puts on its wrapper.
    onMouseDown={(event) => event.stopPropagation()}
  />;
});
const senderComponents = { input: MentionInput };

export default function AssistantComposer(props: ComposerProps) {
  const { value, disabled, loading, sendDisabled, onSend, onStop, modelControl } = props;
  const mentioned = parseAgentMentions(value);
  const specialistItems = props.agents.map((agent) => ({
    key: agent.name,
    label: <span title={agent.role}>@{agent.name} · {agent.title}</span>,
    disabled: mentioned.includes(agent.name) || value.length + agent.name.length + 2 > 4000,
  }));
  return <MentionContext.Provider value={props}>
    <Sender className={styles.sender} components={senderComponents}
      value={value} disabled={disabled} loading={loading}
      onSubmit={() => { if (!sendDisabled && !disabled) onSend(); }}
      placeholder="Ask about this page, or @mention an agent…" autoSize={{ minRows: 2, maxRows: 5 }}
      actions={false}
      footer={({ components }) => <div className={styles.composerActions}>
        {modelControl}
        <Dropdown trigger={['click']} placement="topRight" menu={{
          items: specialistItems,
          onClick: ({ key }) => {
            props.onChange(`@${key} ${value}`);
            props.inputRef.current?.focus();
          },
        }}>
          <Button type="text" size="small" icon={<AtSign size={16} />}
            aria-label="Choose a specialist" title="Choose a specialist"
            disabled={disabled || !specialistItems.length || mentioned.length >= MAX_MENTIONED_AGENTS} />
        </Dropdown>
        {loading
          ? <Button shape="circle" icon={<Square size={14} />} onClick={onStop} aria-label="Stop response" title="Stop response" />
          : <components.SendButton type="primary" shape="circle" icon={<ArrowUp size={17} />}
              disabled={disabled || sendDisabled} aria-label="Send message" title="Send message" />}
      </div>}
    />
  </MentionContext.Provider>;
}
