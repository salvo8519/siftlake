import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '../client.js';
import { withSystemTx, withTenantTx } from '../rls.js';
import { encryptionKeys, enterpriseSecurityConfig, mtlsCertificates } from '../schema/security.js';
import { tenantConnections } from '../schema/sources.js';
import { alertWebhooks } from '../schema/webhooks.js';

export type EncryptionKeyDbRow = typeof encryptionKeys.$inferSelect;
export type EnterpriseSecurityConfigDbRow = typeof enterpriseSecurityConfig.$inferSelect;

export interface KeyRotationTransformFns {
  reencryptNested: (obj: unknown, targetVersion: number) => { value: unknown; count: number };
  reencryptSingle: (stored: string, targetVersion: number) => { value: string; changed: boolean };
}

export const kmsRepo = {
  async listEncryptionKeys(): Promise<EncryptionKeyDbRow[]> {
    const db = await getDb();
    return withSystemTx(db, async (tx) => tx.select().from(encryptionKeys).orderBy(desc(encryptionKeys.version)));
  },

  async getActiveEncryptionKey(): Promise<EncryptionKeyDbRow | null> {
    const db = await getDb();
    return withSystemTx(db, async (tx) => {
      const [row] = await tx
        .select()
        .from(encryptionKeys)
        .where(eq(encryptionKeys.active, true))
        .orderBy(desc(encryptionKeys.version))
        .limit(1);
      return row ?? null;
    });
  },

  async getEncryptionKeyByVersion(version: number): Promise<EncryptionKeyDbRow | null> {
    const db = await getDb();
    return withSystemTx(db, async (tx) => {
      const [row] = await tx.select().from(encryptionKeys).where(eq(encryptionKeys.version, version));
      return row ?? null;
    });
  },

  async ensureInitialEncryptionKey(salt: string, now: Date): Promise<EncryptionKeyDbRow> {
    const db = await getDb();
    return withSystemTx(db, async (tx) => {
      const [existing] = await tx
        .select()
        .from(encryptionKeys)
        .where(eq(encryptionKeys.active, true))
        .orderBy(desc(encryptionKeys.version))
        .limit(1);
      if (existing) return existing;

      await tx
        .insert(encryptionKeys)
        .values({
          version: 1,
          provider: 'local_env',
          salt,
          active: true,
          createdBy: 'system',
          createdAt: now,
          retiredAt: null,
        })
        .onConflictDoNothing();

      const [resolved] = await tx.select().from(encryptionKeys).orderBy(desc(encryptionKeys.version)).limit(1);
      return resolved;
    });
  },

  async getEnterpriseSecurityRow(tenantId: string): Promise<EnterpriseSecurityConfigDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(enterpriseSecurityConfig)
        .where(eq(enterpriseSecurityConfig.tenantId, tenantId));
      return row ?? null;
    });
  },

  async saveKmsConfig(tenantId: string, kmsObj: Record<string, unknown>, now: Date): Promise<void> {
    const db = await getDb();
    await withTenantTx(db, tenantId, async (tx) => {
      await tx
        .insert(enterpriseSecurityConfig)
        .values({
          tenantId,
          oidc: {},
          kms: kmsObj,
          queue: {},
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: enterpriseSecurityConfig.tenantId,
          set: {
            kms: kmsObj,
            updatedAt: now,
          },
        });
    });
  },

  async rotateMasterKeyAndReencryptAll(params: {
    newVersion: number;
    provider: string;
    newSalt: string;
    actor: string;
    now: Date;
    nowIso: string;
    transforms: KeyRotationTransformFns;
  }): Promise<{
    connections: number;
    webhooks: number;
    securityConfigs: number;
    mtlsCertificates: number;
    totalSecretsReencrypted: number;
  }> {
    const db = await getDb();
    return withSystemTx(db, async (tx) => {
      let connectionsCount = 0;
      let webhooksCount = 0;
      let securityConfigsCount = 0;
      let mtlsCount = 0;
      let totalSecrets = 0;

      await tx
        .update(encryptionKeys)
        .set({ active: false, retiredAt: params.now })
        .where(eq(encryptionKeys.active, true));

      await tx.insert(encryptionKeys).values({
        version: params.newVersion,
        provider: params.provider,
        salt: params.newSalt,
        active: true,
        createdBy: params.actor,
        createdAt: params.now,
        retiredAt: null,
      });

      // 1. Re-encrypt tenant_connections secrets
      const connRows = await tx
        .select({ tenantId: tenantConnections.tenantId, config: tenantConnections.config })
        .from(tenantConnections);
      for (const r of connRows) {
        const re = params.transforms.reencryptNested(r.config ?? {}, params.newVersion);
        if (re.count > 0) {
          await tx
            .update(tenantConnections)
            .set({ config: re.value as Record<string, unknown>, updatedAt: params.now })
            .where(eq(tenantConnections.tenantId, r.tenantId));
          connectionsCount++;
          totalSecrets += re.count;
        }
      }

      // 2. Re-encrypt alert_webhooks signing secrets
      const whRows = await tx.select({ id: alertWebhooks.id, secretEnc: alertWebhooks.secretEnc }).from(alertWebhooks);
      for (const r of whRows) {
        const re = params.transforms.reencryptSingle(r.secretEnc ?? '', params.newVersion);
        if (re.changed) {
          await tx
            .update(alertWebhooks)
            .set({ secretEnc: re.value, updatedAt: params.now })
            .where(eq(alertWebhooks.id, r.id));
          webhooksCount++;
          totalSecrets++;
        }
      }

      // 3. Re-encrypt enterprise_security_config (OIDC + KMS secrets)
      const secRows = await tx.select().from(enterpriseSecurityConfig);
      for (const r of secRows) {
        const oidcRe = params.transforms.reencryptNested(r.oidc ?? {}, params.newVersion);
        const kmsObj = { ...(r.kms ?? {}), lastRotatedAt: params.nowIso };
        const kmsRe = params.transforms.reencryptNested(kmsObj, params.newVersion);
        await tx
          .update(enterpriseSecurityConfig)
          .set({
            oidc: oidcRe.value as Record<string, unknown>,
            kms: kmsRe.value as Record<string, unknown>,
            updatedAt: params.now,
          })
          .where(eq(enterpriseSecurityConfig.tenantId, r.tenantId));
        securityConfigsCount++;
        totalSecrets += oidcRe.count + kmsRe.count;
      }

      // 4. Re-encrypt mTLS private keys
      const mtlsRows = await tx
        .select({
          tenantId: mtlsCertificates.tenantId,
          serviceKey: mtlsCertificates.serviceKey,
          keyPemEnc: mtlsCertificates.keyPemEnc,
        })
        .from(mtlsCertificates);
      for (const r of mtlsRows) {
        const re = params.transforms.reencryptSingle(r.keyPemEnc ?? '', params.newVersion);
        if (re.changed) {
          await tx
            .update(mtlsCertificates)
            .set({ keyPemEnc: re.value, updatedAt: params.now })
            .where(and(eq(mtlsCertificates.tenantId, r.tenantId), eq(mtlsCertificates.serviceKey, r.serviceKey)));
          mtlsCount++;
          totalSecrets++;
        }
      }

      return {
        connections: connectionsCount,
        webhooks: webhooksCount,
        securityConfigs: securityConfigsCount,
        mtlsCertificates: mtlsCount,
        totalSecretsReencrypted: totalSecrets,
      };
    });
  },
};
