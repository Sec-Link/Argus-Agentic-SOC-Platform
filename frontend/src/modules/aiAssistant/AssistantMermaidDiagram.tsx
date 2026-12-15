'use client';

import React, { useEffect, useState } from 'react';
import { Button, Modal, theme } from 'antd';
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { isExtendedMermaid, renderExtendedMermaid } from './assistantExtendedMermaid';
import styles from './AssistantMessages.module.css';

const zoomLevels = [1, 1.5, 2, 3, 4];

function DiagramPreview({ uri, onError }: { uri: string; onError: () => void }) {
  const [open, setOpen] = useState(false);
  const [zoomIndex, setZoomIndex] = useState(0);
  const [aspect, setAspect] = useState(1);
  const percent = zoomLevels[zoomIndex] * 100;
  return <>
    <button type="button" className={styles.diagramOpen} aria-label="Enlarge diagram" title="Enlarge diagram"
      aria-haspopup="dialog" onClick={() => { setZoomIndex(0); setOpen(true); }}>
      <img src={uri} alt="Mermaid diagram" onError={onError}
        onLoad={({ currentTarget }) => { if (currentTarget.naturalHeight) setAspect(currentTarget.naturalWidth / currentTarget.naturalHeight); }} />
      <Maximize2 className={styles.enlargeIcon} size={24} aria-hidden="true" />
    </button>
    <Modal title="Diagram preview" open={open} centered destroyOnClose width="min(94vw, 1280px)" zIndex={1200}
      onCancel={() => setOpen(false)} footer={<div className={styles.zoomControls}>
        <Button aria-label="Zoom out" title="Zoom out" icon={<ZoomOut size={16} />} disabled={zoomIndex === 0}
          onClick={() => setZoomIndex(i => Math.max(0, i - 1))} />
        <output aria-live="polite">{percent}%</output>
        <Button aria-label="Zoom in" title="Zoom in" icon={<ZoomIn size={16} />} disabled={zoomIndex === zoomLevels.length - 1}
          onClick={() => setZoomIndex(i => Math.min(zoomLevels.length - 1, i + 1))} />
        <Button onClick={() => setZoomIndex(0)}>Fit to window</Button>
      </div>}>
      <div className={styles.diagramViewport} role="region" aria-label="Diagram image" tabIndex={0}>
        <div className={styles.diagramStage}>
          <img src={uri} alt="Enlarged Mermaid diagram" style={{ width: `min(${percent}cqw, ${percent * aspect}cqh)` }} />
        </div>
      </div>
    </Modal>
  </>;
}

export default React.memo(function AssistantMermaidDiagram({ source }: { source: string }) {
  const { token } = theme.useToken();
  const [image, setImage] = useState<{ source: string; uri: string } | null>(null);
  const { colorBgContainer: bg, colorText: fg, colorPrimary: accent } = token;

  useEffect(() => {
    if (!source.trim() || source.length > 12000) return;
    const show = (svg: string | null) => {
      if (svg) setImage({ source, uri: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) });
    };
    if (isExtendedMermaid(source)) {
      const controller = new AbortController();
      void renderExtendedMermaid(source, { bg, fg, accent }, controller.signal).then(svg => {
        if (!controller.signal.aborted) show(svg);
      });
      return () => controller.abort();
    }
    // Layout can be expensive on complex graphs. Keep it off the UI thread and stop abandoned work.
    let worker: Worker;
    try {
      worker = new Worker(new URL('./assistantMermaid.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      return;
    }
    const stop = () => { window.clearTimeout(timeout); worker.terminate(); };
    const timeout = window.setTimeout(stop, 12000);
    worker.onmessage = ({ data }: MessageEvent<string | null>) => {
      show(data);
      stop();
    };
    worker.onerror = stop;
    worker.postMessage({ source, colors: { bg, fg, accent } });
    return stop;
  }, [source, bg, fg, accent]);

  const literal = <pre><code className="language-mermaid">{source}</code></pre>;
  if (image?.source !== source) return literal;
  // SVG stays in image mode, where diagram content has no access to the application's DOM.
  return <figure className={styles.diagram} aria-label="Mermaid diagram">
    <DiagramPreview key={source} uri={image.uri} onError={() => setImage(null)} />
    <details><summary>Diagram source</summary>{literal}</details>
  </figure>;
});
