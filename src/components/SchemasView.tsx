import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GitBranch, History, Pencil, Plus, Search, Trash2, Upload, Wand2, X } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import {
  ColumnLineageEdge,
  CrossFieldOp,
  CrossFieldRule,
  DatasetSchemaRecord,
  DriftPolicy,
  DuplicateStrategy,
  InferredSchemaResult,
  SchemaBackfillResult,
  SchemaDiffResult,
  SchemaFieldDef,
  SchemaFieldType,
  SchemaVersionSnapshot,
} from '../types/collector';
import {
  formatDriftPolicy,
  formatDriftPolicyShort,
  formatDuplicateStrategy,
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

interface EditableFieldRow {
  name: string;
  label: string;
  type: SchemaFieldType;
  required: boolean;
  min: string;
  max: string;
  regex: string;
  enumValuesText: string;
}

const FIELD_TYPES: SchemaFieldType[] = ['string', 'integer', 'decimal', 'boolean', 'date', 'timestamp'];
const CROSS_OPS: Array<{ value: CrossFieldOp; label: string }> = [
  { value: 'gte', label: '>=' },
  { value: 'gt', label: '>' },
  { value: 'lte', label: '<=' },
  { value: 'lt', label: '<' },
  { value: 'eq', label: '=' },
  { value: 'neq', label: '!=' },
];

function driftTone(policy: DriftPolicy): string {
  if (policy === 'STRICT') return 'text-red-700 dark:text-red-400';
  if (policy === 'FLEX') return 'text-blue-700 dark:text-blue-400';
  return 'text-slate-600 dark:text-slate-400';
}

function toEditableField(f: SchemaFieldDef): EditableFieldRow {
  return {
    name: f.name,
    label: f.label ?? '',
    type: f.type,
    required: Boolean(f.required),
    min: f.min !== null && f.min !== undefined ? String(f.min) : '',
    max: f.max !== null && f.max !== undefined ? String(f.max) : '',
    regex: f.regex ?? '',
    enumValuesText: Array.isArray(f.enumValues) ? f.enumValues.join(', ') : '',
  };
}

function toSchemaFieldDef(row: EditableFieldRow): SchemaFieldDef {
  const enumVals = row.enumValuesText
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    name: row.name.trim().toLowerCase(),
    label: row.label.trim() || undefined,
    type: row.type,
    required: row.required,
    min: row.min.trim() !== '' && Number.isFinite(Number(row.min)) ? Number(row.min) : null,
    max: row.max.trim() !== '' && Number.isFinite(Number(row.max)) ? Number(row.max) : null,
    regex: row.regex.trim() || null,
    enumValues: enumVals.length > 0 ? enumVals : null,
  };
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

  // Read-only Detail Inspector Drawer
  const [inspectingSchema, setInspectingSchema] = useState<DatasetSchemaRecord | null>(null);

  // Create / Edit Drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingSchema, setEditingSchema] = useState<DatasetSchemaRecord | null>(null);
  const [fId, setFId] = useState('');
  const [fName, setFName] = useState('');
  const [fDesc, setFDesc] = useState('');
  const [fDriftPolicy, setFDriftPolicy] = useState<DriftPolicy>('IGNORE_EXTRA');
  const [fFields, setFFields] = useState<EditableFieldRow[]>([]);
  const [fPrimaryKey, setFPrimaryKey] = useState<string[]>([]);
  const [fMaxQuarantinePct, setFMaxQuarantinePct] = useState<number>(100);
  const [fMinRows, setFMinRows] = useState<number>(0);
  const [fDuplicateStrategy, setFDuplicateStrategy] = useState<DuplicateStrategy>('last_wins');
  const [fCrossRules, setFCrossRules] = useState<CrossFieldRule[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Auto-Discovery state
  const [inferring, setInferring] = useState(false);
  const [inferredMeta, setInferredMeta] = useState<{ filename: string; rowsAnalyzed: number } | null>(null);
  const inferInputRef = useRef<HTMLInputElement | null>(null);

  // Delete ConfirmModal
  const [deleteTarget, setDeleteTarget] = useState<DatasetSchemaRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Milestone 2: Schema Evolution (Versions, Diff & Backfill) Drawer
  const [evolutionSchema, setEvolutionSchema] = useState<DatasetSchemaRecord | null>(null);
  const [versions, setVersions] = useState<SchemaVersionSnapshot[]>([]);
  const [fromVer, setFromVer] = useState<number>(1);
  const [toVer, setToVer] = useState<number>(1);
  const [diffResult, setDiffResult] = useState<SchemaDiffResult | null>(null);
  const [backfillDefaultsJson, setBackfillDefaultsJson] = useState<string>('{}');
  const [quarantineIncompat, setQuarantineIncompat] = useState<boolean>(false);
  const [backfillResult, setBackfillResult] = useState<SchemaBackfillResult | null>(null);
  const [loadingEvolution, setLoadingEvolution] = useState<boolean>(false);
  const [runningBackfill, setRunningBackfill] = useState<boolean>(false);

  // Milestone 2: Column Lineage Drawer
  const [lineageSchema, setLineageSchema] = useState<DatasetSchemaRecord | null>(null);
  const [lineageEdges, setLineageEdges] = useState<ColumnLineageEdge[]>([]);
  const [loadingLineage, setLoadingLineage] = useState<boolean>(false);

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
    setFId('');
    setFName('');
    setFDesc('');
    setFDriftPolicy('IGNORE_EXTRA');
    setFFields([
      {
        name: 'record_id',
        label: 'Record ID',
        type: 'string',
        required: true,
        min: '',
        max: '',
        regex: '',
        enumValuesText: '',
      },
    ]);
    setFPrimaryKey(['record_id']);
    setFMaxQuarantinePct(100);
    setFMinRows(0);
    setFDuplicateStrategy('last_wins');
    setFCrossRules([]);
    setInferredMeta(null);
    setFormError(null);
    setDrawerOpen(true);
  };

  const openEditDrawer = (schema: DatasetSchemaRecord) => {
    setEditingSchema(schema);
    setFId(schema.id);
    setFName(schema.name);
    setFDesc(schema.description);
    setFDriftPolicy(schema.driftPolicy);
    setFFields(schema.fields.map(toEditableField));
    setFPrimaryKey([...schema.primaryKey]);
    setFMaxQuarantinePct(schema.qualityGate.maxQuarantinePct);
    setFMinRows(schema.qualityGate.minRows);
    setFDuplicateStrategy(schema.qualityGate.duplicateStrategy);
    setFCrossRules(schema.crossFieldRules.map((r) => ({ ...r })));
    setInferredMeta(null);
    setFormError(null);
    setDrawerOpen(true);
  };

  const openEvolutionDrawer = async (schema: DatasetSchemaRecord) => {
    setEvolutionSchema(schema);
    setVersions([]);
    setDiffResult(null);
    setBackfillResult(null);
    setBackfillDefaultsJson('{}');
    setLoadingEvolution(true);
    try {
      const res = await authFetch(`/api/schemas/${encodeURIComponent(schema.id)}/versions`);
      if (res.ok) {
        const b = (await res.json()) as { versions: SchemaVersionSnapshot[] };
        const list = b.versions ?? [];
        setVersions(list);
        if (list.length >= 2) {
          const newest = list[0].version;
          const prev = list[1].version;
          setFromVer(prev);
          setToVer(newest);
          const diffRes = await authFetch(`/api/schemas/${encodeURIComponent(schema.id)}/diff`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fromVersion: prev, toVersion: newest }),
          });
          if (diffRes.ok) {
            const db = (await diffRes.json()) as { diff: SchemaDiffResult };
            setDiffResult(db.diff);
          }
        } else if (list.length === 1) {
          setFromVer(list[0].version);
          setToVer(list[0].version);
        }
      }
    } finally {
      setLoadingEvolution(false);
    }
  };

  const handleCompareVersions = async () => {
    if (!evolutionSchema) return;
    const res = await authFetch(`/api/schemas/${encodeURIComponent(evolutionSchema.id)}/diff`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromVersion: fromVer, toVersion: toVer }),
    });
    const b = await res.json().catch(() => ({}));
    if (res.ok && b.diff) {
      setDiffResult(b.diff as SchemaDiffResult);
    } else {
      pushToast('error', b.error ?? (locale === 'it' ? 'Confronto versioni non riuscito.' : 'Version diff failed.'));
    }
  };

  const handleRunBackfill = async (dryRun: boolean) => {
    if (!evolutionSchema) return;
    let defaultsObj: Record<string, unknown> = {};
    try {
      defaultsObj = JSON.parse(backfillDefaultsJson || '{}') as Record<string, unknown>;
    } catch {
      pushToast('error', locale === 'it' ? 'JSON valori default non valido.' : 'Invalid defaults JSON.');
      return;
    }
    setRunningBackfill(true);
    try {
      const res = await authFetch(`/api/schemas/${encodeURIComponent(evolutionSchema.id)}/backfill`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dryRun,
          defaultValues: defaultsObj,
          quarantineIncompatible: quarantineIncompat,
        }),
      });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', b.error ?? `HTTP ${res.status}`);
        return;
      }
      setBackfillResult(b.backfill as SchemaBackfillResult);
      pushToast(
        'success',
        dryRun
          ? locale === 'it'
            ? `Simulazione completata: ${b.backfill.compatibleCount}/${b.backfill.totalRecords} record compatibili.`
            : `Simulation completed: ${b.backfill.compatibleCount}/${b.backfill.totalRecords} compatible records.`
          : locale === 'it'
            ? `Backfill eseguito: ${b.backfill.updatedCount} aggiornati, ${b.backfill.quarantinedCount} in quarantena.`
            : `Backfill completed: ${b.backfill.updatedCount} updated, ${b.backfill.quarantinedCount} quarantined.`,
      );
      if (!dryRun) void loadSchemas();
    } finally {
      setRunningBackfill(false);
    }
  };

  const openLineageDrawer = async (schema: DatasetSchemaRecord) => {
    setLineageSchema(schema);
    setLineageEdges([]);
    setLoadingLineage(true);
    try {
      const res = await authFetch(`/api/lineage?datasetId=${encodeURIComponent(schema.id)}`);
      if (res.ok) {
        const b = (await res.json()) as { edges: ColumnLineageEdge[] };
        setLineageEdges(b.edges ?? []);
      }
    } finally {
      setLoadingLineage(false);
    }
  };

  const handleInferFile = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setInferring(true);
    setFormError(null);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      const isBinary = ['xlsx', 'xls', 'zip', 'pdf'].includes(ext);
      let content = '';
      if (isBinary) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ''));
          reader.onerror = () => reject(new Error('File read error'));
          reader.readAsDataURL(file);
        });
        const b64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
        content = `base64:${b64}`;
      } else {
        content = await file.text();
      }

      const res = await authFetch('/api/schemas/infer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name, content }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(body.error ?? `HTTP ${res.status}`);
        return;
      }
      const inferred = body.inferred as InferredSchemaResult;
      if (!editingSchema) {
        if (!fId.trim()) setFId(inferred.suggestedId);
        if (!fName.trim()) setFName(inferred.suggestedName);
      }
      setFFields(inferred.fields.map(toEditableField));
      setFPrimaryKey(inferred.primaryKey);
      setInferredMeta({ filename: file.name, rowsAnalyzed: inferred.rowsAnalyzed });
      pushToast(
        'success',
        locale === 'it'
          ? `Rilevati ${inferred.fields.length} campi da ${inferred.rowsAnalyzed} righe (${file.name}).`
          : `Inferred ${inferred.fields.length} fields from ${inferred.rowsAnalyzed} rows (${file.name}).`,
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Auto-discovery error');
    } finally {
      setInferring(false);
      ev.target.value = '';
    }
  };

  const updateField = (idx: number, patch: Partial<EditableFieldRow>) => {
    setFFields((prev) => {
      const next = prev.map((row, i) => (i === idx ? { ...row, ...patch } : row));
      if (patch.name !== undefined) {
        const oldName = prev[idx]?.name;
        const newName = patch.name.trim().toLowerCase();
        if (oldName && oldName !== newName) {
          setFPrimaryKey((pk) => pk.map((k) => (k === oldName ? newName : k)));
        }
      }
      return next;
    });
  };

  const removeField = (idx: number) => {
    const removedName = fFields[idx]?.name;
    setFFields((prev) => prev.filter((_, i) => i !== idx));
    if (removedName) {
      setFPrimaryKey((prev) => prev.filter((k) => k !== removedName));
    }
  };

  const addField = () => {
    setFFields((prev) => [
      ...prev,
      {
        name: `field_${prev.length + 1}`,
        label: '',
        type: 'string',
        required: false,
        min: '',
        max: '',
        regex: '',
        enumValuesText: '',
      },
    ]);
  };

  const togglePrimaryKey = (fieldName: string) => {
    const clean = fieldName.trim().toLowerCase();
    if (!clean) return;
    setFPrimaryKey((prev) => (prev.includes(clean) ? prev.filter((k) => k !== clean) : [...prev, clean]));
  };

  const addCrossRule = () => {
    const validFieldNames = fFields.map((f) => f.name.trim().toLowerCase()).filter(Boolean);
    setFCrossRules((prev) => [
      ...prev,
      {
        id: `rule_${Date.now()}_${prev.length + 1}`,
        leftField: validFieldNames[0] ?? '',
        operator: 'gte',
        rightField: validFieldNames[1] ?? validFieldNames[0] ?? '',
        message: '',
      },
    ]);
  };

  const handleSaveSchema = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const fieldsPayload = fFields.map(toSchemaFieldDef).filter((f) => f.name.length > 0);
      const validNames = new Set(fieldsPayload.map((f) => f.name));
      const pkPayload = fPrimaryKey.map((k) => k.trim().toLowerCase()).filter((k) => validNames.has(k));
      const rulesPayload = fCrossRules.filter(
        (r) => validNames.has(r.leftField) && validNames.has(r.rightField),
      );

      const url = editingSchema ? `/api/schemas/${encodeURIComponent(editingSchema.id)}` : '/api/schemas';
      const method = editingSchema ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingSchema ? undefined : fId.trim().toLowerCase(),
          name: fName.trim(),
          description: fDesc.trim(),
          primaryKey: pkPayload,
          fields: fieldsPayload,
          crossFieldRules: rulesPayload,
          driftPolicy: fDriftPolicy,
          qualityGate: {
            maxQuarantinePct: Number(fMaxQuarantinePct),
            minRows: Number(fMinRows),
            duplicateStrategy: fDuplicateStrategy,
          },
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(body.error ?? `HTTP ${res.status}`);
        return;
      }
      setDrawerOpen(false);
      pushToast(
        'success',
        editingSchema
          ? locale === 'it'
            ? `Schema '${body.schema?.id ?? editingSchema.id}' aggiornato (v${body.schema?.version ?? ''}).`
            : `Schema '${body.schema?.id ?? editingSchema.id}' updated (v${body.schema?.version ?? ''}).`
          : locale === 'it'
            ? `Schema '${body.schema?.id ?? fId}' creato.`
            : `Schema '${body.schema?.id ?? fId}' created.`,
      );
      await loadSchemas();
    } finally {
      setSaving(false);
    }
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

  const definedFieldNames = fFields.map((f) => f.name.trim().toLowerCase()).filter(Boolean);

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
                            onClick: () => void openEvolutionDrawer(schema),
                          },
                          {
                            id: 'lineage',
                            label: locale === 'it' ? 'Data Lineage Colonne' : 'Column Data Lineage',
                            icon: <GitBranch className="h-3.5 w-3.5" />,
                            onClick: () => void openLineageDrawer(schema),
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

      {/* Read-only Schema Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingSchema)}
        onClose={() => setInspectingSchema(null)}
        title={inspectingSchema?.name ?? (locale === 'it' ? 'Dettaglio Schema' : 'Schema Details')}
        subtitle={
          inspectingSchema
            ? `${inspectingSchema.id} · v${inspectingSchema.version} · ${formatDriftPolicyShort(inspectingSchema.driftPolicy, locale)}`
            : undefined
        }
        widthClass="max-w-xl"
        footer={
          inspectingSchema ? (
            <div className="flex items-center justify-end gap-2">
              <Button variant="secondary" onClick={() => setInspectingSchema(null)}>
                {t.common.close}
              </Button>
              <Button
                variant="secondary"
                icon={<History className="h-3.5 w-3.5" />}
                onClick={() => {
                  const target = inspectingSchema;
                  setInspectingSchema(null);
                  void openEvolutionDrawer(target);
                }}
              >
                {locale === 'it' ? 'Versioni' : 'Versions'}
              </Button>
              {canManage && (
                <Button
                  variant="primary"
                  icon={<Pencil className="h-3.5 w-3.5" />}
                  onClick={() => {
                    const target = inspectingSchema;
                    setInspectingSchema(null);
                    openEditDrawer(target);
                  }}
                >
                  {t.schemasView.actionEdit}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {inspectingSchema && (
          <div className="space-y-5">
            <DetailSection title={locale === 'it' ? 'Contratto & Governance' : 'Contract & Governance'}>
              <DetailGrid>
                <DetailField label="Schema ID" value={inspectingSchema.id} mono copyValue={inspectingSchema.id} />
                <DetailField
                  label={t.schemasView.colVersion}
                  value={`v${inspectingSchema.version} · ${inspectingSchema.isSystem ? t.schemasView.systemBadge : t.schemasView.customBadge}`}
                  mono
                />
                <DetailField
                  label={t.schemasView.colPrimaryKey}
                  value={inspectingSchema.primaryKey.join(', ')}
                  mono
                  copyValue={inspectingSchema.primaryKey.join(', ')}
                />
                <DetailField
                  label={t.schemasView.colDrift}
                  value={
                    <DetailStatus
                      tone={
                        inspectingSchema.driftPolicy === 'STRICT'
                          ? 'red'
                          : inspectingSchema.driftPolicy === 'FLEX'
                            ? 'blue'
                            : 'slate'
                      }
                      label={formatDriftPolicyShort(inspectingSchema.driftPolicy, locale)}
                    />
                  }
                />
                <DetailField
                  label={t.schemasView.colQualityGate}
                  value={
                    locale === 'it'
                      ? `Max quarantena ${inspectingSchema.qualityGate.maxQuarantinePct}% · Min righe ${inspectingSchema.qualityGate.minRows} · ${formatDuplicateStrategy(inspectingSchema.qualityGate.duplicateStrategy, locale)}`
                      : `Max quarantine ${inspectingSchema.qualityGate.maxQuarantinePct}% · Min rows ${inspectingSchema.qualityGate.minRows} · ${formatDuplicateStrategy(inspectingSchema.qualityGate.duplicateStrategy, locale)}`
                  }
                  fullWidth
                />
                <DetailField
                  label={t.schemasView.colRecords}
                  value={(inspectingSchema.recordCount ?? 0).toLocaleString(numFmt)}
                  mono
                />
                <DetailField
                  label={locale === 'it' ? 'Aggiornato il' : 'Updated At'}
                  value={new Date(inspectingSchema.updatedAt).toLocaleString(numFmt)}
                  mono
                />
                {inspectingSchema.description && (
                  <DetailField
                    label={locale === 'it' ? 'Descrizione' : 'Description'}
                    value={inspectingSchema.description}
                    fullWidth
                  />
                )}
              </DetailGrid>
            </DetailSection>

            <DetailSection
              title={`${locale === 'it' ? 'Colonne definite' : 'Defined Fields'} (${inspectingSchema.fields.length})`}
              noDivider={inspectingSchema.crossFieldRules.length === 0}
            >
              <div className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] rounded-md border border-[#dde3ec] dark:border-[#293545]">
                {inspectingSchema.fields.map((field) => {
                  const isPk = inspectingSchema.primaryKey.includes(field.name);
                  const constraints: string[] = [];
                  if (field.min !== null && field.min !== undefined) constraints.push(`min=${field.min}`);
                  if (field.max !== null && field.max !== undefined) constraints.push(`max=${field.max}`);
                  if (field.regex) constraints.push(`/${field.regex}/`);
                  if (field.enumValues && field.enumValues.length > 0) {
                    constraints.push(`enum(${field.enumValues.join('|')})`);
                  }
                  return (
                    <div key={field.name} className="flex items-start justify-between gap-3 px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {field.name}
                          {isPk && (
                            <span className="ml-1.5 text-[10px] font-semibold uppercase text-blue-700 dark:text-blue-400">
                              PK
                            </span>
                          )}
                          {field.required && (
                            <span className="ml-1.5 text-[10px] font-medium text-amber-700 dark:text-amber-400">
                              *
                            </span>
                          )}
                        </p>
                        {field.label && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">{field.label}</p>
                        )}
                        {constraints.length > 0 && (
                          <p className="mt-0.5 font-mono text-[10px] text-slate-400 dark:text-slate-500 break-all">
                            {constraints.join(' · ')}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-[11px] uppercase text-slate-500 dark:text-slate-400">
                        {field.type}
                      </span>
                    </div>
                  );
                })}
              </div>
            </DetailSection>

            {inspectingSchema.crossFieldRules.length > 0 && (
              <DetailSection
                title={`${locale === 'it' ? 'Regole Cross-Field' : 'Cross-Field Rules'} (${inspectingSchema.crossFieldRules.length})`}
                noDivider
              >
                <div className="space-y-1.5">
                  {inspectingSchema.crossFieldRules.map((rule) => (
                    <div
                      key={rule.id}
                      className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa] dark:bg-[#0f141a] px-3 py-2 font-mono text-[11px] text-slate-700 dark:text-slate-300"
                    >
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{rule.leftField}</span>{' '}
                      <span className="text-blue-700 dark:text-blue-400">{rule.operator}</span>{' '}
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{rule.rightField}</span>
                      {rule.message && (
                        <p className="mt-0.5 font-sans text-[11px] text-slate-500 dark:text-slate-400">
                          {rule.message}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </DetailSection>
            )}
          </div>
        )}
      </RightDrawer>

      {/* Create / Edit Schema RightDrawer */}
      <RightDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={
          editingSchema
            ? `${t.schemasView.drawerEditTitle} · ${editingSchema.id} (v${editingSchema.version})`
            : t.schemasView.drawerCreateTitle
        }
        subtitle={t.schemasView.drawerSubtitle}
        widthClass="max-w-3xl"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="schema-contract-form" variant="primary" loading={saving}>
              {saving ? t.common.saving : t.common.save}
            </Button>
          </div>
        }
      >
        <form id="schema-contract-form" onSubmit={handleSaveSchema} className="space-y-5">
          {formError && (
            <div className="rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {formError}
            </div>
          )}

          {/* Auto-Discovery Banner */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/35 px-3.5 py-3">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-blue-950 dark:text-blue-200">
                <Wand2 className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                <span>{t.schemasView.inferTitle}</span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">{t.schemasView.inferHint}</p>
              {inferredMeta && (
                <p className="mt-1 font-mono text-[11px] font-medium text-blue-800 dark:text-blue-300">
                  {inferredMeta.filename} · {inferredMeta.rowsAnalyzed}{' '}
                  {locale === 'it' ? 'righe analizzate' : 'rows analyzed'}
                </p>
              )}
            </div>
            <div>
              <input
                ref={inferInputRef}
                type="file"
                accept=".csv,.xlsx,.xls,.json,.jsonl,.ndjson,.xml,.txt,.zip,.pdf"
                onChange={(e) => void handleInferFile(e)}
                className="hidden"
              />
              <Button
                variant="secondary"
                size="xs"
                loading={inferring}
                icon={<Upload className="h-3.5 w-3.5" />}
                onClick={() => inferInputRef.current?.click()}
              >
                {inferring ? t.schemasView.inferringBtn : t.schemasView.inferBtn}
              </Button>
            </div>
          </div>

          {/* Identity & Drift Policy */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {!editingSchema && (
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.schemasView.fieldId}</span>
                <FormInput
                  type="text"
                  required
                  value={fId}
                  onChange={(e) => setFId(e.target.value)}
                  placeholder="supplier_invoices"
                  className="font-mono"
                />
              </label>
            )}
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.schemasView.fieldName}</span>
              <FormInput
                type="text"
                required
                value={fName}
                onChange={(e) => setFName(e.target.value)}
                placeholder={locale === 'it' ? 'Fatture Fornitori' : 'Supplier Invoices'}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {t.schemasView.fieldDriftPolicy}
              </span>
              <FormSelect value={fDriftPolicy} onChange={(e) => setFDriftPolicy(e.target.value as DriftPolicy)}>
                <option value="IGNORE_EXTRA">{formatDriftPolicy('IGNORE_EXTRA', locale)}</option>
                <option value="FLEX">{formatDriftPolicy('FLEX', locale)}</option>
                <option value="STRICT">{formatDriftPolicy('STRICT', locale)}</option>
              </FormSelect>
            </label>
            <label className={`block space-y-1 ${editingSchema ? 'sm:col-span-2' : ''}`}>
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.schemasView.fieldDesc}</span>
              <FormInput type="text" value={fDesc} onChange={(e) => setFDesc(e.target.value)} />
            </label>
          </div>

          {/* Fields Builder */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                {t.schemasView.sectionFields}
              </h3>
              <Button variant="secondary" size="xs" icon={<Plus className="h-3 w-3" />} onClick={addField}>
                {t.schemasView.addFieldBtn}
              </Button>
            </div>

            <div className="space-y-2">
              {fFields.map((field, idx) => (
                <div
                  key={idx}
                  className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa] dark:bg-[#0f141a]/70 p-2.5 space-y-2"
                >
                  <div className="grid grid-cols-12 gap-2 items-center">
                    <FormInput
                      type="text"
                      required
                      value={field.name}
                      onChange={(e) => updateField(idx, { name: e.target.value })}
                      placeholder={locale === 'it' ? 'nome_campo' : 'field_name'}
                      aria-label={locale === 'it' ? 'Nome campo' : 'Field name'}
                      className="col-span-4 !px-2 !py-1.5 font-mono text-[11px]"
                    />
                    <FormInput
                      type="text"
                      value={field.label}
                      onChange={(e) => updateField(idx, { label: e.target.value })}
                      placeholder={locale === 'it' ? 'Etichetta' : 'Label'}
                      aria-label={locale === 'it' ? 'Etichetta campo' : 'Field label'}
                      className="col-span-3 !px-2 !py-1.5 text-[11px]"
                    />
                    <FormSelect
                      value={field.type}
                      onChange={(e) => updateField(idx, { type: e.target.value as SchemaFieldType })}
                      aria-label={locale === 'it' ? 'Tipo campo' : 'Field type'}
                      className="col-span-2 !px-2 !py-1.5 font-mono text-[11px]"
                    >
                      {FIELD_TYPES.map((ft) => (
                        <option key={ft} value={ft}>
                          {ft}
                        </option>
                      ))}
                    </FormSelect>
                    <label className="col-span-2 inline-flex items-center justify-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={field.required}
                        onChange={(e) => updateField(idx, { required: e.target.checked })}
                        className="h-3.5 w-3.5 rounded border-slate-300 dark:border-[#293545] text-blue-700"
                      />
                      <span>{locale === 'it' ? 'Obbl.' : 'Req'}</span>
                    </label>
                    <div className="col-span-1 flex justify-end">
                      <button
                        type="button"
                        disabled={fFields.length <= 1}
                        onClick={() => removeField(idx)}
                        aria-label={locale === 'it' ? 'Rimuovi campo' : 'Remove field'}
                        className="rounded p-1 text-slate-400 dark:text-slate-500 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-12 gap-2">
                    <FormInput
                      type="number"
                      step="any"
                      value={field.min}
                      onChange={(e) => updateField(idx, { min: e.target.value })}
                      placeholder="Min"
                      className="col-span-2 !px-2 !py-1 font-mono text-[11px]"
                    />
                    <FormInput
                      type="number"
                      step="any"
                      value={field.max}
                      onChange={(e) => updateField(idx, { max: e.target.value })}
                      placeholder="Max"
                      className="col-span-2 !px-2 !py-1 font-mono text-[11px]"
                    />
                    <FormInput
                      type="text"
                      value={field.regex}
                      onChange={(e) => updateField(idx, { regex: e.target.value })}
                      placeholder={locale === 'it' ? 'Pattern (es. ^[A-Z0-9_-]+$)' : 'Regex (e.g. ^[A-Z0-9_-]+$)'}
                      className="col-span-4 !px-2 !py-1 font-mono text-[11px]"
                    />
                    <FormInput
                      type="text"
                      value={field.enumValuesText}
                      onChange={(e) => updateField(idx, { enumValuesText: e.target.value })}
                      placeholder={locale === 'it' ? 'Valori ammessi (es. EUR, USD)' : 'Allowed values (e.g. EUR, USD)'}
                      className="col-span-4 !px-2 !py-1 font-mono text-[11px]"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Primary Key Selection */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
              {t.schemasView.sectionPrimaryKey}
            </h3>
            <div className="flex flex-wrap gap-3 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa] dark:bg-[#0f141a]/70 p-3">
              {definedFieldNames.map((fn) => (
                <label
                  key={fn}
                  className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300"
                >
                  <input
                    type="checkbox"
                    checked={fPrimaryKey.includes(fn)}
                    onChange={() => togglePrimaryKey(fn)}
                    className="h-3.5 w-3.5 rounded border-slate-300 dark:border-[#293545] text-blue-700"
                  />
                  <span className="font-mono text-[11px]">{fn}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Batch Quality Gate */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
              {t.schemasView.sectionQualityGate}
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t.schemasView.fieldMaxQuarantinePct}
                </span>
                <FormInput
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  value={fMaxQuarantinePct}
                  onChange={(e) => setFMaxQuarantinePct(Number(e.target.value))}
                  className="font-mono tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t.schemasView.fieldMinRows}
                </span>
                <FormInput
                  type="number"
                  min={0}
                  value={fMinRows}
                  onChange={(e) => setFMinRows(Number(e.target.value))}
                  className="font-mono tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t.schemasView.fieldDuplicateStrategy}
                </span>
                <FormSelect
                  value={fDuplicateStrategy}
                  onChange={(e) => setFDuplicateStrategy(e.target.value as DuplicateStrategy)}
                >
                  <option value="last_wins">{formatDuplicateStrategy('last_wins', locale)}</option>
                  <option value="first_wins">{formatDuplicateStrategy('first_wins', locale)}</option>
                  <option value="quarantine">{formatDuplicateStrategy('quarantine', locale)}</option>
                </FormSelect>
              </label>
            </div>
          </div>

          {/* Cross-Field Rules */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                {t.schemasView.sectionCrossRules}
              </h3>
              <Button
                variant="secondary"
                size="xs"
                disabled={definedFieldNames.length < 2}
                icon={<Plus className="h-3 w-3" />}
                onClick={addCrossRule}
              >
                {t.schemasView.addRuleBtn}
              </Button>
            </div>
            {fCrossRules.length > 0 && (
              <div className="space-y-2">
                {fCrossRules.map((rule, idx) => (
                  <div key={rule.id} className="grid grid-cols-12 gap-2 items-center">
                    <FormSelect
                      value={rule.leftField}
                      onChange={(e) =>
                        setFCrossRules((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, leftField: e.target.value } : r)),
                        )
                      }
                      className="col-span-3 !px-2 !py-1.5 font-mono text-[11px]"
                    >
                      {definedFieldNames.map((fn) => (
                        <option key={fn} value={fn}>
                          {fn}
                        </option>
                      ))}
                    </FormSelect>
                    <FormSelect
                      value={rule.operator}
                      onChange={(e) =>
                        setFCrossRules((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, operator: e.target.value as CrossFieldOp } : r)),
                        )
                      }
                      className="col-span-2 !px-2 !py-1.5 font-mono text-[11px]"
                    >
                      {CROSS_OPS.map((op) => (
                        <option key={op.value} value={op.value}>
                          {op.label}
                        </option>
                      ))}
                    </FormSelect>
                    <FormSelect
                      value={rule.rightField}
                      onChange={(e) =>
                        setFCrossRules((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, rightField: e.target.value } : r)),
                        )
                      }
                      className="col-span-3 !px-2 !py-1.5 font-mono text-[11px]"
                    >
                      {definedFieldNames.map((fn) => (
                        <option key={fn} value={fn}>
                          {fn}
                        </option>
                      ))}
                    </FormSelect>
                    <FormInput
                      type="text"
                      value={rule.message ?? ''}
                      onChange={(e) =>
                        setFCrossRules((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, message: e.target.value } : r)),
                        )
                      }
                      placeholder={locale === 'it' ? 'Messaggio errore' : 'Error message'}
                      className="col-span-3 !px-2 !py-1.5 text-[11px]"
                    />
                    <div className="col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setFCrossRules((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded p-1 text-slate-400 dark:text-slate-500 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>
      </RightDrawer>

      {/* Schema Evolution (Versions, Diff & Controlled Backfill) Drawer */}
      <RightDrawer
        open={Boolean(evolutionSchema)}
        onClose={() => setEvolutionSchema(null)}
        title={
          evolutionSchema
            ? `${locale === 'it' ? 'Evoluzione Schema & Backfill' : 'Schema Evolution & Backfill'} · ${evolutionSchema.id}`
            : 'Schema Evolution'
        }
        subtitle={
          locale === 'it'
            ? 'Confronta versioni immutabili (v1 → vN), verifica breaking changes e rilancia backfill controllato.'
            : 'Compare immutable schema versions, detect breaking changes, and execute dry-run or live backfill.'
        }
        widthClass="max-w-3xl"
      >
        {loadingEvolution ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : (
          <div className="space-y-5">
            {/* Version Selector & Diff */}
            <div className="space-y-3 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa] dark:bg-[#0f141a]/70 p-3.5">
              <div className="flex flex-wrap items-end gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    {locale === 'it' ? 'Da Versione' : 'From Version'}
                  </span>
                  <FormSelect
                    value={fromVer}
                    onChange={(e) => setFromVer(Number(e.target.value))}
                    className="!w-auto font-mono"
                  >
                    {versions.map((v) => (
                      <option key={v.version} value={v.version}>
                        v{v.version} ({v.fields.length} {locale === 'it' ? 'campi' : 'fields'})
                      </option>
                    ))}
                  </FormSelect>
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    {locale === 'it' ? 'A Versione' : 'To Version'}
                  </span>
                  <FormSelect
                    value={toVer}
                    onChange={(e) => setToVer(Number(e.target.value))}
                    className="!w-auto font-mono"
                  >
                    {versions.map((v) => (
                      <option key={v.version} value={v.version}>
                        v{v.version} ({v.fields.length} {locale === 'it' ? 'campi' : 'fields'})
                      </option>
                    ))}
                  </FormSelect>
                </label>
                <Button variant="primary" size="sm" onClick={() => void handleCompareVersions()}>
                  {locale === 'it' ? 'Confronta versioni' : 'Compare Versions'}
                </Button>
              </div>

              {diffResult && (
                <div className="space-y-2 border-t border-[#dde3ec] dark:border-[#293545] pt-3">
                  <p className="text-xs text-slate-700 dark:text-slate-300">
                    <span
                      className={
                        diffResult.breaking
                          ? 'font-semibold text-red-700 dark:text-red-400'
                          : 'font-semibold text-emerald-700 dark:text-emerald-400'
                      }
                    >
                      {diffResult.breaking
                        ? locale === 'it'
                          ? 'MODIFICA INCOMPATIBILE'
                          : 'BREAKING CHANGE'
                        : locale === 'it'
                          ? 'COMPATIBILE'
                          : 'COMPATIBLE'}
                    </span>{' '}
                    · {diffResult.summary}
                  </p>
                  {diffResult.fieldDiffs.length > 0 && (
                    <div className="divide-y divide-[#dde3ec] dark:divide-[#293545] rounded border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26]">
                      {diffResult.fieldDiffs.map((fd) => (
                        <div
                          key={fd.field}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 font-mono text-[11px]"
                        >
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {fd.change.toUpperCase()} {fd.field}
                          </span>
                          <span
                            className={
                              fd.breaking
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-slate-600 dark:text-slate-300'
                            }
                          >
                            {fd.details.join(' · ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Controlled Backfill */}
            <div className="space-y-3 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] p-3.5">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {locale === 'it'
                  ? 'Aggiornamento Storico verso Versione Corrente'
                  : 'Controlled Backfill to Current Version'}
              </h4>
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  {locale === 'it'
                    ? 'Valori predefiniti per nuovi campi (JSON)'
                    : 'Default values for new fields (JSON)'}
                </span>
                <FormTextarea
                  rows={2}
                  value={backfillDefaultsJson}
                  onChange={(e) => setBackfillDefaultsJson(e.target.value)}
                  className="font-mono"
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={quarantineIncompat}
                  onChange={(e) => setQuarantineIncompat(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 dark:border-[#293545] text-blue-700"
                />
                <span>
                  {locale === 'it'
                    ? 'Invia in quarantena i record storici incompatibili durante il backfill'
                    : 'Quarantine incompatible historical records during live backfill'}
                </span>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" loading={runningBackfill} onClick={() => void handleRunBackfill(true)}>
                  {locale === 'it' ? 'Simula Backfill' : 'Simulate Backfill'}
                </Button>
                {canManage && (
                  <Button variant="primary" loading={runningBackfill} onClick={() => void handleRunBackfill(false)}>
                    {locale === 'it' ? 'Esegui Backfill' : 'Execute Backfill'}
                  </Button>
                )}
              </div>

              {backfillResult && (
                <div className="rounded border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa] dark:bg-[#0f141a] p-3 text-xs space-y-1">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {backfillResult.dryRun
                      ? locale === 'it'
                        ? 'SIMULAZIONE'
                        : 'SIMULATION'
                      : locale === 'it'
                        ? 'ESEGUITO'
                        : 'EXECUTED'}{' '}
                    → v{backfillResult.targetVersion} ·{' '}
                    {locale === 'it' ? 'totali' : 'total'} {backfillResult.totalRecords} ·{' '}
                    {locale === 'it' ? 'compatibili' : 'compatible'} {backfillResult.compatibleCount} ·{' '}
                    {locale === 'it' ? 'incompatibili' : 'incompatible'} {backfillResult.incompatibleCount} ·{' '}
                    {locale === 'it' ? 'aggiornati' : 'updated'} {backfillResult.updatedCount} ·{' '}
                    {locale === 'it' ? 'in quarantena' : 'quarantined'} {backfillResult.quarantinedCount}
                  </p>
                </div>
              )}
            </div>

            {/* Version History Table */}
            <div className="overflow-x-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733] text-[10px] font-semibold uppercase text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2">{locale === 'it' ? 'Versione' : 'Version'}</th>
                    <th className="px-3 py-2">{locale === 'it' ? 'Campi / Extra' : 'Fields / Extra'}</th>
                    <th className="px-3 py-2">{locale === 'it' ? 'Riepilogo' : 'Summary'}</th>
                    <th className="px-3 py-2">{locale === 'it' ? 'Autore' : 'Author'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] text-[11px]">
                  {versions.map((v) => (
                    <tr key={v.version}>
                      <td className="px-3 py-2 font-mono font-semibold text-slate-900 dark:text-slate-100">v{v.version}</td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                        {v.fields.length} · {formatDriftPolicyShort(v.driftPolicy, locale)}
                      </td>
                      <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{v.changeSummary}</td>
                      <td className="px-3 py-2 font-mono text-slate-500 dark:text-slate-400">{v.createdBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </RightDrawer>

      {/* Column Data Lineage Drawer */}
      <RightDrawer
        open={Boolean(lineageSchema)}
        onClose={() => setLineageSchema(null)}
        title={
          lineageSchema
            ? `${locale === 'it' ? 'Tracciabilità Colonne' : 'Column Data Lineage'} · ${lineageSchema.id}`
            : locale === 'it'
              ? 'Tracciabilità Colonne'
              : 'Column Data Lineage'
        }
        subtitle={
          locale === 'it'
            ? 'Tracciabilità end-to-end da file sorgente e colonna di ingresso fino al campo target validato.'
            : 'End-to-end traceability from source file and incoming column to validated target field.'
        }
        widthClass="max-w-3xl"
      >
        {loadingLineage ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : lineageEdges.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-400 dark:text-slate-500">
            {locale === 'it'
              ? 'Nessun evento di tracciabilità registrato per questo dataset. Esegui almeno una pipeline.'
              : 'No lineage edges recorded yet for this dataset. Run a pipeline first.'}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733] text-[10px] font-semibold uppercase text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2">{locale === 'it' ? 'Campo Destinazione' : 'Target Field'}</th>
                  <th className="px-3 py-2">
                    {locale === 'it' ? 'Colonna Sorgente → Trasformazione' : 'Source Column → Transform'}
                  </th>
                  <th className="px-3 py-2">{locale === 'it' ? 'Sorgente / File' : 'Source / File'}</th>
                  <th className="px-3 py-2 text-right">{locale === 'it' ? 'Righe' : 'Rows'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] text-[11px]">
                {lineageEdges.map((edge) => (
                  <tr key={edge.id}>
                    <td className="px-3 py-2 font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {edge.targetField}{' '}
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">v{edge.schemaVersion}</span>
                    </td>
                    <td className="px-3 py-2 text-blue-700 dark:text-blue-400">
                      <span className="font-mono">{edge.sourceColumn}</span> →{' '}
                      <span className="text-slate-600 dark:text-slate-300">
                        {formatTransformLabel(edge.transform, locale)}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">
                      {edge.sourceId} · {edge.sourceFile}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {edge.sampleCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </RightDrawer>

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
