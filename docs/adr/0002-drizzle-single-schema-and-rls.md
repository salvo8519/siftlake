# ADR-0002: Single Drizzle Schema and Fail-Closed `collector_app` RLS

- **Status:** Accepted
- **Date:** 2026-12-08
- **Release:** SiftLake 5.0.0

## Context

Previously, database tables were declared across five hand-maintained SQL files (`001_init.sql`..`005_v3_enterprise.sql`) plus inline `CREATE TABLE` statements in `server/db.ts`. Furthermore:
- `Makefile` (`make migrate`) applied only 2 of the 5 migration files.
- Demo domain tables (`real_estate_assets`, `infrastructure_works`) were hardcoded into the core platform schema.
- Legacy RLS policies used `COALESCE(current_setting('app.tenant_id', true), 'default')`, which silently fell back to the `'default'` tenant when a caller forgot to bind tenant context instead of failing closed.

## Decision

1. **Single Drizzle `pg-core` Schema (`server/db/schema/`):**
   - Model all **30 core platform tables** across cohesive domain modules (`identity.ts`, `sources.ts`, `schedules.ts`, `executions.ts`, `contracts.ts`, `security.ts`, `webhooks.ts`).
   - Isolate the **2 optional demo domain tables** (`real_estate_assets`, `infrastructure_works`) in `server/db/schema/demo.ts`, applied only when `SEED_DEMO_TABLES=true` (default `true` in non-production dev/preview, `false` in clean production).
   - Generate and track migrations in `migrations/` (`0000_baseline.sql` + `0001_rls_and_roles.sql`), applied atomically by `server/db/migrate.ts` under `pg_advisory_lock(hashtext('siftlake_migrations'))`.

2. **Fail-Closed Row-Level Security (`migrations/0001_rls_and_roles.sql`):**
   - Provision non-bypass role `collector_app` (`NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`).
   - Enable and `FORCE ROW LEVEL SECURITY` on all 29 tenant-scoped tables with strict `USING` and `WITH CHECK` predicates:
     ```sql
     tenant_id = current_setting('app.tenant_id', true)
     ```
     An empty or unset `app.tenant_id` returns zero rows on reads and raises SQLSTATE `42501` on writes.
   - Restrict `audit_logs` to `SELECT, INSERT` for `collector_app` (append-only) and deny `collector_app` access to `encryption_keys`.
   - Enforce PostgreSQL `BEFORE DELETE`/`BEFORE UPDATE` triggers preventing deletion of system roles or stripping `roles:manage` / `users:manage` from `platform_admin`.

3. **Repository & Transaction Discipline (`server/db/rls.ts`, `server/db/repositories/`):**
   - All tenant operations execute via `withTenantTx(db, tenantId, fn)` (`SET LOCAL ROLE collector_app` + `set_config('app.tenant_id', $1, true)`).
   - Audit log hash-chain writes serialize per tenant via `pg_advisory_xact_lock(hashtext('audit:' || $1))`.

## Consequences

### Positive
- Schema drift between Drizzle TypeScript models, SQL migrations, and runtime tables is structurally eliminated.
- Cross-tenant data leaks and forgotten `WHERE tenant_id = ...` clauses are blocked at the PostgreSQL engine boundary and verified automatically by `tests/db-rls.test.ts` on both PGlite and PostgreSQL 18.

### Trade-offs & Mitigations
- Pre-authentication flows (login, cookie session lookup, API key verification) cannot know `tenant_id` beforehand; they execute through explicitly audited `withSystemTx` helpers that return only minimal identity/tenant context before handing off to `withTenantTx`.
