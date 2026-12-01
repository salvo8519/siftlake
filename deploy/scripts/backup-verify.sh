#!/usr/bin/env bash
set -euo pipefail

# Universal Data Collector v3 — Automated Encrypted Backup & Restore Verification Script (Milestone 5)
BACKUP_DIR="${COLLECTOR_BACKUP_DIR:-./data/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "${BACKUP_DIR}"

if [ -n "${COLLECTOR_POSTGRES_DSN:-}" ]; then
  OUT_FILE="${BACKUP_DIR}/pg_${STAMP}.sql.gz.enc"
  echo "[backup] Dumping PostgreSQL database..."
  pg_dump "${COLLECTOR_POSTGRES_DSN}" | gzip -9 | openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:COLLECTOR_MASTER_KEY -out "${OUT_FILE}"
  sha256sum "${OUT_FILE}" > "${OUT_FILE}.sha256"
  echo "[verify] Checking SHA-256 checksum & decryption readability..."
  sha256sum -c "${OUT_FILE}.sha256"
  openssl enc -d -aes-256-cbc -pbkdf2 -pass env:COLLECTOR_MASTER_KEY -in "${OUT_FILE}" | gunzip -t
  echo "[ok] PostgreSQL backup verified: ${OUT_FILE}"
elif [ -f "${CONSOLE_SQLITE_PATH:-./data/collector_console.db}" ]; then
  echo "[backup] Triggering control-plane encrypted snapshot via Node backup engine..."
  npx tsx -e "import { backupManager } from './server/backups.js'; const s = backupManager.createEncryptedBackup('default', 'full', 'cronjob'); const v = backupManager.verifyBackupRestore('default', s.id); console.log(JSON.stringify({ snapshot: s.id, verified: v.ok, detail: v.ok ? v.detail : v.error })); if (!v.ok) process.exit(1);"
else
  echo "[error] No PostgreSQL DSN or SQLite DB found for backup."
  exit 1
fi

find "${BACKUP_DIR}" -type f -name "*.enc" -mtime +"${RETENTION_DAYS}" -delete || true
echo "[done] Backup & restore verification completed."
