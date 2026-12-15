import type { ElementContent, Properties, Root, RootContent } from 'hast';
import rehypeRaw from 'rehype-raw';
import { VFile } from 'vfile';

const displayTags = new Set([
  'p', 'div', 'span', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'strong', 'b', 'em', 'i', 'u', 's', 'del', 'ins', 'mark', 'small', 'sub', 'sup',
  'pre', 'code', 'kbd', 'samp', 'var', 'blockquote', 'q', 'abbr', 'cite', 'time',
  'ol', 'ul', 'li', 'dl', 'dt', 'dd', 'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'section', 'article', 'header', 'footer', 'aside', 'figure', 'figcaption', 'details', 'summary',
]);

function safeProperties(tag: string, input: Properties): Properties {
  const props: Properties = {};
  if (tag === 'code' && Array.isArray(input.className)) {
    const language = input.className.find((name) => typeof name === 'string' && /^language-[\w.+#-]{1,40}$/.test(name));
    if (typeof language === 'string') props.className = [language];
  }
  if (tag === 'ol' && Number.isSafeInteger(input.start)) props.start = input.start;
  if (tag === 'details' && input.open === true) props.open = true;
  if (tag === 'td' || tag === 'th') {
    for (const key of ['colSpan', 'rowSpan'] as const) {
      const value = input[key];
      if (typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 100) props[key] = value;
    }
    if (input.align === 'left' || input.align === 'right' || input.align === 'center') props.align = input.align;
    if (input.scope === 'col' || input.scope === 'row' || input.scope === 'colgroup' || input.scope === 'rowgroup') props.scope = input.scope;
  }
  return props;
}

function displayChildren(children: RootContent[], depth: number): ElementContent[] {
  if (depth > 64) throw new RangeError('HTML nesting exceeds the display limit');
  const result: ElementContent[] = [];
  for (const node of children) {
    if (node.type === 'text') {
      result.push(node);
      continue;
    }
    if (node.type !== 'element') continue;
    if (node.tagName === 'img') {
      result.push({ type: 'text', value: String(node.properties.alt || '[Image omitted]') });
      continue;
    }
    if (node.tagName === 'input' && node.properties.type === 'checkbox') {
      result.push({ type: 'text', value: node.properties.checked ? '☑' : '☐' });
      continue;
    }
    const tagName = node.tagName === 'a' ? 'span' : ['html', 'body', 'main'].includes(node.tagName) ? 'div' : node.tagName;
    if (displayTags.has(tagName)) {
      result.push({ type: 'element', tagName, position: node.position,
        properties: safeProperties(tagName, node.properties), children: displayChildren(node.children, depth + 1) });
    }
  }
  return result;
}

// Parse into a detached syntax tree, then rebuild only display elements before React sees them.
function rehypeAssistantDisplay() {
  const parseHtml = rehypeRaw();
  return (tree: Root, file: VFile): Root => {
    try {
      const parsed = parseHtml(tree, file);
      return { ...parsed, children: displayChildren(parsed.children, 0) };
    } catch {
      // Keep the answer readable even if permissive HTML parsing or nesting exceeds parser limits.
      return { type: 'root', children: [{ type: 'element', tagName: 'pre', properties: {},
        children: [{ type: 'text', value: String(file) }] }] };
    }
  };
}

export const assistantHtmlPlugins = [rehypeAssistantDisplay];

export function isStandaloneAssistantHtml(source: string): boolean {
  return /^\s*(?:<!doctype\s+html\b|<(?:html|body|main|style|section|article|header|footer|aside|div|table|figure|details|h[1-6]|p|ul|ol|dl|blockquote)\b[\s>])/i.test(source)
    && /<\/(?:html|body|main|style|section|article|header|footer|aside|div|table|figure|details|h[1-6]|p|ul|ol|dl|blockquote)\s*>\s*$/i.test(source);
}

export function usesHtmlFrame(source: string): boolean {
  return isStandaloneAssistantHtml(source) && /<!doctype\s+html\b|<html\b|<style\b|\sstyle\s*=/i.test(source);
}

export function assistantFenceLanguage(block: string, language: string, source: string): string | undefined {
  const opening = /^ {0,3}(`{3,}|~{3,})/.exec(block)?.[1];
  const closing = /\n[\t >]*(`{3,}|~{3,})[\t ]*$/.exec(block)?.[1];
  if (!opening || !closing || closing[0] !== opening[0] || closing.length < opening.length) return undefined;
  if (language === 'html' || language === 'htm' || (!language && isStandaloneAssistantHtml(source))) return 'html';
  return language === 'mermaid' || language === 'vis-chart' ? language : undefined;
}

const escapeText = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const framePolicy = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

// Only this isolated document retains model-provided CSS. No host-page selector, URL attribute or handler is copied into the app.
export function assistantHtmlDocument(source: string): string | undefined {
  const styleSheets: string[] = [];
  function markup(nodes: RootContent[], depth: number): string {
    if (depth > 64) throw new RangeError('HTML nesting exceeds the display limit');
    return nodes.map((node): string => {
      if (node.type === 'text') return escapeText(node.value);
      if (node.type !== 'element') return '';
      const tag = node.tagName;
      if (tag === 'style') {
        const sheet = node.children.map((child) => child.type === 'text' ? child.value : '').join('');
        styleSheets.push(sheet.replace(/</g, '\\3c '));
        return '';
      }
      if (tag === 'html' || tag === 'head') return markup(node.children, depth + 1);
      if (tag === 'img') return escapeText(String(node.properties.alt || '[Image omitted]'));
      const name = tag === 'a' ? 'span' : tag;
      if (name !== 'body' && name !== 'main' && !displayTags.has(name)) return '';
      const props = safeProperties(name, node.properties);
      const classes = node.properties.className;
      if (Array.isArray(classes)) props.className = classes;
      for (const key of ['id', 'style', 'lang', 'dir'] as const) {
        if (typeof node.properties[key] === 'string') props[key] = node.properties[key];
      }
      const attributes = Object.entries(props).map(([key, value]) => {
        const attr = key === 'className' ? 'class' : key.toLowerCase();
        return ` ${attr}="${escapeText(Array.isArray(value) ? value.join(' ') : String(value))}"`;
      }).join('');
      const open = `<${name}${attributes}>`;
      return name === 'br' || name === 'hr' ? open : `${open}${markup(node.children, depth + 1)}</${name}>`;
    }).join('');
  }
  try {
    const parsed = rehypeRaw()({ type: 'root', children: [{ type: 'doctype' }, { type: 'raw', value: source }] }, new VFile(source));
    const body = markup(parsed.children, 0);
    const base = 'html{color-scheme:light dark}body{font:14px/1.5 system-ui,sans-serif;margin:12px;overflow-wrap:anywhere}table{border-collapse:collapse}th,td{padding:4px 8px}pre{white-space:pre-wrap}';
    return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${framePolicy}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${base}\n${styleSheets.join('\n')}</style></head>${body}</html>`;
  } catch {
    return undefined;
  }
}
