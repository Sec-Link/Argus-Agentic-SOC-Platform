'use client';

import React from 'react';
import { Prompts, Welcome } from '@ant-design/x';
import { ArrowUpRight, FileSearch, ListChecks, ScanEye } from 'lucide-react';
import styles from './FloatingAssistant.module.css';

const starters = [
  { key: 'summary', title: 'Summarize this page', icon: <FileSearch size={19} />,
    description: 'Review key findings and evidence gaps.',
    draft: 'Summarize the findings on this page and identify what still needs verification.' },
  { key: 'plan', title: 'Plan an investigation', icon: <ListChecks size={19} />,
    description: 'Prioritize the next checks and evidence to collect.',
    draft: 'Help me plan an investigation. What evidence should I collect first?' },
];

export default function AssistantWelcome({ sharePage, canAsk, disabled, onSelect }: {
  sharePage: boolean;
  canAsk: boolean;
  disabled: boolean;
  onSelect: (question: string) => void;
}) {
  const choices = starters.filter((item) => item.key !== 'summary' || sharePage);
  return <div className={styles.empty}>
    <Welcome variant="borderless" className={styles.welcome}
      icon={<span className={styles.welcomeIcon} aria-hidden="true"><ScanEye size={28} strokeWidth={1.6} /></span>}
      title={canAsk ? 'What are you investigating?' : 'No messages to display'}
      description={canAsk ? 'Ask about an alert, review evidence, or bring a specialist into the conversation.' : undefined} />
    {canAsk && <Prompts className={styles.prompts} vertical title="Suggested prompts" role="group" aria-label="Suggested prompts"
      classNames={{ list: styles.starterPromptList, item: styles.starterPromptItem }}
      items={choices.map((item) => ({
        key: item.key, disabled, icon: <span aria-hidden="true">{item.icon}</span>,
        label: <button type="button" className={styles.promptButton} disabled={disabled}>
          {item.title}<ArrowUpRight className={styles.promptArrow} size={16} aria-hidden="true" />
        </button>,
        description: item.description,
      }))}
      onItemClick={({ data }) => {
        const choice = choices.find((item) => item.key === data.key);
        if (!disabled && choice) onSelect(choice.draft);
      }} />}
  </div>;
}
