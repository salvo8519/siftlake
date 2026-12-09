import type { JobScheduleConfig, ScheduleCalendarKind, ScheduleCalendarRecord } from '../../../types/collector';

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

export const CRON_PRESETS: Array<{ labelIt: string; labelEn: string; expr: string }> = [
  { labelIt: 'Ogni 15m', labelEn: 'Every 15m', expr: '*/15 * * * *' },
  { labelIt: 'Ogni ora', labelEn: 'Hourly', expr: '0 * * * *' },
  { labelIt: 'Ogni 6h', labelEn: 'Every 6h', expr: '0 */6 * * *' },
  { labelIt: 'Giornaliero 02:00', labelEn: 'Daily 02:00', expr: '0 2 * * *' },
  { labelIt: 'Lun-Ven 06:00', labelEn: 'Mon-Fri 06:00', expr: '0 6 * * 1-5' },
];

export const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
export const WEEKDAY_SHORT_IT: Record<number, string> = {
  0: 'Dom',
  1: 'Lun',
  2: 'Mar',
  3: 'Mer',
  4: 'Gio',
  5: 'Ven',
  6: 'Sab',
};
export const WEEKDAY_SHORT_EN: Record<number, string> = {
  0: 'Sun',
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
};

export function formatTimeInput(hour: number, minute: number): string {
  const h = Math.max(0, Math.min(23, Math.trunc(hour || 0)));
  const m = Math.max(0, Math.min(59, Math.trunc(minute || 0)));
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function parseTimeInput(value: string): { hour: number; minute: number } {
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

export interface VisualScheduleBuilderProps {
  cronExpression: string;
  scheduleConfig: JobScheduleConfig;
  calendars: ScheduleCalendarRecord[];
  onChange: (nextCron: string, nextConfig: JobScheduleConfig) => void;
  onManageCalendars?: () => void;
}
