<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/siftlake-logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="public/brand/siftlake-logo-light.svg" />
    <img alt="SiftLake" src="public/brand/siftlake-logo-light.svg" height="56" />
  </picture>
</p>

<p align="center">
  <img alt="Versione" src="https://img.shields.io/badge/version-5.0.0-1d4ed8?style=flat-square" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-Node%2022%20%2B%20React%2019-2563eb?style=flat-square" />
  <img alt="Go & Rust" src="https://img.shields.io/badge/Workers-Go%201.23%20%2B%20Rust-0f172a?style=flat-square" />
  <img alt="OpenAPI" src="https://img.shields.io/badge/API-OpenAPI%203.1%20%2B%20Scalar-0284c7?style=flat-square" />
  <img alt="Storage" src="https://img.shields.io/badge/Storage-PostgreSQL%2018%20%7C%20PGlite%20%7C%20RLS%20%7C%20S3-059669?style=flat-square" />
  <img alt="Licenza" src="https://img.shields.io/badge/license-MIT-475569?style=flat-square" />
</p>

<p align="center">
  <a href="README.md">English</a> &nbsp;·&nbsp; <strong>Italiano</strong> &nbsp;·&nbsp; <a href="CHANGELOG.md">Changelog (v5.0.0)</a> &nbsp;·&nbsp; <a href="https://salvo8519.github.io/siftlake/">Portale Documentazione</a>
</p>

**SiftLake** è una piattaforma **config-driven e schema-agnostic** di **data ingestion, validazione contratti dati e governance operativa**. I flussi upstream provenienti da qualsiasi protocollo o formato vengono **setacciati** attraverso Contratti Dati deterministici, gate di idempotenza e workflow di Quarantena prima di atterrare in dataset validati esposti tramite REST API versionate (`/api/v1`).

> **Tesi architetturale chiave**: le pipeline di ingestion falliscono in produzione non perché il parsing di un CSV sia difficile, ma a causa di **schema drift silenzioso**, **corruzione parziale dei batch**, **consegne duplicate**, **credenziali non governate** e **accoppiamento rigido tra codice di ingestion e tabelle di dominio**. SiftLake elimina queste classi di errore con un unico control plane dichiarativo e zero modelli di dominio hardcoded.

---

## Console Operativa Principale

<p align="center">
  <img src="docs/assets/showcase.png" alt="SiftLake Dashboard Operativa — stato sorgenti in tempo reale, andamento esecuzioni, metriche quarantena e flusso audit" width="100%" />
</p>

---

## Quadro Esecutivo & Tecnico

| Dimensione | Implementazione in SiftLake |
| :--- | :--- |
| **Superficie di Ingestion** | **7 connettori reali di protocollo** (`sftp`, `ftp`/`ftps`, `http_get`, `s3_bucket`, `sql_query`, `local_dir`, `webhook_push`) · **8 formati file** (`csv`, `xlsx`, `json`, `jsonl`, `xml`, `txt`, `zip`, `pdf`) |
| **Contratti Dati** | **Schema Registry dinamico** a runtime · campi tipizzati · trasformazioni colonne (`eu_date`, `eu_decimal`, regex, enum) · regole cross-field · policy di drift (`STRICT`, `IGNORE_EXTRA`, `FLEX`) · Quality Gate · diff di schema & backfill controllati |
| **Throughput Misurato** | **108.143 righe/sec** · 100.000 righe validate in **925 ms** · latenza chunk p50 **14,3 ms** (p95 **31,5 ms**) · **43,9 MB** heap JS di picco (`npm run benchmark`) |
| **Affidabilità dei Dati** | Deduplicazione payload `SHA-256` · lock atomici per sorgente · archivio raw immutabile (**RustFS / S3**) · **Quarantena** a livello di riga con rettifica inline e replay (le righe valide del batch non vengono mai bloccate) |
| **Sicurezza & Governance** | **Matrice RBAC** interattiva (protetta da trigger DB) · API Key a tier · `scrypt` + `AES-256-GCM` + rotazione KMS zero-downtime · mTLS · OIDC (PKCE/JWKS) · audit log a catena hash SHA-256 · backup cifrati (`UDCBK2`) |
| **Scale-Out Poliglotta** | Console & API Gateway unificati **Node.js 22 / TypeScript** (Drizzle + **PostgreSQL 18.7 / PGlite**) + **Go 1.23 Collector** (`sqlc`) & **Rust Streaming Engine** (`sqlx`, `Contract v1.1`) + coda **NATS JetStream** + **Docker / Helm** |
| **Verifica Automatizzata** | **40 test backend/sicurezza/RLS** + **9 suite golden di caratterizzazione API** + **10 test E2E live su tutti i canali** + **suite container reali PostgreSQL 18 / NATS** + **Playwright E2E** + **Biome** + **Docs-as-Code bilingue in CI** (`Zensical`) |

---

## Simulazione Live Esecuzione Job

Cattura reale end-to-end di un job di estrazione in esecuzione su SiftLake: **Avvio job live → Registro esecuzioni e archivio raw RustFS → Dataset Silver validati → Coda anomalie in Quarantena → Dashboard Operativa aggiornata**. *(Versione video MP4 HD disponibile nel [Portale Documentazione Zensical](docs/it/index.md)).*

<p align="center">
  <img src="docs/assets/demo/siftlake-job-demo-it.gif" alt="SiftLake simulazione live esecuzione job — avvio estrazione, esecuzioni, dataset validati, quarantena e dashboard aggiornata" width="100%" />
</p>

---

## Architettura di Sistema & Flusso Dati

SiftLake applica una separazione rigorosa tra il **Data Plane ad alto throughput** (`Archivio Raw Immutabile Bronze → Motore Contratti a 3 Livelli & Quality Gate → Dataset Silver & Quarantena`) e il **Control, Governance & Observability Plane** (`Console, RBAC, REST API v1, KMS/OIDC, Audit SHA-256`). Sorgente C4 modificabile: [`siftlake-architecture-it.excalidraw`](docs/assets/diagrams/siftlake-architecture-it.excalidraw).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/diagrams/siftlake-architecture-it-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/diagrams/siftlake-architecture-it-light.svg" />
    <img alt="SiftLake Architettura di Sistema C4 — Data Plane vs Control & Governance Plane" src="docs/assets/diagrams/siftlake-architecture-it-light.svg" width="100%" />
  </picture>
</p>

### Contratti Dati a 3 Livelli, Policy di Drift & Replay Quarantena

Ogni riga acquisita attraversa in sequenza **Livello 1 (Campi & Tipi)**, **Livello 2 (Drift Policy)** e **Livello 3 (Regole Cross-Field & Deduplicazione)** prima della valutazione di batch al **Quality Gate**. Qualsiasi riga non conforme viene instradata nella **Quarantena a livello di riga** senza interrompere le righe valide; gli operatori possono correggerla inline e rigiocarla deterministicamente nello stesso motore di contratti.

```mermaid
flowchart LR
    subgraph ONBOARD["Onboarding Schema"]
        direction TB
        SAMPLE(["File di Esempio"]) --> DISCOVER["Auto-Discovery Schema<br/>Inferenza tipi &amp; PK"]
        DISCOVER --> REG[("Schema Registry<br/>Contratti Versionati")]
    end

    subgraph PIPE["Pipeline Deterministica Validazione Righe"]
        direction LR
        RAW[("Payload Raw<br/>Bronze")] -->|"8 formati"| MAP["Mapping Colonne<br/>trim · eu_date · eu_decimal"]
        MAP --> L1["L1 · Campi &amp; Tipi<br/>required · regex · range · enum"]
        L1 -->|"valida"| L2["L2 · Drift Policy<br/>STRICT · IGNORE_EXTRA · FLEX"]
        L2 -->|"valida"| L3["L3 · Cross-Field &amp; Dedup<br/>gte/lte/eq · last/first_wins"]
        L3 -->|"metriche"| QG{"Quality Gate<br/>maxQ% &amp; minRows"}
    end

    REG -.->|"contratto attivo"| L1

    QG -->|"Pass"| SILVER[("Archivio Silver Validato<br/>Upsert PK Idempotente")]
    QG -.->|"Fail"| ALERT["Alert &amp; Blocco Gate<br/>Webhook HMAC · SSE"]

    subgraph REMED["Quarantena Zero-Perdite &amp; Ciclo di Replay"]
        direction LR
        ERR(("Bus<br/>Errori")) --> QDB[("Quarantena per Riga<br/>raw_json + error_code")]
        QDB --> REPAIR["Rettifica JSON Inline<br/>Console Operativa"]
    end

    L1 -->|"errore campo"| ERR
    L2 -->|"errore drift"| ERR
    L3 -->|"regola / dup"| ERR
    REPAIR -.->|"Riprocessa (Replay)"| L1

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

### Sequenza End-to-End: Esecuzione Job, Rimedio Quarantena & Audit SHA-256

```mermaid
sequenceDiagram
    autonumber
    actor Op as Scheduler / Operatore
    participant Gate as Gate Lock & SHA-256
    participant Src as Sorgente Upstream
    participant Bronze as Archivio Bronze S3/RustFS
    participant Engine as Motore Contratti 3-Livelli
    participant Store as DB Silver & Quarantena
    participant Audit as Audit SHA-256 & Alert

    Op->>Gate: Avvia job (Cron / Manuale / Webhook)
    Gate->>Gate: Acquisisce lock atomico (collector_locks)
    Gate->>Src: Scarica payload (SFTP / HTTP ETag / S3 / SQL)
    Src-->>Gate: Streaming byte + hash SHA-256 in un passaggio

    alt Payload SHA-256 già committato
        Gate->>Audit: Registra esito SKIPPED e rilascia il lock
    else Nuovo payload
        Gate->>Bronze: Archivia oggetto raw immutabile (raw/<src>/<data>/<run>)
        Gate->>Audit: Inserisce record RUNNING in collector_runs
        Gate->>Engine: Parsing formato & validazione L1 Campi -> L2 Drift -> L3 Cross-Field
        Engine->>Engine: Valuta Quality Gate (maxQuarantinePct & minRows)
        Engine->>Store: Commit righe valide (upsert PK) + isolamento anomalie (Quarantena)
        Engine-->>Audit: Finalizza contatori (SUCCESS / PARTIAL / FAILED) e rilascia lock
        Audit-->>Op: Invia aggiornamento SSE & webhook HMAC-SHA256 (se PARTIAL/FAILED)
    end

    rect rgba(245, 158, 11, 0.12)
        Note over Op,Audit: Rettifica Inline Quarantena & Replay Deterministico
        Op->>Store: Modifica raw_record_json in Console e clicca Riprocessa
        Store->>Engine: Riesegue la singola riga sul contratto attivo L1-L3
        Engine->>Store: Promuove il record nel Dataset Silver e marca RESOLVED
        Store->>Audit: Accoda voce hash-chained in audit_logs (verificabile SHA-256)
    end
```

### Scelte Architetturali & Trade-Off Ingegneristici

| Decisione di Design | Motivazione |
| :--- | :--- |
| **PGlite (PG 18.7) embedded in locale, PostgreSQL 18.7 + RLS fail-closed in produzione** | Gli sviluppatori avviano l'intera piattaforma in `< 10s` senza demoni esterni tramite **PGlite 0.5.17** (vero PostgreSQL 18.7 in WASM), mentre in produzione si scala su **PostgreSQL 18.7** condividendo lo stesso schema Drizzle (`server/db/schema.ts`) e Row-Level Security fail-closed con ruolo `collector_app` (`migrations/0000_baseline.sql`, `migrations/0001_rls_and_roles.sql`). Vedi [ADR-0001](docs/adr/0001-postgresql-18-and-pglite.md) e [ADR-0002](docs/adr/0002-drizzle-single-schema-and-rls.md). |
| **Schema Registry Dinamico al posto di tabelle di dominio hardcoded** | Aggiungere un nuovo dataset non richiede deploy di codice né migrazioni manuali: si definisce o inferisce lo schema, si impostano drift policy e mapping e lo si interroga subito via `/api/v1/datasets/:id/records`. |
| **Quarantena a livello di riga invece di ETL "fail-whole-batch"** | File upstream sporchi non corrompono mai silenziosamente i dati a valle e non bloccano le righe pulite; gli operatori correggono le anomalie inline e le riprocessano sullo stesso motore di contratti. |
| **Contratto dual-binary Go/Rust (`Contract v1.1`)** | Carichi batch elevati delegano trasporto di rete (`go-collector` con `sqlc`) e validazione streaming a memoria limitata (`rust-engine` con `sqlx` async) tramite un contratto JSON rigoroso su `stdin`/`stdout` con propagazione `tenant_id` per RLS ([`docs/it/contract_go_rust.md`](docs/it/contract_go_rust.md), [ADR-0003](docs/adr/0003-go-rust-contract-v1-1-and-sqlc-sqlx.md)). |
| **Documentazione Zensical derivata dal codice (`npm run docs:sync`)** | Endpoint OpenAPI, matrice RBAC, tier API, connettori, formati, drift policy e variabili `.env.example` vengono generati automaticamente dal sorgente TypeScript in EN e IT e verificati in CI (`--check`) a zero drift. |

---

## Tour Visivo della Piattaforma (12 Moduli)

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/it/01-sources.png" alt="Sorgenti Multi-Protocollo" width="100%" />
      <p><strong>1. Sorgenti Multi-Protocollo</strong><br />Configura feed SFTP, FTP/FTPS, HTTP GET (ETag/mTLS), S3, SQL, directory locale e webhook in ingresso con anteprima di staging.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/it/02-jobs.png" alt="Job di Estrazione" width="100%" />
      <p><strong>2. Job di Estrazione</strong><br />Blueprint di raccolta disaccoppiati con modalità <code>INCREMENTAL</code>, <code>AGGREGATE</code> e <code>LATEST</code>, filtri regex sui file e policy di retry.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/it/03-scheduler.png" alt="Scheduler Cron" width="100%" />
      <p><strong>3. Scheduler Cron</strong><br />Motore di orchestrazione cron a 5 campi integrato con timeline live delle prossime esecuzioni e controlli pausa/riprendi.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/it/04-executions.png" alt="Monitor Esecuzioni & Archivio S3" width="100%" />
      <p><strong>4. Esecuzioni &amp; Archivio Raw S3</strong><br />Registro immutabile <code>collector_runs</code>, esiti di deduplicazione SHA-256, oggetti Bronze su RustFS/S3 e log JSON strutturati.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/it/05-schemas.png" alt="Schema Registry Dinamico" width="100%" />
      <p><strong>5. Schema Registry Dinamico</strong><br />Contratti dataset a runtime con campi tipizzati, regole cross-field, drift policy (<code>STRICT</code>, <code>IGNORE_EXTRA</code>, <code>FLEX</code>), Quality Gate e diff.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/it/06-datasets.png" alt="Dataset Silver Validati" width="100%" />
      <p><strong>6. Dataset Silver Validati</strong><br />Esplora, filtra, cerca ed esporta record validati da contratto indicizzati per chiave primaria composita ed esposti su <code>/api/v1/datasets</code>.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/it/07-quarantine.png" alt="Quarantena & Rettifica Inline" width="100%" />
      <p><strong>7. Quarantena &amp; Replay Inline</strong><br />Isolamento errori a livello di campo (<code>MISSING_*</code>, <code>RANGE_*</code>, <code>INVALID_*</code>) con modifica JSON inline e riprocessamento deterministico.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/it/08-connections.png" alt="Connessioni & Webhook Alert" width="100%" />
      <p><strong>8. Connessioni &amp; Webhook Alert</strong><br />Credenziali cifrate <code>AES-256-GCM</code>, diagnostica di protocollo live su tutti i connettori e webhook in uscita firmati HMAC-SHA256.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/it/09-api-management.png" alt="API Management & OpenAPI 3.1" width="100%" />
      <p><strong>9. API Management &amp; OpenAPI 3.1</strong><br />Credenziali <code>X-API-Key</code> con scope, rate-limit a tier (60 / 300 / 1.200 req/min), quote giornaliere, rotazione e documentazione Scalar interattiva.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/it/10-rbac-matrix.png" alt="Matrice RBAC Interattiva" width="100%" />
      <p><strong>10. Matrice RBAC Interattiva</strong><br />Governance ruoli-permessi con supporto a ruoli personalizzati e trigger DB che proteggono i ruoli di sistema da eliminazione o lockout.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/it/11-enterprise-security.png" alt="Sicurezza Enterprise & KMS" width="100%" />
      <p><strong>11. Sicurezza Enterprise &amp; KMS</strong><br />Rotazione master key zero-downtime, integrazione HashiCorp Vault / AWS / GCP KMS, SSO OIDC, X.509 mTLS, NATS JetStream e backup cifrati.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/it/12-audit-log.png" alt="Audit Log Hash-Chained" width="100%" />
      <p><strong>12. Audit Log a Catena Hash</strong><br />Traccia cronologica anti-manomissione con verifica crittografica SHA-256 in un clic ed esportazione CSV/JSON per compliance.</p>
    </td>
  </tr>
</table>

---

## Performance Streaming Misurate

Benchmark riproducibile eseguito con `npm run benchmark` (`100.000` righe sintetiche con trasformazioni date/decimali europee, validazione enum/range e 1% anomalie iniettate su `50 × 2.000` chunk streaming):

| Metrica | Risultato Misurato |
| :--- | ---: |
| **Totale Righe Processate** | `100.000` (`99.000` valide · `1.000` in quarantena) |
| **Tempo Totale (Wall Time)** | `924,7 ms` |
| **Throughput Sostenuto** | `108.143 righe/sec` |
| **Latenza Validazione Chunk (p50 / p95)** | `14,34 ms` / `31,51 ms` |
| **Heap di Picco / RSS di Picco** | `43,9 MB` / `162,9 MB` (memoria streaming limitata) |

---

## Architettura Sicurezza & Governance

| Livello | Controlli Implementati |
| :--- | :--- |
| **Autenticazione & Sessioni** | Hashing password `scrypt` · cookie di sessione firmati HMAC (`HttpOnly; SameSite; Secure` in prod) · revoca multi-sessione · **OIDC/SSO (PKCE + JWKS)** opzionale |
| **Autorizzazione (RBAC)** | Matrice Ruoli-Permessi interattiva (`platform_admin`, `user_admin`, `operator`, `viewer` + ruoli custom) · trigger PostgreSQL 18.7 contro eliminazione ruoli di sistema o lockout admin + RLS `collector_app` fail-closed |
| **Sicurezza API Gateway** | API Key con scope salvate come hash SHA-256 (`udc_live_*`) · rate-limit a finestra scorrevole (`starter` 60/m, `pro` 300/m, `enterprise` 1.200/m) · quote giornaliere · envelope errori `/api/v1` uniforme |
| **Segreti & Crittografia** | Cifratura at-rest `AES-256-GCM` per credenziali connettori e segreti webhook · rotazione chiavi zero-downtime · **HashiCorp Vault Transit / AWS KMS / GCP KMS** opzionale · certificati client mTLS (`http_get`, `sql_query`) |
| **Hardening Connettori** | Protezione SSRF su HTTP/webhook · blocco Zip-Slip · guardia ReDoS su regex · parser guard SQL in sola lettura · confinamento directory workspace symlink-aware per `local_dir` · validazione chiavi PEM/OpenSSH per SFTP |
| **Auditabilità & Recovery** | **Audit log a catena hash SHA-256** anti-manomissione verificabile su richiesta · backup logici PostgreSQL cifrati `AES-256-GCM` (`UDCBK2`) con verifica automatica di ripristino su PGlite effimero |

Consulta [`SECURITY.md`](SECURITY.md) per la checklist completa di hardening in produzione e la policy di segnalazione vulnerabilità.

---

## Avvio Rapido (In Meno di 2 Minuti)

### Prerequisiti
- **Node.js 22+** (esegue **PGlite 0.5.17 / PostgreSQL 18.7** integrato senza configurazione)
- **Bun 1.2+** oppure **npm**

### 1. Clona, Installa e Avvia in Locale

```bash
git clone https://github.com/salvo8519/siftlake.git
cd siftlake
bun install          # oppure: npm install
cp .env.example .env # i default funzionano subito con PGlite PG 18.7 integrato
npm run dev          # oppure: make dev
```

### 2. Apri la Console & le API

| Interfaccia | URL Locale |
| :--- | :--- |
| **Console Operativa SiftLake** | `http://localhost:3000` |
| **Riferimento Interattivo Scalar (OpenAPI 3.1)** | `http://localhost:3000/api/docs` |
| **Specifica OpenAPI 3.1 JSON** | `http://localhost:3000/api/v1/openapi.json` |
| **Metriche Prometheus** | `http://localhost:3000/metrics` |

---

## Deploy in Produzione (Docker Compose & Kubernetes Helm)

### Stack Produzione Docker Compose (PostgreSQL 18.7 + RustFS + Grafana Alloy + Loki)

```bash
# Imposta in .env segreti casuali ad alta entropia (32+ byte):
# NODE_ENV=production
# COLLECTOR_ENCRYPTION_KEY=...
# COLLECTOR_SESSION_SECRET=...
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

### Validazione Helm Chart Kubernetes

```bash
helm lint deploy/helm/universal-data-collector
helm template siftlake deploy/helm/universal-data-collector > rendered.yaml
```

---

## Qualità, Test & Documentazione Auto-Sincronizzata

```bash
# Lint/format Biome, controllo tipi TypeScript strict e bundle produzione
npm run check
npm run lint
npm run build

# 40 test unitari, sicurezza e RLS fail-closed (crittografia, RBAC, SSRF, parser, contratti, backup, RLS)
npm test

# 9 suite golden di caratterizzazione API
npm run test:characterization

# 10 test E2E live su tutti i canali operativi (richiede server attivo su :3000)
npm run test:channels

# Benchmark streaming riproducibile su 100.000 righe
npm run benchmark

# Verifica sincronizzazione documentazione bilingue EN + IT (attiva anche in CI)
npm run docs:sync -- --check

# Rigenera diagrammi C4 (EN+IT) o asset visuali/video demo (EN+IT)
npm run docs:diagrams
npm run docs:media

# Interfaccia canonica Makefile
make dev | make prod | make stop | make migrate | make db-reset | make test
```

### Portale Documentazione (Zensical)

La documentazione completa (Inglese + Italiano) è costruita con **Zensical** (`zensical.toml`) con sezioni Reference auto-generate direttamente dal sorgente TypeScript:

| Guida (Italiano) | Guida (English) |
| :--- | :--- |
| [Panoramica & Video Demo HD](docs/it/index.md) | [Overview & HD Video Demo](docs/index.md) |
| [Avvio Rapido](docs/it/getting-started/quickstart.md) | [Quick Start](docs/getting-started/quickstart.md) |
| [Deploy in Produzione](docs/it/getting-started/deployment.md) | [Production Deployment](docs/getting-started/deployment.md) |
| [Connettori, Parser & Job](docs/it/guide/connectors-and-jobs.md) | [Connectors, Parsers & Jobs](docs/guide/connectors-and-jobs.md) |
| [Schemi, Contratti & Quarantena](docs/it/guide/schemas-and-quarantine.md) | [Schemas, Contracts & Quarantine](docs/guide/schemas-and-quarantine.md) |
| [RBAC, API Key & Sicurezza](docs/it/guide/rbac-and-security.md) | [RBAC, API Keys & Security](docs/guide/rbac-and-security.md) |
| [Architettura di Sistema](docs/it/architecture.md) | [System Architecture](docs/architecture.md) |
| [Contratto Go ↔ Rust v1.1](docs/it/contract_go_rust.md) | [Go ↔ Rust Contract v1.1](docs/contract_go_rust.md) |
| [Decisioni Architetturali (ADR 0001–0003)](docs/adr/0001-postgresql-18-and-pglite.md) | [Architecture Decisions (ADR 0001–0003)](docs/adr/0001-postgresql-18-and-pglite.md) |
| [Reference Auto-Sincronizzati (API, RBAC, Connettori, Env)](docs/it/reference/api-endpoints.md) | [Auto-Synced Reference (API, RBAC, Connectors, Env)](docs/reference/api-endpoints.md) |

---

## Contributi & Licenza

- **Changelog & Invarianti**: consulta [`CHANGELOG.md`](CHANGELOG.md) e [`AGENTS.md`](AGENTS.md).
- **Contributi**: consulta [`CONTRIBUTING.md`](CONTRIBUTING.md) per standard di codice, workflow test e convenzioni PR.
- **Sicurezza**: consulta [`SECURITY.md`](SECURITY.md) per hardening di produzione e segnalazione vulnerabilità.
- **Licenza**: rilasciato sotto licenza [MIT](LICENSE).
