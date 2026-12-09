import { Eye, Wand2 } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type {
  CollectorSourceRecord,
  ColumnMappingRule,
  DatasetSchemaRecord,
  MappingPreviewResult,
  TransformOp,
} from '../../types/collector';
import { formatRecordPreviewSummary, formatTransformLabel } from '../../utils/formatters';
import { Button, FormInput, FormSelect, RightDrawer, useToast } from '../ui';

const TRANSFORM_OPS: TransformOp[] = ['none', 'trim', 'uppercase', 'lowercase', 'eu_date', 'eu_decimal', 'default'];

interface SourceMappingDrawerProps {
  source: CollectorSourceRecord | null;
  onClose: () => void;
}

export function SourceMappingDrawer({ source, onClose }: SourceMappingDrawerProps) {
  const { authFetch } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();

  const [mappingSchema, setMappingSchema] = useState<DatasetSchemaRecord | null>(null);
  const [mappingDetectedCols, setMappingDetectedCols] = useState<string[]>([]);
  const [mappingRules, setMappingRules] = useState<ColumnMappingRule[]>([]);
  const [loadingMapping, setLoadingMapping] = useState(false);
  const [savingMapping, setSavingMapping] = useState(false);
  const [mappingPreview, setMappingPreview] = useState<MappingPreviewResult | null>(null);
  const [mappingPreviewFile, setMappingPreviewFile] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const runMappingPreview = useCallback(
    async (src: CollectorSourceRecord, rules: ColumnMappingRule[]) => {
      setLoadingPreview(true);
      try {
        const activeRules = rules
          .filter(
            (r) =>
              r.sourceColumn.trim().length > 0 ||
              (r.transform === 'default' && (r.defaultValue ?? '').trim().length > 0),
          )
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
    },
    [authFetch],
  );

  useEffect(() => {
    if (!source) return;
    let active = true;
    setMappingSchema(null);
    setMappingDetectedCols([]);
    setMappingRules([]);
    setMappingPreview(null);
    setMappingPreviewFile(null);
    setLoadingMapping(true);
    void (async () => {
      try {
        const res = await authFetch(`/api/sources/${encodeURIComponent(source.id)}/mapping`);
        if (!active || !res.ok) return;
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
          void runMappingPreview(source, rows);
        }
      } finally {
        if (active) setLoadingMapping(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [source, authFetch, runMappingPreview]);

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
          fieldDef?.type === 'date' ? 'eu_date' : fieldDef?.type === 'decimal' ? 'eu_decimal' : 'trim';
        return { ...rule, sourceColumn: match, transform: rule.transform === 'none' ? autoTransform : rule.transform };
      }),
    );
  };

  const handleSaveMapping = async (e: FormEvent) => {
    e.preventDefault();
    if (!source) return;
    setSavingMapping(true);
    try {
      const activeRules = mappingRules
        .filter(
          (r) =>
            r.sourceColumn.trim().length > 0 || (r.transform === 'default' && (r.defaultValue ?? '').trim().length > 0),
        )
        .map((r) => ({
          sourceColumn: r.sourceColumn.trim(),
          targetField: r.targetField,
          transform: r.transform,
          defaultValue: r.defaultValue?.trim() || undefined,
        }));
      const res = await authFetch(`/api/sources/${encodeURIComponent(source.id)}/mapping`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mappings: activeRules }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', body.error ?? `HTTP ${res.status}`);
        return;
      }
      onClose();
      pushToast(
        'success',
        locale === 'it'
          ? `Mapping salvato (${activeRules.length} regole) per ${source.id}.`
          : `Saved ${activeRules.length} column mapping rules for ${source.id}.`,
      );
    } finally {
      setSavingMapping(false);
    }
  };

  return (
    <RightDrawer
      open={Boolean(source)}
      onClose={onClose}
      title={source ? `${t.mappingDrawer.title} · ${source.id}` : t.mappingDrawer.title}
      subtitle={source ? `${t.mappingDrawer.subtitle} (${source.targetTable})` : t.mappingDrawer.subtitle}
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
              disabled={!mappingSchema || !source || loadingPreview}
              icon={<Eye className="h-3.5 w-3.5" />}
              onClick={() => source && void runMappingPreview(source, mappingRules)}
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
            <Button variant="secondary" onClick={onClose}>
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
        <form id="source-mapping-form" onSubmit={(e) => void handleSaveMapping(e)} className="space-y-4">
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
                              prev.map((r, i) => (i === idx ? { ...r, transform: e.target.value as TransformOp } : r)),
                            )
                          }
                          className="!px-2 !py-1 text-[11px]"
                        >
                          {TRANSFORM_OPS.map((op) => (
                            <option key={op} value={op}>
                              {formatTransformLabel(op, locale)}
                            </option>
                          ))}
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

          {mappingPreview && (
            <div className="space-y-2 border-t border-[#dde3ec] dark:border-[#293545] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {locale === 'it' ? 'Anteprima Live Trasformazioni & Contratto' : 'Live Transform & Contract Preview'}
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
  );
}
