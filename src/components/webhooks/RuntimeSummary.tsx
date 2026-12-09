import { Check, Copy, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '../ui';
import type { UseWebhooksObservabilityModel } from './useWebhooksObservability';

export function RuntimeSummary({ vm }: { vm: UseWebhooksObservabilityModel }) {
  const { locale, t, metrics, loading, copiedProm, loadAll, handleCopyPromUrl, obs, auditCheck } = vm;
  return (
    <>
      {/* Prometheus & Security Runtime Summary */}
      <div className="rounded-lg border border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/60 dark:bg-[#1e2733]/50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-800 dark:text-slate-200">
              {t.webhooks.sloTitle}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon={
                copiedProm ? (
                  <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )
              }
              onClick={() => void handleCopyPromUrl()}
            >
              {t.webhooks.copyPromBtn}
            </Button>
            <a
              href={metrics?.prometheusPath ?? '/metrics'}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#1e2733] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-[#eef2f6] dark:hover:bg-[#253040] transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>{t.webhooks.openPromBtn}</span>
            </a>
            <Button
              variant="secondary"
              size="sm"
              disabled={loading}
              icon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
              onClick={() => void loadAll()}
            >
              {t.common.refresh}
            </Button>
          </div>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] px-3 py-2.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {locale === 'it' ? 'Latenza API (p50 / p95)' : 'API Latency (p50 / p95)'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {obs ? `${obs.latencyP50Ms} / ${obs.latencyP95Ms} ms` : '—'}
            </p>
          </div>
          <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] px-3 py-2.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {locale === 'it' ? 'Successo Pipeline' : 'Pipeline Success'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
              {obs ? `${obs.pipelineSuccessRatePct}%` : '—'}
            </p>
          </div>
          <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] px-3 py-2.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {locale === 'it' ? 'Quarantena Aperta' : 'Open Quarantine'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {obs ? obs.openQuarantineRows : '—'}
            </p>
          </div>
          <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] px-3 py-2.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {locale === 'it' ? 'Integrità Audit' : 'Audit Integrity'}
            </p>
            <p
              className={`mt-0.5 text-sm font-semibold ${
                auditCheck?.valid ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
              }`}
            >
              {auditCheck
                ? auditCheck.valid
                  ? locale === 'it'
                    ? `Valida (${auditCheck.checkedCount})`
                    : `Valid (${auditCheck.checkedCount})`
                  : locale === 'it'
                    ? 'Anomalia'
                    : 'Broken'
                : '—'}
            </p>
          </div>
          <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] px-3 py-2.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {locale === 'it' ? 'Protezione Segreti' : 'Secrets Encryption'}
            </p>
            <p className="mt-0.5 text-sm font-semibold text-blue-700 dark:text-blue-400">
              {obs?.secretsEncryptedAtRest ? (locale === 'it' ? 'Attiva (cifrata)' : 'Active (encrypted)') : '—'}
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
