import type { CalendarRule, CollectorJobRecord } from '../../types/collector';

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

export function buildItalyHolidaysPreset(year: number): CalendarRule[] {
  return [
    { id: `it_ny_${year}`, type: 'date', date: `${year}-01-01`, label: 'Capodanno' },
    { id: `it_ep_${year}`, type: 'date', date: `${year}-01-06`, label: 'Epifania' },
    { id: `it_lib_${year}`, type: 'date', date: `${year}-04-25`, label: 'Festa della Liberazione' },
    { id: `it_lab_${year}`, type: 'date', date: `${year}-05-01`, label: 'Festa dei Lavoratori' },
    { id: `it_rep_${year}`, type: 'date', date: `${year}-06-02`, label: 'Festa della Repubblica' },
    { id: `it_fer_${year}`, type: 'date', date: `${year}-08-15`, label: 'Ferragosto' },
    { id: `it_san_${year}`, type: 'date', date: `${year}-11-01`, label: 'Ognissanti' },
    { id: `it_imm_${year}`, type: 'date', date: `${year}-12-08`, label: 'Immacolata Concezione' },
    { id: `it_xmas_${year}`, type: 'date', date: `${year}-12-25`, label: 'Natale' },
    { id: `it_stef_${year}`, type: 'date', date: `${year}-12-26`, label: 'Santo Stefano' },
  ];
}

export function formatRelativeTime(isoDate: string | null, isIt: boolean): string {
  if (!isoDate) return '—';
  const diffMs = new Date(isoDate).getTime() - Date.now();
  if (!Number.isFinite(diffMs)) return '—';
  if (diffMs <= 0) return isIt ? 'imminente' : 'due now';
  const totalMin = Math.round(diffMs / 60000);
  if (totalMin < 60) return isIt ? `tra ${totalMin} min` : `in ${totalMin}m`;
  const hours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (hours < 24) {
    return isIt
      ? remMin > 0
        ? `tra ${hours}h ${remMin}m`
        : `tra ${hours}h`
      : remMin > 0
        ? `in ${hours}h ${remMin}m`
        : `in ${hours}h`;
  }
  const days = Math.floor(hours / 24);
  return isIt ? `tra ${days}g` : `in ${days}d`;
}

export function getJobScheduleSummary(job: CollectorJobRecord, isIt: boolean): string {
  return isIt ? job.scheduleSummaryIt || job.cronExpression : job.scheduleSummaryEn || job.cronExpression;
}

export function formatJobScheduleMeta(
  job: CollectorJobRecord,
  isIt: boolean,
  options?: { includeTimezone?: boolean },
): string {
  const parts: string[] = [job.cronExpression];
  if (options?.includeTimezone) {
    parts.push(job.scheduleConfig?.timezone ?? 'Europe/Rome');
  }
  const calCount = job.scheduleConfig?.calendarIds.length ?? 0;
  const exCount = job.scheduleConfig?.exceptions.length ?? 0;
  if (calCount > 0) parts.push(`${calCount} cal.`);
  if (exCount > 0) parts.push(`${exCount} ${isIt ? 'ecc.' : 'exc.'}`);
  return parts.join(' · ');
}

export function describeCalendarRule(rule: CalendarRule, isIt: boolean): string {
  const dayNames = isIt ? WEEKDAY_SHORT_IT : WEEKDAY_SHORT_EN;
  if (rule.type === 'date') return `${isIt ? 'Data' : 'Date'} ${rule.date}`;
  if (rule.type === 'date_range') return `${rule.startDate} → ${rule.endDate}`;
  if (rule.type === 'weekday_block') {
    return `${isIt ? 'Giorni' : 'Days'}: ${(rule.daysOfWeek ?? []).map((d) => dayNames[d]).join(', ')}`;
  }
  const days =
    rule.daysOfWeek && rule.daysOfWeek.length > 0 ? ` (${rule.daysOfWeek.map((d) => dayNames[d]).join(', ')})` : '';
  return `Blackout ${rule.startTime}–${rule.endTime}${days}`;
}
