export interface ParsedCron {
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
}

/**
 * Parses a single 5-field cron component (`*`, `* /n`, `a-b`, `a-b/n`, `a,b,c`).
 */
export function parseCronField(field: string, min: number, max: number): Set<number> | null {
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

/**
 * Parses a standard 5-field cron expression (`min hour dom month dow`).
 * Normalizes Sunday (`7`) to `0`.
 */
export function parseCronExpression(expr: string): ParsedCron | null {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const minutes = parseCronField(parts[0], 0, 59);
  const hours = parseCronField(parts[1], 0, 23);
  const daysOfMonth = parseCronField(parts[2], 1, 31);
  const months = parseCronField(parts[3], 1, 12);
  const daysOfWeekRaw = parseCronField(parts[4], 0, 7);
  if (!minutes || !hours || !daysOfMonth || !months || !daysOfWeekRaw) return null;

  const daysOfWeek = new Set<number>();
  for (const d of daysOfWeekRaw) {
    daysOfWeek.add(d === 7 ? 0 : d);
  }
  return { minutes, hours, daysOfMonth, months, daysOfWeek };
}

export function matchesCron(expr: string, date: Date): boolean {
  const parsed = parseCronExpression(expr);
  if (!parsed) return false;
  return (
    parsed.minutes.has(date.getUTCMinutes()) &&
    parsed.hours.has(date.getUTCHours()) &&
    parsed.daysOfMonth.has(date.getUTCDate()) &&
    parsed.months.has(date.getUTCMonth() + 1) &&
    parsed.daysOfWeek.has(date.getUTCDay())
  );
}

export function computeNextRunAt(expr: string, fromDate = new Date()): string | null {
  const parsed = parseCronExpression(expr);
  if (!parsed) return null;
  const cursor = new Date(fromDate.getTime());
  cursor.setUTCSeconds(0, 0);
  cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);

  // Search up to 31 days ahead (44,640 minutes) in UTC
  for (let i = 0; i < 44640; i++) {
    if (
      parsed.months.has(cursor.getUTCMonth() + 1) &&
      parsed.daysOfMonth.has(cursor.getUTCDate()) &&
      parsed.daysOfWeek.has(cursor.getUTCDay()) &&
      parsed.hours.has(cursor.getUTCHours()) &&
      parsed.minutes.has(cursor.getUTCMinutes())
    ) {
      return cursor.toISOString();
    }
    cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
  }
  return null;
}
