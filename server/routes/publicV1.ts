import type { Request, Router } from 'express';
import path from 'path';
import { adapterRegistry } from '../adapters/registry.js';
import {
  type CalendarRule,
  calendarManager,
  evaluateSchedule,
  type JobScheduleConfig,
  type ScheduleCalendarKind,
  sanitizeScheduleConfig,
} from '../calendars.js';
import { contractManager } from '../contracts.js';
import { probeStorageRuntime } from '../db/health.js';
import { DEFAULT_WORKSPACE_ID } from '../db/migrate.js';
import { escapeCsvCell, paginateArray, sanitizeDownloadSlug, sendV1Envelope } from '../http/envelope.js';
import { createAsyncRouter } from '../middleware/errorHandler.js';
import { API_VERSION, APP_VERSION } from '../openapi.js';
import { decodePayloadToBuffer, inferFormatFromFilename, type ParserOptions } from '../parsers.js';
import { executeTenantPipelineRun } from '../pipeline.js';
import { ALL_SOURCE_FORMATS, type DemoExecution, type SourceFormat } from '../tenantStore.js';
import type { RouteContext } from './context.js';

export function createPublicV1Router(deps: RouteContext): Router {
  const router = createAsyncRouter();
  const { rootDir, authStore, tenantStore, scheduler, requirePublicApiAuth, auditFromCtx } = deps;

  router.post('/api/v1/ingest/:sourceId', async (req, res) => {
    const ctx = await requirePublicApiAuth(req, res, 'pipeline:trigger');
    if (!ctx) return;
    const { config } = await tenantStore.getConnections(ctx.tenantId);
    if (!config.webhookPush.enabled) {
      sendV1Envelope(res, {
        status: 403,
        tenantId: ctx.tenantId,
        error: {
          code: 'WEBHOOK_PUSH_DISABLED',
          message: 'Inbound Webhook Push connector is disabled in tenant configuration.',
        },
      });
      return;
    }
    if (config.webhookPush.requireHmac) {
      const sigHeader =
        typeof req.headers['x-udc-signature-256'] === 'string'
          ? req.headers['x-udc-signature-256']
          : typeof req.headers['x-hub-signature-256'] === 'string'
            ? req.headers['x-hub-signature-256']
            : undefined;
      const tsHeader = typeof req.headers['x-udc-timestamp'] === 'string' ? req.headers['x-udc-timestamp'] : undefined;
      const rawBody = (req as Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body ?? {});
      if (
        !config.webhookPush.signingSecret ||
        !adapterRegistry.verifyInboundWebhookHmac(config.webhookPush.signingSecret, rawBody, sigHeader, tsHeader)
      ) {
        sendV1Envelope(res, {
          status: 401,
          tenantId: ctx.tenantId,
          error: {
            code: 'INVALID_HMAC_SIGNATURE',
            message: config.webhookPush.signingSecret
              ? 'Missing or invalid X-UDC-Signature-256 HMAC-SHA256 signature.'
              : 'HMAC verification is enabled, but signingSecret is not configured.',
          },
        });
        return;
      }
    }

    const src = await tenantStore.getSource(ctx.tenantId, req.params.sourceId);
    if (!src) {
      sendV1Envelope(res, {
        status: 404,
        tenantId: ctx.tenantId,
        error: {
          code: 'SOURCE_NOT_FOUND',
          message: `Source '${req.params.sourceId}' not found.`,
        },
      });
      return;
    }
    const body = req.body ?? {};
    const filename =
      typeof body.filename === 'string' && body.filename.trim()
        ? path.basename(body.filename.trim())
        : `push_${Date.now()}.${src.format}`;
    const format: SourceFormat =
      body.format && ALL_SOURCE_FORMATS.includes(body.format)
        ? (body.format as SourceFormat)
        : inferFormatFromFilename(filename, src.format);

    let rawContent = '';
    if (typeof body.content === 'string') {
      rawContent =
        body.encoding === 'base64' && !body.content.startsWith('base64:') ? `base64:${body.content}` : body.content;
    } else if (Array.isArray(body.records) || Array.isArray(body)) {
      rawContent = JSON.stringify(Array.isArray(body) ? body : body.records);
    } else {
      sendV1Envelope(res, {
        status: 400,
        tenantId: ctx.tenantId,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Provide { content, filename?, format?, encoding? } or { records: [...] }.',
        },
      });
      return;
    }

    const maxBytes = Math.min(5, Math.max(1, config.webhookPush.maxPayloadMb || 5)) * 1024 * 1024;
    const sizeBytes = decodePayloadToBuffer(rawContent).length;
    if (sizeBytes === 0 || sizeBytes > maxBytes) {
      sendV1Envelope(res, {
        status: 400,
        tenantId: ctx.tenantId,
        error: {
          code: 'PAYLOAD_SIZE_ERROR',
          message: `Payload must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.`,
        },
      });
      return;
    }

    const execution = await executeTenantPipelineRun(tenantStore, ctx.tenantId, src.id, rootDir, {
      overridePayloads: [{ filename, format, content: rawContent, sizeBytes }],
      parserOptions:
        body.parserOptions && typeof body.parserOptions === 'object' ? (body.parserOptions as ParserOptions) : {},
      skipIdempotency: Boolean(body.force),
    });
    await auditFromCtx(ctx, 'pipeline.webhook_push', 'source', src.id, {
      filename,
      format,
      sizeBytes,
      runId: execution.runId,
      status: execution.status,
    });
    sendV1Envelope(res, { status: 200, tenantId: ctx.tenantId, data: execution });
  });

  router.get('/api/v1/datasets', async (req, res) => {
    const ctx = await requirePublicApiAuth(req, res, 'results:read');
    if (!ctx) return;
    const schemas = await contractManager.listSchemas(ctx.tenantId);
    sendV1Envelope(res, {
      tenantId: ctx.tenantId,
      data: schemas,
      meta: { total_items: schemas.length },
    });
  });

  router.get('/api/v1/datasets/:datasetId/records', async (req, res) => {
    const ctx = await requirePublicApiAuth(req, res, 'results:read');
    if (!ctx) return;
    const datasetId = String(req.params.datasetId ?? '').trim();
    const schema = await contractManager.getSchema(ctx.tenantId, datasetId);
    if (!schema) {
      sendV1Envelope(res, {
        status: 404,
        tenantId: ctx.tenantId,
        error: {
          code: 'DATASET_NOT_FOUND',
          message: `Dataset schema '${datasetId}' not found.`,
        },
      });
      return;
    }
    const page = req.query.page ? Number(req.query.page) : 1;
    const pageSize = req.query.page_size ? Number(req.query.page_size) : 25;
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const sortBy = typeof req.query.sort_by === 'string' ? req.query.sort_by : '';
    const sortDir = typeof req.query.sort_dir === 'string' ? req.query.sort_dir : 'desc';
    const result = await contractManager.queryDatasetRecords(ctx.tenantId, datasetId, {
      page,
      pageSize,
      search,
      sortBy,
      sortDir,
    });
    sendV1Envelope(res, {
      tenantId: ctx.tenantId,
      data: result.items,
      meta: {
        dataset_id: schema.id,
        schema_version: schema.version,
        page: result.page,
        page_size: result.pageSize,
        total_items: result.total,
        total_pages: result.totalPages,
        filters: { search: search || null, sort_by: sortBy || null, sort_dir: sortDir },
      },
    });
  });

  router.get('/api/v1/datasets/:datasetId/records/:recordKey', async (req, res) => {
    const ctx = await requirePublicApiAuth(req, res, 'results:read');
    if (!ctx) return;
    const datasetId = String(req.params.datasetId ?? '').trim();
    const recordKey = String(req.params.recordKey ?? '').trim();
    const schema = await contractManager.getSchema(ctx.tenantId, datasetId);
    if (!schema) {
      sendV1Envelope(res, {
        status: 404,
        tenantId: ctx.tenantId,
        error: {
          code: 'DATASET_NOT_FOUND',
          message: `Dataset schema '${datasetId}' not found.`,
        },
      });
      return;
    }
    const record = await contractManager.getDatasetRecord(ctx.tenantId, datasetId, recordKey);
    if (!record) {
      sendV1Envelope(res, {
        status: 404,
        tenantId: ctx.tenantId,
        error: {
          code: 'RECORD_NOT_FOUND',
          message: `Record '${recordKey}' not found in dataset '${datasetId}'.`,
        },
      });
      return;
    }
    sendV1Envelope(res, { tenantId: ctx.tenantId, data: record });
  });

  router.get('/api/v1/datasets/:datasetId/export', async (req, res) => {
    const ctx = await requirePublicApiAuth(req, res, 'results:read');
    if (!ctx) return;
    const datasetId = String(req.params.datasetId ?? '').trim();
    const format = String(req.query.format ?? 'csv').toLowerCase() === 'json' ? 'json' : 'csv';
    const result = await contractManager.queryDatasetRecords(ctx.tenantId, datasetId, {
      search: typeof req.query.search === 'string' ? req.query.search : '',
      exportAll: true,
    });
    if (!result.schema) {
      sendV1Envelope(res, {
        status: 404,
        tenantId: ctx.tenantId,
        error: {
          code: 'DATASET_NOT_FOUND',
          message: `Dataset schema '${datasetId}' not found.`,
        },
      });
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

  router.get('/api/v1/health', async (_req, res) => {
    const [storage, sched] = await Promise.all([probeStorageRuntime(), scheduler.getStatus(DEFAULT_WORKSPACE_ID)]);
    sendV1Envelope(res, {
      status: 200,
      tenantId: DEFAULT_WORKSPACE_ID,
      data: {
        status: 'ok',
        app_version: APP_VERSION,
        contract_version: API_VERSION,
        architecture: 'mono-tenant-multi-user',
        driver: storage.driver,
        server_version: storage.serverVersion,
        migrations_applied: storage.migrationsAppliedCount,
        rls_enforced: storage.rlsEnforced,
        persistence: storage.activeEngine,
        storage,
        scheduler_enabled: sched.enabled,
        docs_url: '/api/docs',
        openapi_url: '/api/v1/openapi.json',
      },
    });
  });

  router.get('/api/v1/tenants', async (req, res) => {
    const ctx = await requirePublicApiAuth(req, res);
    if (!ctx) return;
    const ws = authStore.getWorkspaceInfo();
    sendV1Envelope(res, {
      tenantId: ctx.tenantId,
      data: [{ ...ws, role: ctx.roleCode }],
      meta: { total_items: 1 },
    });
  });

  router.get('/api/v1/runs', async (req, res) => {
    const ctx = await requirePublicApiAuth(req, res, 'runs:read');
    if (!ctx) return;
    let items = await tenantStore.listRuns(ctx.tenantId);
    const sourceId = typeof req.query.source_id === 'string' ? req.query.source_id.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
    if (sourceId) items = items.filter((r) => r.source_id === sourceId);
    if (status) items = items.filter((r) => r.status === status);
    const paged = paginateArray(items, req.query.page, req.query.page_size, {
      source_id: sourceId || null,
      status: status || null,
    });
    sendV1Envelope(res, { tenantId: ctx.tenantId, data: paged.items, meta: paged.meta });
  });

  router.get('/api/v1/runs/:runId', async (req, res) => {
    const ctx = await requirePublicApiAuth(req, res, 'runs:read');
    if (!ctx) return;
    const runs = await tenantStore.listRuns(ctx.tenantId);
    const run = runs.find((r) => r.run_id === req.params.runId);
    if (!run) {
      sendV1Envelope(res, {
        status: 404,
        tenantId: ctx.tenantId,
        error: { code: 'RUN_NOT_FOUND', message: `Run '${req.params.runId}' not found.` },
      });
      return;
    }
    const [rawObjects, quarantineRows] = await Promise.all([
      tenantStore.listRustFSObjects(ctx.tenantId),
      tenantStore.listQuarantineRows(ctx.tenantId),
    ]);
    const rawObject = rawObjects.find((o) => o.run_id === run.run_id) ?? null;
    const quarantineCount = quarantineRows.filter((q) => q.run_id === run.run_id).length;
    sendV1Envelope(res, {
      tenantId: ctx.tenantId,
      data: { run, raw_object: rawObject, quarantine_count: quarantineCount },
    });
  });

  router.post('/api/v1/runs/trigger', async (req, res) => {
    const ctx = await requirePublicApiAuth(req, res, 'pipeline:trigger');
    if (!ctx) return;
    const target = String(req.body?.source_id ?? 'all').trim();
    const allSources = await tenantStore.listSources(ctx.tenantId);
    const sourcesToRun =
      target === 'all'
        ? allSources.filter((s) => s.enabled).map((s) => s.id)
        : allSources.some((s) => s.id === target)
          ? [target]
          : [];
    if (sourcesToRun.length === 0) {
      sendV1Envelope(res, {
        status: 400,
        tenantId: ctx.tenantId,
        error: {
          code: 'INVALID_SOURCE_ID',
          message: `Unsupported or disabled source_id '${target}'.`,
        },
      });
      return;
    }
    const executions: DemoExecution[] = [];
    for (const src of sourcesToRun) {
      executions.push(await executeTenantPipelineRun(tenantStore, ctx.tenantId, src, rootDir));
    }
    tenantStore.setLastExecutions(ctx.tenantId, executions);
    await auditFromCtx(ctx, 'pipeline.triggered', 'pipeline', target, {
      via: ctx.authType,
      sources: sourcesToRun,
      statuses: executions.map((e) => ({ sourceId: e.sourceId, status: e.status })),
    });
    sendV1Envelope(res, {
      tenantId: ctx.tenantId,
      data: executions,
      meta: { triggered_sources: sourcesToRun, count: executions.length },
    });
  });

  router.get('/api/v1/quarantine', async (req, res) => {
    const ctx = await requirePublicApiAuth(req, res, 'quarantine:read');
    if (!ctx) return;
    let items = await tenantStore.listQuarantineRows(ctx.tenantId);
    const sourceId = typeof req.query.source_id === 'string' ? req.query.source_id.trim() : '';
    const runId = typeof req.query.run_id === 'string' ? req.query.run_id.trim() : '';
    const errorCode = typeof req.query.error_code === 'string' ? req.query.error_code.trim().toUpperCase() : '';
    if (sourceId) items = items.filter((q) => q.source_id === sourceId);
    if (runId) items = items.filter((q) => q.run_id === runId);
    if (errorCode) items = items.filter((q) => q.error_code === errorCode);
    const paged = paginateArray(items, req.query.page, req.query.page_size, {
      source_id: sourceId || null,
      run_id: runId || null,
      error_code: errorCode || null,
    });
    sendV1Envelope(res, { tenantId: ctx.tenantId, data: paged.items, meta: paged.meta });
  });

  router.get('/api/v1/raw-objects', async (req, res) => {
    const ctx = await requirePublicApiAuth(req, res, 'runs:read');
    if (!ctx) return;
    let items = (await tenantStore.listRustFSObjects(ctx.tenantId)).map((o) => ({
      uri: o.uri,
      bucket: o.bucket,
      key: o.key,
      source_id: o.source_id,
      run_id: o.run_id,
      filename: o.filename,
      sha256: o.sha256,
      size_bytes: o.sizeBytes,
      uploaded_at: o.uploadedAt,
    }));
    const sourceId = typeof req.query.source_id === 'string' ? req.query.source_id.trim() : '';
    if (sourceId) items = items.filter((o) => o.source_id === sourceId);
    const paged = paginateArray(items, req.query.page, req.query.page_size, {
      source_id: sourceId || null,
    });
    sendV1Envelope(res, { tenantId: ctx.tenantId, data: paged.items, meta: paged.meta });
  });

  router.get('/api/v1/calendars', async (req, res) => {
    const ctx = await requirePublicApiAuth(req, res, 'runs:read');
    if (!ctx) return;
    const items = await calendarManager.listCalendars(ctx.tenantId);
    const paged = paginateArray(items, req.query.page, req.query.page_size, {});
    sendV1Envelope(res, { tenantId: ctx.tenantId, data: paged.items, meta: paged.meta });
  });

  router.post('/api/v1/calendars', async (req, res) => {
    const ctx = await requirePublicApiAuth(req, res, 'pipeline:trigger');
    if (!ctx) return;
    if (ctx.user && !ctx.permissions.includes('connections:manage')) {
      sendV1Envelope(res, {
        status: 403,
        tenantId: ctx.tenantId,
        error: { code: 'FORBIDDEN', message: 'Missing connections:manage permission.' },
      });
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
        via: 'api_v1',
      });
      sendV1Envelope(res, { status: 201, tenantId: ctx.tenantId, data: created });
    } catch (err) {
      sendV1Envelope(res, {
        status: 400,
        tenantId: ctx.tenantId,
        error: {
          code: 'INVALID_CALENDAR',
          message: err instanceof Error ? err.message : 'Invalid calendar payload.',
        },
      });
    }
  });

  router.put('/api/v1/calendars/:id', async (req, res) => {
    const ctx = await requirePublicApiAuth(req, res, 'pipeline:trigger');
    if (!ctx) return;
    if (ctx.user && !ctx.permissions.includes('connections:manage')) {
      sendV1Envelope(res, {
        status: 403,
        tenantId: ctx.tenantId,
        error: { code: 'FORBIDDEN', message: 'Missing connections:manage permission.' },
      });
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
        sendV1Envelope(res, {
          status: 404,
          tenantId: ctx.tenantId,
          error: { code: 'NOT_FOUND', message: 'Calendar not found.' },
        });
        return;
      }
      await auditFromCtx(ctx, 'calendar.updated', 'calendar', updated.id, {
        name: updated.name,
        via: 'api_v1',
      });
      sendV1Envelope(res, { tenantId: ctx.tenantId, data: updated });
    } catch (err) {
      sendV1Envelope(res, {
        status: 400,
        tenantId: ctx.tenantId,
        error: {
          code: 'INVALID_CALENDAR',
          message: err instanceof Error ? err.message : 'Invalid calendar payload.',
        },
      });
    }
  });

  router.delete('/api/v1/calendars/:id', async (req, res) => {
    const ctx = await requirePublicApiAuth(req, res, 'pipeline:trigger');
    if (!ctx) return;
    if (ctx.user && !ctx.permissions.includes('connections:manage')) {
      sendV1Envelope(res, {
        status: 403,
        tenantId: ctx.tenantId,
        error: { code: 'FORBIDDEN', message: 'Missing connections:manage permission.' },
      });
      return;
    }
    const result = await calendarManager.deleteCalendar(ctx.tenantId, req.params.id);
    if (!result.deleted) {
      sendV1Envelope(res, {
        status: 404,
        tenantId: ctx.tenantId,
        error: { code: 'NOT_FOUND', message: 'Calendar not found.' },
      });
      return;
    }
    await auditFromCtx(ctx, 'calendar.deleted', 'calendar', req.params.id, {
      unlinkedJobs: result.unlinkedJobs,
      via: 'api_v1',
    });
    sendV1Envelope(res, {
      tenantId: ctx.tenantId,
      data: { deleted: true, unlinked_jobs: result.unlinkedJobs },
    });
  });

  router.post('/api/v1/schedule/preview', async (req, res) => {
    const ctx = await requirePublicApiAuth(req, res, 'runs:read');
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
      sendV1Envelope(res, { tenantId: ctx.tenantId, data: evaluation });
    } catch (err) {
      sendV1Envelope(res, {
        status: 400,
        tenantId: ctx.tenantId,
        error: {
          code: 'INVALID_SCHEDULE',
          message: err instanceof Error ? err.message : 'Invalid schedule configuration.',
        },
      });
    }
  });

  return router;
}
