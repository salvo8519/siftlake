import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzleNodePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePglite, type PgliteDatabase } from 'drizzle-orm/pglite';
import fs from 'fs';
import path from 'path';
import pg from 'pg';
import * as schema from './schema/index.js';

export type DbDriver = 'pglite' | 'postgresql';
export type AppDb = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface DbHandle {
  driver: DbDriver;
  db: AppDb;
  pgliteDb?: PgliteDatabase<typeof schema>;
  pgDb?: NodePgDatabase<typeof schema>;
  pgliteClient?: PGlite;
  pgPool?: pg.Pool;
  dataDir?: string;
  lockFilePath?: string;
}

export interface CreateDbHandleOptions {
  databaseUrl?: string;
  pgliteDataDir?: string;
  forceDriver?: DbDriver;
}

export function resolveDatabaseUrl(explicitUrl?: string): string {
  const candidate = (explicitUrl ?? process.env.DATABASE_URL ?? process.env.COLLECTOR_POSTGRES_DSN ?? '').trim();
  if (candidate.startsWith('postgres://') || candidate.startsWith('postgresql://')) {
    return candidate;
  }
  return '';
}

export function resolvePgliteDataDir(explicitDir?: string): string {
  const raw = (explicitDir ?? process.env.PGLITE_DATA_DIR ?? './data/pglite').trim();
  if (raw === 'memory://' || raw === ':memory:') {
    return 'memory://';
  }
  return path.resolve(process.cwd(), raw);
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return code === 'EPERM';
  }
}

function acquirePgliteLock(dataDir: string): string {
  fs.mkdirSync(dataDir, { recursive: true });
  const lockPath = path.join(dataDir, '.pglite.lock');
  const payload = JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() });

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(lockPath, payload, { flag: 'wx', encoding: 'utf8' });
      return lockPath;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'EEXIST') throw err;
      try {
        const existing = JSON.parse(fs.readFileSync(lockPath, 'utf8')) as { pid?: number };
        const holderPid = Number(existing.pid);
        if (holderPid === process.pid) {
          return lockPath;
        }
        if (isProcessAlive(holderPid)) {
          throw new Error(
            `PGlite data directory '${dataDir}' is already locked by running process PID ${holderPid}. Stop the running server before invoking 'npm run db:migrate' in PGlite mode, or use MIGRATE_ON_START=true.`,
          );
        }
        // Stale lockfile left by a crashed process: remove and retry once
        fs.unlinkSync(lockPath);
      } catch (readErr) {
        if (readErr instanceof Error && readErr.message.includes('already locked')) {
          throw readErr;
        }
        try {
          fs.unlinkSync(lockPath);
        } catch {
          // Ignore race during stale lock cleanup
        }
      }
    }
  }

  throw new Error(`Unable to acquire PGlite lockfile at '${lockPath}'.`);
}

function releasePgliteLock(lockFilePath?: string): void {
  if (!lockFilePath) return;
  try {
    if (fs.existsSync(lockFilePath)) {
      const existing = JSON.parse(fs.readFileSync(lockFilePath, 'utf8')) as { pid?: number };
      if (Number(existing.pid) === process.pid) {
        fs.unlinkSync(lockFilePath);
      }
    }
  } catch {
    // Ignore cleanup errors during shutdown
  }
}

export async function createDbHandle(options: CreateDbHandleOptions = {}): Promise<DbHandle> {
  const databaseUrl = options.forceDriver === 'pglite' ? '' : resolveDatabaseUrl(options.databaseUrl);
  const usePostgres = options.forceDriver === 'postgresql' || Boolean(databaseUrl);

  if (usePostgres) {
    if (!databaseUrl) {
      throw new Error('PostgreSQL driver requested, but DATABASE_URL is not configured.');
    }
    const maxConnections = Math.max(2, Math.min(100, Number(process.env.PG_POOL_MAX) || 20));
    const pgPool = new pg.Pool({
      connectionString: databaseUrl,
      max: maxConnections,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
    const pgDb = drizzleNodePg(pgPool, { schema });
    return {
      driver: 'postgresql',
      db: pgDb as unknown as AppDb,
      pgDb,
      pgPool,
    };
  }

  const dataDir = resolvePgliteDataDir(options.pgliteDataDir);
  let lockFilePath: string | undefined;
  let pgliteClient: PGlite;

  if (dataDir === 'memory://') {
    pgliteClient = new PGlite();
  } else {
    lockFilePath = acquirePgliteLock(dataDir);
    try {
      pgliteClient = new PGlite(dataDir);
    } catch (err) {
      releasePgliteLock(lockFilePath);
      throw err;
    }
  }

  try {
    await pgliteClient.waitReady;
  } catch (err) {
    releasePgliteLock(lockFilePath);
    throw err;
  }

  const pgliteDb = drizzlePglite(pgliteClient, { schema });
  return {
    driver: 'pglite',
    db: pgliteDb as unknown as AppDb,
    pgliteDb,
    pgliteClient,
    dataDir,
    lockFilePath,
  };
}

export async function closeDbHandle(handle: DbHandle): Promise<void> {
  if (handle.driver === 'postgresql' && handle.pgPool) {
    await handle.pgPool.end();
    return;
  }
  if (handle.driver === 'pglite' && handle.pgliteClient) {
    try {
      await handle.pgliteClient.close();
    } finally {
      releasePgliteLock(handle.lockFilePath);
    }
  }
}

export async function execRawSql(handle: DbHandle, sqlText: string): Promise<void> {
  if (handle.driver === 'pglite' && handle.pgliteClient) {
    await handle.pgliteClient.exec(sqlText);
    return;
  }
  if (handle.driver === 'postgresql' && handle.pgPool) {
    const client = await handle.pgPool.connect();
    try {
      await client.query(sqlText);
    } finally {
      client.release();
    }
    return;
  }
  throw new Error('Database handle is not initialized.');
}

export async function queryRaw<T extends Record<string, unknown> = Record<string, unknown>>(
  handle: DbHandle,
  sqlText: string,
  params: unknown[] = [],
): Promise<T[]> {
  if (handle.driver === 'pglite' && handle.pgliteClient) {
    const res = await handle.pgliteClient.query<T>(sqlText, params);
    return res.rows;
  }
  if (handle.driver === 'postgresql' && handle.pgPool) {
    const res = await handle.pgPool.query<T>(sqlText, params);
    return res.rows;
  }
  throw new Error('Database handle is not initialized.');
}

let singletonHandle: DbHandle | null = null;
let singletonPromise: Promise<DbHandle> | null = null;

export async function getDbHandle(): Promise<DbHandle> {
  if (singletonHandle) return singletonHandle;
  if (!singletonPromise) {
    singletonPromise = createDbHandle()
      .then((handle) => {
        singletonHandle = handle;
        return handle;
      })
      .catch((err) => {
        singletonPromise = null;
        throw err;
      });
  }
  return singletonPromise;
}

export async function getDb(): Promise<AppDb> {
  const handle = await getDbHandle();
  return handle.db;
}

const closeHooks = new Set<() => void>();

export function onDbClose(cb: () => void): void {
  closeHooks.add(cb);
}

export async function closeDb(): Promise<void> {
  const handle = singletonHandle;
  singletonHandle = null;
  singletonPromise = null;
  for (const cb of closeHooks) {
    try {
      cb();
    } catch {
      // Ignore cache reset hook failures
    }
  }
  if (handle) {
    await closeDbHandle(handle);
  }
}
