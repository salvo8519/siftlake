import {
  AlertTriangle,
  ArrowUpRight,
  Database,
  HardDrive,
  Pause,
  Play,
  RefreshCw,
  Wand2,
  Workflow,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import { useEventStream } from '../realtime/EventStreamContext';
import type { ActiveSection, DashboardSourceHealth, DashboardSummaryResponse } from '../types/collector';
import { formatAuditAction, formatRunStatus } from '../utils/formatters';
import { OnboardingWizardModal } from './OnboardingWizardModal';
import {
  Button,
  DetailField,
  DetailGrid,
  DetailSection,
  DetailStatus,
  PageHeader,
  RightDrawer,
  RowActionMenu,
  SectionCard,
  StatCard,
  TablePagination,
  useToast,
} from './ui';

interface DashboardViewProps {
  onNavigate: (section: ActiveSection) => void;
  refreshSignal: number;
}

function statusTextClass(status: string): string {
  if (status === 'SUCCESS') return 'text-emerald-700 dark:text-emerald-400';
  if (status === 'PARTIAL') return 'text-amber-700 dark:text-amber-400';
  if (status === 'FAILED') return 'text-red-700 dark:text-red-400';
  if (status === 'SKIPPED') return 'text-slate-500 dark:text-slate-400';
  return 'text-slate-400 dark:text-slate-500';
}

const POLL_INTERVAL_SECONDS = 30;
const POLL_INTERVAL_MS = POLL_INTERVAL_SECONDS * 1000;
const RING_RADIUS = 5.5;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function DashboardView({ onNavigate, refreshSignal }: DashboardViewProps) {
  const { authFetch, hasPermission } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();
  const { runningSourceIds, schedulerStatus } = useEventStream();
  const [data, setData] = useState<DashboardSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [sourcesPage, setSourcesPage] = useState(1);
  const [sourcesPageSize, setSourcesPageSize] = useState(10);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [inspectingSource, setInspectingSource] = useState<DashboardSourceHealth | null>(null);

  // 30-second auto-refresh polling state
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);
  const nextRefreshAtRef = useRef<number>(Date.now() + POLL_INTERVAL_MS);
  const [nextRefreshAt, setNextRefreshAt] = useState<number>(() => nextRefreshAtRef.current);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(POLL_INTERVAL_SECONDS);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const inFlightRef = useRef(false);

  const canRun = hasPermission('pipeline:run');
  const canManage = hasPermission('connections:manage');
  const dateFmt = locale === 'it' ? 'it-IT' : 'en-US';

  const resetPollTimer = useCallback(() => {
    const next = Date.now() + POLL_INTERVAL_MS;
    nextRefreshAtRef.current = next;
    setNextRefreshAt(next);
    setSecondsRemaining(POLL_INTERVAL_SECONDS);
  }, []);

  const loadSummary = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    try {
      const res = await authFetch('/api/dashboard/summary');
      const body = (await res.json()) as DashboardSummaryResponse;
      if (res.ok) {
        setData(body);
        setLastUpdatedAt(new Date());
      }
    } catch {
      // Preserve last loaded snapshot if a transient polling fetch fails
    } finally {
      inFlightRef.current = false;
      setLoading(false);
      resetPollTimer();
    }
  }, [authFetch, resetPollTimer]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, refreshSignal]);

  useEffect(() => {
    if (!autoRefreshEnabled) return;

    const tick = () => {
      if (document.visibilityState === 'hidden') return;
      const msLeft = nextRefreshAtRef.current - Date.now();
      if (msLeft <= 0) {
        if (!inFlightRef.current) {
          void loadSummary();
        }
        setSecondsRemaining(0);
        return;
      }
      setSecondsRemaining(Math.min(POLL_INTERVAL_SECONDS, Math.ceil(msLeft / 1000)));
    };

    const intervalId = window.setInterval(tick, 1000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [autoRefreshEnabled, loadSummary]);

  const toggleAutoRefresh = () => {
    setAutoRefreshEnabled((prev) => {
      const next = !prev;
      if (next) {
        resetPollTimer();
      }
      return next;
    });
  };

  const handleRunSource = async (sourceId: string) => {
    setRunningId(sourceId);
    try {
      const res = await authFetch(`/api/sources/${encodeURIComponent(sourceId)}/run`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', body.error ?? `HTTP ${res.status}`);
        return;
      }
      pushToast('success', `${sourceId}: ${body.execution?.status ?? 'OK'}`);
      await loadSummary();
    } finally {
      setRunningId(null);
    }
  };

  const pagedSources = useMemo(() => {
    if (!data) return [];
    const start = (sourcesPage - 1) * sourcesPageSize;
    return data.sourceHealth.slice(start, start + sourcesPageSize);
  }, [data, sourcesPage, sourcesPageSize]);

  const nextRefreshClock = useMemo(
    () =>
      new Date(nextRefreshAt).toLocaleTimeString(dateFmt, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    [nextRefreshAt, dateFmt],
  );

  const lastUpdatedClock = useMemo(
    () =>
      lastUpdatedAt
        ? lastUpdatedAt.toLocaleTimeString(dateFmt, {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        : null,
    [lastUpdatedAt, dateFmt],
  );

  if (loading && !data) {
    return (
      <div className="rounded-lg border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] p-8 text-center text-xs text-slate-500 dark:text-slate-400">
        {t.common.loading}
      </div>
    );
  }

  const kpis = data?.kpis;
  const chartItems = data?.recentRunsChart ?? [];
  const maxBar = Math.max(1, ...chartItems.map((c) => Math.max(1, c.rowsValid + c.rowsQuarantined)));

  const progressRatio = autoRefreshEnabled ? Math.max(0, Math.min(1, secondsRemaining / POLL_INTERVAL_SECONDS)) : 0;
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progressRatio);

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

      {/* KPI Strip — Flat Material single-elevation */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard
          label={t.dashboard.kpiActiveSources}
          icon={<Workflow className="h-4 w-4" />}
          value={
            <span className="font-mono">
              {kpis?.activeSources ?? 0}
              <span className="text-sm font-normal text-slate-400 dark:text-slate-500">
                {' '}
                / {kpis?.totalSources ?? 0}
              </span>
            </span>
          }
        />

        <StatCard
          label={t.dashboard.kpiSuccessRate}
          icon={<Play className="h-4 w-4" />}
          tone={(kpis?.successRatePct ?? 100) >= 95 ? 'success' : 'warning'}
          value={<span className="font-mono">{kpis?.successRatePct ?? 100}%</span>}
          subValue={<span className="font-mono">{kpis?.totalRuns ?? 0} run</span>}
        />

        <StatCard
          label={t.dashboard.kpiDatasetRows}
          icon={<Database className="h-4 w-4" />}
          onClick={() => onNavigate('datasets')}
          value={<span className="font-mono">{(kpis?.totalDatasetRows ?? 0).toLocaleString(dateFmt)}</span>}
          subValue={
            <span className="font-mono">
              {kpis?.populatedDatasetsCount ?? 0} / {kpis?.datasetsCount ?? 0}{' '}
              {locale === 'it' ? 'dataset attivi' : 'active datasets'}
            </span>
          }
        />

        <StatCard
          label={t.dashboard.kpiOpenQuarantine}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone={(kpis?.openQuarantine ?? 0) > 0 ? 'warning' : 'default'}
          onClick={() => onNavigate('quarantine')}
          value={<span className="font-mono">{kpis?.openQuarantine ?? 0}</span>}
          subValue={
            <span className="font-mono">
              {kpis?.resolvedQuarantine ?? 0} {locale === 'it' ? 'risolte' : 'resolved'} ·{' '}
              {kpis?.ignoredQuarantine ?? 0} {locale === 'it' ? 'ignorate' : 'ignored'}
            </span>
          }
        />

        <StatCard
          className="col-span-2 lg:col-span-1"
          label={t.dashboard.kpiRustfsObjects}
          icon={<HardDrive className="h-4 w-4" />}
          value={<span className="font-mono">{kpis?.rustfsObjectCount ?? 0}</span>}
          subValue={
            <span className="font-mono">
              {locale === 'it' ? 'Qualità' : 'Quality'} {kpis?.dataQualityPct ?? 100}%
            </span>
          }
        />
      </div>

      {/* Main Grid: Trend Chart + Recent Activity */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <SectionCard
          className="lg:col-span-8"
          title={t.dashboard.chartTitle}
          actions={
            data && (
              <div className="flex items-center gap-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                <span className="text-emerald-700 dark:text-emerald-400">
                  {locale === 'it' ? 'OK' : 'OK'} {data.statusCounts.SUCCESS}
                </span>
                <span>·</span>
                <span className="text-amber-700 dark:text-amber-400">
                  {locale === 'it' ? 'Parziali' : 'Partial'} {data.statusCounts.PARTIAL}
                </span>
                <span>·</span>
                <span>
                  {locale === 'it' ? 'Saltate' : 'Skipped'} {data.statusCounts.SKIPPED}
                </span>
                <span>·</span>
                <span className="text-red-700 dark:text-red-400">
                  {locale === 'it' ? 'Fallite' : 'Failed'} {data.statusCounts.FAILED}
                </span>
              </div>
            )
          }
        >
          {chartItems.length === 0 ? (
            <div className="flex h-44 items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              {t.dashboard.chartEmpty}
            </div>
          ) : (
            <>
              <div className="mt-2 flex h-44 items-end gap-2 px-1">
                {chartItems.map((item) => {
                  const total = item.rowsValid + item.rowsQuarantined;
                  const validHeightPct = total > 0 ? Math.max(8, Math.round((item.rowsValid / maxBar) * 100)) : 6;
                  const quarHeightPct =
                    item.rowsQuarantined > 0 ? Math.max(8, Math.round((item.rowsQuarantined / maxBar) * 100)) : 0;
                  return (
                    <div
                      key={item.runId}
                      title={`${item.sourceId} · ${item.status} · valid=${item.rowsValid}, quarantine=${item.rowsQuarantined}`}
                      className="flex min-w-0 flex-1 flex-col items-center gap-1.5"
                    >
                      <div className="flex h-32 w-full max-w-[36px] flex-col justify-end overflow-hidden rounded-t bg-[#eef2f6] dark:bg-[#1e2733]">
                        {quarHeightPct > 0 && (
                          <div
                            className="w-full bg-amber-500 dark:bg-amber-400"
                            style={{ height: `${quarHeightPct}%` }}
                          />
                        )}
                        <div
                          className={`w-full ${
                            item.status === 'FAILED'
                              ? 'bg-red-500 dark:bg-red-400'
                              : item.status === 'SKIPPED'
                                ? 'bg-slate-300 dark:bg-slate-600'
                                : 'bg-blue-700 dark:bg-blue-500'
                          }`}
                          style={{ height: `${validHeightPct}%` }}
                        />
                      </div>
                      <span className="w-full truncate text-center font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        {item.sourceId.slice(0, 8)}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-end gap-x-4 gap-y-1 border-t border-[#e9eef5] pt-2.5 text-[11px] text-slate-500 dark:border-[#1e2836] dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-blue-700 dark:bg-blue-500" />
                  {locale === 'it' ? 'Righe valide' : 'Valid rows'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-amber-500 dark:bg-amber-400" />
                  {locale === 'it' ? 'Quarantena' : 'Quarantined'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-slate-300 dark:bg-slate-600" />
                  {locale === 'it' ? 'Saltata' : 'Skipped'}
                </span>
              </div>
            </>
          )}
        </SectionCard>

        <SectionCard
          className="lg:col-span-4"
          title={(data?.recentAudit?.length ?? 0) > 0 ? t.dashboard.recentAuditTitle : t.dashboard.recentRunsTitle}
          actions={
            <button
              type="button"
              onClick={() => onNavigate((data?.recentAudit?.length ?? 0) > 0 ? 'audit' : 'sources')}
              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline"
            >
              <span>{t.common.all}</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          }
        >
          <div className="-my-1 divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
            {(data?.recentAudit?.length ?? 0) > 0 ? (
              data!.recentAudit.slice(0, 6).map((ev) => (
                <div key={ev.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-slate-800 dark:text-slate-200">
                      {formatAuditAction(ev.action, locale)}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {ev.actorUsername}
                      {ev.resourceId && !ev.action.startsWith('auth.') ? ` · ${ev.resourceId}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                    {new Date(ev.createdAt).toLocaleTimeString(dateFmt, { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))
            ) : (data?.recentRuns?.length ?? 0) > 0 ? (
              data!.recentRuns.slice(0, 6).map((r) => (
                <div key={r.run_id} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-[11px] font-medium text-slate-800 dark:text-slate-200">
                      {r.source_id}
                    </p>
                    <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {r.rows_valid} {locale === 'it' ? 'valide' : 'valid'} · {r.rows_quarantined}{' '}
                      {locale === 'it' ? 'quar.' : 'quar.'}
                    </p>
                  </div>
                  <span className={`shrink-0 text-[11px] font-semibold ${statusTextClass(r.status)}`}>
                    {formatRunStatus(r.status, locale)}
                  </span>
                </div>
              ))
            ) : (
              <p className="py-6 text-center text-xs text-slate-400 dark:text-slate-500">{t.common.noData}</p>
            )}
          </div>
        </SectionCard>
      </div>

      {/* Source Health Table — Paginated + ERP RowActionMenu */}
      <SectionCard
        noPadding
        overflowHidden
        title={
          <div className="flex flex-wrap items-center gap-3">
            <span>{t.dashboard.sourcesHealthTitle}</span>
            {schedulerStatus?.nextScheduledSource && schedulerStatus.enabled && (
              <span className="font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400">
                {t.scheduler.nextRun}:{' '}
                <strong className="font-medium text-slate-700 dark:text-slate-200">
                  {schedulerStatus.nextScheduledSource.sourceId}
                </strong>{' '}
                (
                {new Date(schedulerStatus.nextScheduledSource.nextRunAt).toLocaleTimeString(dateFmt, {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                )
              </span>
            )}
          </div>
        }
        actions={
          <button
            type="button"
            onClick={() => onNavigate('sources')}
            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
          >
            {t.dashboard.openSources}
          </button>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5">{t.dashboard.colSource}</th>
                <th className="px-4 py-2.5">{t.dashboard.colConnector}</th>
                <th className="px-4 py-2.5">{t.dashboard.colSchedule}</th>
                <th className="px-4 py-2.5">{t.dashboard.colLastStatus}</th>
                <th className="px-4 py-2.5 text-right">{t.dashboard.colQuarantine}</th>
                <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
              {pagedSources.map((src) => {
                const isLiveRunning = runningId === src.id || runningSourceIds.has(src.id);
                return (
                  <tr
                    key={src.id}
                    onClick={() => setInspectingSource(src)}
                    className="cursor-pointer hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors"
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{src.name}</p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {src.id} · {src.targetTable}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {src.connector.toUpperCase()} · {src.format.toUpperCase()}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {src.schedule}
                    </td>
                    <td className="px-4 py-3">
                      {isLiveRunning ? (
                        <span className="font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                          {t.scheduler.runningNow}
                        </span>
                      ) : (
                        <>
                          <span className={`text-[11px] font-semibold ${statusTextClass(src.lastRunStatus)}`}>
                            {formatRunStatus(src.lastRunStatus, locale)}
                          </span>
                          {src.lastRunAt && (
                            <span className="ml-2 font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                              {new Date(src.lastRunAt).toLocaleTimeString(dateFmt, {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          )}
                        </>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      <span
                        className={
                          src.openQuarantine > 0
                            ? 'font-semibold text-amber-700 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {src.openQuarantine}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <RowActionMenu
                        ariaLabel={`${t.common.actions} ${src.name}`}
                        items={[
                          {
                            id: 'run',
                            label: t.dashboard.runNow,
                            icon: <Play className="h-3.5 w-3.5" />,
                            disabled: !canRun || !src.enabled || runningId === src.id,
                            onClick: () => void handleRunSource(src.id),
                          },
                          {
                            id: 'manage',
                            label: t.dashboard.openSources,
                            icon: <Workflow className="h-3.5 w-3.5" />,
                            onClick: () => onNavigate('sources'),
                          },
                          ...(src.openQuarantine > 0
                            ? [
                                {
                                  id: 'quarantine',
                                  label: t.dashboard.openQuarantine,
                                  icon: <AlertTriangle className="h-3.5 w-3.5" />,
                                  onClick: () => onNavigate('quarantine'),
                                },
                              ]
                            : []),
                        ]}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <TablePagination
          totalItems={data?.sourceHealth.length ?? 0}
          page={sourcesPage}
          pageSize={sourcesPageSize}
          onPageChange={setSourcesPage}
          onPageSizeChange={(size) => {
            setSourcesPageSize(size);
            setSourcesPage(1);
          }}
        />
      </SectionCard>

      <OnboardingWizardModal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        onNavigate={onNavigate}
        onCompleted={() => void loadSummary()}
      />

      {/* Read-only Source Health Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingSource)}
        onClose={() => setInspectingSource(null)}
        title={inspectingSource?.name ?? (locale === 'it' ? 'Dettaglio Sorgente' : 'Source Health')}
        subtitle={
          inspectingSource
            ? `${inspectingSource.id} · ${inspectingSource.connector.toUpperCase()} (${inspectingSource.format.toUpperCase()})`
            : undefined
        }
        footer={
          inspectingSource ? (
            <div className="flex items-center justify-end gap-2">
              <Button variant="secondary" onClick={() => setInspectingSource(null)}>
                {t.common.close}
              </Button>
              <Button
                variant="secondary"
                icon={<Workflow className="h-3.5 w-3.5" />}
                onClick={() => {
                  setInspectingSource(null);
                  onNavigate('sources');
                }}
              >
                {t.dashboard.openSources}
              </Button>
            </div>
          ) : undefined
        }
      >
        {inspectingSource && (
          <div className="space-y-5">
            <DetailSection title={locale === 'it' ? 'Configurazione' : 'Configuration'}>
              <DetailGrid>
                <DetailField
                  label={locale === 'it' ? 'ID Sorgente' : 'Source ID'}
                  value={inspectingSource.id}
                  mono
                  copyValue={inspectingSource.id}
                />
                <DetailField
                  label={locale === 'it' ? 'Stato Sorgente' : 'Source Status'}
                  value={
                    <div className="flex flex-wrap items-center gap-2">
                      <DetailStatus
                        tone={inspectingSource.enabled ? 'emerald' : 'slate'}
                        label={inspectingSource.enabled ? t.common.active : t.common.paused}
                      />
                      {inspectingSource.isLocked && (
                        <DetailStatus tone="amber" label={locale === 'it' ? 'BLOCCATA' : 'LOCKED'} />
                      )}
                    </div>
                  }
                />
                <DetailField
                  label={t.dashboard.colConnector}
                  value={`${inspectingSource.connector.toUpperCase()} · ${inspectingSource.format.toUpperCase()}`}
                  mono
                />
                <DetailField label={t.dashboard.colSchedule} value={inspectingSource.schedule} mono />
                <DetailField
                  label={locale === 'it' ? 'Dataset Destinazione' : 'Target Dataset'}
                  value={inspectingSource.targetTable}
                  mono
                  fullWidth
                />
              </DetailGrid>
            </DetailSection>

            <DetailSection title={locale === 'it' ? 'Salute & Esecuzioni' : 'Health & Executions'} noDivider>
              <DetailGrid>
                <DetailField
                  label={t.dashboard.colLastStatus}
                  value={
                    <DetailStatus
                      tone={
                        inspectingSource.lastRunStatus === 'SUCCESS'
                          ? 'emerald'
                          : inspectingSource.lastRunStatus === 'PARTIAL'
                            ? 'amber'
                            : inspectingSource.lastRunStatus === 'FAILED'
                              ? 'red'
                              : 'slate'
                      }
                      label={formatRunStatus(inspectingSource.lastRunStatus, locale)}
                    />
                  }
                />
                <DetailField
                  label={locale === 'it' ? 'Ultimo Run' : 'Last Run At'}
                  value={
                    inspectingSource.lastRunAt
                      ? new Date(inspectingSource.lastRunAt).toLocaleString(dateFmt)
                      : undefined
                  }
                  mono
                />
                <DetailField
                  label={locale === 'it' ? 'Totale Run' : 'Total Runs'}
                  value={inspectingSource.totalRuns.toLocaleString(dateFmt)}
                  mono
                />
                <DetailField
                  label={t.dashboard.colQuarantine}
                  value={inspectingSource.openQuarantine.toLocaleString(dateFmt)}
                  mono
                  valueClassName={
                    inspectingSource.openQuarantine > 0 ? 'font-semibold text-amber-700 dark:text-amber-400' : ''
                  }
                />
                <DetailField
                  label={locale === 'it' ? 'Ultime righe valide' : 'Last Valid Rows'}
                  value={inspectingSource.lastRowsValid.toLocaleString(dateFmt)}
                  mono
                />
                <DetailField
                  label={locale === 'it' ? 'Ultime in quarantena' : 'Last Quarantined'}
                  value={inspectingSource.lastRowsQuarantined.toLocaleString(dateFmt)}
                  mono
                />
              </DetailGrid>
            </DetailSection>
          </div>
        )}
      </RightDrawer>
    </div>
  );
}
