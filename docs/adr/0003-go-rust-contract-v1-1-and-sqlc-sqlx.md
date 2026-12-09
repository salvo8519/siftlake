# ADR-0003: Go/Rust Contract v1.1, `sqlc`, and Async `sqlx` with Shared RLS

- **Status:** Accepted
- **Date:** 2026-12-08
- **Release:** SiftLake 5.0.0

## Context

The standalone `go-collector` and `rust-engine` workers previously contained hand-written SQL strings that assumed single-tenant tables (`collector_runs`, `collector_locks`, `quarantine_rows`) without `tenant_id` or RLS session scoping, and `rust-engine` relied on the synchronous `postgres` crate while carrying unresolved clippy warnings.

## Decision

1. **Contract `v1.1` (`docs/contract_go_rust.md` & `tests/fixtures/contract_v1_1_*.json`):**
   - Extend the Go ↔ Rust `JobSpec` contract with `tenant_id` (defaulting to `"default"` for backward compatibility with `1.0` fixtures), `drift_policy`, and `quality_gate`.
   - Both Go and Rust validate shared `v1.1` JSON fixtures in their unit tests.

2. **`go-collector` Typed SQL via `sqlc` + RLS Helper:**
   - Configure `go-collector/sqlc.yaml` directly against `../migrations/0000_baseline.sql` so Go queries compile against the exact same PostgreSQL 18 schema as the TypeScript console.
   - Move `collector_runs` and `collector_locks` queries into `go-collector/internal/db/queries/{runs,locks}.sql` with `tenant_id` composite scoping (`ON CONFLICT (tenant_id, source_id)`).
   - Wrap every query in `db.WithTenantTx` (`go-collector/internal/db/rls.go`), executing `SET LOCAL ROLE collector_app` and `SELECT set_config('app.tenant_id', $1, true)` inside the transaction.
   - Verify `sqlc compile` and `go test -race ./...` in CI.

3. **`rust-engine` Migration to Async `sqlx` + `tokio` + Strict Clippy:**
   - Replace the synchronous `postgres` crate with async `sqlx` (`0.8`, `runtime-tokio`, `tls-rustls`, `postgres`, `chrono`, `rust_decimal`, `uuid`, `json`) and `tokio`.
   - Scope `flush_batch` (`rust-engine/src/loader.rs`) and `write_quarantine_batch` (`rust-engine/src/quarantine.rs`) inside a single transaction executing `SET LOCAL ROLE collector_app` and `SELECT set_config('app.tenant_id', $1, true)`, injecting `tenant_id` into both target upserts and `quarantine_rows` inserts.
   - Keep strict ASCII SQL identifier validation (`validate_sql_identifier`) for dynamic target table/column upserts.
   - Eliminate all clippy warnings and enforce `SQLX_OFFLINE=true cargo clippy --all-targets -- -D warnings` in CI.

## Consequences

### Positive
- All three runtimes (TypeScript Console, Go Collector, Rust Engine) now enforce the exact same PostgreSQL 18 schema and fail-closed `collector_app` RLS policies.
- Eliminates silent SQL drift in Go workers via `sqlc` schema compilation and removes synchronous blocking I/O in `rust-engine`.

### Trade-offs & Mitigations
- Dynamic user-defined target tables in `rust-engine` cannot use compile-time `sqlx::query!` macros; `loader.rs` uses parameterized runtime `sqlx::query()` guarded by `validate_sql_identifier()`, while core queries are validated against real PostgreSQL 18 migrations in CI and integration tests.
