import { Pencil } from 'lucide-react';
import { formatRunStatus } from '../../utils/formatters';
import { Button, DetailField, DetailGrid, DetailSection, DetailStatus, RightDrawer } from '../ui';
import type { UseJobsModel } from './useJobs';

export function JobInspectorDrawer({ vm }: { vm: UseJobsModel }) {
  const {
    locale,
    t,
    canManage,
    dateFmt,
    calendars,
    inspectingJob,
    setInspectingJob,
    sourceMap,
    openEditDrawer,
    modeLabel,
  } = vm;
  return (
    <>
      {/* Read-only Job Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingJob)}
        onClose={() => setInspectingJob(null)}
        title={inspectingJob?.name ?? (locale === 'it' ? 'Dettaglio Job' : 'Job Details')}
        subtitle={inspectingJob ? `${inspectingJob.sourceId} · ${inspectingJob.mode.toUpperCase()}` : undefined}
        footer={
          inspectingJob ? (
            <div className="flex items-center justify-end gap-2">
              <Button variant="secondary" onClick={() => setInspectingJob(null)}>
                {t.common.close}
              </Button>
              {canManage && (
                <Button
                  variant="primary"
                  icon={<Pencil className="h-3.5 w-3.5" />}
                  onClick={() => {
                    const target = inspectingJob;
                    setInspectingJob(null);
                    openEditDrawer(target);
                  }}
                >
                  {t.jobsView.actionEdit}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {inspectingJob &&
          (() => {
            const src = sourceMap.get(inspectingJob.sourceId);
            return (
              <div className="space-y-5">
                <DetailSection title={locale === 'it' ? 'Panoramica' : 'Overview'}>
                  <DetailGrid>
                    <DetailField label="Job ID" value={inspectingJob.id} mono copyValue={inspectingJob.id} />
                    <DetailField
                      label={t.jobsView.colStatus}
                      value={
                        <DetailStatus
                          tone={inspectingJob.enabled ? 'emerald' : 'slate'}
                          label={inspectingJob.enabled ? t.common.active : t.common.paused}
                        />
                      }
                    />
                    <DetailField
                      label={t.jobsView.colSource}
                      value={src ? `${src.name} (${inspectingJob.sourceId})` : inspectingJob.sourceId}
                      fullWidth
                    />
                    <DetailField
                      label={locale === 'it' ? 'Descrizione' : 'Description'}
                      value={inspectingJob.description}
                      fullWidth
                    />
                  </DetailGrid>
                </DetailSection>

                <DetailSection title={locale === 'it' ? 'Regole di Estrazione & Filtri' : 'Extraction Rules & Filters'}>
                  <DetailGrid>
                    <DetailField
                      label={t.jobsView.colMode}
                      value={`${inspectingJob.mode.toUpperCase()} — ${modeLabel(inspectingJob.mode)}`}
                    />
                    <DetailField
                      label={locale === 'it' ? 'Scansione' : 'Scan Scope'}
                      value={
                        inspectingJob.recursive
                          ? locale === 'it'
                            ? 'Ricorsiva (sottocartelle incluse)'
                            : 'Recursive (subfolders included)'
                          : locale === 'it'
                            ? 'Solo cartella root'
                            : 'Root folder only'
                      }
                    />
                    <DetailField
                      label={locale === 'it' ? 'Percorso Base' : 'Base Path'}
                      value={inspectingJob.basePath}
                      mono
                      copyValue={inspectingJob.basePath}
                      fullWidth
                    />
                    <DetailField
                      label={locale === 'it' ? 'Filtro Inclusione' : 'Include Pattern'}
                      value={inspectingJob.includeRegex}
                      mono
                      copyValue={inspectingJob.includeRegex}
                      fullWidth
                    />
                    <DetailField
                      label={locale === 'it' ? 'Filtro Esclusione' : 'Exclude Pattern'}
                      value={inspectingJob.excludeRegex}
                      mono
                      copyValue={inspectingJob.excludeRegex}
                      fullWidth
                    />
                    <DetailField
                      label={locale === 'it' ? 'Formati accettati' : 'Accepted Formats'}
                      value={inspectingJob.fileFormats.map((f) => f.toUpperCase()).join(' · ')}
                      mono
                      fullWidth
                    />
                  </DetailGrid>
                </DetailSection>

                <DetailSection
                  title={locale === 'it' ? 'Lettura File, Tentativi & Pianificazione' : 'Parser, Retry & Schedule'}
                  noDivider
                >
                  <DetailGrid>
                    <DetailField
                      label={locale === 'it' ? 'Delimitatore' : 'Delimiter'}
                      value={inspectingJob.parserOptions?.delimiter || (locale === 'it' ? 'automatico' : 'auto')}
                      mono
                    />
                    <DetailField
                      label={locale === 'it' ? 'Foglio Excel' : 'Excel Sheet'}
                      value={inspectingJob.parserOptions?.sheetName || '—'}
                      mono
                    />
                    <DetailField
                      label={locale === 'it' ? 'Righe da saltare' : 'Skip Rows'}
                      value={String(inspectingJob.parserOptions?.skipRows ?? 0)}
                      mono
                    />
                    <DetailField
                      label={locale === 'it' ? 'Estrai Archivi ZIP' : 'Unpack Archives'}
                      value={
                        inspectingJob.parserOptions?.unpackArchives
                          ? locale === 'it'
                            ? 'Attivo'
                            : 'Enabled'
                          : locale === 'it'
                            ? 'Disattivo'
                            : 'Disabled'
                      }
                    />
                    <DetailField
                      label={locale === 'it' ? 'Tentativi / Timeout' : 'Retry / Timeout'}
                      value={`${inspectingJob.retryMax}x · ${inspectingJob.timeoutSeconds}s`}
                      mono
                    />
                    <DetailField
                      label={locale === 'it' ? 'Pianificazione' : 'Schedule'}
                      value={
                        locale === 'it'
                          ? inspectingJob.scheduleSummaryIt || inspectingJob.cronExpression
                          : inspectingJob.scheduleSummaryEn || inspectingJob.cronExpression
                      }
                      fullWidth
                    />
                    <DetailField
                      label={locale === 'it' ? 'Espressione Cron & Timezone' : 'Cron & Timezone'}
                      value={`${inspectingJob.cronExpression} · ${inspectingJob.scheduleConfig?.timezone ?? 'Europe/Rome'}`}
                      mono
                      copyValue={inspectingJob.cronExpression}
                      fullWidth
                    />
                    {inspectingJob.scheduleConfig && inspectingJob.scheduleConfig.calendarIds.length > 0 && (
                      <DetailField
                        label={locale === 'it' ? 'Calendari operativi' : 'Operational Calendars'}
                        value={inspectingJob.scheduleConfig.calendarIds
                          .map((id) => calendars.find((c) => c.id === id)?.name ?? id)
                          .join(' · ')}
                        fullWidth
                      />
                    )}
                    {inspectingJob.scheduleConfig && inspectingJob.scheduleConfig.exceptions.length > 0 && (
                      <DetailField
                        label={locale === 'it' ? 'Eccezioni locali' : 'Local Exceptions'}
                        value={`${inspectingJob.scheduleConfig.exceptions.length} ${locale === 'it' ? 'regole attive' : 'active rules'}`}
                        fullWidth
                      />
                    )}
                    <DetailField
                      label={t.jobsView.colLastRun}
                      value={
                        inspectingJob.lastRunAt
                          ? `${inspectingJob.lastStatus ? formatRunStatus(inspectingJob.lastStatus, locale) : '—'} · ${new Date(inspectingJob.lastRunAt).toLocaleString(dateFmt)}`
                          : undefined
                      }
                      mono
                      fullWidth
                    />
                  </DetailGrid>
                </DetailSection>
              </div>
            );
          })()}
      </RightDrawer>
    </>
  );
}
