import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { withFreshPg18 } from './helpers/freshPg18.js';

/** The audit log list and the CSV export must apply the same filters. */
describe('Audit log filters', () => {
  it('filters by action and free text, case-insensitive, in list and export alike', async () => {
    await withFreshPg18(async () => {
      const repo = await import('../server/db/repositories/identityRepo.js');
      const { DEFAULT_WORKSPACE_ID } = await import('../server/db/migrate.js');
      const tenantId = DEFAULT_WORKSPACE_ID;
      const before = (await repo.queryAuditLogs(tenantId, {})).total;
      const entries = [
        { actorUsername: 'Alice_T', actorRole: 'tenant_admin', action: 'T_USER_CREATE', resourceId: 'bob' },
        { actorUsername: 'carol_t', actorRole: 'operator', action: 'T_SOURCE_RUN', resourceId: 'feed_A_t' },
        { actorUsername: 'dave_t', actorRole: 'viewer', action: 'T_USER_CREATE', resourceId: 'erin' },
      ];
      let n = 0;
      for (const e of entries) {
        await repo.appendAuditLog(
          tenantId,
          {
            actorId: e.actorUsername,
            actorUsername: e.actorUsername,
            actorRole: e.actorRole,
            action: e.action,
            resourceType: 'test',
            resourceId: e.resourceId,
            detail: { note: e.resourceId === 'feed_A_t' ? 'Nightly Import ZX' : '' },
            createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, n++)),
          },
          (prev, iso) => `${prev}:${iso}`,
        );
      }

      const cases: Array<[{ search?: string; action?: string }, number]> = [
        [{}, before + 3],
        [{ action: 'ALL' }, before + 3],
        [{ action: 'T_USER_CREATE' }, 2],
        [{ search: 'ALICE_T' }, 1],
        [{ search: 'nightly import zx' }, 1],
        [{ search: 'user_create', action: 'T_SOURCE_RUN' }, 0],
        [{ search: 'feed_a', action: 'T_SOURCE_RUN' }, 1],
        [{ search: 'nothing-matches' }, 0],
      ];
      for (const [opts, expected] of cases) {
        const listed = await repo.queryAuditLogs(tenantId, { ...opts, pageSize: 50 });
        const exported = await repo.exportAuditLogs(tenantId, opts);
        assert.equal(listed.total, expected, `list ${JSON.stringify(opts)}`);
        assert.equal(exported.length, expected, `export ${JSON.stringify(opts)}`);
      }
    });
  });
});
