import type { Router } from 'express';
import { contractManager } from '../contracts.js';
import { exportQueryOptions, parseExportFormat, sendDatasetExport } from '../http/datasetExport.js';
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
    const format = parseExportFormat(req.query.format);
    const result = await contractManager.queryDatasetRecords(ctx.tenantId, datasetId, exportQueryOptions(req.query));
    if (!result.schema) {
      res.status(404).json({ error: `Dataset '${datasetId}' non trovato.` });
      return;
    }
    sendDatasetExport(res, datasetId, format, { ...result, schema: result.schema });
  });

  return router;
}
