import { Wrench } from 'lucide-react';
import { formatQuarantineStatus } from '../../utils/formatters';
import { Button, DetailCodeBlock, DetailField, DetailGrid, DetailSection, DetailStatus, RightDrawer } from '../ui';
import type { UseQuarantineModel } from './useQuarantine';

export function QuarantineInspectorDrawer({ vm }: { vm: UseQuarantineModel }) {
  const { locale, t, canRemediate, dateFmt, inspectingRow, setInspectingRow, openRemediateDrawer } = vm;
  return (
    <>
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
    </>
  );
}
