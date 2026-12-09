import type { Router } from 'express';
import { createAsyncRouter } from '../middleware/errorHandler.js';
import { ALL_WEBHOOK_EVENTS, type WebhookEventType, webhookManager } from '../webhooks.js';
import type { RouteContext } from './context.js';

export function createWebhooksRouter(deps: RouteContext): Router {
  const router = createAsyncRouter();
  const { requireConsoleAuth, auditFromCtx } = deps;

  router.get('/api/webhooks', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    res.json({
      webhooks: await webhookManager.listWebhooks(ctx.tenantId),
      availableEvents: ALL_WEBHOOK_EVENTS,
    });
  });

  router.get('/api/webhooks/deliveries', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    const page = req.query.page ? Number(req.query.page) : 1;
    const pageSize = req.query.pageSize ? Number(req.query.pageSize) : 10;
    res.json(await webhookManager.listDeliveries(ctx.tenantId, page, pageSize));
  });

  router.post('/api/webhooks', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per configurare webhook.' });
      return;
    }
    const name = String(req.body?.name ?? '').trim();
    const url = String(req.body?.url ?? '').trim();
    const events = Array.isArray(req.body?.events) ? (req.body.events as WebhookEventType[]) : [];
    const secret = typeof req.body?.secret === 'string' ? req.body.secret : '';
    const enabled = typeof req.body?.enabled === 'boolean' ? req.body.enabled : true;
    if (!name || name.length > 80) {
      res.status(400).json({ error: 'Nome webhook obbligatorio (max 80 caratteri).' });
      return;
    }
    try {
      const webhook = await webhookManager.createWebhook(ctx.tenantId, { name, url, events, secret, enabled });
      await auditFromCtx(ctx, 'webhook.created', 'webhook', webhook.id, {
        name: webhook.name,
        url: webhook.url,
        events: webhook.events,
      });
      res.status(201).json({ webhook });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Configurazione webhook non valida.' });
    }
  });

  router.put('/api/webhooks/:id', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per modificare webhook.' });
      return;
    }
    try {
      const updated = await webhookManager.updateWebhook(ctx.tenantId, req.params.id, {
        name: req.body?.name !== undefined ? String(req.body.name) : undefined,
        url: req.body?.url !== undefined ? String(req.body.url) : undefined,
        events: Array.isArray(req.body?.events) ? (req.body.events as WebhookEventType[]) : undefined,
        secret: typeof req.body?.secret === 'string' ? req.body.secret : undefined,
        enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Webhook non trovato.' });
        return;
      }
      await auditFromCtx(ctx, 'webhook.updated', 'webhook', updated.id, {
        name: updated.name,
        enabled: updated.enabled,
      });
      res.json({ webhook: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Aggiornamento webhook non valido.' });
    }
  });

  router.delete('/api/webhooks/:id', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per eliminare webhook.' });
      return;
    }
    const ok = await webhookManager.deleteWebhook(ctx.tenantId, req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Webhook non trovato.' });
      return;
    }
    await auditFromCtx(ctx, 'webhook.deleted', 'webhook', req.params.id);
    res.json({ ok: true });
  });

  router.post('/api/webhooks/:id/test', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per testare webhook.' });
      return;
    }
    const wh = await webhookManager.getWebhookById(ctx.tenantId, req.params.id);
    if (!wh) {
      res.status(404).json({ error: 'Webhook non trovato.' });
      return;
    }
    const delivery = await webhookManager.deliverSingle(ctx.tenantId, wh, 'webhook.test', {
      triggeredBy: ctx.user?.username ?? 'console',
      message: 'SiftLake webhook connectivity & HMAC signature test.',
    });
    await auditFromCtx(ctx, 'webhook.tested', 'webhook', wh.id, {
      status: delivery.status,
      httpStatus: delivery.httpStatus,
    });
    res.json({ delivery });
  });

  return router;
}
