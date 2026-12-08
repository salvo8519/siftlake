import { calendarManager, evaluateSchedule, type JobScheduleConfig, matchesJobScheduleAt } from './calendars.js';
import { DEFAULT_WORKSPACE_ID, getConsoleDb } from './db.js';
import { eventBus } from './eventBus.js';
import type { CollectorSourceRecord, DemoExecution } from './tenantStore.js';

function parseCronField(field: string, min: number, max: number): Set<number> | null {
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

export interface ParsedCron {
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
}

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
    parsed.minutes.has(date.getMinutes()) &&
    parsed.hours.has(date.getHours()) &&
    parsed.daysOfMonth.has(date.getDate()) &&
    parsed.months.has(date.getMonth() + 1) &&
    parsed.daysOfWeek.has(date.getDay())
  );
}

export function computeNextRunAt(expr: string, fromDate = new Date()): string | null {
  const parsed = parseCronExpression(expr);
  if (!parsed) return null;
  const cursor = new Date(fromDate.getTime());
  cursor.setSeconds(0, 0);
  cursor.setMinutes(cursor.getMinutes() + 1);

  // Search up to 31 days ahead (44,640 minutes)
  for (let i = 0; i < 44640; i++) {
    if (
      parsed.months.has(cursor.getMonth() + 1) &&
      parsed.daysOfMonth.has(cursor.getDate()) &&
      parsed.daysOfWeek.has(cursor.getDay()) &&
      parsed.hours.has(cursor.getHours()) &&
      parsed.minutes.has(cursor.getMinutes())
    ) {
      return cursor.toISOString();
    }
    cursor.setMinutes(cursor.getMinutes() + 1);
  }
  return null;
}

export interface SchedulerStatusSnapshot {
  enabled: boolean;
  lastTickAt: string | null;
  totalScheduledRuns: number;
  activeSourcesCount: number;
  nextScheduledSource: {
    sourceId: string;
    sourceName: string;
    schedule: string;
    nextRunAt: string;
  } | null;
  schedules: Array<{
    sourceId: string;
    sourceName: string;
    schedule: string;
    enabled: boolean;
    validCron: boolean;
    nextRunAt: string | null;
  }>;
}

export class CollectorCronScheduler {
  private timer: NodeJS.Timeout | null = null;
  private lastEvaluatedMinuteKey = '';
  private running = false;
  private getSourcesFn: (tenantId: string) => CollectorSourceRecord[];
  private runSourceFn: (tenantId: string, sourceId: string, triggeredBy: string) => Promise<DemoExecution>;
  private getJobsFn?: (tenantId: string) => Array<{
    id: string;
    name: string;
    sourceId: string;
    cronExpression: string;
    scheduleConfig?: JobScheduleConfig;
    enabled: boolean;
  }>;
  private runJobFn?: (tenantId: string, jobId: string, triggeredBy: string) => Promise<unknown>;

  constructor(
    getSourcesFn: (tenantId: string) => CollectorSourceRecord[],
    runSourceFn: (tenantId: string, sourceId: string, triggeredBy: string) => Promise<DemoExecution>,
    getJobsFn?: (tenantId: string) => Array<{
      id: string;
      name: string;
      sourceId: string;
      cronExpression: string;
      scheduleConfig?: JobScheduleConfig;
      enabled: boolean;
    }>,
    runJobFn?: (tenantId: string, jobId: string, triggeredBy: string) => Promise<unknown>,
  ) {
    this.getSourcesFn = getSourcesFn;
    this.runSourceFn = runSourceFn;
    this.getJobsFn = getJobsFn;
    this.runJobFn = runJobFn;
  }

  private ensureStateRow(tenantId = DEFAULT_WORKSPACE_ID): {
    enabled: boolean;
    lastTickAt: string | null;
    totalScheduledRuns: number;
  } {
    const db = getConsoleDb();
    const row = db
      .prepare('SELECT enabled, last_tick_at, total_scheduled_runs FROM scheduler_state WHERE tenant_id = ?')
      .get(tenantId) as { enabled: number; last_tick_at: string | null; total_scheduled_runs: number } | undefined;
    if (!row) {
      const now = new Date().toISOString();
      db.prepare(
        'INSERT INTO scheduler_state (tenant_id, enabled, last_tick_at, total_scheduled_runs, updated_at) VALUES (?, 1, NULL, 0, ?)',
      ).run(tenantId, now);
      return { enabled: true, lastTickAt: null, totalScheduledRuns: 0 };
    }
    return {
      enabled: Number(row.enabled) === 1,
      lastTickAt: row.last_tick_at,
      totalScheduledRuns: Number(row.total_scheduled_runs),
    };
  }

  public start(): void {
    if (this.timer) return;
    this.ensureStateRow(DEFAULT_WORKSPACE_ID);
    this.timer = setInterval(() => {
      void this.tick();
    }, 20000);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public setEnabled(tenantId: string, enabled: boolean): SchedulerStatusSnapshot {
    this.ensureStateRow(tenantId);
    const db = getConsoleDb();
    db.prepare('UPDATE scheduler_state SET enabled = ?, updated_at = ? WHERE tenant_id = ?').run(
      enabled ? 1 : 0,
      new Date().toISOString(),
      tenantId,
    );
    const snapshot = this.getStatus(tenantId);
    eventBus.publish(tenantId, 'scheduler:updated', {
      enabled: snapshot.enabled,
      nextScheduledSource: snapshot.nextScheduledSource,
    });
    return snapshot;
  }

  public getStatus(tenantId = DEFAULT_WORKSPACE_ID): SchedulerStatusSnapshot {
    const state = this.ensureStateRow(tenantId);
    const sources = this.getSourcesFn(tenantId);
    const jobs = this.getJobsFn ? this.getJobsFn(tenantId) : [];
    const now = new Date();

    const schedules = sources.map((src) => {
      const validCron = Boolean(parseCronExpression(src.schedule));
      const nextRunAt = src.enabled && validCron ? computeNextRunAt(src.schedule, now) : null;
      return {
        sourceId: src.id,
        sourceName: src.name,
        schedule: src.schedule,
        enabled: src.enabled,
        validCron,
        nextRunAt,
      };
    });

    const allCalendars = calendarManager.listCalendars(tenantId);
    const calMap = new Map(allCalendars.map((c) => [c.id, c]));

    const jobUpcoming = jobs
      .filter((j) => j.enabled && Boolean(parseCronExpression(j.cronExpression)))
      .map((j) => {
        const linked = (j.scheduleConfig?.calendarIds ?? [])
          .map((id) => calMap.get(id))
          .filter((c): c is NonNullable<typeof c> => Boolean(c));
        const evalRes = evaluateSchedule(j.cronExpression, j.scheduleConfig, linked, { fromDate: now, count: 1 });
        return {
          sourceId: j.sourceId,
          sourceName: j.name,
          schedule: j.cronExpression,
          nextRunAt: evalRes.nextRunAt,
        };
      })
      .filter((j): j is typeof j & { nextRunAt: string } => Boolean(j.nextRunAt));

    const sourceUpcoming = schedules
      .filter((s): s is typeof s & { nextRunAt: string } => Boolean(s.enabled && s.nextRunAt))
      .map((s) => ({
        sourceId: s.sourceId,
        sourceName: s.sourceName,
        schedule: s.schedule,
        nextRunAt: s.nextRunAt,
      }));

    const upcoming = [...jobUpcoming, ...sourceUpcoming].sort((a, b) => a.nextRunAt.localeCompare(b.nextRunAt));

    const next = upcoming[0] ?? null;

    return {
      enabled: state.enabled,
      lastTickAt: state.lastTickAt,
      totalScheduledRuns: state.totalScheduledRuns,
      activeSourcesCount: jobs.length > 0 ? jobs.filter((j) => j.enabled).length : schedules.filter((s) => s.enabled && s.validCron).length,
      nextScheduledSource: next,
      schedules,
    };
  }

  public async tick(forceNow?: Date): Promise<string[]> {
    if (this.running) return [];
    const tenantId = DEFAULT_WORKSPACE_ID;
    const state = this.ensureStateRow(tenantId);
    if (!state.enabled) return [];

    const now = forceNow ?? new Date();
    const minuteKey = `${now.getUTCFullYear()}-${now.getUTCMonth()}-${now.getUTCDate()}-${now.getUTCHours()}-${now.getUTCMinutes()}`;
    if (!forceNow && minuteKey === this.lastEvaluatedMinuteKey) {
      return [];
    }
    this.lastEvaluatedMinuteKey = minuteKey;
    this.running = true;

    const triggered: string[] = [];
    const coveredSourceIds = new Set<string>();
    try {
      const db = getConsoleDb();

      // 1. Evaluate dedicated collector_jobs first (timezone + calendars + exceptions aware)
      if (this.getJobsFn && this.runJobFn) {
        const calMap = new Map(calendarManager.listCalendars(tenantId).map((c) => [c.id, c]));
        const jobs = this.getJobsFn(tenantId).filter((j) => j.enabled);
        for (const job of jobs) {
          coveredSourceIds.add(job.sourceId);
          const linked = (job.scheduleConfig?.calendarIds ?? [])
            .map((id) => calMap.get(id))
            .filter((c): c is NonNullable<typeof c> => Boolean(c));
          const verdict = matchesJobScheduleAt(job.cronExpression, job.scheduleConfig, linked, now);
          if (verdict.blocked) {
            eventBus.publish(tenantId, 'scheduler:skipped', {
              jobId: job.id,
              jobName: job.name,
              reason: verdict.blockReason ?? 'Excluded by operational calendar',
              calendarName: verdict.calendarName ?? null,
              at: now.toISOString(),
            });
            continue;
          }
          if (verdict.shouldRun) {
            try {
              const triggerLabel = verdict.triggerSource === 'extra_exception' ? 'cron-scheduler-exception' : 'cron-scheduler';
              await this.runJobFn(tenantId, job.id, triggerLabel);
              triggered.push(job.id);
            } catch {
              // Logged by job/pipeline runner
            }
          }
        }
      }

      // 2. Fallback: evaluate enabled sources not governed by a dedicated job
      const sources = this.getSourcesFn(tenantId).filter((s) => s.enabled && !coveredSourceIds.has(s.id));
      for (const src of sources) {
        if (matchesCron(src.schedule, now)) {
          try {
            await this.runSourceFn(tenantId, src.id, 'cron-scheduler');
            triggered.push(src.id);
          } catch {
            // Individual source failure is already logged by pipeline engine
          }
        }
      }

      db.prepare(
        `UPDATE scheduler_state
         SET last_tick_at = ?, total_scheduled_runs = total_scheduled_runs + ?, updated_at = ?
         WHERE tenant_id = ?`,
      ).run(now.toISOString(), triggered.length, now.toISOString(), tenantId);

      if (triggered.length > 0) {
        const snapshot = this.getStatus(tenantId);
        eventBus.publish(tenantId, 'scheduler:updated', {
          enabled: snapshot.enabled,
          triggered,
          totalScheduledRuns: snapshot.totalScheduledRuns,
        });
      }
    } finally {
      this.running = false;
    }

    return triggered;
  }
}
