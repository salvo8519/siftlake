import { Clock, Sparkles, Terminal } from 'lucide-react';
import { CalendarsSection } from './visualSchedule/CalendarsSection';
import { LocalExceptionsSection } from './visualSchedule/LocalExceptionsSection';
import { ScheduleModeBody } from './visualSchedule/ScheduleModeBody';
import { SchedulePreviewPanel } from './visualSchedule/SchedulePreviewPanel';
import type { VisualScheduleBuilderProps } from './visualSchedule/shared';
import { useVisualScheduleBuilder } from './visualSchedule/useVisualScheduleBuilder';

export {
  clientVisualConfigToCron,
  createClientDefaultScheduleConfig,
  formatCalendarKindLabel,
  SCHEDULE_TIMEZONES,
} from './visualSchedule/shared';

export function VisualScheduleBuilder({
  cronExpression,
  scheduleConfig,
  calendars,
  onChange,
  onManageCalendars,
}: VisualScheduleBuilderProps) {
  const vm = useVisualScheduleBuilder({ cronExpression, scheduleConfig, calendars, onChange, onManageCalendars });
  const { isIt, switchMode } = vm;

  return (
    <div className="rounded-lg border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa] dark:bg-[#0f141a]/70 p-3.5 space-y-4">
      {/* Header + Segmented Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
            {isIt ? 'Pianificazione & Calendari' : 'Schedule & Calendars'}
          </span>
        </div>

        <div
          className="inline-flex rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] p-0.5"
          role="tablist"
          aria-label={isIt ? 'Modalità pianificazione' : 'Schedule mode'}
        >
          <button
            type="button"
            role="tab"
            aria-selected={scheduleConfig.mode === 'visual'}
            onClick={() => switchMode('visual')}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
              scheduleConfig.mode === 'visual'
                ? 'bg-blue-700 text-white dark:bg-blue-600'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Sparkles className="h-3 w-3" />
            <span>{isIt ? 'Visuale' : 'Visual'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scheduleConfig.mode === 'cron'}
            onClick={() => switchMode('cron')}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
              scheduleConfig.mode === 'cron'
                ? 'bg-blue-700 text-white dark:bg-blue-600'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Terminal className="h-3 w-3" />
            <span>{isIt ? 'Cron avanzato' : 'Advanced Cron'}</span>
          </button>
        </div>
      </div>

      <ScheduleModeBody vm={vm} />

      <CalendarsSection vm={vm} />

      <LocalExceptionsSection vm={vm} />

      <SchedulePreviewPanel vm={vm} />
    </div>
  );
}
