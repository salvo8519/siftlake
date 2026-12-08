# AGENTS.md

Instructions for coding agents working on SiftLake. Humans start from
[CONTRIBUTING.md](CONTRIBUTING.md); the product overview is in [README.md](README.md).

## What SiftLake is

A config-driven, schema-agnostic data ingestion platform: feeds from any
protocol or file format are validated against Data Contracts, deduplicated,
and either land in validated datasets or go to a Quarantine queue for repair
and replay. Datasets are served through a versioned REST API (`/api/v1`).

It has two runtimes that share the same concepts:

- **Console and API gateway** (Node.js 22, TypeScript, React 19): `server.ts`
  plus `server/` and `src/`. Runs locally on embedded SQLite (WAL) and in
  production on PostgreSQL 16 with Row-Level Security.
- **YAML worker mode**: `go-collector` (control plane: scheduling, locks,
  transport, SHA-256 dedup, raw archive to RustFS/S3, run ledger) calls
  `rust-engine` (data plane: streaming parse, validation, quarantine, upsert).
  Design: [docs/architecture.md](docs/architecture.md).

## Folder map

| Path | Content |
| :--- | :--- |
| `server.ts` | Express entry point: console API, `/api/v1`, OpenAPI, Scalar docs at `/api/docs` |
| `server/` | Backend modules: SQLite store (`db.ts`), tenants, RBAC and API keys (`platform.ts`), OpenAPI spec (`openapi.ts`), scheduler, connectors and `adapters/`, parsers, contracts, KMS, OIDC, mTLS, backups, NATS queue |
| `src/` | React console; UI strings for both languages in `src/i18n/translations.ts` |
| `go-collector/` | Go control plane (`cmd/collector`, `internal/`) |
| `rust-engine/` | Rust data plane (`src/`) |
| `migrations/` | PostgreSQL DDL and RLS policies, numbered `NNN_name.sql` |
| `config/` | `sources.example.yaml` for YAML worker mode |
| `tests/` | Node test suites, `integration/`, `benchmark/`, Playwright `e2e/`, `fixtures/` |
| `docs/` | Zensical site, English; `docs/it/` mirrors it in Italian; `docs/reference/` is generated |
| `scripts/` | Docs sync, diagrams, screenshot capture, version bump |
| `deploy/` | Helm chart, Grafana/Loki/Alloy config, HTTP mock |
| `packaging/` | macOS and Windows installers |
| `version.json` | App version and API version, read by server and console |

## Commands

Requirements: Node.js 22 and Bun (dependencies are installed with Bun, scripts
run with npm). Go and Rust only for the workers, Python 3.12 only for the docs
site, Docker only for the container stack.

```bash
bun install                      # install dependencies (bun.lock)
make dev-local                   # console on http://127.0.0.1:3000 with SQLite in ./data/
make db-reset-local              # delete the local SQLite database
```

Checks run by CI on every pull request, in this order:

```bash
npm run lint                     # tsc --noEmit
npm run build                    # Vite production bundle
npm test                         # backend and security unit tests (tests/backend.test.ts)
npm run docs:sync -- --check     # fails if the generated reference docs are stale
npm run benchmark                # streaming benchmark, 100k rows
```

Tests that need something running:

```bash
npm run test:channels            # live E2E over every channel; needs the console on :3000
make prod-smoke                  # curls /api/v1/health, /api/v1/openapi.json, /api/docs on :3000
npm run test:containers          # skipped unless RUN_CONTAINER_TESTS=1 with PostgreSQL 16 and NATS JetStream
npx playwright test              # browser E2E (manual CI workflow); needs @playwright/test and Chromium
```

For `test:containers`, CI starts `postgres:16-alpine` (db `collector_db`, user
`collector`) and `nats:2.10-alpine -js`, and sets `POSTGRES_HOST`,
`POSTGRES_PORT` and `NATS_URL`; see `.github/workflows/ci.yml`.

Workers:

```bash
cd go-collector && go mod tidy && go vet ./...   # what CI runs
make test-go                     # go test -race ./...
make test-rust                   # cargo test
make build                       # rust-engine release build and ./bin/collector
```

Docs, media and release:

```bash
npm run docs:sync                # regenerate docs/reference (EN and IT) from the code
npm run docs:build               # docs:sync, then zensical build into site/ (pip install zensical)
npm run docs:media               # recapture screenshots, showcase image and demo videos; needs the console on :3000, Chromium (CHROME_BIN) and ffmpeg
npm run version:bump -- patch    # or minor, major, x.y.z; updates version.json and package.json
```

Container stack (`make help` lists all targets): `make up`, `make down`,
`make prod-up` for the production simulation with the containerised console,
then `make prod-smoke`. Helm: `helm lint deploy/helm/universal-data-collector`.

## Hard rules

- **Generated reference docs.** `docs/reference/` and `docs/it/reference/`
  are written by `scripts/sync-docs.mjs` from `server/openapi.ts`,
  `server/platform.ts`, `server/tenantStore.ts`, the roles seeded in
  `server/db.ts` and `.env.example`. Never edit them by hand. After changing
  any of those sources, run `npm run docs:sync` and commit the result; CI
  fails otherwise.
- **Versioned API.** Public endpoints live under `/api/v1` and return the
  uniform envelope defined in `server/openapi.ts` (`api_version`,
  `request_id`, `timestamp`, `tenant_id`, `success`, `data`, `meta`,
  `error`). The API version is `apiVersion` in `version.json`, separate
  from the app version.
- **Go and Rust contract.** The boundary is
  [docs/contract_go_rust.md](docs/contract_go_rust.md): `rust-engine` writes
  exactly one JSON `EngineReport` to stdout, structured logs only to stderr,
  exit code 0 for `SUCCESS` and `PARTIAL`, 1 for `FAILED`. A change to the
  job or report payload changes the Go types (`internal/runner/engine.go`),
  the Rust types (`src/schema.rs`), both contract versions and the document
  in English and Italian, in the same pull request. The engine stays free of
  network transport.
- **Migrations.** Add a new numbered file in `migrations/`; target tables
  follow [docs/adding_a_source.md](docs/adding_a_source.md) (`source_run_id`,
  `updated_at`, a unique key for the upsert). Mount the new file in the
  `postgres` service of `docker-compose.yml`. RLS policies live in
  `003_rls_security.sql`.
- **Domain-agnostic core.** No industry-specific tables or models in the
  code: datasets are defined in the dynamic Schema Registry.
- **Two languages.** User-facing text exists in English and Italian: UI
  strings in `src/i18n/translations.ts`, every page in `docs/` has its copy
  in `docs/it/` and its entry in both `nav` sections of `zensical.toml`,
  `README.md` has `README.it.md`.
- **No secrets or personal data** in commits: no `.env` files, databases,
  keys, or screenshots with real names or credentials.
- House style: no icons, emoji or decorative symbols in docs and code comments.

## Way of working

- Branch from `main` with a type prefix: `feat/`, `fix/`, `docs/`, `ci/`,
  `chore/`.
- Commits follow Conventional Commits with an optional scope, as in the
  history: `feat(ui): ...`, `docs: ...`, `ci: ...`.
- One concern per pull request against `main`. Before opening it, run the CI
  checks above that cover what you touched, plus the worker tests when
  `go-collector/` or `rust-engine/` changed. State in the description what
  you ran and what you could not run.
- Add or update tests in `tests/backend.test.ts` for new backend behaviour or
  security rules.

## Showcase image

Every public project keeps ONE main screenshot at a fixed path, used by the
profile README, the portfolio site and the LinkedIn carousels.

- **Path**: `docs/assets/showcase.png`. This path never changes. Do not move
  or rename the file when the docs are reorganised: other sites link to it.
- **To update it**, overwrite the same file. Never create `showcase-v2.png`
  or similar.
- **What it shows**: the product in use, at the moment that explains what it
  does (live data, a result, a dashboard). Not a logo, a banner or a diagram.
- **Format**: PNG, 16:10, 1920 × 1200 pixels, under 1 MB. English interface.
  The important part sits in the top-left area, which stays visible when the
  image is cropped.
- **Content**: realistic demo data only. No personal data, real customer
  names, credentials, tokens or internal hostnames.
- **README**: the first screenshot of the README is this same file, with a
  relative path (`docs/assets/showcase.png`).
- **No product screen yet** (a library, a CLI at an early stage): leave the
  file out. The portfolio shows the project without an image. Never add a
  placeholder.
- **Optional animation**: `docs/assets/showcase.gif`, 8 to 15 seconds,
  under 5 MB, the same moment as the screenshot, no idle cursor or loading
  screens. Used only in the README.

In this repository `npm run docs:media` writes `showcase.png` from the English
dashboard capture and fails if the file exceeds 1 MB.
