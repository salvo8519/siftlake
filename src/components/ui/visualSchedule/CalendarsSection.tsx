import { Calendar } from 'lucide-react';
import { formatCalendarKindLabel } from './shared';
import type { UseVisualScheduleBuilderModel } from './useVisualScheduleBuilder';

export function CalendarsSection({ vm }: { vm: UseVisualScheduleBuilderModel }) {
  const { isIt, toggleCalendar, scheduleConfig, calendars, onManageCalendars } = vm;
  return (
    <>
      {/* Reusable Operational Calendars */}
      <div className="border-t border-[#dde3ec] dark:border-[#293545] pt-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
            <Calendar className="h-3.5 w-3.5 text-slate-400" />
            <span>{isIt ? 'Calendari operativi associati' : 'Linked operational calendars'}</span>
          </span>
          {onManageCalendars && (
            <button
              type="button"
              onClick={onManageCalendars}
              className="text-[11px] font-medium text-blue-700 hover:underline dark:text-blue-400"
            >
              {isIt ? 'Gestisci calendari' : 'Manage calendars'}
            </button>
          )}
        </div>

        {calendars.length === 0 ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {isIt ? 'Nessun calendario operativo configurato.' : 'No operational calendars configured.'}
          </p>
        ) : (
          <div className="grid gap-1.5 sm:grid-cols-2">
            {calendars.map((cal) => {
              const checked = scheduleConfig.calendarIds.includes(cal.id);
              return (
                <label
                  key={cal.id}
                  className={`flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-2 transition-colors ${
                    checked
                      ? 'border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-500/10'
                      : 'border-[#dde3ec] bg-white hover:bg-slate-50 dark:border-[#293545] dark:bg-[#161d26] dark:hover:bg-[#1e2733]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCalendar(cal.id)}
                    className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-700 dark:border-[#293545]"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11px] font-medium text-slate-800 dark:text-slate-200">
                      {cal.name}
                    </span>
                    <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                      {formatCalendarKindLabel(cal.kind, isIt)} · {cal.rules.length} {isIt ? 'regole' : 'rules'}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
