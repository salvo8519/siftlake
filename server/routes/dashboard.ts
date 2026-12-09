import type { Router } from 'express';
import { createAsyncRouter } from '../middleware/errorHandler.js';
import type { RouteContext } from './context.js';

export function createDashboardRouter(deps: RouteContext): Router {
  const router = createAsyncRouter();
  const { authStore, tenantStore, requireConsoleAuth } = deps;

  router.get('/api/dashboard/summary', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    const [summary, recentAudit] = await Promise.all([
      tenantStore.getDashboardSummary(ctx.tenantId),
      ctx.permissions.includes('roles:manage') || ctx.permissions.includes('users:manage')
        ? authStore.listAuditLogs(ctx.tenantId, 8)
        : Promise.resolve([]),
    ]);
    res.json({ ...summary, recentAudit });
  });

  return router;
}
