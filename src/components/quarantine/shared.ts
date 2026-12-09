import type { QuarantineResolutionStatus } from '../../types/collector';

export type StatusFilter = 'ALL' | QuarantineResolutionStatus;

export function statusTone(status: QuarantineResolutionStatus): string {
  if (status === 'RESOLVED') return 'text-emerald-700 dark:text-emerald-400';
  if (status === 'IGNORED') return 'text-slate-400 dark:text-slate-500';
  return 'text-amber-700 dark:text-amber-400';
}
