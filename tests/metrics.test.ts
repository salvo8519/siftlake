import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { describe, it } from 'node:test';
import type { Request, Response } from 'express';
import { DEFAULT_WORKSPACE_ID } from '../server/db/migrate.js';
import { getObservabilitySummary, httpMetricsMiddleware, renderPrometheusMetrics } from '../server/metrics.js';

async function withFreshPg18<T>(fn: () => Promise<T>): Promise<T> {
  const prevDbUrl = process.env.DATABASE_URL;
  const prevDsn = process.env.COLLECTOR_POSTGRES_DSN;
  const prevPglite = process.env.PGLITE_DATA_DIR;
  const prevSeed = process.env.SEED_DEMO_TABLES;
  delete process.env.DATABASE_URL;
  delete process.env.COLLECTOR_POSTGRES_DSN;
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SEED_DEMO_TABLES = 'true';
  const { closeDb } = await import('../server/db/client.js');
  const { runMigrations } = await import('../server/db/migrate.js');
  await closeDb();
  try {
    await runMigrations({ seedDemoTables: true });
    return await fn();
  } finally {
    await closeDb();
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    if (prevDsn === undefined) delete process.env.COLLECTOR_POSTGRES_DSN;
    else process.env.COLLECTOR_POSTGRES_DSN = prevDsn;
    if (prevPglite === undefined) delete process.env.PGLITE_DATA_DIR;
    else process.env.PGLITE_DATA_DIR = prevPglite;
    if (prevSeed === undefined) delete process.env.SEED_DEMO_TABLES;
    else process.env.SEED_DEMO_TABLES = prevSeed;
  }
}

function simulateHttpCall(method: string, reqPath: string, statusCode: number): void {
  const emitter = new EventEmitter();
  const req = { method, path: reqPath } as unknown as Request;
  const res = Object.assign(emitter, { statusCode }) as unknown as Response;
  let nextCalled = false;
  httpMetricsMiddleware(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
  emitter.emit('finish');
}

describe('HTTP Metrics Middleware & Prometheus Exposition', () => {
  it('records API requests, collapses dynamic IDs, ignores static paths, and renders Prometheus text', async () => {
    await withFreshPg18(async () => {
      // Static path must be ignored
      simulateHttpCall('GET', '/assets/app.js', 200);

      // Dynamic IDs must be normalized to :id
      simulateHttpCall('GET', '/api/v1/runs/123e4567-e89b-12d3-a456-426614174000', 200);
      simulateHttpCall('GET', '/api/sources/src-demo-123/mapping', 200);
      simulateHttpCall('POST', '/api/v1/runs/trigger', 500);

      const summary = await getObservabilitySummary(DEFAULT_WORKSPACE_ID);
      assert.ok(summary.httpRequestsTotal >= 3, 'expected at least 3 tracked API requests');
      assert.ok(summary.httpErrorRatePct > 0, 'expected non-zero 5xx error rate');
      assert.equal(summary.secretsEncryptedAtRest, true);
      assert.ok(summary.latencyP95Ms >= summary.latencyP50Ms);
      assert.ok(summary.uptimeSeconds >= 0);

      const prom = await renderPrometheusMetrics(DEFAULT_WORKSPACE_ID);
      assert.match(prom, /# HELP udc_process_uptime_seconds/);
      assert.match(prom, /# TYPE udc_http_requests_total counter/);
      assert.match(prom, /route="\/api\/v1\/runs\/:id"/);
      assert.match(prom, /route="\/api\/sources\/:id\/mapping"/);
      assert.ok(
        !prom.includes('123e4567-e89b-12d3-a456-426614174000'),
        'raw UUID must not leak into Prometheus labels',
      );
      assert.ok(!prom.includes('/assets/app.js'), 'static paths must not be recorded in udc_http_requests_total');
      assert.match(prom, /udc_http_request_latency_ms\{quantile="0\.5"\}/);
      assert.match(prom, /udc_http_request_latency_ms\{quantile="0\.95"\}/);
      assert.match(prom, /udc_quarantine_open_rows \d+/);
      assert.match(prom, /udc_active_sources \d+/);
      assert.match(prom, /udc_scheduler_enabled [01]/);
    });
  });
});
