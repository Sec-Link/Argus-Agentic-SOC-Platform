'use client';

import React from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { assistantFenceLanguage, assistantHtmlDocument, assistantHtmlPlugins, usesHtmlFrame } from './assistantHtml';
import styles from './AssistantMessages.module.css';
import previewStyles from './AssistantHtmlPreview.module.css';

const DataChart = React.lazy(() => import('./AssistantDataChart'));
const MermaidDiagram = React.lazy(() => import('./AssistantMermaidDiagram'));
const MarkdownSource = React.createContext('');
const markdownPlugins = [remarkGfm];
const baseComponents: Components = {
  img: ({ alt }) => <span>{alt || '[Image omitted]'}</span>,
  a: ({ children }) => <span>{children}</span>,
  table: ({ children }) => (
    <div className={styles.tableScroll} role="region" aria-label="Markdown table" tabIndex={0}>
      <table>{children}</table>
    </div>
  ),
};

function HtmlPreview({ source, literal }: { source: string; literal: React.ReactNode }) {
  const framed = usesHtmlFrame(source);
  const document = React.useMemo(() => framed ? assistantHtmlDocument(source) : undefined, [framed, source]);
  if (framed && !document) return <>{literal}</>;
  return <div className={styles.htmlPreview}>
    {document ? <iframe className={previewStyles.frame} title="HTML preview" sandbox="" referrerPolicy="no-referrer" srcDoc={document} /> :
      <ReactMarkdown remarkPlugins={markdownPlugins} components={baseComponents} rehypePlugins={assistantHtmlPlugins}>{source}</ReactMarkdown>}
    <details><summary>HTML source</summary>{literal}</details>
  </div>;
}

const AssistantCodeBlock: NonNullable<Components['pre']> = function AssistantCodeBlock({ node, children }) {
  const markdown = React.useContext(MarkdownSource);
  const literal = <pre>{children}</pre>;
  const code = node?.children[0];
  if (code?.type !== 'element' || code.tagName !== 'code' || code.children[0]?.type !== 'text') return literal;
  const classes = code.properties.className;
  // CommonMark also emits a code node for an unfinished fence. Wait for its matching delimiter.
  const start = node?.position?.start.offset;
  const end = node?.position?.end.offset;
  if (start === undefined || end === undefined) return literal;
  const block = markdown.slice(start, end);
  const source = code.children[0].value.replace(/\n$/, '');
  const language = assistantFenceLanguage(block, Array.isArray(classes) ? String(classes[0]).toLowerCase().replace(/^language-/, '') : '', source);
  if (!language) return literal;
  if (language === 'html') return <HtmlPreview source={source} literal={literal} />;
  return <React.Suspense fallback={literal}>
    {language === 'mermaid' ? <MermaidDiagram source={source} /> : <DataChart source={source} />}
  </React.Suspense>;
};

const assistantComponents = { ...baseComponents, pre: AssistantCodeBlock };

export default React.memo(function AssistantMessageText({ content, assistant }: { content: string; assistant: boolean }) {
  return <div className={styles.markdown}>
    {assistant && usesHtmlFrame(content) ? <HtmlPreview source={content} literal={<pre><code>{content}</code></pre>} /> : <MarkdownSource.Provider value={content}>
      <ReactMarkdown remarkPlugins={markdownPlugins} rehypePlugins={assistant ? assistantHtmlPlugins : undefined}
        components={assistant ? assistantComponents : baseComponents} skipHtml={!assistant}>{content}</ReactMarkdown>
    </MarkdownSource.Provider>}
  </div>;
});
