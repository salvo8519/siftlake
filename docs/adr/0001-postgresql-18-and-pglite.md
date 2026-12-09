# ADR-0001: Unify Storage on PostgreSQL 18.7 and Embedded PGlite 0.5.17

- **Status:** Accepted
- **Date:** 2026-12-08
- **Release:** SiftLake 5.0.0

## Context

Through SiftLake v4.0.0, the Node.js Operational Console persisted all control-plane and tenant data in `node:sqlite` (`collector_console.db`), while production deployment manifests and Go/Rust workers targeted PostgreSQL 16 (`migrations/001_init.sql`..`005_v3_enterprise.sql`). That split created four systemic issues:

1. **Dialect and schema divergence:** SQLite tables had drifted away from PostgreSQL DDL (e.g., `TEXT` vs `UUID` run IDs, `INTEGER` booleans vs `BOOLEAN`, JSON strings vs `JSONB`, missing `tenant_id` scoping on several tables).
2. **Untruthful runtime health reporting:** `/api/v1/health` statically advertised `postgresql-16-rls` when the console was actually executing against SQLite.
3. **Untested Row-Level Security in local development:** Because SQLite lacks PostgreSQL roles and RLS policies, tenant isolation regressions could not be caught during local `npm test` runs.
4. **Dual backup mechanisms:** Console backups copied SQLite WAL files instead of producing standard PostgreSQL logical dumps.

## Decision

Unify SiftLake on **PostgreSQL 18.7** across every runtime environment and remove `node:sqlite` completely:

- **Production & Docker / CI (`DATABASE_URL` set):** Connect via `node-postgres` (`pg.Pool`) and `drizzle-orm/node-postgres` to `postgres:18.7-alpine` (or managed Cloud SQL PostgreSQL 18). Docker Compose mounts `/var/lib/postgresql` per PostgreSQL 18 container layout.
- **Zero-dependency local development & AI Studio preview (`DATABASE_URL` unset):** Boot automatically on embedded **PGlite `0.5.17`** (`@electric-sql/pglite`, real PostgreSQL 18.7 compiled to WASM) via `drizzle-orm/pglite`, persisted at `PGLITE_DATA_DIR` (`./data/pglite` by default) or `memory://` in tests.
- **Single-process safety for PGlite:** `server/db/client.ts` enforces a PID-checked `.pglite.lock` file so concurrent processes cannot corrupt the embedded PGlite data directory.
- **Logical PostgreSQL backups:** Encrypted `UDCBK2` backups use `pg_dump` in PostgreSQL mode and `@electric-sql/pglite-tools` `pgDump` in PGlite mode, with automated restore verification in an ephemeral PostgreSQL 18 instance.
- **Truthful `/api/v1/health`:** Queries live `SELECT version()`, active driver (`pglite` | `postgresql`), applied migration count from `drizzle.__drizzle_migrations`, and verified RLS status.

## Consequences

### Positive
- Identical PostgreSQL 18 SQL dialect, `UUID`, `JSONB`, `TIMESTAMPTZ`, triggers, and **real Row-Level Security** execute in every environment — including `npm test` and AI Studio preview with zero external daemons.
- Eliminates an entire class of "works on SQLite, breaks on Postgres" bugs.
- One migration runner (`npm run db:migrate`) and one schema definition govern both local and production deployments.

### Trade-offs & Mitigations
- **Memory footprint in PGlite mode:** Measured steady-state RSS is ~407 MB (~591 MB during cold `initdb`). Containers running without `DATABASE_URL` should allocate at least `1 GiB` RAM, and tests must call `closeDbHandle()` in `after()` hooks to reclaim WASM memory.
- **Upgrade from v4.x SQLite instances:** SiftLake 5.0.0 is a clean PostgreSQL 18 baseline; existing v4.x installations migrate by exporting datasets/schemas via API or starting fresh on PostgreSQL 18 (documented in `CHANGELOG.md`).
