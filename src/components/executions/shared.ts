import type { DemoRunRecord, DemoRustFSObject } from '../../types/collector';

export interface ExecutionsPayloadResponse {
  runs: DemoRunRecord[];
  rustfsObjects: DemoRustFSObject[];
  logs: Array<Record<string, unknown>>;
}

export type ExecutionsTab = 'runs' | 'rustfs' | 'logs';

export function statusClass(status: string): string {
  if (status === 'SUCCESS') return 'text-emerald-700 dark:text-emerald-400';
  if (status === 'PARTIAL') return 'text-amber-700 dark:text-amber-400';
  if (status === 'FAILED') return 'text-red-700 dark:text-red-400';
  if (status === 'SKIPPED') return 'text-slate-500 dark:text-slate-400';
  return 'text-slate-400 dark:text-slate-500';
}
