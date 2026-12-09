import { ArrowDown, ArrowUp, Download, GitBranch, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import type {
  ColumnLineageEdge,
  DatasetSchemaRecord,
  DynamicDatasetRecord,
  PaginatedDynamicDatasetResponse,
  SchemaFieldDef,
} from '../types/collector';
import { formatDriftPolicyShort, formatTransformLabel } from '../utils/formatters';
import {
  Button,
  DetailCodeBlock,
  DetailField,
  DetailGrid,
  DetailSection,
  FormInput,
  PageHeader,
  RightDrawer,
  SectionCard,
  TablePagination,
  useToast,
} from './ui';

function formatFieldValue(value: unknown, field: SchemaFieldDef, numFmt: string, isIt: boolean): string {
  if (value === null || value === undefined || value === '') return '—';
  if (field.type === 'integer') {
    const n = Number(value);
    return Number.isFinite(n) ? n.toLocaleString(numFmt, { maximumFractionDigits: 0 }) : String(value);
  }
  if (field.type === 'decimal') {
    const n = Number(value);
    return Number.isFinite(n) ? n.toLocaleString(numFmt, { maximumFractionDigits: 2 }) : String(value);
  }
  if (field.type === 'boolean') {
    const truthy = value === true || value === 'true';
    return isIt ? (truthy ? 'Sì' : 'No') : truthy ? 'Yes' : 'No';
  }
  if (field.type === 'timestamp') {
    const d = new Date(String(value));
    return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString(numFmt);
  }
  return String(value);
}

export function DatasetsView({ refreshSignal }: { refreshSignal: number }) {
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

  return (
    <div className="space-y-4">
      <PageHeader
        title={t.datasets.heading}
        subtitle={t.datasets.subtitle}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={!activeDatasetId}
              icon={<GitBranch className="h-3.5 w-3.5" />}
              onClick={() => void openColumnLineage()}
            >
              {locale === 'it' ? 'Tracciabilità Colonne' : 'Column Lineage'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={activeTotal === 0 || exporting}
              icon={<Download className="h-3.5 w-3.5" />}
              onClick={() => void handleExport('csv')}
            >
              {t.common.exportCsv}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={activeTotal === 0 || exporting}
              icon={<Download className="h-3.5 w-3.5" />}
              onClick={() => void handleExport('json')}
            >
              {t.common.exportJson}
            </Button>
          </>
        }
      />

      <SectionCard noPadding overflowHidden>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dde3ec] dark:border-[#293545] px-4">
          <div className="flex items-center gap-1 overflow-x-auto">
            {schemas.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => handleSelectDataset(sc.id)}
                className={`border-b-2 px-3 py-3 text-xs font-medium whitespace-nowrap transition-colors ${
                  activeDatasetId === sc.id
                    ? 'border-blue-700 dark:border-blue-500 font-semibold text-blue-700 dark:text-blue-400'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {sc.name}
                <span className="ml-1.5 font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                  {activeDatasetId === sc.id && !debouncedSearch ? activeTotal : (sc.recordCount ?? 0)}
                </span>
              </button>
            ))}
          </div>

          <div className="my-2 flex flex-wrap items-center gap-2">
            {activeSchema && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                v{activeSchema.version} · {formatDriftPolicyShort(activeSchema.driftPolicy, locale)}
              </span>
            )}
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
              <FormInput
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t.datasets.searchPlaceholder}
                className="pl-8"
              />
            </div>
          </div>
        </div>

        {(loadingSchemas || loadingRecords) && records.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : !activeSchema ? (
          <div className="p-8 text-center text-xs text-slate-400 dark:text-slate-500">{t.datasets.emptyTable}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <tr>
                  {fields.map((field) => {
                    const isNumeric = field.type === 'integer' || field.type === 'decimal';
                    return (
                      <th
                        key={field.name}
                        onClick={() => toggleSort(field.name)}
                        className={`cursor-pointer select-none px-4 py-2.5 whitespace-nowrap ${
                          isNumeric ? 'text-right' : ''
                        }`}
                      >
                        <span>{field.label || field.name}</span>
                        {renderSortIcon(field.name)}
                        <button
                          type="button"
                          title={
                            locale === 'it'
                              ? `Tracciabilità: ${field.label || field.name}`
                              : `Column lineage: ${field.label || field.name}`
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            void openColumnLineage(field.name);
                          }}
                          className="ml-1.5 inline-flex align-middle text-slate-400 dark:text-slate-500 hover:text-blue-700 dark:hover:text-blue-400"
                        >
                          <GitBranch className="h-3 w-3" />
                        </button>
                      </th>
                    );
                  })}
                  {hasExtraColumns && (
                    <th className="px-4 py-2.5 whitespace-nowrap">
                      {locale === 'it' ? 'Campi Extra' : 'Extra Fields'}
                    </th>
                  )}
                  <th
                    onClick={() => toggleSort('updated_at')}
                    className="cursor-pointer select-none px-4 py-2.5 whitespace-nowrap"
                  >
                    {t.datasets.colRun}
                    {renderSortIcon('updated_at')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {records.map((rec) => {
                  const extraKeys = Object.keys(rec.extra ?? {});
                  return (
                    <tr
                      key={rec.recordKey}
                      onClick={() => setInspectingRecord(rec)}
                      className="cursor-pointer hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors"
                    >
                      {fields.map((field, idx) => {
                        const isNumeric = field.type === 'integer' || field.type === 'decimal';
                        const isPk = activeSchema.primaryKey.includes(field.name);
                        const val = formatFieldValue(rec.data[field.name], field, numFmt, locale === 'it');
                        return (
                          <td
                            key={field.name}
                            className={`px-4 py-2.5 whitespace-nowrap ${
                              isNumeric
                                ? 'text-right font-mono tabular-nums text-slate-900 dark:text-slate-100'
                                : isPk || idx === 0
                                  ? 'font-mono font-medium text-slate-900 dark:text-slate-100'
                                  : field.type === 'date' || field.type === 'timestamp'
                                    ? 'font-mono text-slate-600 dark:text-slate-300 tabular-nums'
                                    : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {val}
                          </td>
                        );
                      })}
                      {hasExtraColumns && (
                        <td className="px-4 py-2.5 font-mono text-[11px] text-blue-700 dark:text-blue-400 max-w-xs truncate">
                          {extraKeys.length > 0
                            ? extraKeys.map((k) => `${k}=${String(rec.extra[k])}`).join(' · ')
                            : '—'}
                        </td>
                      )}
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
                        {rec.sourceRunId ? rec.sourceRunId.slice(0, 8) : '—'}
                      </td>
                    </tr>
                  );
                })}
                {records.length === 0 && (
                  <tr>
                    <td
                      colSpan={fields.length + (hasExtraColumns ? 2 : 1)}
                      className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500"
                    >
                      {t.datasets.emptyTable}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <TablePagination
          totalItems={activeTotal}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      </SectionCard>

      <RightDrawer
        open={Boolean(lineageField)}
        onClose={() => setLineageField(null)}
        title={`${locale === 'it' ? 'Tracciabilità Colonne' : 'Column Lineage'} · ${activeSchema?.name ?? activeDatasetId}${lineageField && lineageField !== '*' ? `.${lineageField}` : ''}`}
        subtitle={
          locale === 'it'
            ? 'Origine del dato: file sorgente, colonna di partenza e trasformazione applicata.'
            : 'Data provenance: source file, incoming column, and applied transform.'
        }
        widthClass="max-w-2xl"
      >
        {loadingLineage ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : lineageEdges.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-400 dark:text-slate-500">
            {locale === 'it'
              ? 'Nessuna traccia registrata per questa colonna. Esegui una pipeline verso questo dataset.'
              : 'No lineage edges recorded for this column yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2">{locale === 'it' ? 'Campo Destinazione' : 'Target Field'}</th>
                  <th className="px-3 py-2">
                    {locale === 'it' ? 'Colonna Sorgente → Trasformazione' : 'Source Column → Transform'}
                  </th>
                  <th className="px-3 py-2">{locale === 'it' ? 'Sorgente / File' : 'Source / File'}</th>
                  <th className="px-3 py-2 text-right">{locale === 'it' ? 'Righe' : 'Rows'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] font-mono text-[11px]">
                {lineageEdges.map((edge) => (
                  <tr key={edge.id} className="hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]">
                    <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">
                      {edge.targetField}{' '}
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">v{edge.schemaVersion}</span>
                    </td>
                    <td className="px-3 py-2 text-blue-700 dark:text-blue-400">
                      {edge.sourceColumn} →{' '}
                      <span className="font-sans text-slate-600 dark:text-slate-300">
                        {formatTransformLabel(edge.transform, locale)}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                      {edge.sourceId} · {edge.sourceFile}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700 dark:text-slate-300">
                      {edge.sampleCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </RightDrawer>

      {/* Read-only Dataset Record Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingRecord)}
        onClose={() => setInspectingRecord(null)}
        title={
          inspectingRecord
            ? `${activeSchema?.name ?? activeDatasetId} · ${inspectingRecord.recordKey}`
            : locale === 'it'
              ? 'Dettaglio Record'
              : 'Record Details'
        }
        subtitle={inspectingRecord ? `${inspectingRecord.sourceId} · v${inspectingRecord.schemaVersion}` : undefined}
        widthClass="max-w-xl"
        footer={
          <Button variant="secondary" onClick={() => setInspectingRecord(null)}>
            {t.common.close}
          </Button>
        }
      >
        {inspectingRecord && (
          <div className="space-y-5">
            <DetailSection title={locale === 'it' ? 'Campi Validati' : 'Validated Fields'}>
              <DetailGrid>
                {fields.map((field) => {
                  const formatted = formatFieldValue(inspectingRecord.data[field.name], field, numFmt, locale === 'it');
                  const raw = inspectingRecord.data[field.name];
                  const isMono =
                    field.type === 'integer' ||
                    field.type === 'decimal' ||
                    field.type === 'date' ||
                    field.type === 'timestamp' ||
                    Boolean(activeSchema?.primaryKey.includes(field.name));
                  return (
                    <DetailField
                      key={field.name}
                      label={field.label || field.name}
                      value={formatted}
                      mono={isMono}
                      copyValue={
                        raw !== null && raw !== undefined && String(raw).trim() !== '' ? String(raw) : undefined
                      }
                    />
                  );
                })}
              </DetailGrid>
            </DetailSection>

            {Object.keys(inspectingRecord.extra ?? {}).length > 0 && (
              <DetailSection title={locale === 'it' ? 'Campi Extra' : 'Extra Fields'}>
                <DetailGrid>
                  {Object.entries(inspectingRecord.extra ?? {}).map(([k, v]) => (
                    <DetailField
                      key={k}
                      label={k}
                      value={typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '—')}
                      mono
                      copyValue={typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '')}
                    />
                  ))}
                </DetailGrid>
              </DetailSection>
            )}

            <DetailSection title={locale === 'it' ? 'Metadati & Provenienza' : 'Metadata & Provenance'} noDivider>
              <DetailGrid>
                <DetailField
                  label={locale === 'it' ? 'Chiave Record' : 'Record Key'}
                  value={inspectingRecord.recordKey}
                  mono
                  copyValue={inspectingRecord.recordKey}
                />
                <DetailField label={locale === 'it' ? 'Sorgente' : 'Source'} value={inspectingRecord.sourceId} mono />
                <DetailField
                  label={locale === 'it' ? 'ID Esecuzione' : 'Run ID'}
                  value={inspectingRecord.sourceRunId}
                  mono
                  copyValue={inspectingRecord.sourceRunId}
                  fullWidth
                />
                <DetailField
                  label={locale === 'it' ? 'Versione Schema' : 'Schema Version'}
                  value={`v${inspectingRecord.schemaVersion}`}
                  mono
                />
                <DetailField
                  label={locale === 'it' ? 'Aggiornato il' : 'Updated At'}
                  value={new Date(inspectingRecord.updatedAt).toLocaleString(numFmt)}
                  mono
                />
              </DetailGrid>
            </DetailSection>

            <details className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa]/60 dark:bg-[#0f141a]/60 px-3.5 py-2.5">
              <summary className="cursor-pointer text-xs font-medium text-slate-600 dark:text-slate-300 select-none">
                {locale === 'it' ? 'Mostra dati tecnici (JSON)' : 'Show technical payload (JSON)'}
              </summary>
              <div className="mt-3">
                <DetailCodeBlock
                  content={JSON.stringify(
                    {
                      recordKey: inspectingRecord.recordKey,
                      data: inspectingRecord.data,
                      extra: inspectingRecord.extra,
                    },
                    null,
                    2,
                  )}
                />
              </div>
            </details>
          </div>
        )}
      </RightDrawer>
    </div>
  );
}
