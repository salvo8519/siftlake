import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { DatabaseSync } from 'node:sqlite';
import { getConsoleDb } from './db.js';
import { ensureActiveKeyVersion, getRootSecretMaterial } from './crypto.js';

export type BackupTarget = 'sqlite_console' | 'postgres' | 'rustfs' | 'full';

export interface BackupSnapshotRecord {
  id: string;
  tenantId: string;
  target: BackupTarget;
  storageUri: string;
  checksumSha256: string;
  sizeBytes: number;
  encrypted: boolean;
  keyVersion: number;
  status: 'COMPLETED' | 'FAILED';
  restoreVerified: boolean;
  restoreVerifiedAt: string | null;
  restoreDetail: string | null;
  createdBy: string;
  createdAt: string;
}

const BACKUP_MAGIC = Buffer.from('UDCBK2', 'ascii');

function deriveBackupEncryptionKey(keyVersion: number): Buffer {
  const db = getConsoleDb();
  const row = db.prepare('SELECT salt FROM encryption_keys WHERE version = ?').get(keyVersion) as
    | { salt: string }
    | undefined;
  const root = getRootSecretMaterial();
  return crypto
    .createHash('sha256')
    .update(`udc:backup:v2:${keyVersion}:${row?.salt ?? 'default'}:${root}`, 'utf8')
    .digest();
}

function getBackupDirectory(): string {
  const dir = path.resolve(process.cwd(), process.env.COLLECTOR_BACKUP_DIR?.trim() || './data/backups');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function resolveConsoleSqlitePath(): string {
  return path.resolve(process.cwd(), process.env.CONSOLE_SQLITE_PATH?.trim() || './data/collector_console.db');
}

class VerifiedBackupManager {
  public listSnapshots(tenantId: string): BackupSnapshotRecord[] {
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT * FROM backup_snapshots WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 50')
      .all(tenantId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      tenantId: String(r.tenant_id),
      target: String(r.target) as BackupTarget,
      storageUri: String(r.storage_uri),
      checksumSha256: String(r.checksum_sha256),
      sizeBytes: Number(r.size_bytes ?? 0),
      encrypted: Boolean(r.encrypted),
      keyVersion: Number(r.key_version ?? 1),
      status: (String(r.status) === 'FAILED' ? 'FAILED' : 'COMPLETED') as 'COMPLETED' | 'FAILED',
      restoreVerified: Boolean(r.restore_verified),
      restoreVerifiedAt: r.restore_verified_at ? String(r.restore_verified_at) : null,
      restoreDetail: r.restore_detail ? String(r.restore_detail) : null,
      createdBy: String(r.created_by ?? 'system'),
      createdAt: String(r.created_at),
    }));
  }

  /**
   * Creates a real gzipped + AES-256-GCM encrypted backup snapshot of the active SQLite WAL DB
   * (with safe checkpointing) and persists checksum + metadata.
   */
  public createEncryptedBackup(
    tenantId: string,
    target: BackupTarget,
    actor: string,
  ): BackupSnapshotRecord {
    const db = getConsoleDb();
    const activeKey = ensureActiveKeyVersion();
    const id = `bkp-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${crypto.randomBytes(3).toString('hex')}`;
    const now = new Date().toISOString();
    const backupDir = getBackupDirectory();
    const filePath = path.join(backupDir, `${id}.udcbkp`);

    // Ensure WAL changes are flushed before snapshot copy
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore checkpoint busy
    }

    const dbPath = resolveConsoleSqlitePath();
    const rawBytes = fs.readFileSync(dbPath);
    const compressed = zlib.gzipSync(rawBytes, { level: 6 });

    const key = deriveBackupEncryptionKey(activeKey.version);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
    const tag = cipher.getAuthTag();

    const verBuf = Buffer.alloc(4);
    verBuf.writeUInt32BE(activeKey.version, 0);
    const artifact = Buffer.concat([BACKUP_MAGIC, verBuf, iv, tag, ciphertext]);
    fs.writeFileSync(filePath, artifact);

    const checksumSha256 = crypto.createHash('sha256').update(artifact).digest('hex');

    db.prepare(
      `INSERT INTO backup_snapshots
        (id, tenant_id, target, storage_uri, checksum_sha256, size_bytes, encrypted, key_version, status, restore_verified, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, 'COMPLETED', 0, ?, ?)`,
    ).run(id, tenantId, target, filePath, checksumSha256, artifact.length, activeKey.version, actor, now);

    return this.listSnapshots(tenantId).find((s) => s.id === id)!;
  }

  /**
   * Real Restore Verification: validates SHA-256 checksum, decrypts AES-256-GCM artifact,
   * decompresses into an isolated temporary SQLite database, executes PRAGMA integrity_check
   * and verifies core schema & source row counts, then cleans up the temp file.
   */
  public verifyBackupRestore(
    tenantId: string,
    backupId: string,
  ): { ok: true; snapshot: BackupSnapshotRecord; detail: string } | { ok: false; error: string } {
    const snapshot = this.listSnapshots(tenantId).find((s) => s.id === backupId);
    if (!snapshot) return { ok: false, error: `Snapshot backup '${backupId}' non trovato.` };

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
      const key = deriveBackupEncryptionKey(keyVersion);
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

    const tempPath = path.join(os.tmpdir(), `udc-restore-verify-${backupId}-${Date.now()}.db`);
    let detail = '';
    try {
      fs.writeFileSync(tempPath, restoredBytes);
      const testDb = new DatabaseSync(tempPath, { readOnly: true });
      try {
        const integrity = testDb.prepare('PRAGMA integrity_check;').get() as { integrity_check: string };
        if (integrity?.integrity_check !== 'ok') {
          return { ok: false, error: `PRAGMA integrity_check fallito: ${integrity?.integrity_check}` };
        }
        const schemasCnt = Number((testDb.prepare('SELECT COUNT(*) AS c FROM dataset_schemas').get() as { c: number }).c);
        const sourcesCnt = Number((testDb.prepare('SELECT COUNT(*) AS c FROM collector_sources').get() as { c: number }).c);
        const recordsCnt = Number((testDb.prepare('SELECT COUNT(*) AS c FROM dataset_records').get() as { c: number }).c);
        const auditCnt = Number((testDb.prepare('SELECT COUNT(*) AS c FROM audit_logs').get() as { c: number }).c);
        detail = `SHA-256 OK · AES-256-GCM (v${keyVersion}) OK · PRAGMA integrity_check=ok · Tabelle verificate: ${schemasCnt} schemi, ${sourcesCnt} sorgenti, ${recordsCnt} record dataset, ${auditCnt} eventi audit.`;
      } finally {
        testDb.close();
      }
    } finally {
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // ignore temp cleanup error
      }
    }

    const now = new Date().toISOString();
    const db = getConsoleDb();
    db.prepare(
      `UPDATE backup_snapshots
       SET restore_verified = 1, restore_verified_at = ?, restore_detail = ?
       WHERE tenant_id = ? AND id = ?`,
    ).run(now, detail, tenantId, backupId);

    const updated = this.listSnapshots(tenantId).find((s) => s.id === backupId)!;
    return { ok: true, snapshot: updated, detail };
  }
}

export const backupManager = new VerifiedBackupManager();
