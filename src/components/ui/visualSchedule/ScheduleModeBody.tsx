import { FormInput, FormSelect } from '../ErpControls';
import { CRON_PRESETS, parseTimeInput, SCHEDULE_TIMEZONES, WEEKDAY_ORDER } from './shared';
import type { UseVisualScheduleBuilderModel } from './useVisualScheduleBuilder';

export function ScheduleModeBody({ vm }: { vm: UseVisualScheduleBuilderModel }) {
  const {
    isIt,
    dayNames,
    updateConfig,
    toggleWeekday,
    frequencies,
    formattedTime,
    cronExpression,
    scheduleConfig,
    onChange,
  } = vm;
  return (
    <>
      {/* Mode Body */}
      {scheduleConfig.mode === 'visual' ? (
        <div className="space-y-3">
          {/* Frequency selector */}
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
            {frequencies.map((freq) => {
              const active = scheduleConfig.frequency === freq.id;
              return (
                <button
                  key={freq.id}
                  type="button"
                  onClick={() => updateConfig({ frequency: freq.id })}
                  className={`rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                    active
                      ? 'border-blue-600 bg-blue-50 text-blue-800 font-semibold dark:border-blue-500 dark:bg-blue-500/15 dark:text-blue-300'
                      : 'border-[#dde3ec] bg-white text-slate-600 hover:bg-slate-50 dark:border-[#293545] dark:bg-[#161d26] dark:text-slate-300 dark:hover:bg-[#1e2733]'
                  }`}
                >
                  {isIt ? freq.labelIt : freq.labelEn}
                </button>
              );
            })}
          </div>

          {/* Contextual Frequency Controls */}
          <div className="grid gap-3 sm:grid-cols-2">
            {scheduleConfig.frequency === 'minutes' && (
              <div className="space-y-1.5">
                <span className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
                  {isIt ? 'Intervallo (minuti)' : 'Interval (minutes)'}
                </span>
                <div className="flex items-center gap-2">
                  <FormInput
                    type="number"
                    min={1}
                    max={59}
                    value={scheduleConfig.interval}
                    onChange={(e) => updateConfig({ interval: Math.max(1, Math.min(59, Number(e.target.value) || 5)) })}
                    className="!w-24 font-mono tabular-nums"
                  />
                  <div className="flex flex-wrap gap-1">
                    {[5, 10, 15, 30].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => updateConfig({ interval: val })}
                        className={`rounded border px-2 py-1 font-mono text-[10px] tabular-nums ${
                          scheduleConfig.interval === val
                            ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-500 dark:bg-blue-500/15 dark:text-blue-300'
                            : 'border-[#dde3ec] bg-white text-slate-600 dark:border-[#293545] dark:bg-[#161d26] dark:text-slate-300'
                        }`}
                      >
                        {val}m
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {scheduleConfig.frequency === 'hours' && (
              <div className="space-y-1.5">
                <span className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
                  {isIt ? 'Intervallo (ore) & minuto' : 'Interval (hours) & minute'}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <FormInput
                    type="number"
                    min={1}
                    max={23}
                    value={scheduleConfig.interval}
                    onChange={(e) => updateConfig({ interval: Math.max(1, Math.min(23, Number(e.target.value) || 1)) })}
                    className="!w-20 font-mono tabular-nums"
                  />
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isIt ? 'ore al min :' : 'hrs at :'}
                  </span>
                  <FormInput
                    type="number"
                    min={0}
                    max={59}
                    value={scheduleConfig.minute}
                    onChange={(e) => {
                      const mm = Math.max(0, Math.min(59, Number(e.target.value) || 0));
                      updateConfig({ minute: mm });
                    }}
                    className="!w-20 font-mono tabular-nums"
                  />
                </div>
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {[1, 2, 4, 6, 12].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => updateConfig({ interval: val })}
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] tabular-nums ${
                        scheduleConfig.interval === val
                          ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-500 dark:bg-blue-500/15 dark:text-blue-300'
                          : 'border-[#dde3ec] bg-white text-slate-600 dark:border-[#293545] dark:bg-[#161d26] dark:text-slate-300'
                      }`}
                    >
                      {val}h
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(scheduleConfig.frequency === 'daily' ||
              scheduleConfig.frequency === 'weekly' ||
              scheduleConfig.frequency === 'monthly') && (
              <div className="space-y-1.5">
                <span className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
                  {isIt ? 'Orario di esecuzione' : 'Execution time'}
                </span>
                <div className="flex items-center gap-2">
                  <FormInput
                    type="time"
                    value={formattedTime}
                    onChange={(e) => {
                      const parsed = parseTimeInput(e.target.value);
                      updateConfig({ hour: parsed.hour, minute: parsed.minute });
                    }}
                    className="!w-32 font-mono tabular-nums"
                  />
                  {scheduleConfig.frequency === 'monthly' && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                      <span>{isIt ? 'Giorno' : 'Day'}</span>
                      <FormInput
                        type="number"
                        min={1}
                        max={31}
                        value={scheduleConfig.dayOfMonth}
                        onChange={(e) =>
                          updateConfig({ dayOfMonth: Math.max(1, Math.min(31, Number(e.target.value) || 1)) })
                        }
                        className="!w-20 font-mono tabular-nums"
                      />
                    </label>
                  )}
                </div>
              </div>
            )}

            {/* Timezone selector */}
            <label className="block space-y-1.5">
              <span className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
                {isIt ? 'Fuso orario' : 'Timezone'}
              </span>
              <FormSelect value={scheduleConfig.timezone} onChange={(e) => updateConfig({ timezone: e.target.value })}>
                {SCHEDULE_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </FormSelect>
            </label>
          </div>

          {/* Weekday toggles for weekly frequency */}
          {scheduleConfig.frequency === 'weekly' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                  {isIt ? 'Giorni della settimana' : 'Days of week'}
                </span>
                <div className="flex items-center gap-2 text-[10px]">
                  <button
                    type="button"
                    onClick={() => updateConfig({ daysOfWeek: [1, 2, 3, 4, 5] })}
                    className="font-medium text-blue-700 hover:underline dark:text-blue-400"
                  >
                    {isIt ? 'Lun–Ven' : 'Mon–Fri'}
                  </button>
                  <span className="text-slate-300 dark:text-slate-600">·</span>
                  <button
                    type="button"
                    onClick={() => updateConfig({ daysOfWeek: [0, 1, 2, 3, 4, 5, 6] })}
                    className="font-medium text-blue-700 hover:underline dark:text-blue-400"
                  >
                    {isIt ? 'Tutti' : 'All'}
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-7 gap-1">
                {WEEKDAY_ORDER.map((day) => {
                  const selected = (scheduleConfig.daysOfWeek || []).includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleWeekday(day)}
                      aria-pressed={selected}
                      className={`rounded-md border py-1.5 text-[11px] font-medium transition-colors ${
                        selected
                          ? 'border-blue-600 bg-blue-50 text-blue-800 font-semibold dark:border-blue-500 dark:bg-blue-500/15 dark:text-blue-300'
                          : 'border-[#dde3ec] bg-white text-slate-600 hover:bg-slate-50 dark:border-[#293545] dark:bg-[#161d26] dark:text-slate-400 dark:hover:bg-[#1e2733]'
                      }`}
                    >
                      {dayNames[day]}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                {isIt ? 'Espressione Cron (5 campi)' : 'Cron Expression (5 fields)'}
              </span>
              <FormInput
                type="text"
                required
                value={cronExpression}
                onChange={(e) => onChange(e.target.value, { ...scheduleConfig, mode: 'cron' })}
                placeholder="0 */6 * * *"
                className="font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                {isIt ? 'Fuso orario' : 'Timezone'}
              </span>
              <FormSelect
                value={scheduleConfig.timezone}
                onChange={(e) => onChange(cronExpression, { ...scheduleConfig, timezone: e.target.value })}
              >
                {SCHEDULE_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </FormSelect>
            </label>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {CRON_PRESETS.map((p) => (
              <button
                key={p.expr}
                type="button"
                onClick={() => onChange(p.expr, { ...scheduleConfig, mode: 'cron' })}
                className={`rounded border px-2 py-1 font-mono text-[10px] transition-colors ${
                  cronExpression.trim() === p.expr
                    ? 'border-blue-600 bg-blue-50 text-blue-800 font-semibold dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'border-[#dde3ec] bg-white text-slate-600 hover:bg-[#eef2f6] dark:border-[#293545] dark:bg-[#161d26] dark:text-slate-300 dark:hover:bg-[#1e2733]'
                }`}
              >
                {isIt ? p.labelIt : p.labelEn} ({p.expr})
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
