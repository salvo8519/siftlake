-- Universal Data Collector: Initial Schema Migration (001_init.sql)
-- Idempotent DDL for PostgreSQL 16+

BEGIN;

CREATE TABLE IF NOT EXISTS collector_runs (
    run_id           UUID PRIMARY KEY,
    source_id        TEXT NOT NULL,
    payload_sha256   TEXT NOT NULL,
    started_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at      TIMESTAMPTZ,
    status           TEXT NOT NULL CHECK (status IN ('RUNNING', 'SUCCESS', 'PARTIAL', 'FAILED', 'SKIPPED')),
    rows_read        BIGINT NOT NULL DEFAULT 0 CHECK (rows_read >= 0),
    rows_valid       BIGINT NOT NULL DEFAULT 0 CHECK (rows_valid >= 0),
    rows_quarantined BIGINT NOT NULL DEFAULT 0 CHECK (rows_quarantined >= 0),
    error_summary    TEXT
);

CREATE INDEX IF NOT EXISTS idx_collector_runs_idempotency
    ON collector_runs (source_id, payload_sha256, status);

CREATE INDEX IF NOT EXISTS idx_collector_runs_source_started
    ON collector_runs (source_id, started_at DESC);

CREATE TABLE IF NOT EXISTS quarantine_rows (
    id           BIGSERIAL PRIMARY KEY,
    run_id       UUID NOT NULL REFERENCES collector_runs(run_id) ON DELETE CASCADE,
    source_id    TEXT NOT NULL,
    row_index    BIGINT NOT NULL CHECK (row_index >= 0),
    error_code   TEXT NOT NULL,
    error_detail TEXT NOT NULL,
    raw_record   JSONB NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quarantine_rows_run_id
    ON quarantine_rows (run_id);

CREATE INDEX IF NOT EXISTS idx_quarantine_rows_source_created
    ON quarantine_rows (source_id, created_at DESC);

CREATE TABLE IF NOT EXISTS collector_locks (
    source_id   TEXT PRIMARY KEY,
    locked_by   TEXT NOT NULL,
    acquired_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_collector_locks_expires_at
    ON collector_locks (expires_at);

CREATE TABLE IF NOT EXISTS real_estate_assets (
    asset_code        TEXT PRIMARY KEY,
    municipality_code TEXT NOT NULL,
    zone_code         TEXT NOT NULL,
    property_type     TEXT NOT NULL,
    area_sqm          NUMERIC(12, 2) NOT NULL CHECK (area_sqm > 0),
    price_eur         NUMERIC(14, 2) NOT NULL CHECK (price_eur >= 0),
    quote_date        DATE NOT NULL,
    source_run_id     UUID NOT NULL REFERENCES collector_runs(run_id),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_real_estate_assets_municipality
    ON real_estate_assets (municipality_code, zone_code);

CREATE INDEX IF NOT EXISTS idx_real_estate_assets_quote_date
    ON real_estate_assets (quote_date DESC);

CREATE TABLE IF NOT EXISTS infrastructure_works (
    work_code       TEXT PRIMARY KEY,
    contractor_name TEXT NOT NULL,
    category        TEXT NOT NULL,
    progress_pct    NUMERIC(5, 2) NOT NULL CHECK (progress_pct >= 0 AND progress_pct <= 100),
    budget_eur      NUMERIC(14, 2) NOT NULL CHECK (budget_eur >= 0),
    reported_at     TIMESTAMPTZ NOT NULL,
    source_run_id   UUID NOT NULL REFERENCES collector_runs(run_id),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_infrastructure_works_category
    ON infrastructure_works (category, reported_at DESC);

COMMIT;
