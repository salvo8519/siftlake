import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';

export const DEFAULT_WORKSPACE_ID = 'default';
export const DEFAULT_WORKSPACE_NAME = 'SiftLake';

let dbInstance: DatabaseSync | null = null;
let dbInstancePath: string | null = null;

export function closeConsoleDb(): void {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // Ignore close errors on already-closed handle
    }
    dbInstance = null;
    dbInstancePath = null;
  }
}

export function getConsoleDb(): DatabaseSync {
  const configuredPath = process.env.CONSOLE_SQLITE_PATH?.trim() || './data/collector_console.db';
  const resolvedPath = path.resolve(process.cwd(), configuredPath);
  if (dbInstance && dbInstancePath === resolvedPath) return dbInstance;
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // Ignore close errors on already-closed handle
    }
    dbInstance = null;
    dbInstancePath = null;
  }

  const parentDir = path.dirname(resolvedPath);
  if (!fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  dbInstancePath = resolvedPath;
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS tenants (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      plan TEXT NOT NULL DEFAULT 'enterprise',
      region TEXT NOT NULL DEFAULT 'eu-west',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS console_roles (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      permissions_json TEXT NOT NULL,
      is_system INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS console_users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role_code TEXT NOT NULL DEFAULT 'operator',
      global_role TEXT NOT NULL DEFAULT 'member',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tenant_memberships (
      user_id TEXT NOT NULL REFERENCES console_users(id) ON DELETE CASCADE,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, tenant_id)
    );

    CREATE TABLE IF NOT EXISTS tenant_api_keys (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      scopes_json TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_used_at TEXT,
      expires_at TEXT,
      rate_limit_tier TEXT NOT NULL DEFAULT 'starter',
      rate_limit_per_min INTEGER NOT NULL DEFAULT 60,
      daily_quota INTEGER NOT NULL DEFAULT 10000,
      revoked INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_tenant_api_keys_hash ON tenant_api_keys(key_hash);
    CREATE INDEX IF NOT EXISTS idx_tenant_api_keys_tenant ON tenant_api_keys(tenant_id, revoked);

    CREATE TABLE IF NOT EXISTS tenant_connections (
      tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
      config_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tenant_virtual_files (
      id TEXT NOT NULL,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      source_id TEXT NOT NULL,
      connector TEXT NOT NULL,
      remote_path TEXT NOT NULL,
      filename TEXT NOT NULL,
      format TEXT NOT NULL,
      content TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (tenant_id, id)
    );

    CREATE INDEX IF NOT EXISTS idx_virtual_files_tenant_src ON tenant_virtual_files(tenant_id, source_id);

    CREATE TABLE IF NOT EXISTS collector_runs (
      run_id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      source_id TEXT NOT NULL,
      payload_sha256 TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT NOT NULL,
      status TEXT NOT NULL,
      rows_read INTEGER NOT NULL DEFAULT 0,
      rows_valid INTEGER NOT NULL DEFAULT 0,
      rows_quarantined INTEGER NOT NULL DEFAULT 0,
      error_summary TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_collector_runs_tenant_src ON collector_runs(tenant_id, source_id, started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_collector_runs_idempotency ON collector_runs(tenant_id, source_id, payload_sha256, status);

    CREATE TABLE IF NOT EXISTS collector_locks (
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      source_id TEXT NOT NULL,
      locked_by TEXT NOT NULL,
      acquired_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (tenant_id, source_id)
    );

    CREATE TABLE IF NOT EXISTS real_estate_assets (
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      asset_code TEXT NOT NULL,
      municipality_code TEXT NOT NULL,
      zone_code TEXT NOT NULL,
      property_type TEXT NOT NULL,
      area_sqm REAL NOT NULL,
      price_eur REAL NOT NULL,
      quote_date TEXT NOT NULL,
      source_run_id TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, asset_code)
    );

    CREATE INDEX IF NOT EXISTS idx_re_assets_tenant_muni ON real_estate_assets(tenant_id, municipality_code, zone_code);

    CREATE TABLE IF NOT EXISTS infrastructure_works (
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      work_code TEXT NOT NULL,
      contractor_name TEXT NOT NULL,
      category TEXT NOT NULL,
      progress_pct REAL NOT NULL,
      budget_eur REAL NOT NULL,
      reported_at TEXT NOT NULL,
      source_run_id TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, work_code)
    );

    CREATE INDEX IF NOT EXISTS idx_infra_works_tenant_cat ON infrastructure_works(tenant_id, category);

    CREATE TABLE IF NOT EXISTS quarantine_rows (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      run_id TEXT NOT NULL REFERENCES collector_runs(run_id) ON DELETE CASCADE,
      source_id TEXT NOT NULL,
      row_index INTEGER NOT NULL,
      error_code TEXT NOT NULL,
      error_detail TEXT NOT NULL,
      raw_record_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_quarantine_tenant_run ON quarantine_rows(tenant_id, run_id);

    CREATE TABLE IF NOT EXISTS rustfs_objects (
      uri TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      bucket TEXT NOT NULL,
      object_key TEXT NOT NULL,
      source_id TEXT NOT NULL,
      run_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      uploaded_at TEXT NOT NULL,
      preview TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_rustfs_tenant_time ON rustfs_objects(tenant_id, uploaded_at DESC);

    CREATE TABLE IF NOT EXISTS collector_sources (
      id TEXT NOT NULL,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      connector TEXT NOT NULL,
      format TEXT NOT NULL,
      schedule TEXT NOT NULL DEFAULT '0 */6 * * *',
      endpoint_or_path TEXT NOT NULL DEFAULT '',
      target_table TEXT NOT NULL,
      conflict_key TEXT NOT NULL,
      batch_size INTEGER NOT NULL DEFAULT 500,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, id)
    );

    CREATE INDEX IF NOT EXISTS idx_collector_sources_tenant ON collector_sources(tenant_id, enabled);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      actor_id TEXT NOT NULL,
      actor_username TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      detail_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_time ON audit_logs(tenant_id, id DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(tenant_id, action);

    CREATE TABLE IF NOT EXISTS collector_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      timestamp TEXT NOT NULL,
      level TEXT NOT NULL,
      component TEXT NOT NULL,
      source_id TEXT NOT NULL,
      run_id TEXT NOT NULL,
      msg TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_collector_logs_tenant ON collector_logs(tenant_id, id DESC);

    CREATE TABLE IF NOT EXISTS scheduler_state (
      tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
      enabled INTEGER NOT NULL DEFAULT 1,
      last_tick_at TEXT,
      total_scheduled_runs INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      jti TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES console_users(id) ON DELETE CASCADE,
      ip_address TEXT NOT NULL DEFAULT 'unknown',
      user_agent TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, revoked, expires_at);

    CREATE TABLE IF NOT EXISTS alert_webhooks (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      events_json TEXT NOT NULL,
      secret_enc TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_alert_webhooks_tenant ON alert_webhooks(tenant_id, enabled);

    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      webhook_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      status TEXT NOT NULL,
      http_status INTEGER,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      payload_preview TEXT NOT NULL DEFAULT '',
      error_message TEXT,
      delivered_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_tenant ON webhook_deliveries(tenant_id, id DESC);

    CREATE TABLE IF NOT EXISTS collector_jobs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      source_id TEXT NOT NULL,
      cron_expression TEXT NOT NULL DEFAULT '0 */6 * * *',
      mode TEXT NOT NULL DEFAULT 'latest',
      base_path TEXT NOT NULL DEFAULT '/',
      recursive INTEGER NOT NULL DEFAULT 1,
      include_regex TEXT NOT NULL DEFAULT '',
      exclude_regex TEXT NOT NULL DEFAULT '',
      file_formats_json TEXT NOT NULL DEFAULT '["csv"]',
      parser_options_json TEXT NOT NULL DEFAULT '{}',
      retry_max INTEGER NOT NULL DEFAULT 3,
      timeout_seconds INTEGER NOT NULL DEFAULT 60,
      enabled INTEGER NOT NULL DEFAULT 1,
      last_run_at TEXT,
      last_status TEXT,
      last_matched_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_collector_jobs_tenant ON collector_jobs(tenant_id, enabled, source_id);

    CREATE TABLE IF NOT EXISTS dataset_schemas (
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      primary_key_json TEXT NOT NULL DEFAULT '["id"]',
      fields_json TEXT NOT NULL DEFAULT '[]',
      cross_field_rules_json TEXT NOT NULL DEFAULT '[]',
      drift_policy TEXT NOT NULL DEFAULT 'IGNORE_EXTRA',
      quality_gate_json TEXT NOT NULL DEFAULT '{}',
      is_system INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, id)
    );

    CREATE INDEX IF NOT EXISTS idx_dataset_schemas_tenant ON dataset_schemas(tenant_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS dataset_records (
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      dataset_id TEXT NOT NULL,
      record_key TEXT NOT NULL,
      schema_version INTEGER NOT NULL DEFAULT 1,
      data_json TEXT NOT NULL,
      extra_json TEXT NOT NULL DEFAULT '{}',
      source_id TEXT NOT NULL,
      source_run_id TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, dataset_id, record_key)
    );

    CREATE INDEX IF NOT EXISTS idx_dataset_records_tenant_ds ON dataset_records(tenant_id, dataset_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS source_mappings (
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      source_id TEXT NOT NULL,
      mappings_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, source_id)
    );

    CREATE TABLE IF NOT EXISTS dataset_schema_versions (
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      schema_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      primary_key_json TEXT NOT NULL DEFAULT '["id"]',
      fields_json TEXT NOT NULL DEFAULT '[]',
      cross_field_rules_json TEXT NOT NULL DEFAULT '[]',
      drift_policy TEXT NOT NULL DEFAULT 'IGNORE_EXTRA',
      quality_gate_json TEXT NOT NULL DEFAULT '{}',
      change_summary TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT 'system',
      created_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, schema_id, version)
    );

    CREATE INDEX IF NOT EXISTS idx_schema_versions_tenant ON dataset_schema_versions(tenant_id, schema_id, version DESC);

    CREATE TABLE IF NOT EXISTS column_lineage_edges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      source_id TEXT NOT NULL,
      run_id TEXT NOT NULL,
      source_file TEXT NOT NULL,
      source_column TEXT NOT NULL,
      transform TEXT NOT NULL DEFAULT 'none',
      target_dataset_id TEXT NOT NULL,
      schema_version INTEGER NOT NULL DEFAULT 1,
      target_field TEXT NOT NULL,
      sample_count INTEGER NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_lineage_tenant_dataset ON column_lineage_edges(tenant_id, target_dataset_id, target_field, id DESC);

    CREATE TABLE IF NOT EXISTS encryption_keys (
      version INTEGER PRIMARY KEY,
      provider TEXT NOT NULL DEFAULT 'local_env',
      salt TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT 'system',
      created_at TEXT NOT NULL,
      retired_at TEXT
    );

    CREATE TABLE IF NOT EXISTS enterprise_security_config (
      tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
      oidc_json TEXT NOT NULL DEFAULT '{}',
      kms_json TEXT NOT NULL DEFAULT '{}',
      queue_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mtls_certificates (
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      service_key TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      cert_pem TEXT NOT NULL,
      key_pem_enc TEXT NOT NULL,
      ca_pem TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      issuer TEXT NOT NULL DEFAULT '',
      valid_from TEXT,
      valid_to TEXT,
      fingerprint_sha256 TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, service_key)
    );

    CREATE TABLE IF NOT EXISTS worker_queue_jobs (
      job_id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      source_id TEXT NOT NULL,
      run_id TEXT,
      subject TEXT NOT NULL DEFAULT 'udc.jobs.dispatch',
      payload_bytes INTEGER NOT NULL DEFAULT 0,
      execution_mode TEXT NOT NULL DEFAULT 'jetstream',
      status TEXT NOT NULL DEFAULT 'QUEUED',
      worker_id TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      payload_meta_json TEXT NOT NULL DEFAULT '{}',
      error_message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_worker_queue_tenant_status ON worker_queue_jobs(tenant_id, status, created_at DESC);

    CREATE TABLE IF NOT EXISTS backup_snapshots (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      target TEXT NOT NULL DEFAULT 'full',
      storage_uri TEXT NOT NULL,
      checksum_sha256 TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      encrypted INTEGER NOT NULL DEFAULT 1,
      key_version INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'COMPLETED',
      restore_verified INTEGER NOT NULL DEFAULT 0,
      restore_verified_at TEXT,
      restore_detail TEXT,
      created_by TEXT NOT NULL DEFAULT 'system',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_backup_snapshots_tenant ON backup_snapshots(tenant_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS schedule_calendars (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      timezone TEXT NOT NULL DEFAULT 'Europe/Rome',
      kind TEXT NOT NULL DEFAULT 'custom',
      rules_json TEXT NOT NULL DEFAULT '[]',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_schedule_calendars_tenant ON schedule_calendars(tenant_id, is_default DESC, created_at ASC);

    CREATE INDEX IF NOT EXISTS idx_re_assets_tenant_price ON real_estate_assets(tenant_id, price_eur DESC);
    CREATE INDEX IF NOT EXISTS idx_re_assets_tenant_quote ON real_estate_assets(tenant_id, quote_date DESC);
    CREATE INDEX IF NOT EXISTS idx_infra_works_tenant_budget ON infrastructure_works(tenant_id, budget_eur DESC);
  `);

  // Safe idempotent column migrations for existing SQLite databases
  const userCols = db.prepare('PRAGMA table_info(console_users)').all() as Array<{ name: string }>;
  const colNames = new Set(userCols.map((c) => c.name));
  if (!colNames.has('username')) {
    db.exec("ALTER TABLE console_users ADD COLUMN username TEXT NOT NULL DEFAULT '';");
  }
  if (!colNames.has('role_code')) {
    db.exec("ALTER TABLE console_users ADD COLUMN role_code TEXT NOT NULL DEFAULT 'operator';");
  }

  const quarCols = db.prepare('PRAGMA table_info(quarantine_rows)').all() as Array<{ name: string }>;
  const quarColNames = new Set(quarCols.map((c) => c.name));
  if (!quarColNames.has('resolution_status')) {
    db.exec("ALTER TABLE quarantine_rows ADD COLUMN resolution_status TEXT NOT NULL DEFAULT 'OPEN';");
  }
  if (!quarColNames.has('resolution_note')) {
    db.exec('ALTER TABLE quarantine_rows ADD COLUMN resolution_note TEXT;');
  }
  if (!quarColNames.has('resolved_by')) {
    db.exec('ALTER TABLE quarantine_rows ADD COLUMN resolved_by TEXT;');
  }
  if (!quarColNames.has('resolved_at')) {
    db.exec('ALTER TABLE quarantine_rows ADD COLUMN resolved_at TEXT;');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_quarantine_tenant_status ON quarantine_rows(tenant_id, resolution_status, id DESC);');

  const srcCols = db.prepare('PRAGMA table_info(collector_sources)').all() as Array<{ name: string }>;
  const srcColNames = new Set(srcCols.map((c) => c.name));
  if (!srcColNames.has('http_etag')) {
    db.exec('ALTER TABLE collector_sources ADD COLUMN http_etag TEXT;');
  }
  if (!srcColNames.has('http_last_modified')) {
    db.exec('ALTER TABLE collector_sources ADD COLUMN http_last_modified TEXT;');
  }

  const keyCols = db.prepare('PRAGMA table_info(tenant_api_keys)').all() as Array<{ name: string }>;
  const keyColNames = new Set(keyCols.map((c) => c.name));
  if (!keyColNames.has('expires_at')) {
    db.exec('ALTER TABLE tenant_api_keys ADD COLUMN expires_at TEXT;');
  }
  if (!keyColNames.has('rate_limit_tier')) {
    db.exec("ALTER TABLE tenant_api_keys ADD COLUMN rate_limit_tier TEXT NOT NULL DEFAULT 'starter';");
  }
  if (!keyColNames.has('rate_limit_per_min')) {
    db.exec('ALTER TABLE tenant_api_keys ADD COLUMN rate_limit_per_min INTEGER NOT NULL DEFAULT 60;');
  }
  if (!keyColNames.has('daily_quota')) {
    db.exec('ALTER TABLE tenant_api_keys ADD COLUMN daily_quota INTEGER NOT NULL DEFAULT 10000;');
  }

  const auditCols = db.prepare('PRAGMA table_info(audit_logs)').all() as Array<{ name: string }>;
  const auditColNames = new Set(auditCols.map((c) => c.name));
  if (!auditColNames.has('prev_hash')) {
    db.exec('ALTER TABLE audit_logs ADD COLUMN prev_hash TEXT;');
  }
  if (!auditColNames.has('entry_hash')) {
    db.exec('ALTER TABLE audit_logs ADD COLUMN entry_hash TEXT;');
  }

  const jobCols = db.prepare('PRAGMA table_info(collector_jobs)').all() as Array<{ name: string }>;
  const jobColNames = new Set(jobCols.map((c) => c.name));
  if (!jobColNames.has('schedule_config_json')) {
    db.exec('ALTER TABLE collector_jobs ADD COLUMN schedule_config_json TEXT;');
  }

  const now = new Date().toISOString();

  // Seed mono-tenant default workspace
  db.prepare(
    'INSERT OR IGNORE INTO tenants (id, slug, name, status, plan, region, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(DEFAULT_WORKSPACE_ID, 'default', DEFAULT_WORKSPACE_NAME, 'active', 'enterprise', 'eu-west', now);

  // Seed default config-driven collector sources idempotently
  const seedSource = db.prepare(
    `INSERT OR IGNORE INTO collector_sources
      (id, tenant_id, name, description, connector, format, schedule, endpoint_or_path, target_table, conflict_key, batch_size, enabled, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  );
  seedSource.run(
    're_sftp_listings',
    DEFAULT_WORKSPACE_ID,
    'Quotazioni Immobiliari SFTP',
    'Flusso CSV quotazioni immobiliari OMI scaricato via SFTP con archiviazione raw su RustFS.',
    'sftp',
    'csv',
    '0 */6 * * *',
    '/upload/listings_latest.csv',
    'real_estate_assets',
    'asset_code',
    500,
    now,
    now,
  );
  seedSource.run(
    'infra_http_works',
    DEFAULT_WORKSPACE_ID,
    'Cantieri Infrastrutturali HTTP',
    'Endpoint JSON REST per monitoraggio avanzamento opere pubbliche e cantieri.',
    'http_get',
    'json',
    '*/15 * * * *',
    'http://localhost:8088/api/v1/works',
    'infrastructure_works',
    'work_code',
    250,
    now,
    now,
  );
  seedSource.run(
    'public_csv_feed',
    DEFAULT_WORKSPACE_ID,
    'Feed Immobiliare Directory Locale',
    'Ingestione batch da cartella locale con validazione streaming e quarantena righe sporche.',
    'local_dir',
    'csv',
    '0 2 * * *',
    './tests/fixtures/sample_real_estate_dirty.csv',
    'real_estate_assets',
    'asset_code',
    500,
    now,
    now,
  );

  // Seed default system roles (Platform Admin, User Admin, Operator, Viewer)
  const seedRole = db.prepare(
    `INSERT OR IGNORE INTO console_roles
      (id, code, name, description, permissions_json, is_system, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
  );

  seedRole.run(
    'role-platform-admin',
    'platform_admin',
    'Admin Piattaforma',
    'Amministratore globale della piattaforma: gestisce ruoli, permessi, utenti, connessioni, pipeline e chiavi API.',
    JSON.stringify([
      'roles:manage',
      'users:manage',
      'apikeys:manage',
      'connections:manage',
      'pipeline:run',
      'results:read',
      'runs:read',
      'quarantine:read',
    ]),
    now,
    now,
  );

  seedRole.run(
    'role-user-admin',
    'user_admin',
    'Admin Utenti',
    'Amministratore utenti: crea, modifica e disattiva utenti operativi, gestisce connessioni, pipeline e chiavi API.',
    JSON.stringify([
      'users:manage',
      'apikeys:manage',
      'connections:manage',
      'pipeline:run',
      'results:read',
      'runs:read',
      'quarantine:read',
    ]),
    now,
    now,
  );

  seedRole.run(
    'role-operator',
    'operator',
    'Operatore',
    'Utente operativo: avvia pipeline, modifica connessioni, consulta risultati e gestisce chiavi API.',
    JSON.stringify([
      'apikeys:manage',
      'connections:manage',
      'pipeline:run',
      'results:read',
      'runs:read',
      'quarantine:read',
    ]),
    now,
    now,
  );

  seedRole.run(
    'role-viewer',
    'viewer',
    'Viewer (Sola Lettura)',
    'Consultazione in sola lettura di risultati, storico run, quarantena, log e API v1.',
    JSON.stringify(['results:read', 'runs:read', 'quarantine:read']),
    now,
    now,
  );

  // Database-level security triggers (local SQLite counterpart to PostgreSQL 003_rls_security.sql)
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS trg_protect_system_roles_delete
    BEFORE DELETE ON console_roles
    WHEN OLD.is_system = 1
    BEGIN
      SELECT RAISE(ABORT, 'DB_POLICY_VIOLATION: system roles cannot be deleted');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_protect_platform_admin_role_perms
    BEFORE UPDATE ON console_roles
    WHEN OLD.code = 'platform_admin'
      AND (INSTR(NEW.permissions_json, '"roles:manage"') = 0 OR INSTR(NEW.permissions_json, '"users:manage"') = 0)
    BEGIN
      SELECT RAISE(ABORT, 'DB_POLICY_VIOLATION: platform_admin must retain roles:manage and users:manage');
    END;
  `);

  db.exec(`
    UPDATE console_users
    SET full_name = TRIM(REPLACE(full_name, ' (Demo)', ''))
    WHERE full_name LIKE '% (Demo)%';

    UPDATE tenants
    SET name = 'SiftLake'
    WHERE id = 'default' AND name = 'Universal Data Collector';
  `);

  dbInstance = db;
  return db;
}
