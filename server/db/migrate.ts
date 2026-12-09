import { migrate as migrateNodePg } from 'drizzle-orm/node-postgres/migrator';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ensureEncryptionKeyRingLoaded } from '../crypto.js';
import {
  closeDb,
  type DbDriver,
  type DbHandle,
  execRawSql,
  getDbHandle,
  queryRaw,
  resolvePgliteDataDir,
} from './client.js';
import { consoleRoles, tenants } from './schema/identity.js';
import { collectorSources } from './schema/sources.js';

export const DEFAULT_WORKSPACE_ID = 'default';
export const DEFAULT_WORKSPACE_NAME = 'SiftLake';

const MIGRATION_LOCK_KEY = 'siftlake_migrations';

export interface RunMigrationsOptions {
  handle?: DbHandle;
  migrationsFolder?: string;
  seedDemoTables?: boolean;
  seedSystemRecords?: boolean;
}

export interface MigrationRunResult {
  driver: DbDriver;
  serverVersion: string;
  migrationsAppliedCount: number;
  demoTablesEnabled: boolean;
}

function resolveDefaultMigrationsFolder(): string {
  return path.resolve(process.cwd(), 'migrations');
}

function shouldSeedDemoTables(driver: DbDriver, explicit?: boolean): boolean {
  if (typeof explicit === 'boolean') return explicit;
  const envVal = process.env.SEED_DEMO_TABLES?.trim().toLowerCase();
  if (envVal === 'true' || envVal === '1') return true;
  if (envVal === 'false' || envVal === '0') return false;
  return driver === 'pglite';
}

export const SYSTEM_ROLE_SEEDS: ReadonlyArray<{
  id: string;
  code: string;
  name: string;
  description: string;
  permissions: string[];
}> = [
  {
    id: 'role-platform-admin',
    code: 'platform_admin',
    name: 'Admin Piattaforma',
    description:
      'Amministratore globale della piattaforma: gestisce ruoli, permessi, utenti, connessioni, pipeline e chiavi API.',
    permissions: [
      'roles:manage',
      'users:manage',
      'apikeys:manage',
      'connections:manage',
      'pipeline:run',
      'results:read',
      'runs:read',
      'quarantine:read',
    ],
  },
  {
    id: 'role-user-admin',
    code: 'user_admin',
    name: 'Admin Utenti',
    description:
      'Amministratore utenti: crea, modifica e disattiva utenti operativi, gestisce connessioni, pipeline e chiavi API.',
    permissions: [
      'users:manage',
      'apikeys:manage',
      'connections:manage',
      'pipeline:run',
      'results:read',
      'runs:read',
      'quarantine:read',
    ],
  },
  {
    id: 'role-operator',
    code: 'operator',
    name: 'Operatore',
    description: 'Utente operativo: avvia pipeline, modifica connessioni, consulta risultati e gestisce chiavi API.',
    permissions: [
      'apikeys:manage',
      'connections:manage',
      'pipeline:run',
      'results:read',
      'runs:read',
      'quarantine:read',
    ],
  },
  {
    id: 'role-viewer',
    code: 'viewer',
    name: 'Viewer (Sola Lettura)',
    description: 'Consultazione in sola lettura di risultati, storico run, quarantena, log e API v1.',
    permissions: ['results:read', 'runs:read', 'quarantine:read'],
  },
];

export async function seedCoreWorkspaceAndRoles(handle: DbHandle): Promise<void> {
  const now = new Date();

  await handle.db
    .insert(tenants)
    .values({
      id: DEFAULT_WORKSPACE_ID,
      slug: 'default',
      name: DEFAULT_WORKSPACE_NAME,
      status: 'active',
      plan: 'enterprise',
      region: 'eu-west',
      createdAt: now,
    })
    .onConflictDoNothing();

  for (const role of SYSTEM_ROLE_SEEDS) {
    await handle.db
      .insert(consoleRoles)
      .values({
        id: role.id,
        code: role.code,
        name: role.name,
        description: role.description,
        permissions: role.permissions,
        isSystem: true,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();
  }

  const defaultSources = [
    {
      id: 're_sftp_listings',
      name: 'Quotazioni Immobiliari SFTP',
      description: 'Flusso CSV quotazioni immobiliari OMI scaricato via SFTP con archiviazione raw su RustFS.',
      connector: 'sftp',
      format: 'csv',
      schedule: '0 */6 * * *',
      endpointOrPath: '/upload/listings_latest.csv',
      targetTable: 'real_estate_assets',
      conflictKey: 'asset_code',
      batchSize: 500,
    },
    {
      id: 'infra_http_works',
      name: 'Cantieri Infrastrutturali HTTP',
      description: 'Endpoint JSON REST per monitoraggio avanzamento opere pubbliche e cantieri.',
      connector: 'http_get',
      format: 'json',
      schedule: '*/15 * * * *',
      endpointOrPath: 'http://localhost:8088/api/v1/works',
      targetTable: 'infrastructure_works',
      conflictKey: 'work_code',
      batchSize: 250,
    },
    {
      id: 'public_csv_feed',
      name: 'Feed Immobiliare Directory Locale',
      description: 'Ingestione batch da cartella locale con validazione streaming e quarantena righe sporche.',
      connector: 'local_dir',
      format: 'csv',
      schedule: '0 2 * * *',
      endpointOrPath: './tests/fixtures/sample_real_estate_dirty.csv',
      targetTable: 'real_estate_assets',
      conflictKey: 'asset_code',
      batchSize: 500,
    },
  ];

  for (const src of defaultSources) {
    await handle.db
      .insert(collectorSources)
      .values({
        id: src.id,
        tenantId: DEFAULT_WORKSPACE_ID,
        name: src.name,
        description: src.description,
        connector: src.connector,
        format: src.format,
        schedule: src.schedule,
        endpointOrPath: src.endpointOrPath,
        targetTable: src.targetTable,
        conflictKey: src.conflictKey,
        batchSize: src.batchSize,
        enabled: true,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();
  }
}

export async function runMigrations(options: RunMigrationsOptions = {}): Promise<MigrationRunResult> {
  const handle = options.handle ?? (await getDbHandle());
  const migrationsFolder = options.migrationsFolder ?? resolveDefaultMigrationsFolder();
  const demoTablesEnabled = shouldSeedDemoTables(handle.driver, options.seedDemoTables);
  const seedSystemRecords = options.seedSystemRecords !== false;

  const pgLockClient = handle.driver === 'postgresql' && handle.pgPool ? await handle.pgPool.connect() : null;

  if (pgLockClient) {
    await pgLockClient.query('SELECT pg_advisory_lock(hashtext($1))', [MIGRATION_LOCK_KEY]);
  } else {
    await queryRaw(handle, 'SELECT pg_advisory_lock(hashtext($1))', [MIGRATION_LOCK_KEY]);
  }

  try {
    if (handle.driver === 'pglite' && handle.pgliteDb) {
      await migratePglite(handle.pgliteDb, { migrationsFolder });
    } else if (handle.driver === 'postgresql' && handle.pgDb) {
      await migrateNodePg(handle.pgDb, { migrationsFolder });
    } else {
      throw new Error(`Unsupported database driver state: ${handle.driver}`);
    }

    if (demoTablesEnabled) {
      const demoSqlPath = path.join(migrationsFolder, 'demo', '0001_demo_domain_tables.sql');
      if (fs.existsSync(demoSqlPath)) {
        const demoSql = fs.readFileSync(demoSqlPath, 'utf8');
        await execRawSql(handle, demoSql);
      }
    }

    if (seedSystemRecords) {
      await seedCoreWorkspaceAndRoles(handle);
      if (!options.handle) {
        await ensureEncryptionKeyRingLoaded(true);
      }
    }

    const versionRows = await queryRaw<{ version: string }>(handle, 'SELECT version() AS version');
    const migRows = await queryRaw<{ count: string | number }>(
      handle,
      'SELECT COUNT(*)::int AS count FROM drizzle.__drizzle_migrations',
    );

    return {
      driver: handle.driver,
      serverVersion: versionRows[0]?.version ?? 'PostgreSQL 18',
      migrationsAppliedCount: Number(migRows[0]?.count ?? 0),
      demoTablesEnabled,
    };
  } finally {
    try {
      if (pgLockClient) {
        await pgLockClient.query('SELECT pg_advisory_unlock(hashtext($1))', [MIGRATION_LOCK_KEY]);
      } else {
        await queryRaw(handle, 'SELECT pg_advisory_unlock(hashtext($1))', [MIGRATION_LOCK_KEY]);
      }
    } catch {
      // Ignore unlock failure if connection already closed
    } finally {
      pgLockClient?.release();
    }
  }
}

export function shouldMigrateOnStart(driver: DbDriver): boolean {
  const raw = process.env.MIGRATE_ON_START?.trim().toLowerCase();
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  return driver === 'pglite';
}

async function runCli(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  if (args.has('--reset')) {
    const dataDir = resolvePgliteDataDir();
    if (dataDir !== 'memory://' && fs.existsSync(dataDir)) {
      const lockPath = path.join(dataDir, '.pglite.lock');
      if (fs.existsSync(lockPath)) {
        throw new Error(
          `Cannot reset PGlite directory '${dataDir}' while lockfile exists (${lockPath}). Stop the running server first.`,
        );
      }
      fs.rmSync(dataDir, { recursive: true, force: true });
      console.log(`[db:reset] Removed local PGlite data directory: ${dataDir}`);
    }
  }

  try {
    const result = await runMigrations();
    console.log(
      `[db:migrate] driver=${result.driver} migrations=${result.migrationsAppliedCount} demoTables=${result.demoTablesEnabled} version="${result.serverVersion}"`,
    );
  } finally {
    await closeDb();
  }
}

const isDirectExecution =
  typeof process.argv[1] === 'string' && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

/**
 * Drizzle wraps database errors as "Failed query: <sql>", which hides the reason.
 * Surface the PostgreSQL message and hint so an operator can act on them.
 */
function describeMigrationError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = err.cause as { message?: string; hint?: string } | undefined;
  if (!cause?.message) return err.message;
  return cause.hint ? `${cause.message}\nHint: ${cause.hint}` : cause.message;
}

if (isDirectExecution) {
  runCli().catch((err) => {
    console.error('[db:migrate] Failed:', describeMigrationError(err));
    process.exit(1);
  });
}
