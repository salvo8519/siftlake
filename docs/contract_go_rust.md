# Go <-> Rust Interface Contract (v1.1)

`go-collector` invokes `rust-engine --job-file <path>` (or passes JSON via `stdin`).

Contract versioning:
- Canonical version: **`1.1`** (both `go-collector` and `rust-engine` emit `contract_version: "1.1"`).
- Backward compatibility: both workers continue to accept `"1.0"` payloads during rolling upgrades.
- Shared golden fixtures live in `tests/fixtures/contract_v1_1_job.json` and `tests/fixtures/contract_v1_1_report.json` and are validated by both Go and Rust test suites.

Channel discipline:
- **`stdout`**: strictly reserved for a single JSON `EngineReport` object emitted once at termination.
- **`stderr`**: reserved for structured newline-delimited JSON operational logs (`component = "rust-engine"`).

## 1. Input Payload (`go-collector` -> `rust-engine`)

```json
{
  "contract_version": "1.1",
  "run_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "source_id": "re_sftp_listings",
  "payload_sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "raw_object_uri": "s3://collector-raw/raw/re_sftp_listings/2026-12-08/7c9e6679-7425-40de-944b-e07fc1f90ae7_listings_latest.csv",
  "input": {
    "file_path": "/tmp/collector/staging/7c9e6679-7425-40de-944b-e07fc1f90ae7.csv",
    "format": "csv",
    "csv_options": {
      "delimiter": ",",
      "has_headers": true,
      "trim_fields": true
    },
    "batch_size": 500
  },
  "target": {
    "postgres_dsn": "postgres://collector:REDACTED@localhost:5432/collector_db?sslmode=disable",
    "table": "real_estate_assets",
    "quarantine_table": "quarantine_rows",
    "conflict_columns": ["asset_code"],
    "update_columns": [
      "municipality_code",
      "zone_code",
      "property_type",
      "area_sqm",
      "price_eur",
      "quote_date",
      "source_run_id",
      "updated_at"
    ]
  },
  "schema": {
    "required_columns": [
      "asset_code",
      "municipality_code",
      "zone_code",
      "property_type",
      "area_sqm",
      "price_eur",
      "quote_date"
    ],
    "column_mapping": {
      "codice_immobile": "asset_code",
      "codice_comune": "municipality_code",
      "zona_omi": "zone_code",
      "tipologia": "property_type",
      "superficie_mq": "area_sqm",
      "prezzo_eur": "price_eur",
      "data_rilevazione": "quote_date"
    },
    "drift_policy": "IGNORE_EXTRA",
    "quality_gate": {
      "max_quarantine_pct": 25.0,
      "min_rows": 1,
      "duplicate_strategy": "last_wins"
    },
    "rules": [
      { "field": "asset_code", "type": "string", "min_len": 1 },
      { "field": "municipality_code", "type": "string", "min_len": 1 },
      { "field": "zone_code", "type": "string", "min_len": 1 },
      { "field": "property_type", "type": "string", "min_len": 1 },
      { "field": "area_sqm", "type": "decimal", "gt": 0 },
      { "field": "price_eur", "type": "decimal", "gte": 0 },
      { "field": "quote_date", "type": "date", "format": "%Y-%m-%d" }
    ]
  }
}
```

### Optional `v1.1` Schema Controls

- **`drift_policy`**: `"IGNORE_EXTRA"` (default), `"QUARANTINE_EXTRA"`, or `"FAIL_ON_DRIFT"`.
- **`quality_gate`**:
  - `max_quarantine_pct`: maximum tolerated quarantine percentage before failing the batch.
  - `min_rows`: minimum valid rows required to commit the run.
  - `duplicate_strategy`: deduplication policy within a batch (for example `"last_wins"` or `"first_wins"`).

## 2. Output Payload (`rust-engine` -> `go-collector` on `stdout`)

### Case A: Batch Completed with Quarantined Rows (`PARTIAL`, exit code `0`)

```json
{
  "contract_version": "1.1",
  "run_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "source_id": "re_sftp_listings",
  "status": "PARTIAL",
  "rows_read": 7,
  "rows_valid": 3,
  "rows_quarantined": 4,
  "rows_upserted": 2,
  "batches_executed": 1,
  "duration_ms": 18,
  "error": null
}
```

### Case B: Clean Batch (`SUCCESS`, exit code `0`)

```json
{
  "contract_version": "1.1",
  "run_id": "9f2a11c0-6d21-4c28-8e4c-1b21f02a3d41",
  "source_id": "re_sftp_listings",
  "status": "SUCCESS",
  "rows_read": 5,
  "rows_valid": 5,
  "rows_quarantined": 0,
  "rows_upserted": 5,
  "batches_executed": 1,
  "duration_ms": 11,
  "error": null
}
```

### Case C: Fatal Engine Error (`FAILED`, exit code `1`)

```json
{
  "contract_version": "1.1",
  "run_id": "1a4d92be-5d31-42c1-a431-8b423c1a2e09",
  "source_id": "re_sftp_listings",
  "status": "FAILED",
  "rows_read": 0,
  "rows_valid": 0,
  "rows_quarantined": 0,
  "rows_upserted": 0,
  "batches_executed": 0,
  "duration_ms": 4,
  "error": {
    "code": "POSTGRES_CONNECT_ERROR",
    "message": "failed to connect to PostgreSQL",
    "details": "connection refused"
  }
}
```
