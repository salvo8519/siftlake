# Avvio Rapido

Avvia **SiftLake** in locale con Node.js 22+ e **PGlite (PostgreSQL 18.7)** integrato in meno di due minuti — senza database o container esterni.

## Prerequisiti

- **Node.js 22+** (esegue **PGlite 0.5.17 / PostgreSQL 18.7** embedded senza configurazione)
- **Bun 1.2+** oppure **npm**

## 1. Clona, Installa e Configura

```bash
git clone https://github.com/salvo8519/siftlake.git
cd siftlake
bun install
cp .env.example .env
```

In sviluppo locale lascia vuote `COLLECTOR_ADMIN_EMAIL` e `COLLECTOR_ADMIN_PASSWORD`: il browser ti guiderà nella schermata iniziale di **Configurazione Amministratore**.

## 2. Avvia la Console e l'API Gateway

```bash
npm run dev   # oppure: make dev
```

| Servizio | URL Locale |
| :--- | :--- |
| **Console Operativa** | `http://localhost:3000` |
| **Riferimento API Interattivo Scalar** | `http://localhost:3000/api/docs` |
| **Specifica JSON OpenAPI 3.1** | `http://localhost:3000/api/v1/openapi.json` |
| **Metriche Prometheus** | `http://localhost:3000/metrics` |

![SiftLake Dashboard Operativa](../../assets/screenshots/it/00-dashboard-hero.png)

## 3. Esegui la Prima Pipeline

1. Accedi come amministratore (oppure completa la configurazione iniziale).
2. Apri **Schemi** per esaminare gli schemi precaricati o creare un nuovo contratto dataset personalizzato.
3. Apri **Sorgenti** e verifica o aggiungi una sorgente (`local_dir`, `http_get`, `sftp`, `s3_bucket`, `sql_query`, `ftp` o `webhook_push`).
4. Avvia un'esecuzione da **Job** o **Sorgenti**, quindi controlla i record validati in **Dataset** e le anomalie isolate in **Quarantena**.

## 4. Comandi di Verifica & Documentazione

```bash
# Lint/format Biome, controllo tipi TypeScript strict e bundle produzione frontend
npm run check
npm run lint
npm run build

# Suite test unitari, sicurezza e RLS fail-closed backend (40 test) + 9 snapshot golden API
npm test
npm run test:characterization

# Test E2E live su tutti i 10 canali operativi (richiede server attivo su :3000)
npm run test:channels

# Benchmark streaming riproducibile su 100.000 righe
npm run benchmark

# Rigenera docs reference auto-sincronizzati, diagrammi C4 o media showcase (EN + IT)
npm run docs:sync
npm run docs:diagrams
npm run docs:media
```
