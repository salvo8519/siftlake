# SiftLake — Engineering & Coding Agent Guardrails (`AGENTS.md`)

This document is the authoritative operational reference for engineers and coding agents working on **SiftLake v5.x**. Follow every invariant below strictly before opening a PR or finalizing changes.

---

## 1. Canonical Commands

| Task | Command | Notes |
| :--- | :--- | :--- |
| Local dev console (embedded PG 18.7) | `npm run dev` | Boots Express + Vite on `:3000` with embedded **PGlite 0.5.17** (`PGLITE_DATA_DIR=./data/pglite`) and `MIGRATE_ON_START=true`. |
| Full local stack (Docker PG 18.7) | `make dev` | Starts PostgreSQL 18.7, RustFS, and NATS, applies Drizzle migrations, and launches `:3000` against `DATABASE_URL`. |
| Production-simulated stack | `make prod` | Builds and runs `docker-compose.yml` + `docker-compose.prod.yml` with `/api/v1/health` smoke check. |
| Stop Compose stack | `make stop` | Stops containers without destroying persistent volumes. |
| Apply migrations | `npm run db:migrate` / `make migrate` | Applies every pending file in `migrations/` in order, tracked by Drizzle, under `pg_advisory_lock`. |
| Generate new migration | `npm run db:generate` | Generates SQL migration from `server/db/schema/*.ts` via `drizzle-kit`. |
| Reset local database | `make db-reset` | Destructive local reset (removes `./data/pglite` or resets Compose DB and re-migrates). |
| TypeScript check + Biome check | `npm run lint && npm run check && npm run check:size` | Zero TypeScript errors (`tsc --noEmit`) and zero Biome errors (`biome check .`). Auto-fix formatting with `npm run check:fix`. |
| Production frontend build | `npm run build` | Builds Vite bundle into `dist/`. |
| Backend, RLS & module test suite | `npm test` | Runs every Node test file listed in the `test` script on isolated PGlite PG 18.7 instances (or live PG 18 when `DATABASE_URL` is set). |
| RLS policy suite only | `npm run test:rls` | Executes `tests/db-rls.test.ts` (dual-target PGlite / PostgreSQL 18). |
| API golden characterization suite | `npm run test:characterization` | Runs 9 API golden snapshot suites (`tests/characterization/api-golden.test.ts`). **Never regenerate snapshots silently.** |
| Docs-as-Code sync & check | `npm run docs:sync` / `npm run docs:sync -- --check` | Keeps bilingual EN + IT reference docs and `docs/reference/openapi.json` synchronized with source code. |
| Visual showcase & demo capture | `npm run docs:media` | Captures Retina dark-mode screenshots (EN + IT) and live MP4/GIF job demos via headless Chromium CDP + FFmpeg. |
| Streaming performance benchmark | `npm run benchmark` | Runs 100,000-row streaming contract validation benchmark. |
| Go & Rust worker checks (CI/local) | `make test` | Runs `go test -race ./...`, `sqlc compile`, `SQLX_OFFLINE=true cargo clippy --all-targets -- -D warnings`, and `cargo test`. |

---

## 2. Non-Negotiable Architectural Invariants

1. **Single Database Engine — PostgreSQL 18.7 Everywhere**
   - `node:sqlite` is permanently removed. Never import `node:sqlite`, `better-sqlite3`, or reintroduce `CONSOLE_SQLITE_PATH`.
   - Production uses PostgreSQL 18.7 (`DATABASE_URL` -> `drizzle-orm/node-postgres`).
   - Zero-config dev and AI Studio preview use embedded **PGlite 0.5.17** (`drizzle-orm/pglite` — genuine PostgreSQL 18.7 compiled to WASM).
   - `server/db/schema/*.ts` is the **single source of truth** for all 30 core tables. Demo domain tables (`real_estate_assets`, `infrastructure_works`) live separately in `server/db/schema/demo.ts` and are gated by `SEED_DEMO_TABLES`.

2. **Mandatory Fail-Closed Row-Level Security (RLS)**
   - Every tenant-scoped read or write MUST execute inside `withTenantTx(db, tenantId, async (tx) => ...)` (`server/db/rls.ts`), which sets `SET LOCAL ROLE collector_app` and `SELECT set_config('app.tenant_id', $1, true)`.
   - `withSystemTx` is strictly reserved for pre-auth lookups (login, session/API-key resolution), migrations, and explicit KMS key-ring operations (`encryption_keys` is denied to `collector_app`).
   - RLS policies MUST remain fail-closed (`tenant_id = current_setting('app.tenant_id', true)` — never add a `COALESCE(..., 'default')` fallback).
   - RLS is enabled, not forced: policies target `collector_app`, and the table owner (the login role that runs migrations and `withSystemTx`) is not restricted. Never add `FORCE ROW LEVEL SECURITY`: with a non-superuser owner (managed PostgreSQL) it blocks every system transaction. CI proves this path with a non-superuser owner.
   - `audit_logs` is strictly append-only for `collector_app` (`SELECT`, `INSERT` only; `UPDATE`/`DELETE` denied) and hash-chain inserts serialize via `pg_advisory_xact_lock`.
   - Go (`go-collector/internal/db/rls.go`) and Rust (`rust-engine/src/loader.rs`) workers MUST wrap every DB write/read in `SET LOCAL ROLE collector_app` + `set_config('app.tenant_id', $1, true)`.

3. **Single Source of Truth for Shared Contracts & Logic**
   - **Types:** Shared domain types belong in `shared/types/*.ts`. Both `server/` and `src/` import from `shared/types/`. Never duplicate entity interfaces.
   - **Cron parser:** `server/cron.ts` is the sole 5-field cron parser (imported by `server/scheduler.ts` and `server/calendars.ts`).
   - **Frontend shared modules:** Connector metadata/options belong in `src/components/shared/connectorMetadata.ts`; schedule formatting helpers belong in `src/components/shared/scheduleHelpers.ts`.
   - **Go/Rust Contract:** `docs/contract_go_rust.md` and `tests/fixtures/contract_v1_1_*.json` define Contract `v1.1`.
   - **Go SQL queries:** Defined in `go-collector/internal/db/queries/*.sql` and compiled via `sqlc` against `migrations/0000_baseline.sql`.

4. **Modularity & Maintainability Limits**
   - Keep `server.ts` as a thin composition root; domain routes live in `server/routes/*.ts` and DB access lives in `server/db/repositories/*.ts`.
   - Environment variables are read only through `server/config.ts` (typed accessors, validated at startup by `validateConfig()`); document new variables in `.env.example` and run `npm run docs:sync`. Biome `noProcessEnv` enforces this in `server/`.
   - Database libraries (`pg`, `drizzle-orm`, `@electric-sql/pglite`) are imported only under `server/db/` (and by the external SQL connector `server/adapters/sqlAdapter.ts`). Biome `noRestrictedImports` enforces this.
   - Server logs go through `server/logger.ts` (pino, structured JSON, secret redaction); `console` is reserved for CLI scripts.
   - Keep React view modules and sub-components under **500 lines** (`npm run check:size`, run in CI). Split a large view into a `use<View>` hook (state, data loading, handlers) and sub-components that receive its view model, as in `src/components/apiManagement/`. Preserve all `data-testid` attributes (`kms-rotate-btn`, `backups-create-btn`, `nav-item-*`, `sidebar-section-*`).
   - Never use floating `:latest` tags in `docker-compose.yml` or `docker-compose.prod.yml`.

5. **Security Baseline**
   - Never log or serialize raw secrets, API keys, passwords, or private keys. Use `maskSecretForUi()` and `AES-256-GCM` encryption (`server/crypto.ts`).
   - Preserve SSRF checks on outbound HTTP/webhooks, Zip-Slip guards, ReDoS regex guards, read-only SQL guards, and symlink-aware workspace confinement for `local_dir`.
   - Every `/api/v1/*` route added to `server/routes/publicV1.ts` MUST be documented in `server/openapi.ts` (enforced by `tests/openapi.test.ts`).

---

## 3. Pre-Merge Verification Checklist

Before finalizing any change:

1. `npm run check` and `npm run lint` pass with 0 errors.
2. `npm test` passes every test suite with 0 failures.
3. `npm run test:characterization` passes all 9 golden snapshots unchanged (unless an intentional version or contract change was explicitly approved).
4. `npm run docs:sync -- --check` passes with 0 drift.
5. `npm run build` succeeds cleanly.
6. Verify live `/api/v1/health` returns `"status": "ok"`, `"rls_enforced": true`, and truthful PostgreSQL 18 runtime metadata.
