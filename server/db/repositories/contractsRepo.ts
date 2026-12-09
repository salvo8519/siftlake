import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { getDb } from '../client.js';
import { withTenantTx } from '../rls.js';
import {
  columnLineageEdges,
  datasetRecords,
  datasetSchemas,
  datasetSchemaVersions,
  sourceMappings,
} from '../schema/contracts.js';
import { collectorRuns, quarantineRows } from '../schema/executions.js';
import { collectorSources } from '../schema/sources.js';
import { ensureUuid } from './utils.js';

export type DatasetSchemaDbRow = typeof datasetSchemas.$inferSelect;
export type DatasetRecordDbRow = typeof datasetRecords.$inferSelect;
export type DatasetSchemaVersionDbRow = typeof datasetSchemaVersions.$inferSelect;
export type ColumnLineageEdgeDbRow = typeof columnLineageEdges.$inferSelect;

export const contractsRepo = {
  async seedDefaultSchemas(
    tenantId: string,
    defaults: Array<{
      id: string;
      name: string;
      description: string;
      primaryKey: string[];
      fields: unknown[];
      crossFieldRules: unknown[];
      driftPolicy: string;
      qualityGate: Record<string, unknown>;
      now: Date;
    }>,
  ): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      for (const item of defaults) {
        await tx
          .insert(datasetSchemas)
          .values({
            tenantId,
            id: item.id,
            name: item.name,
            description: item.description,
            version: 1,
            primaryKey: item.primaryKey,
            fields: item.fields,
            crossFieldRules: item.crossFieldRules,
            driftPolicy: item.driftPolicy,
            qualityGate: item.qualityGate,
            isSystem: true,
            createdAt: item.now,
            updatedAt: item.now,
          })
          .onConflictDoNothing();
      }
    });
  },

  async getDatasetRecordCounts(tenantId: string): Promise<Map<string, number>> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const rows = await tx
        .select({
          datasetId: datasetRecords.datasetId,
          cnt: count(),
        })
        .from(datasetRecords)
        .where(eq(datasetRecords.tenantId, tenantId))
        .groupBy(datasetRecords.datasetId);

      const map = new Map<string, number>();
      for (const r of rows) {
        map.set(r.datasetId, Number(r.cnt));
      }
      return map;
    });
  },

  async listSchemas(tenantId: string): Promise<DatasetSchemaDbRow[]> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) =>
      tx
        .select()
        .from(datasetSchemas)
        .where(eq(datasetSchemas.tenantId, tenantId))
        .orderBy(desc(datasetSchemas.isSystem), asc(datasetSchemas.createdAt)),
    );
  },

  async getSchema(tenantId: string, schemaId: string): Promise<DatasetSchemaDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(datasetSchemas)
        .where(and(eq(datasetSchemas.tenantId, tenantId), eq(datasetSchemas.id, schemaId)));
      return row ?? null;
    });
  },

  async createSchema(
    tenantId: string,
    record: {
      id: string;
      name: string;
      description: string;
      primaryKey: string[];
      fields: unknown[];
      crossFieldRules: unknown[];
      driftPolicy: string;
      qualityGate: Record<string, unknown>;
      now: Date;
    },
  ): Promise<DatasetSchemaDbRow> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .insert(datasetSchemas)
        .values({
          tenantId,
          id: record.id,
          name: record.name,
          description: record.description,
          version: 1,
          primaryKey: record.primaryKey,
          fields: record.fields,
          crossFieldRules: record.crossFieldRules,
          driftPolicy: record.driftPolicy,
          qualityGate: record.qualityGate,
          isSystem: false,
          createdAt: record.now,
          updatedAt: record.now,
        })
        .returning();
      return row;
    });
  },

  async updateSchema(
    tenantId: string,
    schemaId: string,
    patch: {
      name: string;
      description: string;
      version: number;
      primaryKey: string[];
      fields: unknown[];
      crossFieldRules: unknown[];
      driftPolicy: string;
      qualityGate: Record<string, unknown>;
      now: Date;
    },
  ): Promise<DatasetSchemaDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .update(datasetSchemas)
        .set({
          name: patch.name,
          description: patch.description,
          version: patch.version,
          primaryKey: patch.primaryKey,
          fields: patch.fields,
          crossFieldRules: patch.crossFieldRules,
          driftPolicy: patch.driftPolicy,
          qualityGate: patch.qualityGate,
          updatedAt: patch.now,
        })
        .where(and(eq(datasetSchemas.tenantId, tenantId), eq(datasetSchemas.id, schemaId)))
        .returning();
      return row ?? null;
    });
  },

  async countSourcesTargetingDataset(tenantId: string, schemaId: string): Promise<number> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select({ cnt: count() })
        .from(collectorSources)
        .where(and(eq(collectorSources.tenantId, tenantId), eq(collectorSources.targetTable, schemaId)));
      return Number(row?.cnt ?? 0);
    });
  },

  async deleteSchemaAndRecords(tenantId: string, schemaId: string): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      await tx
        .delete(datasetRecords)
        .where(and(eq(datasetRecords.tenantId, tenantId), eq(datasetRecords.datasetId, schemaId)));
      await tx
        .delete(datasetSchemas)
        .where(and(eq(datasetSchemas.tenantId, tenantId), eq(datasetSchemas.id, schemaId)));
    });
  },

  async getSourceMapping(tenantId: string, sourceId: string): Promise<unknown[] | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select({ mappings: sourceMappings.mappings })
        .from(sourceMappings)
        .where(and(eq(sourceMappings.tenantId, tenantId), eq(sourceMappings.sourceId, sourceId)));
      return row ? row.mappings : null;
    });
  },

  async saveSourceMapping(tenantId: string, sourceId: string, mappings: unknown[], now: Date): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      await tx
        .insert(sourceMappings)
        .values({
          tenantId,
          sourceId,
          mappings,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [sourceMappings.tenantId, sourceMappings.sourceId],
          set: {
            mappings,
            updatedAt: now,
          },
        });
    });
  },

  async upsertDatasetRecords(
    tenantId: string,
    datasetId: string,
    schemaVersion: number,
    sourceId: string,
    runId: string,
    records: Array<{ recordKey: string; data: Record<string, unknown>; extra: Record<string, unknown> }>,
    now: Date,
  ): Promise<number> {
    if (records.length === 0) return 0;
    const safeRunId = ensureUuid(runId);
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      for (const rec of records) {
        await tx
          .insert(datasetRecords)
          .values({
            tenantId,
            datasetId,
            recordKey: rec.recordKey,
            schemaVersion,
            data: rec.data,
            extra: rec.extra,
            sourceId,
            sourceRunId: safeRunId,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [datasetRecords.tenantId, datasetRecords.datasetId, datasetRecords.recordKey],
            set: {
              schemaVersion,
              data: rec.data,
              extra: rec.extra,
              sourceId,
              sourceRunId: safeRunId,
              updatedAt: now,
            },
          });
      }
    });
    return records.length;
  },

  async getDatasetRecord(tenantId: string, datasetId: string, recordKey: string): Promise<DatasetRecordDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(datasetRecords)
        .where(
          and(
            eq(datasetRecords.tenantId, tenantId),
            eq(datasetRecords.datasetId, datasetId),
            sql`LOWER(${datasetRecords.recordKey}) = LOWER(${recordKey})`,
          ),
        )
        .limit(1);
      return row ?? null;
    });
  },

  async listAllDatasetRecords(tenantId: string, datasetId: string): Promise<DatasetRecordDbRow[]> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) =>
      tx
        .select()
        .from(datasetRecords)
        .where(and(eq(datasetRecords.tenantId, tenantId), eq(datasetRecords.datasetId, datasetId)))
        .orderBy(desc(datasetRecords.updatedAt)),
    );
  },

  async queryDatasetRecords(
    tenantId: string,
    datasetId: string,
    opts: {
      search: string;
      sortField: string | null;
      sortFieldIsNumeric: boolean;
      sortByRecordKey: boolean;
      sortAsc: boolean;
      page: number;
      pageSize: number;
      exportAll: boolean;
    },
  ): Promise<{ rows: DatasetRecordDbRow[]; total: number; page: number; pageSize: number; totalPages: number }> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const conditions = [eq(datasetRecords.tenantId, tenantId), eq(datasetRecords.datasetId, datasetId)];

      if (opts.search) {
        const like = `%${opts.search.toLowerCase()}%`;
        conditions.push(
          sql`(LOWER(${datasetRecords.recordKey}) LIKE ${like} OR LOWER(CAST(${datasetRecords.data} AS TEXT)) LIKE ${like} OR LOWER(CAST(${datasetRecords.extra} AS TEXT)) LIKE ${like})`,
        );
      }

      const whereExpr = and(...conditions);

      const [cntRow] = await tx.select({ cnt: count() }).from(datasetRecords).where(whereExpr);
      const total = Number(cntRow?.cnt ?? 0);

      const safePageSize = opts.exportAll
        ? Math.max(1, Math.min(20000, total || 1))
        : Math.max(1, Math.min(200, opts.pageSize));
      const totalPages = Math.max(1, Math.ceil(total / safePageSize));
      const safePage = opts.exportAll ? 1 : Math.min(Math.max(1, opts.page), totalPages);
      const offset = (safePage - 1) * safePageSize;

      const orderByExprs = opts.sortByRecordKey
        ? [opts.sortAsc ? asc(datasetRecords.recordKey) : desc(datasetRecords.recordKey)]
        : opts.sortField
          ? (() => {
              const keyParam = opts.sortField;
              const fieldExpr = opts.sortFieldIsNumeric
                ? sql`CASE WHEN (${datasetRecords.data}->>${keyParam}) ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (${datasetRecords.data}->>${keyParam})::double precision ELSE NULL END`
                : sql`(${datasetRecords.data}->>${keyParam})`;
              return [opts.sortAsc ? asc(fieldExpr) : desc(fieldExpr), asc(datasetRecords.recordKey)];
            })()
          : [
              opts.sortAsc ? asc(datasetRecords.updatedAt) : desc(datasetRecords.updatedAt),
              asc(datasetRecords.recordKey),
            ];

      const rows = await tx
        .select()
        .from(datasetRecords)
        .where(whereExpr)
        .orderBy(...orderByExprs)
        .limit(safePageSize)
        .offset(offset);

      return { rows, total, page: safePage, pageSize: safePageSize, totalPages };
    });
  },

  async saveSchemaVersionSnapshot(
    tenantId: string,
    snapshot: {
      schemaId: string;
      version: number;
      primaryKey: string[];
      fields: unknown[];
      crossFieldRules: unknown[];
      driftPolicy: string;
      qualityGate: Record<string, unknown>;
      changeSummary: string;
      createdBy: string;
      createdAt: Date;
    },
  ): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      await tx
        .insert(datasetSchemaVersions)
        .values({
          tenantId,
          schemaId: snapshot.schemaId,
          version: snapshot.version,
          primaryKey: snapshot.primaryKey,
          fields: snapshot.fields,
          crossFieldRules: snapshot.crossFieldRules,
          driftPolicy: snapshot.driftPolicy,
          qualityGate: snapshot.qualityGate,
          changeSummary: snapshot.changeSummary,
          createdBy: snapshot.createdBy,
          createdAt: snapshot.createdAt,
        })
        .onConflictDoNothing();
    });
  },

  async listSchemaVersions(tenantId: string, schemaId: string): Promise<DatasetSchemaVersionDbRow[]> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) =>
      tx
        .select()
        .from(datasetSchemaVersions)
        .where(and(eq(datasetSchemaVersions.tenantId, tenantId), eq(datasetSchemaVersions.schemaId, schemaId)))
        .orderBy(desc(datasetSchemaVersions.version)),
    );
  },

  async applyBackfillMutations(
    tenantId: string,
    datasetId: string,
    schemaVersion: number,
    updates: Array<{ recordKey: string; data: Record<string, unknown>; extra: Record<string, unknown> }>,
    quarantines: Array<{
      runId: string;
      sourceId: string;
      errorCode: string;
      errorDetail: string;
      rawRecord: Record<string, unknown>;
    }>,
    now: Date,
  ): Promise<{ updatedCount: number; quarantinedCount: number }> {
    if (updates.length === 0 && quarantines.length === 0) {
      return { updatedCount: 0, quarantinedCount: 0 };
    }
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      let updatedCount = 0;
      for (const u of updates) {
        await tx
          .update(datasetRecords)
          .set({
            schemaVersion,
            data: u.data,
            extra: u.extra,
            updatedAt: now,
          })
          .where(
            and(
              eq(datasetRecords.tenantId, tenantId),
              eq(datasetRecords.datasetId, datasetId),
              eq(datasetRecords.recordKey, u.recordKey),
            ),
          );
        updatedCount++;
      }

      let quarantinedCount = 0;
      if (quarantines.length > 0) {
        const candidateRunIds = Array.from(new Set(quarantines.map((q) => q.runId).filter(Boolean)));
        const existingRuns =
          candidateRunIds.length > 0
            ? await tx
                .select({ runId: collectorRuns.runId })
                .from(collectorRuns)
                .where(and(eq(collectorRuns.tenantId, tenantId), inArray(collectorRuns.runId, candidateRunIds)))
            : [];
        const validRunIds = new Set(existingRuns.map((r) => r.runId));

        for (const q of quarantines) {
          if (!validRunIds.has(q.runId)) continue;
          await tx.insert(quarantineRows).values({
            tenantId,
            runId: q.runId,
            sourceId: q.sourceId,
            rowIndex: 0,
            errorCode: q.errorCode,
            errorDetail: q.errorDetail,
            rawRecord: q.rawRecord,
            resolutionStatus: 'OPEN',
            createdAt: now,
          });
          quarantinedCount++;
        }
      }

      return { updatedCount, quarantinedCount };
    });
  },

  async insertColumnLineageEdges(
    tenantId: string,
    edges: Array<{
      sourceId: string;
      runId: string;
      sourceFile: string;
      sourceColumn: string;
      transform: string;
      targetDatasetId: string;
      schemaVersion: number;
      targetField: string;
      sampleCount: number;
      recordedAt: Date;
    }>,
  ): Promise<number> {
    if (edges.length === 0) return 0;
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      await tx.insert(columnLineageEdges).values(
        edges.map((e) => ({
          tenantId,
          sourceId: e.sourceId,
          runId: ensureUuid(e.runId),
          sourceFile: e.sourceFile,
          sourceColumn: e.sourceColumn,
          transform: e.transform,
          targetDatasetId: e.targetDatasetId,
          schemaVersion: e.schemaVersion,
          targetField: e.targetField,
          sampleCount: e.sampleCount,
          recordedAt: e.recordedAt,
        })),
      );
    });
    return edges.length;
  },

  async queryColumnLineage(
    tenantId: string,
    opts: { datasetId?: string; fieldName?: string; sourceId?: string; limit?: number } = {},
  ): Promise<ColumnLineageEdgeDbRow[]> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const conditions = [eq(columnLineageEdges.tenantId, tenantId)];
      if (opts.datasetId) conditions.push(eq(columnLineageEdges.targetDatasetId, opts.datasetId));
      if (opts.fieldName) conditions.push(eq(columnLineageEdges.targetField, opts.fieldName));
      if (opts.sourceId) conditions.push(eq(columnLineageEdges.sourceId, opts.sourceId));
      const limit = Math.max(1, Math.min(200, opts.limit ?? 100));

      return tx
        .select()
        .from(columnLineageEdges)
        .where(and(...conditions))
        .orderBy(desc(columnLineageEdges.id))
        .limit(limit);
    });
  },
};
