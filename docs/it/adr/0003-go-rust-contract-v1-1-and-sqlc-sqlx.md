# ADR-0003: Contratto Go/Rust v1.1, `sqlc` e `sqlx` asincrono con RLS condivisa

- **Stato:** Accettata
- **Data:** 2026-12-08
- **Release:** SiftLake 5.0.0

## Contesto

I worker autonomi `go-collector` e `rust-engine` contenevano stringhe SQL scritte a mano che presupponevano tabelle a tenant singolo (`collector_runs`, `collector_locks`, `quarantine_rows`), senza `tenant_id` né contesto RLS di sessione; `rust-engine` usava inoltre il crate sincrono `postgres` e aveva avvisi di clippy non risolti.

## Decisione

1. **Contratto `v1.1` (`docs/contract_go_rust.md` e `tests/fixtures/contract_v1_1_*.json`):**
   - Estendere il contratto `JobSpec` tra Go e Rust con `tenant_id` (default `"default"` per compatibilità con i fixture `1.0`), `drift_policy` e `quality_gate`.
   - Go e Rust validano gli stessi fixture JSON `v1.1` nei rispettivi test.

2. **SQL tipizzato in `go-collector` con `sqlc` e helper RLS:**
   - Configurare `go-collector/sqlc.yaml` direttamente su `../migrations/0000_baseline.sql`, così le query Go compilano sullo stesso schema PostgreSQL 18 della console TypeScript.
   - Spostare le query di `collector_runs` e `collector_locks` in `go-collector/internal/db/queries/{runs,locks}.sql` con chiavi composte per tenant (`ON CONFLICT (tenant_id, source_id)`).
   - Eseguire ogni query dentro `db.WithTenantTx` (`go-collector/internal/db/rls.go`), che esegue `SET LOCAL ROLE collector_app` e `SELECT set_config('app.tenant_id', $1, true)` nella transazione.
   - Verificare `sqlc compile` e `go test -race ./...` in CI.

3. **`rust-engine` su `sqlx` asincrono, `tokio` e clippy rigoroso:**
   - Sostituire il crate sincrono `postgres` con `sqlx` asincrono (`0.8`, `runtime-tokio`, `tls-rustls`, `postgres`, `chrono`, `rust_decimal`, `uuid`, `json`) e `tokio`.
   - Eseguire `flush_batch` (`rust-engine/src/loader.rs`) e `write_quarantine_batch` (`rust-engine/src/quarantine.rs`) in un'unica transazione con `SET LOCAL ROLE collector_app` e `SELECT set_config('app.tenant_id', $1, true)`, scrivendo `tenant_id` sia negli upsert sulle tabelle di destinazione sia in `quarantine_rows`.
   - Mantenere la validazione rigorosa degli identificatori SQL ASCII (`validate_sql_identifier`) per gli upsert dinamici su tabelle e colonne di destinazione.
   - Eliminare tutti gli avvisi di clippy e imporre `SQLX_OFFLINE=true cargo clippy --all-targets -- -D warnings` in CI.

## Conseguenze

### Positive
- I tre runtime (Console TypeScript, Collector Go, Engine Rust) applicano lo stesso schema PostgreSQL 18 e le stesse policy RLS fail-closed di `collector_app`.
- `sqlc` elimina la divergenza silenziosa dell'SQL nei worker Go, e `rust-engine` non fa più I/O bloccante.

### Compromessi e mitigazioni
- Le tabelle di destinazione definite dall'utente in `rust-engine` non possono usare le macro `sqlx::query!` verificate in compilazione; `loader.rs` usa `sqlx::query()` parametrizzato a runtime, protetto da `validate_sql_identifier()`, mentre le query centrali sono verificate su vere migrazioni PostgreSQL 18 in CI e nei test di integrazione.
