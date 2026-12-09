import { Pencil } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import type { CollectorJobRecord, CollectorSourceRecord, ScheduleCalendarRecord } from '../../types/collector';
import { formatRunStatus } from '../../utils/formatters';
import { formatRelativeTime, getJobScheduleSummary } from '../shared/scheduleHelpers';
import { Button, DetailField, DetailGrid, DetailSection, DetailStatus, RightDrawer } from '../ui';

interface ScheduleDetailDrawerProps {
  job: CollectorJobRecord | null;
  engineEnabled: boolean;
  canManage: boolean;
  sourceMap: Map<string, CollectorSourceRecord>;
  calendarMap: Map<string, ScheduleCalendarRecord>;
  onClose: () => void;
  onEdit: (job: CollectorJobRecord) => void;
}

export function ScheduleDetailDrawer({
  job,
  engineEnabled,
  canManage,
  sourceMap,
  calendarMap,
  onClose,
  onEdit,
}: ScheduleDetailDrawerProps) {
  const { locale, t } = useI18n();
  const isIt = locale === 'it';
  const dateFmt = isIt ? 'it-IT' : 'en-US';

  return (
    <RightDrawer
      open={Boolean(job)}
      onClose={onClose}
      title={job?.name ?? (isIt ? 'Dettaglio Pianificazione' : 'Schedule Details')}
      subtitle={job ? `${job.cronExpression} · ${getJobScheduleSummary(job, isIt)}` : undefined}
      footer={
        job ? (
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              {t.common.close}
            </Button>
            {canManage && (
              <Button
                variant="primary"
                icon={<Pencil className="h-3.5 w-3.5" />}
                onClick={() => {
                  const target = job;
                  onClose();
                  onEdit(target);
                }}
              >
                {isIt ? 'Modifica pianificazione' : 'Edit Schedule'}
              </Button>
            )}
          </div>
        ) : undefined
      }
    >
      {job &&
        (() => {
          const src = sourceMap.get(job.sourceId);
          const linkedCals = (job.scheduleConfig?.calendarIds ?? []).map((id) => calendarMap.get(id)?.name ?? id);
          return (
            <div className="space-y-5">
              <DetailSection title={isIt ? 'Pianificazione Temporale' : 'Timing & Frequency'}>
                <DetailGrid>
                  <DetailField
                    label={t.jobsView.fieldCron}
                    value={job.cronExpression}
                    mono
                    copyValue={job.cronExpression}
                  />
                  <DetailField
                    label={isIt ? 'Fuso orario' : 'Timezone'}
                    value={job.scheduleConfig?.timezone ?? 'Europe/Rome'}
                    mono
                  />
                  <DetailField
                    label={isIt ? 'Frequenza leggibile' : 'Human Schedule'}
                    value={getJobScheduleSummary(job, isIt)}
                    fullWidth
                  />
                  <DetailField
                    label={t.scheduler.colNextRun}
                    value={
                      engineEnabled && job.enabled && job.nextRunAt
                        ? `${new Date(job.nextRunAt).toLocaleString(dateFmt)} (${formatRelativeTime(job.nextRunAt, isIt)})`
                        : !engineEnabled
                          ? isIt
                            ? 'Motore globale in pausa'
                            : 'Global engine paused'
                          : isIt
                            ? 'Job in pausa'
                            : 'Job paused'
                    }
                    mono
                    fullWidth
                  />
                  <DetailField
                    label={isIt ? 'Calendari collegati' : 'Linked Calendars'}
                    value={linkedCals.length > 0 ? linkedCals.join(' · ') : '—'}
                    fullWidth
                  />
                  <DetailField
                    label={isIt ? 'Eccezioni locali' : 'Local Exceptions'}
                    value={String(job.scheduleConfig?.exceptions.length ?? 0)}
                    mono
                  />
                  <DetailField
                    label={t.jobsView.colStatus}
                    value={
                      <DetailStatus
                        tone={job.enabled ? 'emerald' : 'slate'}
                        label={job.enabled ? t.common.active : t.common.paused}
                      />
                    }
                  />
                </DetailGrid>
              </DetailSection>

              {job.upcomingRuns && job.upcomingRuns.length > 0 && (
                <DetailSection title={isIt ? 'Prossime 5 esecuzioni stimate' : 'Next 5 Estimated Runs'}>
                  <ul className="space-y-1 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                    {job.upcomingRuns.map((run) => (
                      <li key={run.runAt} className="flex items-center justify-between">
                        <span>{run.localLabel}</span>
                        {run.source === 'extra_exception' && (
                          <span className="font-sans text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            {isIt ? 'Run extra' : 'Extra run'}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </DetailSection>
              )}

              <DetailSection title={isIt ? 'Job & Sorgente Collegati' : 'Linked Job & Source'} noDivider>
                <DetailGrid>
                  <DetailField label={isIt ? 'ID Job' : 'Job ID'} value={job.id} mono copyValue={job.id} />
                  <DetailField
                    label={t.jobsView.colMode}
                    value={
                      job.mode === 'incremental'
                        ? t.jobsView.modeIncremental
                        : job.mode === 'aggregate'
                          ? t.jobsView.modeAggregate
                          : t.jobsView.modeLatest
                    }
                  />
                  <DetailField
                    label={t.jobsView.colSource}
                    value={src ? `${src.name} (${job.sourceId})` : job.sourceId}
                    fullWidth
                  />
                  <DetailField
                    label={t.jobsView.colLastRun}
                    value={
                      job.lastRunAt
                        ? `${formatRunStatus(job.lastStatus, locale)} · ${new Date(job.lastRunAt).toLocaleString(dateFmt)}`
                        : undefined
                    }
                    fullWidth
                  />
                </DetailGrid>
              </DetailSection>
            </div>
          );
        })()}
    </RightDrawer>
  );
}
