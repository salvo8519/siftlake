import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type { DemoQuarantineRow, PaginatedQuarantineResponse } from '../../types/collector';
import { useToast } from '../ui';
import type { StatusFilter } from './shared';

export function useQuarantine({ refreshSignal }: { refreshSignal: number }) {
  const { authFetch, hasPermission } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();

  const canRemediate = hasPermission('pipeline:run');
  const dateFmt = locale === 'it' ? 'it-IT' : 'en-US';

  const [items, setItems] = useState<DemoQuarantineRow[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<PaginatedQuarantineResponse['counts']>({
    OPEN: 0,
    RESOLVED: 0,
    IGNORED: 0,
    ALL: 0,
  });
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('OPEN');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Bulk selection (OPEN rows only)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkIgnoreOpen, setBulkIgnoreOpen] = useState(false);
  const [bulkIgnoring, setBulkIgnoring] = useState(false);

  // Remediation RightDrawer (guided fields + optional advanced JSON)
  const [editingRow, setEditingRow] = useState<DemoQuarantineRow | null>(null);
  const [editMode, setEditMode] = useState<'fields' | 'json'>('fields');
  const [fieldEntries, setFieldEntries] = useState<Array<{ key: string; value: string }>>([]);
  const [jsonText, setJsonText] = useState('');
  const [note, setNote] = useState('');
  const [reprocessError, setReprocessError] = useState<string | null>(null);
  const [reprocessing, setReprocessing] = useState(false);

  // Ignore ConfirmModal
  const [ignoreTarget, setIgnoreTarget] = useState<DemoQuarantineRow | null>(null);
  const [ignoring, setIgnoring] = useState(false);

  // Read-only Detail Inspector Drawer
  const [inspectingRow, setInspectingRow] = useState<DemoQuarantineRow | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
    setSelectedIds(new Set());
  }, [statusFilter, debouncedSearch]);

  const loadQuarantine = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        status: statusFilter,
      });
      if (debouncedSearch) qs.set('search', debouncedSearch);

      const res = await authFetch(`/api/quarantine?${qs.toString()}`);
      if (res.ok) {
        const body = (await res.json()) as PaginatedQuarantineResponse;
        const rows = body.items ?? [];
        setItems(rows);
        setTotal(body.total ?? rows.length);
        if (body.counts) setCounts(body.counts);
        const openIds = new Set(rows.filter((r) => r.resolution_status === 'OPEN').map((r) => r.id));
        setSelectedIds((prev) => {
          const next = new Set<number>();
          for (const id of prev) {
            if (openIds.has(id)) next.add(id);
          }
          return next.size === prev.size ? prev : next;
        });
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch, page, pageSize, statusFilter, debouncedSearch]);

  useEffect(() => {
    void loadQuarantine();
  }, [loadQuarantine, refreshSignal]);

  const openPageRows = items.filter((r) => r.resolution_status === 'OPEN');
  const allOpenPageSelected = openPageRows.length > 0 && openPageRows.every((r) => selectedIds.has(r.id));

  const toggleSelectPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allOpenPageSelected) {
        for (const r of openPageRows) next.delete(r.id);
      } else {
        for (const r of openPageRows) next.add(r.id);
      }
      return next;
    });
  };

  const toggleSelectRow = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const entriesToRecord = (entries: Array<{ key: string; value: string }>): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const { key, value } of entries) {
      if (!key.trim()) continue;
      out[key] = value;
    }
    return out;
  };

  const openRemediateDrawer = (row: DemoQuarantineRow) => {
    setEditingRow(row);
    const rawObj =
      row.raw_record && typeof row.raw_record === 'object' && !Array.isArray(row.raw_record)
        ? (row.raw_record as Record<string, unknown>)
        : null;
    if (rawObj && Object.keys(rawObj).length > 0) {
      setFieldEntries(
        Object.entries(rawObj).map(([k, v]) => ({
          key: k,
          value: v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v),
        })),
      );
      setEditMode('fields');
    } else {
      setFieldEntries([]);
      setEditMode('json');
    }
    setJsonText(JSON.stringify(row.raw_record, null, 2));
    setNote(row.resolution_note ?? '');
    setReprocessError(null);
  };

  const switchEditMode = (nextMode: 'fields' | 'json') => {
    if (nextMode === editMode) return;
    setReprocessError(null);
    if (nextMode === 'json') {
      if (fieldEntries.length > 0) {
        setJsonText(JSON.stringify(entriesToRecord(fieldEntries), null, 2));
      }
      setEditMode('json');
    } else {
      try {
        const parsed = JSON.parse(jsonText);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          setFieldEntries(
            Object.entries(parsed as Record<string, unknown>).map(([k, v]) => ({
              key: k,
              value: v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v),
            })),
          );
          setEditMode('fields');
        } else {
          setReprocessError(
            locale === 'it'
              ? 'La vista guidata richiede un oggetto JSON valido.'
              : 'Guided field view requires a valid JSON object.',
          );
        }
      } catch {
        setReprocessError(
          locale === 'it' ? 'JSON non valido. Controlla la sintassi.' : 'Invalid JSON. Please check syntax.',
        );
      }
    }
  };

  const handleReprocess = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingRow) return;
    setReprocessError(null);
    let parsed: unknown;
    if (editMode === 'fields' && fieldEntries.length > 0) {
      parsed = entriesToRecord(fieldEntries);
    } else {
      try {
        parsed = JSON.parse(jsonText);
      } catch {
        setReprocessError(
          locale === 'it' ? 'JSON non valido. Controlla la sintassi.' : 'Invalid JSON. Please check syntax.',
        );
        return;
      }
    }

    setReprocessing(true);
    try {
      const res = await authFetch(`/api/quarantine/${editingRow.id}/reprocess`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ record: parsed, note }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setReprocessError(body.error ?? `HTTP ${res.status}`);
        return;
      }
      setEditingRow(null);
      pushToast(
        'success',
        locale === 'it'
          ? `Record #${editingRow.id} rettificato e inserito in ${body.targetTable}.`
          : `Record #${editingRow.id} remediated and inserted into ${body.targetTable}.`,
      );
      await loadQuarantine();
    } finally {
      setReprocessing(false);
    }
  };

  const handleConfirmIgnore = async (reason?: string) => {
    if (!ignoreTarget) return;
    setIgnoring(true);
    try {
      const res = await authFetch(`/api/quarantine/${ignoreTarget.id}/ignore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: reason ?? '' }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', body.error ?? `HTTP ${res.status}`);
        return;
      }
      setIgnoreTarget(null);
      pushToast(
        'info',
        locale === 'it'
          ? `Record #${ignoreTarget.id} archiviato come ignorato.`
          : `Record #${ignoreTarget.id} marked as ignored.`,
      );
      await loadQuarantine();
    } finally {
      setIgnoring(false);
    }
  };

  const handleConfirmBulkIgnore = async (reason?: string) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkIgnoring(true);
    try {
      const res = await authFetch('/api/quarantine/bulk-ignore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, note: reason ?? '' }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', body.error ?? `HTTP ${res.status}`);
        return;
      }
      setBulkIgnoreOpen(false);
      setSelectedIds(new Set());
      pushToast(
        'info',
        locale === 'it'
          ? `${body.updatedCount ?? ids.length} anomalie archiviate come ignorate.`
          : `${body.updatedCount ?? ids.length} anomalies marked as ignored.`,
      );
      await loadQuarantine();
    } finally {
      setBulkIgnoring(false);
    }
  };

  return {
    authFetch,
    hasPermission,
    locale,
    t,
    pushToast,
    canRemediate,
    dateFmt,
    items,
    setItems,
    total,
    setTotal,
    counts,
    setCounts,
    loading,
    setLoading,
    statusFilter,
    setStatusFilter,
    search,
    setSearch,
    debouncedSearch,
    setDebouncedSearch,
    page,
    setPage,
    pageSize,
    setPageSize,
    selectedIds,
    setSelectedIds,
    bulkIgnoreOpen,
    setBulkIgnoreOpen,
    bulkIgnoring,
    setBulkIgnoring,
    editingRow,
    setEditingRow,
    editMode,
    setEditMode,
    fieldEntries,
    setFieldEntries,
    jsonText,
    setJsonText,
    note,
    setNote,
    reprocessError,
    setReprocessError,
    reprocessing,
    setReprocessing,
    ignoreTarget,
    setIgnoreTarget,
    ignoring,
    setIgnoring,
    inspectingRow,
    setInspectingRow,
    loadQuarantine,
    openPageRows,
    allOpenPageSelected,
    toggleSelectPage,
    toggleSelectRow,
    entriesToRecord,
    openRemediateDrawer,
    switchEditMode,
    handleReprocess,
    handleConfirmIgnore,
    handleConfirmBulkIgnore,
    refreshSignal,
  };
}

export type UseQuarantineModel = ReturnType<typeof useQuarantine>;
