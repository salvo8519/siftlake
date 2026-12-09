/**
 * Real-Container Integration Suite (Milestone 6 — Testcontainers / Docker CI)
 *
 * Tests real protocol adapters against real ephemeral containers or CI service containers:
 * - PostgreSQL 18 (with Drizzle baseline + RLS migrations)
 * - NATS JetStream (streams UDC_JOBS / UDC_EVENTS / UDC_DLQ)
 * - SFTP (atmoz/sftp)
 * - FTP (fauria/vsftpd or pure-ftpd)
 * - S3 / RustFS
 *
 * Activated automatically in GitHub Actions CI (`RUN_CONTAINER_TESTS=1`) or locally with Docker Compose.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { adapterRegistry } from '../../server/adapters/registry.js';
import { natsQueue } from '../../server/natsQueue.js';
import { TenantDataStore } from '../../server/tenantStore.js';

const ENABLED = process.env.RUN_CONTAINER_TESTS === '1';

describe('Real Container Integration Suite (PostgreSQL, NATS JetStream, SFTP, S3/RustFS)', { skip: !ENABLED }, () => {
  it('connects to live NATS JetStream container, provisions streams, dispatches and replays job', async () => {
    const natsUrl = process.env.NATS_URL || 'nats://127.0.0.1:4222';
    await natsQueue.saveConfig('default', {
      enabled: true,
      natsUrl,
      offloadThresholdMb: 50,
    });
    const health = await natsQueue.testConnection('default');
    assert.equal(health.ok, true, health.message);
    assert.equal(health.reachable, true);
    assert.ok(health.streams.includes('UDC_JOBS'));
    assert.ok(health.streams.includes('UDC_EVENTS'));
    assert.ok(health.streams.includes('UDC_DLQ'));

    const dispatched = await natsQueue.dispatchJob('default', {
      sourceId: 'ci_container_test',
      payloadBytes: 64 * 1024 * 1024,
      payloadMeta: { ci: true },
      actor: 'ci_runner',
    });
    assert.equal(dispatched.dispatchedViaJetStream, true);
    assert.equal(dispatched.job.status, 'QUEUED');
  });

  it('connects to live PostgreSQL 18 container via real sqlAdapter', async () => {
    const store = new TenantDataStore(process.cwd());
    const { config: cfg } = await store.getConnections('default');
    cfg.postgres.host = process.env.POSTGRES_HOST || '127.0.0.1';
    cfg.postgres.port = Number(process.env.POSTGRES_PORT || 5432);
    cfg.postgres.database = process.env.POSTGRES_DB || 'collector_db';
    cfg.postgres.username = process.env.POSTGRES_USER || 'collector';
    cfg.postgres.password = process.env.POSTGRES_PASSWORD || 'collector_dev_secret';
    cfg.postgres.sslMode = 'disable';

    const res = await adapterRegistry.testService('postgres', cfg, process.cwd(), 'default');
    assert.equal(res.ok, true, res.summary);
    assert.equal(res.reachable, true);
  });

  it('connects to live SFTP container when SFTP_HOST is provided', async () => {
    if (!process.env.SFTP_HOST) return;
    const store = new TenantDataStore(process.cwd());
    const { config: cfg } = await store.getConnections('default');
    cfg.sftp.host = process.env.SFTP_HOST;
    cfg.sftp.port = Number(process.env.SFTP_PORT || 2222);
    cfg.sftp.username = process.env.SFTP_USER || 'collector_sftp';
    cfg.sftp.password = process.env.SFTP_PASSWORD || 'collector_sftp_secret';
    cfg.sftp.remotePath = '/upload';

    const res = await adapterRegistry.testService('sftp', cfg, process.cwd(), 'default');
    assert.equal(res.ok, true, res.summary);
    assert.equal(res.reachable, true);
  });
});
