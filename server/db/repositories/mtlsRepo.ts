import { and, asc, eq } from 'drizzle-orm';
import type { MtlsServiceKey } from '../../../shared/types/security.js';
import { getDb } from '../client.js';
import { withTenantTx } from '../rls.js';
import { mtlsCertificates } from '../schema/security.js';

export type MtlsCertificateDbRow = typeof mtlsCertificates.$inferSelect;

export const mtlsRepo = {
  async list(tenantId: string): Promise<MtlsCertificateDbRow[]> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) =>
      tx
        .select()
        .from(mtlsCertificates)
        .where(eq(mtlsCertificates.tenantId, tenantId))
        .orderBy(asc(mtlsCertificates.serviceKey)),
    );
  },

  async getByServiceKey(tenantId: string, serviceKey: MtlsServiceKey): Promise<MtlsCertificateDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(mtlsCertificates)
        .where(and(eq(mtlsCertificates.tenantId, tenantId), eq(mtlsCertificates.serviceKey, serviceKey)));
      return row ?? null;
    });
  },

  async getEnabledByServiceKey(tenantId: string, serviceKey: MtlsServiceKey): Promise<MtlsCertificateDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(mtlsCertificates)
        .where(
          and(
            eq(mtlsCertificates.tenantId, tenantId),
            eq(mtlsCertificates.serviceKey, serviceKey),
            eq(mtlsCertificates.enabled, true),
          ),
        );
      return row ?? null;
    });
  },

  async upsert(
    tenantId: string,
    record: {
      serviceKey: MtlsServiceKey;
      label: string;
      certPem: string;
      keyPemEnc: string;
      caPem: string;
      subject: string;
      issuer: string;
      validFrom: Date | null;
      validTo: Date | null;
      fingerprintSha256: string;
      enabled: boolean;
      updatedAt: Date;
    },
  ): Promise<MtlsCertificateDbRow> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .insert(mtlsCertificates)
        .values({
          tenantId,
          serviceKey: record.serviceKey,
          label: record.label,
          certPem: record.certPem,
          keyPemEnc: record.keyPemEnc,
          caPem: record.caPem,
          subject: record.subject,
          issuer: record.issuer,
          validFrom: record.validFrom,
          validTo: record.validTo,
          fingerprintSha256: record.fingerprintSha256,
          enabled: record.enabled,
          updatedAt: record.updatedAt,
        })
        .onConflictDoUpdate({
          target: [mtlsCertificates.tenantId, mtlsCertificates.serviceKey],
          set: {
            label: record.label,
            certPem: record.certPem,
            keyPemEnc: record.keyPemEnc,
            caPem: record.caPem,
            subject: record.subject,
            issuer: record.issuer,
            validFrom: record.validFrom,
            validTo: record.validTo,
            fingerprintSha256: record.fingerprintSha256,
            enabled: record.enabled,
            updatedAt: record.updatedAt,
          },
        })
        .returning();
      return row;
    });
  },

  async delete(tenantId: string, serviceKey: MtlsServiceKey): Promise<boolean> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const deleted = await tx
        .delete(mtlsCertificates)
        .where(and(eq(mtlsCertificates.tenantId, tenantId), eq(mtlsCertificates.serviceKey, serviceKey)))
        .returning({ serviceKey: mtlsCertificates.serviceKey });
      return deleted.length > 0;
    });
  },
};
