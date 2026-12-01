-- Universal Data Collector - Database-Level Row-Level Security (RLS) (PostgreSQL 16)
-- Enforces RBAC separation (Admin Piattaforma vs Admin Utenti vs Operatore vs Viewer)
-- and workspace isolation directly inside the PostgreSQL engine.
--
-- Application transactions MUST set session-local context before querying under `collector_app`:
--   SET LOCAL ROLE collector_app;
--   SET LOCAL app.workspace_id = 'default';
--   SET LOCAL app.user_id      = '<authenticated_user_id>';
--   SET LOCAL app.role_code    = '<platform_admin|user_admin|operator|viewer|custom>';
--   SET LOCAL app.permissions  = 'users:manage,results:read,...';

BEGIN;

-- 1. Least-privilege non-superuser runtime role (NOBYPASSRLS ensures policies are ALWAYS enforced)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'collector_app') THEN
        CREATE ROLE collector_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
    END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO collector_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON
    tenants,
    console_roles,
    console_users,
    tenant_api_keys,
    tenant_connections,
    collector_sources,
    collector_runs,
    quarantine_rows,
    collector_locks,
    real_estate_assets,
    infrastructure_works
TO collector_app;
GRANT SELECT, INSERT ON audit_logs TO collector_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO collector_app;

-- 2. Security helper functions reading transaction-local GUC settings safely (fail-closed)
CREATE OR REPLACE FUNCTION app_current_workspace() RETURNS TEXT
LANGUAGE sql STABLE AS $$
    SELECT COALESCE(NULLIF(current_setting('app.workspace_id', true), ''), 'default');
$$;

CREATE OR REPLACE FUNCTION app_current_user_id() RETURNS TEXT
LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('app.user_id', true), '');
$$;

CREATE OR REPLACE FUNCTION app_current_role() RETURNS TEXT
LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('app.role_code', true), '');
$$;

CREATE OR REPLACE FUNCTION app_has_permission(required_perm TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE AS $$
    SELECT required_perm = ANY(
        string_to_array(COALESCE(current_setting('app.permissions', true), ''), ',')
    );
$$;

CREATE OR REPLACE FUNCTION app_role_has_platform_privilege(target_role_code TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (
        SELECT 1
        FROM console_roles r
        WHERE r.code = target_role_code
          AND 'roles:manage' = ANY(r.permissions)
    );
$$;

-- 3. Enable AND Force Row-Level Security on all console & operational tables
ALTER TABLE tenants              ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants              FORCE ROW LEVEL SECURITY;

ALTER TABLE console_roles        ENABLE ROW LEVEL SECURITY;
ALTER TABLE console_roles        FORCE ROW LEVEL SECURITY;

ALTER TABLE console_users        ENABLE ROW LEVEL SECURITY;
ALTER TABLE console_users        FORCE ROW LEVEL SECURITY;

ALTER TABLE tenant_api_keys      ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_api_keys      FORCE ROW LEVEL SECURITY;

ALTER TABLE tenant_connections   ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_connections   FORCE ROW LEVEL SECURITY;

ALTER TABLE collector_runs       ENABLE ROW LEVEL SECURITY;
ALTER TABLE collector_runs       FORCE ROW LEVEL SECURITY;

ALTER TABLE quarantine_rows      ENABLE ROW LEVEL SECURITY;
ALTER TABLE quarantine_rows      FORCE ROW LEVEL SECURITY;

ALTER TABLE collector_locks      ENABLE ROW LEVEL SECURITY;
ALTER TABLE collector_locks      FORCE ROW LEVEL SECURITY;

ALTER TABLE real_estate_assets   ENABLE ROW LEVEL SECURITY;
ALTER TABLE real_estate_assets   FORCE ROW LEVEL SECURITY;

ALTER TABLE infrastructure_works ENABLE ROW LEVEL SECURITY;
ALTER TABLE infrastructure_works FORCE ROW LEVEL SECURITY;

ALTER TABLE collector_sources    ENABLE ROW LEVEL SECURITY;
ALTER TABLE collector_sources    FORCE ROW LEVEL SECURITY;

ALTER TABLE audit_logs           ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs           FORCE ROW LEVEL SECURITY;

-- 4. RLS Policies: tenants (mono-tenant workspace visibility)
DROP POLICY IF EXISTS rls_tenants_select ON tenants;
CREATE POLICY rls_tenants_select ON tenants
    FOR SELECT TO collector_app
    USING (id = app_current_workspace());

-- 5. RLS Policies: console_roles
-- Admin Piattaforma (roles:manage): full CRUD (cannot delete is_system = true roles)
-- Admin Utenti (users:manage): read-only visibility on roles
-- Other users: can only read their own assigned role
DROP POLICY IF EXISTS rls_roles_select ON console_roles;
CREATE POLICY rls_roles_select ON console_roles
    FOR SELECT TO collector_app
    USING (
        app_has_permission('roles:manage')
        OR app_has_permission('users:manage')
        OR code = app_current_role()
    );

DROP POLICY IF EXISTS rls_roles_insert ON console_roles;
CREATE POLICY rls_roles_insert ON console_roles
    FOR INSERT TO collector_app
    WITH CHECK (app_has_permission('roles:manage'));

DROP POLICY IF EXISTS rls_roles_update ON console_roles;
CREATE POLICY rls_roles_update ON console_roles
    FOR UPDATE TO collector_app
    USING (app_has_permission('roles:manage'))
    WITH CHECK (
        app_has_permission('roles:manage')
        AND (code <> 'platform_admin' OR ('roles:manage' = ANY(permissions) AND 'users:manage' = ANY(permissions)))
    );

DROP POLICY IF EXISTS rls_roles_delete ON console_roles;
CREATE POLICY rls_roles_delete ON console_roles
    FOR DELETE TO collector_app
    USING (app_has_permission('roles:manage') AND is_system = false);

-- 6. RLS Policies: console_users
-- Enforces strict privilege boundary between Admin Piattaforma and Admin Utenti directly in PostgreSQL:
-- * Users can always view their own profile.
-- * Admin Piattaforma & Admin Utenti can list users.
-- * Admin Utenti CANNOT create, modify, promote to, or delete any user holding `roles:manage`.
-- * No user can delete their own account.
DROP POLICY IF EXISTS rls_users_select ON console_users;
CREATE POLICY rls_users_select ON console_users
    FOR SELECT TO collector_app
    USING (
        id = app_current_user_id()
        OR app_has_permission('users:manage')
        OR app_has_permission('roles:manage')
    );

DROP POLICY IF EXISTS rls_users_insert ON console_users;
CREATE POLICY rls_users_insert ON console_users
    FOR INSERT TO collector_app
    WITH CHECK (
        app_has_permission('roles:manage')
        OR (
            app_has_permission('users:manage')
            AND NOT app_role_has_platform_privilege(role_code)
        )
    );

DROP POLICY IF EXISTS rls_users_update ON console_users;
CREATE POLICY rls_users_update ON console_users
    FOR UPDATE TO collector_app
    USING (
        app_has_permission('roles:manage')
        OR (
            app_has_permission('users:manage')
            AND NOT app_role_has_platform_privilege(role_code)
        )
    )
    WITH CHECK (
        (
            app_has_permission('roles:manage')
            OR (
                app_has_permission('users:manage')
                AND NOT app_role_has_platform_privilege(role_code)
            )
        )
        AND (id <> app_current_user_id() OR active = true)
    );

DROP POLICY IF EXISTS rls_users_delete ON console_users;
CREATE POLICY rls_users_delete ON console_users
    FOR DELETE TO collector_app
    USING (
        id <> app_current_user_id()
        AND (
            app_has_permission('roles:manage')
            OR (
                app_has_permission('users:manage')
                AND NOT app_role_has_platform_privilege(role_code)
            )
        )
    );

-- 7. RLS Policies: tenant_api_keys
DROP POLICY IF EXISTS rls_api_keys_select ON tenant_api_keys;
CREATE POLICY rls_api_keys_select ON tenant_api_keys
    FOR SELECT TO collector_app
    USING (tenant_id = app_current_workspace() AND app_current_user_id() IS NOT NULL);

DROP POLICY IF EXISTS rls_api_keys_write ON tenant_api_keys;
CREATE POLICY rls_api_keys_write ON tenant_api_keys
    FOR ALL TO collector_app
    USING (tenant_id = app_current_workspace() AND app_has_permission('apikeys:manage'))
    WITH CHECK (tenant_id = app_current_workspace() AND app_has_permission('apikeys:manage'));

-- 8. RLS Policies: tenant_connections
DROP POLICY IF EXISTS rls_connections_select ON tenant_connections;
CREATE POLICY rls_connections_select ON tenant_connections
    FOR SELECT TO collector_app
    USING (tenant_id = app_current_workspace() AND app_current_user_id() IS NOT NULL);

DROP POLICY IF EXISTS rls_connections_write ON tenant_connections;
CREATE POLICY rls_connections_write ON tenant_connections
    FOR ALL TO collector_app
    USING (tenant_id = app_current_workspace() AND app_has_permission('connections:manage'))
    WITH CHECK (tenant_id = app_current_workspace() AND app_has_permission('connections:manage'));

-- 9. RLS Policies: Operational Collector Tables (workspace + granular permission checks)
DROP POLICY IF EXISTS rls_collector_runs_select ON collector_runs;
CREATE POLICY rls_collector_runs_select ON collector_runs
    FOR SELECT TO collector_app
    USING (tenant_id = app_current_workspace() AND app_has_permission('runs:read'));

DROP POLICY IF EXISTS rls_collector_runs_write ON collector_runs;
CREATE POLICY rls_collector_runs_write ON collector_runs
    FOR ALL TO collector_app
    USING (tenant_id = app_current_workspace() AND app_has_permission('pipeline:run'))
    WITH CHECK (tenant_id = app_current_workspace() AND app_has_permission('pipeline:run'));

DROP POLICY IF EXISTS rls_quarantine_select ON quarantine_rows;
CREATE POLICY rls_quarantine_select ON quarantine_rows
    FOR SELECT TO collector_app
    USING (tenant_id = app_current_workspace() AND app_has_permission('quarantine:read'));

DROP POLICY IF EXISTS rls_quarantine_write ON quarantine_rows;
CREATE POLICY rls_quarantine_write ON quarantine_rows
    FOR ALL TO collector_app
    USING (tenant_id = app_current_workspace() AND app_has_permission('pipeline:run'))
    WITH CHECK (tenant_id = app_current_workspace() AND app_has_permission('pipeline:run'));

DROP POLICY IF EXISTS rls_locks_select ON collector_locks;
CREATE POLICY rls_locks_select ON collector_locks
    FOR SELECT TO collector_app
    USING (tenant_id = app_current_workspace() AND app_has_permission('runs:read'));

DROP POLICY IF EXISTS rls_locks_write ON collector_locks;
CREATE POLICY rls_locks_write ON collector_locks
    FOR ALL TO collector_app
    USING (tenant_id = app_current_workspace() AND app_has_permission('pipeline:run'))
    WITH CHECK (tenant_id = app_current_workspace() AND app_has_permission('pipeline:run'));

DROP POLICY IF EXISTS rls_real_estate_select ON real_estate_assets;
CREATE POLICY rls_real_estate_select ON real_estate_assets
    FOR SELECT TO collector_app
    USING (tenant_id = app_current_workspace() AND app_has_permission('results:read'));

DROP POLICY IF EXISTS rls_real_estate_write ON real_estate_assets;
CREATE POLICY rls_real_estate_write ON real_estate_assets
    FOR ALL TO collector_app
    USING (tenant_id = app_current_workspace() AND app_has_permission('pipeline:run'))
    WITH CHECK (tenant_id = app_current_workspace() AND app_has_permission('pipeline:run'));

DROP POLICY IF EXISTS rls_infra_works_select ON infrastructure_works;
CREATE POLICY rls_infra_works_select ON infrastructure_works
    FOR SELECT TO collector_app
    USING (tenant_id = app_current_workspace() AND app_has_permission('results:read'));

DROP POLICY IF EXISTS rls_infra_works_write ON infrastructure_works;
CREATE POLICY rls_infra_works_write ON infrastructure_works
    FOR ALL TO collector_app
    USING (tenant_id = app_current_workspace() AND app_has_permission('pipeline:run'))
    WITH CHECK (tenant_id = app_current_workspace() AND app_has_permission('pipeline:run'));

-- 10. RLS Policies: collector_sources & append-only audit_logs
DROP POLICY IF EXISTS rls_sources_select ON collector_sources;
CREATE POLICY rls_sources_select ON collector_sources
    FOR SELECT TO collector_app
    USING (tenant_id = app_current_workspace() AND app_current_user_id() IS NOT NULL);

DROP POLICY IF EXISTS rls_sources_write ON collector_sources;
CREATE POLICY rls_sources_write ON collector_sources
    FOR ALL TO collector_app
    USING (tenant_id = app_current_workspace() AND app_has_permission('connections:manage'))
    WITH CHECK (tenant_id = app_current_workspace() AND app_has_permission('connections:manage'));

DROP POLICY IF EXISTS rls_audit_logs_select ON audit_logs;
CREATE POLICY rls_audit_logs_select ON audit_logs
    FOR SELECT TO collector_app
    USING (
        tenant_id = app_current_workspace()
        AND (app_has_permission('roles:manage') OR app_has_permission('users:manage'))
    );

DROP POLICY IF EXISTS rls_audit_logs_insert ON audit_logs;
CREATE POLICY rls_audit_logs_insert ON audit_logs
    FOR INSERT TO collector_app
    WITH CHECK (tenant_id = app_current_workspace() AND app_current_user_id() IS NOT NULL);

COMMIT;
