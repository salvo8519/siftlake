# SiftLake

> [English](../index.md) · **Italiano**

**SiftLake** è una piattaforma config-driven e schema-agnostic di **data ingestion, validazione contratti dati e governance operativa**. I flussi upstream provenienti da qualsiasi protocollo o formato vengono **setacciati** attraverso Contratti Dati deterministici, gate di idempotenza e workflow di Quarantena prima di atterrare in dataset validati esposti tramite REST API versionate (`/api/v1`).

![SiftLake Dashboard Operativa](../assets/screenshots/it/00-dashboard-hero.png)

## Sintesi Esecutiva

| Dimensione | Capacità |
| :--- | :--- |
| **Superficie di Ingestion** | **7 connettori di protocollo** (`sftp`, `ftp`, `http_get`, `s3_bucket`, `sql_query`, `local_dir`, `webhook_push`) · **8 formati** (`csv`, `xlsx`, `json`, `jsonl`, `xml`, `txt`, `zip`, `pdf`) |
| **Contratti Dati** | Schema Registry dinamico, campi tipizzati, trasformazioni colonne, regole cross-field, drift policy (`STRICT`, `IGNORE_EXTRA`, `FLEX`), Quality Gate, diff di schema & backfill controllati |
| **Throughput Misurato** | **108.143 righe/sec** · `100.000` righe in `925 ms` · p50 `14,3 ms` / p95 `31,5 ms` · `43,9 MB` heap di picco (`npm run benchmark`) |
| **Sicurezza & Governance** | Matrice RBAC interattiva, API Key a tier, `AES-256-GCM` + rotazione KMS zero-downtime, mTLS, OIDC (PKCE/JWKS), audit log a catena hash SHA-256, backup cifrati (`UDCBK2`) |
| **Docs-as-Code Bilingue** | Ogni pagina in **Reference (Auto-Sincronizzati)** è generata automaticamente dal sorgente TypeScript tramite `npm run docs:sync` e verificata in CI |

## Demo Live Esecuzione Job (HD)

Osserva un'esecuzione completa end-to-end su SiftLake: avvio di un job di estrazione, ispezione del registro esecuzioni immutabile e dell'archivio raw RustFS, consultazione dei dataset Silver validati, analisi delle anomalie in Quarantena e ritorno alla Dashboard Operativa aggiornata.

<video controls autoplay muted loop playsinline width="100%" poster="../assets/screenshots/it/00-dashboard-hero.png" style="border-radius: 10px; border: 1px solid rgba(148,163,184,0.25);">
  <source src="../assets/demo/siftlake-job-demo-it.mp4" type="video/mp4" />
  <img src="../assets/demo/siftlake-job-demo-it.gif" alt="SiftLake Simulazione Live Esecuzione Job" />
</video>

## Architettura End-to-End (C4)

Sorgente Excalidraw modificabile: [`siftlake-architecture-it.excalidraw`](../assets/diagrams/siftlake-architecture-it.excalidraw).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/diagrams/siftlake-architecture-it-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../assets/diagrams/siftlake-architecture-it-light.svg" />
  <img alt="SiftLake Architettura End-to-End C4" src="../assets/diagrams/siftlake-architecture-it-light.svg" width="100%" />
</picture>

## Da Dove Iniziare

1. **[Avvio Rapido](getting-started/quickstart.md)** — avvia SiftLake in locale in meno di 2 minuti senza demoni esterni tramite **PGlite (PostgreSQL 18.7)** integrato.
2. **[Connettori, Parser & Job](guide/connectors-and-jobs.md)** & **[Schemi, Contratti & Quarantena](guide/schemas-and-quarantine.md)** — configura sorgenti, contratti dati e ciclo di replay in quarantena.
3. **[Deploy in Produzione](getting-started/deployment.md)** & **[RBAC, API Key & Sicurezza](guide/rbac-and-security.md)** — Docker Compose, Kubernetes Helm, PostgreSQL 18.7 con RLS fail-closed, KMS, mTLS e OIDC.
4. **[Architettura di Sistema](architecture.md)** & **[ADR](../adr/0001-postgresql-18-and-pglite.md)** — separazione Data Plane / Control Plane, Go Collector (`sqlc`) & Rust Engine (`sqlx`, `Contract v1.1`) e stack di osservabilità.
