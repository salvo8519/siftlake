-- Optional SiftLake Demo Domain Tables (decoupled from core schema)
-- Applied only when SEED_DEMO_TABLES=true (default in local dev / AI Studio; opt-in in production).

CREATE TABLE IF NOT EXISTS real_estate_assets (
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  asset_code text NOT NULL,
  municipality_code text NOT NULL,
  zone_code text NOT NULL,
  property_type text NOT NULL,
  area_sqm double precision NOT NULL,
  price_eur double precision NOT NULL,
  quote_date text NOT NULL,
  source_run_id uuid NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT real_estate_assets_tenant_id_asset_code_pk PRIMARY KEY (tenant_id, asset_code)
);

CREATE INDEX IF NOT EXISTS idx_re_assets_tenant_muni ON real_estate_assets (tenant_id, municipality_code, zone_code);
CREATE INDEX IF NOT EXISTS idx_re_assets_tenant_price ON real_estate_assets (tenant_id, price_eur);
CREATE INDEX IF NOT EXISTS idx_re_assets_tenant_quote ON real_estate_assets (tenant_id, quote_date);

CREATE TABLE IF NOT EXISTS infrastructure_works (
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  work_code text NOT NULL,
  contractor_name text NOT NULL,
  category text NOT NULL,
  progress_pct double precision NOT NULL,
  budget_eur double precision NOT NULL,
  reported_at text NOT NULL,
  source_run_id uuid NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT infrastructure_works_tenant_id_work_code_pk PRIMARY KEY (tenant_id, work_code)
);

CREATE INDEX IF NOT EXISTS idx_infra_works_tenant_cat ON infrastructure_works (tenant_id, category);
CREATE INDEX IF NOT EXISTS idx_infra_works_tenant_budget ON infrastructure_works (tenant_id, budget_eur);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE real_estate_assets, infrastructure_works TO collector_app;

ALTER TABLE real_estate_assets ENABLE ROW LEVEL SECURITY;
-- Enabled, not forced: see migrations/0003_rls_owner_bypass.sql. NO FORCE also converges older databases.
ALTER TABLE real_estate_assets NO FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON real_estate_assets;
CREATE POLICY tenant_isolation ON real_estate_assets
  FOR ALL
  TO collector_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

ALTER TABLE infrastructure_works ENABLE ROW LEVEL SECURITY;
ALTER TABLE infrastructure_works NO FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON infrastructure_works;
CREATE POLICY tenant_isolation ON infrastructure_works
  FOR ALL
  TO collector_app
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
