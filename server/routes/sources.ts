import type { Router } from 'express';
import path from 'path';
import { contractManager } from '../contracts.js';
import { eventBus } from '../eventBus.js';
import { createAsyncRouter } from '../middleware/errorHandler.js';
import { executeTenantPipelineRun } from '../pipeline.js';
import {
  ALL_CONNECTOR_TYPES,
  ALL_SOURCE_FORMATS,
  type ConnectorType,
  type DemoExecution,
  type SourceFormat,
  type TargetTableType,
} from '../tenantStore.js';
import type { RouteContext } from './context.js';

export function createSourcesRouter(deps: RouteContext): Router {
  const router = createAsyncRouter();
  const { rootDir, tenantStore, requireConsoleAuth, auditFromCtx } = deps;

  router.get('/api/sources', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    const [sources, files, runs, locks, rustfsObjects, logs] = await Promise.all([
      tenantStore.listSources(ctx.tenantId),
      tenantStore.listVirtualFiles(ctx.tenantId),
      tenantStore.listRuns(ctx.tenantId),
      tenantStore.listLocks(ctx.tenantId),
      tenantStore.listRustFSObjects(ctx.tenantId),
      tenantStore.listLogs(ctx.tenantId),
    ]);
    res.json({ sources, files, runs, locks, rustfsObjects, logs });
  });

  router.post('/api/sources', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per creare nuove sorgenti.' });
      return;
    }
    const rawId = String(req.body?.id ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_|_$/g, '');
    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    const connector = String(req.body?.connector ?? 'sftp') as ConnectorType;
    const format = String(req.body?.format ?? 'csv') as SourceFormat;
    const schedule = String(req.body?.schedule ?? '0 */6 * * *').trim() || '0 */6 * * *';
    const endpointOrPath = String(req.body?.endpointOrPath ?? '').trim();
    const targetTable = String(req.body?.targetTable ?? '').trim() as TargetTableType;
    const batchSize = Number(req.body?.batchSize ?? 500);
    const enabled = req.body?.enabled !== false;
    const initialPayload = typeof req.body?.initialPayload === 'string' ? req.body.initialPayload : undefined;

    if (!rawId || !/^[a-z][a-z0-9_]{2,48}$/.test(rawId)) {
      res.status(400).json({
        error: 'ID sorgente non valido (es. omi_milano_sftp, min 3 caratteri alfanumerici).',
      });
      return;
    }
    if (!name || name.length > 80) {
      res.status(400).json({ error: 'Nome sorgente obbligatorio (max 80 caratteri).' });
      return;
    }
    if (!ALL_CONNECTOR_TYPES.includes(connector)) {
      res.status(400).json({
        error: `Connettore non supportato (${ALL_CONNECTOR_TYPES.join(', ')}).`,
      });
      return;
    }
    if (!ALL_SOURCE_FORMATS.includes(format)) {
      res.status(400).json({
        error: `Formato non supportato (${ALL_SOURCE_FORMATS.join(', ')}).`,
      });
      return;
    }
    const targetSchema = await contractManager.getSchema(ctx.tenantId, targetTable);
    if (!targetSchema) {
      res.status(400).json({
        error: `Schema target '${targetTable}' non registrato nello Schema Registry.`,
      });
      return;
    }
    if (await tenantStore.getSource(ctx.tenantId, rawId)) {
      res.status(409).json({ error: `Esiste gia una sorgente con ID '${rawId}'.` });
      return;
    }

    const created = await tenantStore.createSource(ctx.tenantId, {
      id: rawId,
      name,
      description,
      connector,
      format,
      schedule,
      endpointOrPath,
      targetTable: targetSchema.id,
      conflictKey: targetSchema.primaryKey.join(','),
      batchSize,
      enabled,
      initialPayload,
      schemaFields: targetSchema.fields.map((f) => ({
        name: f.name,
        type: f.type,
        enumValues: f.enumValues ?? undefined,
      })),
    });
    await auditFromCtx(ctx, 'source.created', 'source', created.id, {
      name: created.name,
      connector: created.connector,
      targetTable: created.targetTable,
    });
    eventBus.publish(ctx.tenantId, 'source:changed', { action: 'created', sourceId: created.id });
    res.status(201).json({ source: created });
  });

  router.post('/api/sources/bulk', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    const action = String(req.body?.action ?? '')
      .trim()
      .toLowerCase();
    const rawIds: unknown[] = Array.isArray(req.body?.sourceIds) ? req.body.sourceIds : [];
    const sourceIds: string[] = Array.from(
      new Set<string>(
        rawIds.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).map((s) => s.trim()),
      ),
    ).slice(0, 100);

    if (!['run', 'pause', 'resume', 'delete'].includes(action)) {
      res.status(400).json({
        error: "Azione bulk non valida. Usa 'run', 'pause', 'resume' oppure 'delete'.",
      });
      return;
    }
    if (sourceIds.length === 0) {
      res.status(400).json({ error: 'Seleziona almeno una sorgente.' });
      return;
    }

    if (action === 'run') {
      if (!ctx.permissions.includes('pipeline:run')) {
        res.status(403).json({ error: 'Permessi insufficienti per eseguire pipeline in blocco.' });
        return;
      }
      const executions: DemoExecution[] = [];
      for (const sid of sourceIds) {
        const src = await tenantStore.getSource(ctx.tenantId, sid);
        if (src && src.enabled) {
          executions.push(await executeTenantPipelineRun(tenantStore, ctx.tenantId, src.id, rootDir));
        }
      }
      if (executions.length > 0) {
        tenantStore.setLastExecutions(ctx.tenantId, executions);
      }
      await auditFromCtx(ctx, 'source.bulk_run', 'source', 'bulk', {
        sourceIds,
        executed: executions.length,
        statuses: executions.map((e) => ({ sourceId: e.sourceId, status: e.status })),
      });
      res.json({ ok: true, action, affectedCount: executions.length, executions });
      return;
    }

    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({
        error: 'Permessi insufficienti per modificare o eliminare sorgenti in blocco.',
      });
      return;
    }

    let affectedCount = 0;
    for (const sid of sourceIds) {
      if (action === 'pause') {
        if (await tenantStore.updateSource(ctx.tenantId, sid, { enabled: false })) affectedCount++;
      } else if (action === 'resume') {
        if (await tenantStore.updateSource(ctx.tenantId, sid, { enabled: true })) affectedCount++;
      } else if (action === 'delete') {
        if (await tenantStore.deleteSource(ctx.tenantId, sid)) affectedCount++;
      }
    }

    await auditFromCtx(ctx, `source.bulk_${action}`, 'source', 'bulk', { sourceIds, affectedCount });
    eventBus.publish(ctx.tenantId, 'source:changed', {
      action: `bulk_${action}`,
      sourceIds,
      affectedCount,
    });
    res.json({ ok: true, action, affectedCount });
  });

  router.post('/api/sources/run-all', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per avviare le pipeline.' });
      return;
    }
    const enabledSources = (await tenantStore.listSources(ctx.tenantId)).filter((s) => s.enabled);
    const executions: DemoExecution[] = [];
    for (const src of enabledSources) {
      executions.push(await executeTenantPipelineRun(tenantStore, ctx.tenantId, src.id, rootDir));
    }
    tenantStore.setLastExecutions(ctx.tenantId, executions);
    await auditFromCtx(ctx, 'pipeline.triggered', 'pipeline', 'all', {
      count: executions.length,
      statuses: executions.map((e) => ({ sourceId: e.sourceId, status: e.status })),
    });
    res.json({ executions });
  });

  router.put('/api/sources/:sourceId', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per modificare le sorgenti.' });
      return;
    }
    const existing = await tenantStore.getSource(ctx.tenantId, req.params.sourceId);
    if (!existing) {
      res.status(404).json({ error: 'Sorgente non trovata.' });
      return;
    }
    const connector =
      req.body?.connector && ALL_CONNECTOR_TYPES.includes(req.body.connector)
        ? (req.body.connector as ConnectorType)
        : undefined;
    const format =
      req.body?.format && ALL_SOURCE_FORMATS.includes(req.body.format) ? (req.body.format as SourceFormat) : undefined;
    const rawTarget = typeof req.body?.targetTable === 'string' ? req.body.targetTable.trim() : undefined;
    const targetSchema = rawTarget ? await contractManager.getSchema(ctx.tenantId, rawTarget) : null;
    if (rawTarget && !targetSchema) {
      res.status(400).json({ error: `Schema target '${rawTarget}' non registrato.` });
      return;
    }

    const updated = await tenantStore.updateSource(ctx.tenantId, existing.id, {
      name: typeof req.body?.name === 'string' ? req.body.name : undefined,
      description: typeof req.body?.description === 'string' ? req.body.description : undefined,
      connector,
      format,
      schedule: typeof req.body?.schedule === 'string' ? req.body.schedule : undefined,
      endpointOrPath: typeof req.body?.endpointOrPath === 'string' ? req.body.endpointOrPath : undefined,
      targetTable: targetSchema?.id,
      conflictKey: targetSchema ? targetSchema.primaryKey.join(',') : undefined,
      batchSize: req.body?.batchSize !== undefined ? Number(req.body.batchSize) : undefined,
      enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
    });
    await auditFromCtx(ctx, 'source.updated', 'source', existing.id, {
      enabled: updated?.enabled,
      schedule: updated?.schedule,
    });
    eventBus.publish(ctx.tenantId, 'source:changed', { action: 'updated', sourceId: existing.id });
    res.json({ source: updated });
  });

  router.delete('/api/sources/:sourceId', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per eliminare le sorgenti.' });
      return;
    }
    const ok = await tenantStore.deleteSource(ctx.tenantId, req.params.sourceId);
    if (!ok) {
      res.status(404).json({ error: 'Sorgente non trovata.' });
      return;
    }
    await auditFromCtx(ctx, 'source.deleted', 'source', req.params.sourceId);
    eventBus.publish(ctx.tenantId, 'source:changed', {
      action: 'deleted',
      sourceId: req.params.sourceId,
    });
    res.json({ ok: true });
  });

  router.post('/api/sources/:sourceId/run', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per avviare questa pipeline.' });
      return;
    }
    const src = await tenantStore.getSource(ctx.tenantId, req.params.sourceId);
    if (!src) {
      res.status(404).json({ error: 'Sorgente non trovata.' });
      return;
    }
    if (!src.enabled) {
      res.status(400).json({
        error: `La sorgente '${src.name}' e attualmente in pausa. Riattivala prima di eseguirla.`,
      });
      return;
    }
    const execution = await executeTenantPipelineRun(tenantStore, ctx.tenantId, src.id, rootDir);
    tenantStore.setLastExecutions(ctx.tenantId, [execution]);
    await auditFromCtx(ctx, 'pipeline.triggered', 'source', src.id, {
      runId: execution.runId,
      status: execution.status,
    });
    res.json({ execution });
  });

  router.post('/api/sources/:sourceId/lock', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per gestire i lock.' });
      return;
    }
    const src = await tenantStore.getSource(ctx.tenantId, req.params.sourceId);
    if (!src) {
      res.status(404).json({ error: 'Sorgente non trovata.' });
      return;
    }
    const acquire = req.body?.action !== 'release';
    await tenantStore.setSimulatedLock(ctx.tenantId, src.id, acquire);
    await auditFromCtx(ctx, 'source.lock_toggled', 'source', src.id, {
      action: acquire ? 'acquire' : 'release',
    });
    eventBus.publish(ctx.tenantId, 'source:changed', {
      action: 'lock_toggled',
      sourceId: src.id,
    });
    res.json({ ok: true, locks: await tenantStore.listLocks(ctx.tenantId) });
  });

  router.post('/api/sources/:sourceId/files', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per modificare i payload.' });
      return;
    }
    const src = await tenantStore.getSource(ctx.tenantId, req.params.sourceId);
    if (!src) {
      res.status(404).json({ error: 'Sorgente non trovata.' });
      return;
    }
    const body = req.body ?? {};
    if (body.action === 'select' && typeof body.fileId === 'string') {
      if (!(await tenantStore.selectVirtualFile(ctx.tenantId, src.id, body.fileId))) {
        res.status(404).json({ error: 'File non trovato.' });
        return;
      }
      await auditFromCtx(ctx, 'source.payload_updated', 'source', src.id, {
        action: 'select',
        fileId: body.fileId,
      });
      eventBus.publish(ctx.tenantId, 'source:changed', {
        action: 'payload_selected',
        sourceId: src.id,
      });
      res.json({
        files: (await tenantStore.listVirtualFiles(ctx.tenantId)).filter((f) => f.sourceId === src.id),
      });
      return;
    }
    const filename = typeof body.filename === 'string' ? path.basename(body.filename.trim()) : '';
    const content = typeof body.content === 'string' ? body.content : '';
    if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
      res.status(400).json({ error: 'Nome file non valido.' });
      return;
    }
    if (content.length === 0 || Buffer.byteLength(content, 'utf8') > 5 * 1024 * 1024) {
      res.status(400).json({ error: 'Il payload deve avere dimensione tra 1 byte e 512 KB.' });
      return;
    }
    await tenantStore.upsertVirtualFile(
      ctx.tenantId,
      src.id,
      filename,
      content,
      typeof body.fileId === 'string' ? body.fileId : undefined,
    );
    await auditFromCtx(ctx, 'source.payload_updated', 'source', src.id, {
      filename,
      bytes: Buffer.byteLength(content, 'utf8'),
    });
    eventBus.publish(ctx.tenantId, 'source:changed', {
      action: 'payload_updated',
      sourceId: src.id,
    });
    res.json({
      files: (await tenantStore.listVirtualFiles(ctx.tenantId)).filter((f) => f.sourceId === src.id),
    });
  });

  return router;
}
