import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import { useEventStream } from '../../realtime/EventStreamContext';
import type {
  CollectorJobRecord,
  CollectorSourceRecord,
  JobExtractionMode,
  JobMatchPreviewResult,
  JobScheduleConfig,
  ScheduleCalendarRecord,
  SourceFormat,
} from '../../types/collector';
import { formatRunStatus } from '../../utils/formatters';
import { createClientDefaultScheduleConfig, usePagination, useToast } from '../ui';

export function useJobs({ refreshSignal }: { refreshSignal: number }) {
  const { authFetch, hasPermission } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();
  const { refreshSchedulerStatus } = useEventStream();

  const canManage = hasPermission('connections:manage');
  const canRun = hasPermission('pipeline:run');
  const dateFmt = locale === 'it' ? 'it-IT' : 'en-US';

  const [jobs, setJobs] = useState<CollectorJobRecord[]>([]);
  const [calendars, setCalendars] = useState<ScheduleCalendarRecord[]>([]);
  const [sources, setSources] = useState<CollectorSourceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [modeFilter, setModeFilter] = useState<'ALL' | JobExtractionMode>('ALL');

  // Create/Edit Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<CollectorJobRecord | null>(null);
  const [fName, setFName] = useState('');
  const [fDesc, setFDesc] = useState('');
  const [fSourceId, setFSourceId] = useState('');
  const [fCron, setFCron] = useState('0 */6 * * *');
  const [fScheduleConfig, setFScheduleConfig] = useState<JobScheduleConfig>(() =>
    createClientDefaultScheduleConfig('0 */6 * * *'),
  );
  const [fMode, setFMode] = useState<JobExtractionMode>('latest');
  const [fBasePath, setFBasePath] = useState('');
  const [fRecursive, setFRecursive] = useState(true);
  const [fIncludeRegex, setFIncludeRegex] = useState('.*\\.(csv|xlsx|json|jsonl|xml|txt|zip|pdf)$');
  const [fExcludeRegex, setFExcludeRegex] = useState('^(~\\$|\\.|tmp_).*');
  const [fFormats, setFFormats] = useState<SourceFormat[]>(['csv', 'xlsx', 'zip']);
  const [fDelimiter, setFDelimiter] = useState('auto');
  const [fExcelSheet, setFExcelSheet] = useState('');
  const [fSkipRows, setFSkipRows] = useState(0);
  const [fUnpackArchives, setFUnpackArchives] = useState(true);
  const [fRetryMax, setFRetryMax] = useState(3);
  const [fTimeout, setFTimeout] = useState(120);
  const [fEnabled, setFEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Live Regex Preview state
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewResult, setPreviewResult] = useState<JobMatchPreviewResult | null>(null);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<CollectorJobRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Read-only Detail Inspector Drawer
  const [inspectingJob, setInspectingJob] = useState<CollectorJobRecord | null>(null);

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

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs.filter((job) => {
      if (modeFilter !== 'ALL' && job.mode !== modeFilter) return false;
      if (!q) return true;
      const src = sourceMap.get(job.sourceId);
      return (
        job.name.toLowerCase().includes(q) ||
        job.sourceId.toLowerCase().includes(q) ||
        (src?.name.toLowerCase().includes(q) ?? false) ||
        job.includeRegex.toLowerCase().includes(q) ||
        job.cronExpression.toLowerCase().includes(q)
      );
    });
  }, [jobs, search, modeFilter, sourceMap]);

  const pag = usePagination(filteredJobs, 10);

  const openCreateDrawer = () => {
    setEditingJob(null);
    setFName('');
    setFDesc('');
    const defaultSrc = sources[0];
    setFSourceId(defaultSrc?.id ?? '');
    setFCron('0 */6 * * *');
    setFScheduleConfig(createClientDefaultScheduleConfig('0 */6 * * *'));
    setFMode('incremental');
    setFBasePath(defaultSrc?.endpointOrPath ?? '');
    setFRecursive(true);
    setFIncludeRegex('.*\\.(csv|xlsx|json|jsonl|xml|txt|zip|pdf)$');
    setFExcludeRegex('^(~\\$|\\.|tmp_).*');
    setFFormats(defaultSrc ? [defaultSrc.format, 'zip'] : ['csv', 'xlsx', 'zip']);
    setFDelimiter('auto');
    setFExcelSheet('');
    setFSkipRows(0);
    setFUnpackArchives(true);
    setFRetryMax(3);
    setFTimeout(120);
    setFEnabled(true);
    setFormError(null);
    setPreviewResult(null);
    setDrawerOpen(true);
  };

  const openEditDrawer = (job: CollectorJobRecord) => {
    setEditingJob(job);
    setFName(job.name);
    setFDesc(job.description);
    setFSourceId(job.sourceId);
    setFCron(job.cronExpression);
    setFScheduleConfig(job.scheduleConfig ?? createClientDefaultScheduleConfig(job.cronExpression));
    setFMode(job.mode);
    setFBasePath(job.basePath);
    setFRecursive(job.recursive);
    setFIncludeRegex(job.includeRegex);
    setFExcludeRegex(job.excludeRegex);
    setFFormats(job.fileFormats.length > 0 ? job.fileFormats : ['csv']);
    setFDelimiter(job.parserOptions?.delimiter ?? 'auto');
    setFExcelSheet(job.parserOptions?.sheetName ?? '');
    setFSkipRows(job.parserOptions?.skipRows ?? 0);
    setFUnpackArchives(job.parserOptions?.unpackArchives !== false);
    setFRetryMax(job.retryMax);
    setFTimeout(job.timeoutSeconds);
    setFEnabled(job.enabled);
    setFormError(null);
    setPreviewResult(null);
    setDrawerOpen(true);
  };

  const toggleFormat = (fmt: SourceFormat) => {
    setFFormats((prev) => {
      if (prev.includes(fmt)) {
        return prev.length > 1 ? prev.filter((f) => f !== fmt) : prev;
      }
      return [...prev, fmt];
    });
  };

  const handleTestRegexLive = async () => {
    if (!fSourceId) {
      setFormError(locale === 'it' ? 'Seleziona prima una sorgente.' : 'Select a source first.');
      return;
    }
    setPreviewLoading(true);
    setFormError(null);
    try {
      const res = await authFetch('/api/jobs/preview-match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceId: fSourceId,
          basePath: fBasePath,
          recursive: fRecursive,
          includeRegex: fIncludeRegex,
          excludeRegex: fExcludeRegex,
          fileFormats: fFormats,
          unpackArchives: fUnpackArchives,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(body.error ?? `HTTP ${res.status}`);
        return;
      }
      setPreviewResult(body as JobMatchPreviewResult);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleSaveJob = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        name: fName.trim(),
        description: fDesc.trim(),
        sourceId: fSourceId,
        cronExpression: fCron.trim(),
        scheduleConfig: fScheduleConfig,
        basePath: fBasePath.trim(),
        recursive: fRecursive,
        includeRegex: fIncludeRegex.trim(),
        excludeRegex: fExcludeRegex.trim(),
        mode: fMode,
        fileFormats: fFormats,
        parserOptions: {
          delimiter: fDelimiter,
          sheetName: fExcelSheet.trim() || undefined,
          skipRows: Math.max(0, Math.min(100, Number(fSkipRows) || 0)),
          unpackArchives: fUnpackArchives,
        },
        retryMax: fRetryMax,
        timeoutSeconds: fTimeout,
        enabled: fEnabled,
      };
      const url = editingJob ? `/api/jobs/${encodeURIComponent(editingJob.id)}` : '/api/jobs';
      const method = editingJob ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(body.error ?? `HTTP ${res.status}`);
        return;
      }
      setDrawerOpen(false);
      pushToast(
        'success',
        editingJob
          ? locale === 'it'
            ? `Job "${fName}" aggiornato.`
            : `Job "${fName}" updated.`
          : locale === 'it'
            ? `Job "${fName}" creato.`
            : `Job "${fName}" created.`,
      );
      await loadData();
      void refreshSchedulerStatus();
    } finally {
      setSaving(false);
    }
  };

  const handleRunJob = async (job: CollectorJobRecord) => {
    setBusyJobId(job.id);
    try {
      const res = await authFetch(`/api/jobs/${encodeURIComponent(job.id)}/run`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', body.error ?? `HTTP ${res.status}`);
        return;
      }
      const status = body.execution?.status ?? 'OK';
      const matched = typeof body.matchedCount === 'number' ? body.matchedCount : 0;
      pushToast(
        status === 'FAILED' ? 'error' : status === 'PARTIAL' ? 'info' : 'success',
        `${job.name}: ${formatRunStatus(status, locale)} (${matched} ${locale === 'it' ? 'file elaborati' : 'files processed'})`,
      );
      await loadData();
    } finally {
      setBusyJobId(null);
    }
  };

  const handleToggleEnabled = async (job: CollectorJobRecord) => {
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
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/jobs/${encodeURIComponent(deleteTarget.id)}`, { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', body.error ?? `HTTP ${res.status}`);
        return;
      }
      pushToast('success', `${deleteTarget.name} ${locale === 'it' ? 'eliminato' : 'deleted'}.`);
      setDeleteTarget(null);
      await loadData();
      void refreshSchedulerStatus();
    } finally {
      setDeleting(false);
    }
  };

  const modeLabel = (mode: JobExtractionMode) => {
    if (mode === 'latest') return t.jobsView.modeLatest;
    if (mode === 'incremental') return t.jobsView.modeIncremental;
    return t.jobsView.modeAggregate;
  };

  return {
    authFetch,
    hasPermission,
    locale,
    t,
    pushToast,
    refreshSchedulerStatus,
    canManage,
    canRun,
    dateFmt,
    jobs,
    setJobs,
    calendars,
    setCalendars,
    sources,
    setSources,
    loading,
    setLoading,
    busyJobId,
    setBusyJobId,
    search,
    setSearch,
    modeFilter,
    setModeFilter,
    drawerOpen,
    setDrawerOpen,
    editingJob,
    setEditingJob,
    fName,
    setFName,
    fDesc,
    setFDesc,
    fSourceId,
    setFSourceId,
    fCron,
    setFCron,
    fScheduleConfig,
    setFScheduleConfig,
    fMode,
    setFMode,
    fBasePath,
    setFBasePath,
    fRecursive,
    setFRecursive,
    fIncludeRegex,
    setFIncludeRegex,
    fExcludeRegex,
    setFExcludeRegex,
    fFormats,
    setFFormats,
    fDelimiter,
    setFDelimiter,
    fExcelSheet,
    setFExcelSheet,
    fSkipRows,
    setFSkipRows,
    fUnpackArchives,
    setFUnpackArchives,
    fRetryMax,
    setFRetryMax,
    fTimeout,
    setFTimeout,
    fEnabled,
    setFEnabled,
    saving,
    setSaving,
    formError,
    setFormError,
    previewLoading,
    setPreviewLoading,
    previewResult,
    setPreviewResult,
    deleteTarget,
    setDeleteTarget,
    deleting,
    setDeleting,
    inspectingJob,
    setInspectingJob,
    loadData,
    sourceMap,
    filteredJobs,
    pag,
    openCreateDrawer,
    openEditDrawer,
    toggleFormat,
    handleTestRegexLive,
    handleSaveJob,
    handleRunJob,
    handleToggleEnabled,
    handleConfirmDelete,
    modeLabel,
    refreshSignal,
  };
}

export type UseJobsModel = ReturnType<typeof useJobs>;
