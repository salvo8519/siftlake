import { and, asc, count, desc, eq } from 'drizzle-orm';
import type { CalendarRule, JobScheduleConfig, ScheduleCalendarKind } from '../../../shared/types/schedules.js';
import { getDb } from '../client.js';
import { withTenantTx } from '../rls.js';
import { collectorJobs, scheduleCalendars } from '../schema/schedules.js';

export type ScheduleCalendarDbRow = typeof scheduleCalendars.$inferSelect;

export const calendarsRepo = {
  async countByTenant(tenantId: string): Promise<number> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select({ cnt: count() })
        .from(scheduleCalendars)
        .where(eq(scheduleCalendars.tenantId, tenantId));
      return Number(row?.cnt ?? 0);
    });
  },

  async insertDefaultsIfMissing(
    tenantId: string,
    defaults: Array<{
      id: string;
      name: string;
      description: string;
      timezone: string;
      kind: ScheduleCalendarKind;
      rules: CalendarRule[];
      isDefault: boolean;
      now: Date;
    }>,
  ): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      for (const item of defaults) {
        await tx
          .insert(scheduleCalendars)
          .values({
            id: item.id,
            tenantId,
            name: item.name,
            description: item.description,
            timezone: item.timezone,
            kind: item.kind,
            rules: item.rules,
            isDefault: item.isDefault,
            createdAt: item.now,
            updatedAt: item.now,
          })
          .onConflictDoNothing();
      }
    });
  },

  async getLinkedJobCounts(tenantId: string): Promise<Map<string, number>> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const rows = await tx
        .select({ scheduleConfig: collectorJobs.scheduleConfig })
        .from(collectorJobs)
        .where(eq(collectorJobs.tenantId, tenantId));

      const counts = new Map<string, number>();
      for (const row of rows) {
        const cfg = row.scheduleConfig as Partial<JobScheduleConfig> | null;
        if (cfg && Array.isArray(cfg.calendarIds)) {
          for (const cid of new Set(cfg.calendarIds)) {
            counts.set(cid, (counts.get(cid) ?? 0) + 1);
          }
        }
      }
      return counts;
    });
  },

  async list(tenantId: string): Promise<ScheduleCalendarDbRow[]> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) =>
      tx
        .select()
        .from(scheduleCalendars)
        .where(eq(scheduleCalendars.tenantId, tenantId))
        .orderBy(desc(scheduleCalendars.isDefault), asc(scheduleCalendars.createdAt)),
    );
  },

  async getById(tenantId: string, id: string): Promise<ScheduleCalendarDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(scheduleCalendars)
        .where(and(eq(scheduleCalendars.tenantId, tenantId), eq(scheduleCalendars.id, id)));
      return row ?? null;
    });
  },

  async insert(
    tenantId: string,
    record: {
      id: string;
      name: string;
      description: string;
      timezone: string;
      kind: ScheduleCalendarKind;
      rules: CalendarRule[];
      isDefault: boolean;
      now: Date;
    },
  ): Promise<ScheduleCalendarDbRow> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [inserted] = await tx
        .insert(scheduleCalendars)
        .values({
          id: record.id,
          tenantId,
          name: record.name,
          description: record.description,
          timezone: record.timezone,
          kind: record.kind,
          rules: record.rules,
          isDefault: record.isDefault,
          createdAt: record.now,
          updatedAt: record.now,
        })
        .returning();
      return inserted;
    });
  },

  async update(
    tenantId: string,
    id: string,
    patch: {
      name: string;
      description: string;
      timezone: string;
      kind: ScheduleCalendarKind;
      rules: CalendarRule[];
      isDefault: boolean;
      now: Date;
    },
  ): Promise<ScheduleCalendarDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [updated] = await tx
        .update(scheduleCalendars)
        .set({
          name: patch.name,
          description: patch.description,
          timezone: patch.timezone,
          kind: patch.kind,
          rules: patch.rules,
          isDefault: patch.isDefault,
          updatedAt: patch.now,
        })
        .where(and(eq(scheduleCalendars.tenantId, tenantId), eq(scheduleCalendars.id, id)))
        .returning();
      return updated ?? null;
    });
  },

  async deleteAndUnlinkJobs(tenantId: string, id: string): Promise<{ deleted: boolean; unlinkedJobs: number }> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const deleted = await tx
        .delete(scheduleCalendars)
        .where(and(eq(scheduleCalendars.tenantId, tenantId), eq(scheduleCalendars.id, id)))
        .returning({ id: scheduleCalendars.id });

      if (deleted.length === 0) {
        return { deleted: false, unlinkedJobs: 0 };
      }

      const jobs = await tx
        .select({ id: collectorJobs.id, scheduleConfig: collectorJobs.scheduleConfig })
        .from(collectorJobs)
        .where(eq(collectorJobs.tenantId, tenantId));

      let unlinkedJobs = 0;
      const now = new Date();
      for (const job of jobs) {
        const cfg = job.scheduleConfig as Partial<JobScheduleConfig> | null;
        if (cfg && Array.isArray(cfg.calendarIds) && cfg.calendarIds.includes(id)) {
          const nextCfg = {
            ...cfg,
            calendarIds: cfg.calendarIds.filter((c) => c !== id),
          };
          await tx
            .update(collectorJobs)
            .set({ scheduleConfig: nextCfg, updatedAt: now })
            .where(and(eq(collectorJobs.tenantId, tenantId), eq(collectorJobs.id, job.id)));
          unlinkedJobs++;
        }
      }

      return { deleted: true, unlinkedJobs };
    });
  },
};
