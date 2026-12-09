# SiftLake Quality, Stability, and PostgreSQL Unification Plan

Date: 2026-12-08
Target release: 5.0.0 (from 4.0.0)
Audience: Maintainer, senior engineers, and coding agents
Scope: Verification report, PostgreSQL major version decision, codebase audit, and 6-phase execution plan.

Note on repository conventions: `AGENTS.md` does not currently exist at the repository root. Project commands and structure were read from `package.json`, `Makefile`, `CONTRIBUTING.md`, `tsconfig.json`, `docker-compose.yml`, `docker-compose.prod.yml`, and `.github/workflows/*.yml`. Creating `AGENTS.md` is scheduled in Phase F6.

---

## 1. Environment Verification (Part 1) and PostgreSQL Version Decision (Part 2)

### 1.1 Environment Verification in AI Studio (`/tmp/spike`)

All verification tests were executed in an isolated temporary directory (`/tmp/spike`) outside the repository on the AI Studio Linux container and deleted immediately after completion. No project files or dependencies were modified.

Available tooling in AI Studio:

```text
$ node -v && npm -v && npx tsx -v && which go rustc cargo docker psql 2>&1 || true
v22.23.5
10.9.9
tsx v4.23.15
node v22.23.5
```

`go`, `rustc`, `cargo`, `docker`, and `psql` are not installed in the AI Studio container. Any Go, Rust, Clippy, Docker Compose, or GitHub Actions execution item in this document is explicitly marked as `not verified in AI Studio`.

#### 1.1.1 Empirical PGlite-to-PostgreSQL Major Version Mapping

Executed in `/tmp/spike` and `/tmp/spike-ver`:

```bash
for v in 0.3.16 0.4.6 0.5.17 0.6.2; do
  npm install --no-audit --no-fund --silent @electric-sql/pglite@$v
  node -e "import('@electric-sql/pglite').then(async ({PGlite})=>{const db=new PGlite(); const r=await db.query('SELECT version()'); console.log('$v:', r.rows[0].version); await db.close();})"
done
```

Observed output:

```text
0.3.16: PostgreSQL 17.5 on aarch64-unknown-linux-gnu, compiled by emcc 3.1.74, 32-bit
0.4.6:  PostgreSQL 17.5 on wasm32-unknown-linux-gnu, compiled by emcc 3.1.74, 32-bit
0.5.17: PostgreSQL 18.7 (PGlite 0.5.17) on wasm32-unknown-emscripten, compiled by emcc 6.0.13, 32-bit
0.6.2:  PostgreSQL 19.0 (PGlite 0.6.2) on wasm32-unknown-emscripten, compiled by emcc 6.0.13, 32-bit
```

#### 1.1.2 Verification (a)-(e) on `@electric-sql/pglite@0.5.17`

Installed package versions in `/tmp/spike`:

```text
@electric-sql/pglite  0.5.17
drizzle-orm           0.45.4
drizzle-kit           0.31.11
pg                    8.23.1
tsx                   4.23.15
typescript            7.0.2
```

Commands executed:

```bash
# (b) Generate SQL migration from Drizzle pg-core schema (tenants + items)
npx drizzle-kit generate

# (c) Compile dual-driver code (drizzle-orm/pglite and drizzle-orm/node-postgres) with strict: true
npx tsc --noEmit

# (a, b, e) Cold init PGlite on /tmp/spike/data, apply Drizzle migration, configure collector_app + RLS, seed 2 tenants
npx tsx /tmp/spike/step1_init_migrate.ts

# (a, e) Separate Node process: reopen /tmp/spike/data, verify persistence, RLS isolation, advisory locks, concurrency
npx tsx /tmp/spike/step2_reopen_rls.ts

# (d) Start Express HTTP server via tsx using PGlite, query /health and /items/:tenantId
npx tsx /tmp/spike/step3_tsx_server.ts

# (e) Measure concurrent delayed transactions and second-process open behavior, then delete /tmp/spike
npx tsx /tmp/spike/step4_limits.ts && du -sh /tmp/spike/data && rm -rf /tmp/spike
```

Real outputs:

```text
# drizzle-kit generate
2 tables: items (4 columns, 1 index, 1 fk), tenants (3 columns)
[ok] migrations/0000_early_hydra.sql

# tsc --noEmit (strict: true, shared AppDb repository used by both drizzle-orm/pglite and drizzle-orm/node-postgres)
TSC_STRICT_OK

# step1_init_migrate.ts (process 1)
PG_VERSION: PostgreSQL 18.7 (PGlite 0.5.17) on wasm32-unknown-emscripten, compiled by emcc 6.0.13, 32-bit
COLD_INIT_MS: 4247.1
MIGRATIONS_APPLIED: 1
INIT_RSS_MB: 590.8 HEAP_MB: 26.2

# step2_reopen_rls.ts (process 2, after restart)
WARM_REOPEN_MS: 544.1
SUPERUSER_ROWS: 2 item_a1,item_b1
TENANT_A_ROWS: 1 item_a1
NO_TENANT_ROWS: 0
CROSS_TENANT_INSERT_BLOCKED: true 42501: new row violates row-level security policy for table "items"
SAME_TENANT_INSERT_OK: true
CONCURRENT_TX_TEST: OK (A=2, B=1)
ADVISORY_LOCK: true UNLOCK: true
REOPEN_RSS_MB: 406.8 HEAP_MB: 27.0

# step3_tsx_server.ts (Express + tsx + PGlite)
HTTP_HEALTH: {"ok":true,"engine":"pglite","version":"PostgreSQL 18.7 (PGlite 0.5.17) ..."}
HTTP_TENANT_A: {"tenantId":"tenant_a","count":2}
HTTP_TENANT_B: {"tenantId":"tenant_b","count":1}

# step4_limits.ts (async I/O delays inside concurrent transactions + second PGlite handle)
CONCURRENT_DELAYED_TX: [
  {"tenantId":"tenant_a","seenSetting":"tenant_a","seenUser":"collector_app","rowCount":2},
  {"tenantId":"tenant_b","seenSetting":"tenant_b","seenUser":"collector_app","rowCount":1},
  {"tenantId":"tenant_a","seenSetting":"tenant_a","seenUser":"collector_app","rowCount":2}
]
SECOND_INSTANCE_SAME_DIR: OPENED (WARNING: no lock error)

# Disk footprint and cleanup
39M /tmp/spike/data
SPIKE_CLEANED_UP
```

#### 1.1.3 Observed Limits and Operational Implications

1. **Memory footprint**: PGlite allocates ~591 MB RSS during cold WASM `initdb` and stabilizes around ~407 MB RSS on warm reopen (JS heap remains ~27 MB). Any container running PGlite (AI Studio preview or Cloud Run without `DATABASE_URL`) requires at least 1 GiB RAM. Production deployments must always supply `DATABASE_URL` to use `node-postgres`.
2. **Startup latency**: Cold directory initialization takes ~4.2 s; warm reopen takes ~0.54 s. The server boot sequence must `await` database readiness and optional migrations before accepting traffic or expose `/api/v1/health` with readiness status.
3. **Disk footprint**: A freshly initialized PGlite PGDATA directory occupies ~39 MB (base catalogs + WAL segments), compared to ~100 KB for SQLite. `./data` is already in `.gitignore`; `PGLITE_DATA_DIR` must default to `./data/pglite`.
4. **Single connection serialization**: PGlite exposes one embedded backend session. Concurrent Drizzle `db.transaction()` calls (even with async I/O delays inside) are cleanly serialized by PGlite's internal mutex with zero cross-tenant GUC leakage, but write concurrency is strictly 1 transaction at a time.
5. **No cross-process file lock on PGDATA**: Opening a second PGlite instance against the same `./data` directory in another Node process did not raise a lock error. Running a separate `npm run db:migrate` CLI process while `npm run dev` (PGlite) is running risks PGDATA corruption. Mitigation: PGlite mode uses `MIGRATE_ON_START=true` in-process (default when `DATABASE_URL` is unset), and `npm run db:migrate` writes/checks a PID lockfile inside `PGLITE_DATA_DIR` when operating without `DATABASE_URL`.

---

### 1.2 PostgreSQL Major Version Decision (Part 2)

Evaluated against the four mandatory criteria using official sources as of 2026-12-08:

| Criterion | PostgreSQL 16 | PostgreSQL 17 | PostgreSQL 18 | PostgreSQL 19 |
| :--- | :--- | :--- | :--- | :--- |
| Community status & support window (`postgresql.org/support/versioning/`) | Stable since 2023-09-14; EOL 2028-11-09 | Stable since 2024-09-26; EOL 2029-11-08 | Stable since 2025-09-25; EOL 2030-11-14 | Stable since 2026-11-19; EOL 2031-11-19 |
| PGlite npm release (verified via `SELECT version()`) | `0.2.x` (legacy architecture) | `0.3.16` / `0.4.6` (PG 17.5) | `0.5.17` (PG 18.7) | `0.6.2` (PG 19.0, current `latest`) |
| Official Docker Hub Alpine image (`hub.docker.com/_/postgres`) | `postgres:16-alpine` | `postgres:17-alpine` | `postgres:18-alpine` (`18.7-alpine`) | `postgres:19-alpine` (`19.0-alpine`) |
| Google Cloud SQL for PostgreSQL (`cloud.google.com/sql/docs/postgres/db-versions`) | Supported (`POSTGRES_16`) | Supported (`POSTGRES_17`) | Supported (`POSTGRES_18`, default for new instances) | Not yet GA in Cloud SQL production support |

**Decision: Standardize on PostgreSQL 18 everywhere.**

Rationale: PostgreSQL 19 is available in `@electric-sql/pglite@0.6.2` and `postgres:19-alpine`, but it is not yet generally available on Google Cloud SQL for PostgreSQL (required for Cloud Run deployment from AI Studio). PostgreSQL 18 is the newest major version that satisfies all four criteria, is supported by the community until November 14, 2030, is the default major version on Cloud SQL (`POSTGRES_18`), and is natively bundled (18.7) in `@electric-sql/pglite@0.5.17`.

**Exact versions to pin:**

- npm runtime driver (embedded dev/AI Studio): `@electric-sql/pglite` pinned to exact `0.5.17` (no `^` caret, because `0.6.0+` upgrades to PostgreSQL 19.0 and breaks binary PGDATA compatibility).
- npm runtime driver (external PostgreSQL): `pg` `^8.23.1` (already installed).
- ORM & migration toolchain: `drizzle-orm` pinned to `0.45.4`, `drizzle-kit` pinned to `0.31.11` (devDependency).
- Docker Compose (`docker-compose.yml`, `docker-compose.prod.yml`): `postgres:18.7-alpine` (matches PGlite 0.5.17 minor release 18.7).
- GitHub Actions CI service container (`.github/workflows/ci.yml`): `postgres:18.7-alpine`.
- Cloud SQL target version: `POSTGRES_18`.

**PostgreSQL 18 Docker volume layout requirement:** Starting with PostgreSQL 18 official Docker images, `VOLUME` and `PGDATA` moved to `/var/lib/postgresql` (data stored under `/var/lib/postgresql/18/docker`) rather than `/var/lib/postgresql/data`. Both `docker-compose.yml` and `docker-compose.prod.yml` must mount `postgres_data:/var/lib/postgresql`.

---

## 2. Current State Audit

### 2.1 Tables Inventory and Drift vs `migrations/001-005`

`server/db.ts` currently defines **32 SQLite tables** via inline `CREATE TABLE IF NOT EXISTS` statements and 6 `PRAGMA table_info(...)` ad-hoc `ALTER TABLE` blocks (lines 48-580). By contrast, `migrations/001_init.sql` through `migrations/005_v3_enterprise.sql` define only **22 PostgreSQL tables**, leaving **10 console tables completely absent from PostgreSQL**.

| Table | Category | In `server/db.ts` | In `migrations/` | Primary Owner Modules | Schema Drift / Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `tenants` | Core / Identity | Yes | `002`, `003` | `db.ts`, `platform.ts` | `002` seeds old name `Universal Data Collector` instead of `SiftLake`. |
| `console_roles` | Core / RBAC | Yes | `002`, `003` | `db.ts`, `platform.ts` | SQLite uses `permissions_json TEXT`; PG `002` uses `permissions TEXT[]`. |
| `console_users` | Core / Identity | Yes | `002`, `003` | `db.ts`, `platform.ts` | PG `002` omits `global_role`; PG enforces `UNIQUE(username)` while SQLite allows empty default. |
| `tenant_memberships` | Core / Identity | Yes | **Missing** | `db.ts` | Defined in SQLite, unused in PG migrations. |
| `user_sessions` | Core / Identity | Yes | **Missing** | `platform.ts`, `metrics.ts` | Completely missing from PostgreSQL migrations. |
| `tenant_api_keys` | Core / Auth | Yes | `002`, `003` | `platform.ts` | PG `002` lacks `expires_at`, `rate_limit_tier`, `rate_limit_per_min`, `daily_quota`; `scopes TEXT[]` vs `scopes_json TEXT`. |
| `audit_logs` | Core / Audit | Yes | `002`, `003` | `platform.ts`, `backups.ts` | PG `002` lacks tamper-evident hash chain columns `prev_hash` and `entry_hash`. |
| `tenant_connections` | Core / Config | Yes | `002`, `003` | `tenantStore.ts`, `kms.ts` | SQLite `TEXT`, PG `JSONB`. |
| `tenant_virtual_files` | Core / Dev Staging | Yes | **Missing** | `tenantStore.ts` | Completely missing from PostgreSQL migrations. |
| `collector_sources` | Core / Ingestion | Yes | `002`, `003` | `tenantStore.ts`, `contracts.ts`, `metrics.ts` | PG `002` has obsolete `CHECK` constraints blocking `s3_bucket`, `ftp`, `sql_query`, `webhook_push`, `xlsx`/`pdf`/`zip`/`xml`/`txt`/`jsonl`, and dynamic schemas; lacks `http_etag` and `http_last_modified`. |
| `collector_jobs` | Core / Scheduling | Yes | **Missing** | `jobs.ts`, `calendars.ts` | Completely missing from PostgreSQL migrations (including `schedule_config_json`). |
| `schedule_calendars` | Core / Scheduling | Yes | **Missing** | `calendars.ts` | Completely missing from PostgreSQL migrations. |
| `scheduler_state` | Core / Scheduling | Yes | **Missing** | `scheduler.ts`, `metrics.ts` | Completely missing from PostgreSQL migrations. |
| `collector_runs` | Core / Execution | Yes | `001`, `002`, `003` | `tenantStore.ts`, `contracts.ts`, `server.ts`, `metrics.ts`, `go-collector` | PG `001` uses `run_id UUID`, `finished_at` nullable; SQLite uses `run_id TEXT`, `finished_at NOT NULL`. |
| `collector_locks` | Core / Execution | Yes | `001`, `002`, `003` | `tenantStore.ts`, `server.ts`, `go-collector` | PG `001` PK is `(source_id)` without `tenant_id` and lacks `active` column. |
| `collector_logs` | Core / Observability | Yes | **Missing** | `tenantStore.ts`, `server.ts` | Completely missing from PostgreSQL migrations. |
| `quarantine_rows` | Core / Quality | Yes | `001`, `002`, `003` | `tenantStore.ts`, `contracts.ts`, `server.ts`, `metrics.ts`, `rust-engine` | PG `001` uses `raw_record JSONB` and `run_id UUID`; SQLite uses `raw_record_json TEXT` and `run_id TEXT`. |
| `rustfs_objects` | Core / Archive | Yes | **Missing** | `tenantStore.ts`, `server.ts` | Completely missing from PostgreSQL migrations. |
| `dataset_schemas` | Core / Contracts | Yes | `004` | `contracts.ts`, `tenantStore.ts`, `backups.ts` | PG `004` RLS uses fail-open `COALESCE(current_setting('app.tenant_id', true), 'default')` without `FORCE RLS` or `GRANT TO collector_app`. |
| `dataset_records` | Core / Silver Data | Yes | `004` | `contracts.ts`, `tenantStore.ts`, `backups.ts` | Same PG `004` RLS gap. |
| `source_mappings` | Core / Contracts | Yes | `004` | `contracts.ts`, `tenantStore.ts` | Same PG `004` RLS gap. |
| `dataset_schema_versions` | Core / Governance | Yes | `005` | `contracts.ts` | PG `005` RLS uses third variable name `app.current_tenant` without `FORCE RLS` or `GRANT TO collector_app`. |
| `column_lineage_edges` | Core / Governance | Yes | `005` | `contracts.ts` | Same PG `005` RLS gap. |
| `encryption_keys` | Core / Security | Yes | `005` | `kms.ts`, `crypto.ts`, `backups.ts` | Global key-ring table (no `tenant_id`); requires explicit controlled access policy. |
| `enterprise_security_config` | Core / Security | Yes | `005` | `oidc.ts`, `kms.ts`, `natsQueue.ts` | Same PG `005` RLS gap. |
| `mtls_certificates` | Core / Security | Yes | `005` | `mtls.ts`, `kms.ts` | Same PG `005` RLS gap. |
| `worker_queue_jobs` | Core / Queue | Yes | `005` | `natsQueue.ts` | Same PG `005` RLS gap. |
| `backup_snapshots` | Core / Backups | Yes | `005` | `backups.ts` | Same PG `005` RLS gap. |
| `alert_webhooks` | Core / Alerts | Yes | **Missing** | `webhooks.ts`, `kms.ts`, `metrics.ts` | Completely missing from PostgreSQL migrations. |
| `webhook_deliveries` | Core / Alerts | Yes | **Missing** | `webhooks.ts`, `metrics.ts` | Completely missing from PostgreSQL migrations. |
| `real_estate_assets` | **Demo Domain** | Yes | `001`, `002`, `003` | `tenantStore.ts`, `rust-engine` | Domain-specific demo table embedded in core schema; PG `001` PK lacks `tenant_id`. Separate from core in F3. |
| `infrastructure_works` | **Demo Domain** | Yes | `001`, `002`, `003` | `tenantStore.ts` | Domain-specific demo table embedded in core schema; PG `001` PK lacks `tenant_id`. Separate from core in F3. |

#### RLS Session Variable Fragmentation Across `migrations/003-005`

- `migrations/003_rls_security.sql` reads `app.workspace_id`, `app.user_id`, `app.role_code`, and `app.permissions`, applies `FORCE ROW LEVEL SECURITY`, and grants privileges to `collector_app` on 12 tables.
- `migrations/004_universal_schemas.sql` reads `COALESCE(current_setting('app.tenant_id', true), 'default')` (fails open to `'default'` when unset), omits `FORCE ROW LEVEL SECURITY`, omits `WITH CHECK`, and grants nothing to `collector_app`.
- `migrations/005_v3_enterprise.sql` reads `current_setting('app.current_tenant', true)` (a third distinct variable name), omits `FORCE ROW LEVEL SECURITY`, and grants nothing to `collector_app`.

Phase F3 replaces all three with one uniform, fail-closed policy model using `collector_app NOBYPASSRLS`, `ENABLE + FORCE ROW LEVEL SECURITY`, and `current_setting('app.tenant_id', true)` across every tenant-scoped table.

### 2.2 Database Access Points per File (SQLite `node:sqlite`)

Every file calling `getConsoleDb()` (excluding `RegExp.prototype.exec` in `server/parsers.ts` and external connector `sqlAdapter.ts`):

| File | `.prepare()` calls | SQL `db.exec()` calls | Explicit `BEGIN`/`COMMIT`/`ROLLBACK` statements | Tables Touched |
| :--- | :---: | :---: | :---: | :--- |
| `server/platform.ts` | 45 | 0 | 0 | `tenants`, `console_roles`, `console_users`, `tenant_api_keys`, `user_sessions`, `audit_logs` |
| `server/tenantStore.ts` | 40 | 0 | 0 | `tenant_connections`, `tenant_virtual_files`, `collector_sources`, `collector_runs`, `collector_locks`, `collector_logs`, `quarantine_rows`, `rustfs_objects`, `dataset_schemas`, `dataset_records`, `source_mappings`, `real_estate_assets`, `infrastructure_works` |
| `server/contracts.ts` | 23 | 9 | 9 | `dataset_schemas`, `dataset_schema_versions`, `dataset_records`, `source_mappings`, `column_lineage_edges`, `collector_sources`, `collector_runs`, `quarantine_rows` |
| `server/kms.ts` | 13 | 3 | 3 | `encryption_keys`, `enterprise_security_config`, `tenant_connections`, `alert_webhooks`, `mtls_certificates` |
| `server.ts` | 13 | 0 | 0 | `collector_runs`, `collector_locks`, `collector_logs`, `quarantine_rows`, `rustfs_objects` (inline queries inside route handlers) |
| `server/metrics.ts` | 11 | 0 | 0 | `collector_runs`, `collector_sources`, `quarantine_rows`, `scheduler_state`, `user_sessions`, `alert_webhooks`, `webhook_deliveries` |
| `server/calendars.ts` | 10 | 0 | 0 | `schedule_calendars`, `collector_jobs` |
| `server/db.ts` | 9 | 22 | 0 | All 32 tables (DDL, pragmas, column checks, triggers, seeds) |
| `server/backups.ts` | 9 | 1 | 0 | `backup_snapshots`, `encryption_keys`, `audit_logs`, `collector_sources`, `dataset_schemas`, `dataset_records` (+ direct `DatabaseSync` temp restore check) |
| `server/webhooks.ts` | 9 | 0 | 0 | `alert_webhooks`, `webhook_deliveries` |
| `server/jobs.ts` | 8 | 0 | 0 | `collector_jobs` |
| `server/natsQueue.ts` | 7 | 0 | 0 | `worker_queue_jobs`, `enterprise_security_config` |
| `server/mtls.ts` | 5 | 0 | 0 | `mtls_certificates` |
| `server/crypto.ts` | 4 | 0 | 0 | `encryption_keys` |
| `server/scheduler.ts` | 4 | 0 | 0 | `scheduler_state` |
| `server/oidc.ts` | 3 | 0 | 0 | `enterprise_security_config` |
| **Total (16 files)** | **213** | **35** | **12** | **32 tables** |

### 2.3 Verification of the 17 Reported Issues

| # | Issue | Status | Codebase Evidence |
| :-: | :--- | :--- | :--- |
| 1 | Go collector rejects every Rust engine report (`1.0` vs `1.1`) | **Confirmed** | `go-collector/internal/runner/engine.go:16` sets `const ContractVersion = "1.0"` and line 119 rejects `report.ContractVersion != ContractVersion`. `rust-engine/src/schema.rs:9` defines `pub const CONTRACT_VERSION: &str = "1.1"` and `rust-engine/src/main.rs:280,325,357` always emits `"1.1"`. `go-collector/internal/runner/runner_test.go:72-80` uses `fakeEngine` which stamps `rep.ContractVersion = ContractVersion`, hiding the mismatch. Live binary execution: `not verified in AI Studio`. |
| 2 | Incomplete/missing `go.sum` and unversioned `Cargo.lock`; CI hides it | **Confirmed** | Neither `go-collector/go.sum` nor `rust-engine/Cargo.lock` exists in the repository. `.github/workflows/ci.yml:52-53` runs `go mod tidy` and `go vet ./...`, never `go test`. Go/Rust build execution: `not verified in AI Studio`. |
| 3 | Console uses only SQLite while `/api/v1/health`, README, and `docker-compose.prod.yml` claim PG 16 + RLS | **Confirmed** | `server/db.ts:3` uses only `DatabaseSync` from `node:sqlite`. `server/pgRlsAdapter.ts:9-25` hardcodes `rlsPolicyReady: true`, `migrationsApplied: ['001_init.sql','002_multitenant_console.sql','003_rls_security.sql']`, and reports `'postgresql-16-rls'` whenever `DB_ENGINE=postgres` + DSN env vars are present without opening a PG connection. `server.ts:2385-2403` serves that directly in `/api/v1/health`. `docker-compose.prod.yml:26` sets `CONSOLE_SQLITE_PATH: "/app/data/collector_console.db"`. |
| 4 | `make migrate` applies only `001` and `002` out of 5; 10 console tables missing in PG | **Confirmed** | `Makefile:78-80` pipes only `migrations/001_init.sql` and `migrations/002_multitenant_console.sql`. Section 2.1 confirms 10 tables from `server/db.ts` are absent from all 5 SQL files. |
| 5 | Playwright test fails at login (`Platform Admin` vs `Admin`) | **Confirmed** | `tests/e2e/console.spec.ts:22` looks for `button` matching `/Admin Piattaforma\|Platform Admin/i`, while `src/components/LoginView.tsx:386` renders `{ persona: 'platform_admin', label: 'Admin' }`. Browser run: `not verified in AI Studio`. |
| 6 | 65 duplicated types between `server/` and `src/types/collector.ts` | **Confirmed** | Automated AST/regex scan found **65 exact duplicated exported interface/type names** between `src/types/collector.ts` (97 exported types) and `server/*.ts` (106 exported types). |
| 7 | Monolithic `server.ts` (~4,100 lines, ~121 routes) | **Confirmed** | `server.ts` is **4,115 lines** containing **120 HTTP route registrations** (`app.get/post/put/patch/delete`) plus 8 middleware/catch-all handlers (`128` total `app.*` calls). |
| 8 | Duplicated backend and UI logic | **Confirmed** | Cron parsing duplicated between `server/calendars.ts:102-160` (`parseCronFieldLocal`, `parseCron5`) and `server/scheduler.ts:6-65` (`parseCronField`, `parseCronExpression`). `JobsView.tsx` and `SchedulerView.tsx` both manage job schedule drawer state, cron/calendar fetching, and schedule helpers. `SchemasView.tsx` and `SourcesView.tsx` duplicate schema inference / contract display patterns. `OnboardingWizardModal.tsx:35-48` (`CONNECTOR_OPTIONS`) and `ConnectionsView.tsx:46-57` (`CONNECTOR_TABS`) duplicate connector metadata and connection test forms. |
| 9 | Large React views (1,400-1,600 lines) | **Confirmed** | `SourcesView.tsx` (1,581 lines), `SchemasView.tsx` (1,530), `EnterpriseSecurityView.tsx` (1,484), `SchedulerView.tsx` (1,418); additionally `ApiManagementView.tsx` (1,391), `ConnectionsView.tsx` (1,333), `RolesView.tsx` (1,157), `JobsView.tsx` (1,133). |
| 10 | Implicit TypeScript strictness, no linter/formatter, 5 unused imports | **Confirmed** | `tsconfig.json` omits `"strict": true` and `"noUnusedLocals": true`. `package.json` `lint` runs only `tsc --noEmit` (no ESLint/Biome/Prettier). Running `tsc --noEmit --noUnusedLocals` reports exactly **5 unused imports**: `fs` (`server.ts:3`) and `KeyRound`, `Layers`, `Lock`, `ShieldCheck` (`src/components/EnterpriseSecurityView.tsx:6-12`). `tsc --noEmit --strict` currently produces 0 errors under TypeScript 7.0.2. |
| 11 | 4 clippy warnings in Rust engine | **Not verified in AI Studio** | `cargo` / `clippy` are not installed in AI Studio. Files present under `rust-engine/src/` (`contract.rs`, `loader.rs`, `main.rs`, `parser.rs`, `quarantine.rs`, `schema.rs`, `validator.rs`); must be verified and fixed with `cargo clippy --all-targets -- -D warnings` in local/CI environment during F5. |
| 12 | Untested backend modules (`eventBus`, `metrics`, `openapi`, `pgRlsAdapter`, `webhooks`) | **Confirmed** | None of `server/eventBus.ts`, `server/metrics.ts`, `server/openapi.ts`, `server/pgRlsAdapter.ts`, or `server/webhooks.ts` are imported or unit-tested in `tests/backend.test.ts` or `tests/e2e-channels.test.ts`. |
| 13 | CI missing `go test`, Playwright manual-only, no Go/Rust contract test | **Confirmed** | `.github/workflows/ci.yml:48-57` runs `go vet` (no `go test`) and `cargo test` (no cross-binary contract test). `.github/workflows/e2e.yml:3-4` triggers only on `workflow_dispatch`. |
| 14 | Unpinned `rustfs/rustfs:latest` image | **Confirmed** | `docker-compose.yml:34` specifies `image: rustfs/rustfs:latest`. |
| 15 | Outdated README numbers and version/storage claims | **Confirmed** | `README.md:46,331` and `README.it.md:46,326` report `24` backend tests (actual suite has `25` passing tests across 10 suites), badge lists `version-4.0.0` and `SQLite WAL | PostgreSQL 16 RLS`, and contract claims `v1.0`. |
| 16 | Gallery screenshots reflect old sidebar | **Confirmed** | `docs/assets/screenshots/` contains 13 EN and 13 IT PNGs captured prior to the 3-section collapsible sidebar; `scripts/capture-showcase.mjs:59` still clicks the removed `Security` single nav item (`{ nav: 'Security', file: '11-enterprise-security.png' }`). |
| 17 | Split schema (`server/db.ts` vs `migrations/`), no migration tracking, domain tables in core | **Confirmed** | Confirmed in Section 2.1: two diverging schemas, no tracking table (`__drizzle_migrations`), and demo tables `real_estate_assets` + `infrastructure_works` baked into core DDL and seed logic. |

---

## 3. Phased Implementation Plan

Every phase keeps `main` green and bootable both in AI Studio (`npm run dev`, zero external services) and via Docker/GitHub, and updates documentation for whatever changes in that phase.

---

### Phase F1: Safety Net

**Goal:** Eliminate active cross-component breakage, lock worker builds, and establish regression protection (API golden characterization tests, reliable Playwright selectors, Go/Rust contract test, CI gates) before refactoring.

**Issues addressed:** #1, #2, #5, #13.

**Files touched:**
- `go-collector/internal/runner/engine.go`, `go-collector/internal/runner/orchestrator.go`, `go-collector/internal/runner/runner_test.go`, `go-collector/go.sum`
- `rust-engine/Cargo.lock`, `rust-engine/src/schema.rs` (contract fixture test)
- `tests/fixtures/contract_v1_1_job.json`, `tests/fixtures/contract_v1_1_report.json` (shared JSON contract fixtures)
- `tests/characterization/api-golden.test.ts` and `tests/characterization/golden/*.json`
- `src/components/LoginView.tsx`, `src/components/ui/PinnableSidebar.tsx`, `src/components/EnterpriseSecurityView.tsx` (add stable `data-testid` attributes only)
- `tests/e2e/console.spec.ts`, `playwright.config.ts`
- `.github/workflows/ci.yml`, `.github/workflows/e2e.yml`
- `docs/contract_go_rust.md`, `docs/it/contract_go_rust.md`

**Ordered steps:**
1. **Fix Go/Rust contract mismatch (#1):** Update `go-collector/internal/runner/engine.go` so `ContractVersion = "1.1"` and add `SupportedContractVersions = map[string]bool{"1.0": true, "1.1": true}` when validating `EngineReport.ContractVersion`. Update `go-collector/internal/runner/runner_test.go` to test real JSON round-trip against shared fixtures (`tests/fixtures/contract_v1_1_*.json`) in addition to `fakeEngine`, and add an integration test invoking a compiled `rust-engine` binary when `RUST_ENGINE_BIN` is set.
2. **Generate and commit lockfiles (#2):** On a machine/CI runner with Go 1.23+ and Rust stable, run `cd go-collector && go mod tidy` to generate `go-collector/go.sum` and `cd rust-engine && cargo generate-lockfile` to generate `rust-engine/Cargo.lock`, and commit both. Remove `go mod tidy` from `.github/workflows/ci.yml` so CI fails if `go.mod`/`go.sum` drift.
3. **Add `go test` and Go/Rust contract verification to CI (#13):** In `.github/workflows/ci.yml` (`go-and-rust-workers`), run `go test -race ./...` in `go-collector`, build `rust-engine` release/debug binary, and run a cross-binary contract smoke test piping a `JobSpec` JSON from Go to `rust-engine` and validating stdout `EngineReport`.
4. **Build API characterization test suite (`tests/characterization/`):** Create `tests/characterization/api-golden.test.ts` that boots the Express app in-process against an isolated temp DB and hits every major endpoint group (`/api/v1/health`, `/api/auth/login`, `/api/dashboard`, `/api/sources`, `/api/jobs`, `/api/calendars`, `/api/schedule/preview`, `/api/schemas`, `/api/datasets`, `/api/quarantine`, `/api/connections`, `/api/webhooks`, `/api/audit-logs`, `/api/admin/roles`, `/api/admin/users`, `/api/admin/api-keys`, `/api/admin/oidc`, `/api/admin/kms`, `/api/admin/mtls`, `/api/admin/queue`, `/api/admin/backups`, `/api/v1/*`). Normalize nondeterministic fields (UUIDs, timestamps, hashes, latencies, random prefixes) and assert deep equality against committed golden JSON snapshots in `tests/characterization/golden/`.
5. **Stabilize Playwright E2E (#5, #13):** Add explicit `data-testid` attributes to login quick buttons (`login-demo-platform_admin`), form inputs, sidebar navigation items (`nav-item-<id>`), and primary action buttons in `LoginView.tsx`, `PinnableSidebar.tsx`, and `EnterpriseSecurityView.tsx`. Update `tests/e2e/console.spec.ts` to use `data-testid` selectors. Add a fast Playwright smoke job to `.github/workflows/ci.yml` (Chromium headless, 1 worker, running on PRs to `main`), while keeping `.github/workflows/e2e.yml` for full manual runs.
6. **Sync contract docs:** Update `docs/contract_go_rust.md` and `docs/it/contract_go_rust.md` to document Contract `v1.1` as canonical (backward-compatible with `1.0` input).

**Verification tests:**
- `npm test` (existing 25 tests) + `tsx --test tests/characterization/api-golden.test.ts` (all golden snapshots pass).
- `npm run lint && npm run build`.
- In local/CI (not verified in AI Studio): `cd go-collector && go test -race ./...`, `cd rust-engine && cargo test`, cross-binary Go->Rust contract test, and `npx playwright test`.

**Risks and mitigations:**
- *Risk:* Nondeterministic ordering or timestamps cause flaky golden snapshots. *Mitigation:* Deterministic normalizer sorting arrays by stable keys and scrubbing ISO timestamps, UUIDs, and hex hashes before comparison.
- *Risk:* Playwright CI job adds > 2 minutes to PR cycle time. *Mitigation:* Cache Playwright browsers (`~/.cache/ms-playwright`) and keep the PR smoke spec focused on login + core navigation + 1 mutation flow (~35-45 s).

**Completion criteria:**
- `go.sum` and `Cargo.lock` are committed; CI runs `go test -race ./...` without `go mod tidy`.
- Go collector accepts `rust-engine` `"1.1"` reports and cross-binary contract test passes in CI.
- `tests/characterization/api-golden.test.ts` passes deterministically on two consecutive runs.
- `tests/e2e/console.spec.ts` passes against `npm run dev` with `data-testid` selectors.

---

### Phase F2: Structure

**Goal:** Eliminate the 65 duplicated types, decompose the 4,115-line `server.ts` monolith into clean Express routers, and enforce explicit strict TypeScript + linter/formatter gates in CI without changing runtime behavior.

**Issues addressed:** #6, #7, #10.

**Files touched:**
- `shared/types/` (`index.ts`, `auth.ts`, `sources.ts`, `jobs.ts`, `schedules.ts`, `schemas.ts`, `security.ts`, `api.ts`)
- `src/types/collector.ts` (re-export from `shared/types/` + UI-only types like `ActiveView`, `Locale`)
- `server/*.ts` (import domain types from `../shared/types/...` instead of redefining)
- `server/middleware/auth.ts`, `server/middleware/errorHandler.ts`, `server/http/envelope.ts`
- `server/routes/` (`auth.ts`, `dashboard.ts`, `sources.ts`, `jobs.ts`, `schedules.ts`, `schemas.ts`, `datasets.ts`, `quarantine.ts`, `connections.ts`, `webhooks.ts`, `audit.ts`, `admin.ts`, `enterpriseSecurity.ts`, `publicV1.ts`, `system.ts`, `index.ts`)
- `server.ts` (reduced to ~150-250 lines: Express app wiring, Vite/static mounting, startup/shutdown lifecycle)
- `src/components/EnterpriseSecurityView.tsx` (remove 4 unused icon imports)
- `tsconfig.json`, `biome.json` (or `eslint.config.js`), `package.json`, `.github/workflows/ci.yml`

**Ordered steps:**
1. **Create `shared/types/` (#6):** Extract all 65 shared domain interfaces and union types into focused modules under `shared/types/`. Update `src/types/collector.ts` to re-export them (keeping UI-only types like `ActiveView`, `SidebarSection`) and update `server/*.ts` to import from `shared/types/`. Verify zero duplicated exported type names across `server/` and `src/types/`.
2. **Enable explicit strict TypeScript and add Biome linter/formatter (#10):** Update `tsconfig.json` to explicitly set `"strict": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`, and `"noFallthroughCasesInSwitch": true`. Remove the 5 unused imports (`fs` in `server.ts`, `KeyRound`/`Layers`/`Lock`/`ShieldCheck` in `EnterpriseSecurityView.tsx`). Add `@biomejs/biome` (single fast binary covering lint + format, minimal maintenance footprint for a solo maintainer) with `biome.json` and `"check": "biome check ."` script, wired into `.github/workflows/ci.yml`.
3. **Extract HTTP helpers and middleware from `server.ts` (#7):** Move `requireConsoleAuth`, `requirePublicApiAuth`, `sendV1Envelope`, `paginateArray`, `auditFromCtx`, and rate-limit helpers into `server/middleware/` and `server/http/`.
4. **Split `server.ts` into domain routers (`server/routes/`) (#7):** Extract the 120 routes into cohesive Express `Router` modules grouped by URL prefix (matching the 14 prefix groups audited in Section 2). Export a pure `createApp(deps)` factory from `server/app.ts` so characterization and integration tests can bind to ephemeral ports cleanly while `server.ts` handles CLI boot, Vite dev middleware, and `SIGINT`/`SIGTERM` shutdown.
5. **Update docs:** Document the `shared/types/` and `server/routes/` layout in `CONTRIBUTING.md` and `docs/guide/architecture.md` (EN/IT).

**Verification tests:**
- `npm run lint` (`tsc --noEmit` with explicit `strict: true` + `noUnusedLocals: true`) -> 0 errors.
- `npm run check` (Biome lint/format) -> 0 errors.
- `npm run build` -> clean Vite bundle.
- `npm test` + `tsx --test tests/characterization/api-golden.test.ts` -> **zero diff** against F1 golden snapshots, proving all 120 routes behave identically.
- `npm run docs:sync -- --check`.

**Risks and mitigations:**
- *Risk:* Route registration order changes (e.g., `/api/jobs/:id` catching `/api/jobs/presets` or `*` SPA fallback catching `/api/*`). *Mitigation:* Preserve exact mount order in `server/routes/index.ts`, mount `/api/*` 404 JSON guard before SPA catch-all, and validate every route via F1 characterization tests.
- *Risk:* Vite bundler or `tsx` path resolution issues with `shared/types/` using `.js` extensions. *Mitigation:* Keep standard ESM `.js` relative specifiers and add `@shared/*` alias consistently in `tsconfig.json` and `vite.config.ts`.

**Completion criteria:**
- `server.ts` is under 300 lines; each router in `server/routes/` is under 400 lines.
- Zero duplicated exported type names between `server/` and `src/types/collector.ts`.
- `"strict": true` and linter/formatter check are enforced in CI.
- All F1 characterization tests, backend tests, and build pass with zero snapshot regressions.

---

### Phase F3: Data Foundations (PostgreSQL 18 + Drizzle + PGlite + Real RLS)

**Goal:** Establish PostgreSQL 18 as the single schema and dialect source of truth via Drizzle ORM (`pg-core`), generate a clean baseline migration covering all core tables plus separate demo tables, build the unified migrator with advisory locks, enforce uniform `collector_app` RLS policies, wire the PGlite / `node-postgres` driver switcher, and make `/api/v1/health` truthful. SQLite remains temporarily active for console queries until F4 swaps repositories one domain at a time, keeping `main` 100% functional throughout.

**Issues addressed:** #3, #4, #17.

**Files touched:**
- `package.json` (add `@electric-sql/pglite@0.5.17`, `drizzle-orm@0.45.4`, devDependency `drizzle-kit@0.31.11`, scripts `db:generate`, `db:migrate`, `db:reset`)
- `drizzle.config.ts`
- `server/db/schema/` (`index.ts`, `identity.ts`, `sources.ts`, `schedules.ts`, `executions.ts`, `contracts.ts`, `security.ts`, `webhooks.ts`, `demo.ts`)
- `migrations/0000_baseline.sql`, `migrations/0001_rls_and_roles.sql`, `migrations/demo/0001_demo_domain_tables.sql`, `migrations/meta/` (retiring the fragmented `001_init.sql`..`005_v3_enterprise.sql`)
- `server/db/client.ts` (driver selection: `DATABASE_URL` -> `drizzle-orm/node-postgres`, unset -> `drizzle-orm/pglite` persisted at `PGLITE_DATA_DIR || './data/pglite'`)
- `server/db/rls.ts` (`withTenantTx(db, tenantId, fn)` executing `SET LOCAL ROLE collector_app` + `SELECT set_config('app.tenant_id', $1, true)`, plus `withSystemTx` for bootstrap/auth lookup)
- `server/db/migrate.ts` (unified runner acquiring `pg_advisory_lock(hashtext('siftlake_migrations'))`, running Drizzle migrator + optional demo schema if `SEED_DEMO_TABLES=true`, tracking in `drizzle.__drizzle_migrations`, with single-process lockfile guard for PGlite)
- `server/routes/system.ts` & `server/routes/publicV1.ts` (replace hardcoded `server/pgRlsAdapter.ts` with live runtime introspection querying `SELECT version()`, active driver `pglite | postgresql`, `drizzle.__drizzle_migrations` count, and RLS verification)
- `docker-compose.yml`, `docker-compose.prod.yml`, `Dockerfile.console`, `.github/workflows/ci.yml`, `.env.example`, `Makefile`
- `tests/db-rls.test.ts` (runs identically against PGlite by default and against live PostgreSQL 18 when `DATABASE_URL` is set)

**Ordered steps:**
1. **Align PostgreSQL 18 everywhere:** Update `docker-compose.yml`, `docker-compose.prod.yml`, and `.github/workflows/ci.yml` to `postgres:18.7-alpine` and change Docker volume mount from `/var/lib/postgresql/data` to `/var/lib/postgresql`. Remove `/docker-entrypoint-initdb.d/*.sql` mounts from Compose files in favor of the single `npm run db:migrate` command (`MIGRATE_ON_START=true` in `docker-compose.prod.yml` and AI Studio).
2. **Define Drizzle `pg-core` schema (`server/db/schema/`):** Model all **30 core tables** cleanly in PostgreSQL native types (`timestamptz`, `boolean`, `jsonb`, `bigint`, `text`, composite tenant-scoped PKs, FKs with `ON DELETE CASCADE`, and indexes). Move the **2 demo domain tables** (`real_estate_assets`, `infrastructure_works`) into `server/db/schema/demo.ts`, decoupled from core platform tables and opted-in via `SEED_DEMO_TABLES=true` (default `true` in dev/AI Studio so existing demo feeds keep working, `false` in clean production).
3. **Standardize ID and JSON column semantics:** Keep `collector_runs.run_id` as `text` (accepting standard UUID strings from Go/Rust workers and console `run-*` IDs cleanly without cast crashes, or unify console run IDs to UUIDv4 so both Go/Rust `uuid::Uuid` and console use `uuid` — see Section 5 Question 1; recommended: unify console run IDs to UUIDv4 and keep `uuid` column type so Go `google/uuid` and Rust `uuid::Uuid` work natively!). Normalize JSON columns to `jsonb` and timestamps to `timestamptz`.
4. **Generate baseline migration and RLS migration:** Run `npx drizzle-kit generate` to produce `migrations/0000_baseline.sql`. Author `migrations/0001_rls_and_roles.sql` (also registered in Drizzle journal so `npm run db:migrate` applies it atomically):
   - Create `collector_app` role (`NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`).
   - Grant `USAGE` on `public` and minimal table/sequence privileges to `collector_app` (`audit_logs` gets `SELECT, INSERT` only — append-only).
   - Enable and `FORCE ROW LEVEL SECURITY` on all tenant-scoped tables.
   - Define fail-closed policies on `tenant_id = current_setting('app.tenant_id', true)` (both `USING` and `WITH CHECK`) — no `COALESCE(..., 'default')` fallback.
   - Port the two SQLite role-protection triggers (`trg_protect_system_roles_delete`, `trg_protect_platform_admin_role_perms`) as PostgreSQL `BEFORE DELETE`/`BEFORE UPDATE` trigger functions.
5. **Implement `server/db/client.ts`, `server/db/rls.ts`, and `server/db/migrate.ts`:**
   - Single `getDb()` singleton: if `DATABASE_URL` is set -> `pg.Pool` + `drizzle-orm/node-postgres`; else -> `PGlite(PGLITE_DATA_DIR || './data/pglite')` + `drizzle-orm/pglite`.
   - `npm run db:migrate` acquires `pg_advisory_lock`, runs migrations, seeds default workspace & 4 system roles idempotently, releases lock.
   - When `MIGRATE_ON_START=true` (default when `DATABASE_URL` is absent, and enabled in `Dockerfile.console` / Cloud Run), `server.ts` awaits `runMigrations()` before listening on port 3000.
6. **Make `/api/v1/health` truthful (#3):** Replace static `getStorageRuntimeStatus()` with live DB probe returning `{ driver: 'pglite' | 'postgresql', server_version, migrations_applied, rls_enforced }` (still honoring the `/api/v1/health` envelope). Remove fake `'postgresql-16-rls'` reporting.
7. **Write dual-target RLS test suite (`tests/db-rls.test.ts`):** Verify on **both** PGlite (during `npm test`) and PostgreSQL 18 (during CI `real-containers-integration`):
   - All migrations apply cleanly from empty DB and are idempotent on re-run.
   - Tenant A reads only Tenant A rows across all tenant-scoped tables.
   - Missing `app.tenant_id` returns 0 rows (fail-closed).
   - Cross-tenant `INSERT`, `UPDATE`, and `DELETE` fail with SQLSTATE `42501`.
   - `collector_app` cannot `UPDATE` or `DELETE` `audit_logs`.
   - System role deletion and `platform_admin` privilege stripping fail at the DB trigger layer.
8. **Update `Makefile` (`make migrate`) (#4):** Point `make migrate` to `npm run db:migrate` against the Compose PostgreSQL 18 container.

**Verification tests:**
- `npm test` + `tsx --test tests/db-rls.test.ts` (runs on PGlite in AI Studio).
- In CI (`real-containers-integration` with `postgres:18.7-alpine`): `DATABASE_URL=... npm run db:migrate && DATABASE_URL=... tsx --test tests/db-rls.test.ts`.
- `npm run lint && npm run build`.

**Risks and mitigations:**
- *Risk:* PGlite memory (~407-591 MB RSS) triggers OOM if Node default heap or container limit is tight. *Mitigation:* Document minimum 1 GiB container memory for PGlite mode; ensure tests call `await closeDb()` in `after()` hooks so WASM instances are freed.
- *Risk:* Running `npm run db:migrate` while PGlite dev server holds `./data/pglite` open. *Mitigation:* Add an advisory `.pglite.lock` PID check in `server/db/client.ts` and `server/db/migrate.ts` that refuses concurrent second-process opens with a clear error message.

**Completion criteria:**
- Single Drizzle schema defines all 30 core tables + 2 separated demo tables; `migrations/` contains tracked Drizzle migrations applied by `npm run db:migrate`.
- `tests/db-rls.test.ts` passes on both PGlite and PostgreSQL 18 in CI.
- `/api/v1/health` reports live DB engine, PostgreSQL major/minor version, and actual applied migration count.
- `server/pgRlsAdapter.ts` is deprecated/removed.

---

### Phase F4: Console on PostgreSQL (Async Repositories & Removal of `node:sqlite`)

**Goal:** Migrate all 213 SQLite `.prepare()` queries and 12 transaction statements across the 16 server files to async Drizzle repositories under `server/db/repositories/`, enforce `withTenantTx` RLS on every tenant request, replace SQLite file-copy backups with `pg_dump`/PGlite dump, and remove `node:sqlite` completely.

**Issues addressed:** #3 (full runtime completion), #17 (complete removal of SQLite).

**Files touched:**
- `server/db/repositories/` (12 async repository modules: `calendarsRepo.ts`, `webhooksRepo.ts`, `metricsRepo.ts`, `mtlsRepo.ts`, `backupsRepo.ts`, `queueRepo.ts`, `oidcRepo.ts`, `jobsRepo.ts`, `contractsRepo.ts`, `tenantDataRepo.ts`, `kmsRepo.ts`, `identityRepo.ts`)
- Domain services refactored to async + repository injection: `server/calendars.ts`, `server/webhooks.ts`, `server/metrics.ts`, `server/mtls.ts`, `server/backups.ts`, `server/natsQueue.ts`, `server/oidc.ts`, `server/jobs.ts`, `server/scheduler.ts`, `server/contracts.ts`, `server/tenantStore.ts`, `server/kms.ts`, `server/crypto.ts`, `server/platform.ts`
- `server/routes/*.ts` (await async service calls; pass `req.authCtx` / `tenantId` cleanly)
- `docker-compose.prod.yml`, `Dockerfile.console` (set `DATABASE_URL` pointing to `postgres:5432` and `MIGRATE_ON_START=true`; remove `CONSOLE_SQLITE_PATH`; install `postgresql18-client` in `Dockerfile.console` for `pg_dump`/`pg_restore`)
- Delete `server/db.ts` (legacy SQLite bootstrap) and remove all `node:sqlite` imports from `server/` and `tests/`
- `tests/backend.test.ts`, `tests/e2e-channels.test.ts`, `tests/integration/real-containers.test.ts`

**Ordered steps (migrating from least coupled to most coupled, keeping tests green after every commit):**
1. **Wave 1 (Isolated leaf modules — 37 `.prepare()` calls):**
   - `calendarsRepo.ts` (`schedule_calendars`, `collector_jobs` unlink) + `server/calendars.ts`
   - `webhooksRepo.ts` (`alert_webhooks`, `webhook_deliveries`) + `server/webhooks.ts`
   - `mtlsRepo.ts` (`mtls_certificates`) + `server/mtls.ts`
   - `oidcRepo.ts` (`enterprise_security_config.oidc_json`) + `server/oidc.ts`
   - `queueRepo.ts` (`worker_queue_jobs`, `enterprise_security_config.queue_json`) + `server/natsQueue.ts`
2. **Wave 2 (Operational telemetry & scheduling — 23 `.prepare()` calls):**
   - `jobsRepo.ts` (`collector_jobs`, `scheduler_state`) + `server/jobs.ts` & `server/scheduler.ts`
   - `metricsRepo.ts` (`server/metrics.ts` aggregated Prometheus & JSON queries)
   - Remove the 13 inline `.prepare()` calls remaining in route handlers (extracted from `server.ts` in F2) into `tenantDataRepo.ts`.
3. **Wave 3 (Core data plane & contracts — 63 `.prepare()` + 9 tx calls):**
   - `contractsRepo.ts` (`dataset_schemas`, `dataset_schema_versions`, `dataset_records`, `source_mappings`, `column_lineage_edges`) + `server/contracts.ts` (replace manual `BEGIN`/`COMMIT`/`ROLLBACK` with Drizzle `withTenantTx`).
   - `tenantDataRepo.ts` (`tenant_connections`, `tenant_virtual_files`, `collector_sources`, `collector_runs`, `collector_locks`, `collector_logs`, `quarantine_rows`, `rustfs_objects`, plus optional demo table queries when enabled) + `server/tenantStore.ts`.
4. **Wave 4 (Cryptography, KMS & Backups — 26 `.prepare()` + 3 tx calls):**
   - `kmsRepo.ts` (`encryption_keys`, transactional key rotation across `tenant_connections`, `alert_webhooks`, `mtls_certificates`, `enterprise_security_config`) + `server/kms.ts` & `server/crypto.ts`.
   - `backupsRepo.ts` + `server/backups.ts`: Replace SQLite WAL file copy with real PostgreSQL logical backups:
     - When `DATABASE_URL` is active: spawn `pg_dump --format=plain --no-owner --no-privileges` (or custom format) and verify restore by decrypting/decompressing and loading into an ephemeral isolated schema or temporary PGlite instance, asserting table row counts and checksum.
     - When PGlite is active: use `@electric-sql/pglite-tools` `pgDump({ pg })` to emit standard PostgreSQL SQL dump, gzip + AES-256-GCM encrypt (`UDCBK2` format), and verify restore by spinning up an in-memory `new PGlite()` instance, executing the restored dump, and verifying table counts.
5. **Wave 5 (Identity, Sessions, RBAC & Audit Chain — 45 `.prepare()` calls):**
   - `identityRepo.ts` (`tenants`, `console_roles`, `console_users`, `tenant_memberships`, `tenant_api_keys`, `user_sessions`, `audit_logs`) + `server/platform.ts`.
   - Pre-auth credential/API-key/session lookup executes via `withSystemTx` (minimal scoped lookup returning `tenantId` + `userId`); all post-auth tenant operations execute inside `withTenantTx(db, ctx.tenantId, ...)`.
   - Preserve exact SHA-256 audit hash-chain serialization using `pg_advisory_xact_lock` per tenant inside the audit insert transaction so concurrent writers never fork the chain.
6. **Remove `node:sqlite` and switch production Docker to PostgreSQL 18:**
   - Delete legacy `server/db.ts`; grep confirms 0 occurrences of `node:sqlite` or `CONSOLE_SQLITE_PATH` across the codebase.
   - Update `docker-compose.prod.yml` so `console` connects to `DATABASE_URL=postgresql://collector:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB}` with `MIGRATE_ON_START=true`.
   - Update `Dockerfile.console` to install `postgresql18-client` (for `pg_dump`) and remove `CONSOLE_SQLITE_PATH`.
   - Update `tests/backend.test.ts` to run against isolated temp/in-memory PGlite instances instead of temp SQLite files.

**Verification tests:**
- **Primary invariant:** `tsx --test tests/characterization/api-golden.test.ts` passes with **identical golden snapshots** from F1 (except the intentional truthful `/api/v1/health` payload updated in F3), proving zero behavioral regression across all 120 endpoints.
- `npm test` (25+ backend tests running on PGlite) -> 100% pass.
- `DATABASE_URL=... npm test` (same suite running on PostgreSQL 18 in CI) -> 100% pass.
- `npm run test:channels` & `npx playwright test` -> 100% pass.
- `grep -rn "node:sqlite" server/ tests/` -> 0 matches.

**Risks and mitigations:**
- *Risk:* Making `PlatformAuthStore`, `TenantDataStore`, and `crypto.ts` async ripples through every route handler and test. *Mitigation:* Execute in 5 small, self-contained PR waves; Wave 5 (`platform.ts`) goes last once all lower layers are already async.
- *Risk:* Concurrent requests inserting into `audit_logs` under PostgreSQL `READ COMMITTED` could compute identical `prev_hash`. *Mitigation:* Use `SELECT pg_advisory_xact_lock(hashtext('audit:' || $1))` inside the audit insert transaction.
- *Risk:* PGlite memory growth across 25+ unit tests if each test spawns an unclosed `PGlite` instance. *Mitigation:* Share one in-memory `PGlite` per test file with per-test `TRUNCATE ... CASCADE` or strictly `await closeDb()` in `finally` blocks.

**Completion criteria:**
- Zero `node:sqlite` references remain anywhere in the repository.
- Console boots cleanly in AI Studio (`npm run dev` -> PGlite PG 18.7 in `./data/pglite`) and in `docker-compose.prod.yml` (`DATABASE_URL` -> PostgreSQL 18.7).
- All characterization golden tests, backend tests, RLS tests, and backup/restore verification pass on both PGlite and PostgreSQL 18.

---

### Phase F5: Workers and Residual Quality

**Goal:** Align Go and Rust workers with the canonical `migrations/` schema via `sqlc` and `sqlx`, eliminate remaining code duplication and oversized React components, fix Rust clippy warnings, close backend unit test gaps, and pin the remaining floating Docker image.

**Issues addressed:** #8, #9, #11, #12, #14.

**Files touched:**
- Go (`sqlc`): `go-collector/sqlc.yaml`, `go-collector/internal/db/queries/*.sql`, `go-collector/internal/db/sqlc/*.go` (generated), `go-collector/internal/ledger/ledger.go`, `go-collector/internal/lock/lock.go`
- Rust (`sqlx`): `rust-engine/Cargo.toml` (replace sync `postgres` with `sqlx` + offline `.sqlx/` query cache), `rust-engine/src/loader.rs`, `rust-engine/src/quarantine.rs`, `rust-engine/src/main.rs`, `rust-engine/src/*.rs` (fix 4 clippy warnings)
- Backend deduplication: `server/cron.ts` (single canonical 5-field cron parser shared by `server/calendars.ts` and `server/scheduler.ts`)
- Frontend refactoring (#8, #9):
  - `src/components/sources/` (split `SourcesView.tsx` 1,581 lines into table, drawer, bulk actions, live payload inspector)
  - `src/components/schemas/` (split `SchemasView.tsx` 1,530 lines into contract editor, field rules table, version diff/backfill panel, lineage panel)
  - `src/components/security/` (split `EnterpriseSecurityView.tsx` 1,484 lines into `OidcSection.tsx`, `KmsSection.tsx`, `MtlsSection.tsx`, `QueueSection.tsx`, `BackupsSection.tsx`)
  - `src/components/scheduler/` (split `SchedulerView.tsx` 1,418 lines into `ScheduledJobsTab.tsx`, `CalendarsTab.tsx`, `CalendarEditorDrawer.tsx`; extract shared schedule display helpers used with `JobsView.tsx`)
  - `src/components/shared/connectorMetadata.ts` and `ConnectorConfigFields.tsx` (deduplicate `OnboardingWizardModal.tsx` and `ConnectionsView.tsx`)
- New unit tests (#12): `tests/eventBus.test.ts`, `tests/metrics.test.ts`, `tests/openapi.test.ts`, `tests/webhooks.test.ts`
- `docker-compose.yml` (pin `rustfs/rustfs:<verified-release-tag>` instead of `:latest`)
- `.github/workflows/ci.yml` (add `cargo clippy --all-targets -- -D warnings`, `sqlc generate --diff` or verify generated code, `SQLX_OFFLINE=true cargo check`)

**Ordered steps:**
1. **Generate `sqlc` queries for `go-collector`:** Configure `go-collector/sqlc.yaml` pointing `schema:` directly at `../migrations/` (single source of truth). Move SQL queries from `go-collector/internal/ledger/ledger.go` (`collector_runs`) and `go-collector/internal/lock/lock.go` (`collector_locks`) into `go-collector/internal/db/queries/`, adding `tenant_id` scoping + `SET LOCAL ROLE collector_app` / `set_config('app.tenant_id', ...)` so Go workers respect the exact same RLS policies as the console. (Note: `sqlc` execution `not verified in AI Studio`; run in local/CI.)
2. **Migrate `rust-engine` to `sqlx` and fix clippy warnings (#11):** Adopt `sqlx` (`postgres` + `runtime-tokio` + `rust_decimal` + `chrono` + `uuid` + `json`) for typed queries in `quarantine.rs` and `loader.rs` (keeping safe identifier-validated dynamic table/column upsert for generic `dataset_records` / custom targets, with compile-time checked `sqlx::query!` for `quarantine_rows` and `dataset_records` backed by committed `.sqlx/` offline metadata). Fix the 4 clippy warnings and enforce `cargo clippy --all-targets -- -D warnings` in CI. (`Not verified in AI Studio`.)
3. **Deduplicate backend cron parser (#8):** Extract `parseCronField`, `parseCronExpression`, and `ParsedCron` into `server/cron.ts` and import from both `server/calendars.ts` and `server/scheduler.ts`.
4. **Refactor oversized React views and shared UI blocks (#8, #9):** Decompose `SourcesView`, `SchemasView`, `EnterpriseSecurityView`, and `SchedulerView` into modular sub-components (each < 400 lines), share connector metadata/form blocks between `OnboardingWizardModal` and `ConnectionsView`, and share schedule badges/formatters between `JobsView` and `SchedulerView`.
5. **Add missing backend unit tests (#12):**
   - `tests/eventBus.test.ts`: SSE client registration, tenant-isolated broadcast, disconnect cleanup, heartbeat.
   - `tests/metrics.test.ts`: route normalization, Prometheus text exposition format, latency percentiles.
   - `tests/openapi.test.ts`: OpenAPI 3.1.0 schema validity, every `/api/v1/*` route registered in `server/routes/publicV1.ts` is documented in `server/openapi.ts`.
   - `tests/webhooks.test.ts`: SSRF rejection on create/update, HMAC-SHA256 delivery header verification against a local HTTP test server, delivery log persistence.
6. **Pin `rustfs/rustfs` Docker image (#14):** Replace `rustfs/rustfs:latest` in `docker-compose.yml` with the latest verified immutable release tag (and optional SHA256 digest) from Docker Hub.

**Verification tests:**
- `npm run lint && npm run check && npm run build`.
- `npm test` (existing + 4 new test files) + `tsx --test tests/characterization/api-golden.test.ts` + `npx playwright test`.
- In local/CI (not verified in AI Studio): `sqlc generate && git diff --exit-code go-collector/internal/db/sqlc`, `cd go-collector && go test -race ./...`, `cd rust-engine && SQLX_OFFLINE=true cargo clippy --all-targets -- -D warnings && cargo test`.

**Risks and mitigations:**
- *Risk:* `rust-engine` dynamic `INSERT INTO <table>` for arbitrary user tables cannot use static `sqlx::query!` macros. *Mitigation:* Use compile-time checked `sqlx::query!` for fixed core tables (`quarantine_rows`, `dataset_records`, `collector_runs`) and parameterized `sqlx::QueryBuilder` with existing `validate_sql_identifier()` allowlist for legacy/custom target tables.
- *Risk:* Splitting large React views inadvertently alters `data-testid` attributes or keyboard/drawer focus behavior. *Mitigation:* Keep all F1 `data-testid` hooks intact and run the full Playwright E2E suite after each view decomposition.

**Completion criteria:**
- No React view exceeds 500 lines; cron parser and connector definitions exist in exactly one place.
- `eventBus`, `metrics`, `openapi`, and `webhooks` each have dedicated unit test suites passing in CI.
- `go-collector` uses `sqlc` generated from `migrations/`; `rust-engine` passes `cargo clippy -- -D warnings` and `SQLX_OFFLINE=true cargo test`.
- Zero `:latest` Docker tags remain in `docker-compose.yml` or `docker-compose.prod.yml`.

---

### Phase F6: Release 5.0.0 and Documentation Alignment

**Goal:** Synchronize all user-facing and maintainer documentation, create `AGENTS.md` and ADRs, update the screenshot capture pipeline for the 3-section ERP sidebar, regenerate bilingual media, and tag release `5.0.0`.

**Issues addressed:** #15, #16.

**Files touched:**
- `AGENTS.md` (new: authoritative commands, invariants, DB/RLS rules, coding-agent guardrails)
- `docs/adr/0001-postgresql-18-and-pglite.md`, `docs/adr/0002-drizzle-single-schema-and-rls.md`, `docs/adr/0003-go-rust-contract-v1-1-and-sqlc-sqlx.md`
- `CHANGELOG.md` (documenting 5.0.0 breaking/architectural changes and migration path from 4.x)
- `README.md`, `README.it.md` (accurate test counts, version 5.0.0 badge, PostgreSQL 18 + PGlite + RLS architecture, updated `make` commands)
- `docs/**/*.md` and `docs/it/**/*.md` (sync via `npm run docs:sync`)
- `scripts/capture-showcase.mjs` (update section selectors to match the 3-section collapsible sidebar: `SSO / OIDC`, `Keys & KMS`, `Visual Schedule Builder`, `Operational Calendars`)
- `docs/assets/screenshots/*.png`, `docs/assets/screenshots/it/*.png`, `docs/assets/demo/*.{gif,mp4}`
- `version.json`, `package.json`, `Makefile` (`VERSION ?= 5.0.0`)

**Ordered steps:**
1. **Create `AGENTS.md`:** Document exact dev/test/lint/migration commands, the PostgreSQL 18 + PGlite invariants, mandatory `withTenantTx` usage, `shared/types/` single-source rule, and CI verification checklist so future coding-agent sessions never re-introduce schema drift or duplicated types.
2. **Author ADRs (`docs/adr/`):** Record the rationale and verified evidence for (a) PostgreSQL 18 + PGlite `0.5.17` unification, (b) Drizzle single-schema + fail-closed `collector_app` RLS, and (c) Go/Rust Contract `v1.1` + `sqlc`/`sqlx`.
3. **Update `scripts/capture-showcase.mjs` and regenerate screenshots (#16):** Replace the obsolete `{ nav: 'Security' }` navigation target with the promoted Security sidebar items (`Keys & KMS` / `Backups & Restore`) and add Visual Schedule Builder / Operational Calendars views. Run `npm run docs:media` in a Chromium + FFmpeg environment (`not verified in AI Studio`) to refresh all EN and IT screenshots and demo clips.
4. **Update `README.md`, `README.it.md`, `docs/`, `docs/it/`, and `CHANGELOG.md` (#15):** Run `npm run version:bump 5.0.0` (updating `version.json`, `package.json`), update badges and measured test/benchmark numbers from actual CI output, run `npm run docs:sync`, and verify `zensical build`.

**Verification tests:**
- `npm run docs:sync -- --check`
- `npm run lint && npm run check && npm run build && npm test`
- In CI: `zensical build`, `real-containers-integration` (PostgreSQL 18 + NATS), `go-and-rust-workers`, `playwright-e2e`, `helm-validate`.

**Risks and mitigations:**
- *Risk:* Numbers in README drift again after future PRs. *Mitigation:* Extend `scripts/sync-docs.mjs` to auto-sync version and OpenAPI endpoint counts and fail CI (`docs:sync -- --check`) on drift.

**Completion criteria:**
- `version.json`, `package.json`, `README.md`, `README.it.md`, and `CHANGELOG.md` all reflect `5.0.0` with accurate verified metrics.
- All 26 EN/IT gallery screenshots show the current 3-section sidebar and Visual Schedule Builder.
- `AGENTS.md` and `docs/adr/0001..0003` are committed and linked from `docs/`.
- Full CI pipeline is green on the `5.0.0` release commit.

---

## 4. Target `Makefile` Commands

The current `Makefile` splits local SQLite (`dev-local`, `db-reset-local`) from Docker (`up`, `down`, `prod-up`, `prod-down`) and runs only 2 of 5 migrations in `make migrate`. After F3/F4, the `Makefile` exposes a minimal, predictable 6-command developer interface:

| Command | Behavior |
| :--- | :--- |
| `make dev` | Starts PostgreSQL 18 (`postgres:18.7-alpine`), RustFS, and NATS via `docker compose up -d postgres rustfs nats`, waits for PostgreSQL healthcheck, runs `DATABASE_URL=... npm run db:migrate`, and starts the Vite/Express console locally on port 3000 (`DATABASE_URL=... npm run dev`). *(Note: running bare `npm run dev` without `DATABASE_URL` — as in AI Studio — bypasses Docker completely and boots automatically on embedded PGlite 0.5.17 with `MIGRATE_ON_START=true`.)* |
| `make prod` | Builds and starts the full containerized production-simulated stack (`docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build`) where `console` connects to PostgreSQL 18 via `DATABASE_URL` with `MIGRATE_ON_START=true`, alongside RustFS, NATS, Loki, Alloy, and Grafana, then runs `/api/v1/health` smoke check. |
| `make stop` | Gracefully stops all local and production-simulated Compose services (`docker compose -f docker-compose.yml -f docker-compose.prod.yml down`) without destroying persistent volumes. |
| `make test` | Runs the complete verification suite: TypeScript lint/check (`npm run lint && npm run check`), Node backend + characterization + RLS tests on PGlite (`npm test`), and Go + Rust worker test suites (`cd go-collector && go test -race ./...`, `cd rust-engine && cargo test`). When `DATABASE_URL` is exported, also executes `tests/db-rls.test.ts` and `npm run test:containers` against live PostgreSQL 18. |
| `make migrate` | Runs the single Drizzle migration runner (`npm run db:migrate`). If `DATABASE_URL` is set (or Compose `postgres` is running), applies pending migrations to PostgreSQL 18 using `pg_advisory_lock`; otherwise applies migrations to the local PGlite data directory (aborting safely if a PGlite dev server holds the lockfile). |
| `make db-reset` | Destructive local reset (requires confirmation or `FORCE=1`): when running against Compose PostgreSQL 18, drops and recreates `collector_db` (or recreates `postgres_data` volume) and runs `make migrate`; when running in local PGlite mode, removes `./data/pglite` (verifying no server lockfile is active) so the next `npm run dev` or `make migrate` initializes a clean PostgreSQL 18.7 database. |

---

## 5. Open Risks and Questions for the Maintainer

1. **Unifying `collector_runs.run_id` to `uuid` vs keeping `text`:**
   - Currently `migrations/001_init.sql`, `go-collector`, and `rust-engine` treat `run_id` as `UUID`, while the Node console generates string IDs like `run-<timestamp>-<hex>` in `server/tenantStore.ts`.
   - **Recommendation:** Switch the console's run ID generator in F3/F4 to `crypto.randomUUID()` and define `collector_runs.run_id` (and `quarantine_rows.run_id`) as PostgreSQL `uuid`. This keeps Go (`google/uuid`) and Rust (`uuid::Uuid`) 100% native with zero casting. Confirm whether any external API consumer expects a `run-` prefix.
2. **Demo domain tables (`real_estate_assets`, `infrastructure_works`) opt-in strategy:**
   - Moving them to `server/db/schema/demo.ts` cleans the core schema (Issue #17). Should `SEED_DEMO_TABLES` default to `true` when `NODE_ENV !== 'production'` (keeping AI Studio preview and local demos populated out of the box) and `false` in `NODE_ENV=production`?
3. **Production upgrade path from v4.x SQLite instances:**
   - Since `5.0.0` removes `node:sqlite`, are there any existing production deployments holding live data in `collector_console.db` that require a one-off `scripts/export-sqlite-to-pg.ts` migration utility, or is a clean PostgreSQL 18 start acceptable for `5.0.0`?
4. **Linter/formatter choice for F2:**
   - The plan recommends **Biome** (`@biomejs/biome`) over ESLint + Prettier because one zero-config binary minimizes dependency churn for a solo maintainer. Confirm if Biome is acceptable or if ESLint flat config is preferred.
5. **Cloud Run memory allocation when running without Cloud SQL:**
   - Spike measurement showed PGlite uses ~407 MB RSS steady-state (~591 MB during cold `initdb`). Any Cloud Run service running without `DATABASE_URL` (embedded PGlite) must allocate at least `1Gi` RAM (and note ephemeral container filesystem unless backed by Cloud SQL `POSTGRES_18`). Confirm that production Cloud Run deployments will always bind a Cloud SQL `POSTGRES_18` instance via `DATABASE_URL`.
6. **RustFS pinned tag selection:**
   - Docker Hub access was not used to pull/test RustFS containers in AI Studio (`not verified in AI Studio`). Before F5, confirm the exact `rustfs/rustfs:<tag>` version verified to work with `@aws-sdk/client-s3` and `go-collector/internal/storage/rustfs.go` on your local Docker host.
