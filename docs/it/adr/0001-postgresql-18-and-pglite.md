# ADR-0001: Archiviazione unificata su PostgreSQL 18.7 e PGlite 0.5.17 integrato

- **Stato:** Accettata
- **Data:** 2026-12-08
- **Release:** SiftLake 5.0.0

## Contesto

Fino a SiftLake v4.0.0 la Console operativa Node.js salvava tutti i dati del control plane e dei tenant in `node:sqlite` (`collector_console.db`), mentre i manifest di deploy e i worker Go/Rust usavano PostgreSQL 16 (`migrations/001_init.sql`..`005_v3_enterprise.sql`). Questa divisione causava quattro problemi strutturali:

1. **Divergenza di dialetto e di schema:** le tabelle SQLite si erano allontanate dal DDL PostgreSQL (ad esempio run ID `TEXT` invece di `UUID`, booleani `INTEGER` invece di `BOOLEAN`, stringhe JSON invece di `JSONB`, `tenant_id` mancante su diverse tabelle).
2. **Stato di salute non veritiero:** `/api/v1/health` dichiarava in modo statico `postgresql-16-rls` mentre la console girava su SQLite.
3. **Row-Level Security non verificabile in locale:** SQLite non ha ruoli né policy RLS, quindi le regressioni sull'isolamento tra tenant non emergevano con `npm test`.
4. **Due meccanismi di backup:** i backup della console copiavano i file WAL di SQLite invece di produrre dump logici PostgreSQL standard.

## Decisione

Unificare SiftLake su **PostgreSQL 18.7** in ogni ambiente e rimuovere completamente `node:sqlite`:

- **Produzione, Docker e CI (`DATABASE_URL` impostata):** connessione con `node-postgres` (`pg.Pool`) e `drizzle-orm/node-postgres` a `postgres:18.7-alpine` (o a PostgreSQL 18 gestito, come Cloud SQL). Docker Compose monta `/var/lib/postgresql` secondo il layout dei container PostgreSQL 18.
- **Sviluppo locale e anteprima AI Studio senza dipendenze (`DATABASE_URL` non impostata):** avvio automatico su **PGlite `0.5.17`** integrato (`@electric-sql/pglite`, vero PostgreSQL 18.7 compilato in WASM) tramite `drizzle-orm/pglite`, con i dati in `PGLITE_DATA_DIR` (`./data/pglite` per default) o `memory://` nei test.
- **Un solo processo per volta su PGlite:** `server/db/client.ts` usa un file `.pglite.lock` con controllo del PID, così processi concorrenti non possono corrompere la cartella dati.
- **Backup logici PostgreSQL:** i backup cifrati `UDCBK2` usano `pg_dump` in modalità PostgreSQL e `pgDump` di `@electric-sql/pglite-tools` in modalità PGlite, con verifica automatica del ripristino su un'istanza PostgreSQL 18 temporanea.
- **`/api/v1/health` veritiero:** interroga `SELECT version()`, il driver attivo (`pglite` | `postgresql`), il numero di migrazioni applicate da `drizzle.__drizzle_migrations` e lo stato verificato delle RLS.

## Conseguenze

### Positive
- Lo stesso dialetto PostgreSQL 18, con `UUID`, `JSONB`, `TIMESTAMPTZ`, trigger e **vera Row-Level Security**, gira in ogni ambiente, compresi `npm test` e l'anteprima AI Studio, senza servizi esterni.
- Sparisce un'intera classe di bug del tipo "funziona su SQLite, si rompe su Postgres".
- Un solo comando di migrazione (`npm run db:migrate`) e una sola definizione dello schema per locale e produzione.

### Compromessi e mitigazioni
- **Memoria in modalità PGlite:** l'RSS misurato a regime è di circa 407 MB (circa 591 MB durante il primo `initdb`). I container senza `DATABASE_URL` devono avere almeno `1 GiB` di RAM, e i test devono chiamare `closeDbHandle()` negli hook `after()` per liberare la memoria WASM.
- **Aggiornamento da istanze v4.x su SQLite:** SiftLake 5.0.0 parte da una baseline PostgreSQL 18 pulita; le installazioni v4.x migrano esportando dataset e schemi tramite API oppure ripartendo da zero su PostgreSQL 18 (descritto in `CHANGELOG.md`).
