import type { Router } from 'express';
import { contractManager } from '../contracts.js';
import { escapeCsvCell, sanitizeDownloadSlug } from '../http/envelope.js';
import { createAsyncRouter } from '../middleware/errorHandler.js';
import type { RouteContext } from './context.js';

export function createDatasetsRouter(deps: RouteContext): Router {
  const router = createAsyncRouter();
  const { requireConsoleAuth } = deps;

  router.get('/api/datasets/:datasetId/records', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('results:read')) {
      res.status(403).json({ error: 'Permessi insufficienti per consultare i dataset.' });
      return;
    }
    const datasetId = String(req.params.datasetId ?? '').trim();
    const result = await contractManager.queryDatasetRecords(ctx.tenantId, datasetId, {
      page: req.query.page ? Number(req.query.page) : 1,
      pageSize: req.query.pageSize ? Number(req.query.pageSize) : 10,
      search: typeof req.query.search === 'string' ? req.query.search : '',
      sortBy: typeof req.query.sortBy === 'string' ? req.query.sortBy : '',
      sortDir: typeof req.query.sortDir === 'string' ? req.query.sortDir : 'desc',
      exportAll: req.query.export === 'all',
    });
    if (!result.schema) {
      res.status(404).json({ error: `Dataset '${datasetId}' non trovato nello Schema Registry.` });
      return;
    }
    res.json(result);
  });

  router.get('/api/datasets/:datasetId/export', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('results:read')) {
      res.status(403).json({ error: 'Permessi insufficienti per esportare i dataset.' });
      return;
    }
    const datasetId = String(req.params.datasetId ?? '').trim();
    const format = String(req.query.format ?? 'csv').toLowerCase() === 'json' ? 'json' : 'csv';
    const result = await contractManager.queryDatasetRecords(ctx.tenantId, datasetId, {
      search: typeof req.query.search === 'string' ? req.query.search : '',
      exportAll: true,
    });
    if (!result.schema) {
      res.status(404).json({ error: `Dataset '${datasetId}' non trovato.` });
      return;
    }
    const safeSlug = sanitizeDownloadSlug(datasetId);
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}_${stamp}.json"`);
      res.json({
        datasetId,
        schemaVersion: result.schema.version,
        total: result.total,
        records: result.items,
      });
      return;
    }
    const fieldNames = result.schema.fields.map((f) => f.name);
    const headers = [...fieldNames, '_extra', '_source_id', '_updated_at'];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...result.items.map((item) =>
        [
          ...fieldNames.map((fn) => item.data[fn] ?? ''),
          Object.keys(item.extra).length > 0 ? JSON.stringify(item.extra) : '',
          item.sourceId,
          item.updatedAt,
        ]
          .map(escapeCsvCell)
          .join(','),
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}_${stamp}.csv"`);
    res.send(lines.join('\n'));
  });

  return router;
}
