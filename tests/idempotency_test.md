# Verification Runbook: Idempotency, Quarantine, Locks & Updates

This document describes the repeatable verification checks corresponding to the Definition of Done.

## 1. Stack Bootstrap & Zero-UI Provisioning

```bash
make up
make ps
```

Expected services running and healthy:
- `udc-postgres` (PostgreSQL 18.7; migrations applied by `make migrate`, or by the console at startup with `MIGRATE_ON_START=true` in the production stack)
- `udc-rustfs` (S3 API on `:9000`, Console on `:9001`)
- `udc-loki` (`:3100`), `udc-alloy` (`:12345`), `udc-grafana` (`:3001`, Loki datasource and `Universal Data Collector - Overview` dashboard provisioned automatically)
- `udc-sftp-mock` (`:2222`) and `udc-http-mock` (`:8088/api/v1/works`)

## 2. Quarantine Without Blocking (`PARTIAL` Run)

Execute `public_csv_feed` pointing to `tests/fixtures/sample_real_estate_dirty.csv` (7 input rows: 3 valid rows including 1 duplicate `MI-2026-0101`, 4 malformed rows):

```bash
make build
SOURCE=public_csv_feed make run-once
```

Expected database state:
- `collector_runs`: latest row for `public_csv_feed` has `status = 'PARTIAL'`, `rows_read = 7`, `rows_valid = 3`, `rows_quarantined = 4`.
- `real_estate_assets`: 2 distinct upserted assets (`MI-2026-0101` with latest price `442000.00`, and `NA-2026-0106`).
- `quarantine_rows`: 4 entries referencing the same `run_id` with error codes `OUT_OF_RANGE`, `INVALID_DECIMAL`, `INVALID_DATE`, and `MISSING_REQUIRED_FIELD`.

## 3. Idempotency Check (`SKIPPED` on Identical SHA-256)

Re-run the exact same source without modifying the file:

```bash
SOURCE=public_csv_feed make run-once
```

Expected database state:
- `collector_runs`: a new run entry is recorded with `status = 'SKIPPED'` and matching `payload_sha256`.
- `real_estate_assets`: row count and `source_run_id` remain unchanged; no duplicate raw upload occurs on RustFS.

## 4. Lock Anti-Overlap & Unit Suites

Run both language test suites to verify concurrent lock contention (`-race`), HTTP retry/ETag, Rust streaming validation/quarantine, and updater SHA-256 rejection:

```bash
make test
```

Both `cargo test` and `go test -v -race ./...` must exit with code `0`.
