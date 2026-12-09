# SiftLake — System Architecture

## 1. Design Principles

**SiftLake** pairs a unified Node.js/TypeScript Operational Console & API Gateway with a strict two-binary high-throughput worker boundary for heavy batch workloads:

- **Operational Console & API Gateway (`server.ts`, `server/app.ts`, `server/routes/`)**: owns the React operational console, interactive RBAC, dynamic Schema Registry, Quarantine replay, Cron Scheduler, versioned `/api/v1` REST gateway, and live multi-protocol adapters. Shared TypeScript domain contracts live once in `shared/types/`.
- **Control Plane (`go-collector`)**: owns standalone scheduling (`cron`), distributed lock leases (`collector_locks`), network transport (`sftp`, `http_get`, `local_dir`), cryptographic deduplication (`SHA-256`), immutable raw archival to **RustFS** (S3-compatible), execution ledger tracking (`collector_runs`), and standalone release verification/updates (`updater`).
- **Data Plane (`rust-engine`)**: has zero network transport dependencies. It streams local staged files (`csv`, `json`, `jsonl`) in bounded memory, normalizes fields, validates each record against configured schema rules, isolates invalid records into `quarantine_rows` without aborting the batch, and commits deduplicated chunks to PostgreSQL using transactional `INSERT ... ON CONFLICT (...) DO UPDATE`.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/diagrams/siftlake-architecture-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/diagrams/siftlake-architecture-light.svg" />
  <img alt="SiftLake End-to-End Architecture" src="assets/diagrams/siftlake-architecture-light.svg" width="100%" />
</picture>

## 2. Execution Lifecycle & Quarantine Replay Sequence

```mermaid
sequenceDiagram
    autonumber
    actor Op as Scheduler / Operator
    participant Gate as Lock & SHA-256 Gate
    participant Src as Upstream Source
    participant Bronze as Bronze S3 / RustFS
    participant Engine as 3-Level Contract Engine
    participant Store as Silver & Quarantine DB
    participant Audit as SHA-256 Audit & Alerts

    Op->>Gate: Trigger job (Cron / Manual / Webhook)
    Gate->>Gate: Acquire atomic lease (collector_locks)
    Gate->>Src: Fetch payload (SFTP / HTTP ETag / S3 / SQL)
    Src-->>Gate: Stream bytes + single-pass SHA-256

    alt Duplicate SHA-256 already committed
        Gate->>Audit: Log status = SKIPPED & release lock
    else New payload
        Gate->>Bronze: Archive immutable raw object (raw/<src>/<date>/<run>)
        Gate->>Audit: Insert RUNNING ledger entry (collector_runs)
        Gate->>Engine: Parse format & enforce L1 Field -> L2 Drift -> L3 Cross-Field
        Engine->>Engine: Evaluate Quality Gate (maxQuarantinePct & minRows)
        Engine->>Store: Commit valid rows (PK upsert) + isolate invalid rows (Quarantine)
        Engine-->>Audit: Finalize run (SUCCESS / PARTIAL / FAILED) & release lock
        Audit-->>Op: Emit SSE update & HMAC-SHA256 webhook alert (if PARTIAL/FAILED)
    end

    rect rgba(245, 158, 11, 0.12)
        Note over Op,Audit: Inline Quarantine Remediation & Deterministic Replay
        Op->>Store: Edit raw_record_json in Console & click Reprocess
        Store->>Engine: Replay single row through active L1-L3 Contract
        Engine->>Store: Promote repaired row to Silver DB & mark RESOLVED
        Store->>Audit: Append hash-chained audit_logs entry (SHA-256 verifiable)
    end
```

1. **Lock Acquisition**: atomic lease on `collector_locks` ensures concurrent triggers for the same `source_id` skip cleanly.
2. **Transport Fetch & Streaming Hash**: the selected connector streams bytes while computing `SHA-256` in a single pass. HTTP connectors honor `ETag` and `Last-Modified` conditional requests (`304 Not Modified`).
3. **Idempotency Gate**: matches against prior `SUCCESS` or `PARTIAL` `(source_id, payload_sha256)` runs short-circuit with `status = 'SKIPPED'`.
4. **Raw Landing Zone (RustFS/S3)**: unarchived payloads are stored at `s3://<bucket>/raw/<source_id>/<YYYY-MM-DD>/<run_id>_<filename>` via path-style S3 API.
5. **Ledger Registration & Engine Invocation**: a `RUNNING` row is inserted into `collector_runs` before invoking the contract validator (in-process or `rust-engine --job-file <path>` via Contract v1.1).
6. **Transactional Commit & Quarantine**: valid records upsert idempotently while invalid rows land in `quarantine_rows` with exact field error codes.
7. **Ledger Finalization**: `collector_runs` updates with `finished_at`, counters, and final status (`SUCCESS`, `PARTIAL`, or `FAILED`), releasing the lock and emitting outbound webhooks / SSE notifications.

## 3. Console & Gateway Code Structure

- `shared/types/` — Single source of truth for domain types (`auth`, `sources`, `schedules`, `jobs`, `schemas`, `security`, `api`) shared by `server/` and `src/`.
- `server.ts` — Thin process bootstrap that binds HTTP port 3000, mounts Vite dev middleware or `dist/` SPA assets, and handles graceful `SIGINT`/`SIGTERM` shutdown.
- `server/app.ts` — Pure `createApp()` Express factory wiring security headers, metrics, JSON body parsing, tiered `/api/v1` rate limiting, scheduler hooks, API routers, and JSON 404/error handlers.
- `server/pipeline.ts` — Shared extraction and scheduled-job execution engine.
- `server/middleware/` & `server/http/` — Console/public API auth guards, CSRF checks, rate limiters, JSON error handlers, and standardized `/api/v1` envelope helpers.
- `server/routes/` — Domain-scoped Express routers (`system`, `auth`, `admin`, `audit`, `webhooks`, `schedules`, `jobs`, `publicV1`, `connections`, `schemas`, `enterpriseSecurity`, `dashboard`, `sources`, `datasets`, `quarantine`).

## 4. Observability Architecture

All components emit uniform newline-delimited JSON logs on `stderr` with `timestamp`, `level`, `component`, `source_id`, `run_id`, and `msg`.

- **Grafana Alloy** (`deploy/alloy/config.alloy`) collects container logs via `discovery.docker` and `loki.source.docker`.
- **Cardinality Discipline**: only `env`, `service`, `component`, and normalized `level` are promoted to Loki stream labels. High-cardinality fields (`run_id`, `source_id`, `error_code`) are attached as Loki structured metadata.
- **Grafana** provisions the Loki datasource (`deploy/grafana/provisioning/datasources/loki.yml`) and operational dashboard (`deploy/grafana/dashboards/collector_overview.json`) automatically at startup.
