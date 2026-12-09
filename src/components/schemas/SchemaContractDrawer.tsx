import { Upload, Wand2 } from 'lucide-react';
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type {
  CrossFieldRule,
  DatasetSchemaRecord,
  DriftPolicy,
  DuplicateStrategy,
  InferredSchemaResult,
} from '../../types/collector';
import { formatDriftPolicy } from '../../utils/formatters';
import { Button, FormInput, FormSelect, RightDrawer, useToast } from '../ui';
import { type EditableFieldRow, SchemaFieldsEditor, toEditableField, toSchemaFieldDef } from './SchemaFieldsEditor';

interface SchemaContractDrawerProps {
  open: boolean;
  editingSchema: DatasetSchemaRecord | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function SchemaContractDrawer({ open, editingSchema, onClose, onSaved }: SchemaContractDrawerProps) {
  const { authFetch } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();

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

  const [inferring, setInferring] = useState(false);
  const [inferredMeta, setInferredMeta] = useState<{ filename: string; rowsAnalyzed: number } | null>(null);
  const inferInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editingSchema) {
      setFId(editingSchema.id);
      setFName(editingSchema.name);
      setFDesc(editingSchema.description);
      setFDriftPolicy(editingSchema.driftPolicy);
      setFFields(editingSchema.fields.map(toEditableField));
      setFPrimaryKey([...editingSchema.primaryKey]);
      setFMaxQuarantinePct(editingSchema.qualityGate.maxQuarantinePct);
      setFMinRows(editingSchema.qualityGate.minRows);
      setFDuplicateStrategy(editingSchema.qualityGate.duplicateStrategy);
      setFCrossRules(editingSchema.crossFieldRules.map((r) => ({ ...r })));
    } else {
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
    }
    setInferredMeta(null);
    setFormError(null);
  }, [open, editingSchema]);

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
      const rulesPayload = fCrossRules.filter((r) => validNames.has(r.leftField) && validNames.has(r.rightField));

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
      onClose();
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
      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={
        editingSchema
          ? `${t.schemasView.drawerEditTitle} · ${editingSchema.id} (v${editingSchema.version})`
          : t.schemasView.drawerCreateTitle
      }
      subtitle={t.schemasView.drawerSubtitle}
      widthClass="max-w-3xl"
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form="schema-contract-form" variant="primary" loading={saving}>
            {saving ? t.common.saving : t.common.save}
          </Button>
        </div>
      }
    >
      <form id="schema-contract-form" onSubmit={(e) => void handleSaveSchema(e)} className="space-y-5">
        {formError && (
          <div className="rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
            {formError}
          </div>
        )}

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

        <SchemaFieldsEditor
          fields={fFields}
          primaryKey={fPrimaryKey}
          maxQuarantinePct={fMaxQuarantinePct}
          minRows={fMinRows}
          duplicateStrategy={fDuplicateStrategy}
          crossRules={fCrossRules}
          onUpdateField={updateField}
          onAddField={addField}
          onRemoveField={removeField}
          onTogglePrimaryKey={togglePrimaryKey}
          onChangeMaxQuarantinePct={setFMaxQuarantinePct}
          onChangeMinRows={setFMinRows}
          onChangeDuplicateStrategy={setFDuplicateStrategy}
          onChangeCrossRules={setFCrossRules}
          onAddCrossRule={addCrossRule}
        />
      </form>
    </RightDrawer>
  );
}
