-- Universal Data Collector - Mono-Tenant Multi-User Console & RBAC Schema (PostgreSQL 16)
-- Extends 001_init.sql with workspace metadata, granular RBAC roles (platform_admin, user_admin,
-- operator, viewer, custom roles), console users, scoped API keys, and connection settings.

BEGIN;

CREATE TABLE IF NOT EXISTS tenants (
    id                  TEXT PRIMARY KEY,
    slug                TEXT NOT NULL UNIQUE,
    name                TEXT NOT NULL,
    status              TEXT NOT NULL DEFAULT 'active'
                        CHECK (status IN ('active', 'suspended')),
    plan                TEXT NOT NULL DEFAULT 'enterprise'
                        CHECK (plan IN ('starter', 'professional', 'enterprise')),
    region              TEXT NOT NULL DEFAULT 'eu-west',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS console_roles (
    id                  TEXT PRIMARY KEY,
    code                TEXT NOT NULL UNIQUE,
    name                TEXT NOT NULL,
    description         TEXT NOT NULL DEFAULT '',
    permissions         TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    is_system           BOOLEAN NOT NULL DEFAULT false,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS console_users (
    id                  TEXT PRIMARY KEY,
    username            TEXT NOT NULL UNIQUE,
    email               TEXT NOT NULL UNIQUE,
    full_name           TEXT NOT NULL,
    password_hash       TEXT NOT NULL,
    role_code           TEXT NOT NULL DEFAULT 'operator'
                        REFERENCES console_roles(code) ON UPDATE CASCADE ON DELETE RESTRICT,
    active              BOOLEAN NOT NULL DEFAULT true,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_console_users_role_code
    ON console_users (role_code, active);

CREATE TABLE IF NOT EXISTS tenant_api_keys (
    id                  TEXT PRIMARY KEY,
    tenant_id           TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id) ON DELETE CASCADE,
    name                TEXT NOT NULL,
    prefix              TEXT NOT NULL,
    key_hash            TEXT NOT NULL UNIQUE,
    scopes              TEXT[] NOT NULL DEFAULT ARRAY['results:read', 'runs:read'],
    created_by          TEXT NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at        TIMESTAMPTZ,
    revoked             BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_tenant_api_keys_tenant
    ON tenant_api_keys (tenant_id, revoked);

CREATE TABLE IF NOT EXISTS tenant_connections (
    tenant_id           TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    config_json         JSONB NOT NULL,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed mono-tenant default workspace idempotently
INSERT INTO tenants (id, slug, name, status, plan, region)
VALUES ('default', 'default', 'Universal Data Collector', 'active', 'enterprise', 'eu-west')
ON CONFLICT (id) DO NOTHING;

-- Seed system RBAC roles idempotently
INSERT INTO console_roles (id, code, name, description, permissions, is_system)
VALUES
    (
        'role-platform-admin',
        'platform_admin',
        'Admin Piattaforma',
        'Amministratore globale della piattaforma: gestisce ruoli, permessi, utenti, connessioni, pipeline e chiavi API.',
        ARRAY['roles:manage', 'users:manage', 'apikeys:manage', 'connections:manage', 'pipeline:run', 'results:read', 'runs:read', 'quarantine:read'],
        true
    ),
    (
        'role-user-admin',
        'user_admin',
        'Admin Utenti',
        'Amministratore utenti: gestisce utenti operativi senza privilegi di gestione ruoli/piattaforma.',
        ARRAY['users:manage', 'apikeys:manage', 'connections:manage', 'pipeline:run', 'results:read', 'runs:read', 'quarantine:read'],
        true
    ),
    (
        'role-operator',
        'operator',
        'Operatore',
        'Utente operativo: avvia pipeline, modifica connessioni, consulta risultati e gestisce chiavi API.',
        ARRAY['apikeys:manage', 'connections:manage', 'pipeline:run', 'results:read', 'runs:read', 'quarantine:read'],
        true
    ),
    (
        'role-viewer',
        'viewer',
        'Viewer (Sola Lettura)',
        'Consultazione in sola lettura di risultati, storico run, quarantena, log e API v1.',
        ARRAY['results:read', 'runs:read', 'quarantine:read'],
        true
    )
ON CONFLICT (code) DO NOTHING;

-- Workspace scoping & remediation columns on operational tables (mono-tenant default)
ALTER TABLE collector_runs ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE quarantine_rows ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE quarantine_rows ADD COLUMN IF NOT EXISTS resolution_status TEXT NOT NULL DEFAULT 'OPEN'
    CHECK (resolution_status IN ('OPEN', 'RESOLVED', 'IGNORED'));
ALTER TABLE quarantine_rows ADD COLUMN IF NOT EXISTS resolution_note TEXT;
ALTER TABLE quarantine_rows ADD COLUMN IF NOT EXISTS resolved_by TEXT;
ALTER TABLE quarantine_rows ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;
ALTER TABLE collector_locks ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE real_estate_assets ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE infrastructure_works ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default';

CREATE TABLE IF NOT EXISTS collector_sources (
    id                  TEXT NOT NULL,
    tenant_id           TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id) ON DELETE CASCADE,
    name                TEXT NOT NULL,
    description         TEXT NOT NULL DEFAULT '',
    connector           TEXT NOT NULL CHECK (connector IN ('sftp', 'http_get', 'local_dir')),
    format              TEXT NOT NULL CHECK (format IN ('csv', 'json')),
    schedule            TEXT NOT NULL DEFAULT '0 */6 * * *',
    endpoint_or_path    TEXT NOT NULL DEFAULT '',
    target_table        TEXT NOT NULL CHECK (target_table IN ('real_estate_assets', 'infrastructure_works')),
    conflict_key        TEXT NOT NULL,
    batch_size          INTEGER NOT NULL DEFAULT 500 CHECK (batch_size > 0),
    enabled             BOOLEAN NOT NULL DEFAULT true,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id                  BIGSERIAL PRIMARY KEY,
    tenant_id           TEXT NOT NULL DEFAULT 'default' REFERENCES tenants(id) ON DELETE CASCADE,
    actor_id            TEXT NOT NULL,
    actor_username      TEXT NOT NULL,
    actor_role          TEXT NOT NULL,
    action              TEXT NOT NULL,
    resource_type       TEXT NOT NULL,
    resource_id         TEXT NOT NULL,
    detail_json         JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_time
    ON audit_logs (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_collector_runs_tenant_source
    ON collector_runs (tenant_id, source_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_real_estate_assets_tenant
    ON real_estate_assets (tenant_id, municipality_code, zone_code);

CREATE INDEX IF NOT EXISTS idx_infrastructure_works_tenant
    ON infrastructure_works (tenant_id, category);

COMMIT;
