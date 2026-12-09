import { History, Pencil } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import type { DatasetSchemaRecord } from '../../types/collector';
import { formatDriftPolicyShort, formatDuplicateStrategy } from '../../utils/formatters';
import { Button, DetailField, DetailGrid, DetailSection, DetailStatus, RightDrawer } from '../ui';

interface SchemaDetailDrawerProps {
  schema: DatasetSchemaRecord | null;
  canManage: boolean;
  onClose: () => void;
  onOpenEvolution: (schema: DatasetSchemaRecord) => void;
  onEdit: (schema: DatasetSchemaRecord) => void;
}

export function SchemaDetailDrawer({ schema, canManage, onClose, onOpenEvolution, onEdit }: SchemaDetailDrawerProps) {
  const { locale, t } = useI18n();
  const numFmt = locale === 'it' ? 'it-IT' : 'en-US';

  return (
    <RightDrawer
      open={Boolean(schema)}
      onClose={onClose}
      title={schema?.name ?? (locale === 'it' ? 'Dettaglio Schema' : 'Schema Details')}
      subtitle={
        schema ? `${schema.id} · v${schema.version} · ${formatDriftPolicyShort(schema.driftPolicy, locale)}` : undefined
      }
      widthClass="max-w-xl"
      footer={
        schema ? (
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              {t.common.close}
            </Button>
            <Button
              variant="secondary"
              icon={<History className="h-3.5 w-3.5" />}
              onClick={() => {
                const target = schema;
                onClose();
                onOpenEvolution(target);
              }}
            >
              {locale === 'it' ? 'Versioni' : 'Versions'}
            </Button>
            {canManage && (
              <Button
                variant="primary"
                icon={<Pencil className="h-3.5 w-3.5" />}
                onClick={() => {
                  const target = schema;
                  onClose();
                  onEdit(target);
                }}
              >
                {t.schemasView.actionEdit}
              </Button>
            )}
          </div>
        ) : undefined
      }
    >
      {schema && (
        <div className="space-y-5">
          <DetailSection title={locale === 'it' ? 'Contratto & Governance' : 'Contract & Governance'}>
            <DetailGrid>
              <DetailField label="Schema ID" value={schema.id} mono copyValue={schema.id} />
              <DetailField
                label={t.schemasView.colVersion}
                value={`v${schema.version} · ${schema.isSystem ? t.schemasView.systemBadge : t.schemasView.customBadge}`}
                mono
              />
              <DetailField
                label={t.schemasView.colPrimaryKey}
                value={schema.primaryKey.join(', ')}
                mono
                copyValue={schema.primaryKey.join(', ')}
              />
              <DetailField
                label={t.schemasView.colDrift}
                value={
                  <DetailStatus
                    tone={schema.driftPolicy === 'STRICT' ? 'red' : schema.driftPolicy === 'FLEX' ? 'blue' : 'slate'}
                    label={formatDriftPolicyShort(schema.driftPolicy, locale)}
                  />
                }
              />
              <DetailField
                label={t.schemasView.colQualityGate}
                value={
                  locale === 'it'
                    ? `Max quarantena ${schema.qualityGate.maxQuarantinePct}% · Min righe ${schema.qualityGate.minRows} · ${formatDuplicateStrategy(schema.qualityGate.duplicateStrategy, locale)}`
                    : `Max quarantine ${schema.qualityGate.maxQuarantinePct}% · Min rows ${schema.qualityGate.minRows} · ${formatDuplicateStrategy(schema.qualityGate.duplicateStrategy, locale)}`
                }
                fullWidth
              />
              <DetailField
                label={t.schemasView.colRecords}
                value={(schema.recordCount ?? 0).toLocaleString(numFmt)}
                mono
              />
              <DetailField
                label={locale === 'it' ? 'Aggiornato il' : 'Updated At'}
                value={new Date(schema.updatedAt).toLocaleString(numFmt)}
                mono
              />
              {schema.description && (
                <DetailField
                  label={locale === 'it' ? 'Descrizione' : 'Description'}
                  value={schema.description}
                  fullWidth
                />
              )}
            </DetailGrid>
          </DetailSection>

          <DetailSection
            title={`${locale === 'it' ? 'Colonne definite' : 'Defined Fields'} (${schema.fields.length})`}
            noDivider={schema.crossFieldRules.length === 0}
          >
            <div className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] rounded-md border border-[#dde3ec] dark:border-[#293545]">
              {schema.fields.map((field) => {
                const isPk = schema.primaryKey.includes(field.name);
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
                          <span className="ml-1.5 text-[10px] font-medium text-amber-700 dark:text-amber-400">*</span>
                        )}
                      </p>
                      {field.label && <p className="text-[11px] text-slate-500 dark:text-slate-400">{field.label}</p>}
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

          {schema.crossFieldRules.length > 0 && (
            <DetailSection
              title={`${locale === 'it' ? 'Regole Cross-Field' : 'Cross-Field Rules'} (${schema.crossFieldRules.length})`}
              noDivider
            >
              <div className="space-y-1.5">
                {schema.crossFieldRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa] dark:bg-[#0f141a] px-3 py-2 font-mono text-[11px] text-slate-700 dark:text-slate-300"
                  >
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{rule.leftField}</span>{' '}
                    <span className="text-blue-700 dark:text-blue-400">{rule.operator}</span>{' '}
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{rule.rightField}</span>
                    {rule.message && (
                      <p className="mt-0.5 font-sans text-[11px] text-slate-500 dark:text-slate-400">{rule.message}</p>
                    )}
                  </div>
                ))}
              </div>
            </DetailSection>
          )}
        </div>
      )}
    </RightDrawer>
  );
}
