import { and, count, eq, gt, sql } from 'drizzle-orm';
import { getDb } from '../client.js';
import { withTenantTx } from '../rls.js';
import { collectorRuns, quarantineRows } from '../schema/executions.js';
import { userSessions } from '../schema/identity.js';
import { schedulerState } from '../schema/schedules.js';
import { collectorSources } from '../schema/sources.js';
import { alertWebhooks, webhookDeliveries } from '../schema/webhooks.js';

export interface MetricsSummaryCounts {
  totalRuns: number;
  okRuns: number;
  openQuarantineRows: number;
  activeSourcesCount: number;
  webhooksEnabledCount: number;
  totalWebhookDeliveries: number;
  okWebhookDeliveries: number;
  activeSessionsCount: number;
}

export interface PrometheusMetricsSnapshot {
  runGroups: Array<{
    sourceId: string;
    status: string;
    count: number;
    rowsRead: number;
    rowsValid: number;
    rowsQuarantined: number;
  }>;
  openQuarantineRows: number;
  activeSourcesCount: number;
  schedulerEnabled: boolean;
  webhookDeliveriesByStatus: Array<{ status: string; count: number }>;
}

export const metricsRepo = {
  async getSummaryCounts(tenantId: string): Promise<MetricsSummaryCounts> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const now = new Date();
      const [runStats] = await tx
        .select({
          total: count(),
          okCnt: sql<number>`COALESCE(SUM(CASE WHEN ${collectorRuns.status} = 'SUCCESS' THEN 1 ELSE 0 END), 0)::int`,
        })
        .from(collectorRuns)
        .where(eq(collectorRuns.tenantId, tenantId));

      const [openQuar] = await tx
        .select({ cnt: count() })
        .from(quarantineRows)
        .where(and(eq(quarantineRows.tenantId, tenantId), eq(quarantineRows.resolutionStatus, 'OPEN')));

      const [activeSrc] = await tx
        .select({ cnt: count() })
        .from(collectorSources)
        .where(and(eq(collectorSources.tenantId, tenantId), eq(collectorSources.enabled, true)));

      const [whEnabled] = await tx
        .select({ cnt: count() })
        .from(alertWebhooks)
        .where(and(eq(alertWebhooks.tenantId, tenantId), eq(alertWebhooks.enabled, true)));

      const [whDeliveries] = await tx
        .select({
          total: count(),
          okCnt: sql<number>`COALESCE(SUM(CASE WHEN ${webhookDeliveries.status} = 'DELIVERED' THEN 1 ELSE 0 END), 0)::int`,
        })
        .from(webhookDeliveries)
        .where(eq(webhookDeliveries.tenantId, tenantId));

      const [activeSess] = await tx
        .select({ cnt: count() })
        .from(userSessions)
        .where(
          and(eq(userSessions.tenantId, tenantId), eq(userSessions.revoked, false), gt(userSessions.expiresAt, now)),
        );

      return {
        totalRuns: Number(runStats?.total ?? 0),
        okRuns: Number(runStats?.okCnt ?? 0),
        openQuarantineRows: Number(openQuar?.cnt ?? 0),
        activeSourcesCount: Number(activeSrc?.cnt ?? 0),
        webhooksEnabledCount: Number(whEnabled?.cnt ?? 0),
        totalWebhookDeliveries: Number(whDeliveries?.total ?? 0),
        okWebhookDeliveries: Number(whDeliveries?.okCnt ?? 0),
        activeSessionsCount: Number(activeSess?.cnt ?? 0),
      };
    });
  },

  async getPrometheusSnapshot(tenantId: string): Promise<PrometheusMetricsSnapshot> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const runGroups = await tx
        .select({
          sourceId: collectorRuns.sourceId,
          status: collectorRuns.status,
          cnt: count(),
          rRead: sql<number>`COALESCE(SUM(${collectorRuns.rowsRead}), 0)::int`,
          rValid: sql<number>`COALESCE(SUM(${collectorRuns.rowsValid}), 0)::int`,
          rQuar: sql<number>`COALESCE(SUM(${collectorRuns.rowsQuarantined}), 0)::int`,
        })
        .from(collectorRuns)
        .where(eq(collectorRuns.tenantId, tenantId))
        .groupBy(collectorRuns.sourceId, collectorRuns.status);

      const [openQuar] = await tx
        .select({ cnt: count() })
        .from(quarantineRows)
        .where(and(eq(quarantineRows.tenantId, tenantId), eq(quarantineRows.resolutionStatus, 'OPEN')));

      const [activeSrc] = await tx
        .select({ cnt: count() })
        .from(collectorSources)
        .where(and(eq(collectorSources.tenantId, tenantId), eq(collectorSources.enabled, true)));

      const [sched] = await tx
        .select({ enabled: schedulerState.enabled })
        .from(schedulerState)
        .where(eq(schedulerState.tenantId, tenantId));

      const whRows = await tx
        .select({
          status: webhookDeliveries.status,
          cnt: count(),
        })
        .from(webhookDeliveries)
        .where(eq(webhookDeliveries.tenantId, tenantId))
        .groupBy(webhookDeliveries.status);

      return {
        runGroups: runGroups.map((r) => ({
          sourceId: r.sourceId,
          status: r.status,
          count: Number(r.cnt ?? 0),
          rowsRead: Number(r.rRead ?? 0),
          rowsValid: Number(r.rValid ?? 0),
          rowsQuarantined: Number(r.rQuar ?? 0),
        })),
        openQuarantineRows: Number(openQuar?.cnt ?? 0),
        activeSourcesCount: Number(activeSrc?.cnt ?? 0),
        schedulerEnabled: sched ? Boolean(sched.enabled) : true,
        webhookDeliveriesByStatus: whRows.map((w) => ({
          status: w.status,
          count: Number(w.cnt ?? 0),
        })),
      };
    });
  },
};
