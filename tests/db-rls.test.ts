import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { and, eq } from 'drizzle-orm';
import { closeDbHandle, createDbHandle, type DbHandle, resolveDatabaseUrl } from '../server/db/client.js';
import { probeStorageRuntime } from '../server/db/health.js';
import { runMigrations } from '../server/db/migrate.js';
import { withAnonymousRlsTx, withSystemTx, withTenantTx } from '../server/db/rls.js';
import {
  auditLogs,
  collectorRuns,
  collectorSources,
  consoleRoles,
  datasetRecords,
  datasetSchemas,
  encryptionKeys,
  quarantineRows,
  realEstateAssets,
  tenants,
} from '../server/db/schema/index.js';

function extractPgErrorCode(err: unknown): string | undefined {
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth++) {
    const rec = current as { code?: unknown; cause?: unknown };
    if (typeof rec.code === 'string' && rec.code.length > 0) {
      return rec.code;
    }
    current = rec.cause;
  }
  return undefined;
}

function extractErrorMessage(err: unknown): string {
  const parts: string[] = [];
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth++) {
    const rec = current as { message?: unknown; cause?: unknown };
    if (typeof rec.message === 'string') {
      parts.push(rec.message);
    }
    current = rec.cause;
  }
  return parts.join(' | ');
}

describe('PostgreSQL 18 Migrations, Dual-Driver & Real RLS Policy Suite', () => {
  const externalDbUrl = resolveDatabaseUrl();
  const useLivePostgres = Boolean(externalDbUrl);
  const runSuffix = crypto.randomUUID().slice(0, 8);
  const tenantA = `rls-tenant-a-${runSuffix}`;
  const tenantB = `rls-tenant-b-${runSuffix}`;
  const runIdA = crypto.randomUUID();
  const runIdB = crypto.randomUUID();

  let handle: DbHandle;

  before(async () => {
    handle = useLivePostgres
      ? await createDbHandle({ databaseUrl: externalDbUrl, forceDriver: 'postgresql' })
      : await createDbHandle({ pgliteDataDir: 'memory://', forceDriver: 'pglite' });

    const firstMig = await runMigrations({ handle, seedDemoTables: true });
    assert.ok(firstMig.migrationsAppliedCount >= 2, 'Expected baseline + RLS migrations to be applied');
    assert.match(firstMig.serverVersion, /PostgreSQL 18\./, `Expected PostgreSQL 18, got: ${firstMig.serverVersion}`);

    // Idempotency check: re-running migrations on an already-migrated DB must be a clean no-op
    const secondMig = await runMigrations({ handle, seedDemoTables: true });
    assert.equal(secondMig.migrationsAppliedCount, firstMig.migrationsAppliedCount);

    await withSystemTx(handle.db, async (tx) => {
      await tx
        .insert(tenants)
        .values([
          { id: tenantA, slug: tenantA, name: 'Tenant Alpha' },
          { id: tenantB, slug: tenantB, name: 'Tenant Beta' },
        ])
        .onConflictDoNothing();

      await tx
        .insert(encryptionKeys)
        .values({
          version: 9001,
          provider: 'local_env',
          salt: 'test-salt-do-not-expose-to-collector-app',
          active: false,
          createdBy: 'rls-test',
        })
        .onConflictDoNothing();
    });
  });

  after(async () => {
    if (handle) {
      if (useLivePostgres) {
        await withSystemTx(handle.db, async (tx) => {
          await tx.delete(tenants).where(eq(tenants.id, tenantA));
          await tx.delete(tenants).where(eq(tenants.id, tenantB));
          await tx.delete(encryptionKeys).where(eq(encryptionKeys.version, 9001));
        });
      }
      await closeDbHandle(handle);
    }
  });

  it('probeStorageRuntime reports truthful PG 18 engine, applied migrations, and enforced RLS', async () => {
    const status = await probeStorageRuntime(handle);
    assert.equal(status.driver, useLivePostgres ? 'postgresql' : 'pglite');
    assert.equal(status.activeEngine, useLivePostgres ? 'postgresql-18-rls' : 'pglite-pg18-rls');
    assert.match(status.serverVersion, /PostgreSQL 18\./);
    assert.equal(status.rlsEnforced, true);
    assert.equal(status.rlsRole, 'collector_app');
    assert.equal(status.rlsSessionVariable, 'app.tenant_id');
    assert.ok(status.rlsProtectedTables >= 29, `Expected >=29 forced-RLS tables, got ${status.rlsProtectedTables}`);
    assert.ok(status.migrationsAppliedCount >= 2);
    assert.ok(status.migrationsApplied.includes('0000_baseline'));
    assert.ok(status.migrationsApplied.includes('0001_rls_and_roles'));
  });

  it('isolates reads and writes across tenants with native UUID run_id on core and demo tables', async () => {
    await withTenantTx(handle.db, tenantA, async (tx) => {
      await tx.insert(collectorSources).values({
        id: 'src-alpha',
        tenantId: tenantA,
        name: 'Alpha CSV Feed',
        connector: 'http',
        format: 'csv',
        targetTable: 'dataset_records',
        conflictKey: 'id',
      });
      await tx.insert(collectorRuns).values({
        runId: runIdA,
        tenantId: tenantA,
        sourceId: 'src-alpha',
        payloadSha256: 'sha256-alpha',
        status: 'SUCCESS',
        rowsRead: 10,
        rowsValid: 9,
        rowsQuarantined: 1,
      });
      await tx.insert(quarantineRows).values({
        tenantId: tenantA,
        runId: runIdA,
        sourceId: 'src-alpha',
        rowIndex: 4,
        errorCode: 'TYPE_MISMATCH',
        errorDetail: 'invalid numeric price',
        rawRecord: { price: 'N/A' },
      });
      await tx.insert(datasetSchemas).values({
        tenantId: tenantA,
        id: 'ds-alpha',
        name: 'Alpha Contract',
      });
      await tx.insert(datasetRecords).values({
        tenantId: tenantA,
        datasetId: 'ds-alpha',
        recordKey: 'rec-1',
        data: { secret: 'alpha-only' },
        sourceId: 'src-alpha',
        sourceRunId: runIdA,
      });
      await tx.insert(auditLogs).values({
        tenantId: tenantA,
        actorId: 'usr-a',
        actorUsername: 'alice',
        actorRole: 'platform_admin',
        action: 'source.created',
        resourceType: 'source',
        resourceId: 'src-alpha',
      });
      await tx.insert(realEstateAssets).values({
        tenantId: tenantA,
        assetCode: 'RE-A-001',
        municipalityCode: 'MI',
        zoneCode: 'Z1',
        propertyType: 'residential',
        areaSqm: 95.5,
        priceEur: 420000,
        quoteDate: '2026-12-01',
        sourceRunId: runIdA,
      });
    });

    await withTenantTx(handle.db, tenantB, async (tx) => {
      await tx.insert(collectorSources).values({
        id: 'src-beta',
        tenantId: tenantB,
        name: 'Beta JSON Feed',
        connector: 'sftp',
        format: 'json',
        targetTable: 'dataset_records',
        conflictKey: 'id',
      });
      await tx.insert(collectorRuns).values({
        runId: runIdB,
        tenantId: tenantB,
        sourceId: 'src-beta',
        payloadSha256: 'sha256-beta',
        status: 'SUCCESS',
        rowsRead: 20,
        rowsValid: 20,
        rowsQuarantined: 0,
      });
      await tx.insert(realEstateAssets).values({
        tenantId: tenantB,
        assetCode: 'RE-B-001',
        municipalityCode: 'RM',
        zoneCode: 'Z2',
        propertyType: 'commercial',
        areaSqm: 180,
        priceEur: 890000,
        quoteDate: '2026-12-01',
        sourceRunId: runIdB,
      });
    });

    // Verify Tenant A sees ONLY Tenant A rows across every table (no WHERE tenant_id filter!)
    await withTenantTx(handle.db, tenantA, async (tx) => {
      const visibleTenants = await tx.select().from(tenants);
      assert.deepEqual(
        visibleTenants.map((r) => r.id),
        [tenantA],
      );

      const visibleSources = await tx.select().from(collectorSources);
      assert.deepEqual(
        visibleSources.map((r) => r.id),
        ['src-alpha'],
      );

      const visibleRuns = await tx.select().from(collectorRuns);
      assert.deepEqual(
        visibleRuns.map((r) => r.runId),
        [runIdA],
      );

      const visibleQuarantine = await tx.select().from(quarantineRows);
      assert.equal(visibleQuarantine.length, 1);
      assert.equal(visibleQuarantine[0].runId, runIdA);

      const visibleRecords = await tx.select().from(datasetRecords);
      assert.equal(visibleRecords.length, 1);
      assert.equal(visibleRecords[0].sourceRunId, runIdA);

      const visibleAssets = await tx.select().from(realEstateAssets);
      assert.deepEqual(
        visibleAssets.map((r) => r.assetCode),
        ['RE-A-001'],
      );
    });

    // Verify Tenant B sees ONLY Tenant B rows and zero Tenant A data
    await withTenantTx(handle.db, tenantB, async (tx) => {
      const visibleSources = await tx.select().from(collectorSources);
      assert.deepEqual(
        visibleSources.map((r) => r.id),
        ['src-beta'],
      );

      const visibleRuns = await tx.select().from(collectorRuns);
      assert.deepEqual(
        visibleRuns.map((r) => r.runId),
        [runIdB],
      );

      const visibleQuarantine = await tx.select().from(quarantineRows);
      assert.equal(visibleQuarantine.length, 0);

      const visibleAudit = await tx.select().from(auditLogs);
      assert.equal(visibleAudit.length, 0);

      const visibleAssets = await tx.select().from(realEstateAssets);
      assert.deepEqual(
        visibleAssets.map((r) => r.assetCode),
        ['RE-B-001'],
      );
    });
  });

  it('fails closed when app.tenant_id is empty or unset (anonymous RLS transaction)', async () => {
    await withAnonymousRlsTx(handle.db, async (tx) => {
      assert.equal((await tx.select().from(tenants)).length, 0);
      assert.equal((await tx.select().from(collectorSources)).length, 0);
      assert.equal((await tx.select().from(collectorRuns)).length, 0);
      assert.equal((await tx.select().from(datasetRecords)).length, 0);
      assert.equal((await tx.select().from(auditLogs)).length, 0);
      assert.equal((await tx.select().from(realEstateAssets)).length, 0);
    });

    await assert.rejects(
      () =>
        withAnonymousRlsTx(handle.db, async (tx) => {
          await tx.insert(collectorSources).values({
            id: 'src-anon-blocked',
            tenantId: tenantA,
            name: 'Should Fail',
            connector: 'http',
            format: 'csv',
            targetTable: 'dataset_records',
            conflictKey: 'id',
          });
        }),
      (err) => {
        assert.equal(extractPgErrorCode(err), '42501');
        return true;
      },
    );

    await assert.rejects(() => withTenantTx(handle.db, '   ', async () => 'nope'), /requires a non-empty tenantId/);
  });

  it('blocks cross-tenant INSERT, UPDATE, and DELETE attempts under collector_app', async () => {
    // 1. Cross-tenant INSERT by Tenant A targeting Tenant B must raise 42501 (WITH CHECK)
    await assert.rejects(
      () =>
        withTenantTx(handle.db, tenantA, async (tx) => {
          await tx.insert(collectorSources).values({
            id: 'src-forged',
            tenantId: tenantB,
            name: 'Forged Cross-Tenant Source',
            connector: 'http',
            format: 'csv',
            targetTable: 'dataset_records',
            conflictKey: 'id',
          });
        }),
      (err) => {
        assert.equal(extractPgErrorCode(err), '42501');
        return true;
      },
    );

    // 2. Cross-tenant UPDATE attempting to steal/reassign own row to Tenant B raises 42501
    await assert.rejects(
      () =>
        withTenantTx(handle.db, tenantA, async (tx) => {
          await tx
            .update(collectorSources)
            .set({ tenantId: tenantB })
            .where(and(eq(collectorSources.tenantId, tenantA), eq(collectorSources.id, 'src-alpha')));
        }),
      (err) => {
        assert.equal(extractPgErrorCode(err), '42501');
        return true;
      },
    );

    // 3. Cross-tenant UPDATE and DELETE targeting Tenant B's existing row affect 0 rows (hidden by USING)
    await withTenantTx(handle.db, tenantA, async (tx) => {
      const updated = await tx
        .update(collectorSources)
        .set({ name: 'Hijacked' })
        .where(eq(collectorSources.id, 'src-beta'))
        .returning({ id: collectorSources.id });
      assert.equal(updated.length, 0);

      const deleted = await tx
        .delete(collectorSources)
        .where(eq(collectorSources.id, 'src-beta'))
        .returning({ id: collectorSources.id });
      assert.equal(deleted.length, 0);
    });

    // Confirm Tenant B's source is completely untouched
    await withTenantTx(handle.db, tenantB, async (tx) => {
      const rows = await tx.select().from(collectorSources).where(eq(collectorSources.id, 'src-beta'));
      assert.equal(rows.length, 1);
      assert.equal(rows[0].name, 'Beta JSON Feed');
    });
  });

  it('enforces append-only audit_logs and denies collector_app access to encryption_keys', async () => {
    await assert.rejects(
      () =>
        withTenantTx(handle.db, tenantA, async (tx) => {
          await tx.update(auditLogs).set({ action: 'tampered' });
        }),
      (err) => {
        assert.equal(extractPgErrorCode(err), '42501');
        return true;
      },
    );

    await assert.rejects(
      () =>
        withTenantTx(handle.db, tenantA, async (tx) => {
          await tx.delete(auditLogs);
        }),
      (err) => {
        assert.equal(extractPgErrorCode(err), '42501');
        return true;
      },
    );

    await assert.rejects(
      () =>
        withTenantTx(handle.db, tenantA, async (tx) => {
          await tx.select().from(encryptionKeys);
        }),
      (err) => {
        assert.equal(extractPgErrorCode(err), '42501');
        return true;
      },
    );
  });

  it('enforces PostgreSQL triggers preventing system role deletion and platform_admin permission stripping', async () => {
    await assert.rejects(
      () =>
        withSystemTx(handle.db, async (tx) => {
          await tx.delete(consoleRoles).where(eq(consoleRoles.code, 'platform_admin'));
        }),
      (err) => {
        assert.equal(extractPgErrorCode(err), '42501');
        assert.match(extractErrorMessage(err), /DB_POLICY_VIOLATION/);
        return true;
      },
    );

    await assert.rejects(
      () =>
        withSystemTx(handle.db, async (tx) => {
          await tx
            .update(consoleRoles)
            .set({ permissions: ['results:read'] })
            .where(eq(consoleRoles.code, 'platform_admin'));
        }),
      (err) => {
        assert.equal(extractPgErrorCode(err), '42501');
        assert.match(extractErrorMessage(err), /DB_POLICY_VIOLATION/);
        return true;
      },
    );
  });

  it('persists PGlite data across close/reopen and blocks concurrent lockfile contention', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'siftlake-pglite-persist-'));
    const persistedTenant = `persist-${runSuffix}`;
    let firstHandle: DbHandle | null = null;
    let reopenedHandle: DbHandle | null = null;

    try {
      firstHandle = await createDbHandle({ pgliteDataDir: tmpDir, forceDriver: 'pglite' });
      await runMigrations({ handle: firstHandle, seedDemoTables: false });

      await withSystemTx(firstHandle.db, async (tx) => {
        await tx.insert(tenants).values({
          id: persistedTenant,
          slug: persistedTenant,
          name: 'Persisted Workspace',
        });
      });

      await withTenantTx(firstHandle.db, persistedTenant, async (tx) => {
        await tx.insert(collectorSources).values({
          id: 'src-persisted',
          tenantId: persistedTenant,
          name: 'Persisted Source',
          connector: 'http',
          format: 'json',
          targetTable: 'dataset_records',
          conflictKey: 'id',
        });
      });

      await closeDbHandle(firstHandle);
      firstHandle = null;

      // Simulate another live process holding .pglite.lock (parent PID is guaranteed alive and != process.pid)
      const lockPath = path.join(tmpDir, '.pglite.lock');
      fs.writeFileSync(lockPath, JSON.stringify({ pid: process.ppid, startedAt: new Date().toISOString() }), 'utf8');
      await assert.rejects(
        () => createDbHandle({ pgliteDataDir: tmpDir, forceDriver: 'pglite' }),
        /already locked by running process/,
      );
      fs.unlinkSync(lockPath);

      // Reopen cleanly and verify persisted row + RLS still enforced
      reopenedHandle = await createDbHandle({ pgliteDataDir: tmpDir, forceDriver: 'pglite' });
      const status = await probeStorageRuntime(reopenedHandle);
      assert.equal(status.rlsEnforced, true);
      assert.ok(status.migrationsAppliedCount >= 2);

      await withTenantTx(reopenedHandle.db, persistedTenant, async (tx) => {
        const rows = await tx.select().from(collectorSources);
        assert.deepEqual(
          rows.map((r) => r.id),
          ['src-persisted'],
        );
      });
    } finally {
      if (firstHandle) await closeDbHandle(firstHandle);
      if (reopenedHandle) await closeDbHandle(reopenedHandle);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
