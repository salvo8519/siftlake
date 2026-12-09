import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '../client.js';
import { withTenantTx } from '../rls.js';
import { backupSnapshots } from '../schema/security.js';

export type BackupSnapshotDbRow = typeof backupSnapshots.$inferSelect;

export const backupsRepo = {
  async listSnapshots(tenantId: string, limit = 50): Promise<BackupSnapshotDbRow[]> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) =>
      tx
        .select()
        .from(backupSnapshots)
        .where(eq(backupSnapshots.tenantId, tenantId))
        .orderBy(desc(backupSnapshots.createdAt))
        .limit(limit),
    );
  },

  async getSnapshot(tenantId: string, backupId: string): Promise<BackupSnapshotDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(backupSnapshots)
        .where(and(eq(backupSnapshots.tenantId, tenantId), eq(backupSnapshots.id, backupId)));
      return row ?? null;
    });
  },

  async insertSnapshot(
    tenantId: string,
    record: {
      id: string;
      target: string;
      storageUri: string;
      checksumSha256: string;
      sizeBytes: number;
      encrypted: boolean;
      keyVersion: number;
      status: string;
      createdBy: string;
      createdAt: Date;
    },
  ): Promise<BackupSnapshotDbRow> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .insert(backupSnapshots)
        .values({
          id: record.id,
          tenantId,
          target: record.target,
          storageUri: record.storageUri,
          checksumSha256: record.checksumSha256,
          sizeBytes: record.sizeBytes,
          encrypted: record.encrypted,
          keyVersion: record.keyVersion,
          status: record.status,
          restoreVerified: false,
          restoreVerifiedAt: null,
          restoreDetail: null,
          createdBy: record.createdBy,
          createdAt: record.createdAt,
        })
        .returning();
      return row;
    });
  },

  async markRestoreVerified(
    tenantId: string,
    backupId: string,
    verifiedAt: Date,
    detail: string,
  ): Promise<BackupSnapshotDbRow | null> {
    const db = await getDb();
    return withTenantTx(db, tenantId, async (tx) => {
      const [row] = await tx
        .update(backupSnapshots)
        .set({
          restoreVerified: true,
          restoreVerifiedAt: verifiedAt,
          restoreDetail: detail,
        })
        .where(and(eq(backupSnapshots.tenantId, tenantId), eq(backupSnapshots.id, backupId)))
        .returning();
      return row ?? null;
    });
  },
};
