import type { SchedulerStatusSnapshot } from '../shared/types/schedules.js';
import { calendarManager, evaluateSchedule, type JobScheduleConfig, matchesJobScheduleAt } from './calendars.js';
import { computeNextRunAt, matchesCron, type ParsedCron, parseCronExpression } from './cron.js';
import { DEFAULT_WORKSPACE_ID } from './db/migrate.js';
import { jobsRepo } from './db/repositories/jobsRepo.js';
import { toIsoOrNull } from './db/repositories/utils.js';
import { eventBus } from './eventBus.js';
import type { CollectorSourceRecord, DemoExecution } from './tenantStore.js';

export { computeNextRunAt, matchesCron, type ParsedCron, parseCronExpression, type SchedulerStatusSnapshot };

export class CollectorCronScheduler {
  private timer: NodeJS.Timeout | null = null;
  private lastEvaluatedMinuteKey = '';
  private running = false;
  private getSourcesFn: (tenantId: string) => Promise<CollectorSourceRecord[]> | CollectorSourceRecord[];
  private runSourceFn: (tenantId: string, sourceId: string, triggeredBy: string) => Promise<DemoExecution>;
  private getJobsFn?: (tenantId: string) =>
    | Promise<
        Array<{
          id: string;
          name: string;
          sourceId: string;
          cronExpression: string;
          scheduleConfig?: JobScheduleConfig;
          enabled: boolean;
        }>
      >
    | Array<{
        id: string;
        name: string;
        sourceId: string;
        cronExpression: string;
        scheduleConfig?: JobScheduleConfig;
        enabled: boolean;
      }>;
  private runJobFn?: (tenantId: string, jobId: string, triggeredBy: string) => Promise<unknown>;

  constructor(
    getSourcesFn: (tenantId: string) => Promise<CollectorSourceRecord[]> | CollectorSourceRecord[],
    runSourceFn: (tenantId: string, sourceId: string, triggeredBy: string) => Promise<DemoExecution>,
    getJobsFn?: (tenantId: string) =>
      | Promise<
          Array<{
            id: string;
            name: string;
            sourceId: string;
            cronExpression: string;
            scheduleConfig?: JobScheduleConfig;
            enabled: boolean;
          }>
        >
      | Array<{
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

  private async ensureStateRow(tenantId = DEFAULT_WORKSPACE_ID): Promise<{
    enabled: boolean;
    lastTickAt: string | null;
    totalScheduledRuns: number;
  }> {
    const row = await jobsRepo.ensureSchedulerState(tenantId);
    return {
      enabled: Boolean(row.enabled),
      lastTickAt: toIsoOrNull(row.lastTickAt),
      totalScheduledRuns: Number(row.totalScheduledRuns ?? 0),
    };
  }

  public start(): void {
    if (this.timer) return;
    void this.ensureStateRow(DEFAULT_WORKSPACE_ID).catch(() => {});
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

  public async setEnabled(tenantId: string, enabled: boolean): Promise<SchedulerStatusSnapshot> {
    await jobsRepo.setSchedulerEnabled(tenantId, enabled);
    const snapshot = await this.getStatus(tenantId);
    eventBus.publish(tenantId, 'scheduler:updated', {
      enabled: snapshot.enabled,
      nextScheduledSource: snapshot.nextScheduledSource,
    });
    return snapshot;
  }

  public async getStatus(tenantId = DEFAULT_WORKSPACE_ID): Promise<SchedulerStatusSnapshot> {
    const [state, sources, jobs, allCalendars] = await Promise.all([
      this.ensureStateRow(tenantId),
      Promise.resolve(this.getSourcesFn(tenantId)),
      this.getJobsFn ? Promise.resolve(this.getJobsFn(tenantId)) : Promise.resolve([]),
      calendarManager.listCalendars(tenantId),
    ]);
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
      activeSourcesCount:
        jobs.length > 0
          ? jobs.filter((j) => j.enabled).length
          : schedules.filter((s) => s.enabled && s.validCron).length,
      nextScheduledSource: next,
      schedules,
    };
  }

  public async tick(forceNow?: Date): Promise<string[]> {
    if (this.running) return [];
    const tenantId = DEFAULT_WORKSPACE_ID;
    const state = await this.ensureStateRow(tenantId);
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
      // 1. Evaluate dedicated collector_jobs first (timezone + calendars + exceptions aware)
      if (this.getJobsFn && this.runJobFn) {
        const [calendars, rawJobs] = await Promise.all([
          calendarManager.listCalendars(tenantId),
          Promise.resolve(this.getJobsFn(tenantId)),
        ]);
        const calMap = new Map(calendars.map((c) => [c.id, c]));
        const jobs = rawJobs.filter((j) => j.enabled);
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
              const triggerLabel =
                verdict.triggerSource === 'extra_exception' ? 'cron-scheduler-exception' : 'cron-scheduler';
              await this.runJobFn(tenantId, job.id, triggerLabel);
              triggered.push(job.id);
            } catch {
              // Logged by job/pipeline runner
            }
          }
        }
      }

      // 2. Fallback: evaluate enabled sources not governed by a dedicated job
      const allSources = await Promise.resolve(this.getSourcesFn(tenantId));
      const sources = allSources.filter((s) => s.enabled && !coveredSourceIds.has(s.id));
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

      await jobsRepo.recordSchedulerTick(tenantId, triggered.length, now);

      if (triggered.length > 0) {
        const snapshot = await this.getStatus(tenantId);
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
