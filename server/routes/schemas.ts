import type { Router } from 'express';
import path from 'path';
import {
  type ColumnMappingRule,
  type CrossFieldRule,
  contractManager,
  type DriftPolicy,
  type QualityGateConfig,
  type SchemaFieldDef,
} from '../contracts.js';
import { createAsyncRouter } from '../middleware/errorHandler.js';
import {
  inferFormatFromFilename,
  type ParserOptions,
  parseUniversalPayload,
  type UniversalFormat,
} from '../parsers.js';
import { ALL_SOURCE_FORMATS, type SourceFormat } from '../tenantStore.js';
import type { RouteContext } from './context.js';

export function createSchemasRouter(deps: RouteContext): Router {
  const router = createAsyncRouter();
  const { tenantStore, requireConsoleAuth, auditFromCtx } = deps;

  router.get('/api/schemas', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    res.json({ schemas: await contractManager.listSchemas(ctx.tenantId) });
  });

  router.post('/api/schemas/infer', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per inferire schemi.' });
      return;
    }
    const filename = typeof req.body?.filename === 'string' ? path.basename(req.body.filename.trim()) : 'sample.csv';
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    if (!content) {
      res.status(400).json({ error: 'Carica un file o incolla un payload di esempio per auto-rilevare lo schema.' });
      return;
    }
    const rawFormat = typeof req.body?.format === 'string' ? (req.body.format as SourceFormat) : null;
    const format: UniversalFormat =
      rawFormat && ALL_SOURCE_FORMATS.includes(rawFormat) ? rawFormat : inferFormatFromFilename(filename, 'csv');
    try {
      const inferred = contractManager.inferSchemaFromSample({
        content,
        format,
        filename,
        parserOptions:
          req.body?.parserOptions && typeof req.body.parserOptions === 'object'
            ? (req.body.parserOptions as ParserOptions)
            : {},
      });
      res.json({ inferred });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Auto-rilevamento schema fallito.',
      });
    }
  });

  router.post('/api/schemas', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per creare nuovi schemi.' });
      return;
    }
    const created = await contractManager.createSchema(ctx.tenantId, {
      id: String(req.body?.id ?? ''),
      name: String(req.body?.name ?? ''),
      description: typeof req.body?.description === 'string' ? req.body.description : '',
      primaryKey: Array.isArray(req.body?.primaryKey) ? (req.body.primaryKey as string[]) : [],
      fields: Array.isArray(req.body?.fields) ? (req.body.fields as SchemaFieldDef[]) : [],
      crossFieldRules: Array.isArray(req.body?.crossFieldRules) ? (req.body.crossFieldRules as CrossFieldRule[]) : [],
      driftPolicy: req.body?.driftPolicy as DriftPolicy | undefined,
      qualityGate: req.body?.qualityGate as Partial<QualityGateConfig> | undefined,
    });
    if (!created.ok) {
      res.status(400).json({ error: created.error });
      return;
    }
    await auditFromCtx(ctx, 'schema.created', 'schema', created.schema.id, {
      name: created.schema.name,
      fields: created.schema.fields.length,
      driftPolicy: created.schema.driftPolicy,
    });
    res.status(201).json({ schema: created.schema });
  });

  router.put('/api/schemas/:schemaId', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per modificare schemi.' });
      return;
    }
    const updated = await contractManager.updateSchema(ctx.tenantId, req.params.schemaId, {
      name: typeof req.body?.name === 'string' ? req.body.name : undefined,
      description: typeof req.body?.description === 'string' ? req.body.description : undefined,
      primaryKey: Array.isArray(req.body?.primaryKey) ? (req.body.primaryKey as string[]) : undefined,
      fields: Array.isArray(req.body?.fields) ? (req.body.fields as SchemaFieldDef[]) : undefined,
      crossFieldRules: Array.isArray(req.body?.crossFieldRules)
        ? (req.body.crossFieldRules as CrossFieldRule[])
        : undefined,
      driftPolicy: req.body?.driftPolicy as DriftPolicy | undefined,
      qualityGate: req.body?.qualityGate as Partial<QualityGateConfig> | undefined,
    });
    if (!updated.ok) {
      res.status(400).json({ error: updated.error });
      return;
    }
    await auditFromCtx(ctx, 'schema.updated', 'schema', updated.schema.id, {
      version: updated.schema.version,
      driftPolicy: updated.schema.driftPolicy,
    });
    res.json({ schema: updated.schema });
  });

  router.delete('/api/schemas/:schemaId', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per eliminare schemi.' });
      return;
    }
    const deleted = await contractManager.deleteSchema(ctx.tenantId, req.params.schemaId);
    if (!deleted.ok) {
      res.status(400).json({ error: deleted.error });
      return;
    }
    await auditFromCtx(ctx, 'schema.deleted', 'schema', req.params.schemaId);
    res.json({ ok: true });
  });

  router.get('/api/sources/:sourceId/mapping', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    const src = await tenantStore.getSource(ctx.tenantId, req.params.sourceId);
    if (!src) {
      res.status(404).json({ error: 'Sorgente non trovata.' });
      return;
    }
    const [schema, mappings, virtualFiles] = await Promise.all([
      contractManager.getSchema(ctx.tenantId, src.targetTable),
      contractManager.getSourceMapping(ctx.tenantId, src.id),
      tenantStore.listVirtualFiles(ctx.tenantId),
    ]);
    const activeFile = virtualFiles.find((f) => f.sourceId === src.id && f.active);
    let detectedSourceColumns: string[] = [];
    if (activeFile) {
      try {
        const parsed = parseUniversalPayload(activeFile.content, activeFile.format, activeFile.filename, {});
        const cols = new Set<string>();
        for (const r of parsed.records.slice(0, 20)) {
          for (const k of Object.keys(r.fields)) cols.add(k);
        }
        detectedSourceColumns = Array.from(cols);
      } catch {
        detectedSourceColumns = [];
      }
    }
    res.json({
      sourceId: src.id,
      targetTable: src.targetTable,
      schema,
      mappings,
      detectedSourceColumns,
    });
  });

  router.put('/api/sources/:sourceId/mapping', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per salvare il mapping colonne.' });
      return;
    }
    const src = await tenantStore.getSource(ctx.tenantId, req.params.sourceId);
    if (!src) {
      res.status(404).json({ error: 'Sorgente non trovata.' });
      return;
    }
    const rawMappings = Array.isArray(req.body?.mappings) ? (req.body.mappings as ColumnMappingRule[]) : [];
    const saved = await contractManager.saveSourceMapping(ctx.tenantId, src.id, rawMappings);
    await auditFromCtx(ctx, 'source.mapping_updated', 'source', src.id, { rulesCount: saved.length });
    res.json({ sourceId: src.id, mappings: saved });
  });

  router.post('/api/sources/:sourceId/mapping/preview', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    const src = await tenantStore.getSource(ctx.tenantId, req.params.sourceId);
    if (!src) {
      res.status(404).json({ error: 'Sorgente non trovata.' });
      return;
    }
    const schema = await contractManager.getSchema(ctx.tenantId, src.targetTable);
    if (!schema) {
      res.status(404).json({ error: `Schema target '${src.targetTable}' non trovato.` });
      return;
    }
    const mappings = Array.isArray(req.body?.mappings)
      ? (req.body.mappings as ColumnMappingRule[])
      : await contractManager.getSourceMapping(ctx.tenantId, src.id);

    let sampleContent = typeof req.body?.sampleContent === 'string' ? req.body.sampleContent : '';
    let sampleFileName =
      typeof req.body?.sampleFileName === 'string' ? req.body.sampleFileName : `sample.${src.format}`;
    let sampleFormat = (
      typeof req.body?.sampleFormat === 'string'
        ? req.body.sampleFormat
        : inferFormatFromFilename(sampleFileName, src.format as UniversalFormat)
    ) as UniversalFormat;

    if (!sampleContent) {
      const virtualFiles = await tenantStore.listVirtualFiles(ctx.tenantId);
      const activeFile =
        virtualFiles.find((f) => f.sourceId === src.id && f.active) ?? virtualFiles.find((f) => f.sourceId === src.id);
      if (activeFile) {
        sampleContent = activeFile.content;
        sampleFileName = activeFile.filename;
        sampleFormat = activeFile.format as UniversalFormat;
      }
    }

    if (!sampleContent) {
      res.json({
        sourceId: src.id,
        sampleFileName: null,
        preview: {
          totalSampleRows: 0,
          validCount: 0,
          quarantinedCount: 0,
          driftColumns: [],
          detectedHeaders: [],
          rows: [],
        },
      });
      return;
    }

    const parsed = parseUniversalPayload(sampleContent, sampleFormat, sampleFileName, {});
    const preview = contractManager.previewColumnMapping(schema, parsed.records, mappings, 20);
    res.json({
      sourceId: src.id,
      sampleFileName,
      parseErrorsCount: parsed.errors.length,
      preview,
    });
  });

  router.get('/api/schemas/:schemaId/versions', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    const versions = await contractManager.listSchemaVersions(ctx.tenantId, req.params.schemaId);
    res.json({ schemaId: req.params.schemaId, versions });
  });

  router.post('/api/schemas/:schemaId/diff', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    const fromVersion = Number(req.body?.fromVersion);
    const toVersion = Number(req.body?.toVersion);
    if (!Number.isInteger(fromVersion) || !Number.isInteger(toVersion)) {
      res.status(400).json({ error: 'Specifica fromVersion e toVersion interi validi.' });
      return;
    }
    const diff = await contractManager.diffSchemaVersions(ctx.tenantId, req.params.schemaId, fromVersion, toVersion);
    if (!diff.ok) {
      res.status(404).json({ error: diff.error });
      return;
    }
    res.json({ diff: diff.diff });
  });

  router.post('/api/schemas/:schemaId/backfill', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    const dryRun = req.body?.dryRun !== false;
    if (!dryRun && !ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per eseguire il backfill dello schema.' });
      return;
    }
    const defaultValues =
      req.body?.defaultValues && typeof req.body.defaultValues === 'object'
        ? (req.body.defaultValues as Record<string, unknown>)
        : {};
    const quarantineIncompatible = Boolean(req.body?.quarantineIncompatible);
    const out = await contractManager.backfillSchemaVersion(ctx.tenantId, req.params.schemaId, {
      dryRun,
      defaultValues,
      quarantineIncompatible,
    });
    if (!out.ok) {
      res.status(404).json({ error: out.error });
      return;
    }
    if (!dryRun) {
      await auditFromCtx(ctx, 'schema.backfill_executed', 'schema', req.params.schemaId, {
        targetVersion: out.result.targetVersion,
        updatedCount: out.result.updatedCount,
        quarantinedCount: out.result.quarantinedCount,
      });
    }
    res.json({ backfill: out.result });
  });

  router.get('/api/lineage', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    const datasetId = typeof req.query.datasetId === 'string' ? req.query.datasetId.trim() : undefined;
    const fieldName = typeof req.query.fieldName === 'string' ? req.query.fieldName.trim() : undefined;
    const sourceId = typeof req.query.sourceId === 'string' ? req.query.sourceId.trim() : undefined;
    const edges = await contractManager.queryColumnLineage(ctx.tenantId, {
      datasetId,
      fieldName,
      sourceId,
      limit: 120,
    });
    res.json({ edges });
  });

  return router;
}
