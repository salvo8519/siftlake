import type { ActiveSection } from '../../types/collector';

export interface DashboardViewProps {
  onNavigate: (section: ActiveSection) => void;
  refreshSignal: number;
}

export function statusTextClass(status: string): string {
  if (status === 'SUCCESS') return 'text-emerald-700 dark:text-emerald-400';
  if (status === 'PARTIAL') return 'text-amber-700 dark:text-amber-400';
  if (status === 'FAILED') return 'text-red-700 dark:text-red-400';
  if (status === 'SKIPPED') return 'text-slate-500 dark:text-slate-400';
  return 'text-slate-400 dark:text-slate-500';
}

export const POLL_INTERVAL_SECONDS = 30;
export const POLL_INTERVAL_MS = POLL_INTERVAL_SECONDS * 1000;
export const RING_RADIUS = 5.5;
export const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
