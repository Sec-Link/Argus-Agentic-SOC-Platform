'use client';

import React, { useMemo, useState } from 'react';
import { Button, Tooltip, message } from 'antd';
import { CopyOutlined } from '@ant-design/icons';
import { WrapText } from 'lucide-react';

export type CodeLanguage = 'curl' | 'python' | 'javascript' | 'text';

type Token = { text: string; cls?: string };

const KEYWORDS: Record<CodeLanguage, Set<string>> = {
  curl: new Set(['curl']),
  python: new Set(['import', 'from', 'as', 'def', 'class', 'return', 'if', 'elif', 'else', 'for', 'while', 'in', 'not', 'and', 'or', 'with', 'try', 'except', 'finally', 'raise', 'lambda', 'pass', 'None', 'True', 'False', 'print']),
  javascript: new Set(['const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'await', 'async', 'new', 'import', 'from', 'export', 'default', 'try', 'catch', 'finally', 'throw', 'null', 'undefined', 'true', 'false', 'typeof']),
  text: new Set(),
};
const BUILTINS = new Set(['requests', 'json', 'JSON', 'fetch', 'console', 'headers', 'data', 'response', 'url', 'payload']);

// A small dependency-free tokenizer: strings, comments, numbers, command-line flags, keywords and builtins.
// It only colours the text; it never changes it, so copying always returns the original snippet.
export function tokenize(code: string, language: CodeLanguage): Token[] {
  const tokens: Token[] = [];
  const re = /('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|(#[^\n]*|\/\/[^\n]*)|(\b\d+(?:\.\d+)?\b)|(--?[A-Za-z][\w-]*)|([A-Za-z_$][\w$]*)|(\\\n)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const push = (text: string, cls?: string) => { if (text) tokens.push({ text, cls }); };
  while ((m = re.exec(code))) {
    const before = code.slice(last, m.index);
    push(before);
    last = m.index + m[0].length;
    const prev = code[m.index - 1];
    const atBoundary = m.index === 0 || /\s/.test(prev);
    if (m[1]) push(m[0], 'tok-string');
    else if (m[2]) {
      // `#` / `//` start a comment only after whitespace (so URLs like https://host are not comments) and only in languages that use them.
      const isHash = m[2].startsWith('#');
      const ok = atBoundary && ((isHash && language !== 'javascript') || (!isHash && language === 'javascript'));
      if (ok) push(m[0], 'tok-comment');
      else { push(m[0][0]); re.lastIndex = m.index + 1; last = m.index + 1; }
    } else if (m[3]) push(m[0], 'tok-number');
    else if (m[4]) {
      // `-X` / `--header` are flags only for the shell snippet and only at a word start.
      if (language === 'curl' && atBoundary) push(m[0], 'tok-flag');
      else { push(m[0][0]); re.lastIndex = m.index + 1; last = m.index + 1; }
    } else if (m[5]) {
      if (KEYWORDS[language].has(m[0])) push(m[0], 'tok-keyword');
      else if (BUILTINS.has(m[0])) push(m[0], 'tok-builtin');
      else push(m[0]);
    } else push(m[0], 'tok-punct');
  }
  push(code.slice(last));
  return tokens;
}

const CodeBlock: React.FC<{ code: string; language?: CodeLanguage }> = ({ code, language = 'text' }) => {
  const [wrap, setWrap] = useState(true);
  const tokens = useMemo(() => tokenize(code, language), [code, language]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      message.success('Copied');
    } catch {
      message.error('Copy failed');
    }
  };

  return (
    <div className={`code-block${wrap ? ' is-wrap' : ''}`}>
      <div className="code-block-tools">
        <Tooltip title={wrap ? 'Turn off line wrap' : 'Wrap long lines'}>
          <Button
            size="small"
            type={wrap ? 'primary' : 'default'}
            icon={<WrapText size={14} strokeWidth={2} />}
            aria-pressed={wrap}
            aria-label="Toggle line wrap"
            onClick={() => setWrap((v) => !v)}
          />
        </Tooltip>
        <Tooltip title="Copy">
          <Button size="small" icon={<CopyOutlined />} aria-label="Copy code" onClick={copy} />
        </Tooltip>
      </div>
      <pre className="code-block-pre" tabIndex={0}>
        <code>
          {tokens.map((t, i) => (t.cls ? <span key={i} className={t.cls}>{t.text}</span> : <React.Fragment key={i}>{t.text}</React.Fragment>))}
        </code>
      </pre>
    </div>
  );
};

export default CodeBlock;
