# Deploy in Produzione

SiftLake supporta il deploy tramite **Docker Compose** (singolo nodo o piccolo cluster) e **Kubernetes con Helm** (`deploy/helm/`).

## 1. Segreti Obbligatori in Produzione

Prima di avviare con `NODE_ENV=production`, configura valori casuali ad alta entropia (almeno 32 byte) nel file `.env` o nel tuo secret manager:

```bash
NODE_ENV="production"
COLLECTOR_ENCRYPTION_KEY="<32+ byte casuali>"
COLLECTOR_SESSION_SECRET="<32+ byte casuali>"
COLLECTOR_ADMIN_EMAIL="admin@example.com"
COLLECTOR_ADMIN_PASSWORD="<password-iniziale-robusta>"
```

Consulta la guida auto-sincronizzata **[Variabili d'Ambiente](../reference/environment.md)** per tutte le opzioni di PostgreSQL, RustFS, OIDC/SSO, NATS JetStream e KMS esterni (Vault / AWS KMS / GCP KMS).

## 2. Stack Docker Compose

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

Lo stack Compose di produzione orchestra:

- **SiftLake Console & API Gateway** (Node.js 22)
- **PostgreSQL 18.7** (`postgres:18.7-alpine`) con migrazioni Drizzle e Row-Level Security fail-closed (tutti i file in `migrations/`, applicati in ordine da `npm run db:migrate`)
- **RustFS** object storage compatibile S3 per l'archivio raw immutabile Bronze
- **Grafana Alloy + Loki + Grafana** per osservabilità strutturata

## 3. PostgreSQL gestito (Cloud SQL e simili)

I servizi gestiti non forniscono un superutente. SiftLake supporta questa configurazione:

- Collegati con un ruolo di login proprietario del database e con `CREATEROLE`. `npm run db:migrate` crea `collector_app` e concede al ruolo di login il permesso di passare a quel ruolo (solo l'opzione `SET`, senza ereditarne i privilegi).
- Le richieste dei tenant girano sempre come `collector_app`, quindi la Row-Level Security si applica a loro. Le migrazioni e le operazioni di sistema (bootstrap, login, verifica delle chiavi API, gestione delle chiavi) girano come proprietario, che le RLS non limitano.
- Se un altro database sullo stesso server ha già creato `collector_app` con un proprietario diverso, la migrazione si ferma indicando il `GRANT` esatto da eseguire come amministratore del server; poi rilancia `npm run db:migrate`.

La CI esegue migrazioni e suite RLS con un proprietario non superutente a ogni pull request.

## 4. Kubernetes (Helm)

Valida e genera i manifest prima del rilascio:

```bash
helm lint deploy/helm/universal-data-collector
helm template siftlake deploy/helm/universal-data-collector > rendered.yaml
```

## 5. Checklist di Hardening Produzione

1. Esponi SiftLake dietro un reverse proxy con terminazione TLS (Nginx, Traefik, Envoy o Cloud LB) così che i cookie di sessione applichino `Secure; HttpOnly; SameSite=None; Partitioned`.
2. Verifica che `COLLECTOR_DEMO_LOGIN` sia **non impostato** o `false` (`NODE_ENV=production` lo disabilita automaticamente).
3. Limita i permessi di sistema operativo su `PGLITE_DATA_DIR` (sviluppo locale) e `COLLECTOR_BACKUP_DIR`, ed esegui `npm run db:migrate` (`make migrate`) su **PostgreSQL 18.7** in produzione per applicare il ruolo `collector_app` e le policy RLS.
4. Pianifica la rotazione periodica della master key da **Sicurezza → Chiavi & KMS** e verifica la catena hash da **Audit Log**.
5. Testa periodicamente l'esportazione dei backup logici PostgreSQL cifrati e la verifica automatica di ripristino su PGlite effimero da **Sicurezza → Backup & Ripristino**.
