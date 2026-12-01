import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Eye,
  FileCode2,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  Unlock,
  Upload,
  Wand2,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import { useEventStream } from '../realtime/EventStreamContext';
import {
  CollectorSourceRecord,
  ColumnMappingRule,
  ConnectorType,
  DatasetSchemaRecord,
  DemoExecutionSummary,
  DemoLockRecord,
  DemoRunRecord,
  MappingPreviewResult,
  SourceFormat,
  TargetTableType,
  TransformOp,
  VirtualSourceFile,
} from '../types/collector';
import {
  formatBytes,
  formatRecordPreviewSummary,
  formatRunStatus,
  formatTransformLabel,
} from '../utils/formatters';
import {
  Button,
  ConfirmModal,
  DetailField,
  DetailGrid,
  DetailSection,
  DetailStatus,
  FormInput,
  FormSelect,
  FormTextarea,
  PageHeader,
  RightDrawer,
  RowActionMenu,
  SectionCard,
  TablePagination,
  useToast,
} from './ui';

interface SourcesPayloadResponse {
  sources: CollectorSourceRecord[];
  files: VirtualSourceFile[];
  runs: DemoRunRecord[];
  locks: DemoLockRecord[];
}

function statusClass(status: string): string {
  if (status === 'SUCCESS') return 'text-emerald-700 dark:text-emerald-400';
  if (status === 'PARTIAL') return 'text-amber-700 dark:text-amber-400';
  if (status === 'FAILED') return 'text-red-700 dark:text-red-400';
  if (status === 'SKIPPED') return 'text-slate-500 dark:text-slate-400';
  return 'text-slate-400 dark:text-slate-500';
}

export function SourcesView({ refreshSignal }: { refreshSignal: number }) {
  const { authFetch, hasPermission } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();
  const { runningSourceIds, refreshSchedulerStatus } = useEventStream();

  const canManage = hasPermission('connections:manage');
  const canRun = hasPermission('pipeline:run');
  const canBulkSelect = canManage || canRun;

  const [data, setData] = useState<SourcesPayloadResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [lastExecutions, setLastExecutions] = useState<DemoExecutionSummary[]>([]);

  // Bulk selection state (Sources tab)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  // Pagination state per tab
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Create/Edit Source Drawer
  const [sourceDrawerOpen, setSourceDrawerOpen] = useState(false);
  const [editingSource, setEditingSource] = useState<CollectorSourceRecord | null>(null);
  const [fId, setFId] = useState('');
  const [fName, setFName] = useState('');
  const [fDesc, setFDesc] = useState('');
  const [fConnector, setFConnector] = useState<ConnectorType>('sftp');
  const [fFormat, setFFormat] = useState<SourceFormat>('csv');
  const [fTarget, setFTarget] = useState<TargetTableType>('');
  const [fSchedule, setFSchedule] = useState('0 */6 * * *');
  const [fEndpoint, setFEndpoint] = useState('/upload/feed_latest.csv');
  const [fBatchSize, setFBatchSize] = useState(500);
  const [fEnabled, setFEnabled] = useState(true);
  const [fInitialPayload, setFInitialPayload] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [savingSource, setSavingSource] = useState(false);

  // Payload Drawer
  const [payloadSource, setPayloadSource] = useState<CollectorSourceRecord | null>(null);
  const [payloadFilename, setPayloadFilename] = useState('');
  const [payloadContent, setPayloadContent] = useState('');
  const [payloadFileId, setPayloadFileId] = useState<string | undefined>(undefined);
  const [savingPayload, setSavingPayload] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  // Registered schemas for dynamic Target Dataset selection
  const [schemas, setSchemas] = useState<DatasetSchemaRecord[]>([]);

  // Column Mapping Drawer
  const [mappingSource, setMappingSource] = useState<CollectorSourceRecord | null>(null);
  const [mappingSchema, setMappingSchema] = useState<DatasetSchemaRecord | null>(null);
  const [mappingDetectedCols, setMappingDetectedCols] = useState<string[]>([]);
  const [mappingRules, setMappingRules] = useState<ColumnMappingRule[]>([]);
  const [loadingMapping, setLoadingMapping] = useState(false);
  const [savingMapping, setSavingMapping] = useState(false);
  const [mappingPreview, setMappingPreview] = useState<MappingPreviewResult | null>(null);
  const [mappingPreviewFile, setMappingPreviewFile] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  // Delete Confirm Modal
  const [deleteTarget, setDeleteTarget] = useState<CollectorSourceRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Read-only Detail Inspector Drawer
  const [inspectingSource, setInspectingSource] = useState<CollectorSourceRecord | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [srcRes, schemaRes] = await Promise.all([authFetch('/api/sources'), authFetch('/api/schemas')]);
      if (srcRes.ok) {
        setData((await srcRes.json()) as SourcesPayloadResponse);
      }
      if (schemaRes.ok) {
        const sb = (await schemaRes.json()) as { schemas: DatasetSchemaRecord[] };
        setSchemas(sb.schemas ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshSignal]);

  useEffect(() => {
    setPage(1);
    setSelectedIds(new Set());
  }, [search]);

  useEffect(() => {
    if (!data) return;
    const validIds = new Set(data.sources.map((s) => s.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [data]);

  const lockMap = useMemo(() => {
    const m = new Map<string, DemoLockRecord>();
    for (const l of data?.locks ?? []) m.set(l.source_id, l);
    return m;
  }, [data]);

  const latestRunBySource = useMemo(() => {
    const m = new Map<string, DemoRunRecord>();
    for (const r of data?.runs ?? []) {
      if (!m.has(r.source_id)) m.set(r.source_id, r);
    }
    return m;
  }, [data]);

  const filteredSources = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.sources ?? []).filter(
      (s) =>
        !q ||
        s.id.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.endpointOrPath.toLowerCase().includes(q) ||
        s.targetTable.toLowerCase().includes(q),
    );
  }, [data, search]);

  const openCreateDrawer = () => {
    setEditingSource(null);
    setFId('');
    setFName('');
    setFDesc('');
    setFConnector('sftp');
    setFFormat('csv');
    setFTarget(schemas[0]?.id ?? '');
    setFSchedule('0 */6 * * *');
    setFEndpoint('/upload/feed_custom.csv');
    setFBatchSize(500);
    setFEnabled(true);
    setFInitialPayload('');
    setFormError(null);
    setSourceDrawerOpen(true);
  };

  const openEditDrawer = (src: CollectorSourceRecord) => {
    setEditingSource(src);
    setFId(src.id);
    setFName(src.name);
    setFDesc(src.description);
    setFConnector(src.connector);
    setFFormat(src.format);
    setFTarget(src.targetTable);
    setFSchedule(src.schedule);
    setFEndpoint(src.endpointOrPath);
    setFBatchSize(src.batchSize);
    setFEnabled(src.enabled);
    setFInitialPayload('');
    setFormError(null);
    setSourceDrawerOpen(true);
  };

  const openPayloadDrawer = (src: CollectorSourceRecord) => {
    const files = (data?.files ?? []).filter((f) => f.sourceId === src.id);
    const active = files.find((f) => f.active) ?? files[0];
    setPayloadSource(src);
    setPayloadFileId(active?.id);
    setPayloadFilename(active?.filename ?? `${src.id}_latest.${src.format}`);
    setPayloadContent(active?.content ?? '');
  };

  const runMappingPreview = async (src: CollectorSourceRecord, rules: ColumnMappingRule[]) => {
    setLoadingPreview(true);
    try {
      const activeRules = rules
        .filter((r) => r.sourceColumn.trim().length > 0 || (r.transform === 'default' && (r.defaultValue ?? '').trim().length > 0))
        .map((r) => ({
          sourceColumn: r.sourceColumn.trim(),
          targetField: r.targetField,
          transform: r.transform,
          defaultValue: r.defaultValue?.trim() || undefined,
        }));
      const res = await authFetch(`/api/sources/${encodeURIComponent(src.id)}/mapping/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mappings: activeRules }),
      });
      if (res.ok) {
        const b = (await res.json()) as { sampleFileName: string | null; preview: MappingPreviewResult };
        setMappingPreviewFile(b.sampleFileName ?? null);
        setMappingPreview(b.preview);
      }
    } finally {
      setLoadingPreview(false);
    }
  };

  const openMappingDrawer = async (src: CollectorSourceRecord) => {
    setMappingSource(src);
    setMappingSchema(null);
    setMappingDetectedCols([]);
    setMappingRules([]);
    setMappingPreview(null);
    setMappingPreviewFile(null);
    setLoadingMapping(true);
    try {
      const res = await authFetch(`/api/sources/${encodeURIComponent(src.id)}/mapping`);
      if (res.ok) {
        const body = (await res.json()) as {
          schema: DatasetSchemaRecord | null;
          mappings: ColumnMappingRule[];
          detectedSourceColumns: string[];
        };
        setMappingSchema(body.schema);
        setMappingDetectedCols(body.detectedSourceColumns ?? []);
        const existingByTarget = new Map<string, ColumnMappingRule>();
        for (const r of body.mappings ?? []) existingByTarget.set(r.targetField, r);
        const rows: ColumnMappingRule[] = (body.schema?.fields ?? []).map((f) => {
          const ex = existingByTarget.get(f.name);
          return (
            ex ?? {
              sourceColumn: '',
              targetField: f.name,
              transform: 'none',
              defaultValue: '',
            }
          );
        });
        setMappingRules(rows);
        if (body.schema) {
          void runMappingPreview(src, rows);
        }
      }
    } finally {
      setLoadingMapping(false);
    }
  };

  const handleAutoMatchColumns = () => {
    if (!mappingSchema) return;
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    setMappingRules((prev) =>
      prev.map((rule) => {
        if (rule.sourceColumn.trim()) return rule;
        const targetNorm = norm(rule.targetField);
        const match = mappingDetectedCols.find((c) => {
          const cn = norm(c);
          return cn === targetNorm || cn.includes(targetNorm) || targetNorm.includes(cn);
        });
        if (!match) return rule;
        const fieldDef = mappingSchema.fields.find((f) => f.name === rule.targetField);
        const autoTransform: TransformOp =
          fieldDef?.type === 'date'
            ? 'eu_date'
            : fieldDef?.type === 'decimal'
              ? 'eu_decimal'
              : 'trim';
        return { ...rule, sourceColumn: match, transform: rule.transform === 'none' ? autoTransform : rule.transform };
      }),
    );
  };

  const handleSaveMapping = async (e: FormEvent) => {
    e.preventDefault();
    if (!mappingSource) return;
    setSavingMapping(true);
    try {
      const activeRules = mappingRules
        .filter((r) => r.sourceColumn.trim().length > 0 || (r.transform === 'default' && (r.defaultValue ?? '').trim().length > 0))
        .map((r) => ({
          sourceColumn: r.sourceColumn.trim(),
          targetField: r.targetField,
          transform: r.transform,
          defaultValue: r.defaultValue?.trim() || undefined,
        }));
      const res = await authFetch(`/api/sources/${encodeURIComponent(mappingSource.id)}/mapping`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mappings: activeRules }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', body.error ?? `HTTP ${res.status}`);
        return;
      }
      setMappingSource(null);
      pushToast(
        'success',
        locale === 'it'
          ? `Mapping salvato (${activeRules.length} regole) per ${mappingSource.id}.`
          : `Saved ${activeRules.length} column mapping rules for ${mappingSource.id}.`,
      );
    } finally {
      setSavingMapping(false);
    }
  };

  const handleSaveSource = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSource(true);
    setFormError(null);
    try {
      const url = editingSource ? `/api/sources/${encodeURIComponent(editingSource.id)}` : '/api/sources';
      const method = editingSource ? 'PUT' : 'POST';
      const payload = editingSource
        ? {
            name: fName,
            description: fDesc,
            connector: fConnector,
            format: fFormat,
            targetTable: fTarget,
            schedule: fSchedule,
            endpointOrPath: fEndpoint,
            batchSize: fBatchSize,
            enabled: fEnabled,
          }
        : {
            id: fId,
            name: fName,
            description: fDesc,
            connector: fConnector,
            format: fFormat,
            targetTable: fTarget,
            schedule: fSchedule,
            endpointOrPath: fEndpoint,
            batchSize: fBatchSize,
            enabled: fEnabled,
            initialPayload: fInitialPayload.trim() || undefined,
          };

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
      setSourceDrawerOpen(false);
      pushToast('success', editingSource ? `${fName} aggiornata.` : `${fName} creata.`);
      await loadData();
      void refreshSchedulerStatus();
    } finally {
      setSavingSource(false);
    }
  };

  const handleSavePayload = async (e: FormEvent) => {
    e.preventDefault();
    if (!payloadSource) return;
    setSavingPayload(true);
    try {
      const res = await authFetch(`/api/sources/${encodeURIComponent(payloadSource.id)}/files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileId: payloadFileId,
          filename: payloadFilename,
          content: payloadContent,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', body.error ?? `HTTP ${res.status}`);
        return;
      }
      setPayloadSource(null);
      pushToast('success', `Payload '${payloadFilename}' salvato.`);
      await loadData();
    } finally {
      setSavingPayload(false);
    }
  };

  const handleUploadPayload = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const isBinary = ['xlsx', 'xls', 'zip', 'pdf'].includes(ext);
    if (isBinary) {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('File read error'));
        reader.readAsDataURL(file);
      });
      const b64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
      setPayloadFilename(file.name);
      setPayloadContent(`base64:${b64}`);
    } else {
      const content = await file.text();
      setPayloadFilename(file.name);
      setPayloadContent(content);
    }
    setPayloadFileId(undefined);
    ev.target.value = '';
  };

  const handleRunSource = async (sourceId: string) => {
    setBusy(true);
    try {
      const res = await authFetch(`/api/sources/${encodeURIComponent(sourceId)}/run`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', body.error ?? `HTTP ${res.status}`);
        return;
      }
      if (body.execution) setLastExecutions([body.execution]);
      pushToast(
        'success',
        `${sourceId}: ${body.execution?.status ? formatRunStatus(body.execution.status, locale) : 'OK'}`,
      );
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const handleToggleEnabled = async (src: CollectorSourceRecord) => {
    const res = await authFetch(`/api/sources/${encodeURIComponent(src.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !src.enabled }),
    });
    if (res.ok) {
      pushToast('info', `${src.name}: ${!src.enabled ? t.common.active : t.common.paused}`);
      await loadData();
      void refreshSchedulerStatus();
    }
  };

  const handleReleaseLock = async (src: CollectorSourceRecord) => {
    const res = await authFetch(`/api/sources/${encodeURIComponent(src.id)}/lock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'release' }),
    });
    if (res.ok) {
      pushToast(
        'info',
        locale === 'it' ? `${src.name}: blocco rilasciato.` : `${src.name}: lock released.`,
      );
      await loadData();
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/sources/${encodeURIComponent(deleteTarget.id)}`, { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', body.error ?? `HTTP ${res.status}`);
        return;
      }
      pushToast('success', `${deleteTarget.name} eliminata.`);
      setDeleteTarget(null);
      await loadData();
      void refreshSchedulerStatus();
    } finally {
      setDeleting(false);
    }
  };

  const handleBulkAction = async (action: 'run' | 'pause' | 'resume' | 'delete') => {
    const sourceIds = Array.from(selectedIds);
    if (sourceIds.length === 0) return;
    setBusy(true);
    try {
      const res = await authFetch('/api/sources/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, sourceIds }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', body.error ?? `HTTP ${res.status}`);
        return;
      }
      if (action === 'run' && Array.isArray(body.executions)) {
        setLastExecutions(body.executions);
      }
      setBulkDeleteOpen(false);
      setSelectedIds(new Set());
      pushToast('success', `${body.affectedCount ?? sourceIds.length} ${t.bulk.selectedCount} — ${action.toUpperCase()}`);
      await loadData();
      void refreshSchedulerStatus();
    } finally {
      setBusy(false);
    }
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const startIdx = (page - 1) * pageSize;
  const pageSources = filteredSources.slice(startIdx, startIdx + pageSize);
  const allPageSelected = pageSources.length > 0 && pageSources.every((s) => selectedIds.has(s.id));

  const toggleSelectPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const s of pageSources) next.delete(s.id);
      } else {
        for (const s of pageSources) next.add(s.id);
      }
      return next;
    });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t.sources.heading}
        subtitle={t.sources.subtitle}
        actions={
          canManage ? (
            <Button variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={openCreateDrawer}>
              {t.sources.newSourceBtn}
            </Button>
          ) : undefined
        }
      />

      {/* Latest Single-Source Test Execution Banner */}
      {lastExecutions.length > 0 && (
        <SectionCard
          title={t.sources.lastExecTitle}
          actions={
            <button
              type="button"
              onClick={() => setLastExecutions([])}
              className="text-[11px] text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200"
            >
              {t.common.close}
            </button>
          }
        >
          <div className="-my-1 divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
            {lastExecutions.map((ex) => (
              <div key={ex.runId} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-xs">
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{ex.sourceId}</span>
                  <span className={`font-semibold ${statusClass(ex.status)}`}>{formatRunStatus(ex.status, locale)}</span>
                  <span className="text-slate-400 dark:text-slate-500">{ex.runId.slice(0, 8)}</span>
                </div>
                <span className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {ex.stages[ex.stages.length - 1]?.detail ?? ''}
                </span>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {/* Sources Catalog Table */}
      <SectionCard noPadding overflowHidden>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dde3ec] px-4 py-2.5 dark:border-[#293545]">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <span>{t.sources.tabSources}</span>
            <span className="font-mono text-[11px] font-normal text-slate-400 tabular-nums dark:text-slate-500">
              {filteredSources.length} / {data?.sources.length ?? 0}
            </span>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
            <FormInput
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.sources.searchPlaceholder}
              className="pl-8"
            />
          </div>
        </div>

        {/* Contextual Bulk Action Bar */}
        {canBulkSelect && selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200 bg-blue-50/70 px-4 py-2 text-xs dark:border-blue-900/60 dark:bg-blue-950/35">
            <span className="font-semibold text-blue-900 tabular-nums dark:text-blue-200">
              {selectedIds.size} {t.bulk.selectedCount}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {canRun && (
                <Button
                  variant="secondary"
                  size="xs"
                  disabled={busy}
                  icon={<Play className="h-3 w-3 text-blue-700 dark:text-blue-400" />}
                  onClick={() => void handleBulkAction('run')}
                >
                  {t.bulk.runSelected}
                </Button>
              )}
              {canManage && (
                <>
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={busy}
                    icon={<Pause className="h-3 w-3" />}
                    onClick={() => void handleBulkAction('pause')}
                  >
                    {t.bulk.pauseSelected}
                  </Button>
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={busy}
                    icon={<Play className="h-3 w-3" />}
                    onClick={() => void handleBulkAction('resume')}
                  >
                    {t.bulk.resumeSelected}
                  </Button>
                  <Button
                    variant="danger"
                    size="xs"
                    disabled={busy}
                    icon={<Trash2 className="h-3 w-3" />}
                    onClick={() => setBulkDeleteOpen(true)}
                  >
                    {t.bulk.deleteSelected}
                  </Button>
                </>
              )}
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="ml-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              >
                {t.bulk.clearSelection}
              </button>
            </div>
          </div>
        )}

        {loading && !data ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dde3ec] bg-[#eef2f6]/80 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:border-[#293545] dark:bg-[#1e2733]/90 dark:text-slate-300">
                <tr>
                  {canBulkSelect && (
                    <th className="w-9 px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={allPageSelected}
                        onChange={toggleSelectPage}
                        aria-label="Select page sources"
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 dark:border-[#293545]"
                      />
                    </th>
                  )}
                  <th className="px-4 py-2.5">{t.sources.colSource}</th>
                  <th className="px-4 py-2.5">{t.sources.colConnector}</th>
                  <th className="px-4 py-2.5">{t.sources.colTarget}</th>
                  <th className="px-4 py-2.5">{t.sources.colStatus}</th>
                  <th className="px-4 py-2.5">{t.sources.colLastRun}</th>
                  <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {pageSources.map((src) => {
                  const lock = lockMap.get(src.id);
                  const isLocked = Boolean(lock && lock.active && new Date(lock.expires_at).getTime() > Date.now());
                  const lastRun = latestRunBySource.get(src.id);
                  const isRunning = runningSourceIds.has(src.id);
                  const isSelected = selectedIds.has(src.id);

                  return (
                    <tr
                      key={src.id}
                      onClick={() => setInspectingSource(src)}
                      className={
                        isSelected
                          ? 'cursor-pointer bg-blue-50/50 transition-colors hover:bg-blue-50/70 dark:bg-blue-950/30 dark:hover:bg-blue-950/40'
                          : 'cursor-pointer transition-colors hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]'
                      }
                    >
                      {canBulkSelect && (
                        <td className="w-9 px-3 py-3" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectRow(src.id)}
                            aria-label={`Select ${src.name}`}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 dark:border-[#293545]"
                          />
                        </td>
                      )}
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{src.name}</p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{src.id}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-[11px] font-medium text-slate-800 dark:text-slate-200">
                          {src.connector.toUpperCase()} · {src.format.toUpperCase()}
                        </p>
                        <p className="max-w-[240px] truncate font-mono text-[10px] text-slate-400 dark:text-slate-500">
                          {src.endpointOrPath || '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                        {src.targetTable}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] font-semibold">
                        {isRunning ? (
                          <span className="text-blue-700 dark:text-blue-400">{t.scheduler.runningNow}</span>
                        ) : (
                          <span
                            className={
                              src.enabled
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-400 dark:text-slate-500'
                            }
                          >
                            {src.enabled ? t.common.active : t.common.paused}
                          </span>
                        )}
                        {isLocked && (
                          <span className="ml-2 text-amber-700 dark:text-amber-400">· {t.sources.lockedBadge}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px]">
                        {lastRun ? (
                          <div>
                            <span className={`font-semibold ${statusClass(lastRun.status)}`}>
                              {formatRunStatus(lastRun.status, locale)}
                            </span>
                            <span className="ml-1.5 text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
                              {lastRun.rows_valid}/{lastRun.rows_read}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <RowActionMenu
                          ariaLabel={`${t.common.actions} ${src.name}`}
                          items={[
                            ...(canRun
                              ? [
                                  {
                                    id: 'run',
                                    label: t.sources.actionRun,
                                    icon: <Play className="h-3.5 w-3.5" />,
                                    disabled: !src.enabled || busy,
                                    onClick: () => void handleRunSource(src.id),
                                  },
                                  {
                                    id: 'payload',
                                    label: t.sources.actionPayload,
                                    icon: <FileCode2 className="h-3.5 w-3.5" />,
                                    onClick: () => openPayloadDrawer(src),
                                  },
                                  ...(isLocked
                                    ? [
                                        {
                                          id: 'lock',
                                          label: t.sources.actionReleaseLock,
                                          icon: <Unlock className="h-3.5 w-3.5" />,
                                          onClick: () => void handleReleaseLock(src),
                                        },
                                      ]
                                    : []),
                                ]
                              : []),
                            ...(canManage
                              ? [
                                  {
                                    id: 'edit',
                                    label: t.sources.actionEdit,
                                    icon: <Pencil className="h-3.5 w-3.5" />,
                                    dividerBefore: canRun,
                                    onClick: () => openEditDrawer(src),
                                  },
                                  {
                                    id: 'mapping',
                                    label: t.sources.actionMapping,
                                    icon: <ArrowRightLeft className="h-3.5 w-3.5" />,
                                    onClick: () => void openMappingDrawer(src),
                                  },
                                  {
                                    id: 'toggle',
                                    label: src.enabled ? t.sources.actionPause : t.sources.actionResume,
                                    icon: src.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />,
                                    onClick: () => void handleToggleEnabled(src),
                                  },
                                  {
                                    id: 'delete',
                                    label: t.sources.actionDelete,
                                    icon: <Trash2 className="h-3.5 w-3.5" />,
                                    danger: true,
                                    dividerBefore: true,
                                    onClick: () => setDeleteTarget(src),
                                  },
                                ]
                              : []),
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
                {filteredSources.length === 0 && (
                  <tr>
                    <td
                      colSpan={canBulkSelect ? 7 : 6}
                      className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500"
                    >
                      {t.common.noData}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <TablePagination
          totalItems={filteredSources.length}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      </SectionCard>

      {/* Read-only Source Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingSource)}
        onClose={() => setInspectingSource(null)}
        title={inspectingSource?.name ?? (locale === 'it' ? 'Dettaglio Sorgente' : 'Source Details')}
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
              {canManage && (
                <Button
                  variant="secondary"
                  icon={<ArrowRightLeft className="h-3.5 w-3.5" />}
                  onClick={() => {
                    const target = inspectingSource;
                    setInspectingSource(null);
                    void openMappingDrawer(target);
                  }}
                >
                  {t.sources.actionMapping}
                </Button>
              )}
              {canManage && (
                <Button
                  variant="primary"
                  icon={<Pencil className="h-3.5 w-3.5" />}
                  onClick={() => {
                    const target = inspectingSource;
                    setInspectingSource(null);
                    openEditDrawer(target);
                  }}
                >
                  {t.sources.actionEdit}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {inspectingSource && (() => {
          const lock = lockMap.get(inspectingSource.id);
          const isLocked = Boolean(lock && lock.active && new Date(lock.expires_at).getTime() > Date.now());
          const lastRun = latestRunBySource.get(inspectingSource.id);
          const fmt = locale === 'it' ? 'it-IT' : 'en-US';

          return (
            <div className="space-y-5">
              <DetailSection title={locale === 'it' ? 'Identità & Stato' : 'Identity & Status'}>
                <DetailGrid>
                  <DetailField label="Source ID" value={inspectingSource.id} mono copyValue={inspectingSource.id} />
                  <DetailField
                    label={t.sources.colStatus}
                    value={
                      <div className="flex flex-wrap items-center gap-2">
                        <DetailStatus
                          tone={inspectingSource.enabled ? 'emerald' : 'slate'}
                          label={inspectingSource.enabled ? t.common.active : t.common.paused}
                        />
                        {isLocked && <DetailStatus tone="amber" label={t.sources.lockedBadge} />}
                      </div>
                    }
                  />
                  <DetailField
                    label={locale === 'it' ? 'Descrizione' : 'Description'}
                    value={inspectingSource.description}
                    fullWidth
                  />
                </DetailGrid>
              </DetailSection>

              <DetailSection title={locale === 'it' ? 'Connettore & Destinazione' : 'Connector & Target'}>
                <DetailGrid>
                  <DetailField label={locale === 'it' ? 'Connettore' : 'Connector'} value={inspectingSource.connector.toUpperCase()} mono />
                  <DetailField label={locale === 'it' ? 'Formato' : 'Format'} value={inspectingSource.format.toUpperCase()} mono />
                  <DetailField
                    label={locale === 'it' ? 'Endpoint / Percorso' : 'Endpoint / Path'}
                    value={inspectingSource.endpointOrPath}
                    mono
                    copyValue={inspectingSource.endpointOrPath}
                    fullWidth
                  />
                  <DetailField label={t.sources.colTarget} value={inspectingSource.targetTable} mono copyValue={inspectingSource.targetTable} />
                  <DetailField label={locale === 'it' ? 'Chiave Conflitto' : 'Conflict Key'} value={inspectingSource.conflictKey} mono />
                  <DetailField label="Batch Size" value={inspectingSource.batchSize.toLocaleString(fmt)} mono />
                  <DetailField label="Schedule Cron" value={inspectingSource.schedule} mono />
                </DetailGrid>
              </DetailSection>

              <DetailSection title={locale === 'it' ? 'Ultima Esecuzione & Audit' : 'Latest Execution & Audit'} noDivider>
                <DetailGrid>
                  <DetailField
                    label={t.sources.colLastRun}
                    value={
                      lastRun ? (
                        <DetailStatus
                          tone={
                            lastRun.status === 'SUCCESS'
                              ? 'emerald'
                              : lastRun.status === 'PARTIAL'
                                ? 'amber'
                                : lastRun.status === 'FAILED'
                                  ? 'red'
                                  : 'slate'
                          }
                          label={`${formatRunStatus(lastRun.status, locale)} (${lastRun.rows_valid}/${lastRun.rows_read})`}
                        />
                      ) : undefined
                    }
                  />
                  <DetailField
                    label={locale === 'it' ? 'Completato il' : 'Finished At'}
                    value={lastRun?.finished_at ? new Date(lastRun.finished_at).toLocaleString(fmt) : undefined}
                    mono
                  />
                  <DetailField
                    label={locale === 'it' ? 'Creato il' : 'Created At'}
                    value={inspectingSource.createdAt ? new Date(inspectingSource.createdAt).toLocaleString(fmt) : undefined}
                    mono
                  />
                  <DetailField
                    label={locale === 'it' ? 'Aggiornato il' : 'Updated At'}
                    value={inspectingSource.updatedAt ? new Date(inspectingSource.updatedAt).toLocaleString(fmt) : undefined}
                    mono
                  />
                </DetailGrid>
              </DetailSection>
            </div>
          );
        })()}
      </RightDrawer>

      {/* Create / Edit Source RightDrawer */}
      <RightDrawer
        open={sourceDrawerOpen}
        onClose={() => setSourceDrawerOpen(false)}
        title={editingSource ? t.sources.drawerEditTitle : t.sources.drawerCreateTitle}
        subtitle={editingSource ? t.sources.drawerEditSubtitle : t.sources.drawerCreateSubtitle}
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" onClick={() => setSourceDrawerOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="source-crud-form" variant="primary" loading={savingSource}>
              {savingSource ? t.common.saving : t.common.save}
            </Button>
          </div>
        }
      >
        <form id="source-crud-form" onSubmit={handleSaveSource} className="space-y-4">
          {formError && (
            <div className="rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {formError}
            </div>
          )}

          {!editingSource && (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldId}</span>
              <FormInput
                type="text"
                required
                value={fId}
                onChange={(e) => setFId(e.target.value)}
                placeholder="ordini_sftp"
                className="font-mono"
              />
            </label>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldName}</span>
            <FormInput type="text" required value={fName} onChange={(e) => setFName(e.target.value)} />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldDesc}</span>
            <FormInput type="text" value={fDesc} onChange={(e) => setFDesc(e.target.value)} />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldConnector}</span>
              <FormSelect value={fConnector} onChange={(e) => setFConnector(e.target.value as ConnectorType)}>
                <option value="sftp">SFTP</option>
                <option value="http_get">HTTP / REST API</option>
                <option value="local_dir">Local Directory</option>
                <option value="sql_query">External SQL (SELECT)</option>
                <option value="s3_bucket">S3 Bucket Source</option>
                <option value="ftp">FTP / FTPS</option>
                <option value="webhook_push">Webhook Push (/api/v1/ingest)</option>
              </FormSelect>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldFormat}</span>
              <FormSelect value={fFormat} onChange={(e) => setFFormat(e.target.value as SourceFormat)}>
                <option value="csv">CSV</option>
                <option value="xlsx">Excel (.xlsx / .xls)</option>
                <option value="json">JSON</option>
                <option value="jsonl">JSONL / NDJSON</option>
                <option value="xml">XML</option>
                <option value="txt">TXT (Delimited / Key-Value)</option>
                <option value="zip">ZIP Archive (Multi-file)</option>
                <option value="pdf">PDF (Text / Tabular)</option>
              </FormSelect>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldTarget}</span>
            <FormSelect
              value={fTarget}
              onChange={(e) => setFTarget(e.target.value as TargetTableType)}
              className="font-mono"
            >
              {schemas.length > 0 ? (
                schemas.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.id} — {sc.name} (v{sc.version})
                  </option>
                ))
              ) : (
                <option value="">
                  {locale === 'it' ? 'Nessuno schema registrato' : 'No registered schemas'}
                </option>
              )}
              {schemas.length > 0 && !schemas.some((sc) => sc.id === fTarget) && fTarget && (
                <option value={fTarget}>{fTarget}</option>
              )}
            </FormSelect>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldSchedule}</span>
              <FormInput
                type="text"
                required
                value={fSchedule}
                onChange={(e) => setFSchedule(e.target.value)}
                className="font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldBatchSize}</span>
              <FormInput
                type="number"
                min={10}
                max={50000}
                value={fBatchSize}
                onChange={(e) => setFBatchSize(Number(e.target.value))}
                className="font-mono tabular-nums"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldEndpoint}</span>
            <FormInput
              type="text"
              value={fEndpoint}
              onChange={(e) => setFEndpoint(e.target.value)}
              className="font-mono"
            />
          </label>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={fEnabled}
              onChange={(e) => setFEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 dark:border-[#293545] text-blue-700"
            />
            <span>{t.sources.fieldEnabled}</span>
          </label>

          {!editingSource && (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {t.sources.fieldInitialPayload}
              </span>
              <FormTextarea
                rows={5}
                value={fInitialPayload}
                onChange={(e) => setFInitialPayload(e.target.value)}
                className="font-mono text-[11px]"
              />
            </label>
          )}
        </form>
      </RightDrawer>

      {/* Payload Editor RightDrawer */}
      <RightDrawer
        open={Boolean(payloadSource)}
        onClose={() => setPayloadSource(null)}
        title={payloadSource ? `${t.sources.drawerPayloadTitle} · ${payloadSource.id}` : t.sources.drawerPayloadTitle}
        subtitle={t.sources.drawerPayloadSubtitle}
        widthClass="max-w-xl"
        footer={
          <div className="flex items-center justify-between gap-2">
            <div>
              <input
                ref={uploadInputRef}
                type="file"
                accept=".csv,.xlsx,.xls,.json,.jsonl,.ndjson,.xml,.txt,.zip,.pdf"
                onChange={(e) => void handleUploadPayload(e)}
                className="hidden"
              />
              <Button
                variant="secondary"
                icon={<Upload className="h-3.5 w-3.5" />}
                onClick={() => uploadInputRef.current?.click()}
              >
                {t.sources.uploadFileBtn}
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={() => setPayloadSource(null)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" form="payload-edit-form" variant="primary" loading={savingPayload}>
                {savingPayload ? t.common.saving : t.sources.savePayloadBtn}
              </Button>
            </div>
          </div>
        }
      >
        <form id="payload-edit-form" onSubmit={handleSavePayload} className="space-y-4">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.filenameLabel}</span>
            <FormInput
              type="text"
              required
              value={payloadFilename}
              onChange={(e) => setPayloadFilename(e.target.value)}
              className="font-mono"
            />
          </label>
          {payloadContent.startsWith('base64:') ? (
            <div className="rounded-md border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/35 p-4 text-xs text-blue-900 dark:text-blue-200 space-y-1.5">
              <p className="font-semibold">
                {locale === 'it' ? 'File binario caricato' : 'Binary file loaded'}
              </p>
              <p className="font-mono text-[11px] text-blue-800 dark:text-blue-300">
                {payloadFilename} · ~{formatBytes(Math.round(((payloadContent.length - 7) * 3) / 4), locale)}
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                {locale === 'it'
                  ? 'Pronto per essere salvato ed elaborato dal parser universale (Excel, ZIP o PDF). Usa "Importa file" per sostituirlo.'
                  : 'Ready to save and process through the universal parser (Excel, ZIP, or PDF). Use "Import file" to replace.'}
              </p>
            </div>
          ) : (
            <FormTextarea
              rows={16}
              required
              value={payloadContent}
              onChange={(e) => setPayloadContent(e.target.value)}
              className="font-mono text-[11px] leading-relaxed"
            />
          )}
        </form>
      </RightDrawer>

      {/* Column Mapping & Transforms RightDrawer */}
      <RightDrawer
        open={Boolean(mappingSource)}
        onClose={() => setMappingSource(null)}
        title={mappingSource ? `${t.mappingDrawer.title} · ${mappingSource.id}` : t.mappingDrawer.title}
        subtitle={
          mappingSource
            ? `${t.mappingDrawer.subtitle} (${mappingSource.targetTable})`
            : t.mappingDrawer.subtitle
        }
        widthClass="max-w-3xl"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                disabled={!mappingSchema || mappingDetectedCols.length === 0}
                icon={<Wand2 className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />}
                onClick={handleAutoMatchColumns}
              >
                {t.mappingDrawer.autoMatchBtn}
              </Button>
              <Button
                variant="secondary"
                disabled={!mappingSchema || !mappingSource || loadingPreview}
                icon={<Eye className="h-3.5 w-3.5" />}
                onClick={() => mappingSource && void runMappingPreview(mappingSource, mappingRules)}
              >
                {loadingPreview
                  ? locale === 'it'
                    ? 'Anteprima...'
                    : 'Previewing...'
                  : locale === 'it'
                    ? 'Anteprima Live'
                    : 'Live Preview'}
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={() => setMappingSource(null)}>
                {t.common.cancel}
              </Button>
              <Button
                type="submit"
                form="source-mapping-form"
                variant="primary"
                loading={savingMapping}
                disabled={!mappingSchema}
              >
                {savingMapping ? t.common.saving : t.mappingDrawer.saveMappingBtn}
              </Button>
            </div>
          </div>
        }
      >
        {loadingMapping ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : !mappingSchema ? (
          <div className="rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/35 p-4 text-xs text-amber-800 dark:text-amber-300">
            {t.mappingDrawer.noSchemaWarning}
          </div>
        ) : (
          <form id="source-mapping-form" onSubmit={handleSaveMapping} className="space-y-4">
            <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa] dark:bg-[#0f141a] px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
              {mappingDetectedCols.length > 0 ? (
                <>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {t.mappingDrawer.detectedColsLabel}{' '}
                  </span>
                  <span className="font-mono text-slate-700 dark:text-slate-300">{mappingDetectedCols.join(', ')}</span>
                </>
              ) : (
                <span>{t.mappingDrawer.noDetectedCols}</span>
              )}
            </div>

            <datalist id="detected-source-columns-list">
              {mappingDetectedCols.map((col) => (
                <option key={col} value={col} />
              ))}
            </datalist>

            <div className="overflow-x-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733] text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2">{t.mappingDrawer.colTargetField}</th>
                    <th className="px-3 py-2">{t.mappingDrawer.colSourceColumn}</th>
                    <th className="px-3 py-2">{t.mappingDrawer.colTransform}</th>
                    <th className="px-3 py-2">{t.mappingDrawer.colDefaultValue}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                  {mappingRules.map((rule, idx) => {
                    const fieldDef = mappingSchema.fields.find((f) => f.name === rule.targetField);
                    return (
                      <tr key={rule.targetField}>
                        <td className="px-3 py-2">
                          <p className="font-mono text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                            {rule.targetField}
                            {fieldDef?.required && <span className="ml-1 text-red-600 dark:text-red-400">*</span>}
                          </p>
                          <p className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                            {fieldDef?.type ?? 'string'}
                          </p>
                        </td>
                        <td className="px-3 py-2">
                          <FormInput
                            type="text"
                            list="detected-source-columns-list"
                            value={rule.sourceColumn}
                            onChange={(e) =>
                              setMappingRules((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, sourceColumn: e.target.value } : r)),
                              )
                            }
                            placeholder={rule.targetField}
                            className="!px-2 !py-1 font-mono text-[11px]"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <FormSelect
                            value={rule.transform}
                            onChange={(e) =>
                              setMappingRules((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, transform: e.target.value as TransformOp } : r,
                                ),
                              )
                            }
                            className="!px-2 !py-1 text-[11px]"
                          >
                            {(['none', 'trim', 'uppercase', 'lowercase', 'eu_date', 'eu_decimal', 'default'] as TransformOp[]).map(
                              (op) => (
                                <option key={op} value={op}>
                                  {formatTransformLabel(op, locale)}
                                </option>
                              ),
                            )}
                          </FormSelect>
                        </td>
                        <td className="px-3 py-2">
                          <FormInput
                            type="text"
                            value={rule.defaultValue ?? ''}
                            onChange={(e) =>
                              setMappingRules((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, defaultValue: e.target.value } : r)),
                              )
                            }
                            placeholder="—"
                            className="!px-2 !py-1 font-mono text-[11px]"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Live Side-by-Side Row Preview */}
            {mappingPreview && (
              <div className="space-y-2 border-t border-[#dde3ec] dark:border-[#293545] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {locale === 'it'
                      ? 'Anteprima Live Trasformazioni & Contratto'
                      : 'Live Transform & Contract Preview'}
                    {mappingPreviewFile && (
                      <span className="ml-2 font-mono text-[10px] font-normal text-slate-500 dark:text-slate-400">
                        ({mappingPreviewFile})
                      </span>
                    )}
                  </h4>
                  <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                      {locale === 'it' ? 'Valide' : 'Valid'}: {mappingPreview.validCount}
                    </span>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span
                      className={
                        mappingPreview.quarantinedCount > 0
                          ? 'text-amber-700 dark:text-amber-400 font-semibold'
                          : 'text-slate-500 dark:text-slate-400'
                      }
                    >
                      {locale === 'it' ? 'In quarantena' : 'Quarantined'}: {mappingPreview.quarantinedCount}
                    </span>
                    {mappingPreview.driftColumns.length > 0 && (
                      <>
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        <span className="text-blue-700 dark:text-blue-400">
                          {locale === 'it' ? 'Colonne extra' : 'Extra columns'}: {mappingPreview.driftColumns.join(', ')}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                {mappingPreview.rows.length === 0 ? (
                  <p className="text-xs text-slate-400 dark:text-slate-500">
                    {locale === 'it'
                      ? 'Nessuna riga campione disponibile per questa sorgente.'
                      : 'No sample rows available for this source.'}
                  </p>
                ) : (
                  <div className="max-h-56 overflow-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
                    <table className="w-full text-left text-[11px]">
                      <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733] text-[10px] uppercase text-slate-500 dark:text-slate-300">
                        <tr>
                          <th className="px-2.5 py-1.5">#</th>
                          <th className="px-2.5 py-1.5">{locale === 'it' ? 'Origine' : 'Source'}</th>
                          <th className="px-2.5 py-1.5">
                            {locale === 'it' ? 'Trasformato / Validato' : 'Transformed / Validated'}
                          </th>
                          <th className="px-2.5 py-1.5">{locale === 'it' ? 'Esito' : 'Outcome'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                        {mappingPreview.rows.slice(0, 10).map((row) => (
                          <tr key={row.rowIndex}>
                            <td className="px-2.5 py-1.5 font-mono text-slate-400 dark:text-slate-500">{row.rowIndex}</td>
                            <td
                              className="px-2.5 py-1.5 max-w-[210px] truncate text-slate-500 dark:text-slate-400"
                              title={JSON.stringify(row.raw)}
                            >
                              {formatRecordPreviewSummary(row.raw)}
                            </td>
                            <td
                              className="px-2.5 py-1.5 max-w-[230px] truncate text-slate-900 dark:text-slate-100"
                              title={JSON.stringify(row.status === 'valid' ? row.validated : row.mapped)}
                            >
                              {formatRecordPreviewSummary(row.status === 'valid' ? row.validated : row.mapped)}
                            </td>
                            <td className="px-2.5 py-1.5 whitespace-nowrap">
                              {row.status === 'valid' ? (
                                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                  {locale === 'it' ? 'Valida' : 'Valid'}
                                </span>
                              ) : (
                                <span
                                  className="font-semibold text-amber-700 dark:text-amber-400"
                                  title={row.errorDetail ?? ''}
                                >
                                  {row.errorCode ?? (locale === 'it' ? 'Quarantena' : 'Quarantined')}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </form>
        )}
      </RightDrawer>

      {/* Delete Source Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={t.sources.deleteConfirmTitle}
        description={`${deleteTarget?.name ?? ''} (${deleteTarget?.id ?? ''}). ${t.sources.deleteConfirmDesc}`}
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
        tone="danger"
        busy={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onClose={() => setDeleteTarget(null)}
      />

      {/* Bulk Delete Confirmation Modal */}
      <ConfirmModal
        open={bulkDeleteOpen}
        title={t.bulk.deleteConfirmTitle}
        description={`${selectedIds.size} ${t.bulk.selectedCount}. ${t.bulk.deleteConfirmDesc}`}
        confirmLabel={t.bulk.deleteSelected}
        cancelLabel={t.common.cancel}
        tone="danger"
        busy={busy}
        onConfirm={() => void handleBulkAction('delete')}
        onClose={() => setBulkDeleteOpen(false)}
      />
    </div>
  );
}
