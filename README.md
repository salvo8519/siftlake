<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/siftlake-logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="public/brand/siftlake-logo-light.svg" />
    <img alt="SiftLake" src="public/brand/siftlake-logo-light.svg" height="56" />
  </picture>
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-5.0.0-1d4ed8?style=flat-square" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-Node%2022%20%2B%20React%2019-2563eb?style=flat-square" />
  <img alt="Go & Rust" src="https://img.shields.io/badge/Workers-Go%201.23%20%2B%20Rust-0f172a?style=flat-square" />
  <img alt="OpenAPI" src="https://img.shields.io/badge/API-OpenAPI%203.1%20%2B%20Scalar-0284c7?style=flat-square" />
  <img alt="Storage" src="https://img.shields.io/badge/Storage-PostgreSQL%2018%20%7C%20PGlite%20%7C%20RLS%20%7C%20S3-059669?style=flat-square" />
  <img alt="License" src="https://img.shields.io/badge/license-MIT-475569?style=flat-square" />
</p>

<p align="center">
  <strong>English</strong> &nbsp;·&nbsp; <a href="README.it.md">Italiano</a> &nbsp;·&nbsp; <a href="CHANGELOG.md">Changelog (v5.0.0)</a> &nbsp;·&nbsp; <a href="https://salvo8519.github.io/siftlake/">Documentation Portal</a>
</p>

**SiftLake** is a config-driven, schema-agnostic **data ingestion, contract validation, and operational governance platform**. Upstream feeds from any protocol or file format are **sifted** through deterministic Data Contracts, idempotency gates, and Quarantine workflows before landing in validated datasets exposed via a versioned REST API (`/api/v1`).

> **Core architectural thesis**: Ingestion pipelines fail in production not because parsing a CSV is hard, but because of **silent schema drift**, **partial batch corruption**, **duplicate deliveries**, **untracked credentials**, and **tight coupling between ingestion code and business tables**. SiftLake eliminates those failure modes with a single declarative control plane and zero hardcoded domain models.

---

## Core Platform Console

<p align="center">
  <img src="docs/assets/showcase.png" alt="SiftLake Operations Dashboard — real-time source health, execution trends, quarantine metrics, and audit stream" width="100%" />
</p>

---

## Executive & Technical Snapshot

| Dimension | Implementation in SiftLake |
| :--- | :--- |
| **Ingestion Surface** | **7 real protocol connectors** (`sftp`, `ftp`/`ftps`, `http_get`, `s3_bucket`, `sql_query`, `local_dir`, `webhook_push`) · **8 file formats** (`csv`, `xlsx`, `json`, `jsonl`, `xml`, `txt`, `zip`, `pdf`) |
| **Data Contracts** | Runtime **Schema Registry** · typed fields · column transforms (`eu_date`, `eu_decimal`, regex, enums) · cross-field rules · drift policies (`STRICT`, `IGNORE_EXTRA`, `FLEX`) · Quality Gates · schema diffs & backfills |
| **Measured Throughput** | **108,143 rows/sec** · 100k rows validated in **925 ms** · p50 chunk latency **14.3 ms** (p95 **31.5 ms**) · **43.9 MB** peak JS heap (`npm run benchmark`) |
| **Data Reliability** | `SHA-256` payload deduplication · atomic source locks · immutable raw archive (**RustFS / S3**) · row-level **Quarantine** with inline repair & replay (valid sibling rows never abort) |
| **Security & Governance** | Interactive **RBAC matrix** (DB-trigger guarded) · tiered API Keys · `scrypt` + `AES-256-GCM` + zero-downtime KMS rotation · mTLS · OIDC (PKCE/JWKS) · SHA-256 hash-chained audit logs · encrypted backups (`UDCBK2`) |
| **Polyglot Scale-Out** | Unified **Node.js 22 / TypeScript** Console & API Gateway (Drizzle + **PostgreSQL 18.7 / PGlite**) + standalone **Go 1.23 Collector** (`sqlc`) & **Rust Streaming Engine** (`sqlx`, `Contract v1.1`) + **NATS JetStream** + **Docker / Helm** |
| **Automated Verification** | **40 backend/security/RLS tests** + **9 API golden characterization suites** + **10 live full-channel E2E tests** + **real PostgreSQL 18 / NATS container suite** + **Playwright E2E** + **Biome** + **CI-enforced Docs-as-Code** (`Zensical`) |

---

## Live Job Execution Walkthrough

Real end-to-end capture of an extraction job running on SiftLake: **Triggering a live job → Executions ledger & RustFS archive → Validated Silver datasets → Isolated Quarantine queue → Updated Operations Dashboard**. *(HD MP4 version available in the [Zensical Documentation Portal](docs/index.md)).*

<p align="center">
  <img src="docs/assets/demo/siftlake-job-demo.gif" alt="SiftLake live job execution simulation — triggering extraction job, inspecting executions, validated datasets, quarantine anomalies, and live dashboard" width="100%" />
</p>

---

## System Architecture & Data Flow

SiftLake enforces a strict separation between its **High-Throughput Data Plane** (`Bronze Immutable Raw → 3-Level Data Contract & Quality Gate → Validated Silver & Quarantine`) and its **Control, Governance & Observability Plane** (`Console, RBAC, REST API v1, KMS/OIDC, SHA-256 Audit`). Editable C4 source: [`siftlake-architecture.excalidraw`](docs/assets/diagrams/siftlake-architecture.excalidraw).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/diagrams/siftlake-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/diagrams/siftlake-architecture-light.svg" />
    <img alt="SiftLake C4 System Architecture — Data Plane vs Control & Governance Plane" src="docs/assets/diagrams/siftlake-architecture-light.svg" width="100%" />
  </picture>
</p>

### 3-Level Data Contract, Drift Policy & Quarantine Replay Flow

Every ingested row passes sequentially through **Level 1 (Field & Type)**, **Level 2 (Drift Policy)**, and **Level 3 (Cross-Field & Deduplication)** before batch evaluation at the **Quality Gate**. Any row failing at any level routes to **Row-Level Quarantine** without aborting valid siblings, and operators can repair and replay it deterministically through the exact same contract engine.

```mermaid
flowchart LR
    subgraph ONBOARD["Schema Onboarding"]
        direction TB
        SAMPLE(["Sample Payload"]) --> DISCOVER["Schema Auto-Discovery<br/>Infer types &amp; PK"]
        DISCOVER --> REG[("Schema Registry<br/>Versioned Contracts")]
    end

    subgraph PIPE["Deterministic Row Validation Pipeline"]
        direction LR
        RAW[("Bronze Raw<br/>Payload")] -->|"8 formats"| MAP["Column Mapping<br/>trim · eu_date · eu_decimal"]
        MAP --> L1["L1 · Field &amp; Type<br/>required · regex · range · enum"]
        L1 -->|"valid"| L2["L2 · Drift Policy<br/>STRICT · IGNORE_EXTRA · FLEX"]
        L2 -->|"valid"| L3["L3 · Cross-Field &amp; Dedup<br/>gte/lte/eq · last/first_wins"]
        L3 -->|"metrics"| QG{"Quality Gate<br/>maxQ% &amp; minRows"}
    end

    REG -.->|"active contract"| L1

    QG -->|"Pass"| SILVER[("Validated Silver Store<br/>Idempotent PK Upsert")]
    QG -.->|"Fail"| ALERT["Alert &amp; Gate Failure<br/>HMAC Webhook · SSE"]

    subgraph REMED["Zero-Loss Quarantine &amp; Replay Loop"]
        direction LR
        ERR(("Error<br/>Bus")) --> QDB[("Row-Level Quarantine<br/>raw_json + error_code")]
        QDB --> REPAIR["Inline JSON Repair<br/>Operational Console"]
    end

    L1 -->|"field error"| ERR
    L2 -->|"drift error"| ERR
    L3 -->|"rule / dup"| ERR
    REPAIR -.->|"Reprocess (Replay)"| L1

    classDef store fill:#0d2636,stroke:#0284c7,stroke-width:1.5px,color:#e0f2fe
    classDef core fill:#152548,stroke:#3b82f6,stroke-width:1.8px,color:#eff6ff
    classDef silver fill:#0b2920,stroke:#10b981,stroke-width:1.8px,color:#ecfdf5
    classDef warn fill:#2a1d0a,stroke:#f59e0b,stroke-width:1.6px,color:#fef3c7
    classDef alert fill:#2f111c,stroke:#f43f5e,stroke-width:1.5px,color:#ffe4e6
    classDef subtle fill:#151e29,stroke:#475569,stroke-width:1.4px,color:#e2e8f0

    class RAW,REG store
    class L1,L2,L3 core
    class QG,SILVER silver
    class ERR,QDB,REPAIR warn
    class ALERT alert
    class SAMPLE,DISCOVER,MAP subtle
```

### End-to-End Job Execution, Quarantine Repair & Audit Sequence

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

### Why This Architecture (Engineering Trade-Offs)

| Design Decision | Rationale |
| :--- | :--- |
| **Embedded PGlite (PG 18.7) locally, PostgreSQL 18.7 + fail-closed RLS in production** | Developers boot the full platform in `< 10s` with zero external daemons via embedded **PGlite 0.5.17** (real PostgreSQL 18.7 in WASM), while production connects to **PostgreSQL 18.7** sharing the exact same Drizzle schema (`server/db/schema.ts`) and fail-closed `collector_app` Row-Level Security (`migrations/0000_baseline.sql`, `migrations/0001_rls_and_roles.sql`). See [ADR-0001](docs/adr/0001-postgresql-18-and-pglite.md) & [ADR-0002](docs/adr/0002-drizzle-single-schema-and-rls.md). |
| **Dynamic Schema Registry instead of hardcoded domain tables** | Adding a new dataset requires zero code deploys or migrations: define/infer the schema, configure drift policy and column mappings, and query it immediately over `/api/v1/datasets/:id/records`. |
| **Row-level Quarantine instead of fail-whole-batch ETL** | Dirty upstream files never silently corrupt downstream analytics and never block clean records; operators repair anomalies inline and re-run them through the exact same contract engine. |
| **Two-binary Go/Rust worker contract (`Contract v1.1`)** | Heavy batch workloads offload network transport (`go-collector` with `sqlc`) and bounded-memory streaming validation (`rust-engine` with async `sqlx`) over a strict JSON `stdin`/`stdout` contract propagating `tenant_id` for RLS ([`docs/contract_go_rust.md`](docs/contract_go_rust.md), [ADR-0003](docs/adr/0003-go-rust-contract-v1-1-and-sqlc-sqlx.md)). |
| **Code-derived Zensical documentation (`npm run docs:sync`)** | OpenAPI endpoints, RBAC matrix, API tiers, connectors, formats, drift policies, and `.env.example` tables are generated directly from TypeScript source and enforced in CI (`--check`), keeping documentation maintainable by a single engineer with zero drift. |

---

## Platform Visual Tour (12 Modules)

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/01-sources.png" alt="Sources" width="100%" />
      <p><strong>1. Multi-Protocol Sources</strong><br />Configure SFTP, FTP/FTPS, HTTP GET (ETag/mTLS), S3, SQL, local directory, and inbound webhook feeds with staging previews.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/02-jobs.png" alt="Extraction Jobs" width="100%" />
      <p><strong>2. Extraction Jobs</strong><br />Decoupled collection blueprints supporting <code>INCREMENTAL</code>, <code>AGGREGATE</code>, and <code>LATEST</code> modes with regex file filters and retry policies.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/03-scheduler.png" alt="Cron Scheduler" width="100%" />
      <p><strong>3. Cron Scheduler</strong><br />Built-in 5-field cron orchestration engine displaying live next-run timelines, source schedules, and pause/resume controls.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/04-executions.png" alt="Execution Monitor" width="100%" />
      <p><strong>4. Executions &amp; Raw S3 Archive</strong><br />Immutable <code>collector_runs</code> ledger, SHA-256 deduplication outcomes, RustFS/S3 Bronze archive objects, and structured JSON logs.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/05-schemas.png" alt="Schemas & Data Contracts" width="100%" />
      <p><strong>5. Dynamic Schema Registry</strong><br />Runtime dataset contracts with typed fields, cross-field rules, drift policies (<code>STRICT</code>, <code>IGNORE_EXTRA</code>, <code>FLEX</code>), Quality Gates, and diffs.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/06-datasets.png" alt="Validated Datasets" width="100%" />
      <p><strong>6. Validated Silver Datasets</strong><br />Inspect, search, filter, and export contract-validated records stored by composite primary key and exposed on <code>/api/v1/datasets</code>.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/07-quarantine.png" alt="Quarantine & Remediation" width="100%" />
      <p><strong>7. Quarantine &amp; Inline Replay</strong><br />Field-level error isolation (<code>MISSING_*</code>, <code>RANGE_*</code>, <code>INVALID_*</code>) with inline JSON editing and deterministic contract reprocessing.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/08-connections.png" alt="Connections & Webhooks" width="100%" />
      <p><strong>8. Connections &amp; Alert Webhooks</strong><br /><code>AES-256-GCM</code> encrypted credentials, live protocol diagnostics across all connectors, and signed HMAC-SHA256 outbound webhooks.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/09-api-management.png" alt="API Management & OpenAPI 3.1" width="100%" />
      <p><strong>9. API Management &amp; OpenAPI 3.1</strong><br />Scoped <code>X-API-Key</code> credentials with tiered rate limits (60 / 300 / 1,200 req/min), daily quotas, rotation, and interactive Scalar docs.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/10-rbac-matrix.png" alt="Interactive RBAC Matrix" width="100%" />
      <p><strong>10. Interactive RBAC Matrix</strong><br />Role-permission governance matrix supporting custom roles and database triggers protecting system roles from lockout or deletion.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/11-enterprise-security.png" alt="Enterprise Security & KMS" width="100%" />
      <p><strong>11. Enterprise Security &amp; KMS</strong><br />Zero-downtime master key rotation, HashiCorp Vault / AWS / GCP KMS integration, OIDC SSO, X.509 mTLS, NATS JetStream, and encrypted backups.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/12-audit-log.png" alt="Hash-Chained Audit Log" width="100%" />
      <p><strong>12. Hash-Chained Audit Log</strong><br />Tamper-evident chronological trail with one-click SHA-256 cryptographic chain verification and CSV/JSON compliance exports.</p>
    </td>
  </tr>
</table>

---

## Measured Streaming Performance

Reproducible benchmark executed with `npm run benchmark` (`100,000` synthetic rows with EU date/decimal transforms, enum/range validation, and 1% injected anomalies across `50 × 2,000` streaming chunks):

| Metric | Measured Result |
| :--- | ---: |
| **Total Rows Processed** | `100,000` (`99,000` valid · `1,000` quarantined) |
| **Total Wall Time** | `924.7 ms` |
| **Sustained Throughput** | `108,143 rows/sec` |
| **Chunk Validation Latency (p50 / p95)** | `14.34 ms` / `31.51 ms` |
| **Peak Heap / Peak RSS** | `43.9 MB` / `162.9 MB` (bounded streaming memory) |

---

## Security & Governance Architecture

| Layer | Controls Implemented |
| :--- | :--- |
| **Authentication & Sessions** | `scrypt` password hashing · HMAC-signed session cookies (`HttpOnly; SameSite; Secure` in prod) · multi-session revocation · optional **OIDC/SSO (PKCE + JWKS)** |
| **Authorization (RBAC)** | Interactive Role-Permission matrix (`platform_admin`, `user_admin`, `operator`, `viewer` + custom roles) · PostgreSQL 18.7 triggers preventing deletion of system roles or admin lockout + fail-closed `collector_app` RLS |
| **API Gateway Security** | SHA-256 hashed scoped API keys (`udc_live_*`) · sliding-window rate limits (`starter` 60/m, `pro` 300/m, `enterprise` 1,200/m) · daily quotas · uniform `/api/v1` error envelopes |
| **Secrets & Cryptography** | `AES-256-GCM` encryption at rest for connector credentials & webhook secrets · zero-downtime key rotation · optional **HashiCorp Vault Transit / AWS KMS / GCP KMS** · mTLS client certificates (`http_get`, `sql_query`) |
| **Connector Hardening** | SSRF protection on HTTP/webhooks · Zip-Slip traversal block · ReDoS regex guard · read-only SQL query parser guard · symlink-aware workspace path confinement for `local_dir` · PEM/OpenSSH key validation for SFTP |
| **Auditability & Recovery** | Tamper-evident **SHA-256 hash-chained audit logs** with on-demand integrity verification · `AES-256-GCM` encrypted PostgreSQL logical backups (`UDCBK2`) with automated ephemeral PGlite restore verification |

See [`SECURITY.md`](SECURITY.md) for the full production hardening checklist and vulnerability reporting policy.

---

## Quick Start (Under 2 Minutes)

### Prerequisites
- **Node.js 22+** (runs zero-config embedded **PGlite 0.5.17 / PostgreSQL 18.7** out of the box)
- **Bun 1.2+** or **npm**

### 1. Clone, Install & Boot Locally

```bash
git clone https://github.com/salvo8519/siftlake.git
cd siftlake
bun install          # or: npm install
cp .env.example .env # defaults work out of the box with embedded PGlite PG 18.7
npm run dev          # or: make dev
```

Leave `COLLECTOR_ADMIN_EMAIL` and `COLLECTOR_ADMIN_PASSWORD` empty on first run to use the built-in browser **Administrator Setup** wizard.

### 2. Local Endpoints

| Endpoint | Purpose |
| :--- | :--- |
| `http://localhost:3000` | SiftLake Operational Console (React 19 + Tailwind CSS v4) |
| `http://localhost:3000/api/docs` | Interactive **Scalar** OpenAPI 3.1 API Reference |
| `http://localhost:3000/api/v1/openapi.json` | Machine-readable OpenAPI 3.1 specification |
| `http://localhost:3000/metrics` | Prometheus metrics endpoint |

### 3. Example: Push & Query Validated Data via `/api/v1`

```bash
# Push an inbound JSON payload through a registered source (with API key or Bearer token)
curl -X POST http://localhost:3000/api/v1/ingest/infra_http_works \
  -H "X-API-Key: udc_live_your_key_here" \
  -H "Content-Type: application/json" \
  -d '[{"work_code":"WRK-901","contractor_name":"BuildCo","category":"bridges","progress_pct":65,"budget_eur":250000,"reported_at":"2026-12-01T10:00:00Z"}]'

# Query validated records with standardized envelope, pagination & search
curl -H "X-API-Key: udc_live_your_key_here" \
  "http://localhost:3000/api/v1/datasets/infrastructure_works/records?page=1&page_size=25"
```

### 4. Production Deployment (Docker Compose / Kubernetes Helm)

```bash
# Configure 32+ byte COLLECTOR_ENCRYPTION_KEY & COLLECTOR_SESSION_SECRET in .env first
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

# Or validate the Kubernetes Helm chart
helm lint deploy/helm/universal-data-collector
```

---

## Quality Assurance & Test Suites

```bash
# Biome format/lint, strict TypeScript type-check & production Vite bundle
npm run check
npm run lint
npm run build

# 1. Backend unit, parser, contract, crypto, OIDC, KMS, mTLS, backup & fail-closed RLS suite (40 tests)
npm test

# 2. Deterministic API golden characterization suite (9 suites)
npm run test:characterization

# 3. Live E2E verification across all 10 operational channels (requires server on :3000)
npm run test:channels

# 4. Reproducible 100k-row streaming performance benchmark
npm run benchmark

# 5. Real container integration tests (PostgreSQL 18.7 + NATS JetStream)
RUN_CONTAINER_TESTS=1 npm run test:containers

# 6. Browser E2E suite (Playwright)
npm run test:e2e

# Canonical Makefile workflow
make dev | make prod | make stop | make migrate | make db-reset | make test
```

---

## Repository Map

```text
siftlake/
├── server.ts                  # Express API Gateway, REST v1 routes, SSE stream & Scalar docs
├── server/
│   ├── db/                    # Single-source Drizzle schema (PG 18.7), PGlite/pg adapter & fail-closed RLS tx wrappers
│   ├── adapters/              # Real protocol adapters (SFTP, FTP/FTPS, HTTP, S3, SQL, local_dir)
│   ├── contracts.ts           # Dynamic Schema Registry, Data Contracts, diffs, backfills & lineage
│   ├── parsers.ts             # Multi-format parser engine (CSV, XLSX, JSON/L, XML, TXT, ZIP, PDF)
│   ├── platform.ts            # RBAC engine, scoped API keys, rate limits, sessions & hash-chained audit
│   ├── crypto.ts / kms.ts     # AES-256-GCM encryption, KMS providers & zero-downtime key rotation
│   ├── oidc.ts / mtls.ts      # Enterprise OIDC (PKCE + JWKS) & X.509 mTLS certificate manager
│   ├── natsQueue.ts / backups.ts # NATS JetStream worker offloading & encrypted PG logical backup/restore verify
│   └── openapi.ts             # Live OpenAPI 3.1 specification builder
├── shared/types/              # Single-source domain types shared across server and React frontend
├── src/                       # React 19 + TypeScript operational console (IT/EN, Light/Dark, modular views)
├── go-collector/              # Standalone Go 1.23 collector (sqlc + pgx/v5 + RLS + Contract v1.1)
├── rust-engine/               # Standalone Rust streaming validation engine (async sqlx + RLS + Contract v1.1)
├── migrations/                # Drizzle PostgreSQL 18.7 baseline DDL (0000) + fail-closed RLS & triggers (0001)
├── deploy/                    # Kubernetes Helm chart, Grafana dashboards, Loki & Alloy configs
├── packaging/                 # Windows (Inno Setup) & macOS (.pkg) standalone installers
├── scripts/
│   ├── sync-docs.mjs          # Code-to-Docs synchronizer (OpenAPI, RBAC, connectors, .env -> Zensical)
│   ├── generate-diagrams.mjs  # Adaptive Light/Dark architectural SVGs & Excalidraw v2 JSON generator
│   └── capture-showcase.mjs   # Reproducible headless Chromium + FFmpeg screenshot & video pipeline
├── docs/ & zensical.toml      # Single-maintainer Zensical documentation portal + Architecture Decision Records (docs/adr/)
├── AGENTS.md / CHANGELOG.md   # Engineering invariants & release history
└── tests/                     # 40 backend/RLS tests, 9 golden snapshots, 10-channel E2E, benchmark & Playwright
```

---

## Documentation Portal (Zensical — Auto-Synced from Code)

All technical reference tables under `docs/reference/` are extracted directly from the live TypeScript codebase and verified in CI, while architectural diagrams and visual showcase media can be regenerated deterministically by a single maintainer:

```bash
npm run docs:sync             # Regenerate OpenAPI, RBAC, connectors & .env reference docs
npm run docs:sync -- --check  # Verify zero doc drift (enforced in GitHub Actions CI)
npm run docs:diagrams         # Regenerate Light/Dark architectural SVGs & .excalidraw sources
npm run docs:media            # Recapture 13 Retina screenshots + HD MP4 & GIF live demo
npm run docs:build            # Sync & build static Zensical site into site/
zensical serve                # Local preview (pip install zensical)
```

- **Portal Home**: [`docs/index.md`](docs/index.md) · **Changelog**: [`CHANGELOG.md`](CHANGELOG.md) · **Engineering Guide**: [`AGENTS.md`](AGENTS.md)
- **Guides**: [`quickstart.md`](docs/getting-started/quickstart.md) · [`deployment.md`](docs/getting-started/deployment.md) · [`connectors-and-jobs.md`](docs/guide/connectors-and-jobs.md) · [`schemas-and-quarantine.md`](docs/guide/schemas-and-quarantine.md) · [`rbac-and-security.md`](docs/guide/rbac-and-security.md)
- **Architecture & ADRs**: [`architecture.md`](docs/architecture.md) · [`contract_go_rust.md`](docs/contract_go_rust.md) · [`ADR-0001`](docs/adr/0001-postgresql-18-and-pglite.md) · [`ADR-0002`](docs/adr/0002-drizzle-single-schema-and-rls.md) · [`ADR-0003`](docs/adr/0003-go-rust-contract-v1-1-and-sqlc-sqlx.md) · [`installers_and_updates.md`](docs/installers_and_updates.md)
- **Auto-Synced Reference**: [`api-endpoints.md`](docs/reference/api-endpoints.md) · [`rbac-matrix.md`](docs/reference/rbac-matrix.md) · [`connectors-formats.md`](docs/reference/connectors-formats.md) · [`environment.md`](docs/reference/environment.md)

---

## License

Released under the [MIT License](LICENSE). See [`CONTRIBUTING.md`](CONTRIBUTING.md), [`SECURITY.md`](SECURITY.md), and [`CHANGELOG.md`](CHANGELOG.md).
