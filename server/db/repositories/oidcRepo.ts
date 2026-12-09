import { eq } from 'drizzle-orm';
import { getDb } from '../client.js';
import { withTenantTx } from '../rls.js';
import { enterpriseSecurityConfig } from '../schema/security.js';

export const oidcRepo = {
  async getRawConfig(tenantId: string): Promise<Record<string, unknown> | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select({ oidc: enterpriseSecurityConfig.oidc })
        .from(enterpriseSecurityConfig)
        .where(eq(enterpriseSecurityConfig.tenantId, tenantId));
      return row?.oidc && Object.keys(row.oidc).length > 0 ? row.oidc : null;
    });
  },

  async saveRawConfig(tenantId: string, oidc: Record<string, unknown>, now: Date): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      await tx
        .insert(enterpriseSecurityConfig)
        .values({
          tenantId,
          oidc,
          kms: {},
          queue: {},
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: enterpriseSecurityConfig.tenantId,
          set: {
            oidc,
            updatedAt: now,
          },
        });
    });
  },
};
