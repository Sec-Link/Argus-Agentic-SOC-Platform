import type { ChatMessage } from './chatState';

const followUpHeading = /^(?:(?:suggested |possible |recommended )?(?:follow[- ]?ups?(?: questions?)?|next questions?)|questions (?:you (?:can|could)|to) ask next|建议追问(?:的问题)?|推荐追问|后续问题|你(?:还)?可以(?:继续)?(?:追问|问))$/i;

function shortName(value?: string): string | undefined {
  const text = value?.trim();
  return text && /^[\p{L}\p{N}][\p{L}\p{N} ._/-]{0,47}$/u.test(text) ? text : undefined;
}

// HTML reports can contain hidden metadata and code. Use the user's question and execution steps for those reports.
function markdownProse(content: string): string {
  const lines: string[] = [];
  let fence = '';
  for (const [line] of content.matchAll(/[^\r\n]+/g)) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
      continue;
    }
    if (marker) { fence = marker[1]; continue; }
    if (/^(?: {4}|\t| {0,3}>)/.test(line)) continue;
    if (/<(?:\/?[a-z][\w-]*(?=[\s/>]|$)|[!?])/i.test(line)) return '';
    lines.push(line);
  }
  return lines.join('\n');
}

export function followUpQuestions(message: ChatMessage, userMessage = ''): string[] {
  if (message.role !== 'assistant' || message.status !== 'done' || !message.content.trim()) return [];
  const answer = markdownProse(message.content);
  const questions = new Set<string>();
  let inSuggestions = false;
  for (const line of answer.split(/\r?\n/)) {
    const text = line.trim();
    if (!text) continue;
    if (followUpHeading.test(text.replace(/^[#*\s]+|[:：*\s]+$/g, ''))) {
      inSuggestions = true;
    } else if (inSuggestions) {
      const question = text.match(/^(?:[-*+]|\d+[.)、])\s+(.+)$/u)?.[1];
      if (!question) inSuggestions = false;
      else if (question.length <= 120 && /[?？]$/.test(question) && !/[@＠]/.test(question)) questions.add(question);
      if (questions.size === 2) return [...questions];
    }
  }

  const chinese = /\p{Script=Han}/u.test(userMessage.trim() || answer);
  if (message.warnings?.length || message.steps?.some((step) => ['failed', 'unconfirmed', 'rejected'].includes(step.status))) {
    questions.add(chinese ? '哪些结论还缺少证据？' : 'Which conclusions still lack evidence?');
  }
  if (/false positives?|误报/i.test(answer)) {
    questions.add(chinese ? '哪些证据能区分误报和真实告警？' : 'What would distinguish a false positive from a true alert?');
  }
  const specialist = message.steps?.find((step) => step.kind === 'agent' && step.status === 'completed');
  if (specialist) {
    const name = shortName(specialist.agentTitle) || shortName(specialist.agent);
    questions.add(chinese ? `${name || '子 Agent'} 的发现有哪条证据支持？`
      : `What evidence supports the findings from ${name || 'the specialist'}?`);
  }
  const tool = message.steps?.find((step) => step.kind === 'tool' && step.status === 'completed');
  if (tool) {
    const name = shortName(tool.label);
    questions.add(chinese ? `${name || '工具'} 返回的哪项结果最能支持这个结论？`
      : `Which result from ${name || 'the tool'} best supports this conclusion?`);
  }
  const namedTerm = shortName(answer.match(/[`“「"]([^`”」"\n]{1,48})[`”」"]/u)?.[1]);
  const heading = shortName(answer.match(/^#{1,6}\s+(.+)$/m)?.[1]);
  const topic = namedTerm || (heading && !followUpHeading.test(heading)
    && !/^(summary|overview|findings|conclusion|总结|概览|结论|分析结果)$/i.test(heading) ? heading : undefined);
  if (topic) {
    questions.add(chinese ? `哪些证据有助于进一步核实“${topic}”？` : `What evidence would help verify “${topic}”?`);
  } else {
    const request = shortName(userMessage.replace(/[?？.!。！]+$/u, ''));
    if (request) questions.add(chinese ? `关于“${request}”，目前的结论基于哪些假设？`
      : `Which assumptions underlie the answer to “${request}”?`);
  }
  questions.add(chinese ? '下一步最值得核实什么？' : 'What should I verify next?');
  questions.add(chinese ? '能用一个具体例子说明吗？' : 'Can you walk me through a concrete example?');
  return [...questions].slice(0, 2);
}
