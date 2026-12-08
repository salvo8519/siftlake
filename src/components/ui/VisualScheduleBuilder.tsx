import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarOff,
  Clock,
  Plus,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import {
  JobScheduleConfig,
  JobScheduleException,
  ScheduleCalendarKind,
  ScheduleCalendarRecord,
  ScheduleEvaluationResult,
  ScheduleFrequency,
} from '../../types/collector';
import { Button, FormInput, FormSelect } from './ErpControls';

export const SCHEDULE_TIMEZONES: string[] = [
  'Europe/Rome',
  'UTC',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Asia/Tokyo',
  'Asia/Singapore',
];

const CRON_PRESETS: Array<{ labelIt: string; labelEn: string; expr: string }> = [
  { labelIt: 'Ogni 15m', labelEn: 'Every 15m', expr: '*/15 * * * *' },
  { labelIt: 'Ogni ora', labelEn: 'Hourly', expr: '0 * * * *' },
  { labelIt: 'Ogni 6h', labelEn: 'Every 6h', expr: '0 */6 * * *' },
  { labelIt: 'Giornaliero 02:00', labelEn: 'Daily 02:00', expr: '0 2 * * *' },
  { labelIt: 'Lun-Ven 06:00', labelEn: 'Mon-Fri 06:00', expr: '0 6 * * 1-5' },
];

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
const WEEKDAY_SHORT_IT: Record<number, string> = {
  0: 'Dom',
  1: 'Lun',
  2: 'Mar',
  3: 'Mer',
  4: 'Gio',
  5: 'Ven',
  6: 'Sab',
};
const WEEKDAY_SHORT_EN: Record<number, string> = {
  0: 'Sun',
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
};

function formatTimeInput(hour: number, minute: number): string {
  const h = Math.max(0, Math.min(23, Math.trunc(hour || 0)));
  const m = Math.max(0, Math.min(59, Math.trunc(minute || 0)));
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function parseTimeInput(value: string): { hour: number; minute: number } {
  const m = /^(\d{1,2}):(\d{2})$/.exec((value || '').trim());
  if (!m) return { hour: 2, minute: 0 };
  return {
    hour: Math.max(0, Math.min(23, Number(m[1]))),
    minute: Math.max(0, Math.min(59, Number(m[2]))),
  };
}

export function clientVisualConfigToCron(config: JobScheduleConfig): string {
  const hour = Math.max(0, Math.min(23, Math.trunc(config.hour ?? 0)));
  const minute = Math.max(0, Math.min(59, Math.trunc(config.minute ?? 0)));
  switch (config.frequency) {
    case 'minutes': {
      const step = Math.max(1, Math.min(59, Math.round(config.interval || 15)));
      return step === 1 ? '* * * * *' : `*/${step} * * * *`;
    }
    case 'hours': {
      const step = Math.max(1, Math.min(23, Math.round(config.interval || 6)));
      return step === 1 ? `${minute} * * * *` : `${minute} */${step} * * *`;
    }
    case 'daily':
      return `${minute} ${hour} * * *`;
    case 'weekly': {
      const days = Array.from(
        new Set((config.daysOfWeek || []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)),
      ).sort((a, b) => a - b);
      if (days.length === 7) return `${minute} ${hour} * * *`;
      const safe = days.length > 0 ? days : [1, 2, 3, 4, 5];
      const isContiguous = safe.length >= 3 && safe.every((d, idx) => idx === 0 || d === safe[idx - 1] + 1);
      const dow = isContiguous ? `${safe[0]}-${safe[safe.length - 1]}` : safe.join(',');
      return `${minute} ${hour} * * ${dow}`;
    }
    case 'monthly': {
      const dom = Math.max(1, Math.min(31, Math.round(config.dayOfMonth || 1)));
      return `${minute} ${hour} ${dom} * *`;
    }
  }
}

export function createClientDefaultScheduleConfig(cronExpression = '0 */6 * * *'): JobScheduleConfig {
  const trimmed = cronExpression.trim();
  const base: JobScheduleConfig = {
    mode: 'visual',
    timezone: 'Europe/Rome',
    frequency: 'hours',
    interval: 6,
    hour: 2,
    minute: 0,
    daysOfWeek: [1, 2, 3, 4, 5],
    dayOfMonth: 1,
    calendarIds: [],
    exceptions: [],
  };

  const parts = trimmed.split(/\s+/);
  if (parts.length !== 5) return { ...base, mode: 'cron' };
  const [minP, hrP, domP, monP, dowP] = parts;

  if (monP !== '*') return { ...base, mode: 'cron' };

  if (hrP === '*' && domP === '*' && dowP === '*') {
    if (minP === '*') return { ...base, frequency: 'minutes', interval: 1 };
    if (/^\*\/\d+$/.test(minP)) {
      return { ...base, frequency: 'minutes', interval: Math.max(1, Math.min(59, Number(minP.slice(2)))) };
    }
    if (/^\d+$/.test(minP)) {
      return { ...base, frequency: 'hours', interval: 1, minute: Math.max(0, Math.min(59, Number(minP))) };
    }
  }

  if (/^\d+$/.test(minP) && /^\*\/\d+$/.test(hrP) && domP === '*' && dowP === '*') {
    return {
      ...base,
      frequency: 'hours',
      interval: Math.max(1, Math.min(23, Number(hrP.slice(2)))),
      minute: Math.max(0, Math.min(59, Number(minP))),
    };
  }

  if (/^\d+$/.test(minP) && /^\d+$/.test(hrP)) {
    const hour = Math.max(0, Math.min(23, Number(hrP)));
    const minute = Math.max(0, Math.min(59, Number(minP)));
    if (domP === '*' && dowP === '*') {
      return { ...base, frequency: 'daily', hour, minute };
    }
    if (/^\d+$/.test(domP) && dowP === '*') {
      return { ...base, frequency: 'monthly', dayOfMonth: Math.max(1, Math.min(31, Number(domP))), hour, minute };
    }
    if (domP === '*' && dowP !== '*') {
      const days: number[] = [];
      let simple = true;
      for (const seg of dowP.split(',')) {
        if (/^\d+$/.test(seg)) {
          days.push(Number(seg) % 7);
        } else if (/^\d+-\d+$/.test(seg)) {
          const [a, b] = seg.split('-').map(Number);
          for (let d = a; d <= b; d++) days.push(d % 7);
        } else {
          simple = false;
        }
      }
      if (simple && days.length > 0) {
        return {
          ...base,
          frequency: 'weekly',
          daysOfWeek: Array.from(new Set(days)).sort((a, b) => a - b),
          hour,
          minute,
        };
      }
    }
  }

  return { ...base, mode: 'cron' };
}

export function formatCalendarKindLabel(kind: ScheduleCalendarKind, isIt: boolean): string {
  switch (kind) {
    case 'holidays':
      return isIt ? 'Festività' : 'Holidays';
    case 'maintenance':
      return isIt ? 'Manutenzione' : 'Maintenance';
    case 'business_hours':
      return isIt ? 'Orari lavorativi' : 'Business hours';
    default:
      return isIt ? 'Personalizzato' : 'Custom';
  }
}

interface VisualScheduleBuilderProps {
  cronExpression: string;
  scheduleConfig: JobScheduleConfig;
  calendars: ScheduleCalendarRecord[];
  onChange: (nextCron: string, nextConfig: JobScheduleConfig) => void;
  onManageCalendars?: () => void;
}

export function VisualScheduleBuilder({
  cronExpression,
  scheduleConfig,
  calendars,
  onChange,
  onManageCalendars,
}: VisualScheduleBuilderProps) {
  const { authFetch } = useAuth();
  const { locale } = useI18n();
  const isIt = locale === 'it';
  const dayNames = isIt ? WEEKDAY_SHORT_IT : WEEKDAY_SHORT_EN;

  const [preview, setPreview] = useState<ScheduleEvaluationResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Inline local exception composer state
  const [exType, setExType] = useState<JobScheduleException['type']>('exclude_date');
  const [exDate, setExDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [exStartDate, setExStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [exEndDate, setExEndDate] = useState(() => new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10));
  const [exTime, setExTime] = useState('09:00');
  const [exStartTime, setExStartTime] = useState('02:00');
  const [exEndTime, setExEndTime] = useState('04:00');
  const [exWeekdays, setExWeekdays] = useState<number[]>([0]);
  const [exReason, setExReason] = useState('');

  const updateConfig = (patch: Partial<JobScheduleConfig>) => {
    const nextConfig: JobScheduleConfig = { ...scheduleConfig, ...patch };
    const nextCron = nextConfig.mode === 'visual' ? clientVisualConfigToCron(nextConfig) : cronExpression;
    onChange(nextCron, nextConfig);
  };

  const switchMode = (targetMode: 'visual' | 'cron') => {
    if (targetMode === scheduleConfig.mode) return;
    if (targetMode === 'visual') {
      const parsed = createClientDefaultScheduleConfig(cronExpression);
      const merged: JobScheduleConfig = {
        ...parsed,
        mode: 'visual',
        timezone: scheduleConfig.timezone,
        calendarIds: scheduleConfig.calendarIds,
        exceptions: scheduleConfig.exceptions,
      };
      onChange(clientVisualConfigToCron(merged), merged);
    } else {
      onChange(cronExpression, { ...scheduleConfig, mode: 'cron' });
    }
  };

  const toggleWeekday = (day: number) => {
    const current = scheduleConfig.daysOfWeek || [];
    const exists = current.includes(day);
    const next = exists
      ? current.length > 1
        ? current.filter((d) => d !== day)
        : current
      : [...current, day].sort((a, b) => a - b);
    updateConfig({ daysOfWeek: next });
  };

  const toggleCalendar = (calId: string) => {
    const exists = scheduleConfig.calendarIds.includes(calId);
    const next = exists
      ? scheduleConfig.calendarIds.filter((id) => id !== calId)
      : [...scheduleConfig.calendarIds, calId];
    updateConfig({ calendarIds: next });
  };

  const handleAddException = () => {
    const id = `ex_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    let item: JobScheduleException | null = null;
    const reason = exReason.trim() || undefined;

    if (exType === 'exclude_date' && exDate) {
      item = { id, type: 'exclude_date', date: exDate, reason };
    } else if (exType === 'exclude_range' && exStartDate && exEndDate) {
      item = {
        id,
        type: 'exclude_range',
        startDate: exStartDate <= exEndDate ? exStartDate : exEndDate,
        endDate: exStartDate <= exEndDate ? exEndDate : exStartDate,
        reason,
      };
    } else if (exType === 'blackout_window' && exStartTime && exEndTime) {
      item = {
        id,
        type: 'blackout_window',
        startTime: exStartTime,
        endTime: exEndTime,
        daysOfWeek: exWeekdays.length > 0 ? [...exWeekdays] : undefined,
        reason,
      };
    } else if (exType === 'include_date' && exDate && exTime) {
      item = { id, type: 'include_date', date: exDate, time: exTime, reason };
    }

    if (!item) return;
    updateConfig({ exceptions: [...scheduleConfig.exceptions, item] });
    setExReason('');
  };

  const handleRemoveException = (id: string) => {
    updateConfig({ exceptions: scheduleConfig.exceptions.filter((e) => e.id !== id) });
  };

  // Debounced live preview from backend evaluator
  const previewPayloadKey = useMemo(
    () => JSON.stringify({ cronExpression, scheduleConfig }),
    [cronExpression, scheduleConfig],
  );

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setPreviewLoading(true);
      authFetch('/api/schedule/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cronExpression,
          scheduleConfig,
          count: 5,
        }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!cancelled && data) {
            setPreview(data as ScheduleEvaluationResult);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setPreviewLoading(false);
        });
    }, 240);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [authFetch, cronExpression, scheduleConfig, previewPayloadKey]);

  const frequencies: Array<{ id: ScheduleFrequency; labelIt: string; labelEn: string }> = [
    { id: 'minutes', labelIt: 'Ogni N min', labelEn: 'Every N min' },
    { id: 'hours', labelIt: 'Ogni N ore', labelEn: 'Every N hrs' },
    { id: 'daily', labelIt: 'Giornaliero', labelEn: 'Daily' },
    { id: 'weekly', labelIt: 'Settimanale', labelEn: 'Weekly' },
    { id: 'monthly', labelIt: 'Mensile', labelEn: 'Monthly' },
  ];

  const describeException = (ex: JobScheduleException): string => {
    if (ex.type === 'exclude_date') {
      return `${isIt ? 'Escludi data' : 'Skip date'} ${ex.date}`;
    }
    if (ex.type === 'exclude_range') {
      return `${isIt ? 'Escludi intervallo' : 'Skip range'} ${ex.startDate} → ${ex.endDate}`;
    }
    if (ex.type === 'blackout_window') {
      const daysLabel =
        ex.daysOfWeek && ex.daysOfWeek.length > 0
          ? ` (${ex.daysOfWeek.map((d) => dayNames[d]).join(', ')})`
          : '';
      return `Blackout ${ex.startTime}–${ex.endTime}${daysLabel}`;
    }
    return `${isIt ? 'Run extra' : 'Extra run'} ${ex.date} ${ex.time}`;
  };

  const formattedTime = formatTimeInput(scheduleConfig.hour, scheduleConfig.minute);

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
              <FormSelect
                value={scheduleConfig.timezone}
                onChange={(e) => updateConfig({ timezone: e.target.value })}
              >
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
                      {formatCalendarKindLabel(cal.kind, isIt)} · {cal.rules.length}{' '}
                      {isIt ? 'regole' : 'rules'}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </div>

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
                  {ex.reason && (
                    <span className="ml-2 text-slate-500 dark:text-slate-400">· {ex.reason}</span>
                  )}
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
            <FormSelect
              value={exType}
              onChange={(e) => setExType(e.target.value as JobScheduleException['type'])}
            >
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

      {/* Live Preview Panel */}
      <div className="border-t border-[#dde3ec] dark:border-[#293545] pt-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-slate-800 dark:text-slate-200">
            {preview
              ? isIt
                ? preview.summaryIt
                : preview.summaryEn
              : isIt
                ? 'Calcolo anteprima...'
                : 'Calculating preview...'}
          </span>
          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
            {preview?.cronExpression ?? cronExpression} · {scheduleConfig.timezone}
          </span>
        </div>

        {preview && !preview.valid ? (
          <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              {isIt
                ? 'Espressione Cron non valida. Verifica i 5 campi.'
                : 'Invalid Cron expression. Verify the 5 fields.'}
            </span>
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] px-2.5 py-2">
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                {isIt ? 'Prossime 5 esecuzioni valide' : 'Next 5 valid runs'}
                {previewLoading ? ' ...' : ''}
              </p>
              {preview && preview.upcomingRuns.length > 0 ? (
                <ul className="space-y-0.5 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
                  {preview.upcomingRuns.map((run) => (
                    <li key={run.runAt} className="flex items-center justify-between gap-2">
                      <span>{run.localLabel}</span>
                      {run.source === 'extra_exception' && (
                        <span className="text-[10px] font-sans font-semibold text-emerald-700 dark:text-emerald-400">
                          {isIt ? 'Extra' : 'Extra'}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  {isIt ? 'Nessuna esecuzione valida trovata.' : 'No valid runs found.'}
                </p>
              )}
            </div>

            <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] px-2.5 py-2">
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                {isIt ? 'Occorrenze escluse (calendari / blackout)' : 'Skipped occurrences (calendars / blackout)'}
              </p>
              {preview && preview.skippedRuns.length > 0 ? (
                <ul className="space-y-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                  {preview.skippedRuns.slice(0, 5).map((skip) => (
                    <li key={skip.runAt} className="truncate">
                      <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400">
                        {skip.localLabel}
                      </span>{' '}
                      · {skip.reason}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  {isIt
                    ? 'Nessuna esclusione imminente sulle prossime esecuzioni.'
                    : 'No exclusions affecting the upcoming runs.'}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
