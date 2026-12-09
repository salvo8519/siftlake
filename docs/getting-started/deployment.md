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
- **PostgreSQL 18.7** (`postgres:18.7-alpine`) with Drizzle migrations & fail-closed Row-Level Security (all files in `migrations/`, applied in order by `npm run db:migrate`)
- **RustFS** S3-compatible immutable raw archive storage
- **Grafana Alloy + Loki + Grafana** structured observability stack

## 3. Managed PostgreSQL (Cloud SQL and similar)

Managed services do not give you a superuser. SiftLake supports that setup:

- Connect with a login role that owns the database and has `CREATEROLE`. `npm run db:migrate` creates `collector_app` and grants the login role the right to switch to it (`SET` option only, no inherited privileges).
- Tenant requests always run as `collector_app`, so Row-Level Security applies to them. Migrations and system operations (bootstrap, login, API-key lookup, key ring) run as the owner, which RLS does not restrict.
- If another database on the same server already created `collector_app` under a different owner, the migration stops with the exact `GRANT` to run as the server administrator, then run `npm run db:migrate` again.

CI runs the migrations and the RLS suite with such a non-superuser owner on every pull request.

## 4. Kubernetes (Helm)

Validate and render manifests before deploying:

```bash
helm lint deploy/helm/universal-data-collector
helm template siftlake deploy/helm/universal-data-collector > rendered.yaml
```

## 5. Production Hardening Checklist

1. Serve SiftLake behind a TLS-terminating reverse proxy (Nginx, Traefik, Envoy, or Cloud LB) so session cookies enforce `Secure; HttpOnly; SameSite=None; Partitioned`.
2. Ensure `COLLECTOR_DEMO_LOGIN` is **unset** or `false` (`NODE_ENV=production` disables it automatically).
3. Restrict OS permissions on `PGLITE_DATA_DIR` (local dev) and `COLLECTOR_BACKUP_DIR`, and run `npm run db:migrate` (`make migrate`) against **PostgreSQL 18.7** in production so the least-privilege `collector_app` role and RLS policies are enforced.
4. Schedule periodic key rotation from **Security → Keys & KMS** and verify the audit log hash chain from **Audit Log**.
5. Test encrypted PostgreSQL logical backup export and ephemeral PGlite restore verification from **Security → Backups**.
