# Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| 4.x     | Yes       |
| < 4.0   | No        |

## Reporting a Vulnerability

If you discover a security vulnerability in **SiftLake**, please do **not** open a public issue.

Instead, report it privately via GitHub **Security Advisories** (Repository → Security → Advisories → Report a vulnerability) or contact the maintainers privately with:

1. A clear description of the issue and affected component/route.
2. Minimal reproduction steps or proof-of-concept request.
3. Any suggested remediation if known.

We aim to acknowledge reports within 48 hours and provide a fix or mitigation plan promptly.

## Production Hardening Checklist

Before exposing an instance on a public or corporate network, verify:

1. **Encryption & Session Keys**: Set `NODE_ENV=production` and configure distinct, high-entropy (32+ bytes) `COLLECTOR_ENCRYPTION_KEY` and `COLLECTOR_SESSION_SECRET` environment variables (or configure an external KMS provider such as HashiCorp Vault, AWS KMS, or GCP KMS).
2. **HTTPS / TLS Termination**: Serve the console behind a TLS-terminating reverse proxy (Nginx, Envoy, Traefik, or Cloud Load Balancer) so session cookies automatically enforce `Secure; HttpOnly; SameSite=None; Partitioned`.
3. **Disable Demo Login**: Demo quick-login is automatically disabled when `NODE_ENV=production`. Ensure `COLLECTOR_DEMO_LOGIN` is **not** set to `true` in production.
4. **Admin Bootstrap**: Either configure `COLLECTOR_ADMIN_EMAIL` / `COLLECTOR_ADMIN_PASSWORD` via secrets management or complete the one-time first-run Admin Setup immediately upon initial startup.
5. **Database & Backup Storage**: Restrict filesystem permissions on the SQLite volume (`CONSOLE_SQLITE_PATH`) and encrypted backup directory (`COLLECTOR_BACKUP_DIR`), or deploy with PostgreSQL 16 + Row-Level Security (`migrations/003_rls_security.sql`).
6. **Key Rotation & Audit Verification**: Periodically rotate encryption keys from **Security → KMS** and verify the cryptographic audit log hash chain from **Audit Log**.
