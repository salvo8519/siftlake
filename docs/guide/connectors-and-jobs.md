# Connectors, Parsers & Jobs

SiftLake separates **Sources** (where data lives and how it is parsed) from **Jobs & Schedules** (when and how ingestion runs execute).

## Ingestion Routing Pipeline

```mermaid
flowchart LR
    subgraph Protocols["7 Protocol Adapters"]
        P1["sftp · ftp/ftps"]
        P2["http_get (ETag · mTLS)"]
        P3["s3_bucket · local_dir"]
        P4["sql_query · webhook_push"]
    end
    subgraph Formats["8 Zero-External-Service Parsers"]
        F1["CSV · TXT · XLSX (OOXML)"]
        F2["JSON · JSONL · XML"]
        F3["ZIP (Zip-Slip Guard) · PDF"]
    end
    Protocols --> Guard["Path / SSRF / SQL-RO / HMAC Guards"]
    Guard --> Formats
    Formats --> Contract["Schema Registry & Contract Engine"]
```

## Connectors

Every connector is configured declaratively in **Connections** and **Sources** without modifying application code. See the auto-synced **[Connectors, Formats & Contracts](../reference/connectors-formats.md)** table for the exact live list.

![SiftLake Sources](../assets/screenshots/01-sources.png)

Key security & reliability guarantees built into the connector layer:

- **`http_get`**: Honors conditional `ETag` / `Last-Modified` headers to skip unchanged payloads (`304 Not Modified`), enforces SSRF protection, and attaches tenant-scoped mTLS client certificates when configured.
- **`sql_query`**: Enforces read-only `SELECT` / `WITH` queries against PostgreSQL or MySQL with optional mTLS TLS configuration.
- **`sftp` & `ftp`**: Validates private key paths against directory traversal and checks PEM/OpenSSH headers before connecting; supports explicit FTPS.
- **`local_dir`**: Strictly contained inside the workspace root, blocking hidden dotfiles (`.env`), internal directories (`data`, `server`, `src`, `node_modules`, `dist`), and symlink escapes via `realpath`.
- **`webhook_push`**: Accepts inbound payloads at `POST /api/v1/ingest/:sourceId` with optional HMAC-SHA256 signature verification.

## Extraction Jobs & Multi-Format Parser Engine

Payloads are parsed into normalized records across `csv`, `xlsx`, `json`, `jsonl`, `xml`, `txt`, `zip`, and `pdf`.

![SiftLake Extraction Jobs](../assets/screenshots/02-jobs.png)

- **Archives (`zip`)**: Supports `includeRegex` / `excludeRegex` rules (ReDoS-guarded) and blocks Zip-Slip path escapes.
- **Collection Modes**: Configure `INCREMENTAL` (SHA-256 deduplicated), `AGGREGATE` (multi-file folder sweep), or `LATEST` extraction policies per job.

## Cron Scheduler & Execution Monitor

- **Cron Scheduler**: Configure standard 5-field cron expressions and monitor next-run timestamps in **Scheduler**.

![SiftLake Cron Scheduler](../assets/screenshots/03-scheduler.png)

- **Executions Ledger**: Inspect the immutable `collector_runs` ledger, raw RustFS/S3 Bronze objects, and structured JSON logs in **Executions**.

![SiftLake Executions Monitor](../assets/screenshots/04-executions.png)
