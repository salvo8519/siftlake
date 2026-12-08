import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlaskConical,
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
  CollectorJobRecord,
  CollectorSourceRecord,
  JobExtractionMode,
  JobMatchPreviewResult,
  JobScheduleConfig,
  ScheduleCalendarRecord,
  SourceFormat,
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
  FormInput,
  FormSelect,
  PageHeader,
  RightDrawer,
  RowActionMenu,
  SectionCard,
  TablePagination,
  usePagination,
  useToast,
  VisualScheduleBuilder,
} from './ui';

const ALL_FORMATS: SourceFormat[] = ['csv', 'xlsx', 'json', 'jsonl', 'xml', 'txt', 'zip', 'pdf'];

function statusTone(status: string | null): string {
  if (status === 'SUCCESS') return 'text-emerald-700 dark:text-emerald-400';
  if (status === 'PARTIAL') return 'text-amber-700 dark:text-amber-400';
  if (status === 'FAILED') return 'text-red-700 dark:text-red-400';
  if (status === 'SKIPPED') return 'text-slate-500 dark:text-slate-400';
  return 'text-slate-400 dark:text-slate-500';
}

export function JobsView({ refreshSignal }: { refreshSignal: number }) {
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

  return (
    <div className="space-y-5">
      <PageHeader
        title={t.jobsView.heading}
        subtitle={t.jobsView.subtitle}
        actions={
          <>
            <Button
              variant="secondary"
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void loadData()}
            >
              {t.common.refresh}
            </Button>
            {canManage && (
              <Button
                variant="primary"
                icon={<Plus className="h-3.5 w-3.5" />}
                onClick={openCreateDrawer}
              >
                {t.jobsView.newJobBtn}
              </Button>
            )}
          </>
        }
      />

      <FilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder={t.jobsView.searchPlaceholder}
        showReset={Boolean(search || modeFilter !== 'ALL')}
        onReset={() => {
          setSearch('');
          setModeFilter('ALL');
        }}
        countLabel={`${filteredJobs.length} / ${jobs.length}`}
      >
        <FormSelect
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value as 'ALL' | JobExtractionMode)}
          className="!w-auto min-w-[160px]"
        >
          <option value="ALL">{t.jobsView.allModes}</option>
          <option value="latest">{t.jobsView.modeLatest}</option>
          <option value="incremental">{t.jobsView.modeIncremental}</option>
          <option value="aggregate">{t.jobsView.modeAggregate}</option>
        </FormSelect>
      </FilterBar>

      {/* Jobs Table */}
      <SectionCard noPadding overflowHidden>
        {loading && jobs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5">{t.jobsView.colJob}</th>
                  <th className="px-4 py-2.5">{t.jobsView.colSource}</th>
                  <th className="px-4 py-2.5">{t.jobsView.colMode}</th>
                  <th className="px-4 py-2.5">{t.jobsView.colRegexFormats}</th>
                  <th className="px-4 py-2.5">{locale === 'it' ? 'Pianificazione' : 'Schedule'}</th>
                  <th className="px-4 py-2.5">{t.jobsView.colStatus}</th>
                  <th className="px-4 py-2.5">{t.jobsView.colLastRun}</th>
                  <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {pag.pageItems.map((job) => {
                  const src = sourceMap.get(job.sourceId);
                  const isRunning = busyJobId === job.id;
                  return (
                    <tr
                      key={job.id}
                      onClick={() => setInspectingJob(job)}
                      className="cursor-pointer hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors"
                    >
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{job.name}</p>
                        <p className="max-w-[240px] truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {job.description || job.basePath || '—'}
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
                        <span className="font-mono text-[11px] font-semibold uppercase text-blue-700 dark:text-blue-400">
                          {job.mode}
                        </span>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">{modeLabel(job.mode)}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-[11px] font-medium uppercase text-slate-800 dark:text-slate-200">
                          {job.fileFormats.join(' · ')}
                        </p>
                        <p
                          className="max-w-[180px] truncate text-[10px] text-slate-500 dark:text-slate-400"
                          title={job.includeRegex}
                        >
                          {!job.includeRegex || job.includeRegex === '.*\\.(csv|xlsx|json|jsonl|xml|txt|zip|pdf)$'
                            ? locale === 'it'
                              ? 'Tutti i file supportati'
                              : 'All supported files'
                            : locale === 'it'
                              ? `Filtro: ${job.includeRegex}`
                              : `Filter: ${job.includeRegex}`}
                        </p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-[11px] text-slate-600 dark:text-slate-300">
                        <p className="max-w-[200px] truncate font-medium text-slate-800 dark:text-slate-200">
                          {locale === 'it'
                            ? job.scheduleSummaryIt || job.cronExpression
                            : job.scheduleSummaryEn || job.cronExpression}
                        </p>
                        <p className="font-mono text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
                          {job.cronExpression}
                          {job.scheduleConfig && job.scheduleConfig.calendarIds.length > 0
                            ? ` · ${job.scheduleConfig.calendarIds.length} ${locale === 'it' ? 'cal.' : 'cal.'}`
                            : ''}
                          {job.scheduleConfig && job.scheduleConfig.exceptions.length > 0
                            ? ` · ${job.scheduleConfig.exceptions.length} ${locale === 'it' ? 'ecc.' : 'exc.'}`
                            : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`font-mono text-[11px] font-semibold ${
                            isRunning
                              ? 'text-blue-700 dark:text-blue-400'
                              : job.enabled
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {isRunning ? t.scheduler.runningNow : job.enabled ? t.common.active : t.common.paused}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <p className={`font-mono text-[11px] font-semibold ${statusTone(job.lastStatus)}`}>
                          {job.lastStatus ? formatRunStatus(job.lastStatus, locale) : '—'}
                          {job.lastMatchedCount > 0
                            ? ` (${job.lastMatchedCount} ${locale === 'it' ? 'file' : 'files'})`
                            : ''}
                        </p>
                        <p className="font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                          {job.lastRunAt
                            ? new Date(job.lastRunAt).toLocaleString(dateFmt, {
                                day: '2-digit',
                                month: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <RowActionMenu
                          ariaLabel={`Actions for ${job.name}`}
                          items={[
                            ...(canRun
                              ? [
                                  {
                                    id: 'run',
                                    label: t.jobsView.actionRun,
                                    icon: <Play className="h-3.5 w-3.5" />,
                                    disabled: isRunning,
                                    onClick: () => void handleRunJob(job),
                                  },
                                ]
                              : []),
                            ...(canManage
                              ? [
                                  {
                                    id: 'edit',
                                    label: t.jobsView.actionEdit,
                                    icon: <Pencil className="h-3.5 w-3.5" />,
                                    onClick: () => openEditDrawer(job),
                                  },
                                  {
                                    id: 'toggle',
                                    label: job.enabled ? t.jobsView.actionPause : t.jobsView.actionResume,
                                    icon: job.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />,
                                    onClick: () => void handleToggleEnabled(job),
                                  },
                                  {
                                    id: 'delete',
                                    label: t.jobsView.actionDelete,
                                    icon: <Trash2 className="h-3.5 w-3.5" />,
                                    danger: true,
                                    dividerBefore: true,
                                    onClick: () => setDeleteTarget(job),
                                  },
                                ]
                              : []),
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
                {pag.pageItems.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-xs text-slate-400 dark:text-slate-500">
                      {t.common.noData}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <TablePagination
          page={pag.page}
          pageSize={pag.pageSize}
          totalItems={pag.totalItems}
          totalPages={pag.totalPages}
          onPageChange={pag.setPage}
          onPageSizeChange={pag.setPageSize}
        />
      </SectionCard>

      {/* Read-only Job Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingJob)}
        onClose={() => setInspectingJob(null)}
        title={inspectingJob?.name ?? (locale === 'it' ? 'Dettaglio Job' : 'Job Details')}
        subtitle={
          inspectingJob
            ? `${inspectingJob.sourceId} · ${inspectingJob.mode.toUpperCase()}`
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
                    openEditDrawer(target);
                  }}
                >
                  {t.jobsView.actionEdit}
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
              <DetailSection title={locale === 'it' ? 'Panoramica' : 'Overview'}>
                <DetailGrid>
                  <DetailField label="Job ID" value={inspectingJob.id} mono copyValue={inspectingJob.id} />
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
                    label={t.jobsView.colSource}
                    value={src ? `${src.name} (${inspectingJob.sourceId})` : inspectingJob.sourceId}
                    fullWidth
                  />
                  <DetailField
                    label={locale === 'it' ? 'Descrizione' : 'Description'}
                    value={inspectingJob.description}
                    fullWidth
                  />
                </DetailGrid>
              </DetailSection>

              <DetailSection title={locale === 'it' ? 'Regole di Estrazione & Filtri' : 'Extraction Rules & Filters'}>
                <DetailGrid>
                  <DetailField label={t.jobsView.colMode} value={`${inspectingJob.mode.toUpperCase()} — ${modeLabel(inspectingJob.mode)}`} />
                  <DetailField
                    label={locale === 'it' ? 'Scansione' : 'Scan Scope'}
                    value={
                      inspectingJob.recursive
                        ? locale === 'it'
                          ? 'Ricorsiva (sottocartelle incluse)'
                          : 'Recursive (subfolders included)'
                        : locale === 'it'
                          ? 'Solo cartella root'
                          : 'Root folder only'
                    }
                  />
                  <DetailField
                    label={locale === 'it' ? 'Percorso Base' : 'Base Path'}
                    value={inspectingJob.basePath}
                    mono
                    copyValue={inspectingJob.basePath}
                    fullWidth
                  />
                  <DetailField
                    label={locale === 'it' ? 'Filtro Inclusione' : 'Include Pattern'}
                    value={inspectingJob.includeRegex}
                    mono
                    copyValue={inspectingJob.includeRegex}
                    fullWidth
                  />
                  <DetailField
                    label={locale === 'it' ? 'Filtro Esclusione' : 'Exclude Pattern'}
                    value={inspectingJob.excludeRegex}
                    mono
                    copyValue={inspectingJob.excludeRegex}
                    fullWidth
                  />
                  <DetailField
                    label={locale === 'it' ? 'Formati accettati' : 'Accepted Formats'}
                    value={inspectingJob.fileFormats.map((f) => f.toUpperCase()).join(' · ')}
                    mono
                    fullWidth
                  />
                </DetailGrid>
              </DetailSection>

              <DetailSection title={locale === 'it' ? 'Lettura File, Tentativi & Pianificazione' : 'Parser, Retry & Schedule'} noDivider>
                <DetailGrid>
                  <DetailField
                    label={locale === 'it' ? 'Delimitatore' : 'Delimiter'}
                    value={inspectingJob.parserOptions?.delimiter || (locale === 'it' ? 'automatico' : 'auto')}
                    mono
                  />
                  <DetailField
                    label={locale === 'it' ? 'Foglio Excel' : 'Excel Sheet'}
                    value={inspectingJob.parserOptions?.sheetName || '—'}
                    mono
                  />
                  <DetailField
                    label={locale === 'it' ? 'Righe da saltare' : 'Skip Rows'}
                    value={String(inspectingJob.parserOptions?.skipRows ?? 0)}
                    mono
                  />
                  <DetailField
                    label={locale === 'it' ? 'Estrai Archivi ZIP' : 'Unpack Archives'}
                    value={inspectingJob.parserOptions?.unpackArchives ? (locale === 'it' ? 'Attivo' : 'Enabled') : locale === 'it' ? 'Disattivo' : 'Disabled'}
                  />
                  <DetailField
                    label={locale === 'it' ? 'Tentativi / Timeout' : 'Retry / Timeout'}
                    value={`${inspectingJob.retryMax}x · ${inspectingJob.timeoutSeconds}s`}
                    mono
                  />
                  <DetailField
                    label={locale === 'it' ? 'Pianificazione' : 'Schedule'}
                    value={
                      locale === 'it'
                        ? inspectingJob.scheduleSummaryIt || inspectingJob.cronExpression
                        : inspectingJob.scheduleSummaryEn || inspectingJob.cronExpression
                    }
                    fullWidth
                  />
                  <DetailField
                    label={locale === 'it' ? 'Espressione Cron & Timezone' : 'Cron & Timezone'}
                    value={`${inspectingJob.cronExpression} · ${inspectingJob.scheduleConfig?.timezone ?? 'Europe/Rome'}`}
                    mono
                    copyValue={inspectingJob.cronExpression}
                    fullWidth
                  />
                  {inspectingJob.scheduleConfig && inspectingJob.scheduleConfig.calendarIds.length > 0 && (
                    <DetailField
                      label={locale === 'it' ? 'Calendari operativi' : 'Operational Calendars'}
                      value={inspectingJob.scheduleConfig.calendarIds
                        .map((id) => calendars.find((c) => c.id === id)?.name ?? id)
                        .join(' · ')}
                      fullWidth
                    />
                  )}
                  {inspectingJob.scheduleConfig && inspectingJob.scheduleConfig.exceptions.length > 0 && (
                    <DetailField
                      label={locale === 'it' ? 'Eccezioni locali' : 'Local Exceptions'}
                      value={`${inspectingJob.scheduleConfig.exceptions.length} ${locale === 'it' ? 'regole attive' : 'active rules'}`}
                      fullWidth
                    />
                  )}
                  <DetailField
                    label={t.jobsView.colLastRun}
                    value={
                      inspectingJob.lastRunAt
                        ? `${inspectingJob.lastStatus ? formatRunStatus(inspectingJob.lastStatus, locale) : '—'} · ${new Date(inspectingJob.lastRunAt).toLocaleString(dateFmt)}`
                        : undefined
                    }
                    mono
                    fullWidth
                  />
                </DetailGrid>
              </DetailSection>
            </div>
          );
        })()}
      </RightDrawer>

      {/* Create / Edit Job Drawer */}
      <RightDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editingJob ? t.jobsView.drawerEditTitle : t.jobsView.drawerCreateTitle}
        subtitle={t.jobsView.drawerSubtitle}
        widthClass="max-w-2xl"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="job-crud-form" variant="primary" loading={saving}>
              {saving ? t.common.saving : t.common.save}
            </Button>
          </div>
        }
      >
        <form id="job-crud-form" onSubmit={handleSaveJob} className="space-y-4">
          {formError && (
            <div className="rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {formError}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.jobsView.fieldName}</span>
              <FormInput
                type="text"
                required
                value={fName}
                onChange={(e) => setFName(e.target.value)}
                placeholder={locale === 'it' ? 'Importazione Giornaliera Ordini' : 'Daily Orders Import'}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.jobsView.fieldSource}</span>
              <FormSelect
                required
                value={fSourceId}
                onChange={(e) => setFSourceId(e.target.value)}
              >
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.id} · {s.connector.toUpperCase()})
                  </option>
                ))}
              </FormSelect>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.jobsView.fieldDesc}</span>
            <FormInput
              type="text"
              value={fDesc}
              onChange={(e) => setFDesc(e.target.value)}
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.jobsView.fieldMode}</span>
            <FormSelect
              value={fMode}
              onChange={(e) => setFMode(e.target.value as JobExtractionMode)}
            >
              <option value="latest">{t.jobsView.modeLatest}</option>
              <option value="incremental">{t.jobsView.modeIncremental}</option>
              <option value="aggregate">{t.jobsView.modeAggregate}</option>
            </FormSelect>
          </label>

          {/* Visual Schedule Builder + Operational Calendars & Exceptions */}
          <VisualScheduleBuilder
            cronExpression={fCron}
            scheduleConfig={fScheduleConfig}
            calendars={calendars}
            onChange={(nextCron, nextCfg) => {
              setFCron(nextCron);
              setFScheduleConfig(nextCfg);
            }}
          />

          {/* Folder & Regex Matching */}
          <div className="rounded-lg border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] p-3 space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="sm:col-span-2 block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.jobsView.fieldBasePath}</span>
                <FormInput
                  type="text"
                  value={fBasePath}
                  onChange={(e) => setFBasePath(e.target.value)}
                  placeholder="/incoming/export"
                  className="font-mono"
                />
              </label>
              <div className="flex items-end pb-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={fRecursive}
                    onChange={(e) => setFRecursive(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 dark:border-[#293545] text-blue-700"
                  />
                  <span>{t.jobsView.fieldRecursive}</span>
                </label>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t.jobsView.fieldIncludeRegex}
                </span>
                <FormInput
                  type="text"
                  value={fIncludeRegex}
                  onChange={(e) => setFIncludeRegex(e.target.value)}
                  placeholder="^export_.*\.(csv|xlsx|zip)$"
                  className="font-mono"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t.jobsView.fieldExcludeRegex}
                </span>
                <FormInput
                  type="text"
                  value={fExcludeRegex}
                  onChange={(e) => setFExcludeRegex(e.target.value)}
                  placeholder="^(~\$|\.|tmp_).*"
                  className="font-mono"
                />
              </label>
            </div>

            {/* Allowed Formats */}
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {t.jobsView.fieldFormats}
              </span>
              <div className="flex flex-wrap gap-2">
                {ALL_FORMATS.map((fmt) => {
                  const checked = fFormats.includes(fmt);
                  return (
                    <label
                      key={fmt}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] uppercase transition-colors ${
                        checked
                          ? 'border-blue-600 dark:border-blue-500 bg-blue-50 dark:bg-blue-950/60 font-semibold text-blue-800 dark:text-blue-300'
                          : 'border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#0f141a] text-slate-600 dark:text-slate-300 hover:bg-[#f5f7fa] dark:hover:bg-[#1e2733]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleFormat(fmt)}
                        className="h-3.5 w-3.5 rounded border-slate-300 dark:border-[#293545] text-blue-700"
                      />
                      <span>{fmt}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Live Regex Preview Button + Result Table */}
            <div className="flex items-center justify-between border-t border-[#e9eef5] dark:border-[#1e2836] pt-2.5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {previewResult
                  ? `${t.jobsView.previewSummary}: ${previewResult.summary.totalScanned} / ${previewResult.summary.matchedCount} / ${previewResult.summary.excludedCount}`
                  : locale === 'it'
                    ? 'Verifica quali file vengono inclusi o esclusi dalle regole Regex.'
                    : 'Verify which files are matched or excluded by your Regex rules.'}
              </span>
              <Button
                variant="secondary"
                size="xs"
                loading={previewLoading}
                icon={<FlaskConical className="h-3.5 w-3.5" />}
                onClick={() => void handleTestRegexLive()}
              >
                {previewLoading ? t.jobsView.testingRegexBtn : t.jobsView.testRegexBtn}
              </Button>
            </div>

            {previewResult && (
              <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa] dark:bg-[#0f141a]">
                {!previewResult.ok || previewResult.regexError ? (
                  <p className="p-2.5 font-mono text-[11px] text-red-700 dark:text-red-400">
                    {previewResult.regexError ?? 'Regex validation error'}
                  </p>
                ) : (
                  <div className="max-h-44 overflow-y-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6] dark:bg-[#1e2733] text-[10px] uppercase text-slate-500 dark:text-slate-300">
                        <tr>
                          <th className="px-2.5 py-1.5">File</th>
                          <th className="px-2.5 py-1.5">{locale === 'it' ? 'Formato' : 'Format'}</th>
                          <th className="px-2.5 py-1.5">{locale === 'it' ? 'Esito' : 'Match'}</th>
                          <th className="px-2.5 py-1.5">{locale === 'it' ? 'Dettaglio' : 'Detail'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                        {previewResult.matches.map((c, idx) => (
                          <tr key={`${c.path}-${idx}`}>
                            <td className="px-2.5 py-1.5 font-mono text-slate-800 dark:text-slate-200">{c.filename}</td>
                            <td className="px-2.5 py-1.5 font-mono uppercase text-slate-500 dark:text-slate-400">
                              {c.format}
                            </td>
                            <td
                              className={`px-2.5 py-1.5 font-semibold ${
                                c.status === 'MATCHED'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {c.status === 'MATCHED'
                                ? locale === 'it'
                                  ? 'Incluso'
                                  : 'Matched'
                                : locale === 'it'
                                  ? 'Escluso'
                                  : 'Excluded'}
                            </td>
                            <td className="px-2.5 py-1.5 text-slate-500 dark:text-slate-400">{c.reason}</td>
                          </tr>
                        ))}
                        {previewResult.matches.length === 0 && (
                          <tr>
                            <td colSpan={4} className="px-2.5 py-4 text-center text-slate-400 dark:text-slate-500">
                              {t.common.noData}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Parser Options */}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {t.jobsView.fieldDelimiter}
              </span>
              <FormSelect
                value={fDelimiter}
                onChange={(e) => setFDelimiter(e.target.value)}
              >
                <option value="auto">{locale === 'it' ? 'Automatico' : 'Auto'}</option>
                <option value=",">{locale === 'it' ? 'Virgola (,)' : 'Comma (,)'}</option>
                <option value=";">{locale === 'it' ? 'Punto e virgola (;)' : 'Semicolon (;)'}</option>
                <option value="\t">{locale === 'it' ? 'Tabulazione (\\t)' : 'Tab (\\t)'}</option>
                <option value="|">{locale === 'it' ? 'Barra verticale (|)' : 'Pipe (|)'}</option>
              </FormSelect>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {t.jobsView.fieldExcelSheet}
              </span>
              <FormInput
                type="text"
                value={fExcelSheet}
                onChange={(e) => setFExcelSheet(e.target.value)}
                placeholder="Sheet1"
                className="font-mono"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {t.jobsView.fieldSkipRows}
              </span>
              <FormInput
                type="number"
                min={0}
                max={100}
                value={fSkipRows}
                onChange={(e) => setFSkipRows(Number(e.target.value) || 0)}
                className="font-mono tabular-nums"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {t.jobsView.fieldRetryMax}
              </span>
              <FormInput
                type="number"
                min={0}
                max={10}
                value={fRetryMax}
                onChange={(e) => setFRetryMax(Number(e.target.value) || 0)}
                className="font-mono tabular-nums"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {t.jobsView.fieldTimeout}
              </span>
              <FormInput
                type="number"
                min={5}
                max={3600}
                value={fTimeout}
                onChange={(e) => setFTimeout(Number(e.target.value) || 120)}
                className="font-mono tabular-nums"
              />
            </label>
            <div className="flex flex-col justify-end gap-2 pb-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={fUnpackArchives}
                  onChange={(e) => setFUnpackArchives(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 dark:border-[#293545] text-blue-700"
                />
                <span>{t.jobsView.fieldUnpackArchives}</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={fEnabled}
                  onChange={(e) => setFEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 dark:border-[#293545] text-blue-700"
                />
                <span>{t.jobsView.fieldEnabled}</span>
              </label>
            </div>
          </div>
        </form>
      </RightDrawer>

      {/* Delete Job Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={t.jobsView.deleteConfirmTitle}
        description={`${deleteTarget?.name ?? ''}. ${t.jobsView.deleteConfirmDesc}`}
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
        tone="danger"
        busy={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
