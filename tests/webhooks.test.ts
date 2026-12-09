import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';
import { verifyWebhookSignature } from '../server/crypto.js';
import { DEFAULT_WORKSPACE_ID } from '../server/db/migrate.js';
import { webhookManager } from '../server/webhooks.js';

async function withFreshPg18<T>(fn: () => Promise<T>): Promise<T> {
  const prevDbUrl = process.env.DATABASE_URL;
  const prevDsn = process.env.COLLECTOR_POSTGRES_DSN;
  const prevPglite = process.env.PGLITE_DATA_DIR;
  const prevSeed = process.env.SEED_DEMO_TABLES;
  delete process.env.DATABASE_URL;
  delete process.env.COLLECTOR_POSTGRES_DSN;
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SEED_DEMO_TABLES = 'true';
  const { closeDb } = await import('../server/db/client.js');
  const { runMigrations } = await import('../server/db/migrate.js');
  await closeDb();
  try {
    await runMigrations({ seedDemoTables: true });
    return await fn();
  } finally {
    await closeDb();
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    if (prevDsn === undefined) delete process.env.COLLECTOR_POSTGRES_DSN;
    else process.env.COLLECTOR_POSTGRES_DSN = prevDsn;
    if (prevPglite === undefined) delete process.env.PGLITE_DATA_DIR;
    else process.env.PGLITE_DATA_DIR = prevPglite;
    if (prevSeed === undefined) delete process.env.SEED_DEMO_TABLES;
    else process.env.SEED_DEMO_TABLES = prevSeed;
  }
}

describe('WebhookManager (SSRF protection, CRUD, HMAC-SHA256 delivery)', () => {
  it('blocks metadata SSRF URLs and invalid protocols on create/update', async () => {
    await withFreshPg18(async () => {
      await assert.rejects(
        () =>
          webhookManager.createWebhook(DEFAULT_WORKSPACE_ID, {
            name: 'AWS Metadata SSRF',
            url: 'http://169.254.169.254/latest/meta-data/',
            events: ['pipeline.failed'],
          }),
        /URL webhook non consentito/,
      );

      await assert.rejects(
        () =>
          webhookManager.createWebhook(DEFAULT_WORKSPACE_ID, {
            name: 'File Protocol',
            url: 'file:///etc/passwd',
            events: ['pipeline.failed'],
          }),
        /URL webhook non consentito/,
      );

      await assert.rejects(
        () =>
          webhookManager.createWebhook(DEFAULT_WORKSPACE_ID, {
            name: 'Empty Events',
            url: 'https://hooks.example.com/events',
            events: [],
          }),
        /Seleziona almeno un evento/,
      );
    });
  });

  it('delivers signed HMAC-SHA256 payloads, logs deliveries, and handles HTTP failures & SSRF blocks', async () => {
    await withFreshPg18(async () => {
      const received: Array<{ headers: http.IncomingHttpHeaders; body: string }> = [];
      let respondStatus = 200;

      const server = http.createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c) => chunks.push(Buffer.from(c)));
        req.on('end', () => {
          received.push({
            headers: req.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
          res.statusCode = respondStatus;
          res.end(respondStatus === 200 ? '{"ok":true}' : 'downstream error');
        });
      });

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as AddressInfo;
      const endpointUrl = `http://127.0.0.1:${port}/webhook`;
      const signingSecret = 'whsec_test_signing_key_2026';

      try {
        const created = await webhookManager.createWebhook(DEFAULT_WORKSPACE_ID, {
          name: 'Local Verification Sink',
          url: endpointUrl,
          events: ['pipeline.failed', 'pipeline.completed'],
          secret: signingSecret,
          enabled: true,
        });

        assert.equal(created.hasSecret, true);
        assert.equal(created.enabled, true);

        // Dispatch matching event -> must sign with HMAC-SHA256
        await webhookManager.dispatchEvent(DEFAULT_WORKSPACE_ID, 'pipeline.failed', {
          sourceId: 'src_erp',
          reason: 'contract_violation',
        });

        assert.equal(received.length, 1);
        const first = received[0];
        assert.equal(first.headers['x-udc-event'], 'pipeline.failed');
        const tsHeader = String(first.headers['x-udc-timestamp'] ?? '');
        const sigHeader = String(first.headers['x-udc-signature-256'] ?? '');
        assert.ok(tsHeader.length > 0, 'expected X-UDC-Timestamp header');
        assert.ok(sigHeader.startsWith('sha256='), 'expected sha256= signature prefix');
        assert.equal(
          verifyWebhookSignature(signingSecret, tsHeader, first.body, sigHeader),
          true,
          'HMAC-SHA256 signature must verify against raw body and timestamp',
        );

        // Simulate 500 downstream failure
        respondStatus = 500;
        const stored = await webhookManager.getWebhookById(DEFAULT_WORKSPACE_ID, created.id);
        assert.ok(stored);
        const failedDelivery = await webhookManager.deliverSingle(DEFAULT_WORKSPACE_ID, stored, 'pipeline.completed', {
          runId: 'run-fail',
        });
        assert.equal(failedDelivery.status, 'FAILED');
        assert.equal(failedDelivery.httpStatus, 500);

        // Simulate SSRF block at delivery time even if URL mutated
        const blockedDelivery = await webhookManager.deliverSingle(
          DEFAULT_WORKSPACE_ID,
          { ...stored, url: 'http://metadata.google.internal/computeMetadata/v1/' },
          'pipeline.failed',
          { test: true },
        );
        assert.equal(blockedDelivery.status, 'BLOCKED_SSRF');

        // Verify persisted delivery history
        const history = await webhookManager.listDeliveries(DEFAULT_WORKSPACE_ID, 1, 10);
        assert.ok(history.total >= 3);
        const statuses = history.items.map((d) => d.status);
        assert.ok(statuses.includes('DELIVERED'));
        assert.ok(statuses.includes('FAILED'));
        assert.ok(statuses.includes('BLOCKED_SSRF'));

        // Update + delete cleanup
        const updated = await webhookManager.updateWebhook(DEFAULT_WORKSPACE_ID, created.id, {
          name: 'Updated Sink',
          enabled: false,
        });
        assert.equal(updated?.name, 'Updated Sink');
        assert.equal(updated?.enabled, false);

        const deleted = await webhookManager.deleteWebhook(DEFAULT_WORKSPACE_ID, created.id);
        assert.equal(deleted, true);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  });
});
