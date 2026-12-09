import { CalendarClock, Clock } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type { CollectorJobRecord, JobScheduleConfig, ScheduleCalendarRecord } from '../../types/collector';
import { Button, createClientDefaultScheduleConfig, RightDrawer, useToast, VisualScheduleBuilder } from '../ui';

interface ScheduleEditDrawerProps {
  job: CollectorJobRecord | null;
  calendars: ScheduleCalendarRecord[];
  onClose: () => void;
  onManageCalendars: () => void;
  onSaved: () => Promise<void>;
}

export function ScheduleEditDrawer({ job, calendars, onClose, onManageCalendars, onSaved }: ScheduleEditDrawerProps) {
  const { authFetch } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();
  const isIt = locale === 'it';

  const [fCron, setFCron] = useState('0 */6 * * *');
  const [fScheduleConfig, setFScheduleConfig] = useState<JobScheduleConfig>(() =>
    createClientDefaultScheduleConfig('0 */6 * * *'),
  );
  const [fEnabled, setFEnabled] = useState(true);
  const [savingCron, setSavingCron] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!job) return;
    setFCron(job.cronExpression);
    setFScheduleConfig(job.scheduleConfig ?? createClientDefaultScheduleConfig(job.cronExpression));
    setFEnabled(job.enabled);
    setFormError(null);
  }, [job]);

  const handleSaveSchedule = async (e: FormEvent) => {
    e.preventDefault();
    if (!job) return;
    if (!fCron.trim()) {
      setFormError(isIt ? 'Inserisci una pianificazione valida.' : 'Enter a valid schedule.');
      return;
    }
    setSavingCron(true);
    setFormError(null);
    try {
      const res = await authFetch(`/api/jobs/${encodeURIComponent(job.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cronExpression: fCron.trim(),
          scheduleConfig: fScheduleConfig,
          enabled: fEnabled,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(body.error ?? `HTTP ${res.status}`);
        return;
      }
      pushToast(
        'success',
        isIt
          ? `Pianificazione '${job.name}' aggiornata (${fCron.trim()}).`
          : `Schedule for '${job.name}' updated (${fCron.trim()}).`,
      );
      onClose();
      await onSaved();
    } finally {
      setSavingCron(false);
    }
  };

  return (
    <RightDrawer
      open={Boolean(job)}
      onClose={onClose}
      title={isIt ? 'Modifica pianificazione' : 'Edit Schedule'}
      subtitle={job ? `${job.name} (${job.sourceId})` : undefined}
      widthClass="max-w-2xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="scheduler-cron-form"
            loading={savingCron}
            icon={<CalendarClock className="h-3.5 w-3.5" />}
          >
            {savingCron ? t.common.saving : t.common.save}
          </Button>
        </>
      }
    >
      <form id="scheduler-cron-form" onSubmit={(e) => void handleSaveSchedule(e)} className="space-y-4">
        {formError && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {formError}
          </div>
        )}

        <VisualScheduleBuilder
          cronExpression={fCron}
          scheduleConfig={fScheduleConfig}
          calendars={calendars}
          onChange={(nextCron, nextCfg) => {
            setFCron(nextCron);
            setFScheduleConfig(nextCfg);
          }}
          onManageCalendars={onManageCalendars}
        />

        <label className="flex items-center gap-2.5 pt-1 text-xs text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={fEnabled}
            onChange={(e) => setFEnabled(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-blue-700 dark:border-[#293545]"
          />
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-slate-400" />
            <span>{isIt ? 'Pianificazione attiva per questo job' : 'Schedule active for this job'}</span>
          </span>
        </label>
      </form>
    </RightDrawer>
  );
}
