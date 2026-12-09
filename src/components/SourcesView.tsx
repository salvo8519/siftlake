import { Plus, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import { useEventStream } from '../realtime/EventStreamContext';
import type {
  CollectorSourceRecord,
  DatasetSchemaRecord,
  DemoExecutionSummary,
  DemoLockRecord,
  DemoRunRecord,
  VirtualSourceFile,
} from '../types/collector';
import { formatRunStatus } from '../utils/formatters';
import { SourceDetailDrawer } from './sources/SourceDetailDrawer';
import { SourceFormDrawer } from './sources/SourceFormDrawer';
import { SourceMappingDrawer } from './sources/SourceMappingDrawer';
import { SourcePayloadDrawer } from './sources/SourcePayloadDrawer';
import { SourcesTable, sourceStatusClass } from './sources/SourcesTable';
import { Button, ConfirmModal, FormInput, PageHeader, SectionCard, TablePagination, useToast } from './ui';

interface SourcesPayloadResponse {
  sources: CollectorSourceRecord[];
  files: VirtualSourceFile[];
  runs: DemoRunRecord[];
  locks: DemoLockRecord[];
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
  const [schemas, setSchemas] = useState<DatasetSchemaRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [lastExecutions, setLastExecutions] = useState<DemoExecutionSummary[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [sourceDrawerOpen, setSourceDrawerOpen] = useState(false);
  const [editingSource, setEditingSource] = useState<CollectorSourceRecord | null>(null);
  const [payloadSource, setPayloadSource] = useState<CollectorSourceRecord | null>(null);
  const [mappingSource, setMappingSource] = useState<CollectorSourceRecord | null>(null);
  const [inspectingSource, setInspectingSource] = useState<CollectorSourceRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CollectorSourceRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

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
    setSourceDrawerOpen(true);
  };

  const openEditDrawer = (src: CollectorSourceRecord) => {
    setEditingSource(src);
    setSourceDrawerOpen(true);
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
      pushToast('info', locale === 'it' ? `${src.name}: blocco rilasciato.` : `${src.name}: lock released.`);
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
      pushToast(
        'success',
        `${body.affectedCount ?? sourceIds.length} ${t.bulk.selectedCount} — ${action.toUpperCase()}`,
      );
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
                  <span className={`font-semibold ${sourceStatusClass(ex.status)}`}>
                    {formatRunStatus(ex.status, locale)}
                  </span>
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

        {loading && !data ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : (
          <SourcesTable
            pageSources={pageSources}
            filteredCount={filteredSources.length}
            lockMap={lockMap}
            latestRunBySource={latestRunBySource}
            runningSourceIds={runningSourceIds}
            selectedIds={selectedIds}
            allPageSelected={allPageSelected}
            canBulkSelect={canBulkSelect}
            canRun={canRun}
            canManage={canManage}
            busy={busy}
            onToggleSelectPage={toggleSelectPage}
            onToggleSelectRow={toggleSelectRow}
            onClearSelection={() => setSelectedIds(new Set())}
            onBulkAction={(action) => void handleBulkAction(action)}
            onOpenBulkDelete={() => setBulkDeleteOpen(true)}
            onInspect={setInspectingSource}
            onRunSource={(id) => void handleRunSource(id)}
            onOpenPayload={setPayloadSource}
            onReleaseLock={(src) => void handleReleaseLock(src)}
            onEdit={openEditDrawer}
            onOpenMapping={setMappingSource}
            onToggleEnabled={(src) => void handleToggleEnabled(src)}
            onRequestDelete={setDeleteTarget}
          />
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

      <SourceDetailDrawer
        source={inspectingSource}
        lockMap={lockMap}
        latestRunBySource={latestRunBySource}
        canManage={canManage}
        onClose={() => setInspectingSource(null)}
        onOpenMapping={setMappingSource}
        onEdit={openEditDrawer}
      />

      <SourceFormDrawer
        open={sourceDrawerOpen}
        editingSource={editingSource}
        schemas={schemas}
        onClose={() => setSourceDrawerOpen(false)}
        onSaved={async () => {
          await loadData();
          void refreshSchedulerStatus();
        }}
      />

      <SourcePayloadDrawer
        source={payloadSource}
        files={data?.files ?? []}
        onClose={() => setPayloadSource(null)}
        onSaved={loadData}
      />

      <SourceMappingDrawer source={mappingSource} onClose={() => setMappingSource(null)} />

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
