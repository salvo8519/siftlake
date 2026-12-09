# SiftLake

> **English** · [Italiano](it/index.md)

**SiftLake** is a config-driven, schema-agnostic data ingestion, contract validation, and operational governance platform. Upstream feeds from any protocol or file format are **sifted** through deterministic Data Contracts, idempotency gates, and Quarantine workflows before landing in validated datasets exposed via a versioned REST API (`/api/v1`).

![SiftLake Operations Dashboard](assets/screenshots/00-dashboard-hero.png)

## Executive Summary

| Dimension | Capability |
| :--- | :--- |
| **Ingestion Surface** | **7 protocol connectors** (`sftp`, `ftp`, `http_get`, `s3_bucket`, `sql_query`, `local_dir`, `webhook_push`) · **8 formats** (`csv`, `xlsx`, `json`, `jsonl`, `xml`, `txt`, `zip`, `pdf`) |
| **Data Contracts** | Dynamic Schema Registry, typed fields, column transforms, cross-field rules, drift policies (`STRICT`, `IGNORE_EXTRA`, `FLEX`), Quality Gates, schema diffs & controlled backfills |
| **Measured Throughput** | **108,143 rows/sec** · `100,000` rows in `925 ms` · p50 `14.3 ms` / p95 `31.5 ms` · `43.9 MB` peak heap (`npm run benchmark`) |
| **Security & Governance** | Interactive RBAC matrix, tiered API Keys, `AES-256-GCM` + zero-downtime KMS rotation, mTLS, OIDC (PKCE/JWKS), SHA-256 hash-chained audit logs, encrypted backups (`UDCBK2`) |
| **Docs-as-Code** | Every page in **Reference (Auto-Synced)** is generated directly from the TypeScript codebase via `npm run docs:sync` and verified in CI |

## Live Job Execution Demo (HD)

Watch an end-to-end ingestion run inside SiftLake: triggering an extraction job, inspecting the immutable execution ledger and RustFS archive, querying validated Silver datasets, reviewing isolated Quarantine anomalies, and returning to the updated Operations Dashboard.

<video controls autoplay muted loop playsinline width="100%" poster="assets/screenshots/00-dashboard-hero.png" style="border-radius: 10px; border: 1px solid rgba(148,163,184,0.25);">
  <source src="assets/demo/siftlake-job-demo.mp4" type="video/mp4" />
  <img src="assets/demo/siftlake-job-demo.gif" alt="SiftLake Live Job Execution Simulation" />
</video>

## End-to-End Architecture

Editable Excalidraw source: [`siftlake-architecture.excalidraw`](assets/diagrams/siftlake-architecture.excalidraw).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/diagrams/siftlake-architecture-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/diagrams/siftlake-architecture-light.svg" />
  <img alt="SiftLake End-to-End Architecture" src="assets/diagrams/siftlake-architecture-light.svg" width="100%" />
</picture>

## Where to Start

1. **[Quick Start](getting-started/quickstart.md)** — boot SiftLake locally in under 2 minutes with zero external daemons via embedded **PGlite (PostgreSQL 18.7)**.
2. **[Connectors, Parsers & Jobs](guide/connectors-and-jobs.md)** & **[Schemas, Contracts & Quarantine](guide/schemas-and-quarantine.md)** — configure sources, contracts, and quarantine replay.
3. **[Production Deployment](getting-started/deployment.md)** & **[RBAC, API Keys & Security](guide/rbac-and-security.md)** — Docker Compose, Kubernetes Helm, PostgreSQL 18.7 fail-closed RLS, KMS, mTLS, and OIDC.
4. **[System Architecture](architecture.md)** & **[ADRs](adr/0001-postgresql-18-and-pglite.md)** — Control Plane / Data Plane separation, Go Collector (`sqlc`) & Rust Engine (`sqlx`, `Contract v1.1`), and observability stack.
