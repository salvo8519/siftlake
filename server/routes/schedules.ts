import type { Router } from 'express';
import {
  type CalendarRule,
  calendarManager,
  evaluateSchedule,
  type JobScheduleConfig,
  type ScheduleCalendarKind,
  sanitizeScheduleConfig,
} from '../calendars.js';
import { eventBus } from '../eventBus.js';
import { createAsyncRouter } from '../middleware/errorHandler.js';
import type { RouteContext } from './context.js';

export function createSchedulesRouter(deps: RouteContext): Router {
  const router = createAsyncRouter();
  const { scheduler, requireConsoleAuth, auditFromCtx } = deps;

  router.get('/api/scheduler/status', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    res.json(await scheduler.getStatus(ctx.tenantId));
  });

  router.post('/api/scheduler/toggle', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per gestire lo scheduler cron.' });
      return;
    }
    const current = await scheduler.getStatus(ctx.tenantId);
    const nextEnabled = typeof req.body?.enabled === 'boolean' ? req.body.enabled : !current.enabled;
    const updated = await scheduler.setEnabled(ctx.tenantId, nextEnabled);
    await auditFromCtx(ctx, 'scheduler.toggled', 'scheduler', ctx.tenantId, { enabled: updated.enabled });
    res.json(updated);
  });

  router.get('/api/calendars', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    res.json({ calendars: await calendarManager.listCalendars(ctx.tenantId) });
  });

  router.post('/api/calendars', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per creare calendari operativi.' });
      return;
    }
    try {
      const created = await calendarManager.createCalendar(ctx.tenantId, {
        name: String(req.body?.name ?? ''),
        description: typeof req.body?.description === 'string' ? req.body.description : '',
        kind: (['holidays', 'maintenance', 'business_hours', 'custom'].includes(req.body?.kind)
          ? req.body.kind
          : 'custom') as ScheduleCalendarKind,
        timezone: typeof req.body?.timezone === 'string' ? req.body.timezone : undefined,
        rules: Array.isArray(req.body?.rules) ? (req.body.rules as CalendarRule[]) : [],
      });
      await auditFromCtx(ctx, 'calendar.created', 'calendar', created.id, {
        name: created.name,
        kind: created.kind,
        rulesCount: created.rules.length,
      });
      eventBus.publish(ctx.tenantId, 'scheduler:updated', {
        calendarId: created.id,
        action: 'calendar_created',
      });
      res.status(201).json({ calendar: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Configurazione calendario non valida.' });
    }
  });

  router.put('/api/calendars/:id', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per modificare calendari operativi.' });
      return;
    }
    try {
      const updated = await calendarManager.updateCalendar(ctx.tenantId, req.params.id, {
        name: typeof req.body?.name === 'string' ? req.body.name : undefined,
        description: typeof req.body?.description === 'string' ? req.body.description : undefined,
        kind: ['holidays', 'maintenance', 'business_hours', 'custom'].includes(req.body?.kind)
          ? (req.body.kind as ScheduleCalendarKind)
          : undefined,
        timezone: typeof req.body?.timezone === 'string' ? req.body.timezone : undefined,
        rules: Array.isArray(req.body?.rules) ? (req.body.rules as CalendarRule[]) : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Calendario non trovato.' });
        return;
      }
      await auditFromCtx(ctx, 'calendar.updated', 'calendar', updated.id, {
        name: updated.name,
        rulesCount: updated.rules.length,
      });
      eventBus.publish(ctx.tenantId, 'scheduler:updated', {
        calendarId: updated.id,
        action: 'calendar_updated',
      });
      res.json({ calendar: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Aggiornamento calendario non valido.' });
    }
  });

  router.delete('/api/calendars/:id', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per eliminare calendari operativi.' });
      return;
    }
    const result = await calendarManager.deleteCalendar(ctx.tenantId, req.params.id);
    if (!result.deleted) {
      res.status(404).json({ error: 'Calendario non trovato.' });
      return;
    }
    await auditFromCtx(ctx, 'calendar.deleted', 'calendar', req.params.id, {
      unlinkedJobs: result.unlinkedJobs,
    });
    eventBus.publish(ctx.tenantId, 'scheduler:updated', {
      calendarId: req.params.id,
      action: 'calendar_deleted',
    });
    res.json({ ok: true, unlinkedJobs: result.unlinkedJobs });
  });

  router.post('/api/schedule/preview', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    try {
      const rawCron = typeof req.body?.cronExpression === 'string' ? req.body.cronExpression : '0 */6 * * *';
      const { cronExpression: resolvedCron, scheduleConfig } = sanitizeScheduleConfig(
        req.body?.scheduleConfig && typeof req.body.scheduleConfig === 'object'
          ? (req.body.scheduleConfig as Partial<JobScheduleConfig>)
          : undefined,
        rawCron,
      );
      const count = Math.max(1, Math.min(20, Number(req.body?.count) || 5));
      const calendars = await calendarManager.getCalendarsByIds(ctx.tenantId, scheduleConfig.calendarIds);
      const evaluation = evaluateSchedule(resolvedCron, scheduleConfig, calendars, {
        fromDate: new Date(),
        count,
      });
      res.json(evaluation);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Impossibile calcolare la preview della schedulazione.',
      });
    }
  });

  return router;
}
