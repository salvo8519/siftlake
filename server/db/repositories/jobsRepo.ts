import { and, asc, count, eq, sql } from 'drizzle-orm';
import { getDb } from '../client.js';
import { withTenantTx } from '../rls.js';
import { collectorJobs, schedulerState } from '../schema/schedules.js';

export type CollectorJobDbRow = typeof collectorJobs.$inferSelect;
export type SchedulerStateDbRow = typeof schedulerState.$inferSelect;

export const jobsRepo = {
  async countByTenant(tenantId: string): Promise<number> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx.select({ cnt: count() }).from(collectorJobs).where(eq(collectorJobs.tenantId, tenantId));
      return Number(row?.cnt ?? 0);
    });
  },

  async insertDefaultsIfMissing(
    tenantId: string,
    defaults: Array<{
      id: string;
      name: string;
      description: string;
      sourceId: string;
      cronExpression: string;
      mode: string;
      basePath: string;
      recursive: boolean;
      includeRegex: string;
      excludeRegex: string;
      fileFormats: string[];
      parserOptions: Record<string, unknown>;
      now: Date;
    }>,
  ): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      for (const d of defaults) {
        await tx
          .insert(collectorJobs)
          .values({
            id: d.id,
            tenantId,
            name: d.name,
            description: d.description,
            sourceId: d.sourceId,
            cronExpression: d.cronExpression,
            mode: d.mode,
            basePath: d.basePath,
            recursive: d.recursive,
            includeRegex: d.includeRegex,
            excludeRegex: d.excludeRegex,
            fileFormats: d.fileFormats,
            parserOptions: d.parserOptions,
            retryMax: 3,
            timeoutSeconds: 60,
            enabled: true,
            lastRunAt: null,
            lastStatus: null,
            lastMatchedCount: 0,
            createdAt: d.now,
            updatedAt: d.now,
          })
          .onConflictDoNothing();
      }
    });
  },

  async list(tenantId: string): Promise<CollectorJobDbRow[]> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) =>
      tx.select().from(collectorJobs).where(eq(collectorJobs.tenantId, tenantId)).orderBy(asc(collectorJobs.createdAt)),
    );
  },

  async getById(tenantId: string, id: string): Promise<CollectorJobDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(collectorJobs)
        .where(and(eq(collectorJobs.tenantId, tenantId), eq(collectorJobs.id, id)));
      return row ?? null;
    });
  },

  async insert(
    tenantId: string,
    record: {
      id: string;
      name: string;
      description: string;
      sourceId: string;
      cronExpression: string;
      scheduleConfig: Record<string, unknown>;
      mode: string;
      basePath: string;
      recursive: boolean;
      includeRegex: string;
      excludeRegex: string;
      fileFormats: string[];
      parserOptions: Record<string, unknown>;
      retryMax: number;
      timeoutSeconds: number;
      enabled: boolean;
      now: Date;
    },
  ): Promise<CollectorJobDbRow> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .insert(collectorJobs)
        .values({
          id: record.id,
          tenantId,
          name: record.name,
          description: record.description,
          sourceId: record.sourceId,
          cronExpression: record.cronExpression,
          scheduleConfig: record.scheduleConfig,
          mode: record.mode,
          basePath: record.basePath,
          recursive: record.recursive,
          includeRegex: record.includeRegex,
          excludeRegex: record.excludeRegex,
          fileFormats: record.fileFormats,
          parserOptions: record.parserOptions,
          retryMax: record.retryMax,
          timeoutSeconds: record.timeoutSeconds,
          enabled: record.enabled,
          lastRunAt: null,
          lastStatus: null,
          lastMatchedCount: 0,
          createdAt: record.now,
          updatedAt: record.now,
        })
        .returning();
      return row;
    });
  },

  async update(
    tenantId: string,
    id: string,
    patch: {
      name: string;
      description: string;
      sourceId: string;
      cronExpression: string;
      scheduleConfig: Record<string, unknown>;
      mode: string;
      basePath: string;
      recursive: boolean;
      includeRegex: string;
      excludeRegex: string;
      fileFormats: string[];
      parserOptions: Record<string, unknown>;
      retryMax: number;
      timeoutSeconds: number;
      enabled: boolean;
      now: Date;
    },
  ): Promise<CollectorJobDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .update(collectorJobs)
        .set({
          name: patch.name,
          description: patch.description,
          sourceId: patch.sourceId,
          cronExpression: patch.cronExpression,
          scheduleConfig: patch.scheduleConfig,
          mode: patch.mode,
          basePath: patch.basePath,
          recursive: patch.recursive,
          includeRegex: patch.includeRegex,
          excludeRegex: patch.excludeRegex,
          fileFormats: patch.fileFormats,
          parserOptions: patch.parserOptions,
          retryMax: patch.retryMax,
          timeoutSeconds: patch.timeoutSeconds,
          enabled: patch.enabled,
          updatedAt: patch.now,
        })
        .where(and(eq(collectorJobs.tenantId, tenantId), eq(collectorJobs.id, id)))
        .returning();
      return row ?? null;
    });
  },

  async delete(tenantId: string, id: string): Promise<boolean> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const deleted = await tx
        .delete(collectorJobs)
        .where(and(eq(collectorJobs.tenantId, tenantId), eq(collectorJobs.id, id)))
        .returning({ id: collectorJobs.id });
      return deleted.length > 0;
    });
  },

  async recordRunOutcome(tenantId: string, id: string, status: string, matchedCount: number, now: Date): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      await tx
        .update(collectorJobs)
        .set({
          lastRunAt: now,
          lastStatus: status,
          lastMatchedCount: matchedCount,
          updatedAt: now,
        })
        .where(and(eq(collectorJobs.tenantId, tenantId), eq(collectorJobs.id, id)));
    });
  },

  async ensureSchedulerState(tenantId: string): Promise<SchedulerStateDbRow> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [existing] = await tx.select().from(schedulerState).where(eq(schedulerState.tenantId, tenantId));
      if (existing) return existing;

      const now = new Date();
      const [inserted] = await tx
        .insert(schedulerState)
        .values({
          tenantId,
          enabled: true,
          lastTickAt: null,
          totalScheduledRuns: 0,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .returning();

      if (inserted) return inserted;
      const [retry] = await tx.select().from(schedulerState).where(eq(schedulerState.tenantId, tenantId));
      return retry;
    });
  },

  async setSchedulerEnabled(tenantId: string, enabled: boolean): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      const now = new Date();
      await tx
        .insert(schedulerState)
        .values({
          tenantId,
          enabled,
          lastTickAt: null,
          totalScheduledRuns: 0,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: schedulerState.tenantId,
          set: { enabled, updatedAt: now },
        });
    });
  },

  async recordSchedulerTick(tenantId: string, triggeredCount: number, now: Date): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      await tx
        .update(schedulerState)
        .set({
          lastTickAt: now,
          totalScheduledRuns: sql`${schedulerState.totalScheduledRuns} + ${triggeredCount}`,
          updatedAt: now,
        })
        .where(eq(schedulerState.tenantId, tenantId));
    });
  },
};
