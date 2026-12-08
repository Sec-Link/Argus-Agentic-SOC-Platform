type DiagramColors = { bg: string; fg: string; accent: string };

// Mermaid permits frontmatter and comments before the diagram declaration.
export function isExtendedMermaid(source: string): boolean {
  const body = source.trimStart().replace(/^---[^\S\n]*\n[\s\S]*?\n---[^\S\n]*(?:\n|$)/, '');
  const header = body.split(/\r?\n/).find((line) => line.trim() && !line.trimStart().startsWith('%%'));
  return /^(?:pie|gantt)(?:\s|$)/i.test(header?.trim() || '');
}

export function renderExtendedMermaid(source: string, colors: DiagramColors, signal?: AbortSignal): Promise<string | null> {
  if (signal?.aborted || source.length > 12_000 || !isExtendedMermaid(source)) return Promise.resolve(null);
  const library = new URL('@mermaid-js/tiny/dist/mermaid.tiny.js', import.meta.url);
  const adapter = new URL('./assistantMermaidFrame.js', import.meta.url);
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.referrerPolicy = 'no-referrer';
  // Mermaid measures SVG text, so the layout document must have real dimensions.
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:900px;height:600px;visibility:hidden;pointer-events:none;border:0';

  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const layout = document.implementation.createHTMLDocument('');
  const policy = layout.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'`;
  layout.head.prepend(policy);
  // Both URLs are build artifacts. Diagram text crosses the private port as data.
  for (const url of [library, adapter]) {
    const script = layout.createElement('script');
    script.setAttribute('nonce', nonce);
    script.src = url.href;
    layout.body.appendChild(script);
  }
  frame.srcdoc = '<!doctype html>' + layout.documentElement.outerHTML;

  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const finish = (svg: string | null) => {
      window.clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
      frame.onload = null;
      frame.onerror = null;
      channel.port1.onmessage = null;
      channel.port1.close();
      channel.port2.close();
      frame.remove();
      resolve(svg);
    };
    const abort = () => finish(null);
    const timeout = window.setTimeout(abort, 12_000);
    signal?.addEventListener('abort', abort, { once: true });
    channel.port1.onmessage = ({ data }) => finish(typeof data === 'string' && data.length <= 2_000_000 ? data : null);
    frame.onerror = abort;
    frame.onload = () => frame.contentWindow?.postMessage({ source, colors }, '*', [channel.port2]);
    document.body.appendChild(frame);
  });
}
