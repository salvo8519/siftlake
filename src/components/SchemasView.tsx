import { GitBranch, History, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import type { DatasetSchemaRecord, DriftPolicy } from '../types/collector';
import { formatDriftPolicyShort, formatDuplicateStrategy } from '../utils/formatters';
import { SchemaContractDrawer } from './schemas/SchemaContractDrawer';
import { SchemaDetailDrawer } from './schemas/SchemaDetailDrawer';
import { SchemaEvolutionDrawer } from './schemas/SchemaEvolutionDrawer';
import { SchemaLineageDrawer } from './schemas/SchemaLineageDrawer';
import {
  Button,
  ConfirmModal,
  FormInput,
  PageHeader,
  RowActionMenu,
  SectionCard,
  TablePagination,
  useToast,
} from './ui';

function driftTone(policy: DriftPolicy): string {
  if (policy === 'STRICT') return 'text-red-700 dark:text-red-400';
  if (policy === 'FLEX') return 'text-blue-700 dark:text-blue-400';
  return 'text-slate-600 dark:text-slate-400';
}

export function SchemasView({ refreshSignal }: { refreshSignal: number }) {
  const { authFetch, hasPermission } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();

  const canManage = hasPermission('connections:manage');
  const numFmt = locale === 'it' ? 'it-IT' : 'en-US';

  const [schemas, setSchemas] = useState<DatasetSchemaRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [inspectingSchema, setInspectingSchema] = useState<DatasetSchemaRecord | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingSchema, setEditingSchema] = useState<DatasetSchemaRecord | null>(null);
  const [evolutionSchema, setEvolutionSchema] = useState<DatasetSchemaRecord | null>(null);
  const [lineageSchema, setLineageSchema] = useState<DatasetSchemaRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DatasetSchemaRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadSchemas = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/schemas');
      if (res.ok) {
        const body = (await res.json()) as { schemas: DatasetSchemaRecord[] };
        setSchemas(body.schemas ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void loadSchemas();
  }, [loadSchemas, refreshSignal]);

  useEffect(() => {
    setPage(1);
  }, [search]);

  const filteredSchemas = useMemo(() => {
    const q = search.trim().toLowerCase();
    return schemas.filter(
      (s) =>
        !q ||
        s.id.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.fields.some((f) => f.name.toLowerCase().includes(q)),
    );
  }, [schemas, search]);

  const startIdx = (page - 1) * pageSize;
  const pageSchemas = filteredSchemas.slice(startIdx, startIdx + pageSize);

  const openCreateDrawer = () => {
    setEditingSchema(null);
    setDrawerOpen(true);
  };

  const openEditDrawer = (schema: DatasetSchemaRecord) => {
    setEditingSchema(schema);
    setDrawerOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/schemas/${encodeURIComponent(deleteTarget.id)}`, { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', body.error ?? `HTTP ${res.status}`);
        return;
      }
      pushToast(
        'success',
        locale === 'it' ? `Schema '${deleteTarget.id}' eliminato.` : `Schema '${deleteTarget.id}' deleted.`,
      );
      setDeleteTarget(null);
      await loadSchemas();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t.schemasView.heading}
        subtitle={t.schemasView.subtitle}
        actions={
          canManage ? (
            <Button variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={openCreateDrawer}>
              {t.schemasView.newSchemaBtn}
            </Button>
          ) : undefined
        }
      />

      <SectionCard noPadding overflowHidden>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dde3ec] dark:border-[#293545] px-4 py-2.5">
          <span className="font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
            {filteredSchemas.length} {locale === 'it' ? 'contratti registrati' : 'registered contracts'}
          </span>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
            <FormInput
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.schemasView.searchPlaceholder}
              className="pl-8"
            />
          </div>
        </div>

        {loading && schemas.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5">{t.schemasView.colSchema}</th>
                  <th className="px-4 py-2.5">{t.schemasView.colVersion}</th>
                  <th className="px-4 py-2.5">{t.schemasView.colPrimaryKey}</th>
                  <th className="px-4 py-2.5 text-right">{t.schemasView.colFields}</th>
                  <th className="px-4 py-2.5">{t.schemasView.colDrift}</th>
                  <th className="px-4 py-2.5">{t.schemasView.colQualityGate}</th>
                  <th className="px-4 py-2.5 text-right">{t.schemasView.colRecords}</th>
                  <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {pageSchemas.map((schema) => (
                  <tr
                    key={schema.id}
                    onClick={() => setInspectingSchema(schema)}
                    className="cursor-pointer hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-slate-900 dark:text-slate-100">{schema.name}</span>
                        <span className="font-mono text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                          {schema.isSystem ? t.schemasView.systemBadge : t.schemasView.customBadge}
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{schema.id}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                      v{schema.version}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                      {schema.primaryKey.join(', ')}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[11px] text-slate-700 dark:text-slate-300 tabular-nums">
                      {schema.fields.length}
                      {schema.crossFieldRules.length > 0 && (
                        <span className="ml-1 font-sans text-[10px] text-slate-400 dark:text-slate-500">
                          +{schema.crossFieldRules.length} {locale === 'it' ? 'regole' : 'rules'}
                        </span>
                      )}
                    </td>
                    <td className={`px-4 py-3 text-[11px] font-semibold ${driftTone(schema.driftPolicy)}`}>
                      {formatDriftPolicyShort(schema.driftPolicy, locale)}
                    </td>
                    <td className="px-4 py-3 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                      Max {schema.qualityGate.maxQuarantinePct}% {locale === 'it' ? 'quar.' : 'quar.'} · min{' '}
                      {schema.qualityGate.minRows} ·{' '}
                      {formatDuplicateStrategy(schema.qualityGate.duplicateStrategy, locale)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[11px] font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                      {(schema.recordCount ?? 0).toLocaleString(numFmt)}
                    </td>
                    <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <RowActionMenu
                        ariaLabel={`${t.common.actions} ${schema.name}`}
                        items={[
                          {
                            id: 'evolution',
                            label: locale === 'it' ? 'Versioni, Diff & Backfill' : 'Versions, Diff & Backfill',
                            icon: <History className="h-3.5 w-3.5" />,
                            onClick: () => setEvolutionSchema(schema),
                          },
                          {
                            id: 'lineage',
                            label: locale === 'it' ? 'Data Lineage Colonne' : 'Column Data Lineage',
                            icon: <GitBranch className="h-3.5 w-3.5" />,
                            onClick: () => setLineageSchema(schema),
                          },
                          ...(canManage
                            ? [
                                {
                                  id: 'edit',
                                  label: t.schemasView.actionEdit,
                                  icon: <Pencil className="h-3.5 w-3.5" />,
                                  dividerBefore: true,
                                  onClick: () => openEditDrawer(schema),
                                },
                                ...(!schema.isSystem
                                  ? [
                                      {
                                        id: 'delete',
                                        label: t.schemasView.actionDelete,
                                        icon: <Trash2 className="h-3.5 w-3.5" />,
                                        danger: true,
                                        dividerBefore: true,
                                        onClick: () => setDeleteTarget(schema),
                                      },
                                    ]
                                  : []),
                              ]
                            : []),
                        ]}
                      />
                    </td>
                  </tr>
                ))}
                {filteredSchemas.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                      {t.common.noData}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <TablePagination
          totalItems={filteredSchemas.length}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      </SectionCard>

      <SchemaDetailDrawer
        schema={inspectingSchema}
        canManage={canManage}
        onClose={() => setInspectingSchema(null)}
        onOpenEvolution={setEvolutionSchema}
        onEdit={openEditDrawer}
      />

      <SchemaContractDrawer
        open={drawerOpen}
        editingSchema={editingSchema}
        onClose={() => setDrawerOpen(false)}
        onSaved={loadSchemas}
      />

      <SchemaEvolutionDrawer
        schema={evolutionSchema}
        canManage={canManage}
        onClose={() => setEvolutionSchema(null)}
        onBackfillComplete={() => void loadSchemas()}
      />

      <SchemaLineageDrawer schema={lineageSchema} onClose={() => setLineageSchema(null)} />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={t.schemasView.deleteConfirmTitle}
        description={`${deleteTarget?.name ?? ''} (${deleteTarget?.id ?? ''}). ${t.schemasView.deleteConfirmDesc}`}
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
