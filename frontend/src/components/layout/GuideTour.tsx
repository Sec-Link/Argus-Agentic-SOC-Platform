'use client';

import React, { useMemo } from 'react';
import { Tour } from 'antd';
import type { TourProps } from 'antd';

/**
 * Shared look and feel for every page guide. Styling lives under `.argus-tour` in styles/global.css.
 * The tour is portalled to <body>, so the active theme is carried over through the root class name.
 */
const GuideTour: React.FC<{ steps: NonNullable<TourProps['steps']>; onClose: () => void }> = ({ steps, onClose }) => {
  const dark = useMemo(() => typeof document !== 'undefined' && !!document.querySelector('.theme-dark'), []);

  const decorated = useMemo(
    () =>
      steps.map((s, i) => ({
        ...s,
        prevButtonProps: { children: 'Back', ...s.prevButtonProps },
        nextButtonProps: { children: i === steps.length - 1 ? 'Done' : 'Next', ...s.nextButtonProps },
      })),
    [steps],
  );

  return (
    <Tour
      open
      steps={decorated}
      onClose={onClose}
      rootClassName={`argus-tour${dark ? ' argus-tour-dark' : ''}`}
      gap={{ offset: 8, radius: 12 }}
      mask={{ color: 'rgba(8, 14, 28, 0.55)' }}
      scrollIntoViewOptions={{ behavior: 'smooth', block: 'center' }}
      indicatorsRender={(current, total) => (
        <>
          <span className="argus-tour-count">
            {current + 1} <span>/ {total}</span>
          </span>
          <span className="argus-tour-progress" aria-hidden="true">
            <i style={{ width: `${((current + 1) / total) * 100}%` }} />
          </span>
        </>
      )}
    />
  );
};

export default GuideTour;
