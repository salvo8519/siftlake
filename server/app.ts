import express, { type Request } from 'express';
import { eventBus } from './eventBus.js';
import { createAuditFromCtx } from './http/envelope.js';
import { jobManager } from './jobs.js';
import { httpMetricsMiddleware } from './metrics.js';
import { createAuthMiddlewareHelpers } from './middleware/auth.js';
import { apiNotFoundHandler, jsonErrorHandler } from './middleware/errorHandler.js';
import { executeScheduledJob, executeTenantPipelineRun } from './pipeline.js';
import { PlatformAuthStore } from './platform.js';
import type { RouteContext } from './routes/context.js';
import { registerApiRoutes } from './routes/index.js';
import { CollectorCronScheduler } from './scheduler.js';
import { securityHeadersMiddleware } from './security.js';
import { TenantDataStore } from './tenantStore.js';

export interface CreateAppOptions {
  rootDir: string;
  startScheduler?: boolean;
}

export interface CreatedApp {
  app: express.Express;
  authStore: PlatformAuthStore;
  tenantStore: TenantDataStore;
  scheduler: CollectorCronScheduler;
}

export function createApp(options: CreateAppOptions): CreatedApp {
  const { rootDir, startScheduler = false } = options;
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware);
  app.use(httpMetricsMiddleware);
  app.use(
    express.json({
      limit: '6mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    }),
  );

  const authStore = new PlatformAuthStore();
  const tenantStore = new TenantDataStore(rootDir);
  const { authRateLimiter, publicV1RateLimiter, requireConsoleAuth, requirePublicApiAuth } =
    createAuthMiddlewareHelpers(authStore);
  const auditFromCtx = createAuditFromCtx(authStore);

  app.use('/api/v1/', publicV1RateLimiter);

  const scheduler = new CollectorCronScheduler(
    (tenantId) => tenantStore.listSources(tenantId),
    async (tenantId, sourceId, triggeredBy) => {
      const exec = await executeTenantPipelineRun(tenantStore, tenantId, sourceId, rootDir);
      tenantStore.setLastExecutions(tenantId, [exec]);
      await authStore.recordAuditLog({
        tenantId,
        actorId: 'system-scheduler',
        actorUsername: triggeredBy,
        actorRole: 'system',
        action: 'pipeline.scheduled_run',
        resourceType: 'source',
        resourceId: sourceId,
        detail: { runId: exec.runId, status: exec.status },
      });
      eventBus.publish(tenantId, 'audit:recorded', {
        action: 'pipeline.scheduled_run',
        sourceId,
      });
      return exec;
    },
    (tenantId) => jobManager.listJobs(tenantId),
    async (tenantId, jobId, triggeredBy) => {
      const job = await jobManager.getJob(tenantId, jobId);
      if (!job) return null;
      const { execution, matchedCount } = await executeScheduledJob(tenantStore, tenantId, job, rootDir);
      tenantStore.setLastExecutions(tenantId, [execution]);
      await authStore.recordAuditLog({
        tenantId,
        actorId: 'system-scheduler',
        actorUsername: triggeredBy,
        actorRole: 'system',
        action: 'job.scheduled_run',
        resourceType: 'job',
        resourceId: job.id,
        detail: {
          sourceId: job.sourceId,
          mode: job.mode,
          matchedCount,
          runId: execution.runId,
          status: execution.status,
        },
      });
      eventBus.publish(tenantId, 'audit:recorded', { action: 'job.scheduled_run', jobId: job.id });
      return execution;
    },
  );

  if (startScheduler) {
    scheduler.start();
  }

  const routeContext: RouteContext = {
    rootDir,
    authStore,
    tenantStore,
    scheduler,
    authRateLimiter,
    requireConsoleAuth,
    requirePublicApiAuth,
    auditFromCtx,
  };

  registerApiRoutes(app, routeContext);
  app.use('/api', apiNotFoundHandler);
  app.use('/api', jsonErrorHandler);

  return { app, authStore, tenantStore, scheduler };
}
