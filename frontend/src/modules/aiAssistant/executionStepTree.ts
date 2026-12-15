import type { ChatStep } from './chatState';

export interface ExecutionStepNode {
  step: ChatStep;
  children: ExecutionStepNode[];
}

export function executionStepTree(steps: ChatStep[]): ExecutionStepNode[] {
  const nodes = steps.map((step): ExecutionStepNode => ({ step, children: [] }));
  const byDelegation = new Map<string, ExecutionStepNode>();
  const byAgent = new Map<string, ExecutionStepNode | null>();
  for (const node of nodes) {
    const { kind, agent, delegationId } = node.step;
    if (kind !== 'agent') continue;
    if (delegationId) byDelegation.set(delegationId, node);
    // Older records may only identify the specialist. Use the name only if it identifies one task.
    if (agent) byAgent.set(agent, byAgent.has(agent) ? null : node);
  }

  const roots: ExecutionStepNode[] = [];
  for (const node of nodes) {
    const { kind, agent, delegationId } = node.step;
    const parent = kind !== 'agent' && agent !== 'coordinator'
      ? (delegationId ? byDelegation.get(delegationId) : agent && byAgent.get(agent))
      : undefined;
    if (parent && (!agent || !parent.step.agent || parent.step.agent === agent)) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}
