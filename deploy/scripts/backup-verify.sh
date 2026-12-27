#!/usr/bin/env bash
set -euo pipefail

# SiftLake v5.0.0 — Automated Encrypted Backup & Restore Verification Script
BACKUP_DIR="${COLLECTOR_BACKUP_DIR:-./data/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
PG_DSN="${DATABASE_URL:-${COLLECTOR_POSTGRES_DSN:-}}"
ENC_KEY="${COLLECTOR_ENCRYPTION_KEY:-${COLLECTOR_MASTER_KEY:-}}"
mkdir -p "${BACKUP_DIR}"

if [ -n "${PG_DSN}" ] && [ -n "${ENC_KEY}" ] && command -v pg_dump >/dev/null 2>&1; then
  OUT_FILE="${BACKUP_DIR}/pg_${STAMP}.sql.gz.enc"
  echo "[backup] Dumping PostgreSQL 18 database..."
  COLLECTOR_BACKUP_PASSPHRASE="${ENC_KEY}" pg_dump "${PG_DSN}" \
    | gzip -9 \
    | COLLECTOR_BACKUP_PASSPHRASE="${ENC_KEY}" openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:COLLECTOR_BACKUP_PASSPHRASE -out "${OUT_FILE}"
  sha256sum "${OUT_FILE}" > "${OUT_FILE}.sha256"
  echo "[verify] Checking SHA-256 checksum & decryption readability..."
  sha256sum -c "${OUT_FILE}.sha256"
  COLLECTOR_BACKUP_PASSPHRASE="${ENC_KEY}" openssl enc -d -aes-256-cbc -pbkdf2 -pass env:COLLECTOR_BACKUP_PASSPHRASE -in "${OUT_FILE}" | gunzip -t
  echo "[ok] PostgreSQL backup verified: ${OUT_FILE}"
else
  echo "[backup] Triggering encrypted PostgreSQL logical snapshot & ephemeral PGlite restore verification..."
  npx tsx -e "import { backupManager } from './server/backups.js'; import { closeDb } from './server/db/client.js'; (async () => { try { const s = await backupManager.createEncryptedBackup('default', 'full', 'cronjob'); const v = await backupManager.verifyBackupRestore('default', s.id); console.log(JSON.stringify({ snapshot: s.id, verified: v.ok, detail: v.ok ? v.detail : v.error })); if (!v.ok) process.exitCode = 1; } finally { await closeDb(); } })();"
fi

find "${BACKUP_DIR}" -type f -name "*.enc" -mtime +"${RETENTION_DAYS}" -delete || true
echo "[done] Backup & restore verification completed."
