import { CalendarOff, Plus, Trash2 } from 'lucide-react';
import type { JobScheduleException } from '../../../types/collector';
import { Button, FormInput, FormSelect } from '../ErpControls';
import { WEEKDAY_ORDER } from './shared';
import type { UseVisualScheduleBuilderModel } from './useVisualScheduleBuilder';

export function LocalExceptionsSection({ vm }: { vm: UseVisualScheduleBuilderModel }) {
  const {
    isIt,
    dayNames,
    exType,
    setExType,
    exDate,
    setExDate,
    exStartDate,
    setExStartDate,
    exEndDate,
    setExEndDate,
    exTime,
    setExTime,
    exStartTime,
    setExStartTime,
    exEndTime,
    setExEndTime,
    exWeekdays,
    setExWeekdays,
    exReason,
    setExReason,
    handleAddException,
    handleRemoveException,
    describeException,
    scheduleConfig,
  } = vm;
  return (
    <>
      {/* Per-Job Local Exceptions */}
      <div className="border-t border-[#dde3ec] dark:border-[#293545] pt-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
            <CalendarOff className="h-3.5 w-3.5 text-slate-400" />
            <span>
              {isIt ? 'Eccezioni locali di questo job' : 'Per-job local exceptions'}
              {scheduleConfig.exceptions.length > 0 ? ` (${scheduleConfig.exceptions.length})` : ''}
            </span>
          </span>
        </div>

        {scheduleConfig.exceptions.length > 0 && (
          <div className="divide-y divide-[#e9eef5] rounded-md border border-[#dde3ec] bg-white dark:divide-[#1e2836] dark:border-[#293545] dark:bg-[#161d26]">
            {scheduleConfig.exceptions.map((ex) => (
              <div key={ex.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]">
                <div className="min-w-0">
                  <span
                    className={`font-mono font-medium ${
                      ex.type === 'include_date'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {describeException(ex)}
                  </span>
                  {ex.reason && <span className="ml-2 text-slate-500 dark:text-slate-400">· {ex.reason}</span>}
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveException(ex.id)}
                  aria-label={isIt ? 'Rimuovi eccezione' : 'Remove exception'}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Inline composer */}
        <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] p-2.5 space-y-2">
          <div className="grid gap-2 sm:grid-cols-3">
            <FormSelect value={exType} onChange={(e) => setExType(e.target.value as JobScheduleException['type'])}>
              <option value="exclude_date">{isIt ? 'Escludi data singola' : 'Exclude single date'}</option>
              <option value="exclude_range">{isIt ? 'Escludi intervallo date' : 'Exclude date range'}</option>
              <option value="blackout_window">{isIt ? 'Finestra blackout oraria' : 'Blackout time window'}</option>
              <option value="include_date">{isIt ? 'Esecuzione extra forzata' : 'Extra forced run'}</option>
            </FormSelect>

            {exType === 'exclude_date' && (
              <FormInput
                type="date"
                value={exDate}
                onChange={(e) => setExDate(e.target.value)}
                className="font-mono tabular-nums"
              />
            )}

            {exType === 'include_date' && (
              <div className="flex items-center gap-1.5">
                <FormInput
                  type="date"
                  value={exDate}
                  onChange={(e) => setExDate(e.target.value)}
                  className="font-mono tabular-nums"
                />
                <FormInput
                  type="time"
                  value={exTime}
                  onChange={(e) => setExTime(e.target.value)}
                  className="!w-24 font-mono tabular-nums"
                />
              </div>
            )}

            {exType === 'exclude_range' && (
              <div className="flex items-center gap-1.5">
                <FormInput
                  type="date"
                  value={exStartDate}
                  onChange={(e) => setExStartDate(e.target.value)}
                  className="font-mono tabular-nums"
                />
                <FormInput
                  type="date"
                  value={exEndDate}
                  onChange={(e) => setExEndDate(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </div>
            )}

            {exType === 'blackout_window' && (
              <div className="flex items-center gap-1.5">
                <FormInput
                  type="time"
                  value={exStartTime}
                  onChange={(e) => setExStartTime(e.target.value)}
                  className="font-mono tabular-nums"
                />
                <span className="text-[11px] text-slate-400">–</span>
                <FormInput
                  type="time"
                  value={exEndTime}
                  onChange={(e) => setExEndTime(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <FormInput
                type="text"
                value={exReason}
                onChange={(e) => setExReason(e.target.value)}
                placeholder={isIt ? 'Motivo (opzionale)' : 'Reason (optional)'}
              />
              <Button
                type="button"
                variant="secondary"
                size="xs"
                icon={<Plus className="h-3 w-3" />}
                onClick={handleAddException}
              >
                {isIt ? 'Aggiungi' : 'Add'}
              </Button>
            </div>
          </div>

          {exType === 'blackout_window' && (
            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              <span className="mr-1 text-[10px] text-slate-500 dark:text-slate-400">
                {isIt ? 'Giorni blackout:' : 'Blackout days:'}
              </span>
              {WEEKDAY_ORDER.map((d) => {
                const active = exWeekdays.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() =>
                      setExWeekdays((prev) =>
                        prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b),
                      )
                    }
                    className={`rounded border px-1.5 py-0.5 text-[10px] ${
                      active
                        ? 'border-amber-500 bg-amber-50 text-amber-800 font-semibold dark:bg-amber-500/15 dark:text-amber-300'
                        : 'border-[#dde3ec] bg-white text-slate-500 dark:border-[#293545] dark:bg-[#0f141a] dark:text-slate-400'
                    }`}
                  >
                    {dayNames[d]}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
