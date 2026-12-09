import { and, asc, count, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { getDb } from '../client.js';
import { withTenantTx } from '../rls.js';
import { datasetRecords, datasetSchemas, sourceMappings } from '../schema/contracts.js';
import { collectorLocks, collectorLogs, collectorRuns, quarantineRows, rustfsObjects } from '../schema/executions.js';
import { collectorSources, tenantConnections, tenantVirtualFiles } from '../schema/sources.js';
import { ensureUuid } from './utils.js';

export type TenantConnectionDbRow = typeof tenantConnections.$inferSelect;
export type TenantVirtualFileDbRow = typeof tenantVirtualFiles.$inferSelect;
export type CollectorSourceDbRow = typeof collectorSources.$inferSelect;
export type CollectorRunDbRow = typeof collectorRuns.$inferSelect;
export type CollectorLockDbRow = typeof collectorLocks.$inferSelect;
export type QuarantineRowDbRow = typeof quarantineRows.$inferSelect;
export type RustfsObjectDbRow = typeof rustfsObjects.$inferSelect;

export const tenantDataRepo = {
  // ---------------------------------------------------------------------------
  // Connections
  // ---------------------------------------------------------------------------
  async getConnection(tenantId: string): Promise<TenantConnectionDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx.select().from(tenantConnections).where(eq(tenantConnections.tenantId, tenantId));
      return row ?? null;
    });
  },

  async insertConnectionIfMissing(tenantId: string, config: Record<string, unknown>, now: Date): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      await tx
        .insert(tenantConnections)
        .values({
          tenantId,
          config,
          updatedAt: now,
        })
        .onConflictDoNothing();
    });
  },

  async saveConnectionAndSyncVirtualFile(
    tenantId: string,
    config: Record<string, unknown>,
    sftpRemotePath: string,
    now: Date,
  ): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      await tx
        .insert(tenantConnections)
        .values({
          tenantId,
          config,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: tenantConnections.tenantId,
          set: { config, updatedAt: now },
        });

      const [match] = await tx
        .select({ id: tenantVirtualFiles.id })
        .from(tenantVirtualFiles)
        .where(
          and(
            eq(tenantVirtualFiles.tenantId, tenantId),
            eq(tenantVirtualFiles.sourceId, 're_sftp_listings'),
            eq(tenantVirtualFiles.remotePath, sftpRemotePath),
          ),
        );

      if (match) {
        await tx
          .update(tenantVirtualFiles)
          .set({ active: sql`CASE WHEN ${tenantVirtualFiles.id} = ${match.id} THEN true ELSE false END` })
          .where(and(eq(tenantVirtualFiles.tenantId, tenantId), eq(tenantVirtualFiles.sourceId, 're_sftp_listings')));
      }
    });
  },

  // ---------------------------------------------------------------------------
  // Virtual Files
  // ---------------------------------------------------------------------------
  async countVirtualFiles(tenantId: string): Promise<number> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select({ cnt: count() })
        .from(tenantVirtualFiles)
        .where(eq(tenantVirtualFiles.tenantId, tenantId));
      return Number(row?.cnt ?? 0);
    });
  },

  async insertVirtualFilesIfMissing(
    tenantId: string,
    files: Array<{
      id: string;
      sourceId: string;
      connector: string;
      remotePath: string;
      filename: string;
      format: string;
      content: string;
      sizeBytes: number;
      updatedAt: Date;
      active: boolean;
    }>,
  ): Promise<void> {
    if (files.length === 0) return;
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      for (const f of files) {
        await tx
          .insert(tenantVirtualFiles)
          .values({
            id: f.id,
            tenantId,
            sourceId: f.sourceId,
            connector: f.connector,
            remotePath: f.remotePath,
            filename: f.filename,
            format: f.format,
            content: f.content,
            sizeBytes: f.sizeBytes,
            updatedAt: f.updatedAt,
            active: f.active,
          })
          .onConflictDoNothing();
      }
    });
  },

  async listVirtualFiles(tenantId: string): Promise<TenantVirtualFileDbRow[]> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) =>
      tx
        .select()
        .from(tenantVirtualFiles)
        .where(eq(tenantVirtualFiles.tenantId, tenantId))
        .orderBy(asc(tenantVirtualFiles.sourceId), asc(tenantVirtualFiles.id)),
    );
  },

  async selectVirtualFile(tenantId: string, sourceId: string, fileId: string): Promise<{ remotePath: string } | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [target] = await tx
        .select({ remotePath: tenantVirtualFiles.remotePath })
        .from(tenantVirtualFiles)
        .where(
          and(
            eq(tenantVirtualFiles.tenantId, tenantId),
            eq(tenantVirtualFiles.sourceId, sourceId),
            eq(tenantVirtualFiles.id, fileId),
          ),
        );
      if (!target) return null;

      await tx
        .update(tenantVirtualFiles)
        .set({ active: sql`CASE WHEN ${tenantVirtualFiles.id} = ${fileId} THEN true ELSE false END` })
        .where(and(eq(tenantVirtualFiles.tenantId, tenantId), eq(tenantVirtualFiles.sourceId, sourceId)));

      return target;
    });
  },

  async upsertVirtualFileAndActivate(
    tenantId: string,
    params: {
      sourceId: string;
      connector: string;
      remotePath: string;
      filename: string;
      format: string;
      content: string;
      sizeBytes: number;
      now: Date;
      fileId?: string;
      fallbackId: string;
    },
  ): Promise<string> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const matchCond = params.fileId
        ? or(eq(tenantVirtualFiles.id, params.fileId), eq(tenantVirtualFiles.filename, params.filename))
        : eq(tenantVirtualFiles.filename, params.filename);

      const [existing] = await tx
        .select({ id: tenantVirtualFiles.id })
        .from(tenantVirtualFiles)
        .where(
          and(eq(tenantVirtualFiles.tenantId, tenantId), eq(tenantVirtualFiles.sourceId, params.sourceId), matchCond),
        );

      const activeId = existing?.id ?? params.fallbackId;

      await tx
        .insert(tenantVirtualFiles)
        .values({
          id: activeId,
          tenantId,
          sourceId: params.sourceId,
          connector: params.connector,
          remotePath: params.remotePath,
          filename: params.filename,
          format: params.format,
          content: params.content,
          sizeBytes: params.sizeBytes,
          updatedAt: params.now,
          active: true,
        })
        .onConflictDoUpdate({
          target: [tenantVirtualFiles.tenantId, tenantVirtualFiles.id],
          set: {
            sourceId: params.sourceId,
            connector: params.connector,
            remotePath: params.remotePath,
            filename: params.filename,
            format: params.format,
            content: params.content,
            sizeBytes: params.sizeBytes,
            updatedAt: params.now,
            active: true,
          },
        });

      await tx
        .update(tenantVirtualFiles)
        .set({ active: sql`CASE WHEN ${tenantVirtualFiles.id} = ${activeId} THEN true ELSE false END` })
        .where(and(eq(tenantVirtualFiles.tenantId, tenantId), eq(tenantVirtualFiles.sourceId, params.sourceId)));

      return activeId;
    });
  },

  // ---------------------------------------------------------------------------
  // Collector Sources
  // ---------------------------------------------------------------------------
  async listSources(tenantId: string): Promise<CollectorSourceDbRow[]> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) =>
      tx
        .select()
        .from(collectorSources)
        .where(eq(collectorSources.tenantId, tenantId))
        .orderBy(asc(collectorSources.createdAt), asc(collectorSources.id)),
    );
  },

  async getSource(tenantId: string, sourceId: string): Promise<CollectorSourceDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(collectorSources)
        .where(and(eq(collectorSources.tenantId, tenantId), eq(collectorSources.id, sourceId)));
      return row ?? null;
    });
  },

  async insertSource(
    tenantId: string,
    record: {
      id: string;
      name: string;
      description: string;
      connector: string;
      format: string;
      schedule: string;
      endpointOrPath: string;
      targetTable: string;
      conflictKey: string;
      batchSize: number;
      enabled: boolean;
      now: Date;
    },
  ): Promise<CollectorSourceDbRow> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .insert(collectorSources)
        .values({
          id: record.id,
          tenantId,
          name: record.name,
          description: record.description,
          connector: record.connector,
          format: record.format,
          schedule: record.schedule,
          endpointOrPath: record.endpointOrPath,
          targetTable: record.targetTable,
          conflictKey: record.conflictKey,
          batchSize: record.batchSize,
          enabled: record.enabled,
          createdAt: record.now,
          updatedAt: record.now,
        })
        .returning();
      return row;
    });
  },

  async updateSource(
    tenantId: string,
    sourceId: string,
    patch: {
      name: string;
      description: string;
      connector: string;
      format: string;
      schedule: string;
      endpointOrPath: string;
      targetTable: string;
      conflictKey: string;
      batchSize: number;
      enabled: boolean;
      now: Date;
    },
  ): Promise<CollectorSourceDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .update(collectorSources)
        .set({
          name: patch.name,
          description: patch.description,
          connector: patch.connector,
          format: patch.format,
          schedule: patch.schedule,
          endpointOrPath: patch.endpointOrPath,
          targetTable: patch.targetTable,
          conflictKey: patch.conflictKey,
          batchSize: patch.batchSize,
          enabled: patch.enabled,
          updatedAt: patch.now,
        })
        .where(and(eq(collectorSources.tenantId, tenantId), eq(collectorSources.id, sourceId)))
        .returning();
      return row ?? null;
    });
  },

  async updateSourceHttpCache(
    tenantId: string,
    sourceId: string,
    etag: string | null,
    lastModified: string | null,
    now: Date,
  ): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      await tx
        .update(collectorSources)
        .set({
          httpEtag: etag,
          httpLastModified: lastModified,
          updatedAt: now,
        })
        .where(and(eq(collectorSources.tenantId, tenantId), eq(collectorSources.id, sourceId)));
    });
  },

  async deleteSourceCascade(tenantId: string, sourceId: string): Promise<boolean> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      await tx
        .delete(tenantVirtualFiles)
        .where(and(eq(tenantVirtualFiles.tenantId, tenantId), eq(tenantVirtualFiles.sourceId, sourceId)));
      await tx
        .delete(collectorLocks)
        .where(and(eq(collectorLocks.tenantId, tenantId), eq(collectorLocks.sourceId, sourceId)));
      await tx
        .delete(sourceMappings)
        .where(and(eq(sourceMappings.tenantId, tenantId), eq(sourceMappings.sourceId, sourceId)));
      const deleted = await tx
        .delete(collectorSources)
        .where(and(eq(collectorSources.tenantId, tenantId), eq(collectorSources.id, sourceId)))
        .returning({ id: collectorSources.id });
      return deleted.length > 0;
    });
  },

  // ---------------------------------------------------------------------------
  // Locks
  // ---------------------------------------------------------------------------
  async getLock(tenantId: string, sourceId: string): Promise<CollectorLockDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(collectorLocks)
        .where(and(eq(collectorLocks.tenantId, tenantId), eq(collectorLocks.sourceId, sourceId)));
      return row ?? null;
    });
  },

  async upsertLock(
    tenantId: string,
    sourceId: string,
    lockedBy: string,
    acquiredAt: Date,
    expiresAt: Date,
  ): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      await tx
        .insert(collectorLocks)
        .values({
          tenantId,
          sourceId,
          lockedBy,
          acquiredAt,
          expiresAt,
          active: true,
        })
        .onConflictDoUpdate({
          target: [collectorLocks.tenantId, collectorLocks.sourceId],
          set: {
            lockedBy,
            acquiredAt,
            expiresAt,
            active: true,
          },
        });
    });
  },

  async releaseLock(tenantId: string, sourceId: string, ownerId?: string): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      const conditions = [eq(collectorLocks.tenantId, tenantId), eq(collectorLocks.sourceId, sourceId)];
      if (ownerId) conditions.push(eq(collectorLocks.lockedBy, ownerId));
      await tx
        .update(collectorLocks)
        .set({ active: false })
        .where(and(...conditions));
    });
  },

  async listLocks(tenantId: string): Promise<CollectorLockDbRow[]> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) =>
      tx
        .select()
        .from(collectorLocks)
        .where(eq(collectorLocks.tenantId, tenantId))
        .orderBy(asc(collectorLocks.sourceId)),
    );
  },

  // ---------------------------------------------------------------------------
  // Runs, Logs, RustFS Objects
  // ---------------------------------------------------------------------------
  async hasProcessedPayload(tenantId: string, sourceId: string, payloadSha256: string): Promise<boolean> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select({ runId: collectorRuns.runId })
        .from(collectorRuns)
        .where(
          and(
            eq(collectorRuns.tenantId, tenantId),
            eq(collectorRuns.sourceId, sourceId),
            eq(collectorRuns.payloadSha256, payloadSha256),
            inArray(collectorRuns.status, ['SUCCESS', 'PARTIAL']),
          ),
        )
        .limit(1);
      return Boolean(row);
    });
  },

  async insertRun(
    tenantId: string,
    run: {
      runId: string;
      sourceId: string;
      payloadSha256: string;
      startedAt: Date;
      finishedAt: Date;
      status: string;
      rowsRead: number;
      rowsValid: number;
      rowsQuarantined: number;
      errorSummary: string | null;
    },
  ): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      await tx.insert(collectorRuns).values({
        runId: ensureUuid(run.runId),
        tenantId,
        sourceId: run.sourceId,
        payloadSha256: run.payloadSha256,
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
        status: run.status,
        rowsRead: run.rowsRead,
        rowsValid: run.rowsValid,
        rowsQuarantined: run.rowsQuarantined,
        errorSummary: run.errorSummary,
      });
    });
  },

  async listRuns(tenantId: string, limit = 200): Promise<CollectorRunDbRow[]> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) =>
      tx
        .select()
        .from(collectorRuns)
        .where(eq(collectorRuns.tenantId, tenantId))
        .orderBy(desc(collectorRuns.startedAt))
        .limit(limit),
    );
  },

  async insertLog(
    tenantId: string,
    log: {
      timestamp: Date;
      level: string;
      component: string;
      sourceId: string;
      runId: string;
      msg: string;
      payload: Record<string, unknown>;
    },
  ): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      await tx.insert(collectorLogs).values({
        tenantId,
        timestamp: log.timestamp,
        level: log.level,
        component: log.component,
        sourceId: log.sourceId,
        runId: ensureUuid(log.runId),
        msg: log.msg,
        payload: log.payload,
      });
    });
  },

  async listLogs(tenantId: string, limit = 150): Promise<Array<Record<string, unknown>>> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const rows = await tx
        .select({ payload: collectorLogs.payload })
        .from(collectorLogs)
        .where(eq(collectorLogs.tenantId, tenantId))
        .orderBy(desc(collectorLogs.id))
        .limit(limit);
      return rows.reverse().map((r) => r.payload);
    });
  },

  async insertRustfsObject(
    tenantId: string,
    obj: {
      uri: string;
      bucket: string;
      objectKey: string;
      sourceId: string;
      runId: string;
      filename: string;
      sha256: string;
      sizeBytes: number;
      uploadedAt: Date;
      preview: string;
    },
  ): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      await tx.insert(rustfsObjects).values({
        uri: obj.uri,
        tenantId,
        bucket: obj.bucket,
        objectKey: obj.objectKey,
        sourceId: obj.sourceId,
        runId: ensureUuid(obj.runId),
        filename: obj.filename,
        sha256: obj.sha256,
        sizeBytes: obj.sizeBytes,
        uploadedAt: obj.uploadedAt,
        preview: obj.preview,
      });
    });
  },

  async listRustfsObjects(tenantId: string, limit = 100): Promise<RustfsObjectDbRow[]> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) =>
      tx
        .select()
        .from(rustfsObjects)
        .where(eq(rustfsObjects.tenantId, tenantId))
        .orderBy(desc(rustfsObjects.uploadedAt))
        .limit(limit),
    );
  },

  // ---------------------------------------------------------------------------
  // Quarantine Rows
  // ---------------------------------------------------------------------------
  async insertQuarantineRows(
    tenantId: string,
    rows: Array<{
      runId: string;
      sourceId: string;
      rowIndex: number;
      errorCode: string;
      errorDetail: string;
      rawRecord: Record<string, unknown>;
      createdAt: Date;
    }>,
  ): Promise<void> {
    if (rows.length === 0) return;
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      await tx.insert(quarantineRows).values(
        rows.map((q) => ({
          tenantId,
          runId: ensureUuid(q.runId),
          sourceId: q.sourceId,
          rowIndex: q.rowIndex,
          errorCode: q.errorCode,
          errorDetail: q.errorDetail,
          rawRecord: q.rawRecord,
          resolutionStatus: 'OPEN',
          createdAt: q.createdAt,
        })),
      );
    });
  },

  async listQuarantineRows(tenantId: string, limit = 400): Promise<QuarantineRowDbRow[]> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) =>
      tx
        .select()
        .from(quarantineRows)
        .where(eq(quarantineRows.tenantId, tenantId))
        .orderBy(desc(quarantineRows.id))
        .limit(limit),
    );
  },

  async getQuarantineRow(tenantId: string, id: number): Promise<QuarantineRowDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(quarantineRows)
        .where(and(eq(quarantineRows.tenantId, tenantId), eq(quarantineRows.id, id)));
      return row ?? null;
    });
  },

  async markQuarantineResolved(
    tenantId: string,
    id: number,
    resolvedBy: string,
    note: string,
    updatedRawRecord: Record<string, unknown>,
    now: Date,
  ): Promise<QuarantineRowDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .update(quarantineRows)
        .set({
          resolutionStatus: 'RESOLVED',
          resolutionNote: note,
          resolvedBy,
          resolvedAt: now,
          rawRecord: updatedRawRecord,
        })
        .where(and(eq(quarantineRows.tenantId, tenantId), eq(quarantineRows.id, id)))
        .returning();
      return row ?? null;
    });
  },

  async ignoreQuarantineRow(
    tenantId: string,
    id: number,
    resolvedBy: string,
    note: string,
    now: Date,
  ): Promise<QuarantineRowDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .update(quarantineRows)
        .set({
          resolutionStatus: 'IGNORED',
          resolutionNote: note,
          resolvedBy,
          resolvedAt: now,
        })
        .where(and(eq(quarantineRows.tenantId, tenantId), eq(quarantineRows.id, id)))
        .returning();
      return row ?? null;
    });
  },

  async bulkIgnoreQuarantineRows(
    tenantId: string,
    ids: number[],
    resolvedBy: string,
    note: string,
    now: Date,
  ): Promise<number> {
    if (ids.length === 0) return 0;
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const updated = await tx
        .update(quarantineRows)
        .set({
          resolutionStatus: 'IGNORED',
          resolutionNote: note,
          resolvedBy,
          resolvedAt: now,
        })
        .where(
          and(
            eq(quarantineRows.tenantId, tenantId),
            sql`COALESCE(UPPER(${quarantineRows.resolutionStatus}), 'OPEN') = 'OPEN'`,
            inArray(quarantineRows.id, ids),
          ),
        )
        .returning({ id: quarantineRows.id });
      return updated.length;
    });
  },

  async queryQuarantineRows(
    tenantId: string,
    opts: {
      page: number;
      pageSize: number;
      status: string;
      search: string;
      sourceId: string;
    },
  ): Promise<{
    rows: QuarantineRowDbRow[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    counts: { OPEN: number; RESOLVED: number; IGNORED: number; ALL: number };
  }> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const statusExpr = sql<string>`COALESCE(UPPER(${quarantineRows.resolutionStatus}), 'OPEN')`;
      const countRows = await tx
        .select({ st: statusExpr, cnt: count() })
        .from(quarantineRows)
        .where(eq(quarantineRows.tenantId, tenantId))
        .groupBy(statusExpr);

      const counts = { OPEN: 0, RESOLVED: 0, IGNORED: 0, ALL: 0 };
      for (const r of countRows) {
        const c = Number(r.cnt);
        counts.ALL += c;
        if (r.st === 'OPEN') counts.OPEN = c;
        else if (r.st === 'RESOLVED') counts.RESOLVED = c;
        else if (r.st === 'IGNORED') counts.IGNORED = c;
      }

      const conditions = [eq(quarantineRows.tenantId, tenantId)];
      if (opts.status === 'OPEN' || opts.status === 'RESOLVED' || opts.status === 'IGNORED') {
        conditions.push(sql`COALESCE(UPPER(${quarantineRows.resolutionStatus}), 'OPEN') = ${opts.status}`);
      }
      if (opts.sourceId && opts.sourceId !== 'ALL') {
        conditions.push(eq(quarantineRows.sourceId, opts.sourceId));
      }
      if (opts.search) {
        const like = `%${opts.search.toLowerCase()}%`;
        conditions.push(
          sql`(LOWER(${quarantineRows.sourceId}) LIKE ${like} OR LOWER(${quarantineRows.errorCode}) LIKE ${like} OR LOWER(${quarantineRows.errorDetail}) LIKE ${like} OR LOWER(CAST(${quarantineRows.rawRecord} AS TEXT)) LIKE ${like})`,
        );
      }

      const whereExpr = and(...conditions);
      const [filteredRow] = await tx.select({ cnt: count() }).from(quarantineRows).where(whereExpr);
      const total = Number(filteredRow?.cnt ?? 0);

      const safePageSize = Math.max(1, Math.min(200, opts.pageSize));
      const totalPages = Math.max(1, Math.ceil(total / safePageSize));
      const safePage = Math.min(Math.max(1, opts.page), totalPages);
      const offset = (safePage - 1) * safePageSize;

      const rows = await tx
        .select()
        .from(quarantineRows)
        .where(whereExpr)
        .orderBy(desc(quarantineRows.id))
        .limit(safePageSize)
        .offset(offset);

      return { rows, total, page: safePage, pageSize: safePageSize, totalPages, counts };
    });
  },

  // ---------------------------------------------------------------------------
  // Dashboard Dataset Stats
  // ---------------------------------------------------------------------------
  async getDashboardDatasetStats(tenantId: string): Promise<{
    datasetsCount: number;
    populatedDatasetsCount: number;
    totalDatasetRows: number;
  }> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [dsRow] = await tx
        .select({
          cnt: count(),
          populated: sql<number>`COUNT(DISTINCT ${datasetRecords.datasetId})::int`,
        })
        .from(datasetRecords)
        .where(eq(datasetRecords.tenantId, tenantId));

      const [schemaRow] = await tx
        .select({ cnt: count() })
        .from(datasetSchemas)
        .where(eq(datasetSchemas.tenantId, tenantId));

      return {
        datasetsCount: Number(schemaRow?.cnt ?? 0),
        populatedDatasetsCount: Number(dsRow?.populated ?? 0),
        totalDatasetRows: Number(dsRow?.cnt ?? 0),
      };
    });
  },
};
