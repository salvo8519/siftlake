import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type {
  NatsHealthResult,
  WorkerQueueConfig,
  WorkerQueueJobRecord,
  WorkerQueueMetrics,
} from '../../types/collector';
import { formatBytes } from '../../utils/formatters';
import { Button, FormInput, StatCard, useToast } from '../ui';
import type { SecuritySectionProps } from './OidcSection';

export function QueueSection({ refreshSignal, onLoadingChange }: SecuritySectionProps) {
  const { authFetch, hasPermission } = useAuth();
  const { locale } = useI18n();
  const { pushToast } = useToast();
  const isIt = locale === 'it';
  const canManageConnections = hasPermission('connections:manage');
  const canRun = hasPermission('pipeline:run');

  const [queueConfig, setQueueConfig] = useState<WorkerQueueConfig | null>(null);
  const [queueMetrics, setQueueMetrics] = useState<WorkerQueueMetrics | null>(null);
  const [queueJobs, setQueueJobs] = useState<WorkerQueueJobRecord[]>([]);
  const [natsHealth, setNatsHealth] = useState<NatsHealthResult | null>(null);
  const [savingQueue, setSavingQueue] = useState(false);
  const [testingNats, setTestingNats] = useState(false);

  const formatQueueStatus = (status: string) => {
    switch (status) {
      case 'QUEUED':
        return isIt ? 'IN CODA' : 'QUEUED';
      case 'RUNNING':
        return isIt ? 'IN CORSO' : 'RUNNING';
      case 'COMPLETED':
        return isIt ? 'COMPLETATO' : 'COMPLETED';
      case 'DLQ':
        return isIt ? 'ERRORE (DLQ)' : 'ERROR (DLQ)';
      default:
        return status;
    }
  };

  const load = useCallback(async () => {
    onLoadingChange?.(true);
    try {
      const res = await authFetch('/api/admin/queue');
      if (res.ok) {
        const b = (await res.json()) as {
          config: WorkerQueueConfig;
          metrics: WorkerQueueMetrics;
          jobs: WorkerQueueJobRecord[];
        };
        setQueueConfig(b.config);
        setQueueMetrics(b.metrics);
        setQueueJobs(b.jobs ?? []);
      }
    } finally {
      onLoadingChange?.(false);
    }
  }, [authFetch, onLoadingChange]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const handleSaveQueue = async (e: FormEvent) => {
    e.preventDefault();
    if (!queueConfig) return;
    setSavingQueue(true);
    try {
      const res = await authFetch('/api/admin/queue/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(queueConfig),
      });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', b.error ?? `HTTP ${res.status}`);
        return;
      }
      setQueueConfig(b.config);
      pushToast('success', isIt ? 'Configurazione NATS JetStream salvata.' : 'NATS JetStream config saved.');
    } finally {
      setSavingQueue(false);
    }
  };

  const handleTestNats = async () => {
    setTestingNats(true);
    setNatsHealth(null);
    try {
      const res = await authFetch('/api/admin/queue/test', { method: 'POST' });
      const b = await res.json().catch(() => ({}));
      if (b.result) setNatsHealth(b.result as NatsHealthResult);
    } finally {
      setTestingNats(false);
    }
  };

  const handleReplayDlq = async (jobId: string) => {
    const res = await authFetch(`/api/admin/queue/${encodeURIComponent(jobId)}/replay`, {
      method: 'POST',
    });
    const b = await res.json().catch(() => ({}));
    if (!res.ok) {
      pushToast('error', b.error ?? `HTTP ${res.status}`);
      return;
    }
    pushToast(
      b.dispatchedViaJetStream ? 'success' : 'info',
      b.dispatchedViaJetStream
        ? isIt
          ? `Job ${jobId.slice(0, 8)} reinviato nella coda asincrona.`
          : `Job ${jobId.slice(0, 8)} replayed to async queue.`
        : isIt
          ? `Nuovo tentativo registrato: NATS non raggiungibile (${b.job?.errorMessage ?? ''}).`
          : `Replay attempted: NATS offline.`,
    );
    await load();
  };

  if (!queueConfig) {
    return <p className="text-xs text-slate-500 dark:text-slate-400">{isIt ? 'Caricamento...' : 'Loading...'}</p>;
  }

  return (
    <div className="space-y-5">
      {queueMetrics && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <StatCard label={isIt ? 'Job Totali' : 'Total Jobs'} value={queueMetrics.total} />
          <StatCard label={isIt ? 'In Coda' : 'Queued'} value={queueMetrics.queued} tone="accent" />
          <StatCard label={isIt ? 'In Corso' : 'Running'} value={queueMetrics.running} tone="accent" />
          <StatCard label={isIt ? 'Completati' : 'Completed'} value={queueMetrics.completed} tone="success" />
          <StatCard
            label={isIt ? 'Errori (DLQ)' : 'Errors (DLQ)'}
            value={queueMetrics.dlq}
            tone={queueMetrics.dlq > 0 ? 'warning' : 'default'}
          />
        </div>
      )}

      <form
        onSubmit={(e) => void handleSaveQueue(e)}
        className="space-y-3 rounded-md border border-[#dde3ec] dark:border-[#293545] p-4"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200 sm:col-span-3">
            <input
              type="checkbox"
              disabled={!canManageConnections}
              checked={queueConfig.enabled}
              onChange={(e) => setQueueConfig({ ...queueConfig, enabled: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-blue-700"
            />
            <span>
              {isIt
                ? 'Abilita elaborazione distribuita via NATS JetStream'
                : 'Enable distributed processing via NATS JetStream'}
            </span>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">URL NATS</span>
            <FormInput
              type="text"
              disabled={!canManageConnections}
              value={queueConfig.natsUrl}
              onChange={(e) => setQueueConfig({ ...queueConfig, natsUrl: e.target.value })}
              className="font-mono"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {isIt ? 'Soglia Offload (MB)' : 'Offload Threshold (MB)'}
            </span>
            <FormInput
              type="number"
              min={1}
              disabled={!canManageConnections}
              value={queueConfig.offloadThresholdMb}
              onChange={(e) => setQueueConfig({ ...queueConfig, offloadThresholdMb: Number(e.target.value) })}
              className="font-mono"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {isIt ? 'Tentativi massimi' : 'Max Retries'}
            </span>
            <FormInput
              type="number"
              min={1}
              max={10}
              disabled={!canManageConnections}
              value={queueConfig.maxRetries}
              onChange={(e) => setQueueConfig({ ...queueConfig, maxRetries: Number(e.target.value) })}
              className="font-mono"
            />
          </label>
        </div>

        {natsHealth && (
          <div
            className={`rounded-md border px-3 py-2 font-mono text-xs ${
              natsHealth.ok
                ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-300'
                : 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300'
            }`}
          >
            {natsHealth.ok ? 'ONLINE' : isIt ? 'NON RAGGIUNGIBILE' : 'OFFLINE'} ({natsHealth.latencyMs}ms) ·{' '}
            {natsHealth.message}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {canManageConnections && (
            <Button type="submit" variant="primary" size="xs" loading={savingQueue}>
              {savingQueue ? (isIt ? 'Salvataggio...' : 'Saving...') : isIt ? 'Salva configurazione' : 'Save Config'}
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            size="xs"
            loading={testingNats}
            onClick={() => void handleTestNats()}
          >
            {testingNats
              ? isIt
                ? 'Verifica in corso...'
                : 'Testing...'
              : isIt
                ? 'Testa connessione NATS'
                : 'Test NATS Connection'}
          </Button>
        </div>
      </form>

      <div className="overflow-x-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <tr>
              <th className="px-3 py-2">{isIt ? 'Job / Sorgente' : 'Job / Source'}</th>
              <th className="px-3 py-2">{isIt ? 'Canale' : 'Subject'}</th>
              <th className="px-3 py-2 text-right">{isIt ? 'Dimensione' : 'Size'}</th>
              <th className="px-3 py-2">{isIt ? 'Stato / Tentativi' : 'Status / Attempts'}</th>
              <th className="px-3 py-2">{isIt ? 'Errore' : 'Error'}</th>
              <th className="px-3 py-2 text-right">{isIt ? 'Azioni' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] text-[11px]">
            {queueJobs.map((j) => (
              <tr key={j.jobId} className="hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]">
                <td className="px-3 py-2">
                  <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">{j.sourceId}</p>
                  <p className="font-mono text-[10px] text-slate-400 dark:text-slate-500">{j.jobId.slice(0, 12)}</p>
                </td>
                <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">{j.subject}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {formatBytes(j.payloadBytes, locale)}
                </td>
                <td className="px-3 py-2">
                  <span
                    className={`font-semibold ${
                      j.status === 'COMPLETED'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : j.status === 'DLQ'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-blue-700 dark:text-blue-400'
                    }`}
                  >
                    {formatQueueStatus(j.status)}
                  </span>
                  <span className="ml-1.5 font-mono text-[10px] text-slate-400 dark:text-slate-500">
                    ({j.attempts}/{j.maxAttempts})
                  </span>
                </td>
                <td className="px-3 py-2 max-w-xs truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {j.errorMessage ?? '—'}
                </td>
                <td className="px-3 py-2 text-right">
                  {canRun && (j.status === 'DLQ' || j.status === 'QUEUED') && (
                    <Button type="button" variant="secondary" size="xs" onClick={() => void handleReplayDlq(j.jobId)}>
                      {isIt ? 'Riprova' : 'Replay'}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
            {queueJobs.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-xs text-slate-400 dark:text-slate-500">
                  {isIt ? 'Nessun job presente nella coda asincrona.' : 'No worker jobs recorded yet.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
