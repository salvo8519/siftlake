import crypto from 'crypto';
import type express from 'express';
import type { RequestHandler, Router } from 'express';
import { securityConfig } from '../config.js';
import { probeStorageRuntime } from '../db/health.js';
import { DEFAULT_WORKSPACE_ID } from '../db/migrate.js';
import { eventBus } from '../eventBus.js';
import { getObservabilitySummary, renderPrometheusMetrics } from '../metrics.js';
import { createAsyncRouter } from '../middleware/errorHandler.js';
import { API_VERSION, APP_VERSION, buildOpenApiSpec } from '../openapi.js';
import type { RouteContext } from './context.js';

export function createSystemRouter(deps: RouteContext): Router {
  const router = createAsyncRouter();
  const { authStore, scheduler, requireConsoleAuth } = deps;

  router.get('/api/v1/openapi.json', (_req, res) => {
    res.setHeader('X-API-Version', API_VERSION);
    res.json(buildOpenApiSpec());
  });

  let scalarHandlerPromise: Promise<RequestHandler> | null = null;
  router.use('/api/docs', (req, res, next) => {
    if (!scalarHandlerPromise) {
      scalarHandlerPromise = import('@scalar/express-api-reference').then(
        ({ Scalar }) =>
          Scalar({
            url: '/api/v1/openapi.json',
            pageTitle: 'SiftLake — API v1 Scalar Reference',
            theme: 'default',
          }) as unknown as express.RequestHandler,
      );
    }
    scalarHandlerPromise.then((handler) => handler(req, res, next)).catch(next);
  });

  router.get('/metrics', async (req, res) => {
    const publicAllowed = securityConfig.metricsPublic();
    const ctx = await authStore.resolveAuthContext(req, true);
    if (!publicAllowed && !ctx) {
      res.status(401).type('text/plain').send('Unauthorized: provide session cookie, Bearer token, or X-API-Key.\n');
      return;
    }
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.send(await renderPrometheusMetrics(ctx?.tenantId ?? DEFAULT_WORKSPACE_ID));
  });

  router.get('/api/metrics/summary', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    const [storage, observability, auditIntegrity] = await Promise.all([
      probeStorageRuntime(),
      getObservabilitySummary(ctx.tenantId),
      authStore.verifyAuditLogChain(ctx.tenantId),
    ]);
    res.json({
      observability,
      auditIntegrity,
      storage,
      prometheusPath: '/metrics',
    });
  });

  router.get('/api/events', async (req, res) => {
    const ctx = await authStore.resolveAuthContext(req, false);
    if (!ctx || !ctx.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }
    const clientId = crypto.randomUUID();
    eventBus.registerClient(clientId, ctx.tenantId, ctx.user.id, res);
    req.on('close', () => {
      eventBus.unregisterClient(clientId);
    });
  });

  router.get('/api/system/runtime', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    const [storage, schedulerStatus] = await Promise.all([probeStorageRuntime(), scheduler.getStatus(ctx.tenantId)]);
    res.json({
      storage,
      scheduler: schedulerStatus,
      sseClients: eventBus.getClientCount(ctx.tenantId),
    });
  });

  router.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', app_version: APP_VERSION });
  });

  return router;
}
