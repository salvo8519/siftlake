import type { Router } from 'express';
import { contractManager } from '../contracts.js';
import { eventBus } from '../eventBus.js';
import { createAsyncRouter } from '../middleware/errorHandler.js';
import type { RouteContext } from './context.js';

export function createQuarantineRouter(deps: RouteContext): Router {
  const router = createAsyncRouter();
  const { tenantStore, requireConsoleAuth, auditFromCtx } = deps;

  router.get('/api/quarantine', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('quarantine:read')) {
      res.status(403).json({ error: 'Permessi insufficienti per consultare la quarantena.' });
      return;
    }
    const [result, sources] = await Promise.all([
      tenantStore.queryQuarantineRows(ctx.tenantId, {
        page: req.query.page ? Number(req.query.page) : 1,
        pageSize: req.query.pageSize ? Number(req.query.pageSize) : 10,
        status: typeof req.query.status === 'string' ? req.query.status : 'ALL',
        search: typeof req.query.search === 'string' ? req.query.search : '',
        sourceId: typeof req.query.sourceId === 'string' ? req.query.sourceId : 'ALL',
      }),
      tenantStore.listSources(ctx.tenantId),
    ]);
    res.json({
      ...result,
      sources: sources.map((s) => ({
        id: s.id,
        name: s.name,
        targetTable: s.targetTable,
      })),
    });
  });

  router.post('/api/quarantine/bulk-ignore', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per archiviare anomalie in blocco.' });
      return;
    }
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = rawIds.map((v: unknown) => Number(v)).filter((n: number) => Number.isInteger(n) && n > 0);
    if (ids.length === 0) {
      res.status(400).json({ error: 'Seleziona almeno un record di quarantena aperto.' });
      return;
    }
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
    const updatedCount = await tenantStore.bulkIgnoreQuarantineRows(ctx.tenantId, ids, ctx.user.username, note);
    await auditFromCtx(ctx, 'quarantine.bulk_ignored', 'quarantine', 'bulk', {
      ids,
      updatedCount,
      note,
    });
    eventBus.publish(ctx.tenantId, 'quarantine:changed', {
      action: 'bulk_ignored',
      updatedCount,
    });
    res.json({ ok: true, updatedCount });
  });

  router.post('/api/quarantine/:id/reprocess', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per rettificare e riprocessare record in quarantena.' });
      return;
    }
    const rowId = Number(req.params.id);
    if (!Number.isInteger(rowId) || rowId <= 0) {
      res.status(400).json({ error: 'ID quarantena non valido.' });
      return;
    }
    const qRow = await tenantStore.getQuarantineRow(ctx.tenantId, rowId);
    if (!qRow) {
      res.status(404).json({ error: 'Record di quarantena non trovato.' });
      return;
    }
    const editedRecord = req.body?.record;
    if (!editedRecord || typeof editedRecord !== 'object' || Array.isArray(editedRecord)) {
      res.status(400).json({ error: 'Invia un oggetto JSON valido nel campo record.' });
      return;
    }
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';

    const sourceRec = await tenantStore.getSource(ctx.tenantId, qRow.source_id);
    const targetDatasetId = sourceRec?.targetTable ?? '';
    const schema = targetDatasetId ? await contractManager.getSchema(ctx.tenantId, targetDatasetId) : null;
    if (!schema) {
      res.status(404).json({ error: `Schema target per sorgente '${qRow.source_id}' non trovato.` });
      return;
    }
    const mappings = await contractManager.getSourceMapping(ctx.tenantId, qRow.source_id);
    const validation = contractManager.revalidateSingleRecord(
      schema,
      editedRecord as Record<string, unknown>,
      mappings,
    );
    if (!validation.ok) {
      res.status(422).json({
        error: `${validation.code}: ${validation.detail}`,
        error_code: validation.code,
        error_detail: validation.detail,
      });
      return;
    }

    await contractManager.upsertDatasetRecords(ctx.tenantId, schema.id, schema.version, qRow.source_id, qRow.run_id, [
      validation.record,
    ]);

    const updated = await tenantStore.markQuarantineResolved(
      ctx.tenantId,
      rowId,
      ctx.user.username,
      note,
      editedRecord as Record<string, unknown>,
    );
    await auditFromCtx(ctx, 'quarantine.reprocessed', 'quarantine', String(rowId), {
      sourceId: qRow.source_id,
      targetTable: schema.id,
      note,
    });
    eventBus.publish(ctx.tenantId, 'quarantine:changed', { action: 'reprocessed', id: rowId });
    res.json({ item: updated, targetTable: schema.id, normalized: validation.record.data });
  });

  router.post('/api/quarantine/:id/ignore', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per archiviare anomalie di quarantena.' });
      return;
    }
    const rowId = Number(req.params.id);
    if (!Number.isInteger(rowId) || rowId <= 0) {
      res.status(400).json({ error: 'ID quarantena non valido.' });
      return;
    }
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
    const updated = await tenantStore.ignoreQuarantineRow(ctx.tenantId, rowId, ctx.user.username, note);
    if (!updated) {
      res.status(404).json({ error: 'Record di quarantena non trovato.' });
      return;
    }
    await auditFromCtx(ctx, 'quarantine.ignored', 'quarantine', String(rowId), {
      sourceId: updated.source_id,
      note,
    });
    eventBus.publish(ctx.tenantId, 'quarantine:changed', { action: 'ignored', id: rowId });
    res.json({ item: updated });
  });

  return router;
}
