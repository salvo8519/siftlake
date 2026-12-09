import { and, count, desc, eq } from 'drizzle-orm';
import { getDb } from '../client.js';
import { withTenantTx } from '../rls.js';
import { alertWebhooks, webhookDeliveries } from '../schema/webhooks.js';

export type WebhookDbRow = typeof alertWebhooks.$inferSelect;
export type WebhookDeliveryDbRow = typeof webhookDeliveries.$inferSelect;

export const webhooksRepo = {
  async list(tenantId: string): Promise<WebhookDbRow[]> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) =>
      tx
        .select()
        .from(alertWebhooks)
        .where(eq(alertWebhooks.tenantId, tenantId))
        .orderBy(desc(alertWebhooks.createdAt)),
    );
  },

  async listEnabled(tenantId: string): Promise<WebhookDbRow[]> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) =>
      tx
        .select()
        .from(alertWebhooks)
        .where(and(eq(alertWebhooks.tenantId, tenantId), eq(alertWebhooks.enabled, true))),
    );
  },

  async getById(tenantId: string, id: string): Promise<WebhookDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(alertWebhooks)
        .where(and(eq(alertWebhooks.tenantId, tenantId), eq(alertWebhooks.id, id)));
      return row ?? null;
    });
  },

  async insert(
    tenantId: string,
    record: {
      id: string;
      name: string;
      url: string;
      events: string[];
      secretEnc: string;
      enabled: boolean;
      now: Date;
    },
  ): Promise<WebhookDbRow> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .insert(alertWebhooks)
        .values({
          id: record.id,
          tenantId,
          name: record.name,
          url: record.url,
          events: record.events,
          secretEnc: record.secretEnc,
          enabled: record.enabled,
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
      url: string;
      events: string[];
      secretEnc: string;
      enabled: boolean;
      now: Date;
    },
  ): Promise<WebhookDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .update(alertWebhooks)
        .set({
          name: patch.name,
          url: patch.url,
          events: patch.events,
          secretEnc: patch.secretEnc,
          enabled: patch.enabled,
          updatedAt: patch.now,
        })
        .where(and(eq(alertWebhooks.tenantId, tenantId), eq(alertWebhooks.id, id)))
        .returning();
      return row ?? null;
    });
  },

  async delete(tenantId: string, id: string): Promise<boolean> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const deleted = await tx
        .delete(alertWebhooks)
        .where(and(eq(alertWebhooks.tenantId, tenantId), eq(alertWebhooks.id, id)))
        .returning({ id: alertWebhooks.id });
      return deleted.length > 0;
    });
  },

  async listDeliveries(
    tenantId: string,
    page: number,
    pageSize: number,
  ): Promise<{
    rows: Array<WebhookDeliveryDbRow & { webhookName: string }>;
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [cntRow] = await tx
        .select({ cnt: count() })
        .from(webhookDeliveries)
        .where(eq(webhookDeliveries.tenantId, tenantId));
      const total = Number(cntRow?.cnt ?? 0);
      const safeSize = Math.max(1, Math.min(100, pageSize));
      const totalPages = Math.max(1, Math.ceil(total / safeSize));
      const safePage = Math.min(Math.max(1, page), totalPages);
      const offset = (safePage - 1) * safeSize;

      const joined = await tx
        .select({
          delivery: webhookDeliveries,
          webhookName: alertWebhooks.name,
        })
        .from(webhookDeliveries)
        .leftJoin(
          alertWebhooks,
          and(
            eq(alertWebhooks.id, webhookDeliveries.webhookId),
            eq(alertWebhooks.tenantId, webhookDeliveries.tenantId),
          ),
        )
        .where(eq(webhookDeliveries.tenantId, tenantId))
        .orderBy(desc(webhookDeliveries.id))
        .limit(safeSize)
        .offset(offset);

      return {
        rows: joined.map((j) => ({
          ...j.delivery,
          webhookName: j.webhookName ?? j.delivery.webhookId,
        })),
        total,
        page: safePage,
        pageSize: safeSize,
        totalPages,
      };
    });
  },

  async recordDelivery(
    tenantId: string,
    input: {
      webhookId: string;
      eventType: string;
      status: string;
      httpStatus: number | null;
      latencyMs: number;
      payloadPreview: string;
      errorMessage: string | null;
      deliveredAt: Date;
    },
  ): Promise<WebhookDeliveryDbRow> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .insert(webhookDeliveries)
        .values({
          tenantId,
          webhookId: input.webhookId,
          eventType: input.eventType,
          status: input.status,
          httpStatus: input.httpStatus,
          latencyMs: input.latencyMs,
          payloadPreview: input.payloadPreview,
          errorMessage: input.errorMessage,
          deliveredAt: input.deliveredAt,
        })
        .returning();
      return row;
    });
  },
};
