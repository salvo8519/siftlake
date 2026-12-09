-- SiftLake PostgreSQL 18 Role, Fail-Closed Row-Level Security (RLS), and RBAC Protection Triggers
-- Uniform session variable: current_setting('app.tenant_id', true)
-- No COALESCE fallback: missing app.tenant_id fails closed (0 rows visible, writes rejected with 42501).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'collector_app') THEN
    CREATE ROLE collector_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  ELSE
    -- The role is cluster-wide: another SiftLake database on the same server may have
    -- created it under a different owner. Re-asserting its attributes needs ADMIN on it;
    -- without that, keep the existing definition instead of failing the migration.
    BEGIN
      ALTER ROLE collector_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'collector_app exists and is managed by another role; attributes left unchanged';
    END;
  END IF;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO collector_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO collector_app;
--> statement-breakpoint
-- Global key-ring table: never readable or writable by collector_app (system-level transactions only)
REVOKE ALL ON TABLE encryption_keys FROM PUBLIC, collector_app;
--> statement-breakpoint
-- Global RBAC and user directory tables
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE console_roles, console_users TO collector_app;
--> statement-breakpoint
-- Tenant registry: collector_app can read only its active tenant
REVOKE ALL ON TABLE tenants FROM collector_app;
--> statement-breakpoint
GRANT SELECT ON TABLE tenants TO collector_app;
--> statement-breakpoint
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS tenants_select ON tenants;
--> statement-breakpoint
CREATE POLICY tenants_select ON tenants
  FOR SELECT
  TO collector_app
  USING (id = current_setting('app.tenant_id', true));
--> statement-breakpoint
-- Append-only audit log: collector_app may SELECT and INSERT within active tenant only (no UPDATE/DELETE)
REVOKE ALL ON TABLE audit_logs FROM collector_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON TABLE audit_logs TO collector_app;
--> statement-breakpoint
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS audit_logs_select ON audit_logs;
--> statement-breakpoint
CREATE POLICY audit_logs_select ON audit_logs
  FOR SELECT
  TO collector_app
  USING (tenant_id = current_setting('app.tenant_id', true));
--> statement-breakpoint
DROP POLICY IF EXISTS audit_logs_insert ON audit_logs;
--> statement-breakpoint
CREATE POLICY audit_logs_insert ON audit_logs
  FOR INSERT
  TO collector_app
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
--> statement-breakpoint
-- All 25 mutable tenant-scoped core tables: uniform fail-closed RLS + explicit collector_app privileges
DO $$
DECLARE
  tbl text;
  tenant_tables text[] := ARRAY[
    'tenant_memberships',
    'user_sessions',
    'tenant_api_keys',
    'tenant_connections',
    'tenant_virtual_files',
    'collector_sources',
    'collector_jobs',
    'schedule_calendars',
    'scheduler_state',
    'collector_runs',
    'collector_locks',
    'collector_logs',
    'quarantine_rows',
    'rustfs_objects',
    'dataset_schemas',
    'dataset_records',
    'source_mappings',
    'dataset_schema_versions',
    'column_lineage_edges',
    'enterprise_security_config',
    'mtls_certificates',
    'worker_queue_jobs',
    'backup_snapshots',
    'alert_webhooks',
    'webhook_deliveries'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO collector_app', tbl);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL TO collector_app USING (tenant_id = current_setting(''app.tenant_id'', true)) WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true))',
      tbl
    );
  END LOOP;
END
$$;
--> statement-breakpoint
-- Database-level RBAC protection triggers (prevent deleting system roles or stripping platform_admin permissions)
CREATE OR REPLACE FUNCTION fn_protect_system_roles_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.is_system THEN
    RAISE EXCEPTION 'DB_POLICY_VIOLATION: system roles cannot be deleted'
      USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_protect_system_roles_delete ON console_roles;
--> statement-breakpoint
CREATE TRIGGER trg_protect_system_roles_delete
  BEFORE DELETE ON console_roles
  FOR EACH ROW
  EXECUTE FUNCTION fn_protect_system_roles_delete();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fn_protect_platform_admin_role_perms()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.code = 'platform_admin'
     AND (
       NEW.permissions IS NULL
       OR NOT (NEW.permissions ? 'roles:manage')
       OR NOT (NEW.permissions ? 'users:manage')
     ) THEN
    RAISE EXCEPTION 'DB_POLICY_VIOLATION: platform_admin must retain roles:manage and users:manage'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_protect_platform_admin_role_perms ON console_roles;
--> statement-breakpoint
CREATE TRIGGER trg_protect_platform_admin_role_perms
  BEFORE UPDATE ON console_roles
  FOR EACH ROW
  EXECUTE FUNCTION fn_protect_platform_admin_role_perms();