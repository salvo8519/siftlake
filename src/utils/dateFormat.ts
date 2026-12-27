import type { Locale } from '../types/collector';

export type DisplayTimeZone =
  | 'UTC'
  | 'Europe/Rome'
  | 'Europe/London'
  | 'Europe/Berlin'
  | 'America/New_York'
  | 'Asia/Tokyo';

export const DISPLAY_TIMEZONE_OPTIONS: ReadonlyArray<{
  id: DisplayTimeZone;
  labelIt: string;
  labelEn: string;
  badge: string;
}> = [
  { id: 'UTC', labelIt: 'UTC (standard piattaforma)', labelEn: 'UTC (platform standard)', badge: 'UTC' },
  { id: 'Europe/Rome', labelIt: 'Italia (Roma · CET/CEST)', labelEn: 'Italy (Rome · CET/CEST)', badge: 'IT' },
  { id: 'Europe/London', labelIt: 'Regno Unito (Londra)', labelEn: 'United Kingdom (London)', badge: 'UK' },
  { id: 'Europe/Berlin', labelIt: 'Europa Centrale (Berlino)', labelEn: 'Central Europe (Berlin)', badge: 'DE' },
  { id: 'America/New_York', labelIt: 'USA Est (New York)', labelEn: 'US Eastern (New York)', badge: 'US' },
  { id: 'Asia/Tokyo', labelIt: 'Giappone (Tokyo)', labelEn: 'Japan (Tokyo)', badge: 'JP' },
];

export const DEFAULT_DISPLAY_TIMEZONE: DisplayTimeZone = 'UTC';

const DISPLAY_TZ_SET = new Set<string>(DISPLAY_TIMEZONE_OPTIONS.map((o) => o.id));
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const BARE_ISO_TS_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;

export function isSupportedDisplayTimeZone(tz: string | null | undefined): tz is DisplayTimeZone {
  return Boolean(tz && DISPLAY_TZ_SET.has(tz));
}

export function resolveIntlLocale(locale: Locale): string {
  return locale === 'it' ? 'it-IT' : 'en-GB';
}

/**
 * Parses any timestamp value deterministically as UTC when no timezone offset is present.
 */
export function parseUtcDate(value: Date | string | number | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  let normalized = trimmed;
  if (DATE_ONLY_RE.test(normalized)) {
    normalized = `${normalized}T00:00:00.000Z`;
  } else if (BARE_ISO_TS_RE.test(normalized)) {
    normalized = `${normalized.replace(' ', 'T')}Z`;
  } else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(normalized)) {
    normalized = normalized.replace(' ', 'T');
  }
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDateTime(
  value: Date | string | number | null | undefined,
  locale: Locale,
  timeZone: string = DEFAULT_DISPLAY_TIMEZONE,
  options?: { includeSeconds?: boolean; showTimeZone?: boolean },
): string {
  const d = parseUtcDate(value);
  if (!d) return '—';
  const includeSeconds = options?.includeSeconds ?? true;
  const showTimeZone = options?.showTimeZone ?? true;
  const formatted = new Intl.DateTimeFormat(resolveIntlLocale(locale), {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(includeSeconds ? { second: '2-digit' } : {}),
    hour12: false,
    ...(showTimeZone && timeZone !== 'UTC' ? { timeZoneName: 'short' } : {}),
  }).format(d);
  if (showTimeZone && timeZone === 'UTC') {
    return `${formatted} UTC`;
  }
  return formatted;
}

export function formatShortDateTime(
  value: Date | string | number | null | undefined,
  locale: Locale,
  timeZone: string = DEFAULT_DISPLAY_TIMEZONE,
): string {
  const d = parseUtcDate(value);
  if (!d) return '—';
  const formatted = new Intl.DateTimeFormat(resolveIntlLocale(locale), {
    timeZone,
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    ...(timeZone !== 'UTC' ? { timeZoneName: 'short' } : {}),
  }).format(d);
  return timeZone === 'UTC' ? `${formatted} UTC` : formatted;
}

/**
 * Formats calendar dates (YYYY-MM-DD) strictly in UTC so midnight UTC never shifts to the previous day.
 * Full timestamps use the requested display timezone.
 */
export function formatDateOnly(
  value: Date | string | number | null | undefined,
  locale: Locale,
  timeZone: string = DEFAULT_DISPLAY_TIMEZONE,
): string {
  const isPureDate = typeof value === 'string' && DATE_ONLY_RE.test(value.trim());
  const d = parseUtcDate(value);
  if (!d) return '—';
  return new Intl.DateTimeFormat(resolveIntlLocale(locale), {
    timeZone: isPureDate ? 'UTC' : timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

export function formatTimeOnly(
  value: Date | string | number | null | undefined,
  locale: Locale,
  timeZone: string = DEFAULT_DISPLAY_TIMEZONE,
  options?: { includeSeconds?: boolean; showTimeZone?: boolean },
): string {
  const d = parseUtcDate(value);
  if (!d) return '—';
  const includeSeconds = options?.includeSeconds ?? true;
  const showTimeZone = options?.showTimeZone ?? true;
  const formatted = new Intl.DateTimeFormat(resolveIntlLocale(locale), {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    ...(includeSeconds ? { second: '2-digit' } : {}),
    hour12: false,
    ...(showTimeZone && timeZone !== 'UTC' ? { timeZoneName: 'short' } : {}),
  }).format(d);
  return showTimeZone && timeZone === 'UTC' ? `${formatted} UTC` : formatted;
}
