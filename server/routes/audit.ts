import type { Router } from 'express';
import { escapeCsvCell } from '../http/envelope.js';
import { createAsyncRouter } from '../middleware/errorHandler.js';
import type { RouteContext } from './context.js';

export function createAuditRouter(deps: RouteContext): Router {
  const router = createAsyncRouter();
  const { authStore, requireConsoleAuth } = deps;

  router.get('/api/audit-logs', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage') && !ctx.permissions.includes('users:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per consultare il registro di audit.' });
      return;
    }
    const result = await authStore.queryAuditLogs(ctx.tenantId, {
      page: req.query.page ? Number(req.query.page) : 1,
      pageSize: req.query.pageSize ? Number(req.query.pageSize) : 15,
      search: typeof req.query.search === 'string' ? req.query.search : '',
      action: typeof req.query.action === 'string' ? req.query.action : 'ALL',
    });
    res.json(result);
  });

  router.get('/api/audit-logs/verify', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage') && !ctx.permissions.includes('users:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per verificare la catena di audit.' });
      return;
    }
    const verification = await authStore.verifyAuditLogChain(ctx.tenantId);
    res.json(verification);
  });

  router.get('/api/audit-logs/export', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage') && !ctx.permissions.includes('users:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per esportare il registro di audit.' });
      return;
    }
    const format = String(req.query.format ?? 'csv').toLowerCase() === 'json' ? 'json' : 'csv';
    const [rows, verification] = await Promise.all([
      authStore.exportAuditLogs(ctx.tenantId, {
        search: typeof req.query.search === 'string' ? req.query.search : '',
        action: typeof req.query.action === 'string' ? req.query.action : 'ALL',
      }),
      authStore.verifyAuditLogChain(ctx.tenantId),
    ]);
    const stamp = new Date().toISOString().slice(0, 10);

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="audit_log_${stamp}.json"`);
      res.json({
        exportedAt: new Date().toISOString(),
        chainIntegrity: verification,
        total: rows.length,
        logs: rows,
      });
      return;
    }

    const headers = [
      'id',
      'created_at',
      'actor_username',
      'actor_role',
      'action',
      'resource_type',
      'resource_id',
      'entry_hash',
      'prev_hash',
      'detail_json',
    ];
    const csvLines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) =>
        [
          r.id,
          r.createdAt,
          r.actorUsername,
          r.actorRole,
          r.action,
          r.resourceType,
          r.resourceId,
          r.entryHash ?? '',
          r.prevHash ?? '',
          JSON.stringify(r.detail),
        ]
          .map(escapeCsvCell)
          .join(','),
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="audit_log_${stamp}.csv"`);
    res.send(csvLines.join('\n'));
  });

  return router;
}
