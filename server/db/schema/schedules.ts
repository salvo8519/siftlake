import { boolean, index, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { tenants } from './identity.js';

export const collectorJobs = pgTable(
  'collector_jobs',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    sourceId: text('source_id').notNull(),
    cronExpression: text('cron_expression').notNull().default('0 */6 * * *'),
    scheduleConfig: jsonb('schedule_config').$type<Record<string, unknown> | null>(),
    mode: text('mode').notNull().default('latest'),
    basePath: text('base_path').notNull().default('/'),
    recursive: boolean('recursive').notNull().default(true),
    includeRegex: text('include_regex').notNull().default(''),
    excludeRegex: text('exclude_regex').notNull().default(''),
    fileFormats: jsonb('file_formats').$type<string[]>().notNull().default(['csv']),
    parserOptions: jsonb('parser_options').$type<Record<string, unknown>>().notNull().default({}),
    retryMax: integer('retry_max').notNull().default(3),
    timeoutSeconds: integer('timeout_seconds').notNull().default(60),
    enabled: boolean('enabled').notNull().default(true),
    lastRunAt: timestamp('last_run_at', { withTimezone: true }),
    lastStatus: text('last_status'),
    lastMatchedCount: integer('last_matched_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_collector_jobs_tenant').on(table.tenantId, table.enabled, table.sourceId)],
);

export const scheduleCalendars = pgTable(
  'schedule_calendars',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    timezone: text('timezone').notNull().default('Europe/Rome'),
    kind: text('kind').notNull().default('custom'),
    rules: jsonb('rules').$type<unknown[]>().notNull().default([]),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_schedule_calendars_tenant').on(table.tenantId, table.isDefault, table.createdAt)],
);

export const schedulerState = pgTable('scheduler_state', {
  tenantId: text('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(true),
  lastTickAt: timestamp('last_tick_at', { withTimezone: true }),
  totalScheduledRuns: integer('total_scheduled_runs').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
