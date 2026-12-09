import { Plus, X } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import type {
  CrossFieldOp,
  CrossFieldRule,
  DuplicateStrategy,
  SchemaFieldDef,
  SchemaFieldType,
} from '../../types/collector';
import { formatDuplicateStrategy } from '../../utils/formatters';
import { Button, FormInput, FormSelect } from '../ui';

export interface EditableFieldRow {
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

export function toEditableField(f: SchemaFieldDef): EditableFieldRow {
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

export function toSchemaFieldDef(row: EditableFieldRow): SchemaFieldDef {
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

interface SchemaFieldsEditorProps {
  fields: EditableFieldRow[];
  primaryKey: string[];
  maxQuarantinePct: number;
  minRows: number;
  duplicateStrategy: DuplicateStrategy;
  crossRules: CrossFieldRule[];
  onUpdateField: (idx: number, patch: Partial<EditableFieldRow>) => void;
  onAddField: () => void;
  onRemoveField: (idx: number) => void;
  onTogglePrimaryKey: (fieldName: string) => void;
  onChangeMaxQuarantinePct: (val: number) => void;
  onChangeMinRows: (val: number) => void;
  onChangeDuplicateStrategy: (val: DuplicateStrategy) => void;
  onChangeCrossRules: (rules: CrossFieldRule[]) => void;
  onAddCrossRule: () => void;
}

export function SchemaFieldsEditor({
  fields,
  primaryKey,
  maxQuarantinePct,
  minRows,
  duplicateStrategy,
  crossRules,
  onUpdateField,
  onAddField,
  onRemoveField,
  onTogglePrimaryKey,
  onChangeMaxQuarantinePct,
  onChangeMinRows,
  onChangeDuplicateStrategy,
  onChangeCrossRules,
  onAddCrossRule,
}: SchemaFieldsEditorProps) {
  const { locale, t } = useI18n();
  const definedFieldNames = fields.map((f) => f.name.trim().toLowerCase()).filter(Boolean);

  return (
    <>
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
            {t.schemasView.sectionFields}
          </h3>
          <Button variant="secondary" size="xs" icon={<Plus className="h-3 w-3" />} onClick={onAddField}>
            {t.schemasView.addFieldBtn}
          </Button>
        </div>

        <div className="space-y-2">
          {fields.map((field, idx) => (
            <div
              key={idx}
              className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa] dark:bg-[#0f141a]/70 p-2.5 space-y-2"
            >
              <div className="grid grid-cols-12 gap-2 items-center">
                <FormInput
                  type="text"
                  required
                  value={field.name}
                  onChange={(e) => onUpdateField(idx, { name: e.target.value })}
                  placeholder={locale === 'it' ? 'nome_campo' : 'field_name'}
                  aria-label={locale === 'it' ? 'Nome campo' : 'Field name'}
                  className="col-span-4 !px-2 !py-1.5 font-mono text-[11px]"
                />
                <FormInput
                  type="text"
                  value={field.label}
                  onChange={(e) => onUpdateField(idx, { label: e.target.value })}
                  placeholder={locale === 'it' ? 'Etichetta' : 'Label'}
                  aria-label={locale === 'it' ? 'Etichetta campo' : 'Field label'}
                  className="col-span-3 !px-2 !py-1.5 text-[11px]"
                />
                <FormSelect
                  value={field.type}
                  onChange={(e) => onUpdateField(idx, { type: e.target.value as SchemaFieldType })}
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
                    onChange={(e) => onUpdateField(idx, { required: e.target.checked })}
                    className="h-3.5 w-3.5 rounded border-slate-300 dark:border-[#293545] text-blue-700"
                  />
                  <span>{locale === 'it' ? 'Obbl.' : 'Req'}</span>
                </label>
                <div className="col-span-1 flex justify-end">
                  <button
                    type="button"
                    disabled={fields.length <= 1}
                    onClick={() => onRemoveField(idx)}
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
                  onChange={(e) => onUpdateField(idx, { min: e.target.value })}
                  placeholder="Min"
                  className="col-span-2 !px-2 !py-1 font-mono text-[11px]"
                />
                <FormInput
                  type="number"
                  step="any"
                  value={field.max}
                  onChange={(e) => onUpdateField(idx, { max: e.target.value })}
                  placeholder="Max"
                  className="col-span-2 !px-2 !py-1 font-mono text-[11px]"
                />
                <FormInput
                  type="text"
                  value={field.regex}
                  onChange={(e) => onUpdateField(idx, { regex: e.target.value })}
                  placeholder={locale === 'it' ? 'Pattern (es. ^[A-Z0-9_-]+$)' : 'Regex (e.g. ^[A-Z0-9_-]+$)'}
                  className="col-span-4 !px-2 !py-1 font-mono text-[11px]"
                />
                <FormInput
                  type="text"
                  value={field.enumValuesText}
                  onChange={(e) => onUpdateField(idx, { enumValuesText: e.target.value })}
                  placeholder={locale === 'it' ? 'Valori ammessi (es. EUR, USD)' : 'Allowed values (e.g. EUR, USD)'}
                  className="col-span-4 !px-2 !py-1 font-mono text-[11px]"
                />
              </div>
            </div>
          ))}
        </div>
      </div>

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
                checked={primaryKey.includes(fn)}
                onChange={() => onTogglePrimaryKey(fn)}
                className="h-3.5 w-3.5 rounded border-slate-300 dark:border-[#293545] text-blue-700"
              />
              <span className="font-mono text-[11px]">{fn}</span>
            </label>
          ))}
        </div>
      </div>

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
              value={maxQuarantinePct}
              onChange={(e) => onChangeMaxQuarantinePct(Number(e.target.value))}
              className="font-mono tabular-nums"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.schemasView.fieldMinRows}</span>
            <FormInput
              type="number"
              min={0}
              value={minRows}
              onChange={(e) => onChangeMinRows(Number(e.target.value))}
              className="font-mono tabular-nums"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {t.schemasView.fieldDuplicateStrategy}
            </span>
            <FormSelect
              value={duplicateStrategy}
              onChange={(e) => onChangeDuplicateStrategy(e.target.value as DuplicateStrategy)}
            >
              <option value="last_wins">{formatDuplicateStrategy('last_wins', locale)}</option>
              <option value="first_wins">{formatDuplicateStrategy('first_wins', locale)}</option>
              <option value="quarantine">{formatDuplicateStrategy('quarantine', locale)}</option>
            </FormSelect>
          </label>
        </div>
      </div>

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
            onClick={onAddCrossRule}
          >
            {t.schemasView.addRuleBtn}
          </Button>
        </div>
        {crossRules.length > 0 && (
          <div className="space-y-2">
            {crossRules.map((rule, idx) => (
              <div key={rule.id} className="grid grid-cols-12 gap-2 items-center">
                <FormSelect
                  value={rule.leftField}
                  onChange={(e) =>
                    onChangeCrossRules(crossRules.map((r, i) => (i === idx ? { ...r, leftField: e.target.value } : r)))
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
                    onChangeCrossRules(
                      crossRules.map((r, i) => (i === idx ? { ...r, operator: e.target.value as CrossFieldOp } : r)),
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
                    onChangeCrossRules(crossRules.map((r, i) => (i === idx ? { ...r, rightField: e.target.value } : r)))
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
                    onChangeCrossRules(crossRules.map((r, i) => (i === idx ? { ...r, message: e.target.value } : r)))
                  }
                  placeholder={locale === 'it' ? 'Messaggio errore' : 'Error message'}
                  className="col-span-3 !px-2 !py-1.5 text-[11px]"
                />
                <div className="col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => onChangeCrossRules(crossRules.filter((_, i) => i !== idx))}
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
    </>
  );
}
