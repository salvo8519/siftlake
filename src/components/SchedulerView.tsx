import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarClock,
  Clock,
  Layers,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import { useEventStream } from '../realtime/EventStreamContext';
import {
  CalendarRule,
  CollectorJobRecord,
  CollectorSourceRecord,
  JobScheduleConfig,
  ScheduleCalendarKind,
  ScheduleCalendarRecord,
} from '../types/collector';
import { formatRunStatus } from '../utils/formatters';
import {
  Button,
  ConfirmModal,
  createClientDefaultScheduleConfig,
  DetailField,
  DetailGrid,
  DetailSection,
  DetailStatus,
  FilterBar,
  formatCalendarKindLabel,
  FormInput,
  FormSelect,
  PageHeader,
  RightDrawer,
  RowActionMenu,
  SCHEDULE_TIMEZONES,
  SectionCard,
  StatCard,
  TablePagination,
  usePagination,
  useToast,
  VisualScheduleBuilder,
} from './ui';

type SchedulerSubView = 'schedules' | 'calendars';

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
const WEEKDAY_SHORT_IT: Record<number, string> = {
  0: 'Dom',
  1: 'Lun',
  2: 'Mar',
  3: 'Mer',
  4: 'Gio',
  5: 'Ven',
  6: 'Sab',
};
const WEEKDAY_SHORT_EN: Record<number, string> = {
  0: 'Sun',
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
};

function buildItalyHolidaysPreset(year: number): CalendarRule[] {
  return [
    { id: `it_ny_${year}`, type: 'date', date: `${year}-01-01`, label: 'Capodanno' },
    { id: `it_ep_${year}`, type: 'date', date: `${year}-01-06`, label: 'Epifania' },
    { id: `it_lib_${year}`, type: 'date', date: `${year}-04-25`, label: 'Festa della Liberazione' },
    { id: `it_lab_${year}`, type: 'date', date: `${year}-05-01`, label: 'Festa dei Lavoratori' },
    { id: `it_rep_${year}`, type: 'date', date: `${year}-06-02`, label: 'Festa della Repubblica' },
    { id: `it_fer_${year}`, type: 'date', date: `${year}-08-15`, label: 'Ferragosto' },
    { id: `it_san_${year}`, type: 'date', date: `${year}-11-01`, label: 'Ognissanti' },
    { id: `it_imm_${year}`, type: 'date', date: `${year}-12-08`, label: 'Immacolata Concezione' },
    { id: `it_xmas_${year}`, type: 'date', date: `${year}-12-25`, label: 'Natale' },
    { id: `it_stef_${year}`, type: 'date', date: `${year}-12-26`, label: 'Santo Stefano' },
  ];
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
  const dayNames = isIt ? WEEKDAY_SHORT_IT : WEEKDAY_SHORT_EN;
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

  // Edit Job Schedule Drawer (Visual Builder + Calendars + Exceptions)
  const [editingJob, setEditingJob] = useState<CollectorJobRecord | null>(null);
  const [fCron, setFCron] = useState('0 */6 * * *');
  const [fScheduleConfig, setFScheduleConfig] = useState<JobScheduleConfig>(() =>
    createClientDefaultScheduleConfig('0 */6 * * *'),
  );
  const [fEnabled, setFEnabled] = useState(true);
  const [savingCron, setSavingCron] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Read-only Schedule Detail Inspector Drawer
  const [inspectingJob, setInspectingJob] = useState<CollectorJobRecord | null>(null);

  // Operational Calendar CRUD Drawer state
  const [calDrawerOpen, setCalDrawerOpen] = useState(false);
  const [editingCal, setEditingCal] = useState<ScheduleCalendarRecord | null>(null);
  const [cName, setCName] = useState('');
  const [cDesc, setCDesc] = useState('');
  const [cKind, setCKind] = useState<ScheduleCalendarKind>('holidays');
  const [cTimezone, setCTimezone] = useState('Europe/Rome');
  const [cRules, setCRules] = useState<CalendarRule[]>([]);
  const [cRuleType, setCRuleType] = useState<CalendarRule['type']>('date');
  const [cRuleDate, setCRuleDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [cRuleStartDate, setCRuleStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [cRuleEndDate, setCRuleEndDate] = useState(() =>
    new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
  );
  const [cRuleWeekdays, setCRuleWeekdays] = useState<number[]>([0, 6]);
  const [cRuleStartTime, setCRuleStartTime] = useState('02:00');
  const [cRuleEndTime, setCRuleEndTime] = useState('04:00');
  const [cRuleReason, setCRuleReason] = useState('');
  const [savingCal, setSavingCal] = useState(false);
  const [calFormError, setCalFormError] = useState<string | null>(null);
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

  const openScheduleDrawer = (job: CollectorJobRecord) => {
    setEditingJob(job);
    setFCron(job.cronExpression);
    setFScheduleConfig(job.scheduleConfig ?? createClientDefaultScheduleConfig(job.cronExpression));
    setFEnabled(job.enabled);
    setFormError(null);
  };

  const handleSaveSchedule = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingJob) return;
    if (!fCron.trim()) {
      setFormError(isIt ? 'Inserisci una pianificazione valida.' : 'Enter a valid schedule.');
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
          scheduleConfig: fScheduleConfig,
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

  // Calendar CRUD handlers
  const openCreateCalendarDrawer = () => {
    setEditingCal(null);
    setCName('');
    setCDesc('');
    setCKind('holidays');
    setCTimezone('Europe/Rome');
    setCRules([]);
    setCRuleReason('');
    setCalFormError(null);
    setCalDrawerOpen(true);
  };

  const openEditCalendarDrawer = (cal: ScheduleCalendarRecord) => {
    setEditingCal(cal);
    setCName(cal.name);
    setCDesc(cal.description);
    setCKind(cal.kind);
    setCTimezone(cal.timezone);
    setCRules(cal.rules);
    setCRuleReason('');
    setCalFormError(null);
    setCalDrawerOpen(true);
  };

  const handleAddCalendarRule = () => {
    const id = `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const label = cRuleReason.trim() || undefined;
    let nextRule: CalendarRule | null = null;
    if (cRuleType === 'date' && cRuleDate) {
      nextRule = { id, type: 'date', date: cRuleDate, label };
    } else if (cRuleType === 'date_range' && cRuleStartDate && cRuleEndDate) {
      nextRule = {
        id,
        type: 'date_range',
        startDate: cRuleStartDate <= cRuleEndDate ? cRuleStartDate : cRuleEndDate,
        endDate: cRuleStartDate <= cRuleEndDate ? cRuleEndDate : cRuleStartDate,
        label,
      };
    } else if (cRuleType === 'weekday_block' && cRuleWeekdays.length > 0) {
      nextRule = { id, type: 'weekday_block', daysOfWeek: [...cRuleWeekdays], label };
    } else if (cRuleType === 'time_window' && cRuleStartTime && cRuleEndTime) {
      nextRule = {
        id,
        type: 'time_window',
        startTime: cRuleStartTime,
        endTime: cRuleEndTime,
        daysOfWeek: cRuleWeekdays.length > 0 ? [...cRuleWeekdays] : undefined,
        label,
      };
    }
    if (!nextRule) return;
    setCRules((prev) => [...prev, nextRule!]);
    setCRuleReason('');
  };

  const handleSaveCalendar = async (e: FormEvent) => {
    e.preventDefault();
    if (!cName.trim()) {
      setCalFormError(isIt ? 'Inserisci il nome del calendario.' : 'Enter a calendar name.');
      return;
    }
    setSavingCal(true);
    setCalFormError(null);
    try {
      const url = editingCal ? `/api/calendars/${encodeURIComponent(editingCal.id)}` : '/api/calendars';
      const method = editingCal ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cName.trim(),
          description: cDesc.trim(),
          kind: cKind,
          timezone: cTimezone,
          rules: cRules,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCalFormError(body.error ?? `HTTP ${res.status}`);
        return;
      }
      pushToast(
        'success',
        editingCal
          ? isIt
            ? `Calendario '${cName.trim()}' aggiornato.`
            : `Calendar '${cName.trim()}' updated.`
          : isIt
            ? `Calendario '${cName.trim()}' creato.`
            : `Calendar '${cName.trim()}' created.`,
      );
      setCalDrawerOpen(false);
      await loadData();
      void refreshSchedulerStatus();
    } finally {
      setSavingCal(false);
    }
  };

  const handleConfirmDeleteCalendar = async () => {
    if (!deleteCalTarget) return;
    setDeletingCal(true);
    try {
      const res = await authFetch(`/api/calendars/${encodeURIComponent(deleteCalTarget.id)}`, {
        method: 'DELETE',
      });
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

  const describeCalendarRule = (rule: CalendarRule): string => {
    if (rule.type === 'date') return `${isIt ? 'Data' : 'Date'} ${rule.date}`;
    if (rule.type === 'date_range') return `${rule.startDate} → ${rule.endDate}`;
    if (rule.type === 'weekday_block') {
      return `${isIt ? 'Giorni' : 'Days'}: ${(rule.daysOfWeek ?? []).map((d) => dayNames[d]).join(', ')}`;
    }
    const days =
      rule.daysOfWeek && rule.daysOfWeek.length > 0
        ? ` (${rule.daysOfWeek.map((d) => dayNames[d]).join(', ')})`
        : '';
    return `Blackout ${rule.startTime}–${rule.endTime}${days}`;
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
                onClick={openCreateCalendarDrawer}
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

      {/* Top Segmented Sub-View Switch */}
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
        <>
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
            title={isIt ? 'Coda pianificazioni' : 'Schedule Queue'}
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
                      <th className="px-4 py-2.5">{isIt ? 'Frequenza & Calendari' : 'Frequency & Calendars'}</th>
                      <th className="px-4 py-2.5">{t.jobsView.colStatus}</th>
                      <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                    {pag.pageItems.map((job) => {
                      const src = sourceMap.get(job.sourceId);
                      const isBusy = busyJobId === job.id;
                      const scheduledActive = engineEnabled && job.enabled;
                      const calCount = job.scheduleConfig?.calendarIds.length ?? 0;
                      const exCount = job.scheduleConfig?.exceptions.length ?? 0;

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
                          <td className="px-4 py-3">
                            <p className="text-[11px] font-medium text-slate-800 dark:text-slate-200">
                              {isIt
                                ? job.scheduleSummaryIt || job.cronExpression
                                : job.scheduleSummaryEn || job.cronExpression}
                            </p>
                            <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                              {job.cronExpression} · {job.scheduleConfig?.timezone ?? 'Europe/Rome'}
                              {calCount > 0 ? ` · ${calCount} ${isIt ? 'cal.' : 'cal.'}` : ''}
                              {exCount > 0 ? ` · ${exCount} ${isIt ? 'ecc.' : 'exc.'}` : ''}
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
                                        id: 'edit-schedule',
                                        label: isIt ? 'Modifica pianificazione' : 'Edit schedule',
                                        icon: <Pencil className="h-3.5 w-3.5" />,
                                        onClick: () => openScheduleDrawer(job),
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
        </>
      ) : (
        /* Operational Calendars Manager Table */
        <SectionCard
          title={isIt ? 'Calendari operativi riutilizzabili' : 'Reusable Operational Calendars'}
          subtitle={
            isIt
              ? 'Definisci festività aziendali, finestre di manutenzione o giorni non operativi da associare a più job.'
              : 'Define company holidays, maintenance windows, or non-working days shared across multiple jobs.'
          }
          noPadding
          overflowHidden
        >
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[#dde3ec] bg-[#eef2f6]/80 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:border-[#293545] dark:bg-[#1e2733]/90 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5">{isIt ? 'Calendario' : 'Calendar'}</th>
                  <th className="px-4 py-2.5">{isIt ? 'Tipologia' : 'Type'}</th>
                  <th className="px-4 py-2.5">{isIt ? 'Fuso orario' : 'Timezone'}</th>
                  <th className="px-4 py-2.5">{isIt ? 'Regole' : 'Rules'}</th>
                  <th className="px-4 py-2.5">{isIt ? 'Job collegati' : 'Linked Jobs'}</th>
                  <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {calendars.map((cal) => (
                  <tr
                    key={cal.id}
                    className="transition-colors hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]"
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{cal.name}</p>
                      <p className="max-w-[300px] truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {cal.description || cal.id}
                      </p>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                      {formatCalendarKindLabel(cal.kind, isIt)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {cal.timezone}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200">
                      {cal.rules.length}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200">
                      {cal.linkedJobsCount ?? 0}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canManage ? (
                        <RowActionMenu
                          ariaLabel={`${t.common.actions} ${cal.name}`}
                          items={[
                            {
                              id: 'edit-cal',
                              label: t.common.edit,
                              icon: <Pencil className="h-3.5 w-3.5" />,
                              onClick: () => openEditCalendarDrawer(cal),
                            },
                            {
                              id: 'delete-cal',
                              label: t.common.delete,
                              icon: <Trash2 className="h-3.5 w-3.5" />,
                              danger: true,
                              dividerBefore: true,
                              onClick: () => setDeleteCalTarget(cal),
                            },
                          ]}
                        />
                      ) : (
                        <span className="text-[11px] text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
                {calendars.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                      {t.common.noData}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {/* Read-only Schedule Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingJob)}
        onClose={() => setInspectingJob(null)}
        title={inspectingJob?.name ?? (isIt ? 'Dettaglio Pianificazione' : 'Schedule Details')}
        subtitle={
          inspectingJob
            ? `${inspectingJob.cronExpression} · ${
                isIt
                  ? inspectingJob.scheduleSummaryIt || inspectingJob.cronExpression
                  : inspectingJob.scheduleSummaryEn || inspectingJob.cronExpression
              }`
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
                    openScheduleDrawer(target);
                  }}
                >
                  {isIt ? 'Modifica pianificazione' : 'Edit Schedule'}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {inspectingJob && (() => {
          const src = sourceMap.get(inspectingJob.sourceId);
          const linkedCals = (inspectingJob.scheduleConfig?.calendarIds ?? [])
            .map((id) => calendarMap.get(id)?.name ?? id);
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
                    label={isIt ? 'Fuso orario' : 'Timezone'}
                    value={inspectingJob.scheduleConfig?.timezone ?? 'Europe/Rome'}
                    mono
                  />
                  <DetailField
                    label={isIt ? 'Frequenza leggibile' : 'Human Schedule'}
                    value={
                      isIt
                        ? inspectingJob.scheduleSummaryIt || inspectingJob.cronExpression
                        : inspectingJob.scheduleSummaryEn || inspectingJob.cronExpression
                    }
                    fullWidth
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
                    label={isIt ? 'Calendari collegati' : 'Linked Calendars'}
                    value={linkedCals.length > 0 ? linkedCals.join(' · ') : '—'}
                    fullWidth
                  />
                  <DetailField
                    label={isIt ? 'Eccezioni locali' : 'Local Exceptions'}
                    value={String(inspectingJob.scheduleConfig?.exceptions.length ?? 0)}
                    mono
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
                </DetailGrid>
              </DetailSection>

              {inspectingJob.upcomingRuns && inspectingJob.upcomingRuns.length > 0 && (
                <DetailSection title={isIt ? 'Prossime 5 esecuzioni stimate' : 'Next 5 Estimated Runs'}>
                  <ul className="space-y-1 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {inspectingJob.upcomingRuns.map((run) => (
                      <li key={run.runAt} className="flex items-center justify-between">
                        <span>{run.localLabel}</span>
                        {run.source === 'extra_exception' && (
                          <span className="font-sans text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            {isIt ? 'Run extra' : 'Extra run'}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </DetailSection>
              )}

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
                    label={t.jobsView.colLastRun}
                    value={
                      inspectingJob.lastRunAt
                        ? `${formatRunStatus(inspectingJob.lastStatus, locale)} · ${new Date(inspectingJob.lastRunAt).toLocaleString(dateFmt)}`
                        : undefined
                    }
                    fullWidth
                  />
                </DetailGrid>
              </DetailSection>
            </div>
          );
        })()}
      </RightDrawer>

      {/* Visual Schedule Edit Drawer */}
      <RightDrawer
        open={Boolean(editingJob)}
        onClose={() => setEditingJob(null)}
        title={isIt ? 'Modifica pianificazione' : 'Edit Schedule'}
        subtitle={editingJob ? `${editingJob.name} (${editingJob.sourceId})` : undefined}
        widthClass="max-w-2xl"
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
        <form id="scheduler-cron-form" onSubmit={(e) => void handleSaveSchedule(e)} className="space-y-4">
          {formError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {formError}
            </div>
          )}

          <VisualScheduleBuilder
            cronExpression={fCron}
            scheduleConfig={fScheduleConfig}
            calendars={calendars}
            onChange={(nextCron, nextCfg) => {
              setFCron(nextCron);
              setFScheduleConfig(nextCfg);
            }}
            onManageCalendars={() => {
              setEditingJob(null);
              setSubView('calendars');
            }}
          />

          <label className="flex items-center gap-2.5 pt-1 text-xs text-slate-700 dark:text-slate-300">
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
        </form>
      </RightDrawer>

      {/* Create / Edit Operational Calendar Drawer */}
      <RightDrawer
        open={calDrawerOpen}
        onClose={() => setCalDrawerOpen(false)}
        title={
          editingCal
            ? isIt
              ? 'Modifica Calendario Operativo'
              : 'Edit Operational Calendar'
            : isIt
              ? 'Nuovo Calendario Operativo'
              : 'New Operational Calendar'
        }
        subtitle={
          isIt
            ? 'Le regole configurate escludono le esecuzioni di tutti i job associati a questo calendario.'
            : 'Configured rules exclude scheduled runs for all jobs linked to this calendar.'
        }
        widthClass="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCalDrawerOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="calendar-crud-form" variant="primary" loading={savingCal}>
              {savingCal ? t.common.saving : t.common.save}
            </Button>
          </>
        }
      >
        <form id="calendar-crud-form" onSubmit={(e) => void handleSaveCalendar(e)} className="space-y-4">
          {calFormError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {calFormError}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {isIt ? 'Nome calendario' : 'Calendar name'}
              </span>
              <FormInput
                type="text"
                required
                value={cName}
                onChange={(e) => setCName(e.target.value)}
                placeholder={isIt ? 'Chiusure Aziendali 2026' : 'Company Closures 2026'}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {isIt ? 'Tipologia' : 'Type'}
              </span>
              <FormSelect value={cKind} onChange={(e) => setCKind(e.target.value as ScheduleCalendarKind)}>
                <option value="holidays">{formatCalendarKindLabel('holidays', isIt)}</option>
                <option value="maintenance">{formatCalendarKindLabel('maintenance', isIt)}</option>
                <option value="business_hours">{formatCalendarKindLabel('business_hours', isIt)}</option>
                <option value="custom">{formatCalendarKindLabel('custom', isIt)}</option>
              </FormSelect>
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {isIt ? 'Descrizione' : 'Description'}
              </span>
              <FormInput
                type="text"
                value={cDesc}
                onChange={(e) => setCDesc(e.target.value)}
                placeholder={isIt ? 'Esclude festivi e fermi programmati' : 'Excludes holidays and planned downtime'}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {isIt ? 'Fuso orario' : 'Timezone'}
              </span>
              <FormSelect value={cTimezone} onChange={(e) => setCTimezone(e.target.value)}>
                {SCHEDULE_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </FormSelect>
            </label>
          </div>

          {/* Rules List + Preset */}
          <div className="rounded-lg border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa] dark:bg-[#0f141a]/70 p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {isIt ? 'Regole di esclusione' : 'Exclusion rules'} ({cRules.length})
              </span>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => {
                  const year = new Date().getFullYear();
                  const preset = buildItalyHolidaysPreset(year);
                  setCRules((prev) => {
                    const existingDates = new Set(
                      prev.filter((r): r is Extract<CalendarRule, { type: 'date' }> => r.type === 'date').map((r) => r.date),
                    );
                    return [
                      ...prev,
                      ...preset.filter((p) => p.type === 'date' && !existingDates.has(p.date)),
                    ];
                  });
                }}
              >
                {isIt ? 'Carica Festività Italia' : 'Load Italy Holidays'}
              </Button>
            </div>

            {cRules.length > 0 && (
              <div className="max-h-48 overflow-y-auto divide-y divide-[#e9eef5] rounded-md border border-[#dde3ec] bg-white dark:divide-[#1e2836] dark:border-[#293545] dark:bg-[#161d26]">
                {cRules.map((rule) => (
                  <div key={rule.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px]">
                    <div className="min-w-0">
                      <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                        {describeCalendarRule(rule)}
                      </span>
                      {rule.label && (
                        <span className="ml-2 text-slate-500 dark:text-slate-400">· {rule.label}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setCRules((prev) => prev.filter((r) => r.id !== rule.id))}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Add Rule Composer */}
            <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] p-2.5 space-y-2">
              <div className="grid gap-2 sm:grid-cols-3">
                <FormSelect
                  value={cRuleType}
                  onChange={(e) => setCRuleType(e.target.value as CalendarRule['type'])}
                >
                  <option value="date">{isIt ? 'Data singola' : 'Single date'}</option>
                  <option value="date_range">{isIt ? 'Intervallo date' : 'Date range'}</option>
                  <option value="weekday_block">{isIt ? 'Giorni settimana' : 'Weekdays'}</option>
                  <option value="time_window">{isIt ? 'Finestra blackout oraria' : 'Blackout window'}</option>
                </FormSelect>

                {cRuleType === 'date' && (
                  <FormInput
                    type="date"
                    value={cRuleDate}
                    onChange={(e) => setCRuleDate(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                )}

                {cRuleType === 'date_range' && (
                  <div className="flex items-center gap-1.5">
                    <FormInput
                      type="date"
                      value={cRuleStartDate}
                      onChange={(e) => setCRuleStartDate(e.target.value)}
                      className="font-mono tabular-nums"
                    />
                    <FormInput
                      type="date"
                      value={cRuleEndDate}
                      onChange={(e) => setCRuleEndDate(e.target.value)}
                      className="font-mono tabular-nums"
                    />
                  </div>
                )}

                {cRuleType === 'time_window' && (
                  <div className="flex items-center gap-1.5">
                    <FormInput
                      type="time"
                      value={cRuleStartTime}
                      onChange={(e) => setCRuleStartTime(e.target.value)}
                      className="font-mono tabular-nums"
                    />
                    <span className="text-[11px] text-slate-400">–</span>
                    <FormInput
                      type="time"
                      value={cRuleEndTime}
                      onChange={(e) => setCRuleEndTime(e.target.value)}
                      className="font-mono tabular-nums"
                    />
                  </div>
                )}

                {cRuleType === 'weekday_block' && (
                  <div className="flex flex-wrap items-center gap-1">
                    {WEEKDAY_ORDER.map((d) => {
                      const active = cRuleWeekdays.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() =>
                            setCRuleWeekdays((prev) =>
                              prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b),
                            )
                          }
                          className={`rounded border px-1.5 py-0.5 text-[10px] ${
                            active
                              ? 'border-blue-600 bg-blue-50 text-blue-800 font-semibold dark:bg-blue-500/15 dark:text-blue-300'
                              : 'border-[#dde3ec] bg-white text-slate-500 dark:border-[#293545] dark:bg-[#0f141a] dark:text-slate-400'
                          }`}
                        >
                          {dayNames[d]}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  <FormInput
                    type="text"
                    value={cRuleReason}
                    onChange={(e) => setCRuleReason(e.target.value)}
                    placeholder={isIt ? 'Motivo (opzionale)' : 'Reason (optional)'}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    icon={<Plus className="h-3 w-3" />}
                    onClick={handleAddCalendarRule}
                  >
                    {isIt ? 'Aggiungi' : 'Add'}
                  </Button>
                </div>
              </div>

              {cRuleType === 'time_window' && (
                <div className="flex flex-wrap items-center gap-1">
                  <span className="mr-1 text-[10px] text-slate-500 dark:text-slate-400">
                    {isIt ? 'Giorni finestra:' : 'Window days:'}
                  </span>
                  {WEEKDAY_ORDER.map((d) => {
                    const active = cRuleWeekdays.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() =>
                          setCRuleWeekdays((prev) =>
                            prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b),
                          )
                        }
                        className={`rounded border px-1.5 py-0.5 text-[10px] ${
                          active
                            ? 'border-amber-500 bg-amber-50 text-amber-800 font-semibold dark:bg-amber-500/15 dark:text-amber-300'
                            : 'border-[#dde3ec] bg-white text-slate-500 dark:border-[#293545] dark:bg-[#0f141a] dark:text-slate-400'
                        }`}
                      >
                        {dayNames[d]}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </form>
      </RightDrawer>

      {/* Delete Calendar Confirmation Modal */}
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
