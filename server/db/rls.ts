import { sql } from 'drizzle-orm';
import type { AppDb } from './client.js';

export const TENANT_GUC_NAME = 'app.tenant_id';
export const APP_RLS_ROLE = 'collector_app';

export type AppTx = Parameters<Parameters<AppDb['transaction']>[0]>[0];

/**
 * Runs a Drizzle transaction strictly scoped to `tenantId` under the
 * `collector_app` NOBYPASSRLS role with transaction-local `app.tenant_id`.
 * Rejects empty tenant identifiers up front (fail-closed).
 */
export async function withTenantTx<T>(db: AppDb, tenantId: string, fn: (tx: AppTx) => Promise<T>): Promise<T> {
  const cleanTenantId = tenantId.trim();
  if (!cleanTenantId) {
    throw new Error('withTenantTx requires a non-empty tenantId.');
  }

  return db.transaction(async (tx) => {
    await tx.execute(sql.raw(`SET LOCAL ROLE ${APP_RLS_ROLE}`));
    await tx.execute(sql`SELECT set_config('app.tenant_id', ${cleanTenantId}, true)`);
    return fn(tx);
  });
}

/**
 * Runs a transaction under `collector_app` without setting `app.tenant_id`.
 * Used to verify fail-closed Row-Level Security behavior.
 */
export async function withAnonymousRlsTx<T>(db: AppDb, fn: (tx: AppTx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql.raw(`SET LOCAL ROLE ${APP_RLS_ROLE}`));
    await tx.execute(sql.raw("SELECT set_config('app.tenant_id', '', true)"));
    return fn(tx);
  });
}

/**
 * Runs a privileged system transaction (bootstrap, migrations, global auth lookup,
 * encryption key-ring management) without dropping to `collector_app`.
 */
export async function withSystemTx<T>(db: AppDb, fn: (tx: AppTx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => fn(tx));
}

/**
 * Parameterized PostgreSQL 18 transaction preamble used by workers and pool clients
 * to enforce Row-Level Security.
 */
export function buildPostgresRlsSessionStatements(tenantId: string): Array<{ sql: string; params: string[] }> {
  return [
    { sql: 'BEGIN', params: [] },
    { sql: `SET LOCAL ROLE ${APP_RLS_ROLE}`, params: [] },
    { sql: "SELECT set_config('app.tenant_id', $1, true)", params: [tenantId] },
  ];
}
