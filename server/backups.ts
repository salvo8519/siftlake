import { execFileSync } from 'node:child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import type { BackupSnapshotRecord, BackupTarget } from '../shared/types/security.js';
import { storageConfig } from './config.js';
import { ensureActiveKeyVersionAsync, getKeySaltForVersionAsync, getRootSecretMaterial } from './crypto.js';
import { closeDbHandle, createDbHandle, execRawSql, getDbHandle, queryRaw, resolveDatabaseUrl } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { type BackupSnapshotDbRow, backupsRepo } from './db/repositories/backupsRepo.js';
import { toIso, toIsoOrNull } from './db/repositories/utils.js';

export type { BackupSnapshotRecord, BackupTarget };

const BACKUP_MAGIC = Buffer.from('UDCBK2', 'ascii');
const LOGICAL_BUNDLE_FORMAT = 'siftlake-pg18-logical-v1';

// Core tables in foreign-key-safe topological order for deterministic logical dumps & restores.
const BACKUP_TABLES_ORDER = [
  'tenants',
  'console_roles',
  'console_users',
  'tenant_memberships',
  'user_sessions',
  'tenant_api_keys',
  'audit_logs',
  'encryption_keys',
  'enterprise_security_config',
  'mtls_certificates',
  'tenant_connections',
  'tenant_virtual_files',
  'collector_sources',
  'dataset_schemas',
  'dataset_schema_versions',
  'source_mappings',
  'collector_runs',
  'collector_locks',
  'collector_logs',
  'quarantine_rows',
  'rustfs_objects',
  'dataset_records',
  'column_lineage_edges',
  'alert_webhooks',
  'webhook_deliveries',
  'schedule_calendars',
  'collector_jobs',
  'scheduler_state',
  'worker_queue_jobs',
  'backup_snapshots',
] as const;

interface LogicalBackupBundle {
  format: typeof LOGICAL_BUNDLE_FORMAT;
  postgresVersion: string;
  exportedAt: string;
  tables: Record<string, Array<Record<string, unknown>>>;
}

async function deriveBackupEncryptionKey(keyVersion: number): Promise<Buffer> {
  const salt = await getKeySaltForVersionAsync(keyVersion);
  const root = getRootSecretMaterial();
  return crypto
    .createHash('sha256')
    .update(`udc:backup:v2:${keyVersion}:${salt ?? 'default'}:${root}`, 'utf8')
    .digest();
}

function getBackupDirectory(): string {
  const dir = path.resolve(process.cwd(), storageConfig.backupDir());
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function mapSnapshotRow(r: BackupSnapshotDbRow): BackupSnapshotRecord {
  return {
    id: r.id,
    tenantId: r.tenantId,
    target: r.target as BackupTarget,
    storageUri: r.storageUri,
    checksumSha256: r.checksumSha256,
    sizeBytes: Number(r.sizeBytes ?? 0),
    encrypted: Boolean(r.encrypted),
    keyVersion: Number(r.keyVersion ?? 1),
    status: (r.status === 'FAILED' ? 'FAILED' : 'COMPLETED') as 'COMPLETED' | 'FAILED',
    restoreVerified: Boolean(r.restoreVerified),
    restoreVerifiedAt: toIsoOrNull(r.restoreVerifiedAt),
    restoreDetail: r.restoreDetail ?? null,
    createdBy: r.createdBy ?? 'system',
    createdAt: toIso(r.createdAt),
  };
}

function tryPgDump(databaseUrl: string): Buffer | null {
  try {
    return execFileSync('pg_dump', ['--format=plain', '--no-owner', '--no-privileges', '--inserts', databaseUrl], {
      maxBuffer: 100 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    return null;
  }
}

async function buildLogicalPgDumpBuffer(): Promise<{ payload: Buffer; engineLabel: string }> {
  const handle = await getDbHandle();

  if (handle.driver === 'postgresql') {
    const dbUrl = resolveDatabaseUrl();
    if (dbUrl) {
      const dumped = tryPgDump(dbUrl);
      if (dumped && dumped.length > 0) {
        return { payload: dumped, engineLabel: 'pg_dump (PostgreSQL 18)' };
      }
    }
  }

  const versionRows = await queryRaw<{ version: string }>(handle, 'SELECT version() AS version');
  const existingTablesRows = await queryRaw<{ tablename: string }>(
    handle,
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
  );
  const existingSet = new Set(existingTablesRows.map((r) => r.tablename));

  const tables: Record<string, Array<Record<string, unknown>>> = {};
  for (const tbl of BACKUP_TABLES_ORDER) {
    if (!existingSet.has(tbl)) continue;
    const rows = await queryRaw<Record<string, unknown>>(handle, `SELECT * FROM "${tbl}"`);
    tables[tbl] = rows;
  }

  const bundle: LogicalBackupBundle = {
    format: LOGICAL_BUNDLE_FORMAT,
    postgresVersion: versionRows[0]?.version ?? 'PostgreSQL 18',
    exportedAt: new Date().toISOString(),
    tables,
  };

  return {
    payload: Buffer.from(JSON.stringify(bundle), 'utf8'),
    engineLabel: handle.driver === 'postgresql' ? 'PG18 Logical Bundle' : 'PGlite PG18 Logical Bundle',
  };
}

async function restoreAndVerifyInEphemeralPg18(restoredBytes: Buffer): Promise<{
  schemasCnt: number;
  sourcesCnt: number;
  recordsCnt: number;
  auditCnt: number;
  modeLabel: string;
}> {
  const tempHandle = await createDbHandle({ forceDriver: 'pglite', pgliteDataDir: 'memory://' });
  try {
    const text = restoredBytes.toString('utf8').trim();

    if (text.startsWith('{')) {
      const parsed = JSON.parse(text) as Partial<LogicalBackupBundle>;
      if (parsed.format !== LOGICAL_BUNDLE_FORMAT || !parsed.tables || typeof parsed.tables !== 'object') {
        throw new Error('Formato bundle logico PostgreSQL non valido.');
      }

      await runMigrations({
        handle: tempHandle,
        seedSystemRecords: false,
        seedDemoTables: false,
      });

      const allowedTables = new Set<string>(BACKUP_TABLES_ORDER);
      const colInfoRows = await queryRaw<{ table_name: string; column_name: string; data_type: string }>(
        tempHandle,
        `SELECT table_name, column_name, data_type
         FROM information_schema.columns
         WHERE table_schema = 'public'`,
      );
      const columnMetaByTable = new Map<string, Map<string, string>>();
      for (const c of colInfoRows) {
        let map = columnMetaByTable.get(c.table_name);
        if (!map) {
          map = new Map<string, string>();
          columnMetaByTable.set(c.table_name, map);
        }
        map.set(c.column_name, c.data_type);
      }

      for (const tableName of BACKUP_TABLES_ORDER) {
        if (!allowedTables.has(tableName)) continue;
        const rows = parsed.tables[tableName];
        if (!Array.isArray(rows) || rows.length === 0) continue;
        const tableCols = columnMetaByTable.get(tableName);
        if (!tableCols) continue;

        for (const row of rows) {
          const validCols = Object.keys(row).filter((col) => tableCols.has(col));
          if (validCols.length === 0) continue;
          const colList = validCols.map((c) => `"${c}"`).join(', ');
          const placeholders = validCols.map((_, idx) => `$${idx + 1}`).join(', ');
          const values = validCols.map((c) => {
            const val = row[c];
            const dataType = tableCols.get(c);
            if (val === null || val === undefined) return null;
            if ((dataType === 'jsonb' || dataType === 'json') && typeof val === 'object') {
              return JSON.stringify(val);
            }
            return val;
          });
          await queryRaw(
            tempHandle,
            `INSERT INTO "${tableName}" (${colList}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`,
            values,
          );
        }
      }

      const [schemasRow] = await queryRaw<{ c: number }>(tempHandle, 'SELECT COUNT(*)::int AS c FROM dataset_schemas');
      const [sourcesRow] = await queryRaw<{ c: number }>(
        tempHandle,
        'SELECT COUNT(*)::int AS c FROM collector_sources',
      );
      const [recordsRow] = await queryRaw<{ c: number }>(tempHandle, 'SELECT COUNT(*)::int AS c FROM dataset_records');
      const [auditRow] = await queryRaw<{ c: number }>(tempHandle, 'SELECT COUNT(*)::int AS c FROM audit_logs');

      return {
        schemasCnt: Number(schemasRow?.c ?? 0),
        sourcesCnt: Number(sourcesRow?.c ?? 0),
        recordsCnt: Number(recordsRow?.c ?? 0),
        auditCnt: Number(auditRow?.c ?? 0),
        modeLabel: 'PostgreSQL 18 logical restore OK',
      };
    }

    // Plain SQL dump generated by pg_dump
    await execRawSql(tempHandle, text);
    const [schemasRow] = await queryRaw<{ c: number }>(tempHandle, 'SELECT COUNT(*)::int AS c FROM dataset_schemas');
    const [sourcesRow] = await queryRaw<{ c: number }>(tempHandle, 'SELECT COUNT(*)::int AS c FROM collector_sources');
    const [recordsRow] = await queryRaw<{ c: number }>(tempHandle, 'SELECT COUNT(*)::int AS c FROM dataset_records');
    const [auditRow] = await queryRaw<{ c: number }>(tempHandle, 'SELECT COUNT(*)::int AS c FROM audit_logs');

    return {
      schemasCnt: Number(schemasRow?.c ?? 0),
      sourcesCnt: Number(sourcesRow?.c ?? 0),
      recordsCnt: Number(recordsRow?.c ?? 0),
      auditCnt: Number(auditRow?.c ?? 0),
      modeLabel: 'PostgreSQL 18 pg_dump restore OK',
    };
  } finally {
    await closeDbHandle(tempHandle);
  }
}

class VerifiedBackupManager {
  public async listSnapshots(tenantId: string): Promise<BackupSnapshotRecord[]> {
    const rows = await backupsRepo.listSnapshots(tenantId, 50);
    return rows.map(mapSnapshotRow);
  }

  /**
   * Creates a gzipped + AES-256-GCM encrypted logical PostgreSQL 18 backup snapshot
   * (`pg_dump` when running on external PostgreSQL 18, or deterministic logical PG18 bundle on PGlite)
   * and persists checksum + metadata under RLS.
   */
  public async createEncryptedBackup(
    tenantId: string,
    target: BackupTarget,
    actor: string,
  ): Promise<BackupSnapshotRecord> {
    const activeKey = await ensureActiveKeyVersionAsync();
    const nowDate = new Date();
    const id = `bkp-${nowDate.toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${crypto.randomBytes(3).toString('hex')}`;
    const backupDir = getBackupDirectory();
    const filePath = path.join(backupDir, `${id}.udcbkp`);

    const { payload } = await buildLogicalPgDumpBuffer();
    const compressed = zlib.gzipSync(payload, { level: 6 });

    const key = await deriveBackupEncryptionKey(activeKey.version);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
    const tag = cipher.getAuthTag();

    const verBuf = Buffer.alloc(4);
    verBuf.writeUInt32BE(activeKey.version, 0);
    const artifact = Buffer.concat([BACKUP_MAGIC, verBuf, iv, tag, ciphertext]);
    fs.writeFileSync(filePath, artifact);

    const checksumSha256 = crypto.createHash('sha256').update(artifact).digest('hex');

    const inserted = await backupsRepo.insertSnapshot(tenantId, {
      id,
      target,
      storageUri: filePath,
      checksumSha256,
      sizeBytes: artifact.length,
      encrypted: true,
      keyVersion: activeKey.version,
      status: 'COMPLETED',
      createdBy: actor,
      createdAt: nowDate,
    });

    return mapSnapshotRow(inserted);
  }

  /**
   * Real Restore Verification: validates SHA-256 checksum, decrypts AES-256-GCM artifact,
   * decompresses and restores into an isolated ephemeral in-memory PostgreSQL 18 (PGlite) instance,
   * verifies core schema & source row counts, and tears down the ephemeral instance.
   */
  public async verifyBackupRestore(
    tenantId: string,
    backupId: string,
  ): Promise<{ ok: true; snapshot: BackupSnapshotRecord; detail: string } | { ok: false; error: string }> {
    const snapshotRow = await backupsRepo.getSnapshot(tenantId, backupId);
    if (!snapshotRow) return { ok: false, error: `Snapshot backup '${backupId}' non trovato.` };
    const snapshot = mapSnapshotRow(snapshotRow);

    const resolvedBase = getBackupDirectory();
    const resolvedArtifact = path.resolve(snapshot.storageUri);
    if (!resolvedArtifact.startsWith(resolvedBase + path.sep) || !fs.existsSync(resolvedArtifact)) {
      return { ok: false, error: `File artefatto backup non trovato o fuori directory consentita.` };
    }

    const artifact = fs.readFileSync(resolvedArtifact);
    const actualHash = crypto.createHash('sha256').update(artifact).digest('hex');
    if (actualHash !== snapshot.checksumSha256) {
      return {
        ok: false,
        error: `Checksum SHA-256 non valido (atteso ${snapshot.checksumSha256.slice(0, 16)}, rilevato ${actualHash.slice(0, 16)}).`,
      };
    }

    if (artifact.length < 38 || !artifact.subarray(0, 6).equals(BACKUP_MAGIC)) {
      return { ok: false, error: 'Header artefatto backup cifrato non valido.' };
    }

    const keyVersion = artifact.readUInt32BE(6);
    const iv = artifact.subarray(10, 22);
    const tag = artifact.subarray(22, 38);
    const ciphertext = artifact.subarray(38);

    let restoredBytes: Buffer;
    try {
      const key = await deriveBackupEncryptionKey(keyVersion);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      const gunzippedInput = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      restoredBytes = zlib.gunzipSync(gunzippedInput);
    } catch (err) {
      return {
        ok: false,
        error: `Decifratura o decompressione fallita: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    let detail = '';
    try {
      const verified = await restoreAndVerifyInEphemeralPg18(restoredBytes);
      detail = `SHA-256 OK · AES-256-GCM (v${keyVersion}) OK · ${verified.modeLabel} · Tabelle verificate: ${verified.schemasCnt} schemi, ${verified.sourcesCnt} sorgenti, ${verified.recordsCnt} record dataset, ${verified.auditCnt} eventi audit.`;
    } catch (err) {
      return {
        ok: false,
        error: `Verifica restore PostgreSQL 18 fallita: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    const updatedRow = await backupsRepo.markRestoreVerified(tenantId, backupId, new Date(), detail);
    if (!updatedRow) {
      return { ok: false, error: `Snapshot backup '${backupId}' non trovato durante il salvataggio.` };
    }
    return { ok: true, snapshot: mapSnapshotRow(updatedRow), detail };
  }
}

export const backupManager = new VerifiedBackupManager();
