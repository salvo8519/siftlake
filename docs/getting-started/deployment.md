# Production Deployment

SiftLake supports **Docker Compose** (single-node or small cluster) and **Kubernetes via Helm** (`deploy/helm/`).

## 1. Required Production Secrets

Before starting with `NODE_ENV=production`, configure high-entropy (32+ bytes) random values in `.env` or your secret manager:

```bash
NODE_ENV="production"
COLLECTOR_ENCRYPTION_KEY="<32+ random bytes>"
COLLECTOR_SESSION_SECRET="<32+ random bytes>"
COLLECTOR_ADMIN_EMAIL="admin@example.com"
COLLECTOR_ADMIN_PASSWORD="<strong-initial-password>"
```

See the auto-synced **[Environment Variables](../reference/environment.md)** reference for PostgreSQL, RustFS, OIDC/SSO, NATS JetStream, and external KMS (Vault / AWS KMS / GCP KMS) options.

## 2. Docker Compose Stack

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

The production compose stack wires:

- **SiftLake Console & API Gateway** (Node.js 22)
- **PostgreSQL 16** with Row-Level Security (`migrations/003_rls_security.sql`)
- **RustFS** S3-compatible immutable raw archive storage
- **Grafana Alloy + Loki + Grafana** structured observability stack

## 3. Kubernetes (Helm)

Validate and render manifests before deploying:

```bash
helm lint deploy/helm/universal-data-collector
helm template siftlake deploy/helm/universal-data-collector > rendered.yaml
```

## 4. Production Hardening Checklist

1. Serve SiftLake behind a TLS-terminating reverse proxy (Nginx, Traefik, Envoy, or Cloud LB) so session cookies enforce `Secure; HttpOnly; SameSite=None; Partitioned`.
2. Ensure `COLLECTOR_DEMO_LOGIN` is **unset** or `false` (`NODE_ENV=production` disables it automatically).
3. Restrict OS permissions on `CONSOLE_SQLITE_PATH` and `COLLECTOR_BACKUP_DIR` when using local SQLite/backup volumes.
4. Schedule periodic key rotation from **Security → KMS** and verify the audit log hash chain from **Audit Log**.
5. Test encrypted backup export and restore verification from **Security → Backups**.
