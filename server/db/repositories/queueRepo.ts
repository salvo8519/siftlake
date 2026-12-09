import { and, desc, eq, sql } from 'drizzle-orm';
import { getDb } from '../client.js';
import { withTenantTx } from '../rls.js';
import { enterpriseSecurityConfig, workerQueueJobs } from '../schema/security.js';

export type WorkerQueueJobDbRow = typeof workerQueueJobs.$inferSelect;

export const queueRepo = {
  async getRawConfig(tenantId: string): Promise<Record<string, unknown> | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select({ queue: enterpriseSecurityConfig.queue })
        .from(enterpriseSecurityConfig)
        .where(eq(enterpriseSecurityConfig.tenantId, tenantId));
      return row?.queue && Object.keys(row.queue).length > 0 ? row.queue : null;
    });
  },

  async saveRawConfig(tenantId: string, queue: Record<string, unknown>, now: Date): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      await tx
        .insert(enterpriseSecurityConfig)
        .values({
          tenantId,
          oidc: {},
          kms: {},
          queue,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: enterpriseSecurityConfig.tenantId,
          set: {
            queue,
            updatedAt: now,
          },
        });
    });
  },

  async insertJob(
    tenantId: string,
    record: {
      jobId: string;
      sourceId: string;
      runId: string | null;
      subject: string;
      payloadBytes: number;
      status: string;
      attempts: number;
      maxAttempts: number;
      payloadMeta: Record<string, unknown>;
      errorMessage: string | null;
      now: Date;
    },
  ): Promise<WorkerQueueJobDbRow> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .insert(workerQueueJobs)
        .values({
          jobId: record.jobId,
          tenantId,
          sourceId: record.sourceId,
          runId: record.runId,
          subject: record.subject,
          payloadBytes: record.payloadBytes,
          executionMode: 'jetstream',
          status: record.status,
          workerId: null,
          attempts: record.attempts,
          maxAttempts: record.maxAttempts,
          payloadMeta: record.payloadMeta,
          errorMessage: record.errorMessage,
          createdAt: record.now,
          updatedAt: record.now,
        })
        .returning();
      return row;
    });
  },

  async listJobs(tenantId: string, status?: string): Promise<WorkerQueueJobDbRow[]> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const cond = status
        ? and(eq(workerQueueJobs.tenantId, tenantId), eq(workerQueueJobs.status, status))
        : eq(workerQueueJobs.tenantId, tenantId);
      return tx.select().from(workerQueueJobs).where(cond).orderBy(desc(workerQueueJobs.createdAt)).limit(100);
    });
  },

  async getJob(tenantId: string, jobId: string): Promise<WorkerQueueJobDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(workerQueueJobs)
        .where(and(eq(workerQueueJobs.tenantId, tenantId), eq(workerQueueJobs.jobId, jobId)));
      return row ?? null;
    });
  },

  async recordReplayAttempt(
    tenantId: string,
    jobId: string,
    status: string,
    errorMessage: string | null,
    now: Date,
  ): Promise<WorkerQueueJobDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .update(workerQueueJobs)
        .set({
          status,
          attempts: sql`${workerQueueJobs.attempts} + 1`,
          errorMessage,
          updatedAt: now,
        })
        .where(and(eq(workerQueueJobs.tenantId, tenantId), eq(workerQueueJobs.jobId, jobId)))
        .returning();
      return row ?? null;
    });
  },
};
