import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { closeConsoleDb, DEFAULT_WORKSPACE_ID, getConsoleDb } from './server/db.js';
import { adapterRegistry, type RegistryServiceKey } from './server/adapters/registry.js';
import { backupManager, type BackupTarget } from './server/backups.js';
import {
  type ColumnMappingRule,
  contractManager,
  type CrossFieldRule,
  type DriftPolicy,
  type QualityGateConfig,
  type SchemaFieldDef,
} from './server/contracts.js';
import {
  calendarManager,
  evaluateSchedule,
  sanitizeScheduleConfig,
  type CalendarRule,
  type JobScheduleConfig,
  type ScheduleCalendarKind,
} from './server/calendars.js';
import { eventBus } from './server/eventBus.js';
import { type CollectorJobRecord, type JobExtractionMode, jobManager } from './server/jobs.js';
import { enterpriseKms } from './server/kms.js';
import { getObservabilitySummary, httpMetricsMiddleware, renderPrometheusMetrics } from './server/metrics.js';
import { mtlsManager, type MtlsServiceKey } from './server/mtls.js';
import { natsQueue } from './server/natsQueue.js';
import { oidcBroker } from './server/oidc.js';
import { API_VERSION, APP_VERSION, buildOpenApiSpec } from './server/openapi.js';
import {
  decodePayloadToBuffer,
  inferFormatFromFilename,
  type ParserOptions,
  parseUniversalPayload,
  type UniversalFormat,
} from './server/parsers.js';
import { getStorageRuntimeStatus } from './server/pgRlsAdapter.js';
import { CollectorCronScheduler } from './server/scheduler.js';
import {
  createRateLimitMiddleware,
  createTieredApiRateLimitMiddleware,
  extractClientIp,
  securityHeadersMiddleware,
} from './server/security.js';
import {
  ALL_PERMISSIONS,
  API_KEY_TIER_PRESETS,
  type ApiKeyRateLimitTier,
  type ApiKeyScope,
  type AuthContext,
  clearSessionCookie,
  DEFAULT_API_KEY_DAILY_QUOTA,
  DEFAULT_API_KEY_RATE_LIMIT,
  DEFAULT_API_KEY_TIER,
  isValidRateLimitTier,
  MAX_API_KEY_DAILY_QUOTA,
  MAX_API_KEY_RATE_LIMIT,
  MIN_API_KEY_DAILY_QUOTA,
  MIN_API_KEY_RATE_LIMIT,
  paginateArray,
  type PermissionCode,
  PlatformAuthStore,
  sendV1Envelope,
  setSessionCookie,
  toPublicApiKey,
  toPublicUser,
  verifyCsrfForCookieMutation,
} from './server/platform.js';
import {
  ALL_CONNECTOR_TYPES,
  ALL_SOURCE_FORMATS,
  buildSourcesYamlPreview,
  type ConnectionsConfigState,
  type ConnectorType,
  createDefaultConnections,
  type DemoExecution,
  type DemoStage,
  type SourceFormat,
  type TargetTableType,
  TenantDataStore,
} from './server/tenantStore.js';
import { ALL_WEBHOOK_EVENTS, type WebhookEventType, webhookManager } from './server/webhooks.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname);

function sanitizeDownloadSlug(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
  return cleaned || 'dataset';
}

function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

interface PipelineRunOptions {
  overridePayloads?: Array<{
    filename: string;
    format: SourceFormat;
    content: string;
    sizeBytes: number;
  }>;
  parserOptions?: ParserOptions;
  jobId?: string;
  jobMode?: JobExtractionMode;
  skipIdempotency?: boolean;
}

async function executeTenantPipelineRun(
  store: TenantDataStore,
  tenantId: string,
  sourceId: string,
  runOptions: PipelineRunOptions = {},
): Promise<DemoExecution> {
  store.ensureTenantSeeded(tenantId);
  contractManager.ensureDefaultSchemasSeeded(tenantId);
  const db = getConsoleDb();
  const sourceRec = store.getSource(tenantId, sourceId);
  if (!sourceRec) {
    throw new Error(`Source '${sourceId}' not found`);
  }
  const connector: ConnectorType = sourceRec.connector;
  const sourceFormat: SourceFormat = sourceRec.format;
  const targetTable: string = sourceRec.targetTable;
  const schema = contractManager.getSchema(tenantId, targetTable);
  if (!schema) {
    throw new Error(`Schema '${targetTable}' non registrato nello Schema Registry.`);
  }
  const mappings = contractManager.getSourceMapping(tenantId, sourceId);
  const { config } = store.getConnections(tenantId);
  const runId = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  const stages: DemoStage[] = [];

  eventBus.publish(tenantId, 'pipeline:started', { runId, sourceId, startedAt });

  const pushLog = (
    level: 'info' | 'warn' | 'error',
    component: 'go-collector' | 'rust-engine',
    msg: string,
    extra: Record<string, unknown> = {},
  ) => {
    const ts = new Date().toISOString();
    const payload = {
      timestamp: ts,
      level,
      component,
      env: config.observability.env,
      tenant_id: tenantId,
      source_id: sourceId,
      run_id: runId,
      msg,
      ...extra,
    };
    db.prepare(
      'INSERT INTO collector_logs (tenant_id, timestamp, level, component, source_id, run_id, msg, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(tenantId, ts, level, component, sourceId, runId, msg, JSON.stringify(payload));
  };

  // Stage 1: Lock Acquire on collector_locks
  const existingLock = db
    .prepare('SELECT locked_by, expires_at, active FROM collector_locks WHERE tenant_id = ? AND source_id = ?')
    .get(tenantId, sourceId) as { locked_by: string; expires_at: string; active: number } | undefined;

  const nowMs = Date.now();
  if (existingLock && existingLock.active === 1 && new Date(existingLock.expires_at).getTime() > nowMs) {
    stages.push({
      stage: 'LOCK_ACQUIRE',
      label: '1. Lock Anti-Overlap',
      status: 'SKIPPED',
      durationMs: 2,
      detail: `Lock attivo detenuto da '${existingLock.locked_by}' fino a ${existingLock.expires_at} (LOCK_CONTENTION).`,
    });
    pushLog('warn', 'go-collector', 'skipping trigger because another run holds active lock', {
      error_code: 'LOCK_CONTENTION',
      locked_by: existingLock.locked_by,
    });
    const fin = new Date().toISOString();
    db.prepare(
      `INSERT INTO collector_runs (run_id, tenant_id, source_id, payload_sha256, started_at, finished_at, status, rows_read, rows_valid, rows_quarantined, error_summary)
       VALUES (?, ?, ?, ?, ?, ?, 'SKIPPED', 0, 0, 0, ?)`,
    ).run(runId, tenantId, sourceId, 'lock_contention', startedAt, fin, `LOCK_CONTENTION: held by ${existingLock.locked_by}`);
    eventBus.publish(tenantId, 'pipeline:completed', { runId, sourceId, status: 'SKIPPED', rowsValid: 0, rowsQuarantined: 0 });
    return { runId, sourceId, status: 'SKIPPED', payloadSha256: 'lock_contention', rawObjectUri: null, stages, executedAt: fin };
  }

  const ownerId = `collector-${tenantId.slice(-6)}:${runId.slice(0, 8)}`;
  const expiresAt = new Date(nowMs + config.postgres.lockTtlSeconds * 1000).toISOString();
  db.prepare(
    'INSERT OR REPLACE INTO collector_locks (tenant_id, source_id, locked_by, acquired_at, expires_at, active) VALUES (?, ?, ?, ?, ?, 1)',
  ).run(tenantId, sourceId, ownerId, startedAt, expiresAt);

  stages.push({
    stage: 'LOCK_ACQUIRE',
    label: '1. Lock Anti-Overlap',
    status: 'OK',
    durationMs: 3,
    detail: `Lease acquisito su collector_locks (${tenantId}/${sourceId}, TTL ${config.postgres.lockTtlSeconds}s).`,
  });

  const releaseLock = () => {
    db.prepare('UPDATE collector_locks SET active = 0 WHERE tenant_id = ? AND source_id = ? AND locked_by = ?').run(
      tenantId,
      sourceId,
      ownerId,
    );
  };

  // Stage 2: Real Hexagonal Connector Adapter Fetch (SFTP, FTP, S3, SQL, HTTP, Local Dir, Webhook Push)
  const files = store.listVirtualFiles(tenantId).filter((f) => f.sourceId === sourceId);
  const activeFile = files.find((f) => f.active) ?? files[0];

  let payloadItems: Array<{ filename: string; format: SourceFormat; content: string; sizeBytes: number }> = [];
  let fetchDurationMs = 4;
  let fetchDetail = '';
  let fetchStatus: 'OK' | 'WARN' = 'OK';

  const endpointLabel =
    connector === 'sftp'
      ? `sftp://${config.sftp.username}@${config.sftp.host}:${config.sftp.port}${sourceRec?.endpointOrPath || config.sftp.remotePath}`
      : connector === 'ftp'
        ? `${config.ftp.tls ? 'ftps' : 'ftp'}://${config.ftp.username}@${config.ftp.host}:${config.ftp.port}${sourceRec?.endpointOrPath || config.ftp.remoteDir}`
        : connector === 's3_bucket'
          ? `s3://${config.s3Bucket.bucket}/${sourceRec?.endpointOrPath || config.s3Bucket.prefix}`
          : connector === 'sql_query'
            ? `${config.sqlQuery.dialect}://${config.sqlQuery.host}:${config.sqlQuery.port}/${config.sqlQuery.database}`
            : connector === 'http_get'
              ? sourceRec?.endpointOrPath || config.httpGet.url
              : sourceRec?.endpointOrPath || `${config.localDir.directory}/${activeFile?.filename ?? `${sourceId}.${sourceFormat}`}`;

  if (runOptions.overridePayloads && runOptions.overridePayloads.length > 0) {
    payloadItems = runOptions.overridePayloads;
    const totalBytes = payloadItems.reduce((acc, p) => acc + p.sizeBytes, 0);
    fetchDetail =
      payloadItems.length > 1
        ? `Aggregati ${payloadItems.length} file (${totalBytes} B) da job ${runOptions.jobId ?? 'manuale'}: ${payloadItems.map((p) => p.filename).join(', ')}.`
        : `Acquisito ${payloadItems[0].filename} (${payloadItems[0].sizeBytes} B) tramite ${runOptions.jobId ? `job ${runOptions.jobId}` : 'ingestione push/diretta'}.`;
  } else {
    const adapterRes = await adapterRegistry.fetchFromSource({
      connector,
      endpointOrPath: sourceRec?.endpointOrPath || '',
      format: sourceFormat,
      config,
      rootDir: ROOT_DIR,
      tenantId,
      etag: sourceRec?.httpEtag ?? null,
      lastModified: sourceRec?.httpLastModified ?? null,
    });
    fetchDurationMs = adapterRes.durationMs;

    if (adapterRes.mode === 'not_modified') {
      stages.push({
        stage: 'FETCH_SOURCE',
        label: `2. Fetch Adapter (${connector.toUpperCase()})`,
        status: 'SKIPPED',
        durationMs: adapterRes.durationMs,
        detail: adapterRes.detail,
      });
      releaseLock();
      pushLog('info', 'go-collector', 'source not modified (HTTP 304)', { connector, endpoint: endpointLabel });
      const fin = new Date().toISOString();
      db.prepare(
        `INSERT INTO collector_runs (run_id, tenant_id, source_id, payload_sha256, started_at, finished_at, status, rows_read, rows_valid, rows_quarantined, error_summary)
         VALUES (?, ?, ?, 'http_304_not_modified', ?, ?, 'SKIPPED', 0, 0, 0, NULL)`,
      ).run(runId, tenantId, sourceId, startedAt, fin);
      eventBus.publish(tenantId, 'pipeline:completed', { runId, sourceId, status: 'SKIPPED', rowsValid: 0, rowsQuarantined: 0 });
      return { runId, sourceId, status: 'SKIPPED', payloadSha256: 'http_304_not_modified', rawObjectUri: null, stages, executedAt: fin };
    }

    if (adapterRes.mode === 'error') {
      releaseLock();
      stages.push({
        stage: 'FETCH_SOURCE',
        label: `2. Fetch Adapter (${connector.toUpperCase()})`,
        status: 'ERROR',
        durationMs: adapterRes.durationMs,
        detail: adapterRes.detail,
      });
      pushLog('error', 'go-collector', 'adapter fetch blocked or failed', {
        error_code: 'FETCH_ERROR',
        connector,
        endpoint: endpointLabel,
        error: adapterRes.detail,
      });
      const fin = new Date().toISOString();
      db.prepare(
        `INSERT INTO collector_runs (run_id, tenant_id, source_id, payload_sha256, started_at, finished_at, status, rows_read, rows_valid, rows_quarantined, error_summary)
         VALUES (?, ?, ?, 'fetch_error', ?, ?, 'FAILED', 0, 0, 0, ?)`,
      ).run(runId, tenantId, sourceId, startedAt, fin, adapterRes.detail);
      eventBus.publish(tenantId, 'pipeline:completed', { runId, sourceId, status: 'FAILED', rowsValid: 0, rowsQuarantined: 0 });
      void webhookManager.dispatchEvent(tenantId, 'pipeline.failed', { runId, sourceId, reason: adapterRes.detail });
      return { runId, sourceId, status: 'FAILED', payloadSha256: 'fetch_error', rawObjectUri: null, stages, executedAt: fin };
    }

    if (adapterRes.ok && typeof adapterRes.content === 'string') {
      // For local_dir, if user explicitly uploaded/selected a custom staged file that differs from disk fixture, honor staged file
      if (
        connector === 'local_dir' &&
        activeFile &&
        activeFile.content !== adapterRes.content &&
        activeFile.filename !== adapterRes.filename
      ) {
        payloadItems.push({
          filename: activeFile.filename,
          format: activeFile.format,
          content: activeFile.content,
          sizeBytes: activeFile.sizeBytes,
        });
        fetchDetail = `Payload staged attivo '${activeFile.filename}' (${activeFile.sizeBytes} B).`;
      } else {
        const fname = adapterRes.filename || `${sourceId}.${sourceFormat}`;
        payloadItems.push({
          filename: fname,
          format: adapterRes.format ?? inferFormatFromFilename(fname, sourceFormat),
          content: adapterRes.content,
          sizeBytes: adapterRes.sizeBytes ?? decodePayloadToBuffer(adapterRes.content).byteLength,
        });
        fetchDetail = adapterRes.detail;
        if (connector === 'http_get' && sourceRec) {
          store.updateSourceHttpCache(tenantId, sourceId, adapterRes.etag ?? null, adapterRes.lastModified ?? null);
        }
      }
    } else if (activeFile) {
      // Explicit, transparent fallback to staged payload ONLY when remote host is unreachable
      fetchStatus = 'WARN';
      payloadItems.push({
        filename: activeFile.filename,
        format: activeFile.format,
        content: activeFile.content,
        sizeBytes: activeFile.sizeBytes,
      });
      fetchDetail = `STAGED_FALLBACK (${activeFile.filename}, ${activeFile.sizeBytes} B) — sorgente remota non raggiungibile: ${adapterRes.detail}`;
    } else {
      releaseLock();
      stages.push({
        stage: 'FETCH_SOURCE',
        label: `2. Fetch Adapter (${connector.toUpperCase()})`,
        status: 'ERROR',
        durationMs: adapterRes.durationMs,
        detail: adapterRes.detail,
      });
      pushLog('error', 'go-collector', 'source fetch failed and no staged payload available', {
        error_code: 'FETCH_ERROR',
        connector,
        error: adapterRes.detail,
      });
      const fin = new Date().toISOString();
      db.prepare(
        `INSERT INTO collector_runs (run_id, tenant_id, source_id, payload_sha256, started_at, finished_at, status, rows_read, rows_valid, rows_quarantined, error_summary)
         VALUES (?, ?, ?, 'fetch_error', ?, ?, 'FAILED', 0, 0, 0, ?)`,
      ).run(runId, tenantId, sourceId, startedAt, fin, adapterRes.detail);
      eventBus.publish(tenantId, 'pipeline:completed', { runId, sourceId, status: 'FAILED', rowsValid: 0, rowsQuarantined: 0 });
      void webhookManager.dispatchEvent(tenantId, 'pipeline.failed', { runId, sourceId, reason: adapterRes.detail });
      return { runId, sourceId, status: 'FAILED', payloadSha256: 'fetch_error', rawObjectUri: null, stages, executedAt: fin };
    }
  }

  const hash = crypto.createHash('sha256');
  const combinedRawChunks: Buffer[] = [];
  for (const item of payloadItems) {
    const rawBuf = decodePayloadToBuffer(item.content);
    combinedRawChunks.push(rawBuf);
    hash.update(item.filename, 'utf8');
    hash.update('\0');
    hash.update(rawBuf);
    hash.update('\0');
  }
  const sha256 = hash.digest('hex');
  const payloadFilename =
    payloadItems.length === 1 ? payloadItems[0].filename : `${sourceId}_aggregate_${payloadItems.length}files.${payloadItems[0].format}`;
  const payloadSizeBytes = payloadItems.reduce((acc, p) => acc + p.sizeBytes, 0);
  const previewText = payloadItems
    .map((p) => (p.content.startsWith('base64:') ? `[binary ${p.format.toUpperCase()} · ${p.filename} · ${p.sizeBytes} B]` : p.content.slice(0, 600)))
    .join('\n---\n')
    .slice(0, 1500);

  pushLog(fetchStatus === 'WARN' ? 'warn' : 'info', 'go-collector', 'source fetch completed', {
    connector,
    endpoint: endpointLabel,
    format: sourceFormat,
    files: payloadItems.length,
    bytes: payloadSizeBytes,
    fallback: fetchStatus === 'WARN',
  });
  stages.push({
    stage: 'FETCH_SOURCE',
    label: `2. Fetch Adapter (${connector.toUpperCase()})`,
    status: fetchStatus,
    durationMs: fetchDurationMs,
    detail: fetchDetail,
  });

  // Stage 3: Idempotency Check per tenant
  const dup = runOptions.skipIdempotency
    ? undefined
    : db
        .prepare(
          `SELECT 1 AS hit FROM collector_runs
           WHERE tenant_id = ? AND source_id = ? AND payload_sha256 = ? AND status IN ('SUCCESS', 'PARTIAL') LIMIT 1`,
        )
        .get(tenantId, sourceId, sha256);

  if (dup) {
    stages.push({
      stage: 'IDEMPOTENCY_CHECK',
      label: '3. Verifica SHA-256',
      status: 'SKIPPED',
      durationMs: 2,
      detail: `Digest ${sha256.slice(0, 16)}... gia processato per ${tenantId}. Run saltata (SKIPPED).`,
    });
    releaseLock();
    stages.push({
      stage: 'LOCK_RELEASE',
      label: '4. Rilascio Lock',
      status: 'OK',
      durationMs: 1,
      detail: `Lock su ${sourceId} rilasciato. Engine non invocato.`,
    });
    pushLog('info', 'go-collector', 'run completed', {
      status: 'SKIPPED',
      reason: 'duplicate_payload_sha256',
      payload_sha256: sha256,
    });
    const fin = new Date().toISOString();
    db.prepare(
      `INSERT INTO collector_runs (run_id, tenant_id, source_id, payload_sha256, started_at, finished_at, status, rows_read, rows_valid, rows_quarantined, error_summary)
       VALUES (?, ?, ?, ?, ?, ?, 'SKIPPED', 0, 0, 0, NULL)`,
    ).run(runId, tenantId, sourceId, sha256, startedAt, fin);
    eventBus.publish(tenantId, 'pipeline:completed', { runId, sourceId, status: 'SKIPPED', rowsValid: 0, rowsQuarantined: 0 });
    return { runId, sourceId, status: 'SKIPPED', payloadSha256: sha256, rawObjectUri: null, stages, executedAt: fin };
  }

  stages.push({
    stage: 'IDEMPOTENCY_CHECK',
    label: '3. Verifica SHA-256',
    status: 'OK',
    durationMs: 2,
    detail: `Nuovo payload rilevato (SHA-256 ${sha256.slice(0, 16)}...).`,
  });

  // Stage 4: RustFS S3 Raw Archive (real S3 PutObject with transparent local ledger fallback)
  const today = new Date().toISOString().slice(0, 10);
  const bucket = config.rustfs.bucket || 'collector-raw';
  const objectKey = `raw/${sourceId}/${today}/${runId}_${payloadFilename}`;
  const rawObjectUri = `s3://${bucket}/${objectKey}`;
  const uploadedAt = new Date().toISOString();

  const rustfsRes = await adapterRegistry.archiveToRustFs({
    config: config.rustfs,
    bucket,
    key: objectKey,
    body: Buffer.concat(combinedRawChunks),
    sha256,
  });

  db.prepare(
    `INSERT INTO rustfs_objects (uri, tenant_id, bucket, object_key, source_id, run_id, filename, sha256, size_bytes, uploaded_at, preview)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(rawObjectUri, tenantId, bucket, objectKey, sourceId, runId, payloadFilename, sha256, payloadSizeBytes, uploadedAt, previewText);

  stages.push({
    stage: 'RUSTFS_ARCHIVE',
    label: '4. Archivio Raw S3/RustFS',
    status: rustfsRes.uploadedLive ? 'OK' : 'WARN',
    durationMs: rustfsRes.durationMs,
    detail: rustfsRes.uploadedLive
      ? rustfsRes.detail
      : `Metadata registrato nel ledger locale (${rawObjectUri}); S3 RustFS non raggiungibile: ${rustfsRes.detail}`,
  });

  // Stage 5: Universal Multi-Format Parser + Column Mapping + 3-Level Data Contract Validation
  const parseStarted = Date.now();
  const parserQuarantine: Array<{ rowIndex: number; errorCode: string; errorDetail: string; rawRecord: Record<string, unknown> }> = [];
  const allParsedRecords: Array<{ rowIndex: number; fields: Record<string, unknown> }> = [];
  const processedFilesList: string[] = [];

  pushLog('info', 'rust-engine', 'starting universal contract ingestion', {
    format: sourceFormat,
    files_count: payloadItems.length,
    batch_size: sourceRec?.batchSize ?? config.localDir.batchSize,
    target_dataset: schema.id,
    schema_version: schema.version,
    drift_policy: schema.driftPolicy,
    mapping_rules: mappings.length,
  });

  let globalRowOffset = 0;
  for (const item of payloadItems) {
    const parsed = parseUniversalPayload(item.content, item.format, item.filename, runOptions.parserOptions ?? {});
    processedFilesList.push(...parsed.innerFilesProcessed);

    for (const pErr of parsed.errors) {
      parserQuarantine.push({
        rowIndex: globalRowOffset + pErr.rowIndex,
        errorCode: pErr.errorCode,
        errorDetail: `[${pErr.sourceFile}] ${pErr.errorDetail}`,
        rawRecord:
          pErr.rawRecord && typeof pErr.rawRecord === 'object' && !Array.isArray(pErr.rawRecord)
            ? (pErr.rawRecord as Record<string, unknown>)
            : { raw: pErr.rawRecord },
      });
      pushLog('warn', 'rust-engine', 'parser error routed to quarantine', {
        file: pErr.sourceFile,
        row_index: pErr.rowIndex,
        error_code: pErr.errorCode,
        error_detail: pErr.errorDetail,
      });
    }

    for (const rec of parsed.records) {
      allParsedRecords.push({
        rowIndex: globalRowOffset + rec.rowIndex,
        fields: rec.fields,
      });
    }
    globalRowOffset += Math.max(1, parsed.records.length + parsed.errors.length);
  }

  const contractRes = contractManager.validateBatchAgainstContract(schema, allParsedRecords, mappings);
  const allQuarantine = [...parserQuarantine, ...contractRes.quarantineErrors];
  const rowsRead = contractRes.rowsRead + parserQuarantine.length;
  const rowsValid = contractRes.validRecords.length;
  const totalQuarantined = allQuarantine.length;
  const totalQuarantinePct = rowsRead > 0 ? (totalQuarantined / rowsRead) * 100 : 0;

  let gatePassed = contractRes.gatePassed;
  let gateFailureReason = contractRes.gateFailureReason;
  if (gatePassed && rowsRead > 0 && totalQuarantinePct > schema.qualityGate.maxQuarantinePct) {
    gatePassed = false;
    gateFailureReason = `Quality Gate fallito: quarantena totale ${totalQuarantinePct.toFixed(1)}% supera la soglia massima (${schema.qualityGate.maxQuarantinePct}%).`;
  }

  for (const q of contractRes.quarantineErrors) {
    pushLog('warn', 'rust-engine', 'row routed to quarantine by contract', {
      schema: schema.id,
      row_index: q.rowIndex,
      error_code: q.errorCode,
      error_detail: q.errorDetail,
    });
  }

  if (contractRes.driftColumns.length > 0) {
    pushLog('warn', 'rust-engine', 'schema drift columns detected', {
      schema: schema.id,
      drift_policy: schema.driftPolicy,
      drift_columns: contractRes.driftColumns,
    });
    void webhookManager.dispatchEvent(tenantId, 'schema.drift', {
      runId,
      sourceId,
      datasetId: schema.id,
      schemaVersion: schema.version,
      driftPolicy: schema.driftPolicy,
      driftColumns: contractRes.driftColumns,
    });
  }

  const driftSuffix =
    contractRes.driftColumns.length > 0
      ? ` · Drift (${schema.driftPolicy}): [${contractRes.driftColumns.join(', ')}]`
      : '';

  stages.push({
    stage: 'RUST_ENGINE_STREAM',
    label: `5. Contratto '${schema.id}' v${schema.version}`,
    status: !gatePassed ? 'ERROR' : totalQuarantined > 0 ? (rowsValid > 0 ? 'WARN' : 'ERROR') : 'OK',
    durationMs: Math.max(2, Date.now() - parseStarted),
    detail: !gatePassed
      ? `${gateFailureReason}${driftSuffix}`
      : `Processati ${processedFilesList.length || payloadItems.length} file (${rowsRead} righe): ${rowsValid} valide, ${totalQuarantined} in quarantena (score ${contractRes.qualityScorePct}%)${driftSuffix}.`,
  });

  // Stage 6: Persist to Universal dataset_records (+ dual-sync legacy tables) ONLY if Quality Gate passed
  const nowTs = new Date().toISOString();
  const finalStatus: 'SUCCESS' | 'PARTIAL' | 'FAILED' = !gatePassed
    ? 'FAILED'
    : totalQuarantined === 0
      ? 'SUCCESS'
      : rowsValid > 0
        ? 'PARTIAL'
        : 'FAILED';

  const errSummary = !gatePassed
    ? `QUALITY_GATE_FAILED: ${gateFailureReason}`
    : finalStatus === 'FAILED'
      ? `ALL_ROWS_QUARANTINED: rows_quarantined=${totalQuarantined}`
      : null;

  db.prepare(
    `INSERT INTO collector_runs (run_id, tenant_id, source_id, payload_sha256, started_at, finished_at, status, rows_read, rows_valid, rows_quarantined, error_summary)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(runId, tenantId, sourceId, sha256, startedAt, nowTs, finalStatus, rowsRead, rowsValid, totalQuarantined, errSummary);

  let upsertedCount = 0;
  if (gatePassed && contractRes.validRecords.length > 0) {
    upsertedCount = contractManager.upsertDatasetRecords(
      tenantId,
      schema.id,
      schema.version,
      sourceId,
      runId,
      contractRes.validRecords,
    );
    const detectedHeaders = Array.from(
      new Set(allParsedRecords.slice(0, 20).flatMap((r) => Object.keys(r.fields))),
    );
    contractManager.recordColumnLineage(tenantId, {
      sourceId,
      runId,
      sourceFile: processedFilesList[0] || payloadItems[0]?.filename || sourceId,
      schema,
      mappings,
      sampleCount: upsertedCount,
      detectedHeaders,
    });
  }

  const insQuar = db.prepare(
    `INSERT INTO quarantine_rows (tenant_id, run_id, source_id, row_index, error_code, error_detail, raw_record_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const q of allQuarantine) {
    insQuar.run(tenantId, runId, sourceId, q.rowIndex, q.errorCode, q.errorDetail, JSON.stringify(q.rawRecord), nowTs);
  }

  stages.push({
    stage: 'POSTGRES_UPSERT',
    label: '6. Upsert Dataset & Ledger',
    status: finalStatus === 'FAILED' ? 'ERROR' : finalStatus === 'PARTIAL' ? 'WARN' : 'OK',
    durationMs: 6,
    detail: !gatePassed
      ? `Commit BLOCCATO dal Quality Gate (0 record inseriti in '${schema.id}'), ${totalQuarantined} righe salvate in quarantena.`
      : `UPSERT idempotente di ${upsertedCount} record su '${schema.id}' (PK: ${schema.primaryKey.join(', ')}), ${totalQuarantined} in quarantena. Stato: ${finalStatus}.`,
  });

  // Stage 7: Release Lock & Emit Logs / Webhooks
  releaseLock();
  pushLog(finalStatus === 'FAILED' ? 'error' : finalStatus === 'PARTIAL' ? 'warn' : 'info', 'rust-engine', 'ingestion finished', {
    status: finalStatus,
    dataset_id: schema.id,
    schema_version: schema.version,
    rows_read: rowsRead,
    rows_valid: rowsValid,
    rows_quarantined: totalQuarantined,
    rows_upserted: upsertedCount,
    gate_passed: gatePassed,
  });
  pushLog(finalStatus === 'FAILED' ? 'error' : finalStatus === 'PARTIAL' ? 'warn' : 'info', 'go-collector', 'run completed', {
    status: finalStatus,
    raw_object_uri: rawObjectUri,
    rows_read: rowsRead,
    rows_valid: rowsValid,
    rows_quarantined: totalQuarantined,
  });
  stages.push({
    stage: 'LOCK_RELEASE_AND_LOGS',
    label: '7. Rilascio Lock & Telemetria',
    status: 'OK',
    durationMs: 2,
    detail: `Lock rilasciato su ${sourceId}; log strutturati pronti per Alloy -> ${config.observability.lokiUrl}.`,
  });

  eventBus.publish(tenantId, 'pipeline:completed', {
    runId,
    sourceId,
    datasetId: schema.id,
    status: finalStatus,
    rowsValid,
    rowsQuarantined: totalQuarantined,
    rowsUpserted: upsertedCount,
  });

  if (!gatePassed) {
    void webhookManager.dispatchEvent(tenantId, 'quality_gate.failed', {
      runId,
      sourceId,
      datasetId: schema.id,
      reason: gateFailureReason,
      rowsRead,
      rowsValid,
      rowsQuarantined: totalQuarantined,
    });
  }
  if (totalQuarantined > 0) {
    eventBus.publish(tenantId, 'quarantine:changed', { sourceId, added: totalQuarantined });
    void webhookManager.dispatchEvent(tenantId, 'quarantine.threshold', {
      runId,
      sourceId,
      rowsQuarantined: totalQuarantined,
      rowsRead,
    });
  }
  const hookEvent: WebhookEventType =
    finalStatus === 'FAILED' ? 'pipeline.failed' : finalStatus === 'PARTIAL' ? 'pipeline.partial' : 'pipeline.completed';
  void webhookManager.dispatchEvent(tenantId, hookEvent, {
    runId,
    sourceId,
    datasetId: schema.id,
    status: finalStatus,
    rowsValid,
    rowsQuarantined: totalQuarantined,
    rowsUpserted: upsertedCount,
  });

  return {
    runId,
    sourceId,
    status: finalStatus,
    payloadSha256: sha256,
    rawObjectUri,
    stages,
    executedAt: nowTs,
    rowsRead,
    rowsValid,
    rowsQuarantined: totalQuarantined,
  };
}

async function executeScheduledJob(
  store: TenantDataStore,
  tenantId: string,
  job: CollectorJobRecord,
): Promise<{ execution: DemoExecution; matchedCount: number }> {
  const sourceRec = store.getSource(tenantId, job.sourceId);
  const { config } = store.getConnections(tenantId);
  const stagedFiles = store.listVirtualFiles(tenantId).filter((f) => f.sourceId === job.sourceId);

  const remoteFiles = sourceRec
    ? await adapterRegistry.listRemoteFiles({
        connector: sourceRec.connector,
        basePath: job.basePath,
        recursive: job.recursive,
        config,
        rootDir: ROOT_DIR,
      })
    : [];

  const preview = jobManager.evaluateMatches({
    rootDir: ROOT_DIR,
    stagedFiles,
    remoteFiles,
    basePath: job.basePath,
    recursive: job.recursive,
    includeRegex: job.includeRegex,
    excludeRegex: job.excludeRegex,
    fileFormats: job.fileFormats,
    unpackArchives: Boolean(job.parserOptions.unpackArchives),
  });

  const matched = preview.matches.filter((m) => m.status === 'MATCHED' && m.origin !== 'archive_member');
  const resolvedPayloads: Array<{ filename: string; format: SourceFormat; content: string; sizeBytes: number }> = [];

  for (const m of matched) {
    if (m.origin === 'sftp' || m.origin === 'ftp' || m.origin === 's3') {
      const connType: ConnectorType = m.origin === 's3' ? 's3_bucket' : m.origin;
      const fetched = await adapterRegistry.fetchFromSource({
        connector: connType,
        endpointOrPath: m.path,
        targetFilename: m.path,
        format: m.format,
        config,
        rootDir: ROOT_DIR,
        tenantId,
      });
      if (fetched.ok && typeof fetched.content === 'string') {
        resolvedPayloads.push({
          filename: fetched.filename || m.filename,
          format: fetched.format || m.format,
          content: fetched.content,
          sizeBytes: fetched.sizeBytes ?? decodePayloadToBuffer(fetched.content).byteLength,
        });
      }
    } else if (m.origin === 'staged' && m.fileId) {
      const vf = stagedFiles.find((f) => f.id === m.fileId);
      if (vf) {
        resolvedPayloads.push({
          filename: vf.filename,
          format: vf.format,
          content: vf.content,
          sizeBytes: vf.sizeBytes,
        });
      }
    } else if (m.origin === 'disk') {
      const diskRes = await adapterRegistry.fetchFromSource({
        connector: 'local_dir',
        endpointOrPath: m.path,
        targetFilename: m.path,
        format: m.format,
        config,
        rootDir: ROOT_DIR,
        tenantId,
      });
      if (diskRes.ok && typeof diskRes.content === 'string') {
        resolvedPayloads.push({
          filename: diskRes.filename || m.filename,
          format: diskRes.format || m.format,
          content: diskRes.content,
          sizeBytes: diskRes.sizeBytes ?? decodePayloadToBuffer(diskRes.content).byteLength,
        });
      }
    }
  }

  let selectedPayloads = resolvedPayloads;
  if (job.mode === 'latest' && resolvedPayloads.length > 1) {
    selectedPayloads = [resolvedPayloads[0]];
  }

  const execution = await executeTenantPipelineRun(store, tenantId, job.sourceId, {
    overridePayloads: selectedPayloads.length > 0 ? selectedPayloads : undefined,
    parserOptions: {
      ...job.parserOptions,
      includeRegex: job.includeRegex || undefined,
      excludeRegex: job.excludeRegex || undefined,
      allowedFormats: job.fileFormats,
    },
    jobId: job.id,
    jobMode: job.mode,
    skipIdempotency: job.mode === 'aggregate',
  });

  jobManager.recordJobRunOutcome(tenantId, job.id, execution.status, selectedPayloads.length);
  return { execution, matchedCount: selectedPayloads.length };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware);
  app.use(httpMetricsMiddleware);
  app.use(
    express.json({
      limit: '6mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    }),
  );

  const authRateLimiter = createRateLimitMiddleware({
    windowMs: 5 * 60 * 1000,
    maxRequests: 40,
    keyPrefix: 'auth',
    message: 'Troppi tentativi di autenticazione. Riprova tra qualche minuto.',
  });

  const authStore = new PlatformAuthStore();
  const tenantStore = new TenantDataStore(ROOT_DIR);

  const publicV1RateLimiter = createTieredApiRateLimitMiddleware({
    globalMaxPerMin: 25_000,
    defaultPolicy: {
      tier: DEFAULT_API_KEY_TIER,
      rateLimitPerMin: DEFAULT_API_KEY_RATE_LIMIT,
      dailyQuota: DEFAULT_API_KEY_DAILY_QUOTA,
    },
    policyResolver: (req) => {
      const rawKey = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : '';
      if (rawKey) {
        const keyPolicy = authStore.lookupApiKeyRateLimitPolicy(rawKey);
        if (keyPolicy) {
          return {
            bucketKey: `key:${keyPolicy.keyId}`,
            policy: {
              tier: keyPolicy.tier,
              rateLimitPerMin: keyPolicy.rateLimitPerMin,
              dailyQuota: keyPolicy.dailyQuota,
            },
          };
        }
      }
      return {
        bucketKey: `ip:${extractClientIp(req)}`,
        policy: {
          tier: DEFAULT_API_KEY_TIER,
          rateLimitPerMin: DEFAULT_API_KEY_RATE_LIMIT,
          dailyQuota: DEFAULT_API_KEY_DAILY_QUOTA,
        },
      };
    },
  });

  app.use('/api/v1/', publicV1RateLimiter);

  const scheduler = new CollectorCronScheduler(
    (tenantId) => tenantStore.listSources(tenantId),
    async (tenantId, sourceId, triggeredBy) => {
      const exec = await executeTenantPipelineRun(tenantStore, tenantId, sourceId);
      tenantStore.setLastExecutions(tenantId, [exec]);
      authStore.recordAuditLog({
        tenantId,
        actorId: 'system-scheduler',
        actorUsername: triggeredBy,
        actorRole: 'system',
        action: 'pipeline.scheduled_run',
        resourceType: 'source',
        resourceId: sourceId,
        detail: { runId: exec.runId, status: exec.status },
      });
      eventBus.publish(tenantId, 'audit:recorded', { action: 'pipeline.scheduled_run', sourceId });
      return exec;
    },
    (tenantId) => jobManager.listJobs(tenantId),
    async (tenantId, jobId, triggeredBy) => {
      const job = jobManager.getJob(tenantId, jobId);
      if (!job) return null;
      const { execution, matchedCount } = await executeScheduledJob(tenantStore, tenantId, job);
      tenantStore.setLastExecutions(tenantId, [execution]);
      authStore.recordAuditLog({
        tenantId,
        actorId: 'system-scheduler',
        actorUsername: triggeredBy,
        actorRole: 'system',
        action: 'job.scheduled_run',
        resourceType: 'job',
        resourceId: job.id,
        detail: { sourceId: job.sourceId, mode: job.mode, matchedCount, runId: execution.runId, status: execution.status },
      });
      eventBus.publish(tenantId, 'audit:recorded', { action: 'job.scheduled_run', jobId: job.id });
      return execution;
    },
  );
  scheduler.start();

  const requireConsoleAuth = (req: Request, res: Response): AuthContext | null => {
    const ctx = authStore.resolveAuthContext(req, false);
    if (!ctx || !ctx.user) {
      res.status(401).json({ error: 'Authentication required' });
      return null;
    }
    if (ctx.viaCookie && !verifyCsrfForCookieMutation(req)) {
      res.status(403).json({ error: 'CSRF validation failed for cookie-authenticated mutation.' });
      return null;
    }
    return ctx;
  };

  const auditFromCtx = (
    ctx: AuthContext,
    action: string,
    resourceType: string,
    resourceId: string,
    detail?: Record<string, unknown>,
  ) => {
    authStore.recordAuditLog({
      tenantId: ctx.tenantId,
      actorId: ctx.user?.id ?? ctx.apiKey?.id ?? 'system',
      actorUsername: ctx.user?.username ?? ctx.apiKey?.prefix ?? 'api_key',
      actorRole: ctx.roleCode,
      action,
      resourceType,
      resourceId,
      detail,
    });
    eventBus.publish(ctx.tenantId, 'audit:recorded', { action, resourceType, resourceId });
  };

  const requirePublicApiAuth = (req: Request, res: Response, requiredScope?: ApiKeyScope): AuthContext | null => {
    const ctx = authStore.resolveAuthContext(req, true);
    if (!ctx) {
      sendV1Envelope(res, {
        status: 401,
        tenantId: null,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Provide a valid X-API-Key header or Authorization: Bearer <token> with X-Tenant-Id.',
        },
      });
      return null;
    }
    if (requiredScope && !ctx.scopes.includes(requiredScope)) {
      sendV1Envelope(res, {
        status: 403,
        tenantId: ctx.tenantId,
        error: {
          code: 'INSUFFICIENT_SCOPE',
          message: `Missing required scope '${requiredScope}'.`,
          details: { granted_scopes: ctx.scopes },
        },
      });
      return null;
    }
    return ctx;
  };

  // ---------------------------------------------------------------------------
  // 1. OpenAPI 3.1.0 Contract & Scalar Interactive API Reference
  // ---------------------------------------------------------------------------
  app.get('/api/v1/openapi.json', (_req, res) => {
    res.setHeader('X-API-Version', API_VERSION);
    res.json(buildOpenApiSpec());
  });

  let scalarHandlerPromise: Promise<express.RequestHandler> | null = null;
  app.use('/api/docs', (req, res, next) => {
    const loader =
      scalarHandlerPromise ??
      (scalarHandlerPromise = import('@scalar/express-api-reference').then(
        ({ Scalar }) =>
          Scalar({
            url: '/api/v1/openapi.json',
            pageTitle: 'SiftLake — API v1 Scalar Reference',
            theme: 'default',
          }) as unknown as express.RequestHandler,
      ));
    loader.then((handler) => handler(req, res, next)).catch(next);
  });

  // ---------------------------------------------------------------------------
  // 2. Authentication & Session Routes (Mono-tenant, Multi-user, SQLite WAL)
  // ---------------------------------------------------------------------------
  app.get('/api/auth/bootstrap-status', (_req, res) => {
    res.json({
      needsBootstrap: authStore.needsBootstrap(),
      demoLoginEnabled: authStore.isDemoLoginEnabled(),
      workspace: authStore.getWorkspaceInfo(),
      storageEngine: 'sqlite',
      apiVersion: API_VERSION,
    });
  });

  app.post('/api/auth/bootstrap', authRateLimiter, (req, res) => {
    if (!authStore.needsBootstrap()) {
      res.status(409).json({ error: 'Amministratore piattaforma gia configurato. Effettua il login.' });
      return;
    }
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const username = String(req.body?.username ?? '').trim().toLowerCase();
    const fullName = String(req.body?.fullName ?? '').trim();
    const password = String(req.body?.password ?? '');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Inserisci un indirizzo email valido.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'La password deve contenere almeno 8 caratteri.' });
      return;
    }
    const admin = authStore.createAdminAccount(username, email, fullName || 'Admin Piattaforma', password);
    tenantStore.ensureTenantSeeded(DEFAULT_WORKSPACE_ID);
    const { token } = authStore.createSessionForRequest(admin.id, req);
    setSessionCookie(req, res, token);
    authStore.recordAuditLog({
      actorId: admin.id,
      actorUsername: admin.username,
      actorRole: admin.roleCode,
      action: 'auth.bootstrap',
      resourceType: 'user',
      resourceId: admin.id,
      detail: { email: admin.email },
    });
    res.status(201).json({
      token,
      user: toPublicUser(admin),
      workspace: authStore.getWorkspaceInfo(),
    });
  });

  app.post('/api/auth/login', authRateLimiter, (req, res) => {
    const identifier = String(req.body?.username ?? req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!identifier || !password) {
      res.status(400).json({ error: 'Inserisci username/email e password.' });
      return;
    }
    if (authStore.needsBootstrap()) {
      res.status(409).json({
        error: 'Nessun utente registrato: usa i comandi rapidi demo oppure configura il primo Admin Piattaforma.',
      });
      return;
    }
    const user = authStore.authenticatePassword(identifier, password);
    if (!user) {
      authStore.recordAuditLog({
        actorId: 'anonymous',
        actorUsername: identifier.slice(0, 64),
        actorRole: 'anonymous',
        action: 'auth.login_failed',
        resourceType: 'session',
        resourceId: identifier.slice(0, 64),
        detail: { ip: extractClientIp(req) },
      });
      void webhookManager.dispatchEvent(DEFAULT_WORKSPACE_ID, 'security.auth_failed', {
        identifier: identifier.slice(0, 64),
        ip: extractClientIp(req),
      });
      res.status(401).json({ error: 'Username/email o password non validi.' });
      return;
    }
    tenantStore.ensureTenantSeeded(DEFAULT_WORKSPACE_ID);
    const { token } = authStore.createSessionForRequest(user.id, req);
    setSessionCookie(req, res, token);
    authStore.recordAuditLog({
      actorId: user.id,
      actorUsername: user.username,
      actorRole: user.roleCode,
      action: 'auth.login',
      resourceType: 'session',
      resourceId: user.id,
      detail: { email: user.email },
    });
    res.json({
      token,
      user: toPublicUser(user),
      workspace: authStore.getWorkspaceInfo(),
    });
  });

  app.post('/api/auth/demo-login', authRateLimiter, (req, res) => {
    if (!authStore.isDemoLoginEnabled()) {
      res.status(403).json({ error: 'Demo quick login is disabled in production mode.' });
      return;
    }
    const rawPersona = String(req.body?.persona ?? '');
    const persona =
      rawPersona === 'platform_admin' || rawPersona === 'super_admin'
        ? 'platform_admin'
        : rawPersona === 'user_admin'
          ? 'user_admin'
          : rawPersona === 'user'
            ? 'user'
            : null;
    if (!persona) {
      res.status(400).json({ error: "Persona non valida. Usa 'platform_admin', 'user_admin' oppure 'user'." });
      return;
    }
    const user = authStore.ensureDemoPersonaUser(persona);
    tenantStore.ensureTenantSeeded(DEFAULT_WORKSPACE_ID);
    const { token } = authStore.createSessionForRequest(user.id, req);
    setSessionCookie(req, res, token);
    authStore.recordAuditLog({
      actorId: user.id,
      actorUsername: user.username,
      actorRole: user.roleCode,
      action: 'auth.demo_login',
      resourceType: 'session',
      resourceId: user.id,
      detail: { persona },
    });
    res.json({
      token,
      user: toPublicUser(user),
      workspace: authStore.getWorkspaceInfo(),
    });
  });

  app.get('/api/auth/me', (req, res) => {
    const session = authStore.resolveSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Invalid or expired session' });
      return;
    }
    res.json({
      user: toPublicUser(session.user),
      workspace: authStore.getWorkspaceInfo(),
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const session = authStore.resolveSessionFromRequest(req);
    if (session) {
      authStore.revokeToken(session.token);
      authStore.recordAuditLog({
        actorId: session.user.id,
        actorUsername: session.user.username,
        actorRole: session.user.roleCode,
        action: 'auth.logout',
        resourceType: 'session',
        resourceId: session.user.id,
      });
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/sessions', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    const scopeAll = req.query.scope === 'all' && ctx.permissions.includes('roles:manage');
    const sessions = authStore.listActiveSessions(scopeAll ? null : ctx.user.id, ctx.sessionJti);
    res.json({ sessions, canViewAll: ctx.permissions.includes('roles:manage') });
  });

  app.delete('/api/auth/sessions/:jti', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    const canManageAll = ctx.permissions.includes('roles:manage');
    const ok = authStore.revokeSessionByJti(req.params.jti, ctx.user.id, canManageAll);
    if (!ok) {
      res.status(404).json({ error: 'Sessione non trovata o gia revocata.' });
      return;
    }
    auditFromCtx(ctx, 'session.revoked', 'session', req.params.jti);
    res.json({ ok: true });
  });

  app.post('/api/auth/sessions/revoke-others', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    const revokedCount = authStore.revokeOtherSessions(ctx.user.id, ctx.sessionJti);
    auditFromCtx(ctx, 'session.revoked_others', 'session', ctx.user.id, { revokedCount });
    res.json({ ok: true, revokedCount });
  });

  // ---------------------------------------------------------------------------
  // 3. Roles, Users & API Keys Administration (Mono-Tenant Multi-User RBAC)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/roles', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('roles:manage') && !ctx.permissions.includes('users:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per consultare i ruoli.' });
      return;
    }
    res.json({
      roles: authStore.listRoles(),
      availablePermissions: ALL_PERMISSIONS,
    });
  });

  app.post('/api/admin/roles', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Solo Admin Piattaforma puo creare nuovi ruoli.' });
      return;
    }
    const name = String(req.body?.name ?? '').trim();
    const code = String(req.body?.code ?? '').trim().toLowerCase();
    const description = String(req.body?.description ?? '').trim();
    const rawPerms = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
    const permissions = rawPerms.filter((p: unknown): p is PermissionCode =>
      ALL_PERMISSIONS.includes(p as PermissionCode),
    );
    if (!name || !code || !/^[a-z][a-z0-9_]{1,32}$/.test(code)) {
      res.status(400).json({ error: 'Nome e codice ruolo validi (es. data_analyst) sono obbligatori.' });
      return;
    }
    if (permissions.length === 0) {
      res.status(400).json({ error: 'Seleziona almeno un permesso per il ruolo.' });
      return;
    }
    try {
      const created = authStore.createRole({ code, name, description, permissions });
      auditFromCtx(ctx, 'role.created', 'role', created.id, { code: created.code, permissions: created.permissions });
      res.status(201).json({ role: created });
    } catch {
      res.status(409).json({ error: 'Esiste gia un ruolo con questo codice.' });
    }
  });

  app.put('/api/admin/roles/:roleId', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Solo Admin Piattaforma puo modificare i ruoli.' });
      return;
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : undefined;
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : undefined;
    const permissions = Array.isArray(req.body?.permissions)
      ? req.body.permissions.filter((p: unknown): p is PermissionCode => ALL_PERMISSIONS.includes(p as PermissionCode))
      : undefined;
    const updated = authStore.updateRole(req.params.roleId, { name, description, permissions });
    if (!updated) {
      res.status(404).json({ error: 'Ruolo non trovato.' });
      return;
    }
    auditFromCtx(ctx, 'role.updated', 'role', updated.id, { code: updated.code, permissions: updated.permissions });
    res.json({ role: updated });
  });

  app.delete('/api/admin/roles/:roleId', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Solo Admin Piattaforma puo eliminare i ruoli.' });
      return;
    }
    const result = authStore.deleteRole(req.params.roleId);
    if (!result.ok) {
      res.status(result.status).json({ error: result.reason });
      return;
    }
    auditFromCtx(ctx, 'role.deleted', 'role', req.params.roleId);
    res.json({ ok: true });
  });

  app.get('/api/admin/users', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('users:manage') && !ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per visualizzare gli utenti.' });
      return;
    }
    res.json({ users: authStore.listUsers().map(toPublicUser) });
  });

  app.post('/api/admin/users', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('users:manage')) {
      res.status(403).json({ error: 'Serve il ruolo Admin Piattaforma o Admin Utenti per creare utenti.' });
      return;
    }
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const username = String(req.body?.username ?? '').trim().toLowerCase();
    const fullName = String(req.body?.fullName ?? '').trim();
    const password = String(req.body?.password ?? '');
    const roleCode = String(req.body?.roleCode ?? 'operator').trim().toLowerCase();
    const active = req.body?.active !== false;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !fullName || password.length < 8) {
      res.status(400).json({ error: 'Email valida, nome completo e password (min 8 caratteri) sono obbligatori.' });
      return;
    }
    const roleObj = authStore.getRoleByCode(roleCode);
    if (!roleObj) {
      res.status(400).json({ error: `Ruolo '${roleCode}' non trovato.` });
      return;
    }
    const canAssignPlatformRole = ctx.permissions.includes('roles:manage');
    if (roleObj.permissions.includes('roles:manage') && !canAssignPlatformRole) {
      res.status(403).json({ error: 'Solo Admin Piattaforma puo assegnare ruoli con gestione piattaforma.' });
      return;
    }
    try {
      const user = authStore.createUser({ username, email, fullName, password, roleCode, active });
      auditFromCtx(ctx, 'user.created', 'user', user.id, { username: user.username, roleCode: user.roleCode });
      res.status(201).json({ user: toPublicUser(user) });
    } catch {
      res.status(409).json({ error: 'Esiste gia un utente registrato con questa email.' });
    }
  });

  app.put('/api/admin/users/:userId', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('users:manage')) {
      res.status(403).json({ error: 'Serve il ruolo Admin Piattaforma o Admin Utenti per modificare utenti.' });
      return;
    }
    const target = authStore.findUserById(req.params.userId);
    if (!target) {
      res.status(404).json({ error: 'Utente non trovato.' });
      return;
    }
    const isPlatformAdmin = ctx.permissions.includes('roles:manage');
    if (target.permissions.includes('roles:manage') && !isPlatformAdmin) {
      res.status(403).json({ error: 'Solo Admin Piattaforma puo modificare un account Admin Piattaforma.' });
      return;
    }
    const nextRoleCode = typeof req.body?.roleCode === 'string' ? req.body.roleCode.trim().toLowerCase() : undefined;
    if (nextRoleCode) {
      const nextRole = authStore.getRoleByCode(nextRoleCode);
      if (!nextRole) {
        res.status(400).json({ error: `Ruolo '${nextRoleCode}' non valido.` });
        return;
      }
      if (nextRole.permissions.includes('roles:manage') && !isPlatformAdmin) {
        res.status(403).json({ error: 'Solo Admin Piattaforma puo promuovere un utente a Admin Piattaforma.' });
        return;
      }
    }
    const nextPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    if (nextPassword && nextPassword.length < 8) {
      res.status(400).json({ error: 'La nuova password deve contenere almeno 8 caratteri.' });
      return;
    }
    if (target.id === ctx.user.id && req.body?.active === false) {
      res.status(400).json({ error: 'Non puoi disattivare il tuo stesso account.' });
      return;
    }
    try {
      const updated = authStore.updateUser(target.id, {
        username: typeof req.body?.username === 'string' ? req.body.username : undefined,
        email: typeof req.body?.email === 'string' ? req.body.email : undefined,
        fullName: typeof req.body?.fullName === 'string' ? req.body.fullName : undefined,
        roleCode: nextRoleCode,
        active: typeof req.body?.active === 'boolean' ? req.body.active : undefined,
        password: nextPassword || undefined,
      });
      auditFromCtx(ctx, 'user.updated', 'user', target.id, { roleCode: updated?.roleCode, active: updated?.active });
      res.json({ user: updated ? toPublicUser(updated) : null });
    } catch {
      res.status(409).json({ error: 'Email gia in uso da un altro utente.' });
    }
  });

  app.delete('/api/admin/users/:userId', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('users:manage')) {
      res.status(403).json({ error: 'Serve il ruolo Admin Piattaforma o Admin Utenti per eliminare utenti.' });
      return;
    }
    const target = authStore.findUserById(req.params.userId);
    if (!target) {
      res.status(404).json({ error: 'Utente non trovato.' });
      return;
    }
    if (target.id === ctx.user.id) {
      res.status(400).json({ error: 'Non puoi eliminare il tuo stesso account.' });
      return;
    }
    if (target.permissions.includes('roles:manage') && !ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Solo Admin Piattaforma puo eliminare un account Admin Piattaforma.' });
      return;
    }
    authStore.deleteUser(target.id);
    auditFromCtx(ctx, 'user.deleted', 'user', target.id, { username: target.username, email: target.email });
    res.json({ ok: true });
  });

  app.get('/api/admin/api-keys', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    const keys = authStore.listApiKeysForWorkspace().map(toPublicApiKey);
    res.json({ tenantId: DEFAULT_WORKSPACE_ID, apiKeys: keys });
  });

  app.post('/api/admin/api-keys', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('apikeys:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per generare nuove API Key.' });
      return;
    }
    const name = String(req.body?.name ?? '').trim();
    if (!name || name.length > 64) {
      res.status(400).json({ error: 'Nome API Key obbligatorio (max 64 caratteri).' });
      return;
    }
    const validScopes: ApiKeyScope[] = ['results:read', 'runs:read', 'quarantine:read', 'pipeline:trigger'];
    const rawScopes = Array.isArray(req.body?.scopes) ? req.body.scopes : ['results:read', 'runs:read'];
    const scopes = rawScopes.filter((s: unknown): s is ApiKeyScope => validScopes.includes(s as ApiKeyScope));
    const rawDays = req.body?.expiresInDays;
    const expiresInDays =
      rawDays !== null && rawDays !== undefined && rawDays !== '' && Number.isFinite(Number(rawDays)) && Number(rawDays) > 0
        ? Math.floor(Number(rawDays))
        : null;

    const rawTier = req.body?.rateLimitTier;
    let rateLimitTier: ApiKeyRateLimitTier = DEFAULT_API_KEY_TIER;
    if (rawTier !== undefined && rawTier !== null && rawTier !== '') {
      if (!isValidRateLimitTier(rawTier)) {
        res.status(400).json({ error: "Tier non valido. Usa 'starter', 'pro' oppure 'enterprise'." });
        return;
      }
      rateLimitTier = rawTier;
    }

    const tierPreset = API_KEY_TIER_PRESETS[rateLimitTier];
    const rawRpm = req.body?.rateLimitPerMin;
    let rateLimitPerMin: number = tierPreset.rateLimitPerMin;
    if (rawRpm !== undefined && rawRpm !== null && rawRpm !== '') {
      const parsed = Number(rawRpm);
      if (!Number.isInteger(parsed) || parsed < MIN_API_KEY_RATE_LIMIT || parsed > MAX_API_KEY_RATE_LIMIT) {
        res.status(400).json({
          error: `Rate limit non valido: inserisci un intero tra ${MIN_API_KEY_RATE_LIMIT} e ${MAX_API_KEY_RATE_LIMIT} req/min.`,
        });
        return;
      }
      rateLimitPerMin = parsed;
    }

    const rawDaily = req.body?.dailyQuota;
    let dailyQuota: number = tierPreset.dailyQuota;
    if (rawDaily !== undefined && rawDaily !== null && rawDaily !== '') {
      const parsedDaily = Number(rawDaily);
      if (!Number.isInteger(parsedDaily) || parsedDaily < MIN_API_KEY_DAILY_QUOTA || parsedDaily > MAX_API_KEY_DAILY_QUOTA) {
        res.status(400).json({
          error: `Quota giornaliera non valida: inserisci un intero tra ${MIN_API_KEY_DAILY_QUOTA} e ${MAX_API_KEY_DAILY_QUOTA}.`,
        });
        return;
      }
      dailyQuota = parsedDaily;
    }

    const { record, rawKey } = authStore.createApiKey(
      name,
      scopes,
      ctx.user.email,
      expiresInDays,
      rateLimitPerMin,
      rateLimitTier,
      dailyQuota,
    );
    auditFromCtx(ctx, 'apikey.created', 'api_key', record.id, {
      name: record.name,
      scopes: record.scopes,
      expiresAt: record.expiresAt,
      rateLimitTier: record.rateLimitTier,
      rateLimitPerMin: record.rateLimitPerMin,
      dailyQuota: record.dailyQuota,
    });
    res.status(201).json({
      apiKey: toPublicApiKey(record),
      plaintextKey: rawKey,
    });
  });

  app.patch('/api/admin/api-keys/:keyId', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('apikeys:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per configurare il rate limit delle API Key.' });
      return;
    }

    const patchOpts: {
      rateLimitTier?: ApiKeyRateLimitTier;
      rateLimitPerMin?: number;
      dailyQuota?: number;
    } = {};

    if (req.body?.rateLimitTier !== undefined) {
      if (!isValidRateLimitTier(req.body.rateLimitTier)) {
        res.status(400).json({ error: "Tier non valido. Usa 'starter', 'pro' oppure 'enterprise'." });
        return;
      }
      patchOpts.rateLimitTier = req.body.rateLimitTier;
    }

    if (req.body?.rateLimitPerMin !== undefined) {
      const parsed = Number(req.body.rateLimitPerMin);
      if (!Number.isInteger(parsed) || parsed < MIN_API_KEY_RATE_LIMIT || parsed > MAX_API_KEY_RATE_LIMIT) {
        res.status(400).json({
          error: `Rate limit non valido: inserisci un intero tra ${MIN_API_KEY_RATE_LIMIT} e ${MAX_API_KEY_RATE_LIMIT} req/min.`,
        });
        return;
      }
      patchOpts.rateLimitPerMin = parsed;
    }

    if (req.body?.dailyQuota !== undefined) {
      const parsedDaily = Number(req.body.dailyQuota);
      if (!Number.isInteger(parsedDaily) || parsedDaily < MIN_API_KEY_DAILY_QUOTA || parsedDaily > MAX_API_KEY_DAILY_QUOTA) {
        res.status(400).json({
          error: `Quota giornaliera non valida: inserisci un intero tra ${MIN_API_KEY_DAILY_QUOTA} e ${MAX_API_KEY_DAILY_QUOTA}.`,
        });
        return;
      }
      patchOpts.dailyQuota = parsedDaily;
    }

    if (
      patchOpts.rateLimitTier === undefined &&
      patchOpts.rateLimitPerMin === undefined &&
      patchOpts.dailyQuota === undefined
    ) {
      res.status(400).json({ error: 'Specifica almeno rateLimitTier, rateLimitPerMin o dailyQuota.' });
      return;
    }

    const updated = authStore.updateApiKeyRateLimit(req.params.keyId, patchOpts);
    if (!updated) {
      res.status(404).json({ error: 'API Key attiva non trovata.' });
      return;
    }

    auditFromCtx(ctx, 'apikey.rate_limit_updated', 'api_key', updated.id, {
      name: updated.name,
      rateLimitTier: updated.rateLimitTier,
      rateLimitPerMin: updated.rateLimitPerMin,
      dailyQuota: updated.dailyQuota,
    });
    res.json({ apiKey: toPublicApiKey(updated) });
  });

  app.post('/api/admin/api-keys/:keyId/rotate', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx || !ctx.user) return;
    if (!ctx.permissions.includes('apikeys:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per ruotare le API Key.' });
      return;
    }
    const rotated = authStore.rotateApiKey(req.params.keyId, ctx.user.email);
    if (!rotated) {
      res.status(404).json({ error: 'API Key attiva non trovata.' });
      return;
    }
    auditFromCtx(ctx, 'apikey.rotated', 'api_key', rotated.record.id, {
      replacedKeyId: rotated.oldKeyId,
      name: rotated.record.name,
    });
    res.status(201).json({
      oldKeyId: rotated.oldKeyId,
      apiKey: toPublicApiKey(rotated.record),
      plaintextKey: rotated.rawKey,
    });
  });

  app.delete('/api/admin/api-keys/:keyId', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('apikeys:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per revocare API Key.' });
      return;
    }
    const ok = authStore.revokeApiKey(req.params.keyId);
    if (!ok) {
      res.status(404).json({ error: 'API Key non trovata.' });
      return;
    }
    auditFromCtx(ctx, 'apikey.revoked', 'api_key', req.params.keyId);
    res.json({ ok: true });
  });

  app.get('/api/audit-logs', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage') && !ctx.permissions.includes('users:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per consultare il registro di audit.' });
      return;
    }
    const result = authStore.queryAuditLogs(ctx.tenantId, {
      page: req.query.page ? Number(req.query.page) : 1,
      pageSize: req.query.pageSize ? Number(req.query.pageSize) : 15,
      search: typeof req.query.search === 'string' ? req.query.search : '',
      action: typeof req.query.action === 'string' ? req.query.action : 'ALL',
    });
    res.json(result);
  });

  app.get('/api/audit-logs/verify', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage') && !ctx.permissions.includes('users:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per verificare la catena di audit.' });
      return;
    }
    const verification = authStore.verifyAuditLogChain(ctx.tenantId);
    res.json(verification);
  });

  app.get('/api/audit-logs/export', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage') && !ctx.permissions.includes('users:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per esportare il registro di audit.' });
      return;
    }
    const format = String(req.query.format ?? 'csv').toLowerCase() === 'json' ? 'json' : 'csv';
    const rows = authStore.exportAuditLogs(ctx.tenantId, {
      search: typeof req.query.search === 'string' ? req.query.search : '',
      action: typeof req.query.action === 'string' ? req.query.action : 'ALL',
    });
    const verification = authStore.verifyAuditLogChain(ctx.tenantId);
    const stamp = new Date().toISOString().slice(0, 10);

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="audit_log_${stamp}.json"`);
      res.json({ exportedAt: new Date().toISOString(), chainIntegrity: verification, total: rows.length, logs: rows });
      return;
    }

    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['id', 'created_at', 'actor_username', 'actor_role', 'action', 'resource_type', 'resource_id', 'entry_hash', 'prev_hash', 'detail_json'];
    const csvLines = [
      headers.join(','),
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
          .map(esc)
          .join(','),
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="audit_log_${stamp}.csv"`);
    res.send(csvLines.join('\n'));
  });

  // ---------------------------------------------------------------------------
  // 3a. Prometheus Metrics, SLO Summary & Signed Alert Webhooks
  // ---------------------------------------------------------------------------
  app.get('/metrics', (req, res) => {
    const publicAllowed = process.env.COLLECTOR_METRICS_PUBLIC === 'true';
    const ctx = authStore.resolveAuthContext(req, true);
    if (!publicAllowed && !ctx) {
      res.status(401).type('text/plain').send('Unauthorized: provide session cookie, Bearer token, or X-API-Key.\n');
      return;
    }
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.send(renderPrometheusMetrics(ctx?.tenantId ?? DEFAULT_WORKSPACE_ID));
  });

  app.get('/api/metrics/summary', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    res.json({
      observability: getObservabilitySummary(ctx.tenantId),
      auditIntegrity: authStore.verifyAuditLogChain(ctx.tenantId),
      storage: getStorageRuntimeStatus(),
      prometheusPath: '/metrics',
    });
  });

  app.get('/api/webhooks', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    res.json({
      webhooks: webhookManager.listWebhooks(ctx.tenantId),
      availableEvents: ALL_WEBHOOK_EVENTS,
    });
  });

  app.post('/api/webhooks', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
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
      const webhook = webhookManager.createWebhook(ctx.tenantId, { name, url, events, secret, enabled });
      auditFromCtx(ctx, 'webhook.created', 'webhook', webhook.id, { name: webhook.name, url: webhook.url, events: webhook.events });
      res.status(201).json({ webhook });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Configurazione webhook non valida.' });
    }
  });

  app.put('/api/webhooks/:id', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per modificare webhook.' });
      return;
    }
    try {
      const updated = webhookManager.updateWebhook(ctx.tenantId, req.params.id, {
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
      auditFromCtx(ctx, 'webhook.updated', 'webhook', updated.id, { name: updated.name, enabled: updated.enabled });
      res.json({ webhook: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Aggiornamento webhook non valido.' });
    }
  });

  app.delete('/api/webhooks/:id', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per eliminare webhook.' });
      return;
    }
    const ok = webhookManager.deleteWebhook(ctx.tenantId, req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Webhook non trovato.' });
      return;
    }
    auditFromCtx(ctx, 'webhook.deleted', 'webhook', req.params.id);
    res.json({ ok: true });
  });

  app.post('/api/webhooks/:id/test', async (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per testare webhook.' });
      return;
    }
    const wh = webhookManager.getWebhookById(ctx.tenantId, req.params.id);
    if (!wh) {
      res.status(404).json({ error: 'Webhook non trovato.' });
      return;
    }
    const delivery = await webhookManager.deliverSingle(ctx.tenantId, wh, 'webhook.test', {
      triggeredBy: ctx.user?.username ?? 'console',
      message: 'SiftLake webhook connectivity & HMAC signature test.',
    });
    auditFromCtx(ctx, 'webhook.tested', 'webhook', wh.id, { status: delivery.status, httpStatus: delivery.httpStatus });
    res.json({ delivery });
  });

  app.get('/api/webhooks/deliveries', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    const page = req.query.page ? Number(req.query.page) : 1;
    const pageSize = req.query.pageSize ? Number(req.query.pageSize) : 10;
    res.json(webhookManager.listDeliveries(ctx.tenantId, page, pageSize));
  });

  // ---------------------------------------------------------------------------
  // 3b. Real-Time SSE Stream, Cron Scheduler & Runtime Diagnostics
  // ---------------------------------------------------------------------------
  app.get('/api/events', (req, res) => {
    const ctx = authStore.resolveAuthContext(req, false);
    if (!ctx || !ctx.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }
    const clientId = crypto.randomUUID();
    eventBus.registerClient(clientId, ctx.tenantId, ctx.user.id, res);
    req.on('close', () => {
      eventBus.unregisterClient(clientId);
    });
  });

  app.get('/api/scheduler/status', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    res.json(scheduler.getStatus(ctx.tenantId));
  });

  app.post('/api/scheduler/toggle', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per gestire lo scheduler cron.' });
      return;
    }
    const current = scheduler.getStatus(ctx.tenantId);
    const nextEnabled = typeof req.body?.enabled === 'boolean' ? req.body.enabled : !current.enabled;
    const updated = scheduler.setEnabled(ctx.tenantId, nextEnabled);
    auditFromCtx(ctx, 'scheduler.toggled', 'scheduler', ctx.tenantId, { enabled: updated.enabled });
    res.json(updated);
  });

  app.get('/api/system/runtime', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    res.json({
      storage: getStorageRuntimeStatus(),
      scheduler: scheduler.getStatus(ctx.tenantId),
      sseClients: eventBus.getClientCount(ctx.tenantId),
    });
  });

  // ---------------------------------------------------------------------------
  // 3c. Scheduled Jobs (Cron, Regex File/Folder Matching & Multi-File Aggregation)
  // ---------------------------------------------------------------------------
  app.get('/api/jobs', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    res.json({
      jobs: jobManager.listJobs(ctx.tenantId),
      calendars: calendarManager.listCalendars(ctx.tenantId),
      scheduler: scheduler.getStatus(ctx.tenantId),
      sources: tenantStore.listSources(ctx.tenantId),
    });
  });

  app.post('/api/jobs/preview-match', async (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    const sourceId = String(req.body?.sourceId ?? '').trim();
    const stagedFiles = sourceId
      ? tenantStore.listVirtualFiles(ctx.tenantId).filter((f) => f.sourceId === sourceId)
      : tenantStore.listVirtualFiles(ctx.tenantId);

    const sourceRec = sourceId ? tenantStore.getSource(ctx.tenantId, sourceId) : null;
    const { config } = tenantStore.getConnections(ctx.tenantId);
    const remoteFiles = sourceRec
      ? await adapterRegistry.listRemoteFiles({
          connector: sourceRec.connector,
          basePath: String(req.body?.basePath ?? '/'),
          recursive: req.body?.recursive !== false,
          config,
          rootDir: ROOT_DIR,
        })
      : [];

    const preview = jobManager.evaluateMatches({
      rootDir: ROOT_DIR,
      stagedFiles,
      remoteFiles,
      basePath: String(req.body?.basePath ?? '/'),
      recursive: req.body?.recursive !== false,
      includeRegex: String(req.body?.includeRegex ?? ''),
      excludeRegex: String(req.body?.excludeRegex ?? ''),
      fileFormats: Array.isArray(req.body?.fileFormats) ? (req.body.fileFormats as UniversalFormat[]) : ALL_SOURCE_FORMATS,
      unpackArchives: Boolean(req.body?.unpackArchives),
    });
    res.json(preview);
  });

  app.post('/api/jobs', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per creare job schedulati.' });
      return;
    }
    try {
      const sourceId = String(req.body?.sourceId ?? '').trim();
      if (!tenantStore.getSource(ctx.tenantId, sourceId)) {
        res.status(404).json({ error: `Sorgente '${sourceId}' non trovata.` });
        return;
      }
      const created = jobManager.createJob(ctx.tenantId, {
        name: String(req.body?.name ?? ''),
        description: typeof req.body?.description === 'string' ? req.body.description : '',
        sourceId,
        cronExpression: String(req.body?.cronExpression ?? '0 */6 * * *'),
        scheduleConfig:
          req.body?.scheduleConfig && typeof req.body.scheduleConfig === 'object'
            ? (req.body.scheduleConfig as Partial<JobScheduleConfig>)
            : undefined,
        mode: (['latest', 'incremental', 'aggregate'].includes(req.body?.mode) ? req.body.mode : 'latest') as JobExtractionMode,
        basePath: typeof req.body?.basePath === 'string' ? req.body.basePath : '/',
        recursive: req.body?.recursive !== false,
        includeRegex: typeof req.body?.includeRegex === 'string' ? req.body.includeRegex : '',
        excludeRegex: typeof req.body?.excludeRegex === 'string' ? req.body.excludeRegex : '',
        fileFormats: Array.isArray(req.body?.fileFormats) ? (req.body.fileFormats as UniversalFormat[]) : ['csv'],
        parserOptions: req.body?.parserOptions && typeof req.body.parserOptions === 'object' ? (req.body.parserOptions as ParserOptions) : {},
        retryMax: req.body?.retryMax !== undefined ? Number(req.body.retryMax) : 3,
        timeoutSeconds: req.body?.timeoutSeconds !== undefined ? Number(req.body.timeoutSeconds) : 60,
        enabled: req.body?.enabled !== false,
      });
      auditFromCtx(ctx, 'job.created', 'job', created.id, {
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

  app.put('/api/jobs/:id', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per modificare job schedulati.' });
      return;
    }
    try {
      const updated = jobManager.updateJob(ctx.tenantId, req.params.id, {
        name: typeof req.body?.name === 'string' ? req.body.name : undefined,
        description: typeof req.body?.description === 'string' ? req.body.description : undefined,
        sourceId: typeof req.body?.sourceId === 'string' ? req.body.sourceId : undefined,
        cronExpression: typeof req.body?.cronExpression === 'string' ? req.body.cronExpression : undefined,
        scheduleConfig:
          req.body?.scheduleConfig && typeof req.body.scheduleConfig === 'object'
            ? (req.body.scheduleConfig as Partial<JobScheduleConfig>)
            : undefined,
        mode: ['latest', 'incremental', 'aggregate'].includes(req.body?.mode) ? (req.body.mode as JobExtractionMode) : undefined,
        basePath: typeof req.body?.basePath === 'string' ? req.body.basePath : undefined,
        recursive: typeof req.body?.recursive === 'boolean' ? req.body.recursive : undefined,
        includeRegex: typeof req.body?.includeRegex === 'string' ? req.body.includeRegex : undefined,
        excludeRegex: typeof req.body?.excludeRegex === 'string' ? req.body.excludeRegex : undefined,
        fileFormats: Array.isArray(req.body?.fileFormats) ? (req.body.fileFormats as UniversalFormat[]) : undefined,
        parserOptions: req.body?.parserOptions && typeof req.body.parserOptions === 'object' ? (req.body.parserOptions as ParserOptions) : undefined,
        retryMax: req.body?.retryMax !== undefined ? Number(req.body.retryMax) : undefined,
        timeoutSeconds: req.body?.timeoutSeconds !== undefined ? Number(req.body.timeoutSeconds) : undefined,
        enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Job non trovato.' });
        return;
      }
      auditFromCtx(ctx, 'job.updated', 'job', updated.id, { name: updated.name, enabled: updated.enabled });
      eventBus.publish(ctx.tenantId, 'scheduler:updated', { jobId: updated.id, action: 'updated' });
      res.json({ job: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Aggiornamento job non valido.' });
    }
  });

  app.delete('/api/jobs/:id', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per eliminare job schedulati.' });
      return;
    }
    const ok = jobManager.deleteJob(ctx.tenantId, req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Job non trovato.' });
      return;
    }
    auditFromCtx(ctx, 'job.deleted', 'job', req.params.id);
    eventBus.publish(ctx.tenantId, 'scheduler:updated', { jobId: req.params.id, action: 'deleted' });
    res.json({ ok: true });
  });

  app.post('/api/jobs/:id/run', async (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per eseguire questo job.' });
      return;
    }
    const job = jobManager.getJob(ctx.tenantId, req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Job non trovato.' });
      return;
    }
    try {
      const { execution, matchedCount } = await executeScheduledJob(tenantStore, ctx.tenantId, job);
      tenantStore.setLastExecutions(ctx.tenantId, [execution]);
      auditFromCtx(ctx, 'job.triggered', 'job', job.id, {
        sourceId: job.sourceId,
        mode: job.mode,
        matchedCount,
        runId: execution.runId,
        status: execution.status,
      });
      res.json({ execution, matchedCount, job: jobManager.getJob(ctx.tenantId, job.id) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Esecuzione job fallita.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 3d. Reusable Operational Calendars & Visual Schedule Preview
  // ---------------------------------------------------------------------------
  app.get('/api/calendars', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    res.json({ calendars: calendarManager.listCalendars(ctx.tenantId) });
  });

  app.post('/api/calendars', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per creare calendari operativi.' });
      return;
    }
    try {
      const created = calendarManager.createCalendar(ctx.tenantId, {
        name: String(req.body?.name ?? ''),
        description: typeof req.body?.description === 'string' ? req.body.description : '',
        kind: (['holidays', 'maintenance', 'business_hours', 'custom'].includes(req.body?.kind)
          ? req.body.kind
          : 'custom') as ScheduleCalendarKind,
        timezone: typeof req.body?.timezone === 'string' ? req.body.timezone : undefined,
        rules: Array.isArray(req.body?.rules) ? (req.body.rules as CalendarRule[]) : [],
      });
      auditFromCtx(ctx, 'calendar.created', 'calendar', created.id, {
        name: created.name,
        kind: created.kind,
        rulesCount: created.rules.length,
      });
      eventBus.publish(ctx.tenantId, 'scheduler:updated', { calendarId: created.id, action: 'calendar_created' });
      res.status(201).json({ calendar: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Configurazione calendario non valida.' });
    }
  });

  app.put('/api/calendars/:id', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per modificare calendari operativi.' });
      return;
    }
    try {
      const updated = calendarManager.updateCalendar(ctx.tenantId, req.params.id, {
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
      auditFromCtx(ctx, 'calendar.updated', 'calendar', updated.id, {
        name: updated.name,
        rulesCount: updated.rules.length,
      });
      eventBus.publish(ctx.tenantId, 'scheduler:updated', { calendarId: updated.id, action: 'calendar_updated' });
      res.json({ calendar: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Aggiornamento calendario non valido.' });
    }
  });

  app.delete('/api/calendars/:id', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per eliminare calendari operativi.' });
      return;
    }
    const result = calendarManager.deleteCalendar(ctx.tenantId, req.params.id);
    if (!result.deleted) {
      res.status(404).json({ error: 'Calendario non trovato.' });
      return;
    }
    auditFromCtx(ctx, 'calendar.deleted', 'calendar', req.params.id, { unlinkedJobs: result.unlinkedJobs });
    eventBus.publish(ctx.tenantId, 'scheduler:updated', { calendarId: req.params.id, action: 'calendar_deleted' });
    res.json({ ok: true, unlinkedJobs: result.unlinkedJobs });
  });

  app.post('/api/schedule/preview', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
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
      const calendars = calendarManager.getCalendarsByIds(ctx.tenantId, scheduleConfig.calendarIds);
      const evaluation = evaluateSchedule(resolvedCron, scheduleConfig, calendars, { fromDate: new Date(), count });
      res.json(evaluation);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Impossibile calcolare la preview della schedulazione.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Versioned Public REST APIs (/api/v1/*) with Standardized Envelopes
  // ---------------------------------------------------------------------------
  app.post('/api/v1/ingest/:sourceId', async (req, res) => {
    const ctx = requirePublicApiAuth(req, res, 'pipeline:trigger');
    if (!ctx) return;
    const { config } = tenantStore.getConnections(ctx.tenantId);
    if (!config.webhookPush.enabled) {
      sendV1Envelope(res, {
        status: 403,
        tenantId: ctx.tenantId,
        error: { code: 'WEBHOOK_PUSH_DISABLED', message: 'Inbound Webhook Push connector is disabled in tenant configuration.' },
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

    const src = tenantStore.getSource(ctx.tenantId, req.params.sourceId);
    if (!src) {
      sendV1Envelope(res, {
        status: 404,
        tenantId: ctx.tenantId,
        error: { code: 'SOURCE_NOT_FOUND', message: `Source '${req.params.sourceId}' not found.` },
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
      rawContent = body.encoding === 'base64' && !body.content.startsWith('base64:') ? `base64:${body.content}` : body.content;
    } else if (Array.isArray(body.records) || Array.isArray(body)) {
      rawContent = JSON.stringify(Array.isArray(body) ? body : body.records);
    } else {
      sendV1Envelope(res, {
        status: 400,
        tenantId: ctx.tenantId,
        error: { code: 'INVALID_PAYLOAD', message: 'Provide { content, filename?, format?, encoding? } or { records: [...] }.' },
      });
      return;
    }

    const maxBytes = Math.min(5, Math.max(1, config.webhookPush.maxPayloadMb || 5)) * 1024 * 1024;
    const sizeBytes = decodePayloadToBuffer(rawContent).length;
    if (sizeBytes === 0 || sizeBytes > maxBytes) {
      sendV1Envelope(res, {
        status: 400,
        tenantId: ctx.tenantId,
        error: { code: 'PAYLOAD_SIZE_ERROR', message: `Payload must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.` },
      });
      return;
    }

    const execution = await executeTenantPipelineRun(tenantStore, ctx.tenantId, src.id, {
      overridePayloads: [{ filename, format, content: rawContent, sizeBytes }],
      parserOptions: body.parserOptions && typeof body.parserOptions === 'object' ? (body.parserOptions as ParserOptions) : {},
      skipIdempotency: Boolean(body.force),
    });
    auditFromCtx(ctx, 'pipeline.webhook_push', 'source', src.id, {
      filename,
      format,
      sizeBytes,
      runId: execution.runId,
      status: execution.status,
    });
    sendV1Envelope(res, { status: 200, tenantId: ctx.tenantId, data: execution });
  });

  app.get('/api/v1/datasets', (req, res) => {
    const ctx = requirePublicApiAuth(req, res, 'results:read');
    if (!ctx) return;
    const schemas = contractManager.listSchemas(ctx.tenantId);
    sendV1Envelope(res, {
      tenantId: ctx.tenantId,
      data: schemas,
      meta: { total_items: schemas.length },
    });
  });

  app.get('/api/v1/datasets/:datasetId/records', (req, res) => {
    const ctx = requirePublicApiAuth(req, res, 'results:read');
    if (!ctx) return;
    const datasetId = String(req.params.datasetId ?? '').trim();
    const schema = contractManager.getSchema(ctx.tenantId, datasetId);
    if (!schema) {
      sendV1Envelope(res, {
        status: 404,
        tenantId: ctx.tenantId,
        error: { code: 'DATASET_NOT_FOUND', message: `Dataset schema '${datasetId}' not found.` },
      });
      return;
    }
    const page = req.query.page ? Number(req.query.page) : 1;
    const pageSize = req.query.page_size ? Number(req.query.page_size) : 25;
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const sortBy = typeof req.query.sort_by === 'string' ? req.query.sort_by : '';
    const sortDir = typeof req.query.sort_dir === 'string' ? req.query.sort_dir : 'desc';
    const result = contractManager.queryDatasetRecords(ctx.tenantId, datasetId, {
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

  app.get('/api/v1/datasets/:datasetId/records/:recordKey', (req, res) => {
    const ctx = requirePublicApiAuth(req, res, 'results:read');
    if (!ctx) return;
    const datasetId = String(req.params.datasetId ?? '').trim();
    const recordKey = String(req.params.recordKey ?? '').trim();
    const schema = contractManager.getSchema(ctx.tenantId, datasetId);
    if (!schema) {
      sendV1Envelope(res, {
        status: 404,
        tenantId: ctx.tenantId,
        error: { code: 'DATASET_NOT_FOUND', message: `Dataset schema '${datasetId}' not found.` },
      });
      return;
    }
    const record = contractManager.getDatasetRecord(ctx.tenantId, datasetId, recordKey);
    if (!record) {
      sendV1Envelope(res, {
        status: 404,
        tenantId: ctx.tenantId,
        error: { code: 'RECORD_NOT_FOUND', message: `Record '${recordKey}' not found in dataset '${datasetId}'.` },
      });
      return;
    }
    sendV1Envelope(res, { tenantId: ctx.tenantId, data: record });
  });

  app.get('/api/v1/datasets/:datasetId/export', (req, res) => {
    const ctx = requirePublicApiAuth(req, res, 'results:read');
    if (!ctx) return;
    const datasetId = String(req.params.datasetId ?? '').trim();
    const format = String(req.query.format ?? 'csv').toLowerCase() === 'json' ? 'json' : 'csv';
    const result = contractManager.queryDatasetRecords(ctx.tenantId, datasetId, {
      search: typeof req.query.search === 'string' ? req.query.search : '',
      exportAll: true,
    });
    if (!result.schema) {
      sendV1Envelope(res, {
        status: 404,
        tenantId: ctx.tenantId,
        error: { code: 'DATASET_NOT_FOUND', message: `Dataset schema '${datasetId}' not found.` },
      });
      return;
    }
    const safeSlug = sanitizeDownloadSlug(datasetId);
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}_${stamp}.json"`);
      res.json({ datasetId, schemaVersion: result.schema.version, total: result.total, records: result.items });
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

  app.get('/api/v1/health', (_req, res) => {
    const storage = getStorageRuntimeStatus();
    const sched = scheduler.getStatus(DEFAULT_WORKSPACE_ID);
    sendV1Envelope(res, {
      status: 200,
      tenantId: DEFAULT_WORKSPACE_ID,
      data: {
        status: 'ok',
        app_version: APP_VERSION,
        contract_version: API_VERSION,
        architecture: 'mono-tenant-multi-user',
        persistence: storage.activeEngine,
        storage,
        scheduler_enabled: sched.enabled,
        docs_url: '/api/docs',
        openapi_url: '/api/v1/openapi.json',
      },
    });
  });

  app.get('/api/v1/tenants', (req, res) => {
    const ctx = requirePublicApiAuth(req, res);
    if (!ctx) return;
    const ws = authStore.getWorkspaceInfo();
    sendV1Envelope(res, {
      tenantId: ctx.tenantId,
      data: [{ ...ws, role: ctx.roleCode }],
      meta: { total_items: 1 },
    });
  });

  app.get('/api/v1/runs', (req, res) => {
    const ctx = requirePublicApiAuth(req, res, 'runs:read');
    if (!ctx) return;
    let items = tenantStore.listRuns(ctx.tenantId);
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

  app.get('/api/v1/runs/:runId', (req, res) => {
    const ctx = requirePublicApiAuth(req, res, 'runs:read');
    if (!ctx) return;
    const run = tenantStore.listRuns(ctx.tenantId).find((r) => r.run_id === req.params.runId);
    if (!run) {
      sendV1Envelope(res, {
        status: 404,
        tenantId: ctx.tenantId,
        error: { code: 'RUN_NOT_FOUND', message: `Run '${req.params.runId}' not found.` },
      });
      return;
    }
    const rawObject = tenantStore.listRustFSObjects(ctx.tenantId).find((o) => o.run_id === run.run_id) ?? null;
    const quarantineCount = tenantStore.listQuarantineRows(ctx.tenantId).filter((q) => q.run_id === run.run_id).length;
    sendV1Envelope(res, {
      tenantId: ctx.tenantId,
      data: { run, raw_object: rawObject, quarantine_count: quarantineCount },
    });
  });

  app.post('/api/v1/runs/trigger', async (req, res) => {
    const ctx = requirePublicApiAuth(req, res, 'pipeline:trigger');
    if (!ctx) return;
    const target = String(req.body?.source_id ?? 'all').trim();
    const allSources = tenantStore.listSources(ctx.tenantId);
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
        error: { code: 'INVALID_SOURCE_ID', message: `Unsupported or disabled source_id '${target}'.` },
      });
      return;
    }
    const executions: DemoExecution[] = [];
    for (const src of sourcesToRun) {
      executions.push(await executeTenantPipelineRun(tenantStore, ctx.tenantId, src));
    }
    tenantStore.setLastExecutions(ctx.tenantId, executions);
    auditFromCtx(ctx, 'pipeline.triggered', 'pipeline', target, {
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

  app.get('/api/v1/quarantine', (req, res) => {
    const ctx = requirePublicApiAuth(req, res, 'quarantine:read');
    if (!ctx) return;
    let items = tenantStore.listQuarantineRows(ctx.tenantId);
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

  app.get('/api/v1/raw-objects', (req, res) => {
    const ctx = requirePublicApiAuth(req, res, 'runs:read');
    if (!ctx) return;
    let items = tenantStore.listRustFSObjects(ctx.tenantId).map((o) => ({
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
    const paged = paginateArray(items, req.query.page, req.query.page_size, { source_id: sourceId || null });
    sendV1Envelope(res, { tenantId: ctx.tenantId, data: paged.items, meta: paged.meta });
  });

  app.get('/api/v1/calendars', (req, res) => {
    const ctx = requirePublicApiAuth(req, res, 'runs:read');
    if (!ctx) return;
    const items = calendarManager.listCalendars(ctx.tenantId);
    const paged = paginateArray(items, req.query.page, req.query.page_size, {});
    sendV1Envelope(res, { tenantId: ctx.tenantId, data: paged.items, meta: paged.meta });
  });

  app.post('/api/v1/calendars', (req, res) => {
    const ctx = requirePublicApiAuth(req, res, 'pipeline:trigger');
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
      const created = calendarManager.createCalendar(ctx.tenantId, {
        name: String(req.body?.name ?? ''),
        description: typeof req.body?.description === 'string' ? req.body.description : '',
        kind: (['holidays', 'maintenance', 'business_hours', 'custom'].includes(req.body?.kind)
          ? req.body.kind
          : 'custom') as ScheduleCalendarKind,
        timezone: typeof req.body?.timezone === 'string' ? req.body.timezone : undefined,
        rules: Array.isArray(req.body?.rules) ? (req.body.rules as CalendarRule[]) : [],
      });
      auditFromCtx(ctx, 'calendar.created', 'calendar', created.id, { name: created.name, via: 'api_v1' });
      sendV1Envelope(res, { status: 201, tenantId: ctx.tenantId, data: created });
    } catch (err) {
      sendV1Envelope(res, {
        status: 400,
        tenantId: ctx.tenantId,
        error: { code: 'INVALID_CALENDAR', message: err instanceof Error ? err.message : 'Invalid calendar payload.' },
      });
    }
  });

  app.put('/api/v1/calendars/:id', (req, res) => {
    const ctx = requirePublicApiAuth(req, res, 'pipeline:trigger');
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
      const updated = calendarManager.updateCalendar(ctx.tenantId, req.params.id, {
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
      auditFromCtx(ctx, 'calendar.updated', 'calendar', updated.id, { name: updated.name, via: 'api_v1' });
      sendV1Envelope(res, { tenantId: ctx.tenantId, data: updated });
    } catch (err) {
      sendV1Envelope(res, {
        status: 400,
        tenantId: ctx.tenantId,
        error: { code: 'INVALID_CALENDAR', message: err instanceof Error ? err.message : 'Invalid calendar payload.' },
      });
    }
  });

  app.delete('/api/v1/calendars/:id', (req, res) => {
    const ctx = requirePublicApiAuth(req, res, 'pipeline:trigger');
    if (!ctx) return;
    if (ctx.user && !ctx.permissions.includes('connections:manage')) {
      sendV1Envelope(res, {
        status: 403,
        tenantId: ctx.tenantId,
        error: { code: 'FORBIDDEN', message: 'Missing connections:manage permission.' },
      });
      return;
    }
    const result = calendarManager.deleteCalendar(ctx.tenantId, req.params.id);
    if (!result.deleted) {
      sendV1Envelope(res, {
        status: 404,
        tenantId: ctx.tenantId,
        error: { code: 'NOT_FOUND', message: 'Calendar not found.' },
      });
      return;
    }
    auditFromCtx(ctx, 'calendar.deleted', 'calendar', req.params.id, { unlinkedJobs: result.unlinkedJobs, via: 'api_v1' });
    sendV1Envelope(res, { tenantId: ctx.tenantId, data: { deleted: true, unlinked_jobs: result.unlinkedJobs } });
  });

  app.post('/api/v1/schedule/preview', (req, res) => {
    const ctx = requirePublicApiAuth(req, res, 'runs:read');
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
      const calendars = calendarManager.getCalendarsByIds(ctx.tenantId, scheduleConfig.calendarIds);
      const evaluation = evaluateSchedule(resolvedCron, scheduleConfig, calendars, { fromDate: new Date(), count });
      sendV1Envelope(res, { tenantId: ctx.tenantId, data: evaluation });
    } catch (err) {
      sendV1Envelope(res, {
        status: 400,
        tenantId: ctx.tenantId,
        error: { code: 'INVALID_SCHEDULE', message: err instanceof Error ? err.message : 'Invalid schedule configuration.' },
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 5. Console Internal APIs (Authenticated & Strictly Tenant-Scoped)
  // ---------------------------------------------------------------------------
  app.get('/api/connections', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    const { config, updatedAt } = tenantStore.getConnectionsMasked(ctx.tenantId);
    res.json({ tenantId: ctx.tenantId, config, yamlPreview: buildSourcesYamlPreview(ctx.tenantId, config), updatedAt });
  });

  app.put('/api/connections', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per modificare le connessioni.' });
      return;
    }
    const { config: current } = tenantStore.getConnections(ctx.tenantId);
    const body = (req.body ?? {}) as Partial<ConnectionsConfigState>;
    const clampPort = (val: unknown, fb: number) => (Number.isInteger(Number(val)) && Number(val) >= 1 && Number(val) <= 65535 ? Number(val) : fb);
    const clampPos = (val: unknown, fb: number, max = 86400) => (Number.isInteger(Number(val)) && Number(val) >= 1 && Number(val) <= max ? Number(val) : fb);

    const next: ConnectionsConfigState = {
      postgres: {
        host: String(body.postgres?.host ?? current.postgres.host).trim() || 'localhost',
        port: clampPort(body.postgres?.port, current.postgres.port),
        database: String(body.postgres?.database ?? current.postgres.database).trim() || 'collector_db',
        username: String(body.postgres?.username ?? current.postgres.username).trim() || 'collector',
        password: String(body.postgres?.password ?? current.postgres.password),
        sslMode: body.postgres?.sslMode === 'require' || body.postgres?.sslMode === 'verify-full' ? body.postgres.sslMode : 'disable',
        lockTtlSeconds: clampPos(body.postgres?.lockTtlSeconds, current.postgres.lockTtlSeconds, 3600),
      },
      rustfs: {
        endpoint: String(body.rustfs?.endpoint ?? current.rustfs.endpoint).trim() || 'http://localhost:9000',
        region: String(body.rustfs?.region ?? current.rustfs.region).trim() || 'us-east-1',
        bucket: String(body.rustfs?.bucket ?? current.rustfs.bucket).trim() || 'collector-raw',
        accessKey: String(body.rustfs?.accessKey ?? current.rustfs.accessKey).trim(),
        secretKey: String(body.rustfs?.secretKey ?? current.rustfs.secretKey),
        forcePathStyle: typeof body.rustfs?.forcePathStyle === 'boolean' ? body.rustfs.forcePathStyle : current.rustfs.forcePathStyle,
      },
      sftp: {
        host: String(body.sftp?.host ?? current.sftp.host).trim() || 'localhost',
        port: clampPort(body.sftp?.port, current.sftp.port),
        username: String(body.sftp?.username ?? current.sftp.username).trim() || 'collector_sftp',
        authMethod: body.sftp?.authMethod === 'private_key' ? 'private_key' : 'password',
        password: String(body.sftp?.password ?? current.sftp.password),
        privateKeyPath: String(body.sftp?.privateKeyPath ?? current.sftp.privateKeyPath).trim(),
        knownHostsPath: String(body.sftp?.knownHostsPath ?? current.sftp.knownHostsPath).trim(),
        remotePath: String(body.sftp?.remotePath ?? current.sftp.remotePath).trim() || '/upload/listings_latest.csv',
        schedule: String(body.sftp?.schedule ?? current.sftp.schedule).trim() || '0 */6 * * *',
        timeoutSeconds: clampPos(body.sftp?.timeoutSeconds, current.sftp.timeoutSeconds, 300),
        maxRetries: clampPos(body.sftp?.maxRetries, current.sftp.maxRetries, 10),
      },
      httpGet: {
        url: String(body.httpGet?.url ?? current.httpGet.url).trim() || 'http://localhost:8088/api/v1/works',
        bearerToken: String(body.httpGet?.bearerToken ?? current.httpGet.bearerToken),
        useConditionalHeaders: typeof body.httpGet?.useConditionalHeaders === 'boolean' ? body.httpGet.useConditionalHeaders : current.httpGet.useConditionalHeaders,
        schedule: String(body.httpGet?.schedule ?? current.httpGet.schedule).trim() || '*/15 * * * *',
        timeoutSeconds: clampPos(body.httpGet?.timeoutSeconds, current.httpGet.timeoutSeconds, 300),
        maxRetries: clampPos(body.httpGet?.maxRetries, current.httpGet.maxRetries, 10),
      },
      localDir: {
        directory: String(body.localDir?.directory ?? current.localDir.directory).trim() || './tests/fixtures',
        filePattern: String(body.localDir?.filePattern ?? current.localDir.filePattern).trim() || 'sample_real_estate_dirty.csv',
        schedule: String(body.localDir?.schedule ?? current.localDir.schedule).trim() || '0 2 * * *',
        batchSize: clampPos(body.localDir?.batchSize, current.localDir.batchSize, 50000),
      },
      sqlQuery: {
        dialect:
          body.sqlQuery?.dialect && ['postgresql', 'mysql', 'mssql', 'oracle'].includes(body.sqlQuery.dialect)
            ? body.sqlQuery.dialect
            : current.sqlQuery.dialect,
        host: String(body.sqlQuery?.host ?? current.sqlQuery.host).trim() || 'erp-db.internal',
        port: clampPort(body.sqlQuery?.port, current.sqlQuery.port),
        database: String(body.sqlQuery?.database ?? current.sqlQuery.database).trim() || 'erp_production',
        username: String(body.sqlQuery?.username ?? current.sqlQuery.username).trim() || 'udc_readonly',
        password: String(body.sqlQuery?.password ?? current.sqlQuery.password),
        query: String(body.sqlQuery?.query ?? current.sqlQuery.query).trim() || current.sqlQuery.query,
        sslMode: body.sqlQuery?.sslMode === 'disable' ? 'disable' : 'require',
        timeoutSeconds: clampPos(body.sqlQuery?.timeoutSeconds, current.sqlQuery.timeoutSeconds ?? 15, 120),
      },
      s3Bucket: {
        endpoint: String(body.s3Bucket?.endpoint ?? current.s3Bucket.endpoint).trim() || 'https://s3.eu-west-1.amazonaws.com',
        region: String(body.s3Bucket?.region ?? current.s3Bucket.region).trim() || 'eu-west-1',
        bucket: String(body.s3Bucket?.bucket ?? current.s3Bucket.bucket).trim() || 'partner-inbound-feeds',
        prefix: String(body.s3Bucket?.prefix ?? current.s3Bucket.prefix).trim(),
        accessKey: String(body.s3Bucket?.accessKey ?? current.s3Bucket.accessKey).trim(),
        secretKey: String(body.s3Bucket?.secretKey ?? current.s3Bucket.secretKey),
        forcePathStyle: typeof body.s3Bucket?.forcePathStyle === 'boolean' ? body.s3Bucket.forcePathStyle : current.s3Bucket.forcePathStyle,
      },
      ftp: {
        host: String(body.ftp?.host ?? current.ftp.host).trim() || 'ftp.partner.internal',
        port: clampPort(body.ftp?.port, current.ftp.port),
        username: String(body.ftp?.username ?? current.ftp.username).trim() || 'ftp_reader',
        password: String(body.ftp?.password ?? current.ftp.password),
        tls: typeof body.ftp?.tls === 'boolean' ? body.ftp.tls : current.ftp.tls,
        remoteDir: String(body.ftp?.remoteDir ?? current.ftp.remoteDir).trim() || '/exports',
        timeoutSeconds: clampPos(body.ftp?.timeoutSeconds, current.ftp.timeoutSeconds ?? 8, 120),
      },
      webhookPush: {
        enabled: typeof body.webhookPush?.enabled === 'boolean' ? body.webhookPush.enabled : current.webhookPush.enabled,
        requireHmac: typeof body.webhookPush?.requireHmac === 'boolean' ? body.webhookPush.requireHmac : current.webhookPush.requireHmac,
        signingSecret: String(body.webhookPush?.signingSecret ?? current.webhookPush.signingSecret),
        maxPayloadMb: clampPos(body.webhookPush?.maxPayloadMb, current.webhookPush.maxPayloadMb, 50),
      },
      observability: {
        env: String(body.observability?.env ?? current.observability.env).trim() || 'local',
        lokiUrl: String(body.observability?.lokiUrl ?? current.observability.lokiUrl).trim() || 'http://loki:3100/loki/api/v1/push',
        alloyUrl: String(body.observability?.alloyUrl ?? current.observability.alloyUrl).trim() || 'http://localhost:12345',
        updateManifestUrl: String(body.observability?.updateManifestUrl ?? current.observability.updateManifestUrl).trim() || 'https://releases.example.internal/universal-data-collector/manifest.json',
      },
    };
    const saved = tenantStore.saveConnections(ctx.tenantId, next);
    auditFromCtx(ctx, 'connections.updated', 'connections', ctx.tenantId);
    res.json({ tenantId: ctx.tenantId, config: saved.config, yamlPreview: buildSourcesYamlPreview(ctx.tenantId, saved.config), updatedAt: saved.updatedAt });
  });

  app.post('/api/connections/reset', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per ripristinare le connessioni.' });
      return;
    }
    const saved = tenantStore.saveConnections(ctx.tenantId, createDefaultConnections(ctx.tenantId));
    auditFromCtx(ctx, 'connections.reset', 'connections', ctx.tenantId);
    res.json({ tenantId: ctx.tenantId, config: saved.config, yamlPreview: buildSourcesYamlPreview(ctx.tenantId, saved.config), updatedAt: saved.updatedAt });
  });

  app.post('/api/connections/test', async (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per testare le connessioni.' });
      return;
    }
    const service = String(req.body?.service ?? '') as RegistryServiceKey;
    const allowedServices: RegistryServiceKey[] = [
      'postgres',
      'rustfs',
      'sftp',
      'http_get',
      'local_dir',
      'sql_query',
      's3_bucket',
      'ftp',
      'webhook_push',
      'loki',
    ];
    if (!allowedServices.includes(service)) {
      res.status(400).json({ error: `Unknown service '${service}'` });
      return;
    }
    const { config } = tenantStore.getConnections(ctx.tenantId);
    const result = await adapterRegistry.testService(service, config, ROOT_DIR, ctx.tenantId);
    res.json(result);
  });

  // ---------------------------------------------------------------------------
  // 5b. Universal Schema Registry, Auto-Discovery & Declarative Column Mapping
  // ---------------------------------------------------------------------------
  app.get('/api/schemas', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    res.json({ schemas: contractManager.listSchemas(ctx.tenantId) });
  });

  app.post('/api/schemas/infer', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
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
        parserOptions: req.body?.parserOptions && typeof req.body.parserOptions === 'object' ? (req.body.parserOptions as ParserOptions) : {},
      });
      res.json({ inferred });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Auto-rilevamento schema fallito.' });
    }
  });

  app.post('/api/schemas', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per creare nuovi schemi.' });
      return;
    }
    const created = contractManager.createSchema(ctx.tenantId, {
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
    auditFromCtx(ctx, 'schema.created', 'schema', created.schema.id, {
      name: created.schema.name,
      fields: created.schema.fields.length,
      driftPolicy: created.schema.driftPolicy,
    });
    res.status(201).json({ schema: created.schema });
  });

  app.put('/api/schemas/:schemaId', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per modificare schemi.' });
      return;
    }
    const updated = contractManager.updateSchema(ctx.tenantId, req.params.schemaId, {
      name: typeof req.body?.name === 'string' ? req.body.name : undefined,
      description: typeof req.body?.description === 'string' ? req.body.description : undefined,
      primaryKey: Array.isArray(req.body?.primaryKey) ? (req.body.primaryKey as string[]) : undefined,
      fields: Array.isArray(req.body?.fields) ? (req.body.fields as SchemaFieldDef[]) : undefined,
      crossFieldRules: Array.isArray(req.body?.crossFieldRules) ? (req.body.crossFieldRules as CrossFieldRule[]) : undefined,
      driftPolicy: req.body?.driftPolicy as DriftPolicy | undefined,
      qualityGate: req.body?.qualityGate as Partial<QualityGateConfig> | undefined,
    });
    if (!updated.ok) {
      res.status(400).json({ error: updated.error });
      return;
    }
    auditFromCtx(ctx, 'schema.updated', 'schema', updated.schema.id, {
      version: updated.schema.version,
      driftPolicy: updated.schema.driftPolicy,
    });
    res.json({ schema: updated.schema });
  });

  app.delete('/api/schemas/:schemaId', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per eliminare schemi.' });
      return;
    }
    const deleted = contractManager.deleteSchema(ctx.tenantId, req.params.schemaId);
    if (!deleted.ok) {
      res.status(400).json({ error: deleted.error });
      return;
    }
    auditFromCtx(ctx, 'schema.deleted', 'schema', req.params.schemaId);
    res.json({ ok: true });
  });

  app.get('/api/sources/:sourceId/mapping', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    const src = tenantStore.getSource(ctx.tenantId, req.params.sourceId);
    if (!src) {
      res.status(404).json({ error: 'Sorgente non trovata.' });
      return;
    }
    const schema = contractManager.getSchema(ctx.tenantId, src.targetTable);
    const mappings = contractManager.getSourceMapping(ctx.tenantId, src.id);
    // Also detect headers from active virtual file for quick UI auto-populate
    const activeFile = tenantStore.listVirtualFiles(ctx.tenantId).find((f) => f.sourceId === src.id && f.active);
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
    res.json({ sourceId: src.id, targetTable: src.targetTable, schema, mappings, detectedSourceColumns });
  });

  app.put('/api/sources/:sourceId/mapping', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per salvare il mapping colonne.' });
      return;
    }
    const src = tenantStore.getSource(ctx.tenantId, req.params.sourceId);
    if (!src) {
      res.status(404).json({ error: 'Sorgente non trovata.' });
      return;
    }
    const rawMappings = Array.isArray(req.body?.mappings) ? (req.body.mappings as ColumnMappingRule[]) : [];
    const saved = contractManager.saveSourceMapping(ctx.tenantId, src.id, rawMappings);
    auditFromCtx(ctx, 'source.mapping_updated', 'source', src.id, { rulesCount: saved.length });
    res.json({ sourceId: src.id, mappings: saved });
  });

  // Milestone 1: Live Row-by-Row Mapping Preview
  app.post('/api/sources/:sourceId/mapping/preview', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    const src = tenantStore.getSource(ctx.tenantId, req.params.sourceId);
    if (!src) {
      res.status(404).json({ error: 'Sorgente non trovata.' });
      return;
    }
    const schema = contractManager.getSchema(ctx.tenantId, src.targetTable);
    if (!schema) {
      res.status(404).json({ error: `Schema target '${src.targetTable}' non trovato.` });
      return;
    }
    const mappings = Array.isArray(req.body?.mappings)
      ? (req.body.mappings as ColumnMappingRule[])
      : contractManager.getSourceMapping(ctx.tenantId, src.id);

    let sampleContent = typeof req.body?.sampleContent === 'string' ? req.body.sampleContent : '';
    let sampleFileName = typeof req.body?.sampleFileName === 'string' ? req.body.sampleFileName : `sample.${src.format}`;
    let sampleFormat = (typeof req.body?.sampleFormat === 'string' ? req.body.sampleFormat : inferFormatFromFilename(sampleFileName, src.format as UniversalFormat)) as UniversalFormat;

    if (!sampleContent) {
      const activeFile = tenantStore.listVirtualFiles(ctx.tenantId).find((f) => f.sourceId === src.id && f.active)
        ?? tenantStore.listVirtualFiles(ctx.tenantId).find((f) => f.sourceId === src.id);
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

  // Milestone 2: Schema Evolution (Versions, Structural Diff, Controlled Backfill) & Column Lineage
  app.get('/api/schemas/:schemaId/versions', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    const versions = contractManager.listSchemaVersions(ctx.tenantId, req.params.schemaId);
    res.json({ schemaId: req.params.schemaId, versions });
  });

  app.post('/api/schemas/:schemaId/diff', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    const fromVersion = Number(req.body?.fromVersion);
    const toVersion = Number(req.body?.toVersion);
    if (!Number.isInteger(fromVersion) || !Number.isInteger(toVersion)) {
      res.status(400).json({ error: 'Specifica fromVersion e toVersion interi validi.' });
      return;
    }
    const diff = contractManager.diffSchemaVersions(ctx.tenantId, req.params.schemaId, fromVersion, toVersion);
    if (!diff.ok) {
      res.status(404).json({ error: diff.error });
      return;
    }
    res.json({ diff: diff.diff });
  });

  app.post('/api/schemas/:schemaId/backfill', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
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
    const out = contractManager.backfillSchemaVersion(ctx.tenantId, req.params.schemaId, {
      dryRun,
      defaultValues,
      quarantineIncompatible,
    });
    if (!out.ok) {
      res.status(404).json({ error: out.error });
      return;
    }
    if (!dryRun) {
      auditFromCtx(ctx, 'schema.backfill_executed', 'schema', req.params.schemaId, {
        targetVersion: out.result.targetVersion,
        updatedCount: out.result.updatedCount,
        quarantinedCount: out.result.quarantinedCount,
      });
    }
    res.json({ backfill: out.result });
  });

  app.get('/api/lineage', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    const datasetId = typeof req.query.datasetId === 'string' ? req.query.datasetId.trim() : undefined;
    const fieldName = typeof req.query.fieldName === 'string' ? req.query.fieldName.trim() : undefined;
    const sourceId = typeof req.query.sourceId === 'string' ? req.query.sourceId.trim() : undefined;
    const edges = contractManager.queryColumnLineage(ctx.tenantId, { datasetId, fieldName, sourceId, limit: 120 });
    res.json({ edges });
  });

  // ---------------------------------------------------------------------------
  // Milestone 3: Enterprise Security — OIDC/SSO (Keycloak & Entra ID), KMS & Key Rotation, mTLS
  // ---------------------------------------------------------------------------
  const resolveOidcCallbackUrl = (req: Request): string => {
    const appUrl = process.env.APP_URL?.trim();
    if (appUrl && /^https?:\/\//i.test(appUrl)) {
      return `${appUrl.replace(/\/+$/, '')}/api/auth/oidc/callback`;
    }
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').split(',')[0].trim();
    return `${proto}://${host}/api/auth/oidc/callback`;
  };

  app.get('/api/auth/oidc/status', (req, res) => {
    const cfg = oidcBroker.getConfig(DEFAULT_WORKSPACE_ID);
    res.json({
      enabled: cfg.enabled && Boolean(cfg.issuerUrl) && Boolean(cfg.clientId),
      displayName: cfg.displayName,
      providerPreset: cfg.providerPreset,
      allowLocalFallback: cfg.allowLocalFallback,
      callbackUrl: resolveOidcCallbackUrl(req),
    });
  });

  app.get('/api/auth/oidc/authorize', async (req, res) => {
    const popupMode = String(req.query.popup ?? '1') !== '0';
    const customRedirect = typeof req.query.redirectUri === 'string' && /^https?:\/\//i.test(req.query.redirectUri)
      ? req.query.redirectUri
      : resolveOidcCallbackUrl(req);
    const out = await oidcBroker.buildAuthorizationUrl(DEFAULT_WORKSPACE_ID, customRedirect, popupMode);
    if (!out.ok) {
      res.status(400).json({ error: out.error });
      return;
    }
    res.json({ url: out.url, state: out.state, callbackUrl: customRedirect });
  });

  const handleOidcCallback = async (req: Request, res: Response) => {
    const code = String(req.query.code ?? '').trim();
    const state = String(req.query.state ?? '').trim();
    const errParam = String(req.query.error_description ?? req.query.error ?? '').trim();

    const renderPopupResult = (payload: Record<string, unknown>, isError: boolean) => {
      const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
      res.status(isError ? 401 : 200).type('html').send(`<!doctype html>
<html><head><meta charset="utf-8"><title>SSO Authentication</title></head>
<body style="font-family:system-ui,sans-serif;padding:24px;color:#0f172a;background:#f8fafc">
  <p>${isError ? 'Autenticazione SSO non riuscita.' : 'Autenticazione SSO completata. Chiusura finestra in corso...'}</p>
  <script>
    (function(){
      var data = ${safeJson};
      if (window.opener) {
        window.opener.postMessage(data, '*');
        window.close();
      } else if (!data.error) {
        window.location.href = '/';
      }
    })();
  </script>
</body></html>`);
    };

    if (errParam || !code || !state) {
      renderPopupResult({ type: 'UDC_OIDC_ERROR', error: errParam || 'Parametri code/state mancanti dal provider OIDC.' }, true);
      return;
    }

    const verified = await oidcBroker.exchangeCodeAndVerify(state, code);
    if (!verified.ok) {
      renderPopupResult({ type: 'UDC_OIDC_ERROR', error: verified.error }, true);
      return;
    }

    // JIT user provisioning or role sync from verified OIDC group mapping
    let user = authStore.findUserByEmail(verified.email);
    if (!user) {
      user = authStore.createUser({
        username: verified.username,
        email: verified.email,
        fullName: verified.fullName,
        password: crypto.randomBytes(24).toString('hex'),
        roleCode: verified.roleCode,
        active: true,
      });
    } else if (user.roleCode !== verified.roleCode) {
      const updated = authStore.updateUser(user.id, { roleCode: verified.roleCode, fullName: verified.fullName });
      if (updated) user = updated;
    }

    const session = authStore.createSessionForRequest(user.id, req);
    setSessionCookie(req, res, session.token);
    authStore.recordAuditLog({
      tenantId: verified.tenantId,
      actorId: user.id,
      actorUsername: user.username,
      actorRole: user.roleCode,
      action: 'auth.oidc_login',
      resourceType: 'session',
      resourceId: session.jti,
      detail: { email: verified.email, matchedGroup: verified.matchedGroup, roleCode: verified.roleCode },
    });

    if (req.headers.accept?.includes('application/json')) {
      res.json({ ok: true, token: session.token, user: toPublicUser(user), matchedGroup: verified.matchedGroup });
      return;
    }
    renderPopupResult(
      {
        type: 'UDC_OIDC_SUCCESS',
        token: session.token,
        user: toPublicUser(user),
        matchedGroup: verified.matchedGroup,
      },
      false,
    );
  };

  app.get(['/api/auth/oidc/callback', '/api/auth/oidc/callback/'], handleOidcCallback);

  app.get('/api/admin/security/oidc', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Richiesto permesso roles:manage per configurare SSO/OIDC.' });
      return;
    }
    res.json({
      config: oidcBroker.getPublicConfig(ctx.tenantId),
      callbackUrl: resolveOidcCallbackUrl(req),
    });
  });

  app.put('/api/admin/security/oidc', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Richiesto permesso roles:manage per salvare SSO/OIDC.' });
      return;
    }
    oidcBroker.saveConfig(ctx.tenantId, req.body ?? {});
    auditFromCtx(ctx, 'security.oidc_updated', 'oidc', ctx.tenantId, {
      enabled: Boolean(req.body?.enabled),
      providerPreset: req.body?.providerPreset,
      issuerUrl: req.body?.issuerUrl,
    });
    res.json({ config: oidcBroker.getPublicConfig(ctx.tenantId), callbackUrl: resolveOidcCallbackUrl(req) });
  });

  app.post('/api/admin/security/oidc/test', async (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti.' });
      return;
    }
    const issuerUrl = typeof req.body?.issuerUrl === 'string' && req.body.issuerUrl.trim()
      ? req.body.issuerUrl.trim()
      : oidcBroker.getConfig(ctx.tenantId).issuerUrl;
    const disc = await oidcBroker.fetchDiscovery(issuerUrl);
    if (!disc.ok) {
      res.json({ ok: false, reachable: false, latencyMs: disc.latencyMs, message: disc.error });
      return;
    }
    res.json({
      ok: true,
      reachable: true,
      latencyMs: disc.latencyMs,
      message: `Discovery OIDC verificata (${disc.doc.issuer}) · JWKS: ${disc.doc.jwks_uri}`,
      discovery: disc.doc,
    });
  });

  app.get('/api/admin/security/kms', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Richiesto permesso roles:manage per gestire KMS e chiavi.' });
      return;
    }
    res.json({ kms: enterpriseKms.getPublicConfig(ctx.tenantId) });
  });

  app.put('/api/admin/security/kms', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Richiesto permesso roles:manage per modificare KMS.' });
      return;
    }
    enterpriseKms.saveConfig(ctx.tenantId, req.body ?? {});
    auditFromCtx(ctx, 'security.kms_updated', 'kms', ctx.tenantId, { provider: req.body?.provider });
    res.json({ kms: enterpriseKms.getPublicConfig(ctx.tenantId) });
  });

  app.post('/api/admin/security/kms/test', async (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti.' });
      return;
    }
    const result = await enterpriseKms.testKmsProvider(ctx.tenantId);
    res.json({ result });
  });

  app.post('/api/admin/security/rotate-key', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Richiesto permesso roles:manage per ruotare la Master Key.' });
      return;
    }
    const report = enterpriseKms.rotateMasterKey(ctx.tenantId, ctx.user?.username ?? 'admin');
    auditFromCtx(ctx, 'security.master_key_rotated', 'kms', `v${report.newVersion}`, report as unknown as Record<string, unknown>);
    res.json({ report, kms: enterpriseKms.getPublicConfig(ctx.tenantId) });
  });

  app.get('/api/admin/security/mtls', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti.' });
      return;
    }
    res.json({ certificates: mtlsManager.listCertificates(ctx.tenantId) });
  });

  app.put('/api/admin/security/mtls/:serviceKey', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per caricare certificati mTLS.' });
      return;
    }
    const serviceKey = req.params.serviceKey as MtlsServiceKey;
    const saved = mtlsManager.upsertCertificate(ctx.tenantId, {
      serviceKey,
      label: typeof req.body?.label === 'string' ? req.body.label : undefined,
      certPem: String(req.body?.certPem ?? ''),
      keyPem: String(req.body?.keyPem ?? ''),
      caPem: typeof req.body?.caPem === 'string' ? req.body.caPem : '',
      enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : true,
    });
    if (!saved.ok) {
      res.status(400).json({ error: saved.error });
      return;
    }
    auditFromCtx(ctx, 'security.mtls_updated', 'mtls', serviceKey, {
      subject: saved.cert.subject,
      validTo: saved.cert.validTo,
      fingerprintSha256: saved.cert.fingerprintSha256,
    });
    res.json({ certificate: saved.cert, certificates: mtlsManager.listCertificates(ctx.tenantId) });
  });

  app.delete('/api/admin/security/mtls/:serviceKey', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti.' });
      return;
    }
    mtlsManager.deleteCertificate(ctx.tenantId, req.params.serviceKey as MtlsServiceKey);
    auditFromCtx(ctx, 'security.mtls_deleted', 'mtls', req.params.serviceKey);
    res.json({ ok: true, certificates: mtlsManager.listCertificates(ctx.tenantId) });
  });

  // ---------------------------------------------------------------------------
  // Milestone 4: NATS JetStream Worker Queue & DLQ
  // ---------------------------------------------------------------------------
  app.get('/api/admin/queue', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    res.json({
      config: natsQueue.getConfig(ctx.tenantId),
      metrics: natsQueue.getQueueMetrics(ctx.tenantId),
      jobs: natsQueue.listJobs(ctx.tenantId),
    });
  });

  app.put('/api/admin/queue/config', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per modificare NATS JetStream.' });
      return;
    }
    const config = natsQueue.saveConfig(ctx.tenantId, req.body ?? {});
    auditFromCtx(ctx, 'queue.config_updated', 'nats_jetstream', ctx.tenantId, {
      enabled: config.enabled,
      natsUrl: config.natsUrl,
      offloadThresholdMb: config.offloadThresholdMb,
    });
    res.json({ config });
  });

  app.post('/api/admin/queue/test', async (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per testare la coda worker.' });
      return;
    }
    const result = await natsQueue.testConnection(ctx.tenantId);
    res.json({ result });
  });

  app.post('/api/admin/queue/dispatch', async (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per accodare job ai worker.' });
      return;
    }
    const sourceId = String(req.body?.sourceId ?? '').trim();
    if (!sourceId) {
      res.status(400).json({ error: 'sourceId obbligatorio.' });
      return;
    }
    const payloadBytes = Math.max(0, Number(req.body?.payloadBytes ?? 0));
    const dispatched = await natsQueue.dispatchJob(ctx.tenantId, {
      sourceId,
      payloadBytes,
      payloadMeta: typeof req.body?.payloadMeta === 'object' && req.body.payloadMeta ? req.body.payloadMeta : {},
      actor: ctx.user?.username ?? 'operator',
    });
    auditFromCtx(ctx, 'queue.job_dispatched', 'worker_job', dispatched.job.jobId, {
      sourceId,
      dispatchedViaJetStream: dispatched.dispatchedViaJetStream,
      status: dispatched.job.status,
    });
    res.status(202).json(dispatched);
  });

  app.post('/api/admin/queue/:jobId/replay', async (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per eseguire il replay dalla DLQ.' });
      return;
    }
    const replayed = await natsQueue.replayDlqJob(ctx.tenantId, req.params.jobId, ctx.user?.username ?? 'operator');
    if (!replayed.ok) {
      res.status(404).json({ error: replayed.error });
      return;
    }
    auditFromCtx(ctx, 'queue.dlq_replayed', 'worker_job', req.params.jobId, {
      status: replayed.job.status,
      dispatchedViaJetStream: replayed.dispatchedViaJetStream,
    });
    res.json(replayed);
  });

  // ---------------------------------------------------------------------------
  // Milestone 5: Verified Encrypted Backups & Restore Verification
  // ---------------------------------------------------------------------------
  app.get('/api/admin/backups', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Richiesto permesso roles:manage per consultare i backup.' });
      return;
    }
    res.json({ snapshots: backupManager.listSnapshots(ctx.tenantId) });
  });

  app.post('/api/admin/backups/run', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Richiesto permesso roles:manage per eseguire un backup cifrato.' });
      return;
    }
    const rawTarget = String(req.body?.target ?? 'full');
    const target: BackupTarget =
      rawTarget === 'postgres' || rawTarget === 'rustfs' || rawTarget === 'sqlite_console' ? rawTarget : 'full';
    const snapshot = backupManager.createEncryptedBackup(ctx.tenantId, target, ctx.user?.username ?? 'admin');
    auditFromCtx(ctx, 'backup.created', 'backup', snapshot.id, {
      target,
      sizeBytes: snapshot.sizeBytes,
      checksumSha256: snapshot.checksumSha256,
      keyVersion: snapshot.keyVersion,
    });
    res.status(201).json({ snapshot, snapshots: backupManager.listSnapshots(ctx.tenantId) });
  });

  app.post('/api/admin/backups/:backupId/verify-restore', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('roles:manage')) {
      res.status(403).json({ error: 'Richiesto permesso roles:manage per verificare il restore.' });
      return;
    }
    const verified = backupManager.verifyBackupRestore(ctx.tenantId, req.params.backupId);
    if (!verified.ok) {
      res.status(422).json({ error: verified.error });
      return;
    }
    auditFromCtx(ctx, 'backup.restore_verified', 'backup', req.params.backupId, { detail: verified.detail });
    res.json({ snapshot: verified.snapshot, detail: verified.detail, snapshots: backupManager.listSnapshots(ctx.tenantId) });
  });

  // ---------------------------------------------------------------------------
  // 6. Enterprise ERP Operations: Dashboard, Config-Driven Sources, Datasets, Quarantine Remediation
  // ---------------------------------------------------------------------------
  app.get('/api/dashboard/summary', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    const summary = tenantStore.getDashboardSummary(ctx.tenantId);
    const recentAudit =
      ctx.permissions.includes('roles:manage') || ctx.permissions.includes('users:manage')
        ? authStore.listAuditLogs(ctx.tenantId, 8)
        : [];
    res.json({ ...summary, recentAudit });
  });

  app.get('/api/sources', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    res.json({
      sources: tenantStore.listSources(ctx.tenantId),
      files: tenantStore.listVirtualFiles(ctx.tenantId),
      runs: tenantStore.listRuns(ctx.tenantId),
      locks: tenantStore.listLocks(ctx.tenantId),
      rustfsObjects: tenantStore.listRustFSObjects(ctx.tenantId),
      logs: tenantStore.listLogs(ctx.tenantId),
    });
  });

  app.post('/api/sources', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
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
      res.status(400).json({ error: 'ID sorgente non valido (es. omi_milano_sftp, min 3 caratteri alfanumerici).' });
      return;
    }
    if (!name || name.length > 80) {
      res.status(400).json({ error: 'Nome sorgente obbligatorio (max 80 caratteri).' });
      return;
    }
    if (!ALL_CONNECTOR_TYPES.includes(connector)) {
      res.status(400).json({ error: `Connettore non supportato (${ALL_CONNECTOR_TYPES.join(', ')}).` });
      return;
    }
    if (!ALL_SOURCE_FORMATS.includes(format)) {
      res.status(400).json({ error: `Formato non supportato (${ALL_SOURCE_FORMATS.join(', ')}).` });
      return;
    }
    const targetSchema = contractManager.getSchema(ctx.tenantId, targetTable);
    if (!targetSchema) {
      res.status(400).json({ error: `Schema target '${targetTable}' non registrato nello Schema Registry.` });
      return;
    }
    if (tenantStore.getSource(ctx.tenantId, rawId)) {
      res.status(409).json({ error: `Esiste gia una sorgente con ID '${rawId}'.` });
      return;
    }

    const created = tenantStore.createSource(ctx.tenantId, {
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
    auditFromCtx(ctx, 'source.created', 'source', created.id, {
      name: created.name,
      connector: created.connector,
      targetTable: created.targetTable,
    });
    eventBus.publish(ctx.tenantId, 'source:changed', { action: 'created', sourceId: created.id });
    res.status(201).json({ source: created });
  });

  app.post('/api/sources/bulk', async (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    const action = String(req.body?.action ?? '').trim().toLowerCase();
    const rawIds: unknown[] = Array.isArray(req.body?.sourceIds) ? req.body.sourceIds : [];
    const sourceIds: string[] = Array.from(
      new Set<string>(
        rawIds
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim()),
      ),
    ).slice(0, 100);

    if (!['run', 'pause', 'resume', 'delete'].includes(action)) {
      res.status(400).json({ error: "Azione bulk non valida. Usa 'run', 'pause', 'resume' oppure 'delete'." });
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
        const src = tenantStore.getSource(ctx.tenantId, sid);
        if (src && src.enabled) {
          executions.push(await executeTenantPipelineRun(tenantStore, ctx.tenantId, src.id));
        }
      }
      if (executions.length > 0) {
        tenantStore.setLastExecutions(ctx.tenantId, executions);
      }
      auditFromCtx(ctx, 'source.bulk_run', 'source', 'bulk', {
        sourceIds,
        executed: executions.length,
        statuses: executions.map((e) => ({ sourceId: e.sourceId, status: e.status })),
      });
      res.json({ ok: true, action, affectedCount: executions.length, executions });
      return;
    }

    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per modificare o eliminare sorgenti in blocco.' });
      return;
    }

    let affectedCount = 0;
    for (const sid of sourceIds) {
      if (action === 'pause') {
        if (tenantStore.updateSource(ctx.tenantId, sid, { enabled: false })) affectedCount++;
      } else if (action === 'resume') {
        if (tenantStore.updateSource(ctx.tenantId, sid, { enabled: true })) affectedCount++;
      } else if (action === 'delete') {
        if (tenantStore.deleteSource(ctx.tenantId, sid)) affectedCount++;
      }
    }

    auditFromCtx(ctx, `source.bulk_${action}`, 'source', 'bulk', { sourceIds, affectedCount });
    eventBus.publish(ctx.tenantId, 'source:changed', { action: `bulk_${action}`, sourceIds, affectedCount });
    res.json({ ok: true, action, affectedCount });
  });

  app.put('/api/sources/:sourceId', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per modificare le sorgenti.' });
      return;
    }
    const existing = tenantStore.getSource(ctx.tenantId, req.params.sourceId);
    if (!existing) {
      res.status(404).json({ error: 'Sorgente non trovata.' });
      return;
    }
    const connector = req.body?.connector && ALL_CONNECTOR_TYPES.includes(req.body.connector)
      ? (req.body.connector as ConnectorType)
      : undefined;
    const format = req.body?.format && ALL_SOURCE_FORMATS.includes(req.body.format)
      ? (req.body.format as SourceFormat)
      : undefined;
    const rawTarget = typeof req.body?.targetTable === 'string' ? req.body.targetTable.trim() : undefined;
    const targetSchema = rawTarget ? contractManager.getSchema(ctx.tenantId, rawTarget) : null;
    if (rawTarget && !targetSchema) {
      res.status(400).json({ error: `Schema target '${rawTarget}' non registrato.` });
      return;
    }

    const updated = tenantStore.updateSource(ctx.tenantId, existing.id, {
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
    auditFromCtx(ctx, 'source.updated', 'source', existing.id, {
      enabled: updated?.enabled,
      schedule: updated?.schedule,
    });
    eventBus.publish(ctx.tenantId, 'source:changed', { action: 'updated', sourceId: existing.id });
    res.json({ source: updated });
  });

  app.delete('/api/sources/:sourceId', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per eliminare le sorgenti.' });
      return;
    }
    const ok = tenantStore.deleteSource(ctx.tenantId, req.params.sourceId);
    if (!ok) {
      res.status(404).json({ error: 'Sorgente non trovata.' });
      return;
    }
    auditFromCtx(ctx, 'source.deleted', 'source', req.params.sourceId);
    eventBus.publish(ctx.tenantId, 'source:changed', { action: 'deleted', sourceId: req.params.sourceId });
    res.json({ ok: true });
  });

  app.post('/api/sources/run-all', async (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per avviare le pipeline.' });
      return;
    }
    const enabledSources = tenantStore.listSources(ctx.tenantId).filter((s) => s.enabled);
    const executions: DemoExecution[] = [];
    for (const src of enabledSources) {
      executions.push(await executeTenantPipelineRun(tenantStore, ctx.tenantId, src.id));
    }
    tenantStore.setLastExecutions(ctx.tenantId, executions);
    auditFromCtx(ctx, 'pipeline.triggered', 'pipeline', 'all', {
      count: executions.length,
      statuses: executions.map((e) => ({ sourceId: e.sourceId, status: e.status })),
    });
    res.json({ executions });
  });

  app.post('/api/sources/:sourceId/run', async (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per avviare questa pipeline.' });
      return;
    }
    const src = tenantStore.getSource(ctx.tenantId, req.params.sourceId);
    if (!src) {
      res.status(404).json({ error: 'Sorgente non trovata.' });
      return;
    }
    if (!src.enabled) {
      res.status(400).json({ error: `La sorgente '${src.name}' e attualmente in pausa. Riattivala prima di eseguirla.` });
      return;
    }
    const execution = await executeTenantPipelineRun(tenantStore, ctx.tenantId, src.id);
    tenantStore.setLastExecutions(ctx.tenantId, [execution]);
    auditFromCtx(ctx, 'pipeline.triggered', 'source', src.id, {
      runId: execution.runId,
      status: execution.status,
    });
    res.json({ execution });
  });

  app.post('/api/sources/:sourceId/lock', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per gestire i lock.' });
      return;
    }
    const src = tenantStore.getSource(ctx.tenantId, req.params.sourceId);
    if (!src) {
      res.status(404).json({ error: 'Sorgente non trovata.' });
      return;
    }
    const acquire = req.body?.action !== 'release';
    tenantStore.setSimulatedLock(ctx.tenantId, src.id, acquire);
    auditFromCtx(ctx, 'source.lock_toggled', 'source', src.id, { action: acquire ? 'acquire' : 'release' });
    eventBus.publish(ctx.tenantId, 'source:changed', { action: 'lock_toggled', sourceId: src.id });
    res.json({ ok: true, locks: tenantStore.listLocks(ctx.tenantId) });
  });

  app.post('/api/sources/:sourceId/files', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('pipeline:run')) {
      res.status(403).json({ error: 'Permessi insufficienti per modificare i payload.' });
      return;
    }
    const src = tenantStore.getSource(ctx.tenantId, req.params.sourceId);
    if (!src) {
      res.status(404).json({ error: 'Sorgente non trovata.' });
      return;
    }
    const body = req.body ?? {};
    if (body.action === 'select' && typeof body.fileId === 'string') {
      if (!tenantStore.selectVirtualFile(ctx.tenantId, src.id, body.fileId)) {
        res.status(404).json({ error: 'File non trovato.' });
        return;
      }
      auditFromCtx(ctx, 'source.payload_updated', 'source', src.id, { action: 'select', fileId: body.fileId });
      eventBus.publish(ctx.tenantId, 'source:changed', { action: 'payload_selected', sourceId: src.id });
      res.json({ files: tenantStore.listVirtualFiles(ctx.tenantId).filter((f) => f.sourceId === src.id) });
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
    tenantStore.upsertVirtualFile(ctx.tenantId, src.id, filename, content, typeof body.fileId === 'string' ? body.fileId : undefined);
    auditFromCtx(ctx, 'source.payload_updated', 'source', src.id, { filename, bytes: Buffer.byteLength(content, 'utf8') });
    eventBus.publish(ctx.tenantId, 'source:changed', { action: 'payload_updated', sourceId: src.id });
    res.json({ files: tenantStore.listVirtualFiles(ctx.tenantId).filter((f) => f.sourceId === src.id) });
  });

  app.get('/api/datasets/:datasetId/records', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('results:read')) {
      res.status(403).json({ error: 'Permessi insufficienti per consultare i dataset.' });
      return;
    }
    const datasetId = String(req.params.datasetId ?? '').trim();
    const result = contractManager.queryDatasetRecords(ctx.tenantId, datasetId, {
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

  app.get('/api/datasets/:datasetId/export', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('results:read')) {
      res.status(403).json({ error: 'Permessi insufficienti per esportare i dataset.' });
      return;
    }
    const datasetId = String(req.params.datasetId ?? '').trim();
    const format = String(req.query.format ?? 'csv').toLowerCase() === 'json' ? 'json' : 'csv';
    const result = contractManager.queryDatasetRecords(ctx.tenantId, datasetId, {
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
      res.json({ datasetId, schemaVersion: result.schema.version, total: result.total, records: result.items });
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

  app.get('/api/quarantine', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('quarantine:read')) {
      res.status(403).json({ error: 'Permessi insufficienti per consultare la quarantena.' });
      return;
    }
    const result = tenantStore.queryQuarantineRows(ctx.tenantId, {
      page: req.query.page ? Number(req.query.page) : 1,
      pageSize: req.query.pageSize ? Number(req.query.pageSize) : 10,
      status: typeof req.query.status === 'string' ? req.query.status : 'ALL',
      search: typeof req.query.search === 'string' ? req.query.search : '',
      sourceId: typeof req.query.sourceId === 'string' ? req.query.sourceId : 'ALL',
    });
    res.json({
      ...result,
      sources: tenantStore.listSources(ctx.tenantId).map((s) => ({
        id: s.id,
        name: s.name,
        targetTable: s.targetTable,
      })),
    });
  });

  app.post('/api/quarantine/bulk-ignore', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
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
    const updatedCount = tenantStore.bulkIgnoreQuarantineRows(ctx.tenantId, ids, ctx.user.username, note);
    auditFromCtx(ctx, 'quarantine.bulk_ignored', 'quarantine', 'bulk', { ids, updatedCount, note });
    eventBus.publish(ctx.tenantId, 'quarantine:changed', { action: 'bulk_ignored', updatedCount });
    res.json({ ok: true, updatedCount });
  });

  app.post('/api/quarantine/:id/reprocess', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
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
    const qRow = tenantStore.getQuarantineRow(ctx.tenantId, rowId);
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

    const sourceRec = tenantStore.getSource(ctx.tenantId, qRow.source_id);
    const targetDatasetId = sourceRec?.targetTable ?? '';
    const schema = targetDatasetId ? contractManager.getSchema(ctx.tenantId, targetDatasetId) : null;
    if (!schema) {
      res.status(404).json({ error: `Schema target per sorgente '${qRow.source_id}' non trovato.` });
      return;
    }
    const mappings = contractManager.getSourceMapping(ctx.tenantId, qRow.source_id);
    const validation = contractManager.revalidateSingleRecord(schema, editedRecord as Record<string, unknown>, mappings);
    if (!validation.ok) {
      res.status(422).json({
        error: `${validation.code}: ${validation.detail}`,
        error_code: validation.code,
        error_detail: validation.detail,
      });
      return;
    }

    contractManager.upsertDatasetRecords(
      ctx.tenantId,
      schema.id,
      schema.version,
      qRow.source_id,
      qRow.run_id,
      [validation.record],
    );

    const updated = tenantStore.markQuarantineResolved(
      ctx.tenantId,
      rowId,
      ctx.user.username,
      note,
      editedRecord as Record<string, unknown>,
    );
    auditFromCtx(ctx, 'quarantine.reprocessed', 'quarantine', String(rowId), {
      sourceId: qRow.source_id,
      targetTable: schema.id,
      note,
    });
    eventBus.publish(ctx.tenantId, 'quarantine:changed', { action: 'reprocessed', id: rowId });
    res.json({ item: updated, targetTable: schema.id, normalized: validation.record.data });
  });

  app.post('/api/quarantine/:id/ignore', (req, res) => {
    const ctx = requireConsoleAuth(req, res);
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
    const updated = tenantStore.ignoreQuarantineRow(ctx.tenantId, rowId, ctx.user.username, note);
    if (!updated) {
      res.status(404).json({ error: 'Record di quarantena non trovato.' });
      return;
    }
    auditFromCtx(ctx, 'quarantine.ignored', 'quarantine', String(rowId), {
      sourceId: updated.source_id,
      note,
    });
    eventBus.publish(ctx.tenantId, 'quarantine:changed', { action: 'ignored', id: rowId });
    res.json({ item: updated });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', app_version: APP_VERSION });
  });

  const port =
    process.env.NODE_ENV === 'production'
      ? Number(process.env.CONSOLE_PORT || process.env.PORT || 3000)
      : 3000;

  let viteServerRef: { close: () => Promise<void> } | null = null;
  const httpServer = app.listen(port, '0.0.0.0', () => {
    console.log(`SiftLake Console & API v1 running on http://0.0.0.0:${port}`);
  });

  if (process.env.NODE_ENV !== 'production') {
    // Initialize Vite asynchronously so Express binds port 3000 immediately on cold boot.
    // Attach HMR to the existing HTTP server so no separate port (24678) can collide on restart.
    const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        },
        appType: 'spa',
      }),
    );
    vitePromise
      .then((vite) => {
        viteServerRef = vite;
      })
      .catch((err) => {
        console.error('Failed to initialize Vite dev middleware:', err);
      });
    app.use((req, res, next) => {
      vitePromise
        .then((vite) => {
          vite.middlewares(req, res, next);
        })
        .catch(next);
    });
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    scheduler.stop();
    const forceTimer = setTimeout(() => {
      closeConsoleDb();
      process.exit(0);
    }, 3000);
    if (typeof forceTimer.unref === 'function') {
      forceTimer.unref();
    }
    Promise.resolve()
      .then(() => viteServerRef?.close())
      .catch(() => {})
      .finally(() => {
        httpServer.close(() => {
          clearTimeout(forceTimer);
          closeConsoleDb();
          process.exit(0);
        });
      });
    console.log(`Received ${signal}, shutting down server cleanly...`);
  };

  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
