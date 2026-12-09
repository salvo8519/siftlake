import { ArrowRightLeft, Pencil } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import type { CollectorSourceRecord, DemoLockRecord, DemoRunRecord } from '../../types/collector';
import { formatRunStatus } from '../../utils/formatters';
import { Button, DetailField, DetailGrid, DetailSection, DetailStatus, RightDrawer } from '../ui';

interface SourceDetailDrawerProps {
  source: CollectorSourceRecord | null;
  lockMap: Map<string, DemoLockRecord>;
  latestRunBySource: Map<string, DemoRunRecord>;
  canManage: boolean;
  onClose: () => void;
  onOpenMapping: (src: CollectorSourceRecord) => void;
  onEdit: (src: CollectorSourceRecord) => void;
}

export function SourceDetailDrawer({
  source,
  lockMap,
  latestRunBySource,
  canManage,
  onClose,
  onOpenMapping,
  onEdit,
}: SourceDetailDrawerProps) {
  const { locale, t } = useI18n();
  const fmt = locale === 'it' ? 'it-IT' : 'en-US';

  return (
    <RightDrawer
      open={Boolean(source)}
      onClose={onClose}
      title={source?.name ?? (locale === 'it' ? 'Dettaglio Sorgente' : 'Source Details')}
      subtitle={
        source ? `${source.id} · ${source.connector.toUpperCase()} (${source.format.toUpperCase()})` : undefined
      }
      footer={
        source ? (
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              {t.common.close}
            </Button>
            {canManage && (
              <Button
                variant="secondary"
                icon={<ArrowRightLeft className="h-3.5 w-3.5" />}
                onClick={() => {
                  const target = source;
                  onClose();
                  onOpenMapping(target);
                }}
              >
                {t.sources.actionMapping}
              </Button>
            )}
            {canManage && (
              <Button
                variant="primary"
                icon={<Pencil className="h-3.5 w-3.5" />}
                onClick={() => {
                  const target = source;
                  onClose();
                  onEdit(target);
                }}
              >
                {t.sources.actionEdit}
              </Button>
            )}
          </div>
        ) : undefined
      }
    >
      {source &&
        (() => {
          const lock = lockMap.get(source.id);
          const isLocked = Boolean(lock?.active && new Date(lock.expires_at).getTime() > Date.now());
          const lastRun = latestRunBySource.get(source.id);

          return (
            <div className="space-y-5">
              <DetailSection title={locale === 'it' ? 'Identità & Stato' : 'Identity & Status'}>
                <DetailGrid>
                  <DetailField label="Source ID" value={source.id} mono copyValue={source.id} />
                  <DetailField
                    label={t.sources.colStatus}
                    value={
                      <div className="flex flex-wrap items-center gap-2">
                        <DetailStatus
                          tone={source.enabled ? 'emerald' : 'slate'}
                          label={source.enabled ? t.common.active : t.common.paused}
                        />
                        {isLocked && <DetailStatus tone="amber" label={t.sources.lockedBadge} />}
                      </div>
                    }
                  />
                  <DetailField
                    label={locale === 'it' ? 'Descrizione' : 'Description'}
                    value={source.description}
                    fullWidth
                  />
                </DetailGrid>
              </DetailSection>

              <DetailSection title={locale === 'it' ? 'Connettore & Destinazione' : 'Connector & Target'}>
                <DetailGrid>
                  <DetailField
                    label={locale === 'it' ? 'Connettore' : 'Connector'}
                    value={source.connector.toUpperCase()}
                    mono
                  />
                  <DetailField
                    label={locale === 'it' ? 'Formato' : 'Format'}
                    value={source.format.toUpperCase()}
                    mono
                  />
                  <DetailField
                    label={locale === 'it' ? 'Endpoint / Percorso' : 'Endpoint / Path'}
                    value={source.endpointOrPath}
                    mono
                    copyValue={source.endpointOrPath}
                    fullWidth
                  />
                  <DetailField
                    label={t.sources.colTarget}
                    value={source.targetTable}
                    mono
                    copyValue={source.targetTable}
                  />
                  <DetailField
                    label={locale === 'it' ? 'Chiave Conflitto' : 'Conflict Key'}
                    value={source.conflictKey}
                    mono
                  />
                  <DetailField label="Batch Size" value={source.batchSize.toLocaleString(fmt)} mono />
                  <DetailField label="Schedule Cron" value={source.schedule} mono />
                </DetailGrid>
              </DetailSection>

              <DetailSection
                title={locale === 'it' ? 'Ultima Esecuzione & Audit' : 'Latest Execution & Audit'}
                noDivider
              >
                <DetailGrid>
                  <DetailField
                    label={t.sources.colLastRun}
                    value={
                      lastRun ? (
                        <DetailStatus
                          tone={
                            lastRun.status === 'SUCCESS'
                              ? 'emerald'
                              : lastRun.status === 'PARTIAL'
                                ? 'amber'
                                : lastRun.status === 'FAILED'
                                  ? 'red'
                                  : 'slate'
                          }
                          label={`${formatRunStatus(lastRun.status, locale)} (${lastRun.rows_valid}/${lastRun.rows_read})`}
                        />
                      ) : undefined
                    }
                  />
                  <DetailField
                    label={locale === 'it' ? 'Completato il' : 'Finished At'}
                    value={lastRun?.finished_at ? new Date(lastRun.finished_at).toLocaleString(fmt) : undefined}
                    mono
                  />
                  <DetailField
                    label={locale === 'it' ? 'Creato il' : 'Created At'}
                    value={source.createdAt ? new Date(source.createdAt).toLocaleString(fmt) : undefined}
                    mono
                  />
                  <DetailField
                    label={locale === 'it' ? 'Aggiornato il' : 'Updated At'}
                    value={source.updatedAt ? new Date(source.updatedAt).toLocaleString(fmt) : undefined}
                    mono
                  />
                </DetailGrid>
              </DetailSection>
            </div>
          );
        })()}
    </RightDrawer>
  );
}
