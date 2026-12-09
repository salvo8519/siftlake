import {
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

export const datasetSchemas = pgTable(
  'dataset_schemas',
  {
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    version: integer('version').notNull().default(1),
    primaryKey: jsonb('primary_key').$type<string[]>().notNull().default(['id']),
    fields: jsonb('fields').$type<unknown[]>().notNull().default([]),
    crossFieldRules: jsonb('cross_field_rules').$type<unknown[]>().notNull().default([]),
    driftPolicy: text('drift_policy').notNull().default('IGNORE_EXTRA'),
    qualityGate: jsonb('quality_gate').$type<Record<string, unknown>>().notNull().default({}),
    isSystem: boolean('is_system').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.id] }),
    index('idx_dataset_schemas_tenant').on(table.tenantId, table.updatedAt),
  ],
);

export const datasetRecords = pgTable(
  'dataset_records',
  {
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    datasetId: text('dataset_id').notNull(),
    recordKey: text('record_key').notNull(),
    schemaVersion: integer('schema_version').notNull().default(1),
    data: jsonb('data').$type<Record<string, unknown>>().notNull(),
    extra: jsonb('extra').$type<Record<string, unknown>>().notNull().default({}),
    sourceId: text('source_id').notNull(),
    sourceRunId: uuid('source_run_id').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.datasetId, table.recordKey] }),
    index('idx_dataset_records_tenant_ds').on(table.tenantId, table.datasetId, table.updatedAt),
  ],
);

export const sourceMappings = pgTable(
  'source_mappings',
  {
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    sourceId: text('source_id').notNull(),
    mappings: jsonb('mappings').$type<unknown[]>().notNull().default([]),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.tenantId, table.sourceId] })],
);

export const datasetSchemaVersions = pgTable(
  'dataset_schema_versions',
  {
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    schemaId: text('schema_id').notNull(),
    version: integer('version').notNull(),
    primaryKey: jsonb('primary_key').$type<string[]>().notNull().default(['id']),
    fields: jsonb('fields').$type<unknown[]>().notNull().default([]),
    crossFieldRules: jsonb('cross_field_rules').$type<unknown[]>().notNull().default([]),
    driftPolicy: text('drift_policy').notNull().default('IGNORE_EXTRA'),
    qualityGate: jsonb('quality_gate').$type<Record<string, unknown>>().notNull().default({}),
    changeSummary: text('change_summary').notNull().default(''),
    createdBy: text('created_by').notNull().default('system'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.schemaId, table.version] }),
    index('idx_schema_versions_tenant').on(table.tenantId, table.schemaId, table.version),
  ],
);

export const columnLineageEdges = pgTable(
  'column_lineage_edges',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    sourceId: text('source_id').notNull(),
    runId: uuid('run_id').notNull(),
    sourceFile: text('source_file').notNull(),
    sourceColumn: text('source_column').notNull(),
    transform: text('transform').notNull().default('none'),
    targetDatasetId: text('target_dataset_id').notNull(),
    schemaVersion: integer('schema_version').notNull().default(1),
    targetField: text('target_field').notNull(),
    sampleCount: integer('sample_count').notNull().default(0),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_lineage_tenant_dataset').on(table.tenantId, table.targetDatasetId, table.targetField, table.id),
  ],
);
