import { Workflow } from 'lucide-react';
import { formatRunStatus } from '../../utils/formatters';
import { Button, DetailField, DetailGrid, DetailSection, DetailStatus, RightDrawer } from '../ui';
import type { UseDashboardModel } from './useDashboard';

export function SourceInspectorDrawer({ vm }: { vm: UseDashboardModel }) {
  const { locale, t, inspectingSource, setInspectingSource, dateFmt, onNavigate } = vm;
  return (
    <>
      {/* Read-only Source Health Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingSource)}
        onClose={() => setInspectingSource(null)}
        title={inspectingSource?.name ?? (locale === 'it' ? 'Dettaglio Sorgente' : 'Source Health')}
        subtitle={
          inspectingSource
            ? `${inspectingSource.id} · ${inspectingSource.connector.toUpperCase()} (${inspectingSource.format.toUpperCase()})`
            : undefined
        }
        footer={
          inspectingSource ? (
            <div className="flex items-center justify-end gap-2">
              <Button variant="secondary" onClick={() => setInspectingSource(null)}>
                {t.common.close}
              </Button>
              <Button
                variant="secondary"
                icon={<Workflow className="h-3.5 w-3.5" />}
                onClick={() => {
                  setInspectingSource(null);
                  onNavigate('sources');
                }}
              >
                {t.dashboard.openSources}
              </Button>
            </div>
          ) : undefined
        }
      >
        {inspectingSource && (
          <div className="space-y-5">
            <DetailSection title={locale === 'it' ? 'Configurazione' : 'Configuration'}>
              <DetailGrid>
                <DetailField
                  label={locale === 'it' ? 'ID Sorgente' : 'Source ID'}
                  value={inspectingSource.id}
                  mono
                  copyValue={inspectingSource.id}
                />
                <DetailField
                  label={locale === 'it' ? 'Stato Sorgente' : 'Source Status'}
                  value={
                    <div className="flex flex-wrap items-center gap-2">
                      <DetailStatus
                        tone={inspectingSource.enabled ? 'emerald' : 'slate'}
                        label={inspectingSource.enabled ? t.common.active : t.common.paused}
                      />
                      {inspectingSource.isLocked && (
                        <DetailStatus tone="amber" label={locale === 'it' ? 'BLOCCATA' : 'LOCKED'} />
                      )}
                    </div>
                  }
                />
                <DetailField
                  label={t.dashboard.colConnector}
                  value={`${inspectingSource.connector.toUpperCase()} · ${inspectingSource.format.toUpperCase()}`}
                  mono
                />
                <DetailField label={t.dashboard.colSchedule} value={inspectingSource.schedule} mono />
                <DetailField
                  label={locale === 'it' ? 'Dataset Destinazione' : 'Target Dataset'}
                  value={inspectingSource.targetTable}
                  mono
                  fullWidth
                />
              </DetailGrid>
            </DetailSection>

            <DetailSection title={locale === 'it' ? 'Salute & Esecuzioni' : 'Health & Executions'} noDivider>
              <DetailGrid>
                <DetailField
                  label={t.dashboard.colLastStatus}
                  value={
                    <DetailStatus
                      tone={
                        inspectingSource.lastRunStatus === 'SUCCESS'
                          ? 'emerald'
                          : inspectingSource.lastRunStatus === 'PARTIAL'
                            ? 'amber'
                            : inspectingSource.lastRunStatus === 'FAILED'
                              ? 'red'
                              : 'slate'
                      }
                      label={formatRunStatus(inspectingSource.lastRunStatus, locale)}
                    />
                  }
                />
                <DetailField
                  label={locale === 'it' ? 'Ultimo Run' : 'Last Run At'}
                  value={
                    inspectingSource.lastRunAt
                      ? new Date(inspectingSource.lastRunAt).toLocaleString(dateFmt)
                      : undefined
                  }
                  mono
                />
                <DetailField
                  label={locale === 'it' ? 'Totale Run' : 'Total Runs'}
                  value={inspectingSource.totalRuns.toLocaleString(dateFmt)}
                  mono
                />
                <DetailField
                  label={t.dashboard.colQuarantine}
                  value={inspectingSource.openQuarantine.toLocaleString(dateFmt)}
                  mono
                  valueClassName={
                    inspectingSource.openQuarantine > 0 ? 'font-semibold text-amber-700 dark:text-amber-400' : ''
                  }
                />
                <DetailField
                  label={locale === 'it' ? 'Ultime righe valide' : 'Last Valid Rows'}
                  value={inspectingSource.lastRowsValid.toLocaleString(dateFmt)}
                  mono
                />
                <DetailField
                  label={locale === 'it' ? 'Ultime in quarantena' : 'Last Quarantined'}
                  value={inspectingSource.lastRowsQuarantined.toLocaleString(dateFmt)}
                  mono
                />
              </DetailGrid>
            </DetailSection>
          </div>
        )}
      </RightDrawer>
    </>
  );
}
