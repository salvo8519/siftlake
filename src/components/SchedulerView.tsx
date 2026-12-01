import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, Clock, Layers, Pause, Pencil, Play, RefreshCw, Workflow } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import { useEventStream } from '../realtime/EventStreamContext';
import { CollectorJobRecord, CollectorSourceRecord } from '../types/collector';
import { formatRunStatus } from '../utils/formatters';
import {
  Button,
  DetailField,
  DetailGrid,
  DetailSection,
  DetailStatus,
  FilterBar,
  FormInput,
  FormSelect,
  PageHeader,
  RightDrawer,
  RowActionMenu,
  SectionCard,
  StatCard,
  TablePagination,
  usePagination,
  useToast,
} from './ui';

const CRON_PRESETS: Array<{ labelIt: string; labelEn: string; expr: string }> = [
  { labelIt: 'Ogni 15 min', labelEn: 'Every 15 min', expr: '*/15 * * * *' },
  { labelIt: 'Ogni 30 min', labelEn: 'Every 30 min', expr: '*/30 * * * *' },
  { labelIt: 'Ogni ora', labelEn: 'Hourly', expr: '0 * * * *' },
  { labelIt: 'Ogni 6 ore', labelEn: 'Every 6 hours', expr: '0 */6 * * *' },
  { labelIt: 'Giornaliero 02:00', labelEn: 'Daily 02:00', expr: '0 2 * * *' },
  { labelIt: 'Lun-Ven 06:00', labelEn: 'Mon-Fri 06:00', expr: '0 6 * * 1-5' },
];

function describeCron(expr: string, isIt: boolean): string {
  const clean = expr.trim();
  const preset = CRON_PRESETS.find((p) => p.expr === clean);
  if (preset) return isIt ? preset.labelIt : preset.labelEn;
  if (clean.startsWith('*/')) {
    const step = clean.split(' ')[0].slice(2);
    return isIt ? `Ogni ${step} minuti` : `Every ${step} minutes`;
  }
  return isIt ? 'Pianificazione personalizzata' : 'Custom schedule';
}

function formatRelativeTime(isoDate: string | null, isIt: boolean): string {
  if (!isoDate) return '—';
  const diffMs = new Date(isoDate).getTime() - Date.now();
  if (!Number.isFinite(diffMs)) return '—';
  if (diffMs <= 0) return isIt ? 'imminente' : 'due now';
  const totalMin = Math.round(diffMs / 60000);
  if (totalMin < 60) return isIt ? `tra ${totalMin} min` : `in ${totalMin}m`;
  const hours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (hours < 24) {
    return isIt
      ? remMin > 0
        ? `tra ${hours}h ${remMin}m`
        : `tra ${hours}h`
      : remMin > 0
        ? `in ${hours}h ${remMin}m`
        : `in ${hours}h`;
  }
  const days = Math.floor(hours / 24);
  return isIt ? `tra ${days}g` : `in ${days}d`;
}

export function SchedulerView({ refreshSignal }: { refreshSignal: number }) {
  const { authFetch, hasPermission } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();
  const { schedulerStatus, toggleScheduler, refreshSchedulerStatus } = useEventStream();

  const isIt = locale === 'it';
  const dateFmt = isIt ? 'it-IT' : 'en-US';
  const canManage = hasPermission('connections:manage');
  const canRun = hasPermission('pipeline:run');

  const [jobs, setJobs] = useState<CollectorJobRecord[]>([]);
  const [sources, setSources] = useState<CollectorSourceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [togglingMaster, setTogglingMaster] = useState(false);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'PAUSED'>('ALL');

  // Edit Cron Drawer
  const [editingJob, setEditingJob] = useState<CollectorJobRecord | null>(null);
  const [fCron, setFCron] = useState('');
  const [fEnabled, setFEnabled] = useState(true);
  const [savingCron, setSavingCron] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Read-only Detail Inspector Drawer
  const [inspectingJob, setInspectingJob] = useState<CollectorJobRecord | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [jobsRes, srcRes] = await Promise.all([authFetch('/api/jobs'), authFetch('/api/sources')]);
      if (jobsRes.ok) {
        const body = await jobsRes.json();
        setJobs(Array.isArray(body.jobs) ? (body.jobs as CollectorJobRecord[]) : []);
      }
      if (srcRes.ok) {
        const body = await srcRes.json();
        setSources(Array.isArray(body.sources) ? (body.sources as CollectorSourceRecord[]) : []);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshSignal]);

  const sourceMap = useMemo(() => {
    const m = new Map<string, CollectorSourceRecord>();
    for (const s of sources) m.set(s.id, s);
    return m;
  }, [sources]);

  // Sort chronologically by upcoming nextRunAt (active scheduled jobs first)
  const orderedJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = jobs.filter((job) => {
      if (statusFilter === 'ACTIVE' && !job.enabled) return false;
      if (statusFilter === 'PAUSED' && job.enabled) return false;
      if (!q) return true;
      const src = sourceMap.get(job.sourceId);
      return (
        job.name.toLowerCase().includes(q) ||
        job.sourceId.toLowerCase().includes(q) ||
        (src?.name.toLowerCase().includes(q) ?? false) ||
        job.cronExpression.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      const tA = a.nextRunAt ? new Date(a.nextRunAt).getTime() : Number.MAX_SAFE_INTEGER;
      const tB = b.nextRunAt ? new Date(b.nextRunAt).getTime() : Number.MAX_SAFE_INTEGER;
      return tA - tB;
    });
  }, [jobs, search, statusFilter, sourceMap]);

  const pag = usePagination(orderedJobs, 10);

  const activeJobsCount = useMemo(() => jobs.filter((j) => j.enabled).length, [jobs]);
  const nextUpcomingJob = useMemo(
    () =>
      jobs
        .filter((j) => j.enabled && j.nextRunAt)
        .sort((a, b) => new Date(a.nextRunAt!).getTime() - new Date(b.nextRunAt!).getTime())[0] ?? null,
    [jobs],
  );

  const handleToggleMaster = async () => {
    setTogglingMaster(true);
    try {
      const next = await toggleScheduler();
      if (next) {
        pushToast('info', `${t.scheduler.label}: ${next.enabled ? t.scheduler.active : t.scheduler.paused}`);
      }
    } finally {
      setTogglingMaster(false);
    }
  };

  const handleToggleJobSchedule = async (job: CollectorJobRecord) => {
    setBusyJobId(job.id);
    try {
      const res = await authFetch(`/api/jobs/${encodeURIComponent(job.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !job.enabled }),
      });
      if (res.ok) {
        pushToast('info', `${job.name}: ${!job.enabled ? t.common.active : t.common.paused}`);
        await loadData();
        void refreshSchedulerStatus();
      }
    } finally {
      setBusyJobId(null);
    }
  };

  const handleRunJobNow = async (job: CollectorJobRecord) => {
    setBusyJobId(job.id);
    try {
      const res = await authFetch(`/api/jobs/${encodeURIComponent(job.id)}/run`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', body.error ?? `HTTP ${res.status}`);
        return;
      }
      pushToast('success', `${job.name}: ${body.execution?.status ?? 'OK'}`);
      await loadData();
      void refreshSchedulerStatus();
    } finally {
      setBusyJobId(null);
    }
  };

  const openCronDrawer = (job: CollectorJobRecord) => {
    setEditingJob(job);
    setFCron(job.cronExpression);
    setFEnabled(job.enabled);
    setFormError(null);
  };

  const handleSaveCron = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingJob) return;
    if (!fCron.trim()) {
      setFormError(isIt ? 'Inserisci una espressione Cron valida.' : 'Enter a valid Cron expression.');
      return;
    }
    setSavingCron(true);
    setFormError(null);
    try {
      const res = await authFetch(`/api/jobs/${encodeURIComponent(editingJob.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cronExpression: fCron.trim(),
          enabled: fEnabled,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(body.error ?? `HTTP ${res.status}`);
        return;
      }
      pushToast(
        'success',
        isIt
          ? `Pianificazione '${editingJob.name}' aggiornata (${fCron.trim()}).`
          : `Schedule for '${editingJob.name}' updated (${fCron.trim()}).`,
      );
      setEditingJob(null);
      await loadData();
      void refreshSchedulerStatus();
    } finally {
      setSavingCron(false);
    }
  };

  const engineEnabled = Boolean(schedulerStatus?.enabled);

  return (
    <div className="space-y-5">
      <PageHeader
        title={t.titles.scheduler}
        subtitle={
          isIt
            ? 'Controllo del motore Cron globale, coda cronologica delle prossime esecuzioni e gestione delle frequenze.'
            : 'Global Cron engine control, chronological upcoming run queue, and schedule frequency management.'
        }
        actions={
          <>
            <Button
              variant="secondary"
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => {
                void loadData();
                void refreshSchedulerStatus();
              }}
            >
              {t.common.refresh}
            </Button>
            {canRun && (
              <Button
                variant={engineEnabled ? 'secondary' : 'primary'}
                disabled={togglingMaster}
                icon={engineEnabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                onClick={() => void handleToggleMaster()}
              >
                {engineEnabled
                  ? isIt
                    ? 'Metti in pausa motore'
                    : 'Pause engine'
                  : isIt
                    ? 'Riattiva motore'
                    : 'Resume engine'}
              </Button>
            )}
          </>
        }
      />

      {/* Scheduler KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={isIt ? 'Motore Scheduler' : 'Scheduler Engine'}
          icon={<CalendarClock className="h-4 w-4" />}
          tone={engineEnabled ? 'success' : 'warning'}
          value={<span className="font-mono">{engineEnabled ? t.scheduler.active : t.scheduler.paused}</span>}
          subValue={
            engineEnabled
              ? isIt
                ? 'Avvii automatici operativi'
                : 'Automatic triggers active'
              : isIt
                ? 'Avvii automatici sospesi'
                : 'Automatic triggers paused'
          }
        />

        <StatCard
          label={t.scheduler.nextRun}
          icon={<Clock className="h-4 w-4" />}
          value={
            <span className="font-mono">
              {engineEnabled && nextUpcomingJob?.nextRunAt
                ? new Date(nextUpcomingJob.nextRunAt).toLocaleTimeString(dateFmt, {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '—'}
            </span>
          }
          subValue={
            engineEnabled && nextUpcomingJob
              ? `${nextUpcomingJob.name} · ${formatRelativeTime(nextUpcomingJob.nextRunAt, isIt)}`
              : t.scheduler.noScheduled
          }
        />

        <StatCard
          label={isIt ? 'Pianificazioni attive' : 'Active Schedules'}
          icon={<Layers className="h-4 w-4" />}
          value={
            <span className="font-mono">
              {activeJobsCount}
              <span className="text-sm font-normal text-slate-400 dark:text-slate-500"> / {jobs.length}</span>
            </span>
          }
          subValue={`${jobs.length - activeJobsCount} ${isIt ? 'in pausa' : 'paused'}`}
        />

        <StatCard
          label={isIt ? 'Sorgenti coperte' : 'Covered Sources'}
          icon={<Workflow className="h-4 w-4" />}
          value={
            <span className="font-mono">
              {new Set(jobs.filter((j) => j.enabled).map((j) => j.sourceId)).size}
              <span className="text-sm font-normal text-slate-400 dark:text-slate-500"> / {sources.length}</span>
            </span>
          }
          subValue={isIt ? 'con almeno una pianificazione attiva' : 'with at least one active schedule'}
        />
      </div>

      {/* Filters */}
      <FilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder={
          isIt ? 'Cerca job, sorgente o espressione Cron...' : 'Search job, source, or Cron expression...'
        }
        showReset={Boolean(search || statusFilter !== 'ALL')}
        onReset={() => {
          setSearch('');
          setStatusFilter('ALL');
        }}
        countLabel={`${orderedJobs.length} / ${jobs.length}`}
      >
        <FormSelect
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'PAUSED')}
          className="!w-auto min-w-[150px]"
        >
          <option value="ALL">{isIt ? 'Tutti gli stati' : 'All statuses'}</option>
          <option value="ACTIVE">{t.common.active}</option>
          <option value="PAUSED">{t.common.paused}</option>
        </FormSelect>
      </FilterBar>

      {/* Chronological Schedule Queue Table */}
      <SectionCard
        title={isIt ? 'Coda pianificazioni Cron' : 'Cron Schedule Queue'}
        noPadding
        overflowHidden
      >
        {loading && jobs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[#dde3ec] bg-[#eef2f6]/80 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:border-[#293545] dark:bg-[#1e2733]/90 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5">{t.scheduler.colNextRun}</th>
                  <th className="px-4 py-2.5">{t.jobsView.colJob}</th>
                  <th className="px-4 py-2.5">{t.jobsView.colSource}</th>
                  <th className="px-4 py-2.5">{isIt ? 'Frequenza Cron' : 'Cron Frequency'}</th>
                  <th className="px-4 py-2.5">{t.jobsView.colStatus}</th>
                  <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {pag.pageItems.map((job) => {
                  const src = sourceMap.get(job.sourceId);
                  const isBusy = busyJobId === job.id;
                  const scheduledActive = engineEnabled && job.enabled;

                  return (
                    <tr
                      key={job.id}
                      onClick={() => setInspectingJob(job)}
                      className="cursor-pointer transition-colors hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]"
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        {scheduledActive && job.nextRunAt ? (
                          <div>
                            <p className="font-mono text-[11px] font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                              {new Date(job.nextRunAt).toLocaleString(dateFmt, {
                                day: '2-digit',
                                month: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </p>
                            <p className="font-mono text-[10px] text-blue-700 tabular-nums dark:text-blue-400">
                              {formatRelativeTime(job.nextRunAt, isIt)}
                            </p>
                          </div>
                        ) : (
                          <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                            {!engineEnabled
                              ? isIt
                                ? 'Motore in pausa'
                                : 'Engine paused'
                              : isIt
                                ? 'Job in pausa'
                                : 'Job paused'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{job.name}</p>
                        <p className="max-w-[240px] truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {job.description || '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-800 dark:text-slate-200">{src?.name ?? job.sourceId}</p>
                        <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          {job.sourceId}
                          {src ? ` · ${src.connector.toUpperCase()}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <p className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                          {job.cronExpression}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {describeCron(job.cronExpression, isIt)}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] font-semibold">
                        <span
                          className={
                            job.enabled
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }
                        >
                          {job.enabled ? t.common.active : t.common.paused}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <RowActionMenu
                          ariaLabel={`${t.common.actions} ${job.name}`}
                          items={[
                            ...(canManage
                              ? [
                                  {
                                    id: 'edit-cron',
                                    label: isIt ? 'Modifica frequenza Cron' : 'Edit Cron schedule',
                                    icon: <Pencil className="h-3.5 w-3.5" />,
                                    onClick: () => openCronDrawer(job),
                                  },
                                  {
                                    id: 'toggle',
                                    label: job.enabled ? t.jobsView.actionPause : t.jobsView.actionResume,
                                    icon: job.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />,
                                    disabled: isBusy,
                                    onClick: () => void handleToggleJobSchedule(job),
                                  },
                                ]
                              : []),
                            ...(canRun
                              ? [
                                  {
                                    id: 'run-now',
                                    label: t.jobsView.actionRun,
                                    icon: <Play className="h-3.5 w-3.5" />,
                                    dividerBefore: canManage,
                                    disabled: isBusy,
                                    onClick: () => void handleRunJobNow(job),
                                  },
                                ]
                              : []),
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
                {orderedJobs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                      {t.common.noData}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <TablePagination
          totalItems={orderedJobs.length}
          page={pag.page}
          pageSize={pag.pageSize}
          onPageChange={pag.setPage}
          onPageSizeChange={pag.setPageSize}
        />
      </SectionCard>

      {/* Read-only Schedule Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingJob)}
        onClose={() => setInspectingJob(null)}
        title={inspectingJob?.name ?? (isIt ? 'Dettaglio Pianificazione' : 'Schedule Details')}
        subtitle={
          inspectingJob
            ? `${inspectingJob.cronExpression} · ${describeCron(inspectingJob.cronExpression, isIt)}`
            : undefined
        }
        footer={
          inspectingJob ? (
            <div className="flex items-center justify-end gap-2">
              <Button variant="secondary" onClick={() => setInspectingJob(null)}>
                {t.common.close}
              </Button>
              {canManage && (
                <Button
                  variant="primary"
                  icon={<Pencil className="h-3.5 w-3.5" />}
                  onClick={() => {
                    const target = inspectingJob;
                    setInspectingJob(null);
                    openCronDrawer(target);
                  }}
                >
                  {isIt ? 'Modifica Cron' : 'Edit Cron'}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {inspectingJob && (() => {
          const src = sourceMap.get(inspectingJob.sourceId);
          return (
            <div className="space-y-5">
              <DetailSection title={isIt ? 'Pianificazione Temporale' : 'Timing & Frequency'}>
                <DetailGrid>
                  <DetailField
                    label={t.jobsView.fieldCron}
                    value={inspectingJob.cronExpression}
                    mono
                    copyValue={inspectingJob.cronExpression}
                  />
                  <DetailField
                    label={isIt ? 'Frequenza leggibile' : 'Human Schedule'}
                    value={describeCron(inspectingJob.cronExpression, isIt)}
                  />
                  <DetailField
                    label={t.scheduler.colNextRun}
                    value={
                      engineEnabled && inspectingJob.enabled && inspectingJob.nextRunAt
                        ? `${new Date(inspectingJob.nextRunAt).toLocaleString(dateFmt)} (${formatRelativeTime(inspectingJob.nextRunAt, isIt)})`
                        : !engineEnabled
                          ? isIt
                            ? 'Motore globale in pausa'
                            : 'Global engine paused'
                          : isIt
                            ? 'Job in pausa'
                            : 'Job paused'
                    }
                    mono
                    fullWidth
                  />
                  <DetailField
                    label={t.jobsView.colStatus}
                    value={
                      <DetailStatus
                        tone={inspectingJob.enabled ? 'emerald' : 'slate'}
                        label={inspectingJob.enabled ? t.common.active : t.common.paused}
                      />
                    }
                  />
                  <DetailField
                    label={isIt ? 'Motore Scheduler' : 'Scheduler Engine'}
                    value={
                      <DetailStatus
                        tone={engineEnabled ? 'emerald' : 'amber'}
                        label={engineEnabled ? t.common.active : t.common.paused}
                      />
                    }
                  />
                </DetailGrid>
              </DetailSection>

              <DetailSection title={isIt ? 'Job & Sorgente Collegati' : 'Linked Job & Source'} noDivider>
                <DetailGrid>
                  <DetailField label={isIt ? 'ID Job' : 'Job ID'} value={inspectingJob.id} mono copyValue={inspectingJob.id} />
                  <DetailField
                    label={t.jobsView.colMode}
                    value={
                      inspectingJob.mode === 'incremental'
                        ? t.jobsView.modeIncremental
                        : inspectingJob.mode === 'aggregate'
                          ? t.jobsView.modeAggregate
                          : t.jobsView.modeLatest
                    }
                  />
                  <DetailField
                    label={t.jobsView.colSource}
                    value={src ? `${src.name} (${inspectingJob.sourceId})` : inspectingJob.sourceId}
                    fullWidth
                  />
                  <DetailField
                    label={isIt ? 'Tentativi / Timeout' : 'Retries / Timeout'}
                    value={`${inspectingJob.retryMax}x · ${inspectingJob.timeoutSeconds}s`}
                    mono
                  />
                  <DetailField
                    label={t.jobsView.colLastRun}
                    value={
                      inspectingJob.lastRunAt
                        ? `${formatRunStatus(inspectingJob.lastStatus, locale)} · ${new Date(inspectingJob.lastRunAt).toLocaleString(dateFmt)}`
                        : undefined
                    }
                  />
                </DetailGrid>
              </DetailSection>
            </div>
          );
        })()}
      </RightDrawer>

      {/* Focused Cron Schedule Edit Drawer */}
      <RightDrawer
        open={Boolean(editingJob)}
        onClose={() => setEditingJob(null)}
        title={isIt ? 'Modifica pianificazione Cron' : 'Edit Cron Schedule'}
        subtitle={editingJob ? `${editingJob.name} (${editingJob.sourceId})` : undefined}
        widthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditingJob(null)}>
              {t.common.cancel}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="scheduler-cron-form"
              loading={savingCron}
              icon={<CalendarClock className="h-3.5 w-3.5" />}
            >
              {savingCron ? t.common.saving : t.common.save}
            </Button>
          </>
        }
      >
        <form id="scheduler-cron-form" onSubmit={(e) => void handleSaveCron(e)} className="space-y-4">
          <div>
            <label htmlFor="sched-cron-expr" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t.jobsView.fieldCron}
            </label>
            <FormInput
              id="sched-cron-expr"
              value={fCron}
              onChange={(e) => setFCron(e.target.value)}
              placeholder="0 */6 * * *"
              className="mt-1 font-mono"
            />
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {isIt ? 'Formato standard 5 campi: min ora giorno mese giorno-settimana' : 'Standard 5-field format: min hour day month weekday'}
            </p>
          </div>

          <div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {isIt ? 'Preset rapidi' : 'Quick presets'}
            </p>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {CRON_PRESETS.map((preset) => {
                const selected = fCron.trim() === preset.expr;
                return (
                  <button
                    key={preset.expr}
                    type="button"
                    onClick={() => setFCron(preset.expr)}
                    className={`flex items-center justify-between rounded-md border px-2.5 py-2 text-left text-[11px] transition-colors ${
                      selected
                        ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-500 dark:bg-blue-500/15 dark:text-blue-300'
                        : 'border-[#dde3ec] bg-white text-slate-700 hover:bg-slate-50 dark:border-[#293545] dark:bg-[#0f141a] dark:text-slate-300 dark:hover:bg-[#1e2733]'
                    }`}
                  >
                    <span className="font-medium">{isIt ? preset.labelIt : preset.labelEn}</span>
                    <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">{preset.expr}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-center gap-2.5 pt-2 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={fEnabled}
              onChange={(e) => setFEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-700 dark:border-[#293545]"
            />
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              <span>{isIt ? 'Pianificazione attiva per questo job' : 'Schedule active for this job'}</span>
            </span>
          </label>

          {formError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {formError}
            </div>
          )}
        </form>
      </RightDrawer>
    </div>
  );
}
