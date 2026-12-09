import type { Router } from 'express';
import { adapterRegistry } from '../adapters/registry.js';
import { calendarManager, type JobScheduleConfig } from '../calendars.js';
import { eventBus } from '../eventBus.js';
import { type JobExtractionMode, jobManager } from '../jobs.js';
import { createAsyncRouter } from '../middleware/errorHandler.js';
import type { ParserOptions, UniversalFormat } from '../parsers.js';
import { executeScheduledJob } from '../pipeline.js';
import { ALL_SOURCE_FORMATS } from '../tenantStore.js';
import type { RouteContext } from './context.js';

export function createJobsRouter(deps: RouteContext): Router {
  const router = createAsyncRouter();
  const { rootDir, tenantStore, scheduler, requireConsoleAuth, auditFromCtx } = deps;

  router.get('/api/jobs', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    const [jobs, calendars, schedulerStatus, sources] = await Promise.all([
      jobManager.listJobs(ctx.tenantId),
      calendarManager.listCalendars(ctx.tenantId),
      scheduler.getStatus(ctx.tenantId),
      tenantStore.listSources(ctx.tenantId),
    ]);
    res.json({
      jobs,
      calendars,
      scheduler: schedulerStatus,
      sources,
    });
  });

  router.post('/api/jobs/preview-match', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    const sourceId = String(req.body?.sourceId ?? '').trim();
    const allVirtualFiles = await tenantStore.listVirtualFiles(ctx.tenantId);
    const stagedFiles = sourceId ? allVirtualFiles.filter((f) => f.sourceId === sourceId) : allVirtualFiles;

    const sourceRec = sourceId ? await tenantStore.getSource(ctx.tenantId, sourceId) : null;
    const { config } = await tenantStore.getConnections(ctx.tenantId);
    const remoteFiles = sourceRec
      ? await adapterRegistry.listRemoteFiles({
          connector: sourceRec.connector,
          basePath: String(req.body?.basePath ?? '/'),
          recursive: req.body?.recursive !== false,
          config,
          rootDir,
        })
      : [];

    const preview = jobManager.evaluateMatches({
      rootDir,
      stagedFiles,
      remoteFiles,
      basePath: String(req.body?.basePath ?? '/'),
      recursive: req.body?.recursive !== false,
      includeRegex: String(req.body?.includeRegex ?? ''),
      excludeRegex: String(req.body?.excludeRegex ?? ''),
      fileFormats: Array.isArray(req.body?.fileFormats)
        ? (req.body.fileFormats as UniversalFormat[])
        : ALL_SOURCE_FORMATS,
      unpackArchives: Boolean(req.body?.unpackArchives),
    });
    res.json(preview);
  });

  router.post('/api/jobs', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per creare job schedulati.' });
      return;
    }
    try {
      const sourceId = String(req.body?.sourceId ?? '').trim();
      if (!(await tenantStore.getSource(ctx.tenantId, sourceId))) {
        res.status(404).json({ error: `Sorgente '${sourceId}' non trovata.` });
        return;
      }
      const created = await jobManager.createJob(ctx.tenantId, {
        name: String(req.body?.name ?? ''),
        description: typeof req.body?.description === 'string' ? req.body.description : '',
        sourceId,
        cronExpression: String(req.body?.cronExpression ?? '0 */6 * * *'),
        scheduleConfig:
          req.body?.scheduleConfig && typeof req.body.scheduleConfig === 'object'
            ? (req.body.scheduleConfig as Partial<JobScheduleConfig>)
            : undefined,
        mode: (['latest', 'incremental', 'aggregate'].includes(req.body?.mode)
          ? req.body.mode
          : 'latest') as JobExtractionMode,
        basePath: typeof req.body?.basePath === 'string' ? req.body.basePath : '/',
        recursive: req.body?.recursive !== false,
        includeRegex: typeof req.body?.includeRegex === 'string' ? req.body.includeRegex : '',
        excludeRegex: typeof req.body?.excludeRegex === 'string' ? req.body.excludeRegex : '',
        fileFormats: Array.isArray(req.body?.fileFormats) ? (req.body.fileFormats as UniversalFormat[]) : ['csv'],
        parserOptions:
          req.body?.parserOptions && typeof req.body.parserOptions === 'object'
            ? (req.body.parserOptions as ParserOptions)
            : {},
        retryMax: req.body?.retryMax !== undefined ? Number(req.body.retryMax) : 3,
        timeoutSeconds: req.body?.timeoutSeconds !== undefined ? Number(req.body.timeoutSeconds) : 60,
        enabled: req.body?.enabled !== false,
      });
      await auditFromCtx(ctx, 'job.created', 'job', created.id, {
        name: created.name,
        sourceId: created.sourceId,
        cron: created.cronExpression,
        scheduleMode: created.scheduleConfig.mode,
        mode: created.mode,
      });
      eventBus.publish(ctx.tenantId, 'scheduler:updated', { jobId: created.id, action: 'created' });
      res.status(201).json({ job: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Configurazione job non valida.' });
    }
  });

  router.put('/api/jobs/:id', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per modificare job schedulati.' });
      return;
    }
    try {
      const updated = await jobManager.updateJob(ctx.tenantId, req.params.id, {
        name: typeof req.body?.name === 'string' ? req.body.name : undefined,
        description: typeof req.body?.description === 'string' ? req.body.description : undefined,
        sourceId: typeof req.body?.sourceId === 'string' ? req.body.sourceId : undefined,
        cronExpression: typeof req.body?.cronExpression === 'string' ? req.body.cronExpression : undefined,
        scheduleConfig:
          req.body?.scheduleConfig && typeof req.body.scheduleConfig === 'object'
            ? (req.body.scheduleConfig as Partial<JobScheduleConfig>)
            : undefined,
        mode: ['latest', 'incremental', 'aggregate'].includes(req.body?.mode)
          ? (req.body.mode as JobExtractionMode)
          : undefined,
        basePath: typeof req.body?.basePath === 'string' ? req.body.basePath : undefined,
        recursive: typeof req.body?.recursive === 'boolean' ? req.body.recursive : undefined,
        includeRegex: typeof req.body?.includeRegex === 'string' ? req.body.includeRegex : undefined,
        excludeRegex: typeof req.body?.excludeRegex === 'string' ? req.body.excludeRegex : undefined,
        fileFormats: Array.isArray(req.body?.fileFormats) ? (req.body.fileFormats as UniversalFormat[]) : undefined,
        parserOptions:
          req.body?.parserOptions && typeof req.body.parserOptions === 'object'
            ? (req.body.parserOptions as ParserOptions)
            : undefined,
        retryMax: req.body?.retryMax !== undefined ? Number(req.body.retryMax) : undefined,
        timeoutSeconds: req.body?.timeoutSeconds !== undefined ? Number(req.body.timeoutSeconds) : undefined,
        enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Job non trovato.' });
        return;
      }
      await auditFromCtx(ctx, 'job.updated', 'job', updated.id, { name: updated.name, enabled: updated.enabled });
      eventBus.publish(ctx.tenantId, 'scheduler:updated', { jobId: updated.id, action: 'updated' });
      res.json({ job: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Aggiornamento job non valido.' });
    }
  });

  router.delete('/api/jobs/:id', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per eliminare job schedulati.' });
      return;
    }
    const ok = await jobManager.deleteJob(ctx.tenantId, req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Job non trovato.' });
      return;
    }
    await auditFromCtx(ctx, 'job.deleted', 'job', req.params.id);
    eventBus.publish(ctx.tenantId, 'scheduler:updated', { jobId: req.params.id, action: 'deleted' });
    res.json({ ok: true });
  });

  router.post('/api/jobs/:id/run', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per eseguire questo job.' });
      return;
    }
    const job = await jobManager.getJob(ctx.tenantId, req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Job non trovato.' });
      return;
    }
    try {
      const { execution, matchedCount } = await executeScheduledJob(tenantStore, ctx.tenantId, job, rootDir);
      tenantStore.setLastExecutions(ctx.tenantId, [execution]);
      await auditFromCtx(ctx, 'job.triggered', 'job', job.id, {
        sourceId: job.sourceId,
        mode: job.mode,
        matchedCount,
        runId: execution.runId,
        status: execution.status,
      });
      res.json({ execution, matchedCount, job: await jobManager.getJob(ctx.tenantId, job.id) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Esecuzione job fallita.' });
    }
  });

  return router;
}
