# Schemas, Contracts & Quarantine

SiftLake is completely **domain-agnostic**: every target dataset is defined at runtime in the **Schema Registry**, enforcing 3-level validation with zero silent data corruption.

## 3-Level Data Contract & Quarantine Replay Architecture

Every ingested row traverses **Level 1 (Field & Type)**, **Level 2 (Drift Policy)**, and **Level 3 (Cross-Field & Deduplication)** sequentially before batch evaluation at the **Quality Gate**. Any row failing at any stage routes into the shared **Row Error Bus → Quarantine** without aborting valid siblings.

```mermaid
flowchart LR
    subgraph ONBOARD["Schema Onboarding"]
        direction TB
        SAMPLE(["Sample Payload"]) --> DISCOVER["Schema Auto-Discovery<br/>Infer types &amp; PK"]
        DISCOVER --> REG[("Schema Registry<br/>Versioned Contracts")]
    end

    subgraph PIPE["Deterministic Row Validation Pipeline"]
        direction LR
        RAW[("Bronze Raw<br/>Payload")] -->|"8 formats"| MAP["Column Mapping<br/>trim · eu_date · eu_decimal"]
        MAP --> L1["L1 · Field &amp; Type<br/>required · regex · range · enum"]
        L1 -->|"valid"| L2["L2 · Drift Policy<br/>STRICT · IGNORE_EXTRA · FLEX"]
        L2 -->|"valid"| L3["L3 · Cross-Field &amp; Dedup<br/>gte/lte/eq · last/first_wins"]
        L3 -->|"metrics"| QG{"Quality Gate<br/>maxQ% &amp; minRows"}
    end

    REG -.->|"active contract"| L1

    QG -->|"Pass"| SILVER[("Validated Silver Store<br/>Idempotent PK Upsert")]
    QG -.->|"Fail"| ALERT["Alert &amp; Gate Failure<br/>HMAC Webhook · SSE"]

    subgraph REMED["Zero-Loss Quarantine &amp; Replay Loop"]
        direction LR
        ERR(("Error<br/>Bus")) --> QDB[("Row-Level Quarantine<br/>raw_json + error_code")]
        QDB --> REPAIR["Inline JSON Repair<br/>Operational Console"]
    end

    L1 -->|"field error"| ERR
    L2 -->|"drift error"| ERR
    L3 -->|"rule / dup"| ERR
    REPAIR -.->|"Reprocess (Replay)"| L1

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

## Dynamic Schema Registry

![SiftLake Schemas and Data Contracts](../assets/screenshots/05-schemas.png)

From **Schemas**, you can:

1. **Infer a schema** automatically from a sample CSV/JSON/XLSX payload or declare fields manually (`string`, `integer`, `decimal`, `boolean`, `date`, `timestamp`).
2. Set a **Primary Key** (single or composite) used for idempotent upserts and record lookup (`GET /api/v1/datasets/:datasetId/records/:recordKey`).
3. Define **Column Mapping Rules** with deterministic transforms (`trim`, `uppercase`, `lowercase`, `eu_date`, `eu_decimal`, `default`).
4. Add **Cross-Field Validation Rules** (`gte`, `gt`, `lte`, `lt`, `eq`, `neq`) and **Quality Gates** (`maxQuarantinePct`, `minRows`, `duplicateStrategy`).

### Drift Policies

| Policy | Behavior |
| :--- | :--- |
| `STRICT` | Quarantines any row containing unexpected undeclared columns. |
| `IGNORE_EXTRA` | Silently drops undeclared columns and persists validated contract fields. |
| `FLEX` | Preserves undeclared columns inside the record's `extra` JSON object without rejecting the row. |

## Validated Silver Datasets

All contract-compliant records commit transactionally into the validated dataset store and become immediately queryable and exportable (`CSV` / `JSON`) in **Datasets** and `/api/v1/datasets/:datasetId/records`.

![SiftLake Validated Datasets](../assets/screenshots/06-datasets.png)

## Quarantine Remediation & Replay

Records that violate field types, required constraints, regexes, enums, or cross-field rules are isolated with exact diagnostics while valid sibling rows commit cleanly:

```mermaid
stateDiagram-v2
    [*] --> OPEN: Row fails Level 1-3 Contract
    OPEN --> REPROCESSING: Operator edits raw JSON & clicks Reprocess
    REPROCESSING --> RESOLVED: Passes active schema contract -> Promoted to Silver Dataset
    REPROCESSING --> OPEN: Still violates contract -> Updated error detail
    OPEN --> IGNORED: Operator marks anomaly ignored (with audit note)
```

![SiftLake Quarantine and Remediation](../assets/screenshots/07-quarantine.png)
