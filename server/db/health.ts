import fs from 'fs';
import path from 'path';
import type { StorageRuntimeStatus } from '../../shared/types/api.js';
import { type DbHandle, getDbHandle, queryRaw, resolveDatabaseUrl } from './client.js';
import { APP_RLS_ROLE, TENANT_GUC_NAME } from './rls.js';

interface DrizzleJournalEntry {
  idx: number;
  tag: string;
}

function readJournalTags(migrationsFolder = path.resolve(process.cwd(), 'migrations')): string[] {
  try {
    const journalPath = path.join(migrationsFolder, 'meta', '_journal.json');
    if (!fs.existsSync(journalPath)) return [];
    const parsed = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as {
      entries?: DrizzleJournalEntry[];
    };
    return Array.isArray(parsed.entries) ? parsed.entries.map((e) => e.tag) : [];
  } catch {
    return [];
  }
}

export async function probeStorageRuntime(explicitHandle?: DbHandle): Promise<StorageRuntimeStatus> {
  const handle = explicitHandle ?? (await getDbHandle());
  const postgresConfigured = Boolean(resolveDatabaseUrl());

  const versionRows = await queryRaw<{ version: string }>(handle, 'SELECT version() AS version');
  const serverVersion = versionRows[0]?.version ?? 'unknown';

  let migrationsAppliedCount = 0;
  try {
    const migRows = await queryRaw<{ count: string | number }>(
      handle,
      'SELECT COUNT(*)::int AS count FROM drizzle.__drizzle_migrations',
    );
    migrationsAppliedCount = Number(migRows[0]?.count ?? 0);
  } catch {
    migrationsAppliedCount = 0;
  }

  const journalTags = readJournalTags();
  const migrationsApplied = migrationsAppliedCount > 0 ? journalTags.slice(0, migrationsAppliedCount) : [];

  let roleReady = false;
  let rlsProtectedTables = 0;
  try {
    const roleRows = await queryRaw<{ rolbypassrls: boolean }>(
      handle,
      'SELECT rolbypassrls FROM pg_roles WHERE rolname = $1',
      [APP_RLS_ROLE],
    );
    roleReady = roleRows.length === 1 && roleRows[0].rolbypassrls === false;

    const rlsRows = await queryRaw<{ count: string | number }>(
      handle,
      `SELECT COUNT(*)::int AS count
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND c.relkind = 'r'
         AND c.relrowsecurity = true
         AND c.relforcerowsecurity = true`,
    );
    rlsProtectedTables = Number(rlsRows[0]?.count ?? 0);
  } catch {
    roleReady = false;
    rlsProtectedTables = 0;
  }

  return {
    driver: handle.driver,
    activeEngine: handle.driver === 'postgresql' ? 'postgresql-18-rls' : 'pglite-pg18-rls',
    serverVersion,
    rlsEnforced: roleReady && rlsProtectedTables > 0,
    rlsProtectedTables,
    rlsSessionVariable: TENANT_GUC_NAME,
    rlsRole: APP_RLS_ROLE,
    postgresConfigured,
    migrationsAppliedCount,
    migrationsApplied,
  };
}
