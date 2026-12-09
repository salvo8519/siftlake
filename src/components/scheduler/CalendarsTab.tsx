import { Pencil, Trash2 } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import type { ScheduleCalendarRecord } from '../../types/collector';
import { formatCalendarKindLabel, RowActionMenu, SectionCard } from '../ui';

interface CalendarsTabProps {
  calendars: ScheduleCalendarRecord[];
  canManage: boolean;
  onEditCalendar: (cal: ScheduleCalendarRecord) => void;
  onDeleteCalendar: (cal: ScheduleCalendarRecord) => void;
}

export function CalendarsTab({ calendars, canManage, onEditCalendar, onDeleteCalendar }: CalendarsTabProps) {
  const { locale, t } = useI18n();
  const isIt = locale === 'it';

  return (
    <SectionCard
      title={isIt ? 'Calendari operativi riutilizzabili' : 'Reusable Operational Calendars'}
      subtitle={
        isIt
          ? 'Definisci festività aziendali, finestre di manutenzione o giorni non operativi da associare a più job.'
          : 'Define company holidays, maintenance windows, or non-working days shared across multiple jobs.'
      }
      noPadding
      overflowHidden
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="border-b border-[#dde3ec] bg-[#eef2f6]/80 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:border-[#293545] dark:bg-[#1e2733]/90 dark:text-slate-300">
            <tr>
              <th className="px-4 py-2.5">{isIt ? 'Calendario' : 'Calendar'}</th>
              <th className="px-4 py-2.5">{isIt ? 'Tipologia' : 'Type'}</th>
              <th className="px-4 py-2.5">{isIt ? 'Fuso orario' : 'Timezone'}</th>
              <th className="px-4 py-2.5">{isIt ? 'Regole' : 'Rules'}</th>
              <th className="px-4 py-2.5">{isIt ? 'Job collegati' : 'Linked Jobs'}</th>
              <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
            {calendars.map((cal) => (
              <tr key={cal.id} className="transition-colors hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]">
                <td className="px-4 py-3">
                  <p className="font-medium text-slate-900 dark:text-slate-100">{cal.name}</p>
                  <p className="max-w-[300px] truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {cal.description || cal.id}
                  </p>
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                  {formatCalendarKindLabel(cal.kind, isIt)}
                </td>
                <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-300">
                  {cal.timezone}
                </td>
                <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200">
                  {cal.rules.length}
                </td>
                <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200">
                  {cal.linkedJobsCount ?? 0}
                </td>
                <td className="px-4 py-3 text-right">
                  {canManage ? (
                    <RowActionMenu
                      ariaLabel={`${t.common.actions} ${cal.name}`}
                      items={[
                        {
                          id: 'edit-cal',
                          label: t.common.edit,
                          icon: <Pencil className="h-3.5 w-3.5" />,
                          onClick: () => onEditCalendar(cal),
                        },
                        {
                          id: 'delete-cal',
                          label: t.common.delete,
                          icon: <Trash2 className="h-3.5 w-3.5" />,
                          danger: true,
                          dividerBefore: true,
                          onClick: () => onDeleteCalendar(cal),
                        },
                      ]}
                    />
                  ) : (
                    <span className="text-[11px] text-slate-400">—</span>
                  )}
                </td>
              </tr>
            ))}
            {calendars.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                  {t.common.noData}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}
