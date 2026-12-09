# ADR-0002: Schema Drizzle unico e RLS fail-closed con `collector_app`

- **Stato:** Accettata
- **Data:** 2026-12-08
- **Release:** SiftLake 5.0.0

## Contesto

In precedenza le tabelle erano dichiarate in cinque file SQL mantenuti a mano (`001_init.sql`..`005_v3_enterprise.sql`) più istruzioni `CREATE TABLE` inline in `server/db.ts`. Inoltre:
- `make migrate` applicava solo 2 dei 5 file di migrazione.
- Le tabelle di dominio dimostrative (`real_estate_assets`, `infrastructure_works`) erano cablate nello schema centrale della piattaforma.
- Le vecchie policy RLS usavano `COALESCE(current_setting('app.tenant_id', true), 'default')`: se il chiamante dimenticava il contesto del tenant, ripiegavano in silenzio sul tenant `'default'` invece di negare l'accesso.

## Decisione

1. **Schema Drizzle `pg-core` unico (`server/db/schema/`):**
   - Modellare le **30 tabelle centrali** in moduli di dominio coerenti (`identity.ts`, `sources.ts`, `schedules.ts`, `executions.ts`, `contracts.ts`, `security.ts`, `webhooks.ts`).
   - Isolare le **2 tabelle dimostrative facoltative** (`real_estate_assets`, `infrastructure_works`) in `server/db/schema/demo.ts`, applicate solo con `SEED_DEMO_TABLES=true` (default `true` in sviluppo e anteprima, `false` in produzione pulita).
   - Generare e tracciare le migrazioni in `migrations/`, applicate in modo atomico da `server/db/migrate.ts` sotto `pg_advisory_lock(hashtext('siftlake_migrations'))`.

2. **Row-Level Security fail-closed (`migrations/0001_rls_and_roles.sql`):**
   - Creare il ruolo senza bypass `collector_app` (`NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`).
   - Abilitare la Row-Level Security su tutte le 29 tabelle con dati per tenant, con policy per `collector_app` e predicati `USING` e `WITH CHECK` rigorosi (vedi più sotto la modifica del 2026-12-09 su `FORCE`):
     ```sql
     tenant_id = current_setting('app.tenant_id', true)
     ```
     Con `app.tenant_id` vuoto o non impostato le letture restituiscono zero righe e le scritture falliscono con SQLSTATE `42501`.
   - Limitare `audit_logs` a `SELECT, INSERT` per `collector_app` (sola aggiunta) e negare a `collector_app` l'accesso a `encryption_keys`.
   - Trigger PostgreSQL `BEFORE DELETE`/`BEFORE UPDATE` che impediscono di cancellare i ruoli di sistema o di togliere `roles:manage` / `users:manage` a `platform_admin`.

3. **Disciplina di repository e transazioni (`server/db/rls.ts`, `server/db/repositories/`):**
   - Tutte le operazioni dei tenant passano da `withTenantTx(db, tenantId, fn)` (`SET LOCAL ROLE collector_app` + `set_config('app.tenant_id', $1, true)`).
   - Le scritture della catena hash dell'audit sono serializzate per tenant con `pg_advisory_xact_lock(hashtext('audit:' || $1))`.

## Conseguenze

### Positive
- La divergenza tra modelli TypeScript di Drizzle, migrazioni SQL e tabelle reali è eliminata per costruzione.
- Fughe di dati tra tenant e clausole `WHERE tenant_id = ...` dimenticate vengono bloccate dal motore PostgreSQL e verificate automaticamente da `tests/db-rls.test.ts`, sia su PGlite sia su PostgreSQL 18.

### Compromessi e mitigazioni
- I flussi prima dell'autenticazione (login, ricerca della sessione dal cookie, verifica delle chiavi API) non conoscono ancora il `tenant_id`; passano da helper `withSystemTx` dedicati e verificati, che restituiscono solo il contesto minimo di identità e tenant prima di passare a `withTenantTx`.

## Modifica (2026-12-09): RLS abilitata, non forzata

La prima implementazione impostava anche `FORCE ROW LEVEL SECURITY`. Le policy riguardano solo `collector_app`, quindi FORCE lasciava il proprietario delle tabelle senza alcuna policy applicabile: ogni transazione di sistema (seed iniziale, login, verifica di sessioni e chiavi API, gestione delle chiavi) veniva negata. Un superutente scavalca comunque le RLS, ed è per questo che PGlite, l'immagine Docker predefinita e la CI non lo mostravano; con un proprietario non superutente, come su PostgreSQL gestito (Cloud SQL), la console non poteva partire.

`migrations/0003_rls_owner_bypass.sql` rimuove FORCE e `migrations/0002_app_role_membership.sql` concede al ruolo di login l'opzione `SET` su `collector_app`. Il traffico dei tenant non cambia: gira come `collector_app` (`NOBYPASSRLS`) con le stesse policy fail-closed. Il proprietario è usato solo dalle migrazioni e da `withSystemTx`. La CI esegue migrazioni e suite RLS con un proprietario non superutente, così la regressione non può tornare.
