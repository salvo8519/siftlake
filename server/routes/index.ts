import type express from 'express';
import { createAdminRouter } from './admin.js';
import { createAuditRouter } from './audit.js';
import { createAuthRouter } from './auth.js';
import { createConnectionsRouter } from './connections.js';
import type { RouteContext } from './context.js';
import { createDashboardRouter } from './dashboard.js';
import { createDatasetsRouter } from './datasets.js';
import { createEnterpriseSecurityRouter } from './enterpriseSecurity.js';
import { createJobsRouter } from './jobs.js';
import { createPublicV1Router } from './publicV1.js';
import { createQuarantineRouter } from './quarantine.js';
import { createSchedulesRouter } from './schedules.js';
import { createSchemasRouter } from './schemas.js';
import { createSourcesRouter } from './sources.js';
import { createSystemRouter } from './system.js';
import { createWebhooksRouter } from './webhooks.js';

export function registerApiRoutes(app: express.Express, ctx: RouteContext): void {
  app.use(createSystemRouter(ctx));
  app.use(createAuthRouter(ctx));
  app.use(createAdminRouter(ctx));
  app.use(createAuditRouter(ctx));
  app.use(createWebhooksRouter(ctx));
  app.use(createSchedulesRouter(ctx));
  app.use(createJobsRouter(ctx));
  app.use(createPublicV1Router(ctx));
  app.use(createConnectionsRouter(ctx));
  app.use(createSchemasRouter(ctx));
  app.use(createEnterpriseSecurityRouter(ctx));
  app.use(createDashboardRouter(ctx));
  app.use(createSourcesRouter(ctx));
  app.use(createDatasetsRouter(ctx));
  app.use(createQuarantineRouter(ctx));
}
