import { and, asc, count, desc, eq, gt, ne, or, sql } from 'drizzle-orm';
import type {
  ApiKeyRateLimitTier,
  ApiKeyScope,
  AuditLogRecord,
  PermissionCode,
  RoleRecord,
  UserSessionRecord,
} from '../../../shared/types/auth.js';
import { getDb } from '../client.js';
import { DEFAULT_WORKSPACE_ID } from '../migrate.js';
import { withSystemTx, withTenantTx } from '../rls.js';
import { auditLogs, consoleRoles, consoleUsers, tenantApiKeys, userSessions } from '../schema/identity.js';
import { toDate, toDateOrNull, toIso, toIsoOrNull } from './utils.js';

export interface StoredUserRow {
  id: string;
  username: string;
  email: string;
  fullName: string;
  passwordHash: string;
  roleCode: string;
  globalRole: string;
  active: boolean;
  createdAt: string;
}

export interface StoredApiKeyRow {
  id: string;
  tenantId: string;
  name: string;
  prefix: string;
  keyHash: string;
  scopes: string[];
  createdBy: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  rateLimitTier: string;
  rateLimitPerMin: number;
  dailyQuota: number;
  revoked: boolean;
}

const VALID_PERMISSIONS: readonly PermissionCode[] = [
  'roles:manage',
  'users:manage',
  'apikeys:manage',
  'connections:manage',
  'pipeline:run',
  'results:read',
  'runs:read',
  'quarantine:read',
];

function sanitizePermissions(raw: unknown): PermissionCode[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((p): p is PermissionCode => VALID_PERMISSIONS.includes(p as PermissionCode));
}

function mapRoleRow(row: typeof consoleRoles.$inferSelect, userCount: number): RoleRecord {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    permissions: sanitizePermissions(row.permissions),
    isSystem: Boolean(row.isSystem),
    userCount,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

function mapUserRow(row: typeof consoleUsers.$inferSelect): StoredUserRow {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    fullName: row.fullName,
    passwordHash: row.passwordHash,
    roleCode: row.roleCode,
    globalRole: row.globalRole,
    active: Boolean(row.active),
    createdAt: toIso(row.createdAt),
  };
}

function mapApiKeyRow(row: typeof tenantApiKeys.$inferSelect): StoredApiKeyRow {
  return {
    id: row.id,
    tenantId: row.tenantId,
    name: row.name,
    prefix: row.prefix,
    keyHash: row.keyHash,
    scopes: Array.isArray(row.scopes) ? row.scopes : [],
    createdBy: row.createdBy,
    createdAt: toIso(row.createdAt),
    lastUsedAt: toIsoOrNull(row.lastUsedAt),
    expiresAt: toIsoOrNull(row.expiresAt),
    rateLimitTier: row.rateLimitTier,
    rateLimitPerMin: Number(row.rateLimitPerMin),
    dailyQuota: Number(row.dailyQuota),
    revoked: Boolean(row.revoked),
  };
}

function mapAuditRow(row: typeof auditLogs.$inferSelect): AuditLogRecord {
  const rawDetail = row.detail;
  const detail: Record<string, unknown> =
    rawDetail && typeof rawDetail === 'object' && !Array.isArray(rawDetail)
      ? (rawDetail as Record<string, unknown>)
      : {};
  return {
    id: Number(row.id),
    tenantId: row.tenantId,
    actorId: row.actorId,
    actorUsername: row.actorUsername,
    actorRole: row.actorRole,
    action: row.action,
    resourceType: row.resourceType,
    resourceId: row.resourceId,
    detail,
    prevHash: row.prevHash ?? null,
    entryHash: row.entryHash ?? null,
    createdAt: toIso(row.createdAt),
  };
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

export async function countUsers(): Promise<number> {
  const db = await getDb();
  return withSystemTx(db, async (tx) => {
    const [row] = await tx.select({ cnt: count() }).from(consoleUsers);
    return Number(row?.cnt ?? 0);
  });
}

export async function listRoles(): Promise<RoleRecord[]> {
  const db = await getDb();
  return withSystemTx(db, async (tx) => {
    const rows = await tx.select().from(consoleRoles).orderBy(desc(consoleRoles.isSystem), asc(consoleRoles.createdAt));

    const userCounts = await tx
      .select({
        roleCode: consoleUsers.roleCode,
        cnt: count(),
      })
      .from(consoleUsers)
      .groupBy(consoleUsers.roleCode);

    const countMap = new Map<string, number>();
    for (const c of userCounts) {
      countMap.set(c.roleCode, Number(c.cnt ?? 0));
    }
    return rows.map((r) => mapRoleRow(r, countMap.get(r.code) ?? 0));
  });
}

export async function getRoleById(id: string): Promise<RoleRecord | null> {
  const db = await getDb();
  return withSystemTx(db, async (tx) => {
    const [row] = await tx.select().from(consoleRoles).where(eq(consoleRoles.id, id)).limit(1);
    if (!row) return null;
    const [cntRow] = await tx.select({ cnt: count() }).from(consoleUsers).where(eq(consoleUsers.roleCode, row.code));
    return mapRoleRow(row, Number(cntRow?.cnt ?? 0));
  });
}

export async function getRoleByCode(code: string): Promise<RoleRecord | null> {
  const clean = code.trim().toLowerCase();
  const db = await getDb();
  return withSystemTx(db, async (tx) => {
    const [row] = await tx.select().from(consoleRoles).where(eq(consoleRoles.code, clean)).limit(1);
    if (!row) return null;
    const [cntRow] = await tx.select({ cnt: count() }).from(consoleUsers).where(eq(consoleUsers.roleCode, row.code));
    return mapRoleRow(row, Number(cntRow?.cnt ?? 0));
  });
}

export async function insertRole(input: {
  id: string;
  code: string;
  name: string;
  description: string;
  permissions: PermissionCode[];
  now: Date;
}): Promise<RoleRecord> {
  const db = await getDb();
  return withSystemTx(db, async (tx) => {
    const [inserted] = await tx
      .insert(consoleRoles)
      .values({
        id: input.id,
        code: input.code,
        name: input.name,
        description: input.description,
        permissions: input.permissions,
        isSystem: false,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .returning();
    return mapRoleRow(inserted, 0);
  });
}

export async function updateRoleRow(
  id: string,
  input: {
    name: string;
    description: string;
    permissions: PermissionCode[];
    updatedAt: Date;
  },
): Promise<RoleRecord | null> {
  const db = await getDb();
  return withSystemTx(db, async (tx) => {
    const [updated] = await tx
      .update(consoleRoles)
      .set({
        name: input.name,
        description: input.description,
        permissions: input.permissions,
        updatedAt: input.updatedAt,
      })
      .where(eq(consoleRoles.id, id))
      .returning();
    if (!updated) return null;
    const [cntRow] = await tx
      .select({ cnt: count() })
      .from(consoleUsers)
      .where(eq(consoleUsers.roleCode, updated.code));
    return mapRoleRow(updated, Number(cntRow?.cnt ?? 0));
  });
}

export async function deleteRoleRow(id: string): Promise<boolean> {
  const db = await getDb();
  return withSystemTx(db, async (tx) => {
    const deleted = await tx.delete(consoleRoles).where(eq(consoleRoles.id, id)).returning({ id: consoleRoles.id });
    return deleted.length > 0;
  });
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

export async function findUserRowById(id: string): Promise<StoredUserRow | null> {
  const db = await getDb();
  return withSystemTx(db, async (tx) => {
    const [row] = await tx.select().from(consoleUsers).where(eq(consoleUsers.id, id)).limit(1);
    return row ? mapUserRow(row) : null;
  });
}

export async function findUserRowByEmail(email: string): Promise<StoredUserRow | null> {
  const clean = email.trim().toLowerCase();
  const db = await getDb();
  return withSystemTx(db, async (tx) => {
    const [row] = await tx.select().from(consoleUsers).where(sql`LOWER(${consoleUsers.email}) = ${clean}`).limit(1);
    return row ? mapUserRow(row) : null;
  });
}

export async function findUserRowByIdentifier(identifier: string): Promise<StoredUserRow | null> {
  const clean = identifier.trim().toLowerCase();
  if (!clean) return null;
  const db = await getDb();
  return withSystemTx(db, async (tx) => {
    const [row] = await tx
      .select()
      .from(consoleUsers)
      .where(
        or(
          sql`LOWER(${consoleUsers.email}) = ${clean}`,
          sql`LOWER(${consoleUsers.username}) = ${clean}`,
          sql`(POSITION('@' IN ${consoleUsers.email}) > 1 AND LOWER(SPLIT_PART(${consoleUsers.email}, '@', 1)) = ${clean})`,
        ),
      )
      .orderBy(asc(consoleUsers.createdAt))
      .limit(1);
    return row ? mapUserRow(row) : null;
  });
}

export async function listUserRows(): Promise<StoredUserRow[]> {
  const db = await getDb();
  return withSystemTx(db, async (tx) => {
    const rows = await tx.select().from(consoleUsers).orderBy(desc(consoleUsers.createdAt));
    return rows.map(mapUserRow);
  });
}

export async function insertUserRow(input: {
  id: string;
  username: string;
  email: string;
  fullName: string;
  passwordHash: string;
  roleCode: string;
  globalRole: string;
  active: boolean;
  createdAt: Date;
}): Promise<StoredUserRow> {
  const db = await getDb();
  return withSystemTx(db, async (tx) => {
    const [inserted] = await tx
      .insert(consoleUsers)
      .values({
        id: input.id,
        username: input.username,
        email: input.email,
        fullName: input.fullName,
        passwordHash: input.passwordHash,
        roleCode: input.roleCode,
        globalRole: input.globalRole,
        active: input.active,
        createdAt: input.createdAt,
      })
      .returning();
    return mapUserRow(inserted);
  });
}

export async function updateUserRow(
  userId: string,
  input: {
    username: string;
    email: string;
    fullName: string;
    passwordHash: string;
    roleCode: string;
    globalRole: string;
    active: boolean;
  },
): Promise<StoredUserRow | null> {
  const db = await getDb();
  return withSystemTx(db, async (tx) => {
    const [updated] = await tx
      .update(consoleUsers)
      .set({
        username: input.username,
        email: input.email,
        fullName: input.fullName,
        passwordHash: input.passwordHash,
        roleCode: input.roleCode,
        globalRole: input.globalRole,
        active: input.active,
      })
      .where(eq(consoleUsers.id, userId))
      .returning();
    return updated ? mapUserRow(updated) : null;
  });
}

export async function updateDemoUserBasics(
  userId: string,
  roleCode: string,
  fullName: string,
): Promise<StoredUserRow | null> {
  const db = await getDb();
  return withSystemTx(db, async (tx) => {
    const [updated] = await tx
      .update(consoleUsers)
      .set({
        active: true,
        roleCode,
        fullName,
      })
      .where(eq(consoleUsers.id, userId))
      .returning();
    return updated ? mapUserRow(updated) : null;
  });
}

export async function deleteUserRow(userId: string): Promise<boolean> {
  const db = await getDb();
  return withSystemTx(db, async (tx) => {
    const deleted = await tx.delete(consoleUsers).where(eq(consoleUsers.id, userId)).returning({ id: consoleUsers.id });
    return deleted.length > 0;
  });
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

export async function createSessionRow(input: {
  jti: string;
  tenantId?: string;
  userId: string;
  ipAddress: string;
  userAgent: string;
  createdAt: Date;
  expiresAt: Date;
}): Promise<void> {
  const tenantId = input.tenantId ?? DEFAULT_WORKSPACE_ID;
  const db = await getDb();
  await withTenantTx(db, tenantId, async (tx) => {
    await tx.insert(userSessions).values({
      jti: input.jti,
      tenantId,
      userId: input.userId,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      createdAt: input.createdAt,
      lastSeenAt: input.createdAt,
      expiresAt: input.expiresAt,
      revoked: false,
    });
  });
}

export async function revokeSessionByJtiGlobal(jti: string): Promise<void> {
  const db = await getDb();
  await withSystemTx(db, async (tx) => {
    await tx.update(userSessions).set({ revoked: true }).where(eq(userSessions.jti, jti));
  });
}

export async function listActiveSessionRows(
  filterUserId: string | null,
  currentJti: string | null,
  tenantId = DEFAULT_WORKSPACE_ID,
): Promise<UserSessionRecord[]> {
  const db = await getDb();
  const now = new Date();
  return withTenantTx(db, tenantId, async (tx) => {
    const whereClause = filterUserId
      ? and(eq(userSessions.revoked, false), gt(userSessions.expiresAt, now), eq(userSessions.userId, filterUserId))
      : and(eq(userSessions.revoked, false), gt(userSessions.expiresAt, now));

    const rows = await tx
      .select({
        jti: userSessions.jti,
        userId: userSessions.userId,
        ipAddress: userSessions.ipAddress,
        userAgent: userSessions.userAgent,
        createdAt: userSessions.createdAt,
        lastSeenAt: userSessions.lastSeenAt,
        expiresAt: userSessions.expiresAt,
        revoked: userSessions.revoked,
        username: consoleUsers.username,
        fullName: consoleUsers.fullName,
        roleCode: consoleUsers.roleCode,
      })
      .from(userSessions)
      .innerJoin(consoleUsers, eq(consoleUsers.id, userSessions.userId))
      .where(whereClause)
      .orderBy(desc(userSessions.lastSeenAt));

    return rows.map((r) => ({
      jti: r.jti,
      userId: r.userId,
      username: r.username ?? '',
      fullName: r.fullName ?? '',
      roleCode: r.roleCode ?? '',
      ipAddress: r.ipAddress ?? 'unknown',
      userAgent: r.userAgent ?? '',
      createdAt: toIso(r.createdAt),
      lastSeenAt: toIso(r.lastSeenAt),
      expiresAt: toIso(r.expiresAt),
      revoked: Boolean(r.revoked),
      isCurrent: Boolean(currentJti && r.jti === currentJti),
    }));
  });
}

export async function revokeSessionByJtiScoped(
  jti: string,
  requesterUserId: string,
  canManageAll: boolean,
  tenantId = DEFAULT_WORKSPACE_ID,
): Promise<boolean> {
  const db = await getDb();
  return withTenantTx(db, tenantId, async (tx) => {
    const whereClause = canManageAll
      ? and(eq(userSessions.jti, jti), eq(userSessions.revoked, false))
      : and(eq(userSessions.jti, jti), eq(userSessions.userId, requesterUserId), eq(userSessions.revoked, false));

    const updated = await tx
      .update(userSessions)
      .set({ revoked: true })
      .where(whereClause)
      .returning({ jti: userSessions.jti });
    return updated.length > 0;
  });
}

export async function revokeOtherSessionRows(
  userId: string,
  currentJti: string | null,
  tenantId = DEFAULT_WORKSPACE_ID,
): Promise<number> {
  const db = await getDb();
  return withTenantTx(db, tenantId, async (tx) => {
    const whereClause = currentJti
      ? and(eq(userSessions.userId, userId), ne(userSessions.jti, currentJti), eq(userSessions.revoked, false))
      : and(eq(userSessions.userId, userId), eq(userSessions.revoked, false));

    const updated = await tx
      .update(userSessions)
      .set({ revoked: true })
      .where(whereClause)
      .returning({ jti: userSessions.jti });
    return updated.length;
  });
}

export async function getAndTouchSessionByJti(jti: string): Promise<{ found: boolean; valid: boolean }> {
  const db = await getDb();
  return withSystemTx(db, async (tx) => {
    const [sess] = await tx
      .select({
        revoked: userSessions.revoked,
        expiresAt: userSessions.expiresAt,
      })
      .from(userSessions)
      .where(eq(userSessions.jti, jti))
      .limit(1);

    if (!sess) {
      return { found: false, valid: true };
    }
    if (sess.revoked || toDate(sess.expiresAt).getTime() <= Date.now()) {
      return { found: true, valid: false };
    }
    await tx.update(userSessions).set({ lastSeenAt: new Date() }).where(eq(userSessions.jti, jti));
    return { found: true, valid: true };
  });
}

// ---------------------------------------------------------------------------
// Tamper-Evident Audit Logs (Serialized per tenant via advisory xact lock)
// ---------------------------------------------------------------------------

export async function appendAuditLog(
  tenantId: string,
  input: {
    actorId: string;
    actorUsername: string;
    actorRole: string;
    action: string;
    resourceType: string;
    resourceId: string;
    detail: Record<string, unknown>;
    createdAt: Date;
  },
  computeHash: (prevHash: string, createdAtIso: string) => string,
): Promise<void> {
  const db = await getDb();
  const createdAtIso = input.createdAt.toISOString();
  await withTenantTx(db, tenantId, async (tx) => {
    // Serialize hash-chain appends per tenant to prevent concurrent forks
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`audit:${tenantId}`}))`);

    const [latest] = await tx
      .select({ entryHash: auditLogs.entryHash })
      .from(auditLogs)
      .where(and(eq(auditLogs.tenantId, tenantId), sql`${auditLogs.entryHash} IS NOT NULL`))
      .orderBy(desc(auditLogs.id))
      .limit(1);

    const prevHash = latest?.entryHash ?? 'GENESIS';
    const entryHash = computeHash(prevHash, createdAtIso);

    await tx.insert(auditLogs).values({
      tenantId,
      actorId: input.actorId,
      actorUsername: input.actorUsername,
      actorRole: input.actorRole,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      detail: input.detail,
      prevHash,
      entryHash,
      createdAt: input.createdAt,
    });
  });
}

export async function listAllAuditLogsAsc(tenantId: string): Promise<AuditLogRecord[]> {
  const db = await getDb();
  return withTenantTx(db, tenantId, async (tx) => {
    const rows = await tx.select().from(auditLogs).where(eq(auditLogs.tenantId, tenantId)).orderBy(asc(auditLogs.id));
    return rows.map(mapAuditRow);
  });
}

export async function listAuditLogsDesc(tenantId: string, limit: number): Promise<AuditLogRecord[]> {
  const db = await getDb();
  return withTenantTx(db, tenantId, async (tx) => {
    const rows = await tx
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.tenantId, tenantId))
      .orderBy(desc(auditLogs.id))
      .limit(limit);
    return rows.map(mapAuditRow);
  });
}

export async function queryAuditLogs(
  tenantId: string,
  opts: { page?: number; pageSize?: number; search?: string; action?: string } = {},
): Promise<{
  logs: AuditLogRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  actions: string[];
}> {
  const db = await getDb();
  return withTenantTx(db, tenantId, async (tx) => {
    const conditions = [eq(auditLogs.tenantId, tenantId)];

    const action = (opts.action ?? '').trim();
    if (action && action.toUpperCase() !== 'ALL') {
      conditions.push(eq(auditLogs.action, action));
    }

    const search = (opts.search ?? '').trim().toLowerCase();
    if (search) {
      const like = `%${search}%`;
      conditions.push(
        or(
          sql`LOWER(${auditLogs.actorUsername}) LIKE ${like}`,
          sql`LOWER(${auditLogs.actorRole}) LIKE ${like}`,
          sql`LOWER(${auditLogs.action}) LIKE ${like}`,
          sql`LOWER(${auditLogs.resourceType}) LIKE ${like}`,
          sql`LOWER(${auditLogs.resourceId}) LIKE ${like}`,
          sql`LOWER(CAST(${auditLogs.detail} AS TEXT)) LIKE ${like}`,
        )!,
      );
    }

    const whereExpr = and(...conditions);

    const [countRow] = await tx.select({ cnt: count() }).from(auditLogs).where(whereExpr);
    const total = Number(countRow?.cnt ?? 0);

    const safePageSize = Math.max(
      1,
      Math.min(200, Number.isInteger(Number(opts.pageSize)) ? Number(opts.pageSize) : 10),
    );
    const totalPages = Math.max(1, Math.ceil(total / safePageSize));
    const requestedPage = Number.isInteger(Number(opts.page)) && Number(opts.page) >= 1 ? Number(opts.page) : 1;
    const safePage = Math.min(requestedPage, totalPages);
    const offset = (safePage - 1) * safePageSize;

    const rows = await tx
      .select()
      .from(auditLogs)
      .where(whereExpr)
      .orderBy(desc(auditLogs.id))
      .limit(safePageSize)
      .offset(offset);

    const actionRows = await tx
      .selectDistinct({ action: auditLogs.action })
      .from(auditLogs)
      .where(eq(auditLogs.tenantId, tenantId))
      .orderBy(asc(auditLogs.action));

    return {
      logs: rows.map(mapAuditRow),
      total,
      page: safePage,
      pageSize: safePageSize,
      totalPages,
      actions: actionRows.map((a) => a.action),
    };
  });
}

export async function exportAuditLogs(
  tenantId: string,
  opts: { search?: string; action?: string; limit?: number } = {},
): Promise<AuditLogRecord[]> {
  const db = await getDb();
  return withTenantTx(db, tenantId, async (tx) => {
    const conditions = [eq(auditLogs.tenantId, tenantId)];

    const action = (opts.action ?? '').trim();
    if (action && action.toUpperCase() !== 'ALL') {
      conditions.push(eq(auditLogs.action, action));
    }

    const search = (opts.search ?? '').trim().toLowerCase();
    if (search) {
      const like = `%${search}%`;
      conditions.push(
        or(
          sql`LOWER(${auditLogs.actorUsername}) LIKE ${like}`,
          sql`LOWER(${auditLogs.actorRole}) LIKE ${like}`,
          sql`LOWER(${auditLogs.action}) LIKE ${like}`,
          sql`LOWER(${auditLogs.resourceType}) LIKE ${like}`,
          sql`LOWER(${auditLogs.resourceId}) LIKE ${like}`,
          sql`LOWER(CAST(${auditLogs.detail} AS TEXT)) LIKE ${like}`,
        )!,
      );
    }

    const limit = Math.max(1, Math.min(5000, opts.limit ?? 5000));
    const rows = await tx
      .select()
      .from(auditLogs)
      .where(and(...conditions))
      .orderBy(desc(auditLogs.id))
      .limit(limit);
    return rows.map(mapAuditRow);
  });
}

// ---------------------------------------------------------------------------
// API Keys
// ---------------------------------------------------------------------------

export async function listApiKeys(tenantId = DEFAULT_WORKSPACE_ID): Promise<StoredApiKeyRow[]> {
  const db = await getDb();
  return withTenantTx(db, tenantId, async (tx) => {
    const rows = await tx
      .select()
      .from(tenantApiKeys)
      .where(eq(tenantApiKeys.tenantId, tenantId))
      .orderBy(desc(tenantApiKeys.createdAt));
    return rows.map(mapApiKeyRow);
  });
}

export async function getActiveApiKeyById(
  keyId: string,
  tenantId = DEFAULT_WORKSPACE_ID,
): Promise<StoredApiKeyRow | null> {
  const db = await getDb();
  return withTenantTx(db, tenantId, async (tx) => {
    const [row] = await tx
      .select()
      .from(tenantApiKeys)
      .where(and(eq(tenantApiKeys.id, keyId), eq(tenantApiKeys.tenantId, tenantId), eq(tenantApiKeys.revoked, false)))
      .limit(1);
    return row ? mapApiKeyRow(row) : null;
  });
}

export async function insertApiKey(input: {
  id: string;
  tenantId: string;
  name: string;
  prefix: string;
  keyHash: string;
  scopes: ApiKeyScope[];
  createdBy: string;
  createdAt: Date;
  expiresAt: string | null;
  rateLimitTier: ApiKeyRateLimitTier;
  rateLimitPerMin: number;
  dailyQuota: number;
}): Promise<StoredApiKeyRow> {
  const db = await getDb();
  return withTenantTx(db, input.tenantId, async (tx) => {
    const [inserted] = await tx
      .insert(tenantApiKeys)
      .values({
        id: input.id,
        tenantId: input.tenantId,
        name: input.name,
        prefix: input.prefix,
        keyHash: input.keyHash,
        scopes: input.scopes,
        createdBy: input.createdBy,
        createdAt: input.createdAt,
        lastUsedAt: null,
        expiresAt: toDateOrNull(input.expiresAt),
        rateLimitTier: input.rateLimitTier,
        rateLimitPerMin: input.rateLimitPerMin,
        dailyQuota: input.dailyQuota,
        revoked: false,
      })
      .returning();
    return mapApiKeyRow(inserted);
  });
}

export async function updateApiKeyRateLimitRow(
  keyId: string,
  tenantId: string,
  input: {
    rateLimitTier: ApiKeyRateLimitTier;
    rateLimitPerMin: number;
    dailyQuota: number;
  },
): Promise<StoredApiKeyRow | null> {
  const db = await getDb();
  return withTenantTx(db, tenantId, async (tx) => {
    const [updated] = await tx
      .update(tenantApiKeys)
      .set({
        rateLimitTier: input.rateLimitTier,
        rateLimitPerMin: input.rateLimitPerMin,
        dailyQuota: input.dailyQuota,
      })
      .where(and(eq(tenantApiKeys.id, keyId), eq(tenantApiKeys.tenantId, tenantId), eq(tenantApiKeys.revoked, false)))
      .returning();
    return updated ? mapApiKeyRow(updated) : null;
  });
}

export async function revokeApiKeyRow(keyId: string, tenantId = DEFAULT_WORKSPACE_ID): Promise<boolean> {
  const db = await getDb();
  return withTenantTx(db, tenantId, async (tx) => {
    const updated = await tx
      .update(tenantApiKeys)
      .set({ revoked: true })
      .where(and(eq(tenantApiKeys.id, keyId), eq(tenantApiKeys.tenantId, tenantId)))
      .returning({ id: tenantApiKeys.id });
    return updated.length > 0;
  });
}

export async function rotateApiKeyAtomic(
  oldKeyId: string,
  tenantId: string,
  newKeyInput: {
    id: string;
    name: string;
    prefix: string;
    keyHash: string;
    scopes: ApiKeyScope[];
    createdBy: string;
    createdAt: Date;
    expiresAt: string | null;
    rateLimitTier: ApiKeyRateLimitTier;
    rateLimitPerMin: number;
    dailyQuota: number;
  },
): Promise<StoredApiKeyRow> {
  const db = await getDb();
  return withTenantTx(db, tenantId, async (tx) => {
    await tx
      .update(tenantApiKeys)
      .set({ revoked: true })
      .where(and(eq(tenantApiKeys.id, oldKeyId), eq(tenantApiKeys.tenantId, tenantId)));

    const [inserted] = await tx
      .insert(tenantApiKeys)
      .values({
        id: newKeyInput.id,
        tenantId,
        name: newKeyInput.name,
        prefix: newKeyInput.prefix,
        keyHash: newKeyInput.keyHash,
        scopes: newKeyInput.scopes,
        createdBy: newKeyInput.createdBy,
        createdAt: newKeyInput.createdAt,
        lastUsedAt: null,
        expiresAt: toDateOrNull(newKeyInput.expiresAt),
        rateLimitTier: newKeyInput.rateLimitTier,
        rateLimitPerMin: newKeyInput.rateLimitPerMin,
        dailyQuota: newKeyInput.dailyQuota,
        revoked: false,
      })
      .returning();
    return mapApiKeyRow(inserted);
  });
}

/**
 * Pre-auth lookup by SHA-256 hash of API key (runs in system tx before tenant context is known).
 */
export async function findActiveApiKeyByHash(keyHash: string): Promise<StoredApiKeyRow | null> {
  const db = await getDb();
  return withSystemTx(db, async (tx) => {
    const [row] = await tx
      .select()
      .from(tenantApiKeys)
      .where(and(eq(tenantApiKeys.keyHash, keyHash), eq(tenantApiKeys.revoked, false)))
      .limit(1);
    return row ? mapApiKeyRow(row) : null;
  });
}

export async function touchApiKeyLastUsed(keyId: string, now: Date): Promise<void> {
  const db = await getDb();
  await withSystemTx(db, async (tx) => {
    await tx.update(tenantApiKeys).set({ lastUsedAt: now }).where(eq(tenantApiKeys.id, keyId));
  });
}
