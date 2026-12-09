import { bigint, boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { tenants } from './identity.js';

export const tenantConnections = pgTable('tenant_connections', {
  tenantId: text('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tenantVirtualFiles = pgTable(
  'tenant_virtual_files',
  {
    id: text('id').notNull(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    sourceId: text('source_id').notNull(),
    connector: text('connector').notNull(),
    remotePath: text('remote_path').notNull(),
    filename: text('filename').notNull(),
    format: text('format').notNull(),
    content: text('content').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    active: boolean('active').notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.id] }),
    index('idx_virtual_files_tenant_src').on(table.tenantId, table.sourceId),
  ],
);

export const collectorSources = pgTable(
  'collector_sources',
  {
    id: text('id').notNull(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    connector: text('connector').notNull(),
    format: text('format').notNull(),
    schedule: text('schedule').notNull().default('0 */6 * * *'),
    endpointOrPath: text('endpoint_or_path').notNull().default(''),
    targetTable: text('target_table').notNull(),
    conflictKey: text('conflict_key').notNull(),
    batchSize: integer('batch_size').notNull().default(500),
    enabled: boolean('enabled').notNull().default(true),
    httpEtag: text('http_etag'),
    httpLastModified: text('http_last_modified'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.id] }),
    index('idx_collector_sources_tenant').on(table.tenantId, table.enabled),
  ],
);
