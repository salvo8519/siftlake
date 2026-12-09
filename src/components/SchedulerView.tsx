import { Calendar, CalendarClock, Clock, Layers, Pause, Play, Plus, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import { useEventStream } from '../realtime/EventStreamContext';
import type { CollectorJobRecord, CollectorSourceRecord, ScheduleCalendarRecord } from '../types/collector';
import { CalendarEditorDrawer } from './scheduler/CalendarEditorDrawer';
import { CalendarsTab } from './scheduler/CalendarsTab';
import { ScheduleDetailDrawer } from './scheduler/ScheduleDetailDrawer';
import { ScheduledJobsTab } from './scheduler/ScheduledJobsTab';
import { ScheduleEditDrawer } from './scheduler/ScheduleEditDrawer';
import { formatRelativeTime } from './shared/scheduleHelpers';
import { Button, ConfirmModal, PageHeader, StatCard, useToast } from './ui';

type SchedulerSubView = 'schedules' | 'calendars';

export function SchedulerView({ refreshSignal }: { refreshSignal: number }) {
  const { authFetch, hasPermission } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();
  const { schedulerStatus, toggleScheduler, refreshSchedulerStatus } = useEventStream();

  const isIt = locale === 'it';
  const dateFmt = isIt ? 'it-IT' : 'en-US';
  const canManage = hasPermission('connections:manage');
  const canRun = hasPermission('pipeline:run');

  const [subView, setSubView] = useState<SchedulerSubView>('schedules');
  const [jobs, setJobs] = useState<CollectorJobRecord[]>([]);
  const [calendars, setCalendars] = useState<ScheduleCalendarRecord[]>([]);
  const [sources, setSources] = useState<CollectorSourceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [togglingMaster, setTogglingMaster] = useState(false);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'PAUSED'>('ALL');

  const [editingJob, setEditingJob] = useState<CollectorJobRecord | null>(null);
  const [inspectingJob, setInspectingJob] = useState<CollectorJobRecord | null>(null);
  const [calDrawerOpen, setCalDrawerOpen] = useState(false);
  const [editingCal, setEditingCal] = useState<ScheduleCalendarRecord | null>(null);
  const [deleteCalTarget, setDeleteCalTarget] = useState<ScheduleCalendarRecord | null>(null);
  const [deletingCal, setDeletingCal] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [jobsRes, srcRes] = await Promise.all([authFetch('/api/jobs'), authFetch('/api/sources')]);
      if (jobsRes.ok) {
        const body = await jobsRes.json();
        setJobs(Array.isArray(body.jobs) ? (body.jobs as CollectorJobRecord[]) : []);
        setCalendars(Array.isArray(body.calendars) ? (body.calendars as ScheduleCalendarRecord[]) : []);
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

  const calendarMap = useMemo(() => {
    const m = new Map<string, ScheduleCalendarRecord>();
    for (const c of calendars) m.set(c.id, c);
    return m;
  }, [calendars]);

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
        job.cronExpression.toLowerCase().includes(q) ||
        (job.scheduleSummaryIt?.toLowerCase().includes(q) ?? false) ||
        (job.scheduleSummaryEn?.toLowerCase().includes(q) ?? false)
      );
    });

    return [...list].sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      const tA = a.nextRunAt ? new Date(a.nextRunAt).getTime() : Number.MAX_SAFE_INTEGER;
      const tB = b.nextRunAt ? new Date(b.nextRunAt).getTime() : Number.MAX_SAFE_INTEGER;
      return tA - tB;
    });
  }, [jobs, search, statusFilter, sourceMap]);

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

  const openScheduleDrawer = (job: CollectorJobRecord) => {
    setEditingJob(job);
  };

  const handleConfirmDeleteCalendar = async () => {
    if (!deleteCalTarget) return;
    setDeletingCal(true);
    try {
      const res = await authFetch(`/api/calendars/${encodeURIComponent(deleteCalTarget.id)}`, { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', body.error ?? `HTTP ${res.status}`);
        return;
      }
      const unlinked = Number(body.unlinkedJobs || 0);
      pushToast(
        'success',
        isIt
          ? `Calendario '${deleteCalTarget.name}' eliminato${unlinked > 0 ? ` (scollegato da ${unlinked} job)` : ''}.`
          : `Calendar '${deleteCalTarget.name}' deleted${unlinked > 0 ? ` (unlinked from ${unlinked} jobs)` : ''}.`,
      );
      setDeleteCalTarget(null);
      await loadData();
      void refreshSchedulerStatus();
    } finally {
      setDeletingCal(false);
    }
  };

  const engineEnabled = Boolean(schedulerStatus?.enabled);

  return (
    <div className="space-y-5">
      <PageHeader
        title={t.titles.scheduler}
        subtitle={
          isIt
            ? 'Controllo del motore di schedulazione, builder visuale con eccezioni e gestione dei calendari operativi riutilizzabili.'
            : 'Schedule engine control, visual schedule builder with exceptions, and reusable operational calendars.'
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
            {subView === 'calendars' && canManage && (
              <Button
                variant="primary"
                icon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => {
                  setEditingCal(null);
                  setCalDrawerOpen(true);
                }}
              >
                {isIt ? 'Nuovo Calendario' : 'New Calendar'}
              </Button>
            )}
            {subView === 'schedules' && canRun && (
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
          label={isIt ? 'Calendari operativi' : 'Operational Calendars'}
          icon={<Calendar className="h-4 w-4" />}
          value={<span className="font-mono">{calendars.length}</span>}
          subValue={
            isIt
              ? `${calendars.reduce((acc, c) => acc + c.rules.length, 0)} regole di esclusione configurate`
              : `${calendars.reduce((acc, c) => acc + c.rules.length, 0)} exclusion rules configured`
          }
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex rounded-md border border-[#dde3ec] bg-white p-0.5 dark:border-[#293545] dark:bg-[#161d26]"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'schedules'}
            onClick={() => setSubView('schedules')}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              subView === 'schedules'
                ? 'bg-blue-700 text-white dark:bg-blue-600'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <CalendarClock className="h-3.5 w-3.5" />
            <span>{isIt ? 'Pianificazioni Job' : 'Job Schedules'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'calendars'}
            onClick={() => setSubView('calendars')}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              subView === 'calendars'
                ? 'bg-blue-700 text-white dark:bg-blue-600'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            <span>
              {isIt ? 'Calendari Operativi' : 'Operational Calendars'} ({calendars.length})
            </span>
          </button>
        </div>
      </div>

      {subView === 'schedules' ? (
        <ScheduledJobsTab
          jobs={jobs}
          orderedJobs={orderedJobs}
          sourceMap={sourceMap}
          loading={loading}
          engineEnabled={engineEnabled}
          busyJobId={busyJobId}
          canManage={canManage}
          canRun={canRun}
          search={search}
          statusFilter={statusFilter}
          onSearchChange={setSearch}
          onStatusFilterChange={setStatusFilter}
          onInspectJob={setInspectingJob}
          onEditSchedule={openScheduleDrawer}
          onToggleJobSchedule={(job) => void handleToggleJobSchedule(job)}
          onRunJobNow={(job) => void handleRunJobNow(job)}
        />
      ) : (
        <CalendarsTab
          calendars={calendars}
          canManage={canManage}
          onEditCalendar={(cal) => {
            setEditingCal(cal);
            setCalDrawerOpen(true);
          }}
          onDeleteCalendar={setDeleteCalTarget}
        />
      )}

      <ScheduleDetailDrawer
        job={inspectingJob}
        engineEnabled={engineEnabled}
        canManage={canManage}
        sourceMap={sourceMap}
        calendarMap={calendarMap}
        onClose={() => setInspectingJob(null)}
        onEdit={openScheduleDrawer}
      />

      <ScheduleEditDrawer
        job={editingJob}
        calendars={calendars}
        onClose={() => setEditingJob(null)}
        onManageCalendars={() => {
          setEditingJob(null);
          setSubView('calendars');
        }}
        onSaved={async () => {
          await loadData();
          void refreshSchedulerStatus();
        }}
      />

      <CalendarEditorDrawer
        open={calDrawerOpen}
        editingCal={editingCal}
        onClose={() => setCalDrawerOpen(false)}
        onSaved={async () => {
          await loadData();
          void refreshSchedulerStatus();
        }}
      />

      <ConfirmModal
        open={Boolean(deleteCalTarget)}
        title={isIt ? 'Elimina calendario operativo' : 'Delete operational calendar'}
        description={
          deleteCalTarget
            ? isIt
              ? `Confermi l'eliminazione del calendario "${deleteCalTarget.name}"?${
                  (deleteCalTarget.linkedJobsCount ?? 0) > 0
                    ? ` Verrà scollegato automaticamente da ${deleteCalTarget.linkedJobsCount} job.`
                    : ''
                }`
              : `Delete calendar "${deleteCalTarget.name}"?${
                  (deleteCalTarget.linkedJobsCount ?? 0) > 0
                    ? ` It will be automatically unlinked from ${deleteCalTarget.linkedJobsCount} jobs.`
                    : ''
                }`
            : ''
        }
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
        tone="danger"
        busy={deletingCal}
        onConfirm={() => void handleConfirmDeleteCalendar()}
        onClose={() => setDeleteCalTarget(null)}
      />
    </div>
  );
}
