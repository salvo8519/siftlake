# Aggiungere una Nuova Sorgente Dati (Modalità Worker YAML)

Nella **Console SiftLake** puoi creare sorgenti e schemi dinamici direttamente dall'interfaccia grafica senza scrivere SQL o YAML.

Quando invece utilizzi i worker standalone **Go Collector + Rust Engine** (`config/sources.yaml`), aggiungere un nuovo feed richiede solo la DDL SQL (se punti a una nuova tabella) e una voce YAML — senza alcuna modifica al codice Go o Rust.

## Passo 1: Assicurati che la Tabella di Destinazione Esista

Ogni tabella target deve includere:
- `tenant_id TEXT NOT NULL REFERENCES tenants(id)`: i worker scrivono con il ruolo `collector_app` e il tenant del job, quindi la tabella richiede la colonna del tenant, un `GRANT` a `collector_app` e una policy `tenant_isolation` (RLS abilitata, non forzata). Riprendi lo schema da `migrations/demo/0001_demo_domain_tables.sql`.
- Una chiave primaria o vincolo unique corrispondente a `target.conflict_columns`, che inizi con `tenant_id`.
- `source_run_id UUID NOT NULL REFERENCES collector_runs(run_id)` per garantire il lineage verso `collector_runs` e RustFS.
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`.

Dichiara la tabella in un modulo dello schema in `server/db/schema/` ed esegui `npm run db:generate`; per il grant e la policy aggiungi una migrazione personalizzata con `npx drizzle-kit generate --custom --name=<nome>`. Rivedi l'SQL generato, poi applicalo con `npm run db:migrate`. Non scrivere né rinumerare a mano i file in `migrations/`.

## Passo 2: Dichiara la Sorgente in `config/sources.yaml`

1. Scegli un `id` univoco (`snake_case`) e una schedulazione cron `schedule`.
2. Seleziona `connector` (`sftp`, `http_get` o `local_dir`) e `format` (`csv`, `json` o `jsonl`).
3. Configura le credenziali tramite placeholder `${ENV_VAR}` anziché valori in chiaro.
4. Definisci `target.table`, `target.conflict_columns` e `target.update_columns`.
5. Definisci `schema.required_columns`, `schema.column_mapping` e `schema.rules` (`string`, `decimal`, `integer`, `date`, `timestamp`, `boolean`).

## Passo 3: Valida con una Singola Esecuzione

```bash
SOURCE=my_new_source make run-once
```

Ispeziona `collector_runs` e `quarantine_rows` su PostgreSQL e verifica l'oggetto raw archiviato su RustFS in `raw/my_new_source/<YYYY-MM-DD>/`.
