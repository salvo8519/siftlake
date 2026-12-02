# Connettori, Parser & Job

SiftLake separa nettamente le **Sorgenti** (dove risiedono i dati e come vengono analizzati) dai **Job e Scheduler** (quando e con quale modalità vengono eseguite le pipeline di ingestion).

## Pipeline di Routing Ingestion

```mermaid
flowchart LR
    subgraph Protocols["7 Adattatori di Protocollo"]
        P1["sftp · ftp/ftps"]
        P2["http_get (ETag · mTLS)"]
        P3["s3_bucket · local_dir"]
        P4["sql_query · webhook_push"]
    end
    subgraph Formats["8 Parser Zero-Dipendenze Esterne"]
        F1["CSV · TXT · XLSX (OOXML)"]
        F2["JSON · JSONL · XML"]
        F3["ZIP (Guardia Zip-Slip) · PDF"]
    end
    Protocols --> Guard["Guardie Path / SSRF / SQL-RO / HMAC"]
    Guard --> Formats
    Formats --> Contract["Schema Registry & Motore Contratti"]
```

## Connettori

Ogni connettore viene configurato in modo dichiarativo in **Connessioni** e **Sorgenti** senza modificare il codice applicativo. Consulta la tabella auto-sincronizzata **[Connettori, Formati & Contratti](../reference/connectors-formats.md)** per l'elenco esatto derivato dal codice.

![SiftLake Sorgenti](../../assets/screenshots/it/01-sources.png)

Garanzie di sicurezza e affidabilità integrate nello strato connettori:

- **`http_get`**: rispetta gli header condizionali `ETag` / `Last-Modified` saltando i payload invariati (`304 Not Modified`), applica la protezione SSRF e allega certificati client mTLS quando configurati.
- **`sql_query`**: impone esclusivamente query `SELECT` / `WITH` in sola lettura su PostgreSQL o MySQL con supporto TLS/mTLS.
- **`sftp` & `ftp`**: valida i percorsi delle chiavi private contro path traversal e controlla gli header PEM/OpenSSH prima della connessione; supporta FTPS esplicito.
- **`local_dir`**: confinato strettamente nella directory di lavoro, bloccando dotfile (`.env`), directory interne (`data`, `server`, `src`, `node_modules`, `dist`) ed escape via symlink con `realpath`.
- **`webhook_push`**: riceve payload in ingresso su `POST /api/v1/ingest/:sourceId` con verifica firma HMAC-SHA256 timing-safe opzionale.

## Job di Estrazione & Motore Parser Multi-Formato

I payload vengono convertiti in record normalizzati su `csv`, `xlsx`, `json`, `jsonl`, `xml`, `txt`, `zip` e `pdf`.

![SiftLake Job di Estrazione](../../assets/screenshots/it/02-jobs.png)

- **Archivi (`zip`)**: supporta filtri `includeRegex` / `excludeRegex` (protetti da guardia ReDoS) e blocca attacchi Zip-Slip.
- **Modalità di Raccolta**: configura policy `INCREMENTAL` (deduplicata via SHA-256), `AGGREGATE` (scansione multi-file) o `LATEST` per ciascun job.

## Scheduler Cron & Monitor Esecuzioni

- **Scheduler Cron**: definisci espressioni cron standard a 5 campi e controlla le prossime esecuzioni live nella sezione **Scheduler**.

![SiftLake Scheduler Cron](../../assets/screenshots/it/03-scheduler.png)

- **Monitor Esecuzioni**: ispeziona il registro immutabile `collector_runs`, gli oggetti raw Bronze archiviati su RustFS/S3 e i log JSON strutturati nella sezione **Esecuzioni**.

![SiftLake Monitor Esecuzioni](../../assets/screenshots/it/04-executions.png)
