import type { NextFunction, Request, Response } from 'express';
import { DEFAULT_WORKSPACE_ID, getConsoleDb } from './db.js';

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
    return clean
      .replace(/\/\d+(?=\/|$)/g, '/:id')
      .replace(/\/(usr|role|key|wh|src)-[a-z0-9-]+/gi, '/:id');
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

export interface ObservabilitySummary {
  uptimeSeconds: number;
  httpRequestsTotal: number;
  httpErrorRatePct: number;
  latencyP50Ms: number;
  latencyP95Ms: number;
  pipelineRunsTotal: number;
  pipelineSuccessRatePct: number;
  openQuarantineRows: number;
  activeSourcesCount: number;
  webhooksEnabledCount: number;
  webhookDeliverySuccessRatePct: number;
  activeSessionsCount: number;
  secretsEncryptedAtRest: boolean;
}

export function getObservabilitySummary(tenantId = DEFAULT_WORKSPACE_ID): ObservabilitySummary {
  const db = getConsoleDb();

  let httpRequestsTotal = 0;
  let httpErrors = 0;
  for (const [key, bucket] of httpCounters) {
    httpRequestsTotal += bucket.count;
    const status = Number(key.split('|')[2] ?? 200);
    if (status >= 500) httpErrors += bucket.count;
  }

  const runStats = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status = 'SUCCESS' THEN 1 ELSE 0 END) AS ok_cnt
       FROM collector_runs
       WHERE tenant_id = ?`,
    )
    .get(tenantId) as { total: number; ok_cnt: number | null };

  const openQuar = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM quarantine_rows WHERE tenant_id = ? AND resolution_status = 'OPEN'`,
    )
    .get(tenantId) as { cnt: number };

  const activeSrc = db
    .prepare(`SELECT COUNT(*) AS cnt FROM collector_sources WHERE tenant_id = ? AND enabled = 1`)
    .get(tenantId) as { cnt: number };

  const whEnabled = db
    .prepare(`SELECT COUNT(*) AS cnt FROM alert_webhooks WHERE tenant_id = ? AND enabled = 1`)
    .get(tenantId) as { cnt: number };

  const whDeliveries = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status = 'DELIVERED' THEN 1 ELSE 0 END) AS ok_cnt
       FROM webhook_deliveries
       WHERE tenant_id = ?`,
    )
    .get(tenantId) as { total: number; ok_cnt: number | null };

  const nowIso = new Date().toISOString();
  const activeSessions = db
    .prepare(`SELECT COUNT(*) AS cnt FROM user_sessions WHERE revoked = 0 AND expires_at > ?`)
    .get(nowIso) as { cnt: number };

  const totalRuns = Number(runStats.total ?? 0);
  const okRuns = Number(runStats.ok_cnt ?? 0);
  const totalWhDel = Number(whDeliveries.total ?? 0);
  const okWhDel = Number(whDeliveries.ok_cnt ?? 0);

  return {
    uptimeSeconds: Math.floor((Date.now() - startedAtMs) / 1000),
    httpRequestsTotal,
    httpErrorRatePct: httpRequestsTotal > 0 ? Number(((httpErrors / httpRequestsTotal) * 100).toFixed(2)) : 0,
    latencyP50Ms: percentile(recentLatenciesMs, 50),
    latencyP95Ms: percentile(recentLatenciesMs, 95),
    pipelineRunsTotal: totalRuns,
    pipelineSuccessRatePct: totalRuns > 0 ? Number(((okRuns / totalRuns) * 100).toFixed(1)) : 100,
    openQuarantineRows: Number(openQuar.cnt ?? 0),
    activeSourcesCount: Number(activeSrc.cnt ?? 0),
    webhooksEnabledCount: Number(whEnabled.cnt ?? 0),
    webhookDeliverySuccessRatePct: totalWhDel > 0 ? Number(((okWhDel / totalWhDel) * 100).toFixed(1)) : 100,
    activeSessionsCount: Number(activeSessions.cnt ?? 0),
    secretsEncryptedAtRest: true,
  };
}

export function renderPrometheusMetrics(tenantId = DEFAULT_WORKSPACE_ID): string {
  const db = getConsoleDb();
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
  const runRows = db
    .prepare(
      `SELECT source_id, status, COUNT(*) AS cnt,
              COALESCE(SUM(rows_read), 0) AS r_read,
              COALESCE(SUM(rows_valid), 0) AS r_valid,
              COALESCE(SUM(rows_quarantined), 0) AS r_quar
       FROM collector_runs
       WHERE tenant_id = ?
       GROUP BY source_id, status`,
    )
    .all(tenantId) as Array<Record<string, unknown>>;

  const rowsBySource = new Map<string, { read: number; valid: number; quar: number }>();
  for (const r of runRows) {
    const sid = String(r.source_id);
    const st = String(r.status);
    lines.push(`udc_pipeline_runs_total{source_id="${escapePromLabel(sid)}",status="${escapePromLabel(st)}"} ${Number(r.cnt)}`);
    const agg = rowsBySource.get(sid) ?? { read: 0, valid: 0, quar: 0 };
    agg.read += Number(r.r_read ?? 0);
    agg.valid += Number(r.r_valid ?? 0);
    agg.quar += Number(r.r_quar ?? 0);
    rowsBySource.set(sid, agg);
  }

  lines.push('# HELP udc_pipeline_rows_total Cumulative rows processed per source and outcome.');
  lines.push('# TYPE udc_pipeline_rows_total counter');
  for (const [sid, agg] of rowsBySource) {
    lines.push(`udc_pipeline_rows_total{source_id="${escapePromLabel(sid)}",outcome="read"} ${agg.read}`);
    lines.push(`udc_pipeline_rows_total{source_id="${escapePromLabel(sid)}",outcome="valid"} ${agg.valid}`);
    lines.push(`udc_pipeline_rows_total{source_id="${escapePromLabel(sid)}",outcome="quarantined"} ${agg.quar}`);
  }

  const openQuar = db
    .prepare(`SELECT COUNT(*) AS cnt FROM quarantine_rows WHERE tenant_id = ? AND resolution_status = 'OPEN'`)
    .get(tenantId) as { cnt: number };
  lines.push('# HELP udc_quarantine_open_rows Current count of unresolved quarantine anomalies.');
  lines.push('# TYPE udc_quarantine_open_rows gauge');
  lines.push(`udc_quarantine_open_rows ${Number(openQuar.cnt ?? 0)}`);

  const activeSrc = db
    .prepare(`SELECT COUNT(*) AS cnt FROM collector_sources WHERE tenant_id = ? AND enabled = 1`)
    .get(tenantId) as { cnt: number };
  lines.push('# HELP udc_active_sources Current count of enabled collector sources.');
  lines.push('# TYPE udc_active_sources gauge');
  lines.push(`udc_active_sources ${Number(activeSrc.cnt ?? 0)}`);

  const sched = db
    .prepare(`SELECT enabled FROM scheduler_state WHERE tenant_id = ?`)
    .get(tenantId) as { enabled: number } | undefined;
  lines.push('# HELP udc_scheduler_enabled Whether the internal Cron scheduler is enabled (1) or paused (0).');
  lines.push('# TYPE udc_scheduler_enabled gauge');
  lines.push(`udc_scheduler_enabled ${sched ? Number(sched.enabled) : 1}`);

  const whRows = db
    .prepare(`SELECT status, COUNT(*) AS cnt FROM webhook_deliveries WHERE tenant_id = ? GROUP BY status`)
    .all(tenantId) as Array<{ status: string; cnt: number }>;
  lines.push('# HELP udc_webhook_deliveries_total Total outbound alert webhook deliveries by status.');
  lines.push('# TYPE udc_webhook_deliveries_total counter');
  for (const w of whRows) {
    lines.push(`udc_webhook_deliveries_total{status="${escapePromLabel(String(w.status))}"} ${Number(w.cnt)}`);
  }

  return `${lines.join('\n')}\n`;
}
