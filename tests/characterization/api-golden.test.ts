/**
 * API Characterization Suite (Phase F1 — Safety Net)
 *
 * Boots the SiftLake Express server in an isolated temporary directory on an ephemeral port,
 * exercises every major Console (/api/*) and Public REST (/api/v1/*) endpoint group plus
 * RBAC boundaries, normalizes inherently volatile fields (timestamps, UUIDs, hashes, tokens,
 * latencies), and compares responses against committed golden JSON snapshots in
 * `tests/characterization/golden/`.
 *
 * Run verification:  npm run test:characterization
 * Regenerate golden: UPDATE_GOLDEN=1 npm run test:characterization
 */
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const GOLDEN_DIR = path.resolve(process.cwd(), 'tests', 'characterization', 'golden');
const UPDATE_GOLDEN = process.env.UPDATE_GOLDEN === '1';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX64_RE = /^[0-9a-f]{64}$/i;
const EPHEMERAL_ID_RE = /^(key|usr|wh|bkp|run|jti|sess|job|cal)[_-][0-9a-f]{6,}$/i;
const LOCAL_LABEL_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

const VOLATILE_STRING_KEYS = new Set([
  'token',
  'rawKey',
  'apiKey',
  'key',
  'prefix',
  'jti',
  'request_id',
  'requestId',
  'salt',
  'entryHash',
  'prevHash',
  'entry_hash',
  'prev_hash',
  'headHash',
  'storageUri',
  'backupDir',
  'dbPath',
  'ipAddress',
  'ip_address',
  'userAgent',
  'user_agent',
  'nextRunAt',
  'next_run_at',
  'lastTickAt',
  'last_tick_at',
  'runAt',
  'localLabel',
]);

const VOLATILE_NUMBER_KEYS = new Set([
  'uptimeSeconds',
  'uptime_seconds',
  'latencyMs',
  'latency_ms',
  'durationMs',
  'duration_ms',
  'rssMb',
  'heapUsedMb',
  'heapTotalMb',
  'avgLatencyMs',
  'p95LatencyMs',
  'totalRequests',
  'totalErrors',
]);

function normalizeGoldenValue(value: unknown, keyName?: string): unknown {
  if (value === null || value === undefined) return value;

  if (typeof value === 'number') {
    if (keyName && VOLATILE_NUMBER_KEYS.has(keyName)) return '<NUM>';
    return value;
  }

  if (typeof value === 'string') {
    if (keyName && VOLATILE_STRING_KEYS.has(keyName)) return `<${keyName.toUpperCase()}>`;
    if (ISO_DATE_RE.test(value)) return '<ISO_TS>';
    if (UUID_RE.test(value)) return '<UUID>';
    if (HEX64_RE.test(value)) return '<SHA256>';
    if (EPHEMERAL_ID_RE.test(value)) return `<${value.split(/[_-]/)[0].toUpperCase()}_ID>`;
    if (LOCAL_LABEL_RE.test(value)) return '<LOCAL_TS>';
    if (/^https?:\/\/127\.0\.0\.1:\d+\//.test(value)) {
      return value.replace(/^https?:\/\/127\.0\.0\.1:\d+\//, 'http://127.0.0.1:<PORT>/');
    }
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => normalizeGoldenValue(item));
  }

  if (typeof value === 'object') {
    if (keyName === 'nextScheduledSource') {
      const rec = value as Record<string, unknown>;
      return {
        nextRunAt: normalizeGoldenValue(rec.nextRunAt, 'nextRunAt'),
        schedule: typeof rec.schedule === 'string' ? '<CRON>' : rec.schedule,
        sourceId: typeof rec.sourceId === 'string' ? '<SOURCE_ID>' : rec.sourceId,
        sourceName: typeof rec.sourceName === 'string' ? '<SOURCE_NAME>' : rec.sourceName,
      };
    }
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      out[k] = normalizeGoldenValue((value as Record<string, unknown>)[k], k);
    }
    return out;
  }

  return value;
}

function assertMatchesGolden(snapshotName: string, actual: unknown): void {
  const normalized = normalizeGoldenValue(actual);
  const filePath = path.join(GOLDEN_DIR, `${snapshotName}.json`);

  if (UPDATE_GOLDEN) {
    fs.mkdirSync(GOLDEN_DIR, { recursive: true });
    fs.writeFileSync(filePath, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
    return;
  }

  assert.ok(
    fs.existsSync(filePath),
    `Golden snapshot missing: ${filePath}. Run UPDATE_GOLDEN=1 npm run test:characterization to generate it.`,
  );
  const expected = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  assert.deepEqual(normalized, expected, `API characterization mismatch for golden '${snapshotName}'`);
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // server still booting
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Characterization server at ${baseUrl} did not become healthy within ${timeoutMs}ms`);
}

describe('SiftLake API Characterization Golden Suite (Phase F1)', () => {
  let tmpDir = '';
  let serverProc: ChildProcess | null = null;
  let baseUrl = '';
  let adminToken = '';
  let viewerToken = '';

  async function api(
    reqPath: string,
    opts: { method?: string; token?: string; apiKey?: string; body?: unknown } = {},
  ): Promise<{ status: number; body: any }> {
    const headers: Record<string, string> = {};
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.apiKey) headers['X-API-Key'] = opts.apiKey;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

    const res = await fetch(`${baseUrl}${reqPath}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const text = await res.text();
    let parsed: any = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // non-JSON response
    }
    return { status: res.status, body: parsed };
  }

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'siftlake-char-'));
    const port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');

    serverProc = spawn(tsxBin, ['server.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        // Hermetic run: a host-provided APP_URL (for example the AI Studio preview URL)
        // would otherwise leak into OIDC callback URLs and the golden files.
        APP_URL: '',
        CONSOLE_PORT: String(port),
        PGLITE_DATA_DIR: 'memory://',
        DATABASE_URL: '',
        COLLECTOR_POSTGRES_DSN: '',
        MIGRATE_ON_START: 'true',
        COLLECTOR_BACKUP_DIR: path.join(tmpDir, 'backups'),
        COLLECTOR_DEMO_LOGIN: 'true',
        COLLECTOR_ENCRYPTION_KEY: 'characterization-test-encryption-key-32b!',
        COLLECTOR_SESSION_SECRET: 'characterization-test-session-secret-32b!',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderrTail = '';
    serverProc.stderr?.on('data', (chunk) => {
      stderrTail += String(chunk);
    });

    try {
      await waitForHealth(baseUrl);
    } catch (err) {
      throw new Error(`${(err as Error).message}\nServer stderr:\n${stderrTail}`);
    }

    const adminLogin = await api('/api/auth/demo-login', {
      method: 'POST',
      body: { persona: 'platform_admin' },
    });
    assert.equal(adminLogin.status, 200);
    adminToken = adminLogin.body.token;

    const viewerLogin = await api('/api/auth/demo-login', {
      method: 'POST',
      body: { persona: 'user' },
    });
    assert.equal(viewerLogin.status, 200);
    viewerToken = viewerLogin.body.token;
  });

  after(async () => {
    const proc = serverProc;
    if (proc && !proc.killed) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          proc.kill('SIGKILL');
          resolve();
        }, 4000);
        proc.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        proc.kill('SIGTERM');
      });
    }
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('01 - health, auth status, and unauthenticated guard', async () => {
    const [health, v1Health, authConfig, unauthDashboard] = await Promise.all([
      api('/api/health'),
      api('/api/v1/health'),
      api('/api/auth/config'),
      api('/api/dashboard/summary'),
    ]);
    assertMatchesGolden('01-health-and-auth-status', {
      health,
      v1Health,
      authConfig,
      unauthDashboard,
    });
  });

  it('02 - authenticated identity and active sessions', async () => {
    const [me, sessions] = await Promise.all([
      api('/api/auth/me', { token: adminToken }),
      api('/api/auth/sessions', { token: adminToken }),
    ]);
    assertMatchesGolden('02-auth-me-and-sessions', {
      me,
      sessionsStatus: sessions.status,
      sessionsCount: Array.isArray(sessions.body?.sessions) ? sessions.body.sessions.length : -1,
    });
  });

  it('03 - dashboard, sources, and connections', async () => {
    const [dashboard, sources, connections] = await Promise.all([
      api('/api/dashboard/summary', { token: adminToken }),
      api('/api/sources', { token: adminToken }),
      api('/api/connections', { token: adminToken }),
    ]);
    assertMatchesGolden('03-dashboard-sources-connections', {
      dashboard,
      sources,
      connections,
    });
  });

  it('04 - jobs, operational calendars, scheduler status, and visual schedule preview', async () => {
    const [jobs, calendars, schedStatus, preview] = await Promise.all([
      api('/api/jobs', { token: adminToken }),
      api('/api/calendars', { token: adminToken }),
      api('/api/scheduler/status', { token: adminToken }),
      api('/api/schedule/preview', {
        method: 'POST',
        token: adminToken,
        body: {
          cronExpression: '0 9 * * 1-5',
          count: 3,
          scheduleConfig: {
            mode: 'visual',
            timezone: 'Europe/Rome',
            frequency: 'weekly',
            interval: 1,
            hour: 9,
            minute: 0,
            daysOfWeek: [1, 2, 3, 4, 5],
            dayOfMonth: 1,
            calendarIds: [],
            exceptions: [],
          },
        },
      }),
    ]);

    assertMatchesGolden('04-jobs-calendars-scheduler', {
      jobs,
      calendars,
      schedStatus,
      preview: {
        status: preview.status,
        valid: preview.body?.valid,
        cronExpression: preview.body?.cronExpression,
        timezone: preview.body?.timezone,
        summaryIt: preview.body?.summaryIt,
        summaryEn: preview.body?.summaryEn,
        upcomingCount: Array.isArray(preview.body?.upcomingRuns) ? preview.body.upcomingRuns.length : -1,
        sources: Array.isArray(preview.body?.upcomingRuns) ? preview.body.upcomingRuns.map((r: any) => r.source) : [],
      },
    });
  });

  it('05 - schemas, datasets, and quarantine', async () => {
    const [schemas, datasetRecords, quarantine] = await Promise.all([
      api('/api/schemas', { token: adminToken }),
      api('/api/datasets/real_estate_assets/records', { token: adminToken }),
      api('/api/quarantine', { token: adminToken }),
    ]);
    assertMatchesGolden('05-schemas-datasets-quarantine', {
      schemas,
      datasetRecords,
      quarantine,
    });
  });

  it('06 - governance (roles, users, audit logs, hash chain verify, webhooks, metrics)', async () => {
    const [roles, users, auditVerify, webhooks, metrics] = await Promise.all([
      api('/api/admin/roles', { token: adminToken }),
      api('/api/admin/users', { token: adminToken }),
      api('/api/audit-logs/verify', { token: adminToken }),
      api('/api/webhooks', { token: adminToken }),
      api('/api/metrics/summary', { token: adminToken }),
    ]);
    assertMatchesGolden('06-governance-rbac-audit-webhooks', {
      roles,
      users,
      auditVerify,
      webhooks,
      metricsStatus: metrics.status,
      metricsKeys: metrics.body && typeof metrics.body === 'object' ? Object.keys(metrics.body).sort() : [],
    });
  });

  it('07 - enterprise security modules (OIDC, KMS, mTLS, Queue, Backups)', async () => {
    const [oidc, kms, mtls, queue, backups] = await Promise.all([
      api('/api/admin/security/oidc', { token: adminToken }),
      api('/api/admin/security/kms', { token: adminToken }),
      api('/api/admin/security/mtls', { token: adminToken }),
      api('/api/admin/queue', { token: adminToken }),
      api('/api/admin/backups', { token: adminToken }),
    ]);
    assertMatchesGolden('07-enterprise-security', {
      oidc,
      kms,
      mtls,
      queue,
      backups,
    });
  });

  it('08 - public API v1 lifecycle with scoped API key and OpenAPI spec', async () => {
    const createKey = await api('/api/admin/api-keys', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Characterization Read Key',
        scopes: ['results:read', 'runs:read', 'quarantine:read'],
        rateLimitTier: 'enterprise',
      },
    });
    assert.equal(createKey.status, 201);
    const rawKey: string = createKey.body.plaintextKey || createKey.body.secretKey || createKey.body.rawKey;
    const keyId: string = createKey.body.apiKey?.id || createKey.body.keyRecord?.id || createKey.body.id;
    assert.ok(rawKey && keyId, `Expected API key and id, got: ${JSON.stringify(createKey.body)}`);

    const [v1Tenants, v1Datasets, v1Runs, v1Quarantine, v1Calendars, openApi] = await Promise.all([
      api('/api/v1/tenants', { apiKey: rawKey }),
      api('/api/v1/datasets', { apiKey: rawKey }),
      api('/api/v1/runs', { apiKey: rawKey }),
      api('/api/v1/quarantine', { apiKey: rawKey }),
      api('/api/v1/calendars', { apiKey: rawKey }),
      api('/api/v1/openapi.json'),
    ]);

    const revoke = await api(`/api/admin/api-keys/${encodeURIComponent(keyId)}`, {
      method: 'DELETE',
      token: adminToken,
    });
    const afterRevoke = await api('/api/v1/datasets', { apiKey: rawKey });

    assertMatchesGolden('08-public-api-v1', {
      v1Tenants,
      v1Datasets,
      v1Runs,
      v1Quarantine,
      v1Calendars,
      openApiSummary: {
        status: openApi.status,
        openapi: openApi.body?.openapi,
        infoVersion: openApi.body?.info?.version,
        pathCount: openApi.body?.paths ? Object.keys(openApi.body.paths).length : 0,
        paths: openApi.body?.paths ? Object.keys(openApi.body.paths).sort() : [],
      },
      revokeStatus: revoke.status,
      afterRevoke,
    });
  });

  it('09 - RBAC viewer read/write boundaries', async () => {
    const [readSources, readDatasets, denyUsers, denySourceCreate, denyKmsRotate] = await Promise.all([
      api('/api/sources', { token: viewerToken }),
      api('/api/datasets/real_estate_assets/records', { token: viewerToken }),
      api('/api/admin/users', { token: viewerToken }),
      api('/api/sources', {
        method: 'POST',
        token: viewerToken,
        body: { id: 'forbidden_src', name: 'Forbidden Source', targetTable: 'real_estate_assets' },
      }),
      api('/api/admin/security/rotate-key', { method: 'POST', token: viewerToken }),
    ]);

    assertMatchesGolden('09-rbac-viewer-boundaries', {
      readSourcesStatus: readSources.status,
      readDatasetsStatus: readDatasets.status,
      denyUsers,
      denySourceCreate,
      denyKmsRotate,
    });
  });
});
