import type { TicketInvestigationRun } from 'services/tickets';

export function investigationWorkerNumbers(runs: TicketInvestigationRun[]): Map<string, string> {
  const counts = new Map<number, number>();
  const numbers = new Map<string, string>();
  const workers = runs.filter((run) => run.role === 'worker' && !run.synthesis?.withdrawn_reason).sort((left, right) =>
    left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id));

  workers.forEach((run, index) => {
    const round = run.synthesis?.plan?.round_number;
    if (typeof round === 'number' && Number.isInteger(round) && round > 0) {
      const operation = (counts.get(round) || 0) + 1;
      counts.set(round, operation);
      numbers.set(run.id, `${round}.${operation}`);
    } else {
      numbers.set(run.id, `#${index + 1}`);
    }
  });
  return numbers;
}
