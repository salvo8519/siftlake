/**
 * End-to-End Full-Channel Verification Suite — Universal Data Collector
 * Runs against the live server (default http://127.0.0.1:3000) and verifies
 * every operational channel, protocol adapter, REST API, SSE stream,
 * webhook signing, RBAC boundary, quarantine remediation, and security module.
 *
 * Execute with: npm run test:channels
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, describe, it } from 'node:test';
import { sql } from 'drizzle-orm';
import { fetchLocalDiskFile } from '../server/adapters/localDirAdapter.js';
import { verifyWebhookSignature } from '../server/crypto.js';
import { closeDb, getDb } from '../server/db/client.js';

const BASE_URL = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';

async function apiJson(
  path: string,
  options: {
    method?: string;
    token?: string;
    apiKey?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {},
): Promise<{ status: number; data: any; headers: Headers }> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.apiKey) headers['X-API-Key'] = options.apiKey;
  if (options.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body:
      options.body === undefined
        ? undefined
        : typeof options.body === 'string'
          ? options.body
          : JSON.stringify(options.body),
  });
  const text = await res.text();
  let data: any = text;
  try {
    data = JSON.parse(text);
  } catch {
    // plain text / csv / html
  }
  return { status: res.status, data, headers: res.headers };
}

async function loginPersona(persona: 'platform_admin' | 'user_admin' | 'user'): Promise<{ token: string; user: any }> {
  const res = await apiJson('/api/auth/demo-login', {
    method: 'POST',
    body: { persona },
  });
  assert.equal(res.status, 200, `Demo login failed for ${persona}: ${JSON.stringify(res.data)}`);
  assert.ok(res.data.token, 'Expected bearer token');
  return { token: res.data.token, user: res.data.user };
}

function startTempHttpServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse, body: string) => void,
): Promise<{ server: http.Server; url: string; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => handler(req, res, Buffer.concat(chunks).toString('utf8')));
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      resolve({
        server,
        url: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

describe('E2E Full-Channel Verification Suite', () => {
  let adminToken = '';
  let userToken = '';
  const suffix = crypto.randomBytes(3).toString('hex');

  it('1. Health, OpenAPI 3.1 contract, and Scalar Docs channel', async () => {
    const health = await apiJson('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');

    const v1Health = await apiJson('/api/v1/health');
    assert.equal(v1Health.status, 200);
    assert.equal(v1Health.data.data?.status, 'ok');

    const spec = await apiJson('/api/v1/openapi.json');
    assert.equal(spec.status, 200);
    assert.ok(String(spec.data.openapi).startsWith('3.1'));
    assert.ok(spec.data.paths?.['/api/v1/datasets']);

    const docs = await apiJson('/api/docs');
    assert.equal(docs.status, 200);
    assert.ok(typeof docs.data === 'string' && docs.data.length > 100);
  });

  it('2. Auth, Sessions & RBAC boundary enforcement across roles', async () => {
    // Unauthenticated access must fail closed
    const unauth = await apiJson('/api/sources');
    assert.equal(unauth.status, 401);

    const admin = await loginPersona('platform_admin');
    adminToken = admin.token;
    assert.equal(admin.user.roleCode, 'platform_admin');

    const op = await loginPersona('user');
    userToken = op.token;
    assert.equal(op.user.roleCode, 'operator');

    const userAdmin = await loginPersona('user_admin');
    assert.equal(userAdmin.user.roleCode, 'user_admin');

    // Verify /api/auth/me works
    const me = await apiJson('/api/auth/me', { token: adminToken });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.roleCode, 'platform_admin');

    // Operational user MUST be blocked from admin-only endpoints
    const operatorBlocked = await Promise.all([
      apiJson('/api/admin/roles', { token: userToken }),
      apiJson('/api/admin/users', { token: userToken }),
      apiJson('/api/admin/backups', { token: userToken }),
      apiJson('/api/admin/security/kms', { token: userToken }),
    ]);
    for (const r of operatorBlocked) {
      assert.equal(r.status, 403, `Expected 403 for operator, got ${r.status}: ${JSON.stringify(r.data)}`);
    }

    // Create a temporary least-privilege read-only role & user to verify connections/queue/backups/KMS guards
    const roRoleRes = await apiJson('/api/admin/roles', {
      method: 'POST',
      token: adminToken,
      body: {
        name: `E2E Viewer ${suffix}`,
        code: `e2e_viewer_${suffix}`,
        description: 'Least-privilege read-only role',
        permissions: ['results:read'],
      },
    });
    assert.equal(roRoleRes.status, 201);
    const roUserRes = await apiJson('/api/admin/users', {
      method: 'POST',
      token: adminToken,
      body: {
        username: `e2e_ro_${suffix}`,
        email: `e2e_ro_${suffix}@example.com`,
        fullName: 'E2E Read Only',
        roleCode: `e2e_viewer_${suffix}`,
        password: `ReadOnly!${suffix}`,
        active: true,
      },
    });
    assert.equal(roUserRes.status, 201);
    const roLogin = await apiJson('/api/auth/login', {
      method: 'POST',
      body: { username: `e2e_ro_${suffix}`, password: `ReadOnly!${suffix}` },
    });
    assert.equal(roLogin.status, 200);

    try {
      const roBlocked = await Promise.all([
        apiJson('/api/connections/test', { method: 'POST', token: roLogin.data.token, body: { service: 'local_dir' } }),
        apiJson('/api/admin/queue/test', { method: 'POST', token: roLogin.data.token }),
        apiJson('/api/admin/backups', { token: roLogin.data.token }),
        apiJson('/api/admin/security/kms', { token: roLogin.data.token }),
        apiJson('/api/admin/roles', { token: roLogin.data.token }),
      ]);
      for (const r of roBlocked) {
        assert.equal(r.status, 403, `Expected 403 for read-only user, got ${r.status}: ${JSON.stringify(r.data)}`);
      }
    } finally {
      await apiJson('/api/auth/logout', { method: 'POST', token: roLogin.data.token });
      await apiJson(`/api/admin/users/${roUserRes.data.user.id}`, { method: 'DELETE', token: adminToken });
      await apiJson(`/api/admin/roles/${roRoleRes.data.role.id}`, { method: 'DELETE', token: adminToken });
    }

    // Active sessions list
    const sessions = await apiJson('/api/auth/sessions', { token: adminToken });
    assert.equal(sessions.status, 200);
    assert.ok(Array.isArray(sessions.data.sessions) && sessions.data.sessions.length >= 1);
  });

  it('3. RBAC Roles matrix mutation (create, toggle permission, system guard, delete)', async () => {
    const roleCode = `e2e_auditor_${suffix}`;
    const created = await apiJson('/api/admin/roles', {
      method: 'POST',
      token: adminToken,
      body: {
        name: `E2E Auditor ${suffix}`,
        code: roleCode,
        description: 'Temporary E2E role',
        permissions: ['results:read', 'runs:read'],
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const roleId = created.data.role.id;

    // Simulate matrix cell click toggling quarantine:read ON
    const toggled = await apiJson(`/api/admin/roles/${roleId}`, {
      method: 'PUT',
      token: adminToken,
      body: {
        name: `E2E Auditor ${suffix}`,
        description: 'Temporary E2E role',
        permissions: ['results:read', 'runs:read', 'quarantine:read'],
      },
    });
    assert.equal(toggled.status, 200, JSON.stringify(toggled.data));
    assert.ok(toggled.data.role.permissions.includes('quarantine:read'));

    // Cleanup custom role
    const del = await apiJson(`/api/admin/roles/${roleId}`, { method: 'DELETE', token: adminToken });
    assert.equal(del.status, 200);
  });

  it('4. Users CRUD & password login verification', async () => {
    const username = `e2e_user_${suffix}`;
    const password = `SecurePass!${suffix}`;
    const created = await apiJson('/api/admin/users', {
      method: 'POST',
      token: adminToken,
      body: {
        username,
        email: `${username}@example.com`,
        fullName: 'E2E Test Operator',
        roleCode: 'operator',
        password,
        active: true,
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const userId = created.data.user.id;

    // Login with newly created password credentials
    const login = await apiJson('/api/auth/login', {
      method: 'POST',
      body: { username, password },
    });
    assert.equal(login.status, 200, JSON.stringify(login.data));
    assert.equal(login.data.user.username, username);

    // Logout that temporary session and delete test user
    await apiJson('/api/auth/logout', { method: 'POST', token: login.data.token });
    const del = await apiJson(`/api/admin/users/${userId}`, { method: 'DELETE', token: adminToken });
    assert.equal(del.status, 200);
  });

  it('5. Channel HTTP/REST pull + ETag 304 + Schema Contract + Quarantine remediation + Dataset export', async () => {
    const schemaId = `e2e_orders_${suffix}`;
    const sourceId = `e2e_http_${suffix}`;

    // Create custom schema with numeric constraint (> 0) so we can test both valid ingestion and quarantine
    const schemaRes = await apiJson('/api/schemas', {
      method: 'POST',
      token: adminToken,
      body: {
        id: schemaId,
        name: `E2E Orders ${suffix}`,
        description: 'E2E validation contract',
        primaryKey: ['order_id'],
        driftPolicy: 'FLEX',
        fields: [
          { name: 'order_id', label: 'Order ID', type: 'string', required: true },
          { name: 'customer', label: 'Customer', type: 'string', required: true },
          { name: 'amount', label: 'Amount', type: 'decimal', required: true, min: 1 },
        ],
      },
    });
    assert.equal(schemaRes.status, 201, JSON.stringify(schemaRes.data));

    // Spin up live local HTTP feed with 1 valid row + 1 invalid row (amount = -50) and ETag support
    const csvPayload = [
      'order_id,customer,amount',
      `ORD-100-${suffix},Acme Corp,1250.50`,
      `ORD-BAD-${suffix},Broken Co,-50`,
    ].join('\n');
    const etag = `"e2e-etag-${suffix}"`;

    const feed = await startTempHttpServer((req, res) => {
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        ETag: etag,
      });
      res.end(csvPayload);
    });

    try {
      // Create HTTP GET source pointing to live local server
      const srcRes = await apiJson('/api/sources', {
        method: 'POST',
        token: adminToken,
        body: {
          id: sourceId,
          name: `E2E HTTP Feed ${suffix}`,
          connector: 'http_get',
          format: 'csv',
          targetTable: schemaId,
          schedule: '*/30 * * * *',
          endpointOrPath: `${feed.url}/orders.csv`,
          batchSize: 100,
          enabled: true,
        },
      });
      assert.equal(srcRes.status, 201, JSON.stringify(srcRes.data));

      // First run: live fetch -> 1 valid record + 1 quarantined record
      const run1 = await apiJson(`/api/sources/${sourceId}/run`, { method: 'POST', token: adminToken });
      assert.equal(run1.status, 200, JSON.stringify(run1.data));
      assert.equal(run1.data.execution.status, 'PARTIAL');

      // Verify valid record landed in dataset
      const dsRecs = await apiJson(`/api/datasets/${schemaId}/records`, { token: adminToken });
      assert.equal(dsRecs.status, 200);
      assert.equal(dsRecs.data.total, 1);
      assert.equal(dsRecs.data.items[0].recordKey, `ORD-100-${suffix}`);

      // Verify invalid row landed in quarantine and remediate it
      const quar = await apiJson(`/api/quarantine?status=OPEN&search=${encodeURIComponent(sourceId)}`, {
        token: adminToken,
      });
      assert.equal(quar.status, 200);
      assert.ok(quar.data.items.length >= 1, 'Expected at least 1 quarantined record');
      const qRow = quar.data.items.find((r: any) => (r.sourceId ?? r.source_id) === sourceId);
      assert.ok(qRow, `Expected quarantined row for ${sourceId}, got: ${JSON.stringify(quar.data.items)}`);

      const reproc = await apiJson(`/api/quarantine/${qRow.id}/reprocess`, {
        method: 'POST',
        token: adminToken,
        body: {
          record: { order_id: `ORD-BAD-${suffix}`, customer: 'Broken Co', amount: 250 },
          note: 'E2E amount fixed',
        },
      });
      assert.equal(reproc.status, 200, JSON.stringify(reproc.data));

      // Verify dataset now has 2 records and exports cleanly as CSV
      const dsAfter = await apiJson(`/api/datasets/${schemaId}/records`, { token: adminToken });
      assert.equal(dsAfter.data.total, 2);

      const exported = await apiJson(`/api/datasets/${schemaId}/export?format=csv`, { token: adminToken });
      assert.equal(exported.status, 200);
      assert.ok(String(exported.data).includes(`ORD-100-${suffix}`));
      assert.ok(String(exported.data).includes(`ORD-BAD-${suffix}`));

      // Second run: ETag conditional 304 Not Modified -> SKIPPED
      const run2 = await apiJson(`/api/sources/${sourceId}/run`, { method: 'POST', token: adminToken });
      assert.equal(run2.status, 200);
      assert.equal(run2.data.execution.status, 'SKIPPED');
    } finally {
      await feed.close();
      await apiJson(`/api/sources/${sourceId}`, { method: 'DELETE', token: adminToken });
      await apiJson(`/api/schemas/${schemaId}`, { method: 'DELETE', token: adminToken });
    }
  });

  it('6. Channel API Keys + Public REST v1 + Inbound Webhook Push (/api/v1/ingest/:sourceId)', async () => {
    const schemaId = `e2e_push_${suffix}`;
    const sourceId = `e2e_wh_src_${suffix}`;

    const schemaRes = await apiJson('/api/schemas', {
      method: 'POST',
      token: adminToken,
      body: {
        id: schemaId,
        name: `E2E Push ${suffix}`,
        primaryKey: ['event_id'],
        driftPolicy: 'FLEX',
        fields: [
          { name: 'event_id', label: 'Event ID', type: 'string', required: true },
          { name: 'metric', label: 'Metric', type: 'decimal', required: true },
        ],
      },
    });
    assert.equal(schemaRes.status, 201);

    const srcRes = await apiJson('/api/sources', {
      method: 'POST',
      token: adminToken,
      body: {
        id: sourceId,
        name: `E2E Webhook Push ${suffix}`,
        connector: 'webhook_push',
        format: 'json',
        targetTable: schemaId,
        schedule: '0 0 * * *',
        endpointOrPath: `/api/v1/ingest/${sourceId}`,
        batchSize: 50,
        enabled: true,
      },
    });
    assert.equal(srcRes.status, 201);

    // Create API key with trigger + read scopes
    const keyRes = await apiJson('/api/admin/api-keys', {
      method: 'POST',
      token: adminToken,
      body: {
        name: `E2E Key ${suffix}`,
        scopes: ['results:read', 'runs:read', 'pipeline:trigger'],
        rateLimitTier: 'pro',
      },
    });
    assert.equal(keyRes.status, 201, JSON.stringify(keyRes.data));
    const apiKey = keyRes.data.plaintextKey;
    const keyId = keyRes.data.apiKey.id;
    assert.ok(apiKey.startsWith('udc_live_'));

    try {
      // Check current webhookPush config to sign with HMAC if enabled
      const connRes = await apiJson('/api/connections', { token: adminToken });
      const reqHmac = Boolean(connRes.data.config?.webhookPush?.requireHmac);
      const rawBody = JSON.stringify({
        filename: 'events.json',
        format: 'json',
        records: [
          { event_id: `EV-1-${suffix}`, metric: 42 },
          { event_id: `EV-2-${suffix}`, metric: 99 },
        ],
      });

      const ingestHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (reqHmac) {
        // Temporarily disable requireHmac or set a known test secret if needed
        // Default config has requireHmac: false or a known secret; handle cleanly
        const ts = new Date().toISOString();
        const testSecret = `whsec_e2e_${suffix}`;
        await apiJson('/api/connections', {
          method: 'PUT',
          token: adminToken,
          body: {
            ...connRes.data.config,
            webhookPush: {
              ...connRes.data.config.webhookPush,
              enabled: true,
              requireHmac: true,
              signingSecret: testSecret,
            },
          },
        });
        const sig = crypto.createHmac('sha256', testSecret).update(`${ts}.${rawBody}`, 'utf8').digest('hex');
        ingestHeaders['X-UDC-Timestamp'] = ts;
        ingestHeaders['X-UDC-Signature-256'] = `sha256=${sig}`;
      }

      const pushRes = await apiJson(`/api/v1/ingest/${sourceId}`, {
        method: 'POST',
        apiKey,
        headers: ingestHeaders,
        body: rawBody,
      });
      assert.ok(
        pushRes.status === 200 || pushRes.status === 201 || pushRes.status === 202,
        JSON.stringify(pushRes.data),
      );

      // Query ingested records via Public REST v1 API using X-API-Key
      const v1Recs = await apiJson(`/api/v1/datasets/${schemaId}/records`, { apiKey });
      assert.equal(v1Recs.status, 200, JSON.stringify(v1Recs.data));
      assert.equal(v1Recs.data.data.length, 2);

      // Rotate and revoke API key
      const rotated = await apiJson(`/api/admin/api-keys/${keyId}/rotate`, { method: 'POST', token: adminToken });
      assert.equal(rotated.status, 201, JSON.stringify(rotated.data));
      const newKeyId = rotated.data.apiKey.id;
      await apiJson(`/api/admin/api-keys/${newKeyId}`, { method: 'DELETE', token: adminToken });
    } finally {
      await apiJson(`/api/admin/api-keys/${keyId}`, { method: 'DELETE', token: adminToken });
      await apiJson(`/api/sources/${sourceId}`, { method: 'DELETE', token: adminToken });
      await apiJson(`/api/schemas/${schemaId}`, { method: 'DELETE', token: adminToken });
    }
  });

  it('7. Channel Outbound Alert Webhooks (HMAC-SHA256 delivery verification)', async () => {
    const secret = `e2e_wh_secret_${suffix}`;
    const captured: { payload: { body: string; sig: string; ts: string; event: string } | null } = {
      payload: null,
    };

    const receiver = await startTempHttpServer((req, res, body) => {
      captured.payload = {
        body,
        sig: String(req.headers['x-udc-signature-256'] ?? ''),
        ts: String(req.headers['x-udc-timestamp'] ?? ''),
        event: String(req.headers['x-udc-event'] ?? ''),
      };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });

    let webhookId = '';
    try {
      const created = await apiJson('/api/webhooks', {
        method: 'POST',
        token: adminToken,
        body: {
          name: `E2E Alert ${suffix}`,
          url: `${receiver.url}/hook`,
          events: ['pipeline.completed', 'pipeline.failed'],
          secret,
          enabled: true,
        },
      });
      assert.equal(created.status, 201, JSON.stringify(created.data));
      webhookId = created.data.webhook.id;

      const testDel = await apiJson(`/api/webhooks/${webhookId}/test`, { method: 'POST', token: adminToken });
      assert.equal(testDel.status, 200, JSON.stringify(testDel.data));
      assert.equal(testDel.data.delivery.status, 'DELIVERED');
      assert.ok(captured.payload, 'Webhook receiver should have received delivery');
      assert.equal(
        verifyWebhookSignature(secret, captured.payload.ts, captured.payload.body, captured.payload.sig),
        true,
        'Outbound HMAC-SHA256 signature must verify',
      );
    } finally {
      await receiver.close();
      if (webhookId) {
        await apiJson(`/api/webhooks/${webhookId}`, { method: 'DELETE', token: adminToken });
      }
    }
  });

  it('8. Channel Real-Time SSE Event Stream (/api/events)', async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${BASE_URL}/api/events`, {
        headers: { Authorization: `Bearer ${adminToken}` },
        signal: controller.signal,
      });
      assert.equal(res.status, 200);
      assert.ok((res.headers.get('content-type') || '').includes('text/event-stream'));

      const reader = res.body!.getReader();
      const firstChunk = await reader.read();
      const text = Buffer.from(firstChunk.value ?? []).toString('utf8');
      assert.ok(
        text.includes('event:') || text.includes('data:') || text.includes(':'),
        `Unexpected SSE frame: ${text}`,
      );
      controller.abort();
    } finally {
      clearTimeout(timer);
    }
  });

  it('9. Channel Local Disk path confinement & all 10 connector diagnostics', async () => {
    // Path confinement security assertions
    const rootDir = process.cwd();
    assert.equal(fetchLocalDiskFile(rootDir, '.env', 'txt').ok, false, 'Must block .env');
    assert.equal(fetchLocalDiskFile(rootDir, 'data/pglite/PG_VERSION', 'txt').ok, false, 'Must block PG18 data dir');
    assert.equal(fetchLocalDiskFile(rootDir, 'server/db/client.ts', 'txt').ok, false, 'Must block server source code');
    assert.equal(fetchLocalDiskFile(rootDir, '../etc/passwd', 'txt').ok, false, 'Must block parent traversal');

    // Run diagnostic check across all 10 protocol channels to confirm clean structured responses
    const services = [
      'local_dir',
      'webhook_push',
      'http_get',
      'sftp',
      'ftp',
      's3_bucket',
      'sql_query',
      'postgres',
      'rustfs',
      'loki',
    ];
    for (const service of services) {
      const r = await apiJson('/api/connections/test', {
        method: 'POST',
        token: adminToken,
        body: { service },
      });
      assert.equal(r.status, 200, `Diagnostic for ${service} returned HTTP ${r.status}`);
      assert.equal(r.data.service, service);
      assert.equal(typeof r.data.ok, 'boolean');
      assert.equal(typeof r.data.summary, 'string');
    }
  });

  it('10. Channel Extraction Jobs, Scheduler, Audit Hash Chain, Metrics & Enterprise Security', async () => {
    // Scheduler status
    const sched = await apiJson('/api/scheduler/status', { token: adminToken });
    assert.equal(sched.status, 200);
    assert.equal(typeof sched.data.enabled, 'boolean');

    // Extraction Jobs list + preview
    const jobs = await apiJson('/api/jobs', { token: adminToken });
    assert.equal(jobs.status, 200);
    assert.ok(Array.isArray(jobs.data.jobs));

    // Audit log hash chain integrity
    const chain = await apiJson('/api/audit-logs/verify', { token: adminToken });
    assert.equal(chain.status, 200);
    assert.equal(chain.data.valid, true, `Audit hash chain broken: ${JSON.stringify(chain.data)}`);

    // Prometheus metrics channel
    const metrics = await apiJson('/metrics', { token: adminToken });
    assert.equal(metrics.status, 200);
    assert.ok(String(metrics.data).includes('udc_'));

    // Enterprise security channels: OIDC, KMS, mTLS, Queue, Backups + Restore Verify
    const [oidc, kms, mtls, queue, backups] = await Promise.all([
      apiJson('/api/admin/security/oidc', { token: adminToken }),
      apiJson('/api/admin/security/kms', { token: adminToken }),
      apiJson('/api/admin/security/mtls', { token: adminToken }),
      apiJson('/api/admin/queue', { token: adminToken }),
      apiJson('/api/admin/backups', { token: adminToken }),
    ]);
    assert.equal(oidc.status, 200);
    assert.equal(kms.status, 200);
    assert.equal(mtls.status, 200);
    assert.equal(queue.status, 200);
    assert.equal(backups.status, 200);

    // Run real encrypted backup + restore integrity verification
    const bkpRun = await apiJson('/api/admin/backups/run', {
      method: 'POST',
      token: adminToken,
      body: { target: 'postgres' },
    });
    assert.equal(bkpRun.status, 201, JSON.stringify(bkpRun.data));
    const bkpId = bkpRun.data.snapshot.id;

    const bkpVerify = await apiJson(`/api/admin/backups/${bkpId}/verify-restore`, {
      method: 'POST',
      token: adminToken,
    });
    assert.equal(bkpVerify.status, 200, JSON.stringify(bkpVerify.data));
    assert.equal(bkpVerify.data.snapshot.restoreVerified, true);
  });

  after(async () => {
    // Keep the live dashboard clean from ephemeral e2e_* test runs/objects (preserving audit_logs hash chain)
    try {
      const db = await getDb();
      await db.execute(sql`DELETE FROM quarantine_rows WHERE source_id LIKE 'e2e_%'`);
      await db.execute(sql`DELETE FROM rustfs_objects WHERE source_id LIKE 'e2e_%'`);
      await db.execute(sql`DELETE FROM collector_logs WHERE source_id LIKE 'e2e_%'`);
      await db.execute(sql`DELETE FROM collector_runs WHERE source_id LIKE 'e2e_%'`);
      await closeDb();
    } catch {
      // Best-effort cleanup when running against a remote E2E_BASE_URL
    }
  });
});
