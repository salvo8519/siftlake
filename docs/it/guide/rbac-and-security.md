# RBAC, API Key & Sicurezza

SiftLake integra controlli di accesso defense-in-depth adatti ad ambienti enterprise e regolamentati.

## Livelli di Controllo Defense-in-Depth

```mermaid
flowchart TB
    Req["Richiesta in Ingresso (Console / API v1 / Webhook)"] --> Edge["Livello Auth & Sessioni\n(scrypt · Cookie HMAC HttpOnly · OIDC PKCE/JWKS · X-API-Key)"]
    Edge --> Rate["Rate Limiter a Finestra Scorrevole & Quota Giornaliera"]
    Rate --> RBAC["Enforcement Permessi RBAC\n(Matrice Ruoli-Permessi + Trigger DB)"]
    RBAC --> Crypto["Segreti & Trasporto\n(AES-256-GCM · Vault/AWS/GCP KMS · X.509 mTLS)"]
    Crypto --> Audit["Audit Log a Catena Hash SHA-256 & Backup Cifrati (UDCBK2)"]
```

## Matrice RBAC Interattiva

Apri **Ruoli** nella console per governare i permessi sia dei ruoli di sistema integrati (`platform_admin`, `user_admin`, `operator`, `viewer`) sia dei ruoli personalizzati.

![SiftLake Matrice RBAC Interattiva](../../assets/screenshots/it/10-rbac-matrix.png)

- Attiva o revoca qualsiasi permesso direttamente nella **Matrice Ruoli & Permessi** (richiede `roles:manage`).
- I trigger di database garantiscono che i ruoli di sistema non possano essere eliminati e che `platform_admin` conservi sempre `roles:manage` e `users:manage`.
- Consulta la pagina auto-sincronizzata **[Matrice RBAC & Tier API](../reference/rbac-matrix.md)** per la tabella esatta dei permessi.

## API Key con Scope & Quote

Genera chiavi dedicate per workspace (`udc_live_...`) in **API Management** per consumer esterni e automazioni:

![SiftLake API Management](../../assets/screenshots/it/09-api-management.png)

- **Scope granulari**: `results:read`, `runs:read`, `quarantine:read`, `pipeline:trigger`.
- **Tier di rate-limit**: `starter` (60/min), `pro` (300/min), `enterprise` (1.200/min), o limiti personalizzati con quote giornaliere.
- Le chiavi vengono salvate esclusivamente come hash crittografici — il segreto in chiaro viene mostrato una sola volta al momento della creazione.

## Controlli di Sicurezza Enterprise (Viste Dirette in Sidebar)

La console SiftLake organizza la navigazione in tre macro-sezioni ERP collassabili — **Operazioni**, **Governance** (Utenti, Ruoli, Audit Log) e **Sicurezza** (tutte esplose e collassabili su desktop; a fisarmonica su mobile). Ogni modulo di sicurezza è accessibile direttamente dalla sezione **Sicurezza** della sidebar come vista dedicata:

![SiftLake Sicurezza Enterprise e KMS](../../assets/screenshots/it/11-enterprise-security.png)

- **SSO / OIDC**: integrazione opzionale PKCE + JWKS con Keycloak, Microsoft Entra ID o Okta e mappatura fail-closed gruppi-ruoli.
- **Chiavi & KMS**: credenziali dei connettori e segreti webhook cifrati at-rest con `AES-256-GCM`, rotazione chiavi zero-downtime e supporto HashiCorp Vault Transit, AWS KMS o GCP KMS.
- **Certificati mTLS**: carica e monitora certificati X.509 client e CA bundle per i connettori `http_get` e `sql_query`.
- **Coda Asincrona**: configura NATS JetStream per l'offload dei payload pesanti e rigioca i job in Dead Letter Queue.
- **Backup & Ripristino**: esporta e verifica snapshot cifrati `AES-256-GCM` (`UDCBK2`) con verifica reale `PRAGMA integrity_check`.

## Audit Log a Catena Hash

Ogni modifica amministrativa e operativa viene accodata a una catena hash SHA-256 anti-manomissione verificabile su richiesta con un clic:

![SiftLake Audit Log a Catena Hash](../../assets/screenshots/it/12-audit-log.png)
