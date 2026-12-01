-- Universal Data Collector v3 — Enterprise Governance, Security, NATS Queue & Verified Backups
-- Idempotent PostgreSQL 16 + RLS migration

CREATE TABLE IF NOT EXISTS dataset_schema_versions (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  schema_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  primary_key_json JSONB NOT NULL DEFAULT '["id"]'::jsonb,
  fields_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  cross_field_rules_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  drift_policy TEXT NOT NULL DEFAULT 'IGNORE_EXTRA',
  quality_gate_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  change_summary TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, schema_id, version)
);

CREATE INDEX IF NOT EXISTS idx_schema_versions_tenant
  ON dataset_schema_versions(tenant_id, schema_id, version DESC);

CREATE TABLE IF NOT EXISTS column_lineage_edges (
  id BIGSERIAL PRIMARY KEY,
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
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lineage_tenant_dataset
  ON column_lineage_edges(tenant_id, target_dataset_id, target_field, recorded_at DESC);

CREATE TABLE IF NOT EXISTS encryption_keys (
  version INTEGER PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'local_env',
  salt TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  retired_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS enterprise_security_config (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  oidc_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  kms_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  queue_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  valid_from TIMESTAMPTZ,
  valid_to TIMESTAMPTZ,
  fingerprint_sha256 TEXT NOT NULL DEFAULT '',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, service_key)
);

CREATE TABLE IF NOT EXISTS worker_queue_jobs (
  job_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL,
  run_id TEXT,
  subject TEXT NOT NULL DEFAULT 'udc.jobs.dispatch',
  payload_bytes BIGINT NOT NULL DEFAULT 0,
  execution_mode TEXT NOT NULL DEFAULT 'jetstream',
  status TEXT NOT NULL DEFAULT 'QUEUED',
  worker_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  payload_meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_worker_queue_tenant_status
  ON worker_queue_jobs(tenant_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS backup_snapshots (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  target TEXT NOT NULL DEFAULT 'full',
  storage_uri TEXT NOT NULL,
  checksum_sha256 TEXT NOT NULL,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  encrypted BOOLEAN NOT NULL DEFAULT TRUE,
  key_version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'COMPLETED',
  restore_verified BOOLEAN NOT NULL DEFAULT FALSE,
  restore_verified_at TIMESTAMPTZ,
  restore_detail TEXT,
  created_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_backup_snapshots_tenant
  ON backup_snapshots(tenant_id, created_at DESC);

-- Enable Row-Level Security (RLS) on all new tenant-scoped tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'dataset_schema_versions',
    'column_lineage_edges',
    'enterprise_security_config',
    'mtls_certificates',
    'worker_queue_jobs',
    'backup_snapshots'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%s ON %I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_%s ON %I USING (tenant_id = current_setting(''app.current_tenant'', true)) WITH CHECK (tenant_id = current_setting(''app.current_tenant'', true))',
      tbl,
      tbl
    );
  END LOOP;
END $$;
