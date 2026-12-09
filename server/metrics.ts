import type { NextFunction, Request, Response } from 'express';
import { DEFAULT_WORKSPACE_ID } from './db/migrate.js';
import { metricsRepo } from './db/repositories/metricsRepo.js';

interface HttpMetricBucket {
  count: number;
  totalDurationMs: number;
}

const startedAtMs = Date.now();
const httpCounters = new Map<string, HttpMetricBucket>();
const recentLatenciesMs: number[] = [];
const MAX_LATENCY_SAMPLES = 500;

function normalizeRouteLabel(rawPath: string): string {
  const clean = rawPath.split('?')[0] || '/';
  if (clean.startsWith('/api/v1/')) {
    return clean.replace(/\/[0-9a-f-]{8,}(?=\/|$)/gi, '/:id');
  }
  if (clean.startsWith('/api/')) {
    return clean.replace(/\/\d+(?=\/|$)/g, '/:id').replace(/\/(usr|role|key|wh|src)-[a-z0-9-]+/gi, '/:id');
  }
  return '/static';
}

function escapePromLabel(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ');
}

export function httpMetricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (!req.path.startsWith('/api/')) {
    next();
    return;
  }
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;
    const method = req.method.toUpperCase();
    const route = normalizeRouteLabel(req.path);
    const status = String(res.statusCode);
    const key = `${method}|${route}|${status}`;
    const bucket = httpCounters.get(key) ?? { count: 0, totalDurationMs: 0 };
    bucket.count += 1;
    bucket.totalDurationMs += durationMs;
    httpCounters.set(key, bucket);

    recentLatenciesMs.push(durationMs);
    if (recentLatenciesMs.length > MAX_LATENCY_SAMPLES) {
      recentLatenciesMs.shift();
    }
  });
  next();
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

import type { ObservabilitySummary } from '../shared/types/api.js';

export type { ObservabilitySummary };

export async function getObservabilitySummary(tenantId = DEFAULT_WORKSPACE_ID): Promise<ObservabilitySummary> {
  let httpRequestsTotal = 0;
  let httpErrors = 0;
  for (const [key, bucket] of httpCounters) {
    httpRequestsTotal += bucket.count;
    const status = Number(key.split('|')[2] ?? 200);
    if (status >= 500) httpErrors += bucket.count;
  }

  const counts = await metricsRepo.getSummaryCounts(tenantId);

  return {
    uptimeSeconds: Math.floor((Date.now() - startedAtMs) / 1000),
    httpRequestsTotal,
    httpErrorRatePct: httpRequestsTotal > 0 ? Number(((httpErrors / httpRequestsTotal) * 100).toFixed(2)) : 0,
    latencyP50Ms: percentile(recentLatenciesMs, 50),
    latencyP95Ms: percentile(recentLatenciesMs, 95),
    pipelineRunsTotal: counts.totalRuns,
    pipelineSuccessRatePct: counts.totalRuns > 0 ? Number(((counts.okRuns / counts.totalRuns) * 100).toFixed(1)) : 100,
    openQuarantineRows: counts.openQuarantineRows,
    activeSourcesCount: counts.activeSourcesCount,
    webhooksEnabledCount: counts.webhooksEnabledCount,
    webhookDeliverySuccessRatePct:
      counts.totalWebhookDeliveries > 0
        ? Number(((counts.okWebhookDeliveries / counts.totalWebhookDeliveries) * 100).toFixed(1))
        : 100,
    activeSessionsCount: counts.activeSessionsCount,
    secretsEncryptedAtRest: true,
  };
}

export async function renderPrometheusMetrics(tenantId = DEFAULT_WORKSPACE_ID): Promise<string> {
  const snap = await metricsRepo.getPrometheusSnapshot(tenantId);
  const lines: string[] = [];

  lines.push('# HELP udc_process_uptime_seconds Process uptime in seconds.');
  lines.push('# TYPE udc_process_uptime_seconds gauge');
  lines.push(`udc_process_uptime_seconds ${Math.floor((Date.now() - startedAtMs) / 1000)}`);

  lines.push('# HELP udc_http_requests_total Total API HTTP requests handled.');
  lines.push('# TYPE udc_http_requests_total counter');
  for (const [key, bucket] of httpCounters) {
    const [method, route, status] = key.split('|');
    lines.push(
      `udc_http_requests_total{method="${escapePromLabel(method)}",route="${escapePromLabel(route)}",status="${escapePromLabel(status)}"} ${bucket.count}`,
    );
  }

  lines.push('# HELP udc_http_request_latency_ms Recent API latency percentiles in milliseconds.');
  lines.push('# TYPE udc_http_request_latency_ms gauge');
  lines.push(`udc_http_request_latency_ms{quantile="0.5"} ${percentile(recentLatenciesMs, 50)}`);
  lines.push(`udc_http_request_latency_ms{quantile="0.95"} ${percentile(recentLatenciesMs, 95)}`);

  lines.push('# HELP udc_pipeline_runs_total Total pipeline runs grouped by source and status.');
  lines.push('# TYPE udc_pipeline_runs_total counter');

  const rowsBySource = new Map<string, { read: number; valid: number; quar: number }>();
  for (const r of snap.runGroups) {
    lines.push(
      `udc_pipeline_runs_total{source_id="${escapePromLabel(r.sourceId)}",status="${escapePromLabel(r.status)}"} ${r.count}`,
    );
    const agg = rowsBySource.get(r.sourceId) ?? { read: 0, valid: 0, quar: 0 };
    agg.read += r.rowsRead;
    agg.valid += r.rowsValid;
    agg.quar += r.rowsQuarantined;
    rowsBySource.set(r.sourceId, agg);
  }

  lines.push('# HELP udc_pipeline_rows_total Cumulative rows processed per source and outcome.');
  lines.push('# TYPE udc_pipeline_rows_total counter');
  for (const [sid, agg] of rowsBySource) {
    lines.push(`udc_pipeline_rows_total{source_id="${escapePromLabel(sid)}",outcome="read"} ${agg.read}`);
    lines.push(`udc_pipeline_rows_total{source_id="${escapePromLabel(sid)}",outcome="valid"} ${agg.valid}`);
    lines.push(`udc_pipeline_rows_total{source_id="${escapePromLabel(sid)}",outcome="quarantined"} ${agg.quar}`);
  }

  lines.push('# HELP udc_quarantine_open_rows Current count of unresolved quarantine anomalies.');
  lines.push('# TYPE udc_quarantine_open_rows gauge');
  lines.push(`udc_quarantine_open_rows ${snap.openQuarantineRows}`);

  lines.push('# HELP udc_active_sources Current count of enabled collector sources.');
  lines.push('# TYPE udc_active_sources gauge');
  lines.push(`udc_active_sources ${snap.activeSourcesCount}`);

  lines.push('# HELP udc_scheduler_enabled Whether the internal Cron scheduler is enabled (1) or paused (0).');
  lines.push('# TYPE udc_scheduler_enabled gauge');
  lines.push(`udc_scheduler_enabled ${snap.schedulerEnabled ? 1 : 0}`);

  lines.push('# HELP udc_webhook_deliveries_total Total outbound alert webhook deliveries by status.');
  lines.push('# TYPE udc_webhook_deliveries_total counter');
  for (const w of snap.webhookDeliveriesByStatus) {
    lines.push(`udc_webhook_deliveries_total{status="${escapePromLabel(w.status)}"} ${w.count}`);
  }

  return `${lines.join('\n')}\n`;
}
