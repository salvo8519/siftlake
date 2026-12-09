import crypto from 'crypto';
import { adapterRegistry } from './adapters/registry.js';
import { contractManager } from './contracts.js';
import { tenantDataRepo } from './db/repositories/tenantDataRepo.js';
import { toIso } from './db/repositories/utils.js';
import { eventBus } from './eventBus.js';
import { type CollectorJobRecord, type JobExtractionMode, jobManager } from './jobs.js';
import {
  decodePayloadToBuffer,
  inferFormatFromFilename,
  type ParserOptions,
  parseUniversalPayload,
} from './parsers.js';
import type { ConnectorType, DemoExecution, DemoStage, SourceFormat, TenantDataStore } from './tenantStore.js';
import { type WebhookEventType, webhookManager } from './webhooks.js';

export interface PipelineRunOptions {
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

export async function executeTenantPipelineRun(
  store: TenantDataStore,
  tenantId: string,
  sourceId: string,
  rootDir: string,
  runOptions: PipelineRunOptions = {},
): Promise<DemoExecution> {
  await store.ensureTenantSeeded(tenantId);
  await contractManager.ensureDefaultSchemasSeeded(tenantId);
  const sourceRec = await store.getSource(tenantId, sourceId);
  if (!sourceRec) {
    throw new Error(`Source '${sourceId}' not found`);
  }
  const connector: ConnectorType = sourceRec.connector;
  const sourceFormat: SourceFormat = sourceRec.format;
  const targetTable: string = sourceRec.targetTable;
  const schema = await contractManager.getSchema(tenantId, targetTable);
  if (!schema) {
    throw new Error(`Schema '${targetTable}' non registrato nello Schema Registry.`);
  }
  const mappings = await contractManager.getSourceMapping(tenantId, sourceId);
  const { config } = await store.getConnections(tenantId);
  const runId = crypto.randomUUID();
  const startedDate = new Date();
  const startedAt = startedDate.toISOString();
  const stages: DemoStage[] = [];

  eventBus.publish(tenantId, 'pipeline:started', { runId, sourceId, startedAt });

  const pushLog = async (
    level: 'info' | 'warn' | 'error',
    component: 'go-collector' | 'rust-engine',
    msg: string,
    extra: Record<string, unknown> = {},
  ) => {
    const now = new Date();
    const ts = now.toISOString();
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
    await tenantDataRepo.insertLog(tenantId, {
      timestamp: now,
      level,
      component,
      sourceId,
      runId,
      msg,
      payload,
    });
  };

  // Stage 1: Lock Acquire on collector_locks
  const existingLock = await tenantDataRepo.getLock(tenantId, sourceId);

  const nowMs = Date.now();
  if (existingLock && existingLock.active && existingLock.expiresAt.getTime() > nowMs) {
    const expiresIso = toIso(existingLock.expiresAt);
    stages.push({
      stage: 'LOCK_ACQUIRE',
      label: '1. Lock Anti-Overlap',
      status: 'SKIPPED',
      durationMs: 2,
      detail: `Lock attivo detenuto da '${existingLock.lockedBy}' fino a ${expiresIso} (LOCK_CONTENTION).`,
    });
    await pushLog('warn', 'go-collector', 'skipping trigger because another run holds active lock', {
      error_code: 'LOCK_CONTENTION',
      locked_by: existingLock.lockedBy,
    });
    const finDate = new Date();
    const fin = finDate.toISOString();
    await tenantDataRepo.insertRun(tenantId, {
      runId,
      sourceId,
      payloadSha256: 'lock_contention',
      startedAt: startedDate,
      finishedAt: finDate,
      status: 'SKIPPED',
      rowsRead: 0,
      rowsValid: 0,
      rowsQuarantined: 0,
      errorSummary: `LOCK_CONTENTION: held by ${existingLock.lockedBy}`,
    });
    eventBus.publish(tenantId, 'pipeline:completed', {
      runId,
      sourceId,
      status: 'SKIPPED',
      rowsValid: 0,
      rowsQuarantined: 0,
    });
    return {
      runId,
      sourceId,
      status: 'SKIPPED',
      payloadSha256: 'lock_contention',
      rawObjectUri: null,
      stages,
      executedAt: fin,
    };
  }

  const ownerId = `collector-${tenantId.slice(-6)}:${runId.slice(0, 8)}`;
  const expiresDate = new Date(nowMs + config.postgres.lockTtlSeconds * 1000);
  await tenantDataRepo.upsertLock(tenantId, sourceId, ownerId, startedDate, expiresDate);

  stages.push({
    stage: 'LOCK_ACQUIRE',
    label: '1. Lock Anti-Overlap',
    status: 'OK',
    durationMs: 3,
    detail: `Lease acquisito su collector_locks (${tenantId}/${sourceId}, TTL ${config.postgres.lockTtlSeconds}s).`,
  });

  const releaseLock = async () => {
    await tenantDataRepo.releaseLock(tenantId, sourceId, ownerId);
  };

  // Stage 2: Real Hexagonal Connector Adapter Fetch
  const files = (await store.listVirtualFiles(tenantId)).filter((f) => f.sourceId === sourceId);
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
              : sourceRec?.endpointOrPath ||
                `${config.localDir.directory}/${activeFile?.filename ?? `${sourceId}.${sourceFormat}`}`;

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
      rootDir,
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
      await releaseLock();
      await pushLog('info', 'go-collector', 'source not modified (HTTP 304)', { connector, endpoint: endpointLabel });
      const finDate = new Date();
      const fin = finDate.toISOString();
      await tenantDataRepo.insertRun(tenantId, {
        runId,
        sourceId,
        payloadSha256: 'http_304_not_modified',
        startedAt: startedDate,
        finishedAt: finDate,
        status: 'SKIPPED',
        rowsRead: 0,
        rowsValid: 0,
        rowsQuarantined: 0,
        errorSummary: null,
      });
      eventBus.publish(tenantId, 'pipeline:completed', {
        runId,
        sourceId,
        status: 'SKIPPED',
        rowsValid: 0,
        rowsQuarantined: 0,
      });
      return {
        runId,
        sourceId,
        status: 'SKIPPED',
        payloadSha256: 'http_304_not_modified',
        rawObjectUri: null,
        stages,
        executedAt: fin,
      };
    }

    if (adapterRes.mode === 'error') {
      await releaseLock();
      stages.push({
        stage: 'FETCH_SOURCE',
        label: `2. Fetch Adapter (${connector.toUpperCase()})`,
        status: 'ERROR',
        durationMs: adapterRes.durationMs,
        detail: adapterRes.detail,
      });
      await pushLog('error', 'go-collector', 'adapter fetch blocked or failed', {
        error_code: 'FETCH_ERROR',
        connector,
        endpoint: endpointLabel,
        error: adapterRes.detail,
      });
      const finDate = new Date();
      const fin = finDate.toISOString();
      await tenantDataRepo.insertRun(tenantId, {
        runId,
        sourceId,
        payloadSha256: 'fetch_error',
        startedAt: startedDate,
        finishedAt: finDate,
        status: 'FAILED',
        rowsRead: 0,
        rowsValid: 0,
        rowsQuarantined: 0,
        errorSummary: adapterRes.detail,
      });
      eventBus.publish(tenantId, 'pipeline:completed', {
        runId,
        sourceId,
        status: 'FAILED',
        rowsValid: 0,
        rowsQuarantined: 0,
      });
      void webhookManager.dispatchEvent(tenantId, 'pipeline.failed', { runId, sourceId, reason: adapterRes.detail });
      return {
        runId,
        sourceId,
        status: 'FAILED',
        payloadSha256: 'fetch_error',
        rawObjectUri: null,
        stages,
        executedAt: fin,
      };
    }

    if (adapterRes.ok && typeof adapterRes.content === 'string') {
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
          await store.updateSourceHttpCache(
            tenantId,
            sourceId,
            adapterRes.etag ?? null,
            adapterRes.lastModified ?? null,
          );
        }
      }
    } else if (activeFile) {
      fetchStatus = 'WARN';
      payloadItems.push({
        filename: activeFile.filename,
        format: activeFile.format,
        content: activeFile.content,
        sizeBytes: activeFile.sizeBytes,
      });
      fetchDetail = `STAGED_FALLBACK (${activeFile.filename}, ${activeFile.sizeBytes} B) — sorgente remota non raggiungibile: ${adapterRes.detail}`;
    } else {
      await releaseLock();
      stages.push({
        stage: 'FETCH_SOURCE',
        label: `2. Fetch Adapter (${connector.toUpperCase()})`,
        status: 'ERROR',
        durationMs: adapterRes.durationMs,
        detail: adapterRes.detail,
      });
      await pushLog('error', 'go-collector', 'source fetch failed and no staged payload available', {
        error_code: 'FETCH_ERROR',
        connector,
        error: adapterRes.detail,
      });
      const finDate = new Date();
      const fin = finDate.toISOString();
      await tenantDataRepo.insertRun(tenantId, {
        runId,
        sourceId,
        payloadSha256: 'fetch_error',
        startedAt: startedDate,
        finishedAt: finDate,
        status: 'FAILED',
        rowsRead: 0,
        rowsValid: 0,
        rowsQuarantined: 0,
        errorSummary: adapterRes.detail,
      });
      eventBus.publish(tenantId, 'pipeline:completed', {
        runId,
        sourceId,
        status: 'FAILED',
        rowsValid: 0,
        rowsQuarantined: 0,
      });
      void webhookManager.dispatchEvent(tenantId, 'pipeline.failed', { runId, sourceId, reason: adapterRes.detail });
      return {
        runId,
        sourceId,
        status: 'FAILED',
        payloadSha256: 'fetch_error',
        rawObjectUri: null,
        stages,
        executedAt: fin,
      };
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
    payloadItems.length === 1
      ? payloadItems[0].filename
      : `${sourceId}_aggregate_${payloadItems.length}files.${payloadItems[0].format}`;
  const payloadSizeBytes = payloadItems.reduce((acc, p) => acc + p.sizeBytes, 0);
  const previewText = payloadItems
    .map((p) =>
      p.content.startsWith('base64:')
        ? `[binary ${p.format.toUpperCase()} · ${p.filename} · ${p.sizeBytes} B]`
        : p.content.slice(0, 600),
    )
    .join('\n---\n')
    .slice(0, 1500);

  await pushLog(fetchStatus === 'WARN' ? 'warn' : 'info', 'go-collector', 'source fetch completed', {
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
  const dup = runOptions.skipIdempotency ? false : await tenantDataRepo.hasProcessedPayload(tenantId, sourceId, sha256);

  if (dup) {
    stages.push({
      stage: 'IDEMPOTENCY_CHECK',
      label: '3. Verifica SHA-256',
      status: 'SKIPPED',
      durationMs: 2,
      detail: `Digest ${sha256.slice(0, 16)}... gia processato per ${tenantId}. Run saltata (SKIPPED).`,
    });
    await releaseLock();
    stages.push({
      stage: 'LOCK_RELEASE',
      label: '4. Rilascio Lock',
      status: 'OK',
      durationMs: 1,
      detail: `Lock su ${sourceId} rilasciato. Engine non invocato.`,
    });
    await pushLog('info', 'go-collector', 'run completed', {
      status: 'SKIPPED',
      reason: 'duplicate_payload_sha256',
      payload_sha256: sha256,
    });
    const finDate = new Date();
    const fin = finDate.toISOString();
    await tenantDataRepo.insertRun(tenantId, {
      runId,
      sourceId,
      payloadSha256: sha256,
      startedAt: startedDate,
      finishedAt: finDate,
      status: 'SKIPPED',
      rowsRead: 0,
      rowsValid: 0,
      rowsQuarantined: 0,
      errorSummary: null,
    });
    eventBus.publish(tenantId, 'pipeline:completed', {
      runId,
      sourceId,
      status: 'SKIPPED',
      rowsValid: 0,
      rowsQuarantined: 0,
    });
    return { runId, sourceId, status: 'SKIPPED', payloadSha256: sha256, rawObjectUri: null, stages, executedAt: fin };
  }

  stages.push({
    stage: 'IDEMPOTENCY_CHECK',
    label: '3. Verifica SHA-256',
    status: 'OK',
    durationMs: 2,
    detail: `Nuovo payload rilevato (SHA-256 ${sha256.slice(0, 16)}...).`,
  });

  // Stage 4: RustFS S3 Raw Archive
  const today = new Date().toISOString().slice(0, 10);
  const bucket = config.rustfs.bucket || 'collector-raw';
  const objectKey = `raw/${sourceId}/${today}/${runId}_${payloadFilename}`;
  const rawObjectUri = `s3://${bucket}/${objectKey}`;
  const uploadedDate = new Date();

  const rustfsRes = await adapterRegistry.archiveToRustFs({
    config: config.rustfs,
    bucket,
    key: objectKey,
    body: Buffer.concat(combinedRawChunks),
    sha256,
  });

  await tenantDataRepo.insertRustfsObject(tenantId, {
    uri: rawObjectUri,
    bucket,
    objectKey,
    sourceId,
    runId,
    filename: payloadFilename,
    sha256,
    sizeBytes: payloadSizeBytes,
    uploadedAt: uploadedDate,
    preview: previewText,
  });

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
  const parserQuarantine: Array<{
    rowIndex: number;
    errorCode: string;
    errorDetail: string;
    rawRecord: Record<string, unknown>;
  }> = [];
  const allParsedRecords: Array<{ rowIndex: number; fields: Record<string, unknown> }> = [];
  const processedFilesList: string[] = [];

  await pushLog('info', 'rust-engine', 'starting universal contract ingestion', {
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
      await pushLog('warn', 'rust-engine', 'parser error routed to quarantine', {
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
    await pushLog('warn', 'rust-engine', 'row routed to quarantine by contract', {
      schema: schema.id,
      row_index: q.rowIndex,
      error_code: q.errorCode,
      error_detail: q.errorDetail,
    });
  }

  if (contractRes.driftColumns.length > 0) {
    await pushLog('warn', 'rust-engine', 'schema drift columns detected', {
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

  // Stage 6: Persist to Universal dataset_records ONLY if Quality Gate passed
  const nowDate = new Date();
  const nowTs = nowDate.toISOString();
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

  await tenantDataRepo.insertRun(tenantId, {
    runId,
    sourceId,
    payloadSha256: sha256,
    startedAt: startedDate,
    finishedAt: nowDate,
    status: finalStatus,
    rowsRead,
    rowsValid,
    rowsQuarantined: totalQuarantined,
    errorSummary: errSummary,
  });

  let upsertedCount = 0;
  if (gatePassed && contractRes.validRecords.length > 0) {
    upsertedCount = await contractManager.upsertDatasetRecords(
      tenantId,
      schema.id,
      schema.version,
      sourceId,
      runId,
      contractRes.validRecords,
    );
    const detectedHeaders = Array.from(new Set(allParsedRecords.slice(0, 20).flatMap((r) => Object.keys(r.fields))));
    await contractManager.recordColumnLineage(tenantId, {
      sourceId,
      runId,
      sourceFile: processedFilesList[0] || payloadItems[0]?.filename || sourceId,
      schema,
      mappings,
      sampleCount: upsertedCount,
      detectedHeaders,
    });
  }

  await tenantDataRepo.insertQuarantineRows(
    tenantId,
    allQuarantine.map((q) => ({
      runId,
      sourceId,
      rowIndex: q.rowIndex,
      errorCode: q.errorCode,
      errorDetail: q.errorDetail,
      rawRecord: q.rawRecord,
      createdAt: nowDate,
    })),
  );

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
  await releaseLock();
  await pushLog(
    finalStatus === 'FAILED' ? 'error' : finalStatus === 'PARTIAL' ? 'warn' : 'info',
    'rust-engine',
    'ingestion finished',
    {
      status: finalStatus,
      dataset_id: schema.id,
      schema_version: schema.version,
      rows_read: rowsRead,
      rows_valid: rowsValid,
      rows_quarantined: totalQuarantined,
      rows_upserted: upsertedCount,
      gate_passed: gatePassed,
    },
  );
  await pushLog(
    finalStatus === 'FAILED' ? 'error' : finalStatus === 'PARTIAL' ? 'warn' : 'info',
    'go-collector',
    'run completed',
    {
      status: finalStatus,
      raw_object_uri: rawObjectUri,
      rows_read: rowsRead,
      rows_valid: rowsValid,
      rows_quarantined: totalQuarantined,
    },
  );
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
    finalStatus === 'FAILED'
      ? 'pipeline.failed'
      : finalStatus === 'PARTIAL'
        ? 'pipeline.partial'
        : 'pipeline.completed';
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

export async function executeScheduledJob(
  store: TenantDataStore,
  tenantId: string,
  job: CollectorJobRecord,
  rootDir: string,
): Promise<{ execution: DemoExecution; matchedCount: number }> {
  const [sourceRec, { config }, allVirtualFiles] = await Promise.all([
    store.getSource(tenantId, job.sourceId),
    store.getConnections(tenantId),
    store.listVirtualFiles(tenantId),
  ]);
  const stagedFiles = allVirtualFiles.filter((f) => f.sourceId === job.sourceId);

  const remoteFiles = sourceRec
    ? await adapterRegistry.listRemoteFiles({
        connector: sourceRec.connector,
        basePath: job.basePath,
        recursive: job.recursive,
        config,
        rootDir,
      })
    : [];

  const preview = jobManager.evaluateMatches({
    rootDir,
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
        rootDir,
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
        rootDir,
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

  const execution = await executeTenantPipelineRun(store, tenantId, job.sourceId, rootDir, {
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

  await jobManager.recordJobRunOutcome(tenantId, job.id, execution.status, selectedPayloads.length);
  return { execution, matchedCount: selectedPayloads.length };
}
