# SiftLake — Architettura di Sistema

## 1. Principi di Design

**SiftLake** unisce una Console Operativa & API Gateway unificata in Node.js/TypeScript con un confine rigoroso dual-binary ad alto throughput per carichi batch intensivi:

- **Console Operativa & API Gateway (`server.ts`, `server/app.ts`, `server/routes/`)**: gestisce la console React, la matrice RBAC interattiva, lo Schema Registry dinamico, il replay Quarantena, lo Scheduler Cron, il gateway REST `/api/v1` e gli adattatori live multi-protocollo. I tipi di dominio condivisi risiedono in un'unica sorgente in `shared/types/`.
- **Control Plane (`go-collector`)**: gestisce scheduling standalone (`cron`), lock distribuiti (`collector_locks`), trasporto di rete (`sftp`, `http_get`, `local_dir`), deduplicazione crittografica (`SHA-256`), archiviazione raw immutabile su **RustFS** (compatibile S3), registro esecuzioni (`collector_runs`) e aggiornamento verificato (`updater`).
- **Data Plane (`rust-engine`)**: zero dipendenze di rete. Legge file locali in streaming (`csv`, `json`, `jsonl`) a memoria limitata, normalizza i campi, valida ogni riga rispetto alle regole di schema, isola i record non validi in `quarantine_rows` senza interrompere il batch e committa i chunk deduplicati su PostgreSQL con `INSERT ... ON CONFLICT (...) DO UPDATE` transazionale.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/diagrams/siftlake-architecture-it-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../assets/diagrams/siftlake-architecture-it-light.svg" />
  <img alt="SiftLake Architettura End-to-End C4" src="../assets/diagrams/siftlake-architecture-it-light.svg" width="100%" />
</picture>

## 2. Sequenza Ciclo di Vita Esecuzione & Replay Quarantena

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

1. **Acquisizione Lock**: un lease atomico su `collector_locks` garantisce che trigger concorrenti sulla stessa `source_id` vengano saltati in modo sicuro.
2. **Trasporto & Hash in Streaming**: il connettore selezionato legge i byte in streaming calcolando `SHA-256` in un solo passaggio. I connettori HTTP rispettano `ETag` e `Last-Modified` (`304 Not Modified`).
3. **Gate di Idempotenza**: corrispondenze su run precedenti `SUCCESS` o `PARTIAL` per `(source_id, payload_sha256)` escono subito con `status = 'SKIPPED'`.
4. **Landing Zone Raw (RustFS/S3)**: i nuovi payload sono archiviati in `s3://<bucket>/raw/<source_id>/<YYYY-MM-DD>/<run_id>_<filename>` via API S3 path-style.
5. **Registrazione Ledger & Invocazione Motore**: viene inserito un record `RUNNING` in `collector_runs` prima di eseguire il motore contratti (in-process oppure `rust-engine --job-file <path>` via Contract v1.1).
6. **Commit Transazionale & Quarantena**: i record validi eseguono upsert idempotente mentre le righe invalide finiscono in `quarantine_rows` con codici errore esatti.
7. **Finalizzazione Ledger**: `collector_runs` aggiorna `finished_at`, contatori ed esito (`SUCCESS`, `PARTIAL`, `FAILED`), rilascia il lock ed emette webhook HMAC e notifiche SSE.

## 3. Struttura Modulare di Console e Gateway

- `shared/types/` — Sorgente unica dei tipi di dominio (`auth`, `sources`, `schedules`, `jobs`, `schemas`, `security`, `api`) importati sia da `server/` sia da `src/`.
- `server.ts` — Entrypoint leggero di avvio processo che espone la porta HTTP 3000, monta il middleware Vite o gli asset SPA in `dist/` e gestisce lo shutdown pulito (`SIGINT`/`SIGTERM`).
- `server/app.ts` — Factory Express `createApp()` che collega header di sicurezza, metriche HTTP, parsing JSON, rate limiting a tier su `/api/v1`, scheduler, router API e gestori JSON di 404 ed errori.
- `server/pipeline.ts` — Motore condiviso di esecuzione pipeline e job schedulati.
- `server/middleware/` & `server/http/` — Guard di autenticazione console/API pubblica, verifica CSRF, rate limiter, error handler JSON ed helper per le buste `/api/v1`.
- `server/routes/` — Router Express separati per dominio (`system`, `auth`, `admin`, `audit`, `webhooks`, `schedules`, `jobs`, `publicV1`, `connections`, `schemas`, `enterpriseSecurity`, `dashboard`, `sources`, `datasets`, `quarantine`).

## 4. Architettura Osservabilità

Tutti i componenti emettono log JSON uniformi su `stderr` con `timestamp`, `level`, `component`, `source_id`, `run_id` e `msg`.

- **Grafana Alloy** (`deploy/alloy/config.alloy`) raccoglie i log dei container tramite `discovery.docker` e `loki.source.docker`.
- **Disciplina sulla Cardinalità**: solo `env`, `service`, `component` e `level` normalizzato diventano label di stream Loki; i campi ad alta cardinalità (`run_id`, `source_id`, `error_code`) vengono allegati come structured metadata.
- **Grafana** esegue automaticamente il provisioning del datasource Loki (`deploy/grafana/provisioning/datasources/loki.yml`) e della dashboard operativa (`deploy/grafana/dashboards/collector_overview.json`) all'avvio.
