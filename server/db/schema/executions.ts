import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { tenants } from './identity.js';

export const collectorRuns = pgTable(
  'collector_runs',
  {
    runId: uuid('run_id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    sourceId: text('source_id').notNull(),
    payloadSha256: text('payload_sha256').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    status: text('status').notNull(),
    rowsRead: integer('rows_read').notNull().default(0),
    rowsValid: integer('rows_valid').notNull().default(0),
    rowsQuarantined: integer('rows_quarantined').notNull().default(0),
    errorSummary: text('error_summary'),
  },
  (table) => [
    index('idx_collector_runs_tenant_src').on(table.tenantId, table.sourceId, table.startedAt),
    index('idx_collector_runs_idempotency').on(table.tenantId, table.sourceId, table.payloadSha256, table.status),
  ],
);

export const collectorLocks = pgTable(
  'collector_locks',
  {
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    sourceId: text('source_id').notNull(),
    lockedBy: text('locked_by').notNull(),
    acquiredAt: timestamp('acquired_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    active: boolean('active').notNull().default(true),
  },
  (table) => [primaryKey({ columns: [table.tenantId, table.sourceId] })],
);

export const collectorLogs = pgTable(
  'collector_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    timestamp: timestamp('timestamp', { withTimezone: true }).notNull().defaultNow(),
    level: text('level').notNull(),
    component: text('component').notNull(),
    sourceId: text('source_id').notNull(),
    runId: uuid('run_id').notNull(),
    msg: text('msg').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  },
  (table) => [index('idx_collector_logs_tenant').on(table.tenantId, table.id)],
);

export const quarantineRows = pgTable(
  'quarantine_rows',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    runId: uuid('run_id')
      .notNull()
      .references(() => collectorRuns.runId, { onDelete: 'cascade' }),
    sourceId: text('source_id').notNull(),
    rowIndex: integer('row_index').notNull(),
    errorCode: text('error_code').notNull(),
    errorDetail: text('error_detail').notNull(),
    rawRecord: jsonb('raw_record').$type<Record<string, unknown>>().notNull(),
    resolutionStatus: text('resolution_status').notNull().default('OPEN'),
    resolutionNote: text('resolution_note'),
    resolvedBy: text('resolved_by'),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_quarantine_tenant_run').on(table.tenantId, table.runId),
    index('idx_quarantine_tenant_status').on(table.tenantId, table.resolutionStatus, table.id),
  ],
);

export const rustfsObjects = pgTable(
  'rustfs_objects',
  {
    uri: text('uri').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    bucket: text('bucket').notNull(),
    objectKey: text('object_key').notNull(),
    sourceId: text('source_id').notNull(),
    runId: uuid('run_id').notNull(),
    filename: text('filename').notNull(),
    sha256: text('sha256').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
    preview: text('preview').notNull().default(''),
  },
  (table) => [index('idx_rustfs_tenant_time').on(table.tenantId, table.uploadedAt)],
);
