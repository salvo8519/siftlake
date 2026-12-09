import { formatRunStatus } from '../../utils/formatters';
import { Button, DetailCodeBlock, DetailField, DetailGrid, DetailSection, DetailStatus, RightDrawer } from '../ui';
import type { UseExecutionsModel } from './useExecutions';

export function RunInspectorDrawer({ vm }: { vm: UseExecutionsModel }) {
  const { locale, t, isIt, dateFmt, inspectingRun, setInspectingRun } = vm;
  return (
    <>
      {/* Read-only Run Detail Inspector */}
      <RightDrawer
        open={Boolean(inspectingRun)}
        onClose={() => setInspectingRun(null)}
        title={inspectingRun ? `Run · ${inspectingRun.run_id.slice(0, 12)}` : 'Run Detail'}
        subtitle={inspectingRun ? inspectingRun.source_id : undefined}
        footer={
          <Button variant="secondary" onClick={() => setInspectingRun(null)}>
            {t.common.close}
          </Button>
        }
      >
        {inspectingRun &&
          (() => {
            const durationMs =
              inspectingRun.started_at && inspectingRun.finished_at
                ? Math.max(
                    0,
                    new Date(inspectingRun.finished_at).getTime() - new Date(inspectingRun.started_at).getTime(),
                  )
                : null;
            return (
              <div className="space-y-5">
                <DetailSection title={isIt ? 'Esito & Identità' : 'Outcome & Identity'}>
                  <DetailGrid>
                    <DetailField
                      label="Run ID"
                      value={inspectingRun.run_id}
                      mono
                      copyValue={inspectingRun.run_id}
                      fullWidth
                    />
                    <DetailField
                      label={t.sources.colSource}
                      value={inspectingRun.source_id}
                      mono
                      copyValue={inspectingRun.source_id}
                    />
                    <DetailField
                      label={t.sources.colStatus}
                      value={
                        <DetailStatus
                          tone={
                            inspectingRun.status === 'SUCCESS'
                              ? 'emerald'
                              : inspectingRun.status === 'PARTIAL'
                                ? 'amber'
                                : inspectingRun.status === 'FAILED'
                                  ? 'red'
                                  : 'slate'
                          }
                          label={formatRunStatus(inspectingRun.status, locale)}
                        />
                      }
                    />
                    <DetailField
                      label={isIt ? 'Avviato il' : 'Started At'}
                      value={new Date(inspectingRun.started_at).toLocaleString(dateFmt)}
                      mono
                    />
                    <DetailField
                      label={t.sources.colFinished}
                      value={new Date(inspectingRun.finished_at).toLocaleString(dateFmt)}
                      mono
                    />
                    <DetailField
                      label={isIt ? 'Durata' : 'Duration'}
                      value={durationMs !== null ? `${durationMs} ms` : undefined}
                      mono
                    />
                  </DetailGrid>
                </DetailSection>

                <DetailSection
                  title={isIt ? 'Metriche & Integrità' : 'Metrics & Integrity'}
                  noDivider={!inspectingRun.error_summary}
                >
                  <DetailGrid>
                    <DetailField
                      label={isIt ? 'Righe lette' : 'Rows Read'}
                      value={inspectingRun.rows_read.toLocaleString(dateFmt)}
                      mono
                    />
                    <DetailField
                      label={isIt ? 'Righe valide' : 'Rows Valid'}
                      value={inspectingRun.rows_valid.toLocaleString(dateFmt)}
                      mono
                    />
                    <DetailField
                      label={isIt ? 'In quarantena' : 'Quarantined'}
                      value={inspectingRun.rows_quarantined.toLocaleString(dateFmt)}
                      mono
                      valueClassName={
                        inspectingRun.rows_quarantined > 0 ? 'font-semibold text-amber-700 dark:text-amber-400' : ''
                      }
                    />
                    <DetailField
                      label={isIt ? 'Impronta file (SHA-256)' : 'Payload SHA-256'}
                      value={inspectingRun.payload_sha256}
                      mono
                      copyValue={inspectingRun.payload_sha256}
                      fullWidth
                    />
                  </DetailGrid>
                </DetailSection>

                {inspectingRun.error_summary && (
                  <DetailSection title={isIt ? 'Dettaglio Errore' : 'Error Summary'} noDivider>
                    <DetailCodeBlock content={inspectingRun.error_summary} />
                  </DetailSection>
                )}
              </div>
            );
          })()}
      </RightDrawer>
    </>
  );
}
