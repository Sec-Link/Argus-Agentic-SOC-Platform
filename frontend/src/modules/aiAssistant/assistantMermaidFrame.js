// Runs only in the opaque-origin diagram layout frame (see assistantExtendedMermaid).
window.addEventListener('message', async (event) => {
  const port = event.ports[0];
  if (event.source !== parent || !port) return;
  try {
    const { source, colors } = event.data;
    const mermaid = globalThis.mermaid;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      secure: [...Object.keys(mermaid.mermaidAPI.getConfig()), 'themeCSS', 'dompurifyConfig'],
      maxTextSize: 12_000,
      suppressErrorRendering: true,
      htmlLabels: false,
      theme: 'base',
      fontFamily: 'Arial, sans-serif',
      themeVariables: {
        background: colors.bg, primaryColor: colors.accent, textColor: colors.fg, titleColor: colors.fg,
        taskTextOutsideColor: colors.fg, pieTitleTextColor: colors.fg, pieLegendTextColor: colors.fg,
      },
      gantt: { useMaxWidth: false },
      pie: { useMaxWidth: false },
    });
    const { svg } = await mermaid.render('assistantDiagram', source);
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const root = doc.documentElement;
    if (root.localName !== 'svg') throw new Error('Invalid diagram');
    // The parent displays an image. Omit interactive elements and resource references.
    root.querySelectorAll('script,foreignObject,image,iframe,object,embed,animate,set').forEach((node) => node.remove());
    root.querySelectorAll('a').forEach((node) => node.replaceWith(...node.childNodes));
    for (const node of [root, ...root.querySelectorAll('*')]) {
      for (const attr of [...node.attributes]) {
        if (/^on/i.test(attr.name) || (attr.localName === 'href' && !attr.value.startsWith('#'))) node.removeAttributeNode(attr);
      }
    }
    port.postMessage(new XMLSerializer().serializeToString(root));
  } catch {
    port.postMessage(null);
  } finally {
    port.close();
  }
}, { once: true });
