# Schemi, Contratti & Quarantena

SiftLake è completamente **agnostico rispetto al dominio**: ogni dataset di destinazione viene definito a runtime nello **Schema Registry**, applicando una validazione a 3 livelli con zero corruzione silenziosa dei dati.

## Architettura Contratti Dati a 3 Livelli & Replay Quarantena

Ogni riga acquisita attraversa in sequenza **Livello 1 (Campi & Tipi)**, **Livello 2 (Drift Policy)** e **Livello 3 (Regole Cross-Field & Deduplicazione)** prima della valutazione di batch al **Quality Gate**. Ogni riga che fallisce in qualsiasi stadio viene instradata sul **Bus Errori → Quarantena** senza bloccare le righe valide del medesimo batch.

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

## Schema Registry Dinamico

![SiftLake Schemi e Contratti Dati](../../assets/screenshots/it/05-schemas.png)

Dalla sezione **Schemi** puoi:

1. **Inferire automaticamente uno schema** da un payload di esempio CSV/JSON/XLSX o dichiarare i campi manualmente (`string`, `integer`, `decimal`, `boolean`, `date`, `timestamp`).
2. Impostare una **Chiave Primaria** (singola o composita) usata per gli upsert idempotenti e la consultazione puntuale (`GET /api/v1/datasets/:datasetId/records/:recordKey`).
3. Definire **Regole di Mapping Colonne** con trasformazioni deterministiche (`trim`, `uppercase`, `lowercase`, `eu_date`, `eu_decimal`, `default`).
4. Configurare **Regole Cross-Field** (`gte`, `gt`, `lte`, `lt`, `eq`, `neq`) e **Quality Gate** (`maxQuarantinePct`, `minRows`, `duplicateStrategy`).

### Policy di Gestione Drift

| Policy | Comportamento |
| :--- | :--- |
| `STRICT` | Mette in quarantena ogni riga contenente colonne impreviste non dichiarate nel contratto. |
| `IGNORE_EXTRA` | Scarta silenziosamente le colonne non dichiarate e salva solo i campi validati del contratto. |
| `FLEX` | Preserva le colonne extra dentro l'oggetto JSON `extra` del record senza respingere la riga. |

## Dataset Silver Validati

Tutti i record conformi al contratto vengono committati in modo transazionale nello store dei dataset validati e diventano subito interrogabili ed esportabili (`CSV` / `JSON`) in **Dataset** e via `/api/v1/datasets/:datasetId/records`.

![SiftLake Dataset Validati](../../assets/screenshots/it/06-datasets.png)

## Rettifica in Quarantena & Replay

I record che violano tipi, campi obbligatori, regex, enum o regole cross-field vengono isolati con diagnostica puntuale mentre le righe valide del batch procedono normalmente:

```mermaid
stateDiagram-v2
    direction LR
    [*] --> OPEN: Fallisce Contratto L1-L3
    OPEN --> REPROCESSING: Rettifica JSON Inline
    REPROCESSING --> RESOLVED: Supera Contratto -> Dataset Silver
    REPROCESSING --> OPEN: Ancora Non Valida -> Dettaglio Errore
    OPEN --> IGNORED: Marcata Ignorata (Tracciata in Audit)
```

![SiftLake Quarantena e Rettifica](../../assets/screenshots/it/07-quarantine.png)
