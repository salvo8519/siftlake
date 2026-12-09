import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { withFreshPg18 } from './helpers/freshPg18.js';

/**
 * Early exits of the pipeline: a run that stops before parsing must still
 * leave a run record and return a consistent execution, whatever the reason.
 */
describe('Pipeline early exits', () => {
  it('records a duplicate payload and a held lock as SKIPPED runs', async () => {
    await withFreshPg18(async () => {
      const { TenantDataStore } = await import('../server/tenantStore.js');
      const { DEFAULT_WORKSPACE_ID } = await import('../server/db/migrate.js');
      const { executeTenantPipelineRun } = await import('../server/pipeline.js');
      const { tenantDataRepo } = await import('../server/db/repositories/tenantDataRepo.js');

      const tenantId = DEFAULT_WORKSPACE_ID;
      const sourceId = 'public_csv_feed';
      const store = new TenantDataStore(process.cwd());
      await store.ensureTenantSeeded(tenantId);

      const first = await executeTenantPipelineRun(store, tenantId, sourceId, process.cwd());
      assert.notEqual(first.status, 'SKIPPED');

      // Same payload again: the idempotency check stops the run.
      const duplicate = await executeTenantPipelineRun(store, tenantId, sourceId, process.cwd());
      assert.equal(duplicate.status, 'SKIPPED');
      assert.equal(duplicate.payloadSha256, first.payloadSha256);
      assert.equal(duplicate.rawObjectUri, null);
      assert.ok(duplicate.stages.some((s) => s.stage === 'IDEMPOTENCY_CHECK' && s.status === 'SKIPPED'));

      // Another worker holds the lock: the run stops at stage 1.
      const now = new Date();
      await tenantDataRepo.upsertLock(tenantId, sourceId, 'other-worker', now, new Date(now.getTime() + 60_000));
      const contended = await executeTenantPipelineRun(store, tenantId, sourceId, process.cwd());
      assert.equal(contended.status, 'SKIPPED');
      assert.equal(contended.payloadSha256, 'lock_contention');
      assert.deepEqual(
        contended.stages.map((s) => `${s.stage}/${s.status}`),
        ['LOCK_ACQUIRE/SKIPPED'],
      );

      const runs = await tenantDataRepo.listRuns(tenantId);
      const byId = new Map(runs.map((r) => [r.runId, r]));
      const dupRow = byId.get(duplicate.runId);
      const lockRow = byId.get(contended.runId);
      assert.equal(dupRow?.status, 'SKIPPED');
      assert.equal(dupRow?.payloadSha256, first.payloadSha256);
      assert.equal(dupRow?.rowsRead, 0);
      assert.equal(lockRow?.status, 'SKIPPED');
      assert.equal(lockRow?.errorSummary, 'LOCK_CONTENTION: held by other-worker');
    });
  });
});
