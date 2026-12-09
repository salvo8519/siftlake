import { Button, DetailCodeBlock, DetailField, DetailGrid, DetailSection, RightDrawer } from '../ui';
import { formatFieldValue } from './shared';
import type { UseDatasetsModel } from './useDatasets';

export function RecordInspectorDrawer({ vm }: { vm: UseDatasetsModel }) {
  const { locale, t, numFmt, activeDatasetId, activeSchema, inspectingRecord, setInspectingRecord, fields } = vm;
  return (
    <>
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
    </>
  );
}
