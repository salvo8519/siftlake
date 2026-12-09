# Changelog

All notable changes to **SiftLake** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [5.0.0] — 2026-12-09

SiftLake **5.0.0** unifies the entire platform—Operational Console, REST API Gateway, Go Collector, and Rust Streaming Engine—on **PostgreSQL 18.7** with fail-closed multi-tenant Row-Level Security (RLS), zero-config embedded **PGlite 0.5.17** for local development, type-safe database access across all three languages, and strict code quality gates.

### Breaking Changes

- **Removed `node:sqlite` and `CONSOLE_SQLITE_PATH`**: The Operational Console no longer stores state in SQLite.
  - **Local development** automatically runs embedded **PGlite 0.5.17** (PostgreSQL 18.7 compiled to WebAssembly) persisted in `COLLECTOR_PGLITE_DIR` (default `./data/pglite`) with zero external services required.
  - **Production** runs against **PostgreSQL 18.7** via `DATABASE_URL` (`postgres:18.7-alpine` in Docker Compose and Kubernetes Helm).
- **Consolidated SQL migrations**: Legacy `migrations/001_init.sql`–`005_v3_enterprise.sql` are replaced by Drizzle-managed baseline migrations:
  - `migrations/0000_baseline.sql` (22 tables across control-plane, governance, and data-plane schemas)
  - `migrations/0001_rls_and_roles.sql` (`collector_app` least-privilege role, fail-closed `ENABLE` + `FORCE ROW LEVEL SECURITY` policies, and RBAC system-role protection triggers)
- **Go ↔ Rust Worker Contract v1.1** (`contract_version: "1.1"`): Added `tenant_id` propagation from `go-collector` into `rust-engine` so both workers execute under `SET LOCAL ROLE collector_app` and `set_config('app.tenant_id', $1, true)` inside every database transaction.
- **Encrypted backup format (`UDCBK2` logical snapshots)**: Console backups now capture portable PostgreSQL logical table snapshots rather than SQLite WAL files, with automated round-trip restore verification against an isolated ephemeral PGlite instance.

### Added

- **Single-source database architecture**:
  - Drizzle ORM schema in `server/db/schema.ts` shared across PostgreSQL 18.7 (`pg`) and embedded PGlite 0.5.17 (`@electric-sql/pglite`).
  - Unified `withTenantTx(tenantId, fn)` and `withSystemTx(fn)` transaction wrappers enforcing `SET LOCAL ROLE collector_app` and `app.tenant_id` GUC isolation on every tenant query.
  - Health endpoint `/api/v1/health` now reports database driver (`postgres` / `pglite`), PostgreSQL version, and `rls_enforced` status.
- **Polyglot worker hardening**:
  - `go-collector`: type-safe SQL queries generated with **`sqlc`** (`pgx/v5`), transaction-scoped RLS tenant context, and Contract v1.1 emission.
  - `rust-engine`: async **`sqlx`** + Tokio PostgreSQL loader with transactional RLS context, structured `quarantine_rows` persistence, and strict `cargo clippy -D warnings` enforcement.
- **Developer workflow & governance**:
  - Canonical `Makefile` developer interface: `make dev`, `make prod`, `make stop`, `make test`, `make migrate`, `make db-reset`.
  - Root `AGENTS.md` architecture & engineering contract plus 3 Architecture Decision Records in `docs/adr/`:
    - `0001-postgresql-18-and-pglite.md`
    - `0002-drizzle-single-schema-and-rls.md`
    - `0003-go-rust-contract-v1-1-and-sqlc-sqlx.md`
  - **Biome** (`npm run check` / `npm run check:fix`) and strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`).
- **Expanded verification suites**:
  - **40 backend, security, and RLS tests** (`npm test`), including dedicated fail-closed multi-tenant RLS isolation, event bus, Prometheus metrics, OpenAPI spec, and HMAC webhook suites.
  - **9 deterministic API golden characterization suites** (`npm run test:characterization`) locking API response shapes across upgrades.

### Changed

- **Modular frontend & shared domain types**:
  - Shared domain types consolidated in `shared/types/` (`src/types.ts` re-exports from `shared/types`).
  - Large React operational views (`SourcesView`, `SecurityView`, `JobsView`, `ConnectionsView`) refactored into focused subcomponents (`< 500` lines per file).
  - Reorganized collapsible 3-section ERP navigation sidebar promoting **Keys & KMS** (`nav-item-security_kms`) and **Backups** directly under Security & Governance.
  - Deduplicated cron scheduling, connector schema definitions, and validation utilities into shared modules.
- **CI/CD & Documentation**:
  - GitHub Actions CI (`ci.yml`) runs against PostgreSQL 18.7 service containers, enforces Biome, TypeScript, 40 unit/RLS tests, 9 golden characterization tests, Go `sqlc` + race tests, Rust `clippy` + tests, and zero-drift `npm run docs:sync -- --check`.
  - Regenerated bilingual EN/IT C4 architecture diagrams (`docs/assets/diagrams/`), 26 Retina screenshots, and EN/IT live demo captures aligned with v5.0.0.

### Upgrade Notes (4.x → 5.0.0)

1. **Back up existing 4.x data** before upgrading (export datasets/configurations via `/api/v1` or create a 4.x archive).
2. **Remove `CONSOLE_SQLITE_PATH`** from `.env`.
   - For local dev, optionally set `COLLECTOR_PGLITE_DIR=./data/pglite` (enabled by default when `DATABASE_URL` is unset).
   - For production, provision **PostgreSQL 18.7** and set `DATABASE_URL`.
3. **Run migrations**: `npm run db:migrate` (or `make migrate`) applies `0000_baseline.sql` and `0001_rls_and_roles.sql`.
4. **Update Go/Rust worker binaries** (if deployed) together so `go-collector` and `rust-engine` both speak **Contract v1.1** with `tenant_id` propagation.

---

## [4.0.0] — 2026-11-15

- Initial public SiftLake release with 7 protocol connectors (`sftp`, `ftp`, `http_get`, `s3_bucket`, `sql_query`, `local_dir`, `webhook_push`), 8 streaming file formats (`csv`, `xlsx`, `json`, `jsonl`, `xml`, `txt`, `zip`, `pdf`), Dynamic Schema Registry with 3-level Data Contracts and Quarantine Replay, interactive RBAC matrix, KMS/OIDC/mTLS, SHA-256 hash-chained audit logs, OpenAPI 3.1 + Scalar docs, and bilingual EN/IT Zensical documentation portal.
