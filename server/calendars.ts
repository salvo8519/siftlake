import crypto from 'crypto';
import { getConsoleDb } from './db.js';

export type ScheduleFrequency = 'minutes' | 'hours' | 'daily' | 'weekly' | 'monthly';
export type ScheduleCalendarKind = 'holidays' | 'maintenance' | 'business_hours' | 'custom';

export type CalendarRule =
  | { id: string; type: 'date'; date: string; label?: string }
  | { id: string; type: 'date_range'; startDate: string; endDate: string; label?: string }
  | { id: string; type: 'weekday_block'; daysOfWeek: number[]; label?: string }
  | { id: string; type: 'time_window'; startTime: string; endTime: string; daysOfWeek?: number[]; label?: string };

export interface ScheduleCalendarRecord {
  id: string;
  tenantId: string;
  name: string;
  description: string;
  timezone: string;
  kind: ScheduleCalendarKind;
  rules: CalendarRule[];
  isDefault: boolean;
  linkedJobsCount: number;
  createdAt: string;
  updatedAt: string;
}

export type JobScheduleException =
  | { id: string; type: 'exclude_date'; date: string; reason?: string }
  | { id: string; type: 'exclude_range'; startDate: string; endDate: string; reason?: string }
  | { id: string; type: 'blackout_window'; startTime: string; endTime: string; daysOfWeek?: number[]; reason?: string }
  | { id: string; type: 'include_date'; date: string; time: string; reason?: string };

export interface JobScheduleConfig {
  mode: 'visual' | 'cron';
  timezone: string;
  frequency: ScheduleFrequency;
  interval: number;
  hour: number;
  minute: number;
  daysOfWeek: number[];
  dayOfMonth: number;
  calendarIds: string[];
  exceptions: JobScheduleException[];
}

export interface SchedulePreviewRun {
  runAt: string;
  localLabel: string;
  source: 'cron' | 'extra_exception';
  note?: string;
}

export interface ScheduleSkippedRun {
  runAt: string;
  localLabel: string;
  reason: string;
  calendarName?: string;
}

export interface ScheduleEvaluationResult {
  valid: boolean;
  cronExpression: string;
  timezone: string;
  summaryIt: string;
  summaryEn: string;
  nextRunAt: string | null;
  upcomingRuns: SchedulePreviewRun[];
  skippedRuns: ScheduleSkippedRun[];
}

export const SUPPORTED_TIMEZONES = [
  'Europe/Rome',
  'UTC',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'America/New_York',
  'America/Los_Angeles',
  'Asia/Tokyo',
] as const;

export const DEFAULT_SCHEDULE_TIMEZONE = 'Europe/Rome';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidTimezone(tz: string): boolean {
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimezone(tz?: string): string {
  const clean = (tz ?? '').trim();
  return clean && isValidTimezone(clean) ? clean : DEFAULT_SCHEDULE_TIMEZONE;
}

function parseCronFieldLocal(field: string, min: number, max: number): Set<number> | null {
  const trimmed = field.trim();
  if (!trimmed) return null;
  const values = new Set<number>();

  for (const part of trimmed.split(',')) {
    const token = part.trim();
    if (!token) return null;

    const [rangePart, stepPart] = token.split('/');
    const step = stepPart !== undefined ? Number(stepPart) : 1;
    if (!Number.isInteger(step) || step <= 0) return null;

    if (rangePart === '*') {
      for (let v = min; v <= max; v += step) values.add(v);
      continue;
    }

    if (rangePart.includes('-')) {
      const [startStr, endStr] = rangePart.split('-');
      const start = Number(startStr);
      const end = Number(endStr);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < min || end > max || start > end) {
        return null;
      }
      for (let v = start; v <= end; v += step) values.add(v);
      continue;
    }

    const single = Number(rangePart);
    if (!Number.isInteger(single) || single < min || single > max) return null;
    if (stepPart !== undefined) {
      for (let v = single; v <= max; v += step) values.add(v);
    } else {
      values.add(single);
    }
  }

  return values.size > 0 ? values : null;
}

interface ParsedCronFields {
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
}

function parseCron5(expr: string): ParsedCronFields | null {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const minutes = parseCronFieldLocal(parts[0], 0, 59);
  const hours = parseCronFieldLocal(parts[1], 0, 23);
  const daysOfMonth = parseCronFieldLocal(parts[2], 1, 31);
  const months = parseCronFieldLocal(parts[3], 1, 12);
  const daysOfWeekRaw = parseCronFieldLocal(parts[4], 0, 7);
  if (!minutes || !hours || !daysOfMonth || !months || !daysOfWeekRaw) return null;

  const daysOfWeek = new Set<number>();
  for (const d of daysOfWeekRaw) daysOfWeek.add(d === 7 ? 0 : d);
  return { minutes, hours, daysOfMonth, months, daysOfWeek };
}

export function createDefaultScheduleConfig(): JobScheduleConfig {
  return {
    mode: 'visual',
    timezone: DEFAULT_SCHEDULE_TIMEZONE,
    frequency: 'hours',
    interval: 6,
    hour: 2,
    minute: 0,
    daysOfWeek: [1, 2, 3, 4, 5],
    dayOfMonth: 1,
    calendarIds: [],
    exceptions: [],
  };
}

export function visualConfigToCron(config: Pick<JobScheduleConfig, 'frequency' | 'interval' | 'hour' | 'minute' | 'daysOfWeek' | 'dayOfMonth'>): string {
  const minute = Math.max(0, Math.min(59, Math.trunc(Number(config.minute ?? 0))));
  const hour = Math.max(0, Math.min(23, Math.trunc(Number(config.hour ?? 0))));
  const interval = Math.max(1, Math.trunc(Number(config.interval ?? 1)));

  switch (config.frequency) {
    case 'minutes': {
      const step = Math.max(1, Math.min(59, interval));
      return step === 1 ? '* * * * *' : `*/${step} * * * *`;
    }
    case 'hours': {
      const step = Math.max(1, Math.min(23, interval));
      return step === 1 ? `${minute} * * * *` : `${minute} */${step} * * *`;
    }
    case 'daily':
      return `${minute} ${hour} * * *`;
    case 'weekly': {
      const uniqueDays = Array.from(
        new Set((config.daysOfWeek ?? []).map((d) => (d === 7 ? 0 : d)).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)),
      ).sort((a, b) => a - b);
      const days = uniqueDays.length > 0 ? uniqueDays : [1, 2, 3, 4, 5];
      if (days.length === 7) return `${minute} ${hour} * * *`;
      // Compact contiguous ranges like 1-5
      const isContiguous = days.length >= 3 && days.every((d, idx) => idx === 0 || d === days[idx - 1] + 1);
      const dowStr = isContiguous ? `${days[0]}-${days[days.length - 1]}` : days.join(',');
      return `${minute} ${hour} * * ${dowStr}`;
    }
    case 'monthly': {
      const dom = Math.max(1, Math.min(31, Math.trunc(Number(config.dayOfMonth ?? 1))));
      return `${minute} ${hour} ${dom} * *`;
    }
  }
}

export function cronToVisualConfig(
  expr: string,
  base?: Partial<JobScheduleConfig>,
): { compatible: boolean; config: JobScheduleConfig } {
  const defaults: JobScheduleConfig = {
    ...createDefaultScheduleConfig(),
    ...(base ?? {}),
    timezone: normalizeTimezone(base?.timezone),
    calendarIds: Array.isArray(base?.calendarIds) ? base.calendarIds.filter((s) => typeof s === 'string' && s.trim()) : [],
    exceptions: Array.isArray(base?.exceptions) ? base.exceptions : [],
  };

  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5 || !parseCron5(expr)) {
    return { compatible: false, config: { ...defaults, mode: 'cron' } };
  }
  const [minPart, hourPart, domPart, monPart, dowPart] = parts;

  // Every N minutes: */N * * * * or * * * * *
  if (hourPart === '*' && domPart === '*' && monPart === '*' && dowPart === '*') {
    if (minPart === '*') {
      return { compatible: true, config: { ...defaults, mode: 'visual', frequency: 'minutes', interval: 1, minute: 0 } };
    }
    const minStep = /^\*\/(\d+)$/.exec(minPart);
    if (minStep) {
      const step = Number(minStep[1]);
      if (step >= 1 && step <= 59) {
        return { compatible: true, config: { ...defaults, mode: 'visual', frequency: 'minutes', interval: step, minute: 0 } };
      }
    }
  }

  const singleMin = /^\d+$/.test(minPart) ? Number(minPart) : null;

  // Every N hours: M * * * * or M */N * * *
  if (singleMin !== null && domPart === '*' && monPart === '*' && dowPart === '*') {
    if (hourPart === '*') {
      return {
        compatible: true,
        config: { ...defaults, mode: 'visual', frequency: 'hours', interval: 1, minute: singleMin },
      };
    }
    const hourStep = /^\*\/(\d+)$/.exec(hourPart);
    if (hourStep) {
      const step = Number(hourStep[1]);
      if (step >= 1 && step <= 23) {
        return {
          compatible: true,
          config: { ...defaults, mode: 'visual', frequency: 'hours', interval: step, minute: singleMin },
        };
      }
    }
  }

  const singleHour = /^\d+$/.test(hourPart) ? Number(hourPart) : null;

  // Daily: M H * * *
  if (singleMin !== null && singleHour !== null && domPart === '*' && monPart === '*' && dowPart === '*') {
    return {
      compatible: true,
      config: { ...defaults, mode: 'visual', frequency: 'daily', hour: singleHour, minute: singleMin },
    };
  }

  // Weekly: M H * * <days>
  if (singleMin !== null && singleHour !== null && domPart === '*' && monPart === '*' && dowPart !== '*') {
    const dowSet = parseCronFieldLocal(dowPart, 0, 7);
    if (dowSet && dowSet.size > 0) {
      const days = Array.from(new Set(Array.from(dowSet).map((d) => (d === 7 ? 0 : d)))).sort((a, b) => a - b);
      return {
        compatible: true,
        config: {
          ...defaults,
          mode: 'visual',
          frequency: 'weekly',
          hour: singleHour,
          minute: singleMin,
          daysOfWeek: days,
        },
      };
    }
  }

  // Monthly: M H D * *
  const singleDom = /^\d+$/.test(domPart) ? Number(domPart) : null;
  if (singleMin !== null && singleHour !== null && singleDom !== null && monPart === '*' && dowPart === '*') {
    return {
      compatible: true,
      config: {
        ...defaults,
        mode: 'visual',
        frequency: 'monthly',
        hour: singleHour,
        minute: singleMin,
        dayOfMonth: singleDom,
      },
    };
  }

  return { compatible: false, config: { ...defaults, mode: 'cron' } };
}

export function sanitizeScheduleConfig(
  raw: Partial<JobScheduleConfig> | undefined,
  fallbackCron: string,
): { cronExpression: string; scheduleConfig: JobScheduleConfig } {
  const parsedFallback = cronToVisualConfig(fallbackCron);
  if (!raw || typeof raw !== 'object') {
    return {
      cronExpression: fallbackCron.trim(),
      scheduleConfig: parsedFallback.config,
    };
  }

  const timezone = normalizeTimezone(raw.timezone);
  const mode: 'visual' | 'cron' = raw.mode === 'cron' ? 'cron' : 'visual';
  const frequency: ScheduleFrequency = ['minutes', 'hours', 'daily', 'weekly', 'monthly'].includes(String(raw.frequency))
    ? (raw.frequency as ScheduleFrequency)
    : parsedFallback.config.frequency;

  const interval = Math.max(1, Math.min(59, Math.trunc(Number(raw.interval ?? parsedFallback.config.interval) || 1)));
  const hour = Math.max(0, Math.min(23, Math.trunc(Number(raw.hour ?? parsedFallback.config.hour) || 0)));
  const minute = Math.max(0, Math.min(59, Math.trunc(Number(raw.minute ?? parsedFallback.config.minute) || 0)));
  const dayOfMonth = Math.max(1, Math.min(31, Math.trunc(Number(raw.dayOfMonth ?? parsedFallback.config.dayOfMonth) || 1)));
  const daysOfWeek = Array.isArray(raw.daysOfWeek)
    ? Array.from(
        new Set(raw.daysOfWeek.map((d) => Number(d)).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)),
      ).sort((a, b) => a - b)
    : parsedFallback.config.daysOfWeek;

  const calendarIds = Array.isArray(raw.calendarIds)
    ? Array.from(new Set(raw.calendarIds.map((id) => String(id).trim()).filter(Boolean)))
    : [];

  const exceptions = sanitizeJobExceptions(raw.exceptions);

  const scheduleConfig: JobScheduleConfig = {
    mode,
    timezone,
    frequency,
    interval,
    hour,
    minute,
    daysOfWeek: daysOfWeek.length > 0 ? daysOfWeek : [1, 2, 3, 4, 5],
    dayOfMonth,
    calendarIds,
    exceptions,
  };

  const cronExpression = mode === 'visual' ? visualConfigToCron(scheduleConfig) : fallbackCron.trim();
  return { cronExpression, scheduleConfig };
}

export function sanitizeJobExceptions(raw: unknown): JobScheduleException[] {
  if (!Array.isArray(raw)) return [];
  const out: JobScheduleException[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `exc_${crypto.randomBytes(4).toString('hex')}`;
    const reason = typeof obj.reason === 'string' ? obj.reason.trim().slice(0, 140) : undefined;
    const type = String(obj.type ?? '');

    if (type === 'exclude_date') {
      const date = String(obj.date ?? '').trim();
      if (!DATE_RE.test(date)) throw new Error(`Invalid exception date '${date}' (expected YYYY-MM-DD).`);
      out.push({ id, type: 'exclude_date', date, reason });
    } else if (type === 'exclude_range') {
      const startDate = String(obj.startDate ?? '').trim();
      const endDate = String(obj.endDate ?? '').trim();
      if (!DATE_RE.test(startDate) || !DATE_RE.test(endDate)) {
        throw new Error('Invalid exception date range (expected YYYY-MM-DD).');
      }
      if (startDate > endDate) {
        throw new Error(`Exception startDate '${startDate}' must be <= endDate '${endDate}'.`);
      }
      out.push({ id, type: 'exclude_range', startDate, endDate, reason });
    } else if (type === 'blackout_window') {
      const startTime = String(obj.startTime ?? '').trim();
      const endTime = String(obj.endTime ?? '').trim();
      if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime)) {
        throw new Error('Invalid blackout window time (expected HH:mm).');
      }
      const daysOfWeek = Array.isArray(obj.daysOfWeek)
        ? obj.daysOfWeek.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
        : undefined;
      out.push({
        id,
        type: 'blackout_window',
        startTime,
        endTime,
        daysOfWeek: daysOfWeek && daysOfWeek.length > 0 ? Array.from(new Set(daysOfWeek)).sort((a, b) => a - b) : undefined,
        reason,
      });
    } else if (type === 'include_date') {
      const date = String(obj.date ?? '').trim();
      const time = String(obj.time ?? '09:00').trim();
      if (!DATE_RE.test(date)) throw new Error(`Invalid extra run date '${date}' (expected YYYY-MM-DD).`);
      if (!TIME_RE.test(time)) throw new Error(`Invalid extra run time '${time}' (expected HH:mm).`);
      out.push({ id, type: 'include_date', date, time, reason });
    }
  }
  return out;
}

export function sanitizeCalendarRules(raw: unknown): CalendarRule[] {
  if (!Array.isArray(raw)) return [];
  const out: CalendarRule[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `rule_${crypto.randomBytes(4).toString('hex')}`;
    const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 120) : undefined;
    const type = String(obj.type ?? '');

    if (type === 'date') {
      const date = String(obj.date ?? '').trim();
      if (!DATE_RE.test(date)) throw new Error(`Invalid calendar date '${date}' (expected YYYY-MM-DD).`);
      out.push({ id, type: 'date', date, label });
    } else if (type === 'date_range') {
      const startDate = String(obj.startDate ?? '').trim();
      const endDate = String(obj.endDate ?? '').trim();
      if (!DATE_RE.test(startDate) || !DATE_RE.test(endDate)) {
        throw new Error('Invalid calendar date range (expected YYYY-MM-DD).');
      }
      if (startDate > endDate) {
        throw new Error(`Calendar range startDate '${startDate}' must be <= endDate '${endDate}'.`);
      }
      out.push({ id, type: 'date_range', startDate, endDate, label });
    } else if (type === 'weekday_block') {
      const daysOfWeek = Array.isArray(obj.daysOfWeek)
        ? Array.from(new Set(obj.daysOfWeek.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort((a, b) => a - b)
        : [];
      if (daysOfWeek.length === 0) throw new Error('Weekday block rule requires at least one day.');
      out.push({ id, type: 'weekday_block', daysOfWeek, label });
    } else if (type === 'time_window') {
      const startTime = String(obj.startTime ?? '').trim();
      const endTime = String(obj.endTime ?? '').trim();
      if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime)) {
        throw new Error('Invalid time window (expected HH:mm).');
      }
      const daysOfWeek = Array.isArray(obj.daysOfWeek)
        ? Array.from(new Set(obj.daysOfWeek.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort((a, b) => a - b)
        : undefined;
      out.push({
        id,
        type: 'time_window',
        startTime,
        endTime,
        daysOfWeek: daysOfWeek && daysOfWeek.length > 0 ? daysOfWeek : undefined,
        label,
      });
    }
  }
  return out;
}

interface LocalDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
  dayOfWeek: number; // 0=Sun..6=Sat
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:mm
  localLabel: string; // YYYY-MM-DD HH:mm
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getPartsFormatter(timezone: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(timezone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    });
    formatterCache.set(timezone, fmt);
  }
  return fmt;
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getLocalDateParts(date: Date, timezone: string): LocalDateParts {
  const tz = normalizeTimezone(timezone);
  const parts = getPartsFormatter(tz).formatToParts(date);
  let year = 1970;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let dayOfWeek = 0;

  for (const p of parts) {
    if (p.type === 'year') year = Number(p.value);
    else if (p.type === 'month') month = Number(p.value);
    else if (p.type === 'day') day = Number(p.value);
    else if (p.type === 'hour') hour = Number(p.value) === 24 ? 0 : Number(p.value);
    else if (p.type === 'minute') minute = Number(p.value);
    else if (p.type === 'weekday') dayOfWeek = WEEKDAY_MAP[p.value] ?? 0;
  }

  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const hh = String(hour).padStart(2, '0');
  const mi = String(minute).padStart(2, '0');
  const dateStr = `${year}-${mm}-${dd}`;
  const timeStr = `${hh}:${mi}`;

  return {
    year,
    month,
    day,
    hour,
    minute,
    dayOfWeek,
    dateStr,
    timeStr,
    localLabel: `${dateStr} ${timeStr}`,
  };
}

function isTimeInsideWindow(timeStr: string, startTime: string, endTime: string): boolean {
  if (startTime <= endTime) {
    return timeStr >= startTime && timeStr < endTime;
  }
  // Overnight window e.g. 23:00 -> 02:00
  return timeStr >= startTime || timeStr < endTime;
}

export function checkDateExclusion(
  parts: LocalDateParts,
  calendars: ScheduleCalendarRecord[],
  exceptions: JobScheduleException[],
): { blocked: boolean; reason?: string; calendarName?: string } {
  // 1. Check per-job local exclusions first
  for (const exc of exceptions) {
    if (exc.type === 'exclude_date' && exc.date === parts.dateStr) {
      return { blocked: true, reason: exc.reason || `Excluded date (${exc.date})` };
    }
    if (exc.type === 'exclude_range' && parts.dateStr >= exc.startDate && parts.dateStr <= exc.endDate) {
      return { blocked: true, reason: exc.reason || `Excluded range (${exc.startDate} → ${exc.endDate})` };
    }
    if (exc.type === 'blackout_window') {
      const dayMatches = !exc.daysOfWeek || exc.daysOfWeek.length === 0 || exc.daysOfWeek.includes(parts.dayOfWeek);
      if (dayMatches && isTimeInsideWindow(parts.timeStr, exc.startTime, exc.endTime)) {
        return { blocked: true, reason: exc.reason || `Blackout window ${exc.startTime}–${exc.endTime}` };
      }
    }
  }

  // 2. Check linked reusable calendars
  for (const cal of calendars) {
    for (const rule of cal.rules) {
      if (rule.type === 'date' && rule.date === parts.dateStr) {
        return { blocked: true, reason: rule.label || `${cal.name} (${rule.date})`, calendarName: cal.name };
      }
      if (rule.type === 'date_range' && parts.dateStr >= rule.startDate && parts.dateStr <= rule.endDate) {
        return {
          blocked: true,
          reason: rule.label || `${cal.name} (${rule.startDate} → ${rule.endDate})`,
          calendarName: cal.name,
        };
      }
      if (rule.type === 'weekday_block' && rule.daysOfWeek.includes(parts.dayOfWeek)) {
        return { blocked: true, reason: rule.label || `${cal.name} (blocked weekday)`, calendarName: cal.name };
      }
      if (rule.type === 'time_window') {
        const dayMatches = !rule.daysOfWeek || rule.daysOfWeek.length === 0 || rule.daysOfWeek.includes(parts.dayOfWeek);
        if (dayMatches && isTimeInsideWindow(parts.timeStr, rule.startTime, rule.endTime)) {
          return {
            blocked: true,
            reason: rule.label || `${cal.name} (${rule.startTime}–${rule.endTime})`,
            calendarName: cal.name,
          };
        }
      }
    }
  }

  return { blocked: false };
}

const DAY_NAMES_IT = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
const DAY_NAMES_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function describeScheduleHuman(
  cronExpression: string,
  config: JobScheduleConfig,
  calendars: ScheduleCalendarRecord[],
): { summaryIt: string; summaryEn: string } {
  const tz = normalizeTimezone(config.timezone);
  const hh = String(config.hour).padStart(2, '0');
  const mm = String(config.minute).padStart(2, '0');
  const time = `${hh}:${mm}`;

  let baseIt = `Cron ${cronExpression}`;
  let baseEn = `Cron ${cronExpression}`;

  if (config.mode === 'visual') {
    if (config.frequency === 'minutes') {
      baseIt = config.interval === 1 ? 'Ogni minuto' : `Ogni ${config.interval} minuti`;
      baseEn = config.interval === 1 ? 'Every minute' : `Every ${config.interval} minutes`;
    } else if (config.frequency === 'hours') {
      baseIt =
        config.interval === 1
          ? `Ogni ora al minuto :${mm}`
          : `Ogni ${config.interval} ore al minuto :${mm}`;
      baseEn =
        config.interval === 1
          ? `Hourly at :${mm}`
          : `Every ${config.interval} hours at :${mm}`;
    } else if (config.frequency === 'daily') {
      baseIt = `Ogni giorno alle ${time}`;
      baseEn = `Daily at ${time}`;
    } else if (config.frequency === 'weekly') {
      const days = [...config.daysOfWeek].sort((a, b) => a - b);
      const isWeekdays = days.length === 5 && days.join(',') === '1,2,3,4,5';
      const labelIt = isWeekdays ? 'Lun–Ven' : days.map((d) => DAY_NAMES_IT[d]).join(', ');
      const labelEn = isWeekdays ? 'Mon–Fri' : days.map((d) => DAY_NAMES_EN[d]).join(', ');
      baseIt = `Ogni ${labelIt} alle ${time}`;
      baseEn = `Every ${labelEn} at ${time}`;
    } else if (config.frequency === 'monthly') {
      baseIt = `Il giorno ${config.dayOfMonth} di ogni mese alle ${time}`;
      baseEn = `Monthly on day ${config.dayOfMonth} at ${time}`;
    }
  }

  const extrasIt: string[] = [tz];
  const extrasEn: string[] = [tz];

  if (calendars.length > 0) {
    extrasIt.push(calendars.length === 1 ? `Calendario: ${calendars[0].name}` : `${calendars.length} calendari`);
    extrasEn.push(calendars.length === 1 ? `Calendar: ${calendars[0].name}` : `${calendars.length} calendars`);
  }
  if (config.exceptions.length > 0) {
    extrasIt.push(`${config.exceptions.length} ${config.exceptions.length === 1 ? 'eccezione' : 'eccezioni'}`);
    extrasEn.push(`${config.exceptions.length} ${config.exceptions.length === 1 ? 'exception' : 'exceptions'}`);
  }

  return {
    summaryIt: `${baseIt} · ${extrasIt.join(' · ')}`,
    summaryEn: `${baseEn} · ${extrasEn.join(' · ')}`,
  };
}

export function matchesJobScheduleAt(
  cronExpression: string,
  scheduleConfig: JobScheduleConfig | undefined,
  calendars: ScheduleCalendarRecord[],
  date: Date,
): {
  shouldRun: boolean;
  blocked: boolean;
  blockReason?: string;
  calendarName?: string;
  triggerSource?: 'cron' | 'extra_exception';
} {
  const cfg = scheduleConfig ?? cronToVisualConfig(cronExpression).config;
  const tz = normalizeTimezone(cfg.timezone);
  const parts = getLocalDateParts(date, tz);

  // 1. Explicit include_date exception overrides blackouts and fires at that exact local minute
  for (const exc of cfg.exceptions) {
    if (exc.type === 'include_date' && exc.date === parts.dateStr && exc.time === parts.timeStr) {
      return { shouldRun: true, blocked: false, triggerSource: 'extra_exception' };
    }
  }

  // 2. Standard 5-field cron evaluation in configured timezone
  const parsed = parseCron5(cronExpression);
  if (!parsed) return { shouldRun: false, blocked: false };

  const matches =
    parsed.months.has(parts.month) &&
    parsed.daysOfMonth.has(parts.day) &&
    parsed.daysOfWeek.has(parts.dayOfWeek) &&
    parsed.hours.has(parts.hour) &&
    parsed.minutes.has(parts.minute);

  if (!matches) return { shouldRun: false, blocked: false };

  // 3. Check blackout calendars & local exclusions
  const excl = checkDateExclusion(parts, calendars, cfg.exceptions);
  if (excl.blocked) {
    return {
      shouldRun: false,
      blocked: true,
      blockReason: excl.reason,
      calendarName: excl.calendarName,
    };
  }

  return { shouldRun: true, blocked: false, triggerSource: 'cron' };
}

export function evaluateSchedule(
  cronExpression: string,
  scheduleConfig: JobScheduleConfig | undefined,
  calendars: ScheduleCalendarRecord[],
  options?: { fromDate?: Date; count?: number; maxDaysAhead?: number },
): ScheduleEvaluationResult {
  const cfg = scheduleConfig ?? cronToVisualConfig(cronExpression).config;
  const tz = normalizeTimezone(cfg.timezone);
  const effectiveCron = cfg.mode === 'visual' ? visualConfigToCron(cfg) : cronExpression.trim();
  const parsed = parseCron5(effectiveCron);
  const { summaryIt, summaryEn } = describeScheduleHuman(effectiveCron, cfg, calendars);

  if (!parsed) {
    return {
      valid: false,
      cronExpression: effectiveCron,
      timezone: tz,
      summaryIt,
      summaryEn,
      nextRunAt: null,
      upcomingRuns: [],
      skippedRuns: [],
    };
  }

  const targetCount = Math.max(1, Math.min(20, options?.count ?? 5));
  const maxMinutes = Math.max(1440, (options?.maxDaysAhead ?? 62) * 1440);
  const startBase = options?.fromDate ? new Date(options.fromDate.getTime()) : new Date();
  startBase.setSeconds(0, 0);
  startBase.setMinutes(startBase.getMinutes() + 1);

  const includeIndex = new Map<string, { reason?: string }>();
  for (const exc of cfg.exceptions) {
    if (exc.type === 'include_date') {
      includeIndex.set(`${exc.date} ${exc.time}`, { reason: exc.reason });
    }
  }

  const upcomingRuns: SchedulePreviewRun[] = [];
  const skippedRuns: ScheduleSkippedRun[] = [];

  const cursor = new Date(startBase.getTime());

  // Fast-forward smart stepping: check minute-by-minute up to maxMinutes,
  // skipping whole hours/days when hour/day doesn't match and no include_date matches that day.
  const includeDatesSet = new Set(
    cfg.exceptions.filter((e): e is Extract<JobScheduleException, { type: 'include_date' }> => e.type === 'include_date').map((e) => e.date),
  );

  let steps = 0;
  while (steps < maxMinutes && upcomingRuns.length < targetCount) {
    const parts = getLocalDateParts(cursor, tz);
    const extraKey = parts.localLabel;
    const extraHit = includeIndex.get(extraKey);

    if (extraHit) {
      upcomingRuns.push({
        runAt: cursor.toISOString(),
        localLabel: parts.localLabel,
        source: 'extra_exception',
        note: extraHit.reason,
      });
      cursor.setMinutes(cursor.getMinutes() + 1);
      steps += 1;
      continue;
    }

    const dayHasExtra = includeDatesSet.has(parts.dateStr);
    const dayMatchesCron =
      parsed.months.has(parts.month) && parsed.daysOfMonth.has(parts.day) && parsed.daysOfWeek.has(parts.dayOfWeek);

    if (!dayMatchesCron && !dayHasExtra) {
      // Jump to next midnight (minus a safe buffer for DST transitions)
      const minsLeftInDay = Math.max(1, (23 - parts.hour) * 60 + (60 - parts.minute));
      const jump = Math.min(minsLeftInDay, maxMinutes - steps);
      cursor.setMinutes(cursor.getMinutes() + jump);
      steps += jump;
      continue;
    }

    if (dayMatchesCron && !parsed.hours.has(parts.hour) && !dayHasExtra) {
      const minsLeftInHour = Math.max(1, 60 - parts.minute);
      const jump = Math.min(minsLeftInHour, maxMinutes - steps);
      cursor.setMinutes(cursor.getMinutes() + jump);
      steps += jump;
      continue;
    }

    if (dayMatchesCron && parsed.hours.has(parts.hour) && parsed.minutes.has(parts.minute)) {
      const excl = checkDateExclusion(parts, calendars, cfg.exceptions);
      if (excl.blocked) {
        if (skippedRuns.length < 10) {
          skippedRuns.push({
            runAt: cursor.toISOString(),
            localLabel: parts.localLabel,
            reason: excl.reason || 'Excluded by calendar',
            calendarName: excl.calendarName,
          });
        }
      } else {
        upcomingRuns.push({
          runAt: cursor.toISOString(),
          localLabel: parts.localLabel,
          source: 'cron',
        });
      }
    }

    cursor.setMinutes(cursor.getMinutes() + 1);
    steps += 1;
  }

  return {
    valid: true,
    cronExpression: effectiveCron,
    timezone: tz,
    summaryIt,
    summaryEn,
    nextRunAt: upcomingRuns[0]?.runAt ?? null,
    upcomingRuns,
    skippedRuns,
  };
}

function buildDefaultItalianHolidays(year: number): CalendarRule[] {
  const fixed: Array<[string, string]> = [
    ['01-01', 'Capodanno'],
    ['01-06', 'Epifania'],
    ['04-25', 'Festa della Liberazione'],
    ['05-01', 'Festa dei Lavoratori'],
    ['06-02', 'Festa della Repubblica'],
    ['08-15', 'Ferragosto'],
    ['11-01', 'Ognissanti'],
    ['12-08', 'Immacolata Concezione'],
    ['12-25', 'Natale'],
    ['12-26', 'Santo Stefano'],
  ];
  return fixed.map(([mmdd, label]) => ({
    id: `it_${year}_${mmdd.replace('-', '')}`,
    type: 'date' as const,
    date: `${year}-${mmdd}`,
    label: `${label} (${year})`,
  }));
}

function mapCalendarRow(row: Record<string, unknown>, linkedCount: number): ScheduleCalendarRecord {
  let rules: CalendarRule[] = [];
  try {
    const parsed = JSON.parse(String(row.rules_json ?? '[]'));
    if (Array.isArray(parsed)) rules = parsed as CalendarRule[];
  } catch {
    rules = [];
  }
  const rawKind = String(row.kind ?? 'custom');
  const kind: ScheduleCalendarKind = ['holidays', 'maintenance', 'business_hours', 'custom'].includes(rawKind)
    ? (rawKind as ScheduleCalendarKind)
    : 'custom';

  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    name: String(row.name),
    description: String(row.description ?? ''),
    timezone: normalizeTimezone(String(row.timezone ?? DEFAULT_SCHEDULE_TIMEZONE)),
    kind,
    rules,
    isDefault: Number(row.is_default ?? 0) === 1,
    linkedJobsCount: linkedCount,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

class ScheduleCalendarManager {
  public ensureDefaultCalendars(tenantId: string): void {
    const db = getConsoleDb();
    const existing = db
      .prepare('SELECT COUNT(*) AS cnt FROM schedule_calendars WHERE tenant_id = ?')
      .get(tenantId) as { cnt: number };
    if (Number(existing?.cnt ?? 0) > 0) return;

    const now = new Date().toISOString();
    const currentYear = new Date().getUTCFullYear();
    const holidayRules = [
      ...buildDefaultItalianHolidays(currentYear),
      ...buildDefaultItalianHolidays(currentYear + 1),
    ];

    const maintRules: CalendarRule[] = [
      {
        id: 'maint_sun_0200_0400',
        type: 'time_window',
        startTime: '02:00',
        endTime: '04:00',
        daysOfWeek: [0],
        label: 'Finestra manutenzione infrastrutturale domenica 02:00–04:00',
      },
    ];

    const stmt = db.prepare(
      `INSERT OR IGNORE INTO schedule_calendars (
        id, tenant_id, name, description, timezone, kind, rules_json, is_default, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    stmt.run(
      'cal_italy_holidays',
      tenantId,
      'Festività Nazionali Italia',
      'Esclude le festività nazionali italiane ufficiali (anno corrente e successivo).',
      'Europe/Rome',
      'holidays',
      JSON.stringify(holidayRules),
      1,
      now,
      now,
    );

    stmt.run(
      'cal_sunday_maintenance',
      tenantId,
      'Manutenzione Domenicale (02:00–04:00)',
      'Sospende le esecuzioni automatiche durante la finestra di backup e manutenzione domenicale.',
      'Europe/Rome',
      'maintenance',
      JSON.stringify(maintRules),
      0,
      now,
      now,
    );
  }

  private getLinkedCountsByCalendar(tenantId: string): Map<string, number> {
    const counts = new Map<string, number>();
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT schedule_config_json FROM collector_jobs WHERE tenant_id = ?')
      .all(tenantId) as Array<{ schedule_config_json: string | null }>;
    for (const row of rows) {
      if (!row.schedule_config_json) continue;
      try {
        const cfg = JSON.parse(row.schedule_config_json) as Partial<JobScheduleConfig>;
        if (Array.isArray(cfg.calendarIds)) {
          for (const cid of new Set(cfg.calendarIds)) {
            counts.set(cid, (counts.get(cid) ?? 0) + 1);
          }
        }
      } catch {
        // Ignore malformed legacy JSON
      }
    }
    return counts;
  }

  public listCalendars(tenantId: string): ScheduleCalendarRecord[] {
    this.ensureDefaultCalendars(tenantId);
    const db = getConsoleDb();
    const counts = this.getLinkedCountsByCalendar(tenantId);
    const rows = db
      .prepare('SELECT * FROM schedule_calendars WHERE tenant_id = ? ORDER BY is_default DESC, created_at ASC')
      .all(tenantId) as Array<Record<string, unknown>>;
    return rows.map((r) => mapCalendarRow(r, counts.get(String(r.id)) ?? 0));
  }

  public getCalendar(tenantId: string, id: string): ScheduleCalendarRecord | null {
    this.ensureDefaultCalendars(tenantId);
    const db = getConsoleDb();
    const row = db
      .prepare('SELECT * FROM schedule_calendars WHERE tenant_id = ? AND id = ?')
      .get(tenantId, id) as Record<string, unknown> | undefined;
    if (!row) return null;
    const counts = this.getLinkedCountsByCalendar(tenantId);
    return mapCalendarRow(row, counts.get(id) ?? 0);
  }

  public getCalendarsByIds(tenantId: string, ids: string[]): ScheduleCalendarRecord[] {
    if (!ids || ids.length === 0) return [];
    const all = this.listCalendars(tenantId);
    const wanted = new Set(ids);
    return all.filter((c) => wanted.has(c.id));
  }

  public createCalendar(
    tenantId: string,
    input: {
      name: string;
      description?: string;
      timezone?: string;
      kind?: ScheduleCalendarKind;
      rules?: CalendarRule[];
      isDefault?: boolean;
    },
  ): ScheduleCalendarRecord {
    this.ensureDefaultCalendars(tenantId);
    const name = (input.name ?? '').trim();
    if (!name) throw new Error('Calendar name is required.');
    const timezone = normalizeTimezone(input.timezone);
    const kind: ScheduleCalendarKind = ['holidays', 'maintenance', 'business_hours', 'custom'].includes(String(input.kind))
      ? (input.kind as ScheduleCalendarKind)
      : 'custom';
    const rules = sanitizeCalendarRules(input.rules ?? []);
    const id = `cal_${crypto.randomBytes(5).toString('hex')}`;
    const now = new Date().toISOString();

    const db = getConsoleDb();
    db.prepare(
      `INSERT INTO schedule_calendars (
        id, tenant_id, name, description, timezone, kind, rules_json, is_default, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      tenantId,
      name,
      (input.description ?? '').trim(),
      timezone,
      kind,
      JSON.stringify(rules),
      input.isDefault ? 1 : 0,
      now,
      now,
    );

    return this.getCalendar(tenantId, id)!;
  }

  public updateCalendar(
    tenantId: string,
    id: string,
    patch: Partial<{
      name: string;
      description: string;
      timezone: string;
      kind: ScheduleCalendarKind;
      rules: CalendarRule[];
      isDefault: boolean;
    }>,
  ): ScheduleCalendarRecord | null {
    const current = this.getCalendar(tenantId, id);
    if (!current) return null;

    const nextName = patch.name !== undefined ? patch.name.trim() : current.name;
    if (!nextName) throw new Error('Calendar name is required.');
    const nextTz = patch.timezone !== undefined ? normalizeTimezone(patch.timezone) : current.timezone;
    const nextKind: ScheduleCalendarKind =
      patch.kind !== undefined && ['holidays', 'maintenance', 'business_hours', 'custom'].includes(patch.kind)
        ? patch.kind
        : current.kind;
    const nextRules = patch.rules !== undefined ? sanitizeCalendarRules(patch.rules) : current.rules;
    const now = new Date().toISOString();

    const db = getConsoleDb();
    db.prepare(
      `UPDATE schedule_calendars
       SET name = ?, description = ?, timezone = ?, kind = ?, rules_json = ?, is_default = ?, updated_at = ?
       WHERE tenant_id = ? AND id = ?`,
    ).run(
      nextName,
      patch.description !== undefined ? patch.description.trim() : current.description,
      nextTz,
      nextKind,
      JSON.stringify(nextRules),
      (patch.isDefault ?? current.isDefault) ? 1 : 0,
      now,
      tenantId,
      id,
    );

    return this.getCalendar(tenantId, id);
  }

  public deleteCalendar(tenantId: string, id: string): { deleted: boolean; unlinkedJobs: number } {
    const db = getConsoleDb();
    const res = db
      .prepare('DELETE FROM schedule_calendars WHERE tenant_id = ? AND id = ?')
      .run(tenantId, id);
    if (Number(res.changes) === 0) return { deleted: false, unlinkedJobs: 0 };

    // Safely unlink deleted calendar from any job referencing it
    const jobs = db
      .prepare('SELECT id, schedule_config_json FROM collector_jobs WHERE tenant_id = ?')
      .all(tenantId) as Array<{ id: string; schedule_config_json: string | null }>;
    let unlinkedJobs = 0;
    const now = new Date().toISOString();
    const upd = db.prepare('UPDATE collector_jobs SET schedule_config_json = ?, updated_at = ? WHERE tenant_id = ? AND id = ?');

    for (const j of jobs) {
      if (!j.schedule_config_json) continue;
      try {
        const cfg = JSON.parse(j.schedule_config_json) as Partial<JobScheduleConfig>;
        if (Array.isArray(cfg.calendarIds) && cfg.calendarIds.includes(id)) {
          cfg.calendarIds = cfg.calendarIds.filter((c) => c !== id);
          upd.run(JSON.stringify(cfg), now, tenantId, j.id);
          unlinkedJobs++;
        }
      } catch {
        // Ignore malformed legacy JSON
      }
    }

    return { deleted: true, unlinkedJobs };
  }
}

export const calendarManager = new ScheduleCalendarManager();
