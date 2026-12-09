import { ArrowDown, ArrowUp } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type {
  ColumnLineageEdge,
  DatasetSchemaRecord,
  DynamicDatasetRecord,
  PaginatedDynamicDatasetResponse,
} from '../../types/collector';
import { useToast } from '../ui';

export function useDatasets({ refreshSignal }: { refreshSignal: number }) {
  const { authFetch } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();
  const numFmt = locale === 'it' ? 'it-IT' : 'en-US';

  const [schemas, setSchemas] = useState<DatasetSchemaRecord[]>([]);
  const [activeDatasetId, setActiveDatasetId] = useState<string>('');
  const [activeSchema, setActiveSchema] = useState<DatasetSchemaRecord | null>(null);
  const [records, setRecords] = useState<DynamicDatasetRecord[]>([]);
  const [activeTotal, setActiveTotal] = useState(0);

  const [loadingSchemas, setLoadingSchemas] = useState(true);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortCol, setSortCol] = useState<string>('updated_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Column Data Lineage Inspector (Milestone 2)
  const [lineageField, setLineageField] = useState<string | null>(null);
  const [lineageEdges, setLineageEdges] = useState<ColumnLineageEdge[]>([]);
  const [loadingLineage, setLoadingLineage] = useState(false);

  // Read-only Record Detail Inspector Drawer
  const [inspectingRecord, setInspectingRecord] = useState<DynamicDatasetRecord | null>(null);

  const openColumnLineage = async (fieldName?: string) => {
    if (!activeDatasetId) return;
    setLineageField(fieldName ?? '*');
    setLineageEdges([]);
    setLoadingLineage(true);
    try {
      const qs = new URLSearchParams({ datasetId: activeDatasetId });
      if (fieldName) qs.set('fieldName', fieldName);
      const res = await authFetch(`/api/lineage?${qs.toString()}`);
      if (res.ok) {
        const b = (await res.json()) as { edges: ColumnLineageEdge[] };
        setLineageEdges(b.edges ?? []);
      }
    } finally {
      setLoadingLineage(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, activeDatasetId]);

  const loadSchemas = useCallback(async () => {
    setLoadingSchemas(true);
    try {
      const res = await authFetch('/api/schemas');
      if (res.ok) {
        const body = (await res.json()) as { schemas: DatasetSchemaRecord[] };
        const list = body.schemas ?? [];
        setSchemas(list);
        setActiveDatasetId((prev) => {
          if (prev && list.some((s) => s.id === prev)) return prev;
          return list[0]?.id ?? '';
        });
      }
    } finally {
      setLoadingSchemas(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void loadSchemas();
  }, [loadSchemas, refreshSignal]);

  const loadDatasetRecords = useCallback(async () => {
    if (!activeDatasetId) {
      setRecords([]);
      setActiveTotal(0);
      setActiveSchema(null);
      return;
    }
    setLoadingRecords(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        sortBy: sortCol,
        sortDir,
      });
      if (debouncedSearch) params.set('search', debouncedSearch);

      const res = await authFetch(`/api/datasets/${encodeURIComponent(activeDatasetId)}/records?${params.toString()}`);
      if (res.ok) {
        const body = (await res.json()) as PaginatedDynamicDatasetResponse;
        setActiveSchema(body.schema);
        setRecords(body.items ?? []);
        setActiveTotal(body.total ?? 0);
      }
    } finally {
      setLoadingRecords(false);
    }
  }, [authFetch, activeDatasetId, page, pageSize, sortCol, sortDir, debouncedSearch]);

  useEffect(() => {
    void loadDatasetRecords();
  }, [loadDatasetRecords, refreshSignal]);

  const handleSelectDataset = (datasetId: string) => {
    setActiveDatasetId(datasetId);
    setSortCol('updated_at');
    setSortDir('desc');
    setSearchInput('');
    setDebouncedSearch('');
    setPage(1);
  };

  const toggleSort = (col: string) => {
    if (sortCol === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col);
      setSortDir('asc');
    }
    setPage(1);
  };

  const handleExport = async (format: 'csv' | 'json') => {
    if (!activeDatasetId || activeTotal === 0 || exporting) return;
    setExporting(true);
    try {
      const params = new URLSearchParams({ format });
      if (debouncedSearch) params.set('search', debouncedSearch);
      const res = await authFetch(`/api/datasets/${encodeURIComponent(activeDatasetId)}/export?${params.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const stamp = new Date().toISOString().slice(0, 10);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeDatasetId}_${stamp}.${format}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  const renderSortIcon = (col: string) =>
    sortCol === col ? (
      sortDir === 'asc' ? (
        <ArrowUp className="ml-1 inline h-3 w-3" />
      ) : (
        <ArrowDown className="ml-1 inline h-3 w-3" />
      )
    ) : null;

  const hasExtraColumns = records.some((r) => r.extra && Object.keys(r.extra).length > 0);
  const fields = activeSchema?.fields ?? [];

  return {
    authFetch,
    locale,
    t,
    pushToast,
    numFmt,
    schemas,
    setSchemas,
    activeDatasetId,
    setActiveDatasetId,
    activeSchema,
    setActiveSchema,
    records,
    setRecords,
    activeTotal,
    setActiveTotal,
    loadingSchemas,
    setLoadingSchemas,
    loadingRecords,
    setLoadingRecords,
    exporting,
    setExporting,
    searchInput,
    setSearchInput,
    debouncedSearch,
    setDebouncedSearch,
    sortCol,
    setSortCol,
    sortDir,
    setSortDir,
    page,
    setPage,
    pageSize,
    setPageSize,
    lineageField,
    setLineageField,
    lineageEdges,
    setLineageEdges,
    loadingLineage,
    setLoadingLineage,
    inspectingRecord,
    setInspectingRecord,
    openColumnLineage,
    loadSchemas,
    loadDatasetRecords,
    handleSelectDataset,
    toggleSort,
    handleExport,
    renderSortIcon,
    hasExtraColumns,
    fields,
    refreshSignal,
  };
}

export type UseDatasetsModel = ReturnType<typeof useDatasets>;
