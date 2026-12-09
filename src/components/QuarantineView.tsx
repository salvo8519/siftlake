import { Ban, Search, Wrench } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import type { DemoQuarantineRow, PaginatedQuarantineResponse, QuarantineResolutionStatus } from '../types/collector';
import { formatQuarantineStatus } from '../utils/formatters';
import {
  Button,
  ConfirmModal,
  DetailCodeBlock,
  DetailField,
  DetailGrid,
  DetailSection,
  DetailStatus,
  FormInput,
  FormTextarea,
  PageHeader,
  RightDrawer,
  RowActionMenu,
  SectionCard,
  TablePagination,
  useToast,
} from './ui';

type StatusFilter = 'ALL' | QuarantineResolutionStatus;

function statusTone(status: QuarantineResolutionStatus): string {
  if (status === 'RESOLVED') return 'text-emerald-700 dark:text-emerald-400';
  if (status === 'IGNORED') return 'text-slate-400 dark:text-slate-500';
  return 'text-amber-700 dark:text-amber-400';
}

export function QuarantineView({ refreshSignal }: { refreshSignal: number }) {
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

  return (
    <div className="space-y-4">
      <PageHeader title={t.quarantine.heading} subtitle={t.quarantine.subtitle} />

      <SectionCard noPadding overflowHidden>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dde3ec] dark:border-[#293545] px-4">
          <div className="flex items-center gap-1 overflow-x-auto">
            {(
              [
                { id: 'OPEN', label: t.quarantine.filterOpen },
                { id: 'RESOLVED', label: t.quarantine.filterResolved },
                { id: 'IGNORED', label: t.quarantine.filterIgnored },
                { id: 'ALL', label: t.quarantine.filterAll },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`border-b-2 px-3 py-3 text-xs font-medium whitespace-nowrap transition-colors ${
                  statusFilter === tab.id
                    ? 'border-blue-700 dark:border-blue-500 font-semibold text-blue-700 dark:text-blue-400'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
                <span className="ml-1.5 font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                  {counts[tab.id]}
                </span>
              </button>
            ))}
          </div>

          <div className="relative my-2 w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
            <FormInput
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.quarantine.searchPlaceholder}
              className="pl-8"
            />
          </div>
        </div>

        {/* Contextual Bulk Action Bar */}
        {canRemediate && selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/35 px-4 py-2 text-xs">
            <span className="font-semibold text-blue-900 dark:text-blue-200 tabular-nums">
              {selectedIds.size} {t.bulk.selectedCount}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={bulkIgnoring}
                onClick={() => setBulkIgnoreOpen(true)}
                className="inline-flex items-center gap-1 rounded-md border border-red-200 dark:border-red-900/60 bg-white dark:bg-[#161d26] px-2.5 py-1 text-[11px] font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
              >
                <Ban className="h-3 w-3" />
                <span>{t.bulk.ignoreSelected}</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
              >
                {t.bulk.clearSelection}
              </button>
            </div>
          </div>
        )}

        {loading && items.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <tr>
                  {canRemediate && (
                    <th className="w-9 px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={allOpenPageSelected}
                        disabled={openPageRows.length === 0}
                        onChange={toggleSelectPage}
                        aria-label="Select open rows"
                        className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0f141a] text-blue-700 dark:text-blue-500 disabled:opacity-40"
                      />
                    </th>
                  )}
                  <th className="px-4 py-2.5">{t.quarantine.colId}</th>
                  <th className="px-4 py-2.5">{t.quarantine.colSource}</th>
                  <th className="px-4 py-2.5">{t.quarantine.colError}</th>
                  <th className="px-4 py-2.5">{t.quarantine.colStatus}</th>
                  <th className="px-4 py-2.5">{t.quarantine.colCreated}</th>
                  <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {items.map((row) => {
                  const isOpen = row.resolution_status === 'OPEN';
                  const isSelected = selectedIds.has(row.id);

                  return (
                    <tr
                      key={row.id}
                      onClick={() => setInspectingRow(row)}
                      className={
                        isSelected
                          ? 'cursor-pointer bg-blue-50/40 dark:bg-blue-950/25 hover:bg-blue-50/60 dark:hover:bg-blue-950/35 transition-colors'
                          : 'cursor-pointer hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors'
                      }
                    >
                      {canRemediate && (
                        <td className="w-9 px-3 py-3" onClick={(e) => e.stopPropagation()}>
                          {isOpen ? (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectRow(row.id)}
                              aria-label={`Select #${row.id}`}
                              className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0f141a] text-blue-700 dark:text-blue-500"
                            />
                          ) : (
                            <span className="block h-3.5 w-3.5" />
                          )}
                        </td>
                      )}
                      <td className="px-4 py-3 font-mono text-[11px] font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                        #{row.id}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-[11px] font-medium text-slate-900 dark:text-slate-100">
                          {row.source_id}
                        </p>
                        <p className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                          {locale === 'it' ? 'riga' : 'row'} {row.row_index} · {row.run_id.slice(0, 8)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-[11px] font-semibold text-red-700 dark:text-red-400">
                          {row.error_code}
                        </p>
                        <p className="max-w-md truncate text-[11px] text-slate-600 dark:text-slate-300">
                          {row.error_detail}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`text-[11px] font-semibold ${statusTone(row.resolution_status)}`}>
                          {formatQuarantineStatus(row.resolution_status, locale)}
                        </span>
                        {row.resolved_by && (
                          <p className="text-[10px] text-slate-400 dark:text-slate-500">{row.resolved_by}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {new Date(row.created_at).toLocaleString(dateFmt)}
                      </td>
                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <RowActionMenu
                          ariaLabel={`${t.common.actions} #${row.id}`}
                          items={[
                            ...(canRemediate
                              ? [
                                  {
                                    id: 'remediate',
                                    label: t.quarantine.actionRemediate,
                                    icon: <Wrench className="h-3.5 w-3.5" />,
                                    onClick: () => openRemediateDrawer(row),
                                  },
                                  ...(isOpen
                                    ? [
                                        {
                                          id: 'ignore',
                                          label: t.quarantine.actionIgnore,
                                          icon: <Ban className="h-3.5 w-3.5" />,
                                          danger: true,
                                          dividerBefore: true,
                                          onClick: () => setIgnoreTarget(row),
                                        },
                                      ]
                                    : []),
                                ]
                              : []),
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
                {items.length === 0 && (
                  <tr>
                    <td
                      colSpan={canRemediate ? 7 : 6}
                      className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500"
                    >
                      {t.quarantine.emptyList}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <TablePagination
          totalItems={total}
          page={page}
          pageSize={pageSize}
          onPageChange={(nextPage) => {
            setPage(nextPage);
            setSelectedIds(new Set());
          }}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
            setSelectedIds(new Set());
          }}
        />
      </SectionCard>

      {/* Read-only Quarantine Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingRow)}
        onClose={() => setInspectingRow(null)}
        title={
          inspectingRow ? `${locale === 'it' ? 'Dettaglio Quarantena' : 'Quarantine Record'} #${inspectingRow.id}` : ''
        }
        subtitle={
          inspectingRow
            ? `${inspectingRow.source_id} · ${locale === 'it' ? 'riga' : 'row'} ${inspectingRow.row_index} · ${inspectingRow.error_code}`
            : undefined
        }
        widthClass="max-w-xl"
        footer={
          inspectingRow ? (
            <div className="flex items-center justify-end gap-2">
              <Button variant="secondary" onClick={() => setInspectingRow(null)}>
                {t.common.close}
              </Button>
              {canRemediate && (
                <Button
                  variant="primary"
                  icon={<Wrench className="h-3.5 w-3.5" />}
                  onClick={() => {
                    const target = inspectingRow;
                    setInspectingRow(null);
                    openRemediateDrawer(target);
                  }}
                >
                  {t.quarantine.actionRemediate}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {inspectingRow && (
          <div className="space-y-5">
            <DetailSection title={locale === 'it' ? 'Anomalia & Contesto' : 'Anomaly & Context'}>
              <DetailGrid>
                <DetailField label="ID" value={`#${inspectingRow.id}`} mono />
                <DetailField
                  label={t.quarantine.colStatus}
                  value={
                    <DetailStatus
                      tone={
                        inspectingRow.resolution_status === 'RESOLVED'
                          ? 'emerald'
                          : inspectingRow.resolution_status === 'IGNORED'
                            ? 'slate'
                            : 'amber'
                      }
                      label={formatQuarantineStatus(inspectingRow.resolution_status, locale)}
                    />
                  }
                />
                <DetailField
                  label={t.quarantine.colSource}
                  value={inspectingRow.source_id}
                  mono
                  copyValue={inspectingRow.source_id}
                />
                <DetailField
                  label={locale === 'it' ? 'Numero riga' : 'Row Index'}
                  value={String(inspectingRow.row_index)}
                  mono
                />
                <DetailField
                  label={locale === 'it' ? 'ID Esecuzione' : 'Run ID'}
                  value={inspectingRow.run_id}
                  mono
                  copyValue={inspectingRow.run_id}
                  fullWidth
                />
                <DetailField
                  label={locale === 'it' ? 'Codice errore' : 'Error Code'}
                  value={inspectingRow.error_code}
                  mono
                  valueClassName="font-semibold text-red-700 dark:text-red-400"
                />
                <DetailField
                  label={t.quarantine.colCreated}
                  value={new Date(inspectingRow.created_at).toLocaleString(dateFmt)}
                  mono
                />
                <DetailField
                  label={locale === 'it' ? 'Dettaglio validazione' : 'Validation Detail'}
                  value={inspectingRow.error_detail}
                  fullWidth
                />
              </DetailGrid>
            </DetailSection>

            {(inspectingRow.resolved_by || inspectingRow.resolution_note) && (
              <DetailSection title={locale === 'it' ? 'Risoluzione' : 'Resolution'}>
                <DetailGrid>
                  <DetailField
                    label={locale === 'it' ? 'Gestito da' : 'Resolved By'}
                    value={inspectingRow.resolved_by}
                    mono
                  />
                  <DetailField
                    label={locale === 'it' ? 'Data risoluzione' : 'Resolved At'}
                    value={
                      inspectingRow.resolved_at
                        ? new Date(inspectingRow.resolved_at).toLocaleString(dateFmt)
                        : undefined
                    }
                    mono
                  />
                  <DetailField
                    label={locale === 'it' ? 'Nota' : 'Note'}
                    value={inspectingRow.resolution_note}
                    fullWidth
                  />
                </DetailGrid>
              </DetailSection>
            )}

            <DetailSection title={locale === 'it' ? 'Valori Originali del Record' : 'Original Record Values'} noDivider>
              {inspectingRow.raw_record &&
              typeof inspectingRow.raw_record === 'object' &&
              !Array.isArray(inspectingRow.raw_record) ? (
                <DetailGrid>
                  {Object.entries(inspectingRow.raw_record as Record<string, unknown>).map(([k, v]) => (
                    <DetailField
                      key={k}
                      label={k}
                      value={
                        v === null || v === undefined || v === ''
                          ? '—'
                          : typeof v === 'object'
                            ? JSON.stringify(v)
                            : String(v)
                      }
                      mono
                    />
                  ))}
                </DetailGrid>
              ) : (
                <DetailCodeBlock content={JSON.stringify(inspectingRow.raw_record, null, 2)} />
              )}
            </DetailSection>
          </div>
        )}
      </RightDrawer>

      {/* Remediate & Reprocess RightDrawer */}
      <RightDrawer
        open={Boolean(editingRow)}
        onClose={() => setEditingRow(null)}
        title={editingRow ? `${t.quarantine.drawerTitle} #${editingRow.id}` : t.quarantine.drawerTitle}
        subtitle={t.quarantine.drawerSubtitle}
        widthClass="max-w-xl"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" size="md" onClick={() => setEditingRow(null)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="quarantine-reprocess-form" variant="primary" size="md" loading={reprocessing}>
              {reprocessing ? t.quarantine.reprocessingBtn : t.quarantine.reprocessBtn}
            </Button>
          </div>
        }
      >
        {editingRow && (
          <form id="quarantine-reprocess-form" onSubmit={handleReprocess} className="space-y-4">
            <div className="rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/35 px-3 py-2 text-xs">
              <p className="font-mono text-[11px] font-semibold text-amber-900 dark:text-amber-300">
                {editingRow.source_id} · {editingRow.error_code}
              </p>
              <p className="mt-0.5 text-amber-800 dark:text-amber-200/90">{editingRow.error_detail}</p>
            </div>

            {reprocessError && (
              <div className="rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                {reprocessError}
              </div>
            )}

            {/* Mode Switcher: Guided Fields vs Advanced JSON */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {locale === 'it' ? 'Campi del record da correggere' : 'Record fields to fix'}
              </span>
              <div className="inline-flex rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6] dark:bg-[#1e2733] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => switchEditMode('fields')}
                  className={`rounded px-2.5 py-1 font-medium transition-colors ${
                    editMode === 'fields'
                      ? 'bg-white dark:bg-[#161d26] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {locale === 'it' ? 'Campi guidati' : 'Guided fields'}
                </button>
                <button
                  type="button"
                  onClick={() => switchEditMode('json')}
                  className={`rounded px-2.5 py-1 font-medium transition-colors ${
                    editMode === 'json'
                      ? 'bg-white dark:bg-[#161d26] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {locale === 'it' ? 'JSON avanzato' : 'Advanced JSON'}
                </button>
              </div>
            </div>

            {editMode === 'fields' && fieldEntries.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa]/60 dark:bg-[#0f141a]/60 p-3.5 sm:grid-cols-2">
                {fieldEntries.map((entry, idx) => (
                  <label key={entry.key} className="block space-y-1">
                    <span className="block font-mono text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      {entry.key}
                    </span>
                    <FormInput
                      type="text"
                      value={entry.value}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setFieldEntries((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, value: nextVal } : item)),
                        );
                      }}
                    />
                  </label>
                ))}
              </div>
            ) : (
              <label className="block space-y-1">
                <span className="sr-only">{t.quarantine.jsonEditorLabel}</span>
                <FormTextarea
                  rows={12}
                  required
                  value={jsonText}
                  onChange={(e) => setJsonText(e.target.value)}
                  className="p-3 font-mono"
                />
              </label>
            )}

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.quarantine.noteLabel}</span>
              <FormInput
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t.quarantine.notePlaceholder}
                className="py-2"
              />
            </label>
          </form>
        )}
      </RightDrawer>

      {/* Single Ignore ConfirmModal */}
      <ConfirmModal
        open={Boolean(ignoreTarget)}
        title={t.quarantine.ignoreConfirmTitle}
        description={`#${ignoreTarget?.id ?? ''} (${ignoreTarget?.source_id ?? ''}). ${t.quarantine.ignoreConfirmDesc}`}
        confirmLabel={t.common.confirm}
        cancelLabel={t.common.cancel}
        tone="danger"
        busy={ignoring}
        inputLabel={t.quarantine.ignoreReasonLabel}
        inputPlaceholder={t.quarantine.ignoreReasonPlaceholder}
        onConfirm={(reason) => void handleConfirmIgnore(reason)}
        onClose={() => setIgnoreTarget(null)}
      />

      {/* Bulk Ignore ConfirmModal */}
      <ConfirmModal
        open={bulkIgnoreOpen}
        title={t.bulk.ignoreConfirmTitle}
        description={`${selectedIds.size} ${t.bulk.selectedCount}. ${t.bulk.ignoreConfirmDesc}`}
        confirmLabel={t.bulk.ignoreSelected}
        cancelLabel={t.common.cancel}
        tone="danger"
        busy={bulkIgnoring}
        inputLabel={t.quarantine.ignoreReasonLabel}
        inputPlaceholder={t.quarantine.ignoreReasonPlaceholder}
        onConfirm={(reason) => void handleConfirmBulkIgnore(reason)}
        onClose={() => setBulkIgnoreOpen(false)}
      />
    </div>
  );
}
