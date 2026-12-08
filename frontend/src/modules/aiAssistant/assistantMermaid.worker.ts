import { renderMermaidSVG, type RenderOptions } from 'beautiful-mermaid';

// ELK's bundled layout engine treats a worker without "document" as its own worker entry
// and replaces onmessage. Select its in-process adapter inside this dedicated worker.
Object.defineProperty(self, 'document', { value: false });
Object.defineProperty(self, 'self', { value: self, writable: true });

self.onmessage = ({ data }: MessageEvent<{ source: string; colors: Pick<RenderOptions, 'bg' | 'fg' | 'accent'> }>) => {
  try {
    const svg = renderMermaidSVG(data.source, { ...data.colors, font: 'Arial', interactive: false });
    // The renderer includes Google Fonts imports. The offline image uses system fonts.
    self.postMessage(svg.replace(/^[ \t]*@import url\('https:\/\/fonts\.googleapis\.com\/[^'\n]+'\);/gm, ''));
  } catch {
    self.postMessage(null);
  }
};
