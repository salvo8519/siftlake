import { Pause, Play, RefreshCw, Wand2 } from 'lucide-react';
import { KpiStrip } from './dashboard/KpiStrip';
import { SourceHealthTable } from './dashboard/SourceHealthTable';
import { SourceInspectorDrawer } from './dashboard/SourceInspectorDrawer';
import { type DashboardViewProps, RING_CIRCUMFERENCE, RING_RADIUS } from './dashboard/shared';
import { TrendAndActivity } from './dashboard/TrendAndActivity';
import { useDashboard } from './dashboard/useDashboard';
import { OnboardingWizardModal } from './OnboardingWizardModal';
import { Button, PageHeader } from './ui';

export function DashboardView({ onNavigate, refreshSignal }: DashboardViewProps) {
  const vm = useDashboard({ onNavigate, refreshSignal });
  const {
    locale,
    t,
    data,
    loading,
    wizardOpen,
    setWizardOpen,
    autoRefreshEnabled,
    secondsRemaining,
    canManage,
    loadSummary,
    toggleAutoRefresh,
    nextRefreshClock,
    lastUpdatedClock,
    kpis,
    strokeDashoffset,
  } = vm;

  if (loading && !data) {
    return (
      <div className="rounded-lg border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] p-8 text-center text-xs text-slate-500 dark:text-slate-400">
        {t.common.loading}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={t.dashboard.heading}
        subtitle={t.dashboard.subtitle}
        actions={
          <>
            <div
              className="flex items-center gap-2 pr-1 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0"
              title={
                lastUpdatedClock
                  ? locale === 'it'
                    ? `Ultimo aggiornamento alle ${lastUpdatedClock} · intervallo 30s`
                    : `Last updated at ${lastUpdatedClock} · 30s interval`
                  : undefined
              }
              aria-live="off"
            >
              <svg className="h-3.5 w-3.5 -rotate-90 shrink-0" viewBox="0 0 14 14" aria-hidden="true">
                <circle
                  cx="7"
                  cy="7"
                  r={RING_RADIUS}
                  fill="none"
                  strokeWidth="1.75"
                  className="stroke-[#dde3ec] dark:stroke-[#293545]"
                />
                {autoRefreshEnabled && (
                  <circle
                    cx="7"
                    cy="7"
                    r={RING_RADIUS}
                    fill="none"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={strokeDashoffset}
                    className="stroke-blue-700 dark:stroke-blue-400 transition-[stroke-dashoffset] duration-300 ease-linear"
                  />
                )}
              </svg>
              <span className="font-mono text-[11px] tabular-nums">
                {loading && data ? (
                  <span className="text-blue-700 dark:text-blue-400">
                    {locale === 'it' ? 'Aggiornamento...' : 'Refreshing...'}
                  </span>
                ) : autoRefreshEnabled ? (
                  <>
                    <span className="text-slate-500 dark:text-slate-400">
                      {locale === 'it' ? 'Aggiorna tra' : 'Refresh in'}
                    </span>{' '}
                    <span className="font-medium text-slate-800 dark:text-slate-100">{secondsRemaining}s</span>
                  </>
                ) : (
                  <span className="text-slate-500 dark:text-slate-400">
                    {locale === 'it' ? 'Aggiornamento in pausa' : 'Auto-refresh paused'}
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={toggleAutoRefresh}
                aria-pressed={!autoRefreshEnabled}
                aria-label={
                  autoRefreshEnabled
                    ? locale === 'it'
                      ? 'Metti in pausa aggiornamento automatico'
                      : 'Pause auto-refresh'
                    : locale === 'it'
                      ? 'Riprendi aggiornamento automatico'
                      : 'Resume auto-refresh'
                }
                title={
                  autoRefreshEnabled
                    ? locale === 'it'
                      ? `Metti in pausa (prossimo alle ${nextRefreshClock})`
                      : `Pause auto-refresh (next at ${nextRefreshClock})`
                    : locale === 'it'
                      ? 'Riprendi aggiornamento automatico'
                      : 'Resume auto-refresh'
                }
                className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 dark:text-slate-400 hover:bg-[#eef2f6] dark:hover:bg-[#1e2733] hover:text-slate-900 dark:hover:text-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400 transition-colors"
              >
                {autoRefreshEnabled ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              </button>
            </div>
            {canManage && (
              <Button
                variant={(kpis?.totalSources ?? 0) === 0 ? 'primary' : 'secondary'}
                icon={<Wand2 className="h-3.5 w-3.5" />}
                onClick={() => setWizardOpen(true)}
              >
                {locale === 'it' ? 'Nuova Pipeline Guidata' : 'Guided Setup'}
              </Button>
            )}
            <Button
              variant="secondary"
              disabled={loading}
              icon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
              onClick={() => void loadSummary()}
            >
              {t.common.refresh}
            </Button>
          </>
        }
      />

      <KpiStrip vm={vm} />

      <TrendAndActivity vm={vm} />

      <SourceHealthTable vm={vm} />

      <OnboardingWizardModal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        onNavigate={onNavigate}
        onCompleted={() => void loadSummary()}
      />

      <SourceInspectorDrawer vm={vm} />
    </div>
  );
}
