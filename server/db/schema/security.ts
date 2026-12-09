import {
  bigint,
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

export const encryptionKeys = pgTable('encryption_keys', {
  version: integer('version').primaryKey(),
  provider: text('provider').notNull().default('local_env'),
  salt: text('salt').notNull(),
  active: boolean('active').notNull().default(true),
  createdBy: text('created_by').notNull().default('system'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  retiredAt: timestamp('retired_at', { withTimezone: true }),
});

export const enterpriseSecurityConfig = pgTable('enterprise_security_config', {
  tenantId: text('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  oidc: jsonb('oidc').$type<Record<string, unknown>>().notNull().default({}),
  kms: jsonb('kms').$type<Record<string, unknown>>().notNull().default({}),
  queue: jsonb('queue').$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const mtlsCertificates = pgTable(
  'mtls_certificates',
  {
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    serviceKey: text('service_key').notNull(),
    label: text('label').notNull().default(''),
    certPem: text('cert_pem').notNull(),
    keyPemEnc: text('key_pem_enc').notNull(),
    caPem: text('ca_pem').notNull().default(''),
    subject: text('subject').notNull().default(''),
    issuer: text('issuer').notNull().default(''),
    validFrom: timestamp('valid_from', { withTimezone: true }),
    validTo: timestamp('valid_to', { withTimezone: true }),
    fingerprintSha256: text('fingerprint_sha256').notNull().default(''),
    enabled: boolean('enabled').notNull().default(true),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.tenantId, table.serviceKey] })],
);

export const workerQueueJobs = pgTable(
  'worker_queue_jobs',
  {
    jobId: text('job_id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    sourceId: text('source_id').notNull(),
    runId: uuid('run_id'),
    subject: text('subject').notNull().default('udc.jobs.dispatch'),
    payloadBytes: bigint('payload_bytes', { mode: 'number' }).notNull().default(0),
    executionMode: text('execution_mode').notNull().default('jetstream'),
    status: text('status').notNull().default('QUEUED'),
    workerId: text('worker_id'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    payloadMeta: jsonb('payload_meta').$type<Record<string, unknown>>().notNull().default({}),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_worker_queue_tenant_status').on(table.tenantId, table.status, table.createdAt)],
);

export const backupSnapshots = pgTable(
  'backup_snapshots',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    target: text('target').notNull().default('full'),
    storageUri: text('storage_uri').notNull(),
    checksumSha256: text('checksum_sha256').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull().default(0),
    encrypted: boolean('encrypted').notNull().default(true),
    keyVersion: integer('key_version').notNull().default(1),
    status: text('status').notNull().default('COMPLETED'),
    restoreVerified: boolean('restore_verified').notNull().default(false),
    restoreVerifiedAt: timestamp('restore_verified_at', { withTimezone: true }),
    restoreDetail: text('restore_detail'),
    createdBy: text('created_by').notNull().default('system'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_backup_snapshots_tenant').on(table.tenantId, table.createdAt)],
);
