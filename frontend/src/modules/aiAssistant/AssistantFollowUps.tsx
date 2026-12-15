'use client';

import React from 'react';
import { Prompts } from '@ant-design/x';
import { MessageCircleQuestion } from 'lucide-react';
import { followUpQuestions } from './assistantFollowUpQuestions';
import type { ChatMessage } from './chatState';
import styles from './FloatingAssistant.module.css';

export default function AssistantFollowUps({ message, userMessage, disabled, onSelect }: {
  message: ChatMessage;
  userMessage?: string;
  disabled: boolean;
  onSelect: (question: string) => void;
}) {
  const questions = React.useMemo(() => followUpQuestions(message, userMessage), [message, userMessage]);
  if (!questions.length) return null;
  return <Prompts className={styles.prompts} vertical title="Suggested follow-ups" role="group" aria-label="Suggested follow-ups"
    classNames={{ list: styles.followUpList, item: styles.followUpItem }}
    items={questions.map((question) => ({
      key: question,
      disabled,
      icon: <MessageCircleQuestion size={16} aria-hidden="true" />,
      description: <button type="button" className={styles.promptButton} disabled={disabled}>{question}</button>,
    }))}
    onItemClick={({ data }) => { if (!disabled) onSelect(data.key); }}
  />;
}
