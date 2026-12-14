'use client';

import React from 'react';
import { WandSparkles } from 'lucide-react';
import { usePageGuide } from './pageGuide';

/** Starts the interactive guide of the current page; renders nothing when the page has none. */
export default function GuideButton({ className = '' }: { className?: string }) {
  const startGuide = usePageGuide();
  if (!startGuide) return null;
  return (
    <button type="button" className={`argus-guide-btn ${className}`.trim()} onClick={startGuide} aria-label="Start page guide">
      <WandSparkles size={15} strokeWidth={1.9} />
      <span>Page guide</span>
    </button>
  );
}
