# RBAC, API Keys & Security

SiftLake ships with defense-in-depth access controls suitable for regulated enterprise environments.

## Defense-in-Depth Control Layers

```mermaid
flowchart TB
    Req["Incoming Request (Console / API v1 / Webhook)"] --> Edge["Auth & Session Layer\n(scrypt · HttpOnly HMAC Cookie · OIDC PKCE/JWKS · X-API-Key)"]
    Edge --> Rate["Sliding-Window Rate Limiter & Daily Quota Gate"]
    Rate --> RBAC["RBAC Permission Enforcement\n(Role-Permission Matrix + DB Triggers)"]
    RBAC --> Crypto["Secrets & Transport Layer\n(AES-256-GCM · Vault/AWS/GCP KMS · X.509 mTLS)"]
    Crypto --> Audit["SHA-256 Hash-Chained Audit Log & Encrypted Backups (UDCBK2)"]
```

## Interactive RBAC Matrix

Open **Roles** in the console to manage permissions across both built-in system roles (`platform_admin`, `user_admin`, `operator`, `viewer`) and custom roles.

![SiftLake Interactive RBAC Matrix](../assets/screenshots/10-rbac-matrix.png)

- Toggle any permission directly in the **Roles & Permissions Matrix** (`roles:manage` required).
- Database triggers enforce that system roles cannot be deleted and `platform_admin` always retains `roles:manage` and `users:manage`.
- See the auto-synced **[RBAC Matrix & API Tiers](../reference/rbac-matrix.md)** for the exact permission table.

## Scoped API Keys & Quotas

Generate workspace-scoped keys (`udc_live_...`) in **API Management** for external consumers and automation:

![SiftLake API Management](../assets/screenshots/09-api-management.png)

- **Fine-grained scopes**: `results:read`, `runs:read`, `quarantine:read`, `pipeline:trigger`.
- **Rate-limit tiers**: `starter` (60/min), `pro` (300/min), `enterprise` (1,200/min), or custom limits with daily quotas.
- Keys are stored strictly as cryptographic hashes — the raw secret is shown only once at creation time.

## Enterprise Security Controls (KMS, mTLS, OIDC, Backups)

![SiftLake Enterprise Security and KMS](../assets/screenshots/11-enterprise-security.png)

- **Encryption & KMS Rotation**: Connector credentials and webhook secrets are encrypted at rest with `AES-256-GCM`. Supports zero-downtime key rotation and optional HashiCorp Vault Transit, AWS KMS, or GCP KMS.
- **mTLS Client Certificates**: Upload and assign client certificates for `http_get` and `sql_query` connectors.
- **SSO / OIDC**: Optional PKCE + JWKS integration with Keycloak, Microsoft Entra ID, or Okta.
- **Encrypted Backups**: Export and verify AES-256-GCM encrypted workspace snapshots (`UDCBK2` format) using the configured root secret material.

## Hash-Chained Audit Log

Every administrative and operational mutation is appended to a tamper-evident SHA-256 hash chain verifiable on demand with one click:

![SiftLake Hash-Chained Audit Log](../assets/screenshots/12-audit-log.png)
