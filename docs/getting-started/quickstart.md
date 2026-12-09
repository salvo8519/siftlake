# Quick Start

Boot **SiftLake** locally with Node.js 22+ and embedded **PGlite (PostgreSQL 18.7)** in under two minutes — zero external databases or containers required.

## Prerequisites

- **Node.js 22+** (runs embedded **PGlite 0.5.17 / PostgreSQL 18.7** out of the box)
- **Bun 1.2+** or **npm**

## 1. Clone, Install & Configure

```bash
git clone https://github.com/salvo8519/siftlake.git
cd siftlake
bun install
cp .env.example .env
```

In local development, leave `COLLECTOR_ADMIN_EMAIL` and `COLLECTOR_ADMIN_PASSWORD` empty so the browser guides you through the one-time **Administrator Setup** screen.

## 2. Start the Console & API Gateway

```bash
npm run dev   # or: make dev
```

| Service | Local URL |
| :--- | :--- |
| **Operational Console** | `http://localhost:3000` |
| **Interactive Scalar API Reference** | `http://localhost:3000/api/docs` |
| **OpenAPI 3.1 JSON Spec** | `http://localhost:3000/api/v1/openapi.json` |
| **Prometheus Metrics** | `http://localhost:3000/metrics` |

![SiftLake Operations Dashboard](../assets/screenshots/00-dashboard-hero.png)

## 3. Run Your First Pipeline

1. Sign in as administrator (or complete the first-run setup).
2. Open **Schemas** to inspect the seeded example schemas or create a new custom dataset schema.
3. Open **Sources** and verify or add a source (`local_dir`, `http_get`, `sftp`, `s3_bucket`, `sql_query`, `ftp`, or `webhook_push`).
4. Trigger a run from **Jobs** or **Sources**, then inspect validated rows in **Datasets** and isolated errors in **Quarantine**.

## 4. Verification & Documentation Commands

```bash
# Biome lint/format, TypeScript strict check & production frontend bundle
npm run check
npm run lint
npm run build

# Backend unit, security & fail-closed RLS suite (40 tests) + 9 API golden snapshots
npm test
npm run test:characterization

# Live E2E test across all 10 operational channels (requires server running on :3000)
npm run test:channels

# Reproducible 100k-row streaming benchmark
npm run benchmark

# Regenerate code-synced docs, diagrams, or visual showcase media
npm run docs:sync
npm run docs:diagrams
npm run docs:media
```
