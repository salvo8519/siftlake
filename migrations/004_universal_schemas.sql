-- ============================================================================
-- Universal Data Collector — PostgreSQL 16 Migration 004
-- Universal Schema Registry, Dynamic Dataset Records, Declarative Source Mappings
-- with strict Row-Level Security (RLS) tenant isolation.
-- ============================================================================

CREATE TABLE IF NOT EXISTS dataset_schemas (
  tenant_id TEXT NOT NULL DEFAULT 'default',
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  primary_key_json JSONB NOT NULL DEFAULT '["id"]'::jsonb,
  fields_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  cross_field_rules_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  drift_policy TEXT NOT NULL DEFAULT 'IGNORE_EXTRA'
    CHECK (drift_policy IN ('STRICT', 'IGNORE_EXTRA', 'FLEX')),
  quality_gate_json JSONB NOT NULL DEFAULT '{"maxQuarantinePct":100,"minRows":0,"duplicateStrategy":"last_wins"}'::jsonb,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_pg_dataset_schemas_tenant
  ON dataset_schemas (tenant_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS dataset_records (
  tenant_id TEXT NOT NULL DEFAULT 'default',
  dataset_id TEXT NOT NULL,
  record_key TEXT NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 1,
  data_json JSONB NOT NULL,
  extra_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_id TEXT NOT NULL,
  source_run_id TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, dataset_id, record_key)
);

CREATE INDEX IF NOT EXISTS idx_pg_dataset_records_tenant_ds
  ON dataset_records (tenant_id, dataset_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_pg_dataset_records_data_gin
  ON dataset_records USING GIN (data_json jsonb_path_ops);

CREATE TABLE IF NOT EXISTS source_mappings (
  tenant_id TEXT NOT NULL DEFAULT 'default',
  source_id TEXT NOT NULL,
  mappings_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, source_id)
);

-- Enable Row-Level Security (RLS) for strict tenant isolation
ALTER TABLE dataset_schemas ENABLE ROW LEVEL SECURITY;
ALTER TABLE dataset_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE source_mappings ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'dataset_schemas' AND policyname = 'tenant_isolation_dataset_schemas'
  ) THEN
    CREATE POLICY tenant_isolation_dataset_schemas ON dataset_schemas
      USING (tenant_id = COALESCE(current_setting('app.tenant_id', true), 'default'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'dataset_records' AND policyname = 'tenant_isolation_dataset_records'
  ) THEN
    CREATE POLICY tenant_isolation_dataset_records ON dataset_records
      USING (tenant_id = COALESCE(current_setting('app.tenant_id', true), 'default'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'source_mappings' AND policyname = 'tenant_isolation_source_mappings'
  ) THEN
    CREATE POLICY tenant_isolation_source_mappings ON source_mappings
      USING (tenant_id = COALESCE(current_setting('app.tenant_id', true), 'default'));
  END IF;
END $$;
