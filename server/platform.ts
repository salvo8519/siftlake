import crypto from 'crypto';
import type { Request, Response } from 'express';
import type {
  ApiKeyRateLimitTier,
  ApiKeyScope,
  ApiKeyView,
  AuditChainVerification,
  AuditLogRecord,
  AuthUser,
  PermissionCode,
  RoleRecord,
  UserSessionRecord,
} from '../shared/types/auth.js';
import { computeAuditChainHash } from './crypto.js';
import { DEFAULT_WORKSPACE_ID, DEFAULT_WORKSPACE_NAME } from './db/migrate.js';
import * as identityRepo from './db/repositories/identityRepo.js';
import { API_VERSION } from './openapi.js';
import { extractClientIp } from './security.js';

export type { ApiKeyRateLimitTier, ApiKeyScope, AuditChainVerification, AuditLogRecord, PermissionCode, RoleRecord };

export const ALL_PERMISSIONS: PermissionCode[] = [
  'roles:manage',
  'users:manage',
  'apikeys:manage',
  'connections:manage',
  'pipeline:run',
  'results:read',
  'runs:read',
  'quarantine:read',
];

export interface UserRecord extends AuthUser {
  passwordHash: string;
}

export type PublicUserView = AuthUser;

export const API_KEY_TIER_PRESETS: Record<ApiKeyRateLimitTier, { rateLimitPerMin: number; dailyQuota: number }> = {
  starter: { rateLimitPerMin: 60, dailyQuota: 10_000 },
  pro: { rateLimitPerMin: 300, dailyQuota: 100_000 },
  enterprise: { rateLimitPerMin: 1_200, dailyQuota: 1_000_000 },
};

export const DEFAULT_API_KEY_TIER: ApiKeyRateLimitTier = 'starter';
export const DEFAULT_API_KEY_RATE_LIMIT = API_KEY_TIER_PRESETS.starter.rateLimitPerMin;
export const DEFAULT_API_KEY_DAILY_QUOTA = API_KEY_TIER_PRESETS.starter.dailyQuota;
export const MIN_API_KEY_RATE_LIMIT = 1;
export const MAX_API_KEY_RATE_LIMIT = 10_000;
export const MIN_API_KEY_DAILY_QUOTA = 100;
export const MAX_API_KEY_DAILY_QUOTA = 50_000_000;

export function isValidRateLimitTier(val: unknown): val is ApiKeyRateLimitTier {
  return val === 'starter' || val === 'pro' || val === 'enterprise';
}

export interface ApiKeyRecord {
  id: string;
  tenantId: string;
  name: string;
  prefix: string;
  keyHash: string;
  scopes: ApiKeyScope[];
  createdBy: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  rateLimitTier: ApiKeyRateLimitTier;
  rateLimitPerMin: number;
  dailyQuota: number;
  revoked: boolean;
}

export type PublicApiKeyView = ApiKeyView;

export type SessionRecord = UserSessionRecord;

export interface AuthContext {
  authType: 'session' | 'api_key';
  viaCookie: boolean;
  sessionJti: string | null;
  user: UserRecord | null;
  apiKey: ApiKeyRecord | null;
  tenantId: string;
  roleCode: string;
  permissions: PermissionCode[];
  scopes: ApiKeyScope[];
}

export const SESSION_COOKIE_NAME = 'udc_session';

const SESSION_SECRET =
  process.env.COLLECTOR_SESSION_SECRET && process.env.COLLECTOR_SESSION_SECRET.trim().length >= 16
    ? process.env.COLLECTOR_SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const SESSION_TTL_SECONDS = Math.floor(SESSION_TTL_MS / 1000);

function canonicalizeJsonValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonicalizeJsonValue);
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    const v = (value as Record<string, unknown>)[key];
    if (v !== undefined) {
      sorted[key] = canonicalizeJsonValue(v);
    }
  }
  return sorted;
}

/**
 * Deterministic key-sorted JSON serializer so PostgreSQL JSONB round-trips
 * always yield byte-identical canonical payloads for hash-chain verification.
 */
export function stableJsonStringify(value: unknown): string {
  return JSON.stringify(canonicalizeJsonValue(value));
}

export function isRequestHttps(req: Request): boolean {
  const fwdProto = String(req.headers['x-forwarded-proto'] ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return req.secure || fwdProto === 'https';
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const encoded = encodeURIComponent(token);
  const https = isRequestHttps(req);
  const attrs = https
    ? `${SESSION_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; Secure; SameSite=None; Partitioned`
    : `${SESSION_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; SameSite=Lax`;
  res.setHeader('Set-Cookie', attrs);
}

export function clearSessionCookie(req: Request, res: Response): void {
  const https = isRequestHttps(req);
  const attrs = https
    ? `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
    : `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
  res.setHeader('Set-Cookie', attrs);
}

export function verifyCsrfForCookieMutation(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const xrw = String(req.headers['x-requested-with'] ?? '').trim();
  if (xrw === 'UDC-Console') return true;
  const origin = String(req.headers.origin ?? '').trim();
  const expectedHost = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (origin && expectedHost) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost === expectedHost) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(plain: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(plain, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

export function signSessionToken(userId: string, jtiOverride?: string): string {
  const jti = jtiOverride || crypto.randomUUID();
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      exp: Date.now() + SESSION_TTL_MS,
      jti,
    }),
    'utf8',
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): { sub: string; exp: number; jti: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest();
  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return null;
  }
  if (expectedSig.length !== providedSig.length || !crypto.timingSafeEqual(expectedSig, providedSig)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
      jti?: string;
    };
    if (!parsed.sub || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return { sub: parsed.sub, exp: parsed.exp, jti: parsed.jti || '' };
  } catch {
    return null;
  }
}

export function toPublicUser(u: UserRecord): PublicUserView {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    fullName: u.fullName,
    roleCode: u.roleCode,
    roleName: u.roleName,
    permissions: u.permissions,
    active: u.active,
    createdAt: u.createdAt,
  };
}

export function toPublicApiKey(k: ApiKeyRecord): PublicApiKeyView {
  return {
    id: k.id,
    tenantId: k.tenantId,
    name: k.name,
    prefix: k.prefix,
    scopes: k.scopes,
    createdBy: k.createdBy,
    createdAt: k.createdAt,
    lastUsedAt: k.lastUsedAt,
    expiresAt: k.expiresAt,
    rateLimitTier: k.rateLimitTier,
    rateLimitPerMin: k.rateLimitPerMin,
    dailyQuota: k.dailyQuota,
    revoked: k.revoked,
  };
}

export interface EnvelopeOptions<T> {
  status?: number;
  tenantId: string | null;
  data?: T | null;
  meta?: Record<string, unknown> | null;
  error?: { code: string; message: string; details?: unknown } | null;
}

export function sendV1Envelope<T>(res: Response, opts: EnvelopeOptions<T>): void {
  const requestId = crypto.randomUUID();
  const status = opts.status ?? (opts.error ? 400 : 200);
  res.setHeader('X-API-Version', API_VERSION);
  res.setHeader('X-Request-Id', requestId);
  res.status(status).json({
    api_version: API_VERSION,
    request_id: requestId,
    timestamp: new Date().toISOString(),
    tenant_id: opts.tenantId,
    success: !opts.error,
    data: opts.error ? null : (opts.data ?? null),
    meta: opts.error ? null : (opts.meta ?? null),
    error: opts.error ?? null,
  });
}

export function paginateArray<T>(
  items: T[],
  rawPage: unknown,
  rawPageSize: unknown,
  filters: Record<string, unknown>,
): { items: T[]; meta: Record<string, unknown> } {
  const parsedPage = Number(rawPage);
  const parsedSize = Number(rawPageSize);
  const page = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
  const pageSize = Number.isInteger(parsedSize) && parsedSize >= 1 ? Math.min(parsedSize, 100) : 25;
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const sliced = items.slice(start, start + pageSize);
  return {
    items: sliced,
    meta: {
      page: safePage,
      page_size: pageSize,
      total_items: totalItems,
      total_pages: totalPages,
      filters,
    },
  };
}

function sanitizeUsername(raw: string, fallbackEmail: string): string {
  const base = (raw.trim() || fallbackEmail.split('@')[0] || 'user').toLowerCase().replace(/[^a-z0-9._-]+/g, '');
  return base || 'user';
}

function permissionsToApiScopes(perms: PermissionCode[]): ApiKeyScope[] {
  const scopes: ApiKeyScope[] = [];
  if (perms.includes('results:read')) scopes.push('results:read');
  if (perms.includes('runs:read')) scopes.push('runs:read');
  if (perms.includes('quarantine:read')) scopes.push('quarantine:read');
  if (perms.includes('pipeline:run')) scopes.push('pipeline:trigger');
  return scopes;
}

export class PlatformAuthStore {
  private revokedTokens: Set<string> = new Set();
  private envAdminEmail: string;
  private envAdminPassword: string;

  constructor() {
    this.envAdminEmail = (process.env.COLLECTOR_ADMIN_EMAIL ?? '').trim().toLowerCase();
    this.envAdminPassword = (process.env.COLLECTOR_ADMIN_PASSWORD ?? '').trim();
  }

  public async ensureEnvAdminSeeded(): Promise<void> {
    if (this.envAdminEmail && this.envAdminPassword.length >= 8) {
      const existing = await this.findUserByEmail(this.envAdminEmail);
      if (!existing) {
        await this.createAdminAccount(
          sanitizeUsername('', this.envAdminEmail),
          this.envAdminEmail,
          'Platform Administrator',
          this.envAdminPassword,
        );
      }
    }
  }

  public getWorkspaceInfo() {
    return {
      id: DEFAULT_WORKSPACE_ID,
      slug: DEFAULT_WORKSPACE_ID,
      name: DEFAULT_WORKSPACE_NAME,
      mode: 'mono-tenant',
    };
  }

  public async needsBootstrap(): Promise<boolean> {
    const cnt = await identityRepo.countUsers();
    return cnt === 0;
  }

  public isDemoLoginEnabled(): boolean {
    return process.env.NODE_ENV !== 'production' || process.env.COLLECTOR_DEMO_LOGIN === 'true';
  }

  // ---------------------------------------------------------------------------
  // Roles CRUD
  // ---------------------------------------------------------------------------
  public async listRoles(): Promise<RoleRecord[]> {
    return identityRepo.listRoles();
  }

  public async getRoleById(id: string): Promise<RoleRecord | null> {
    return identityRepo.getRoleById(id);
  }

  public async getRoleByCode(code: string): Promise<RoleRecord | null> {
    return identityRepo.getRoleByCode(code);
  }

  public async createRole(input: {
    code: string;
    name: string;
    description: string;
    permissions: PermissionCode[];
  }): Promise<RoleRecord> {
    const cleanCode = input.code
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_|_$/g, '');
    const id = `role-${crypto.randomUUID().slice(0, 8)}`;
    const safePerms = Array.from(
      new Set(input.permissions.filter((p): p is PermissionCode => ALL_PERMISSIONS.includes(p))),
    );
    return identityRepo.insertRole({
      id,
      code: cleanCode,
      name: input.name.trim(),
      description: input.description.trim(),
      permissions: safePerms,
      now: new Date(),
    });
  }

  public async updateRole(
    id: string,
    input: { name?: string; description?: string; permissions?: PermissionCode[] },
  ): Promise<RoleRecord | null> {
    const existing = await this.getRoleById(id);
    if (!existing) return null;
    const nextName = input.name?.trim() || existing.name;
    const nextDesc = input.description !== undefined ? input.description.trim() : existing.description;
    let nextPerms =
      input.permissions !== undefined
        ? Array.from(new Set(input.permissions.filter((p): p is PermissionCode => ALL_PERMISSIONS.includes(p))))
        : existing.permissions;

    // Safeguard: platform_admin must always retain roles:manage and users:manage
    if (existing.code === 'platform_admin') {
      if (!nextPerms.includes('roles:manage')) nextPerms = ['roles:manage', ...nextPerms];
      if (!nextPerms.includes('users:manage')) nextPerms = ['users:manage', ...nextPerms];
    }

    return identityRepo.updateRoleRow(id, {
      name: nextName,
      description: nextDesc,
      permissions: nextPerms,
      updatedAt: new Date(),
    });
  }

  public async deleteRole(id: string): Promise<{ ok: true } | { ok: false; reason: string; status: number }> {
    const existing = await this.getRoleById(id);
    if (!existing) return { ok: false, reason: 'Ruolo non trovato.', status: 404 };
    if (existing.isSystem) {
      return { ok: false, reason: 'I ruoli di sistema predefiniti non possono essere eliminati.', status: 400 };
    }
    if (existing.userCount > 0) {
      return {
        ok: false,
        reason: `Impossibile eliminare: ${existing.userCount} utenti usano ancora questo ruolo.`,
        status: 409,
      };
    }
    await identityRepo.deleteRoleRow(id);
    return { ok: true };
  }

  // ---------------------------------------------------------------------------
  // Users CRUD (Mono-tenant, Multi-user)
  // ---------------------------------------------------------------------------
  private async enrichUserRow(
    r: identityRepo.StoredUserRow,
    rolesByCode?: Map<string, RoleRecord>,
  ): Promise<UserRecord> {
    const username = r.username.trim() || sanitizeUsername('', r.email);
    let roleCode = r.roleCode.trim();
    if (!roleCode) {
      roleCode = r.globalRole === 'super_admin' ? 'platform_admin' : 'operator';
    }
    const role = rolesByCode
      ? (rolesByCode.get(roleCode) ?? rolesByCode.get('viewer') ?? null)
      : ((await this.getRoleByCode(roleCode)) ?? (await this.getRoleByCode('viewer')));

    return {
      id: r.id,
      username,
      email: r.email,
      fullName: r.fullName,
      passwordHash: r.passwordHash,
      roleCode: role?.code ?? 'viewer',
      roleName: role?.name ?? 'Viewer',
      permissions: role?.permissions ?? ['results:read'],
      active: r.active,
      createdAt: r.createdAt,
    };
  }

  public async findUserById(id: string): Promise<UserRecord | null> {
    const row = await identityRepo.findUserRowById(id);
    return row ? this.enrichUserRow(row) : null;
  }

  public async findUserByEmail(email: string): Promise<UserRecord | null> {
    const row = await identityRepo.findUserRowByEmail(email);
    return row ? this.enrichUserRow(row) : null;
  }

  public async findUserByIdentifier(identifier: string): Promise<UserRecord | null> {
    const row = await identityRepo.findUserRowByIdentifier(identifier);
    return row ? this.enrichUserRow(row) : null;
  }

  public async listUsers(): Promise<UserRecord[]> {
    const [rows, roles] = await Promise.all([identityRepo.listUserRows(), identityRepo.listRoles()]);
    const roleMap = new Map(roles.map((role) => [role.code, role]));
    return Promise.all(rows.map((r) => this.enrichUserRow(r, roleMap)));
  }

  public async createAdminAccount(
    username: string,
    email: string,
    fullName: string,
    password: string,
  ): Promise<UserRecord> {
    return this.createUser({
      username: sanitizeUsername(username, email),
      email,
      fullName: fullName.trim() || 'Admin Piattaforma',
      password,
      roleCode: 'platform_admin',
      active: true,
    });
  }

  public async createUser(input: {
    username: string;
    email: string;
    fullName: string;
    password: string;
    roleCode: string;
    active?: boolean;
  }): Promise<UserRecord> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const normalizedUsername = sanitizeUsername(input.username, normalizedEmail);
    const id = `usr-${crypto.randomUUID().slice(0, 8)}`;
    const globalRole = input.roleCode === 'platform_admin' ? 'super_admin' : 'member';
    const inserted = await identityRepo.insertUserRow({
      id,
      username: normalizedUsername,
      email: normalizedEmail,
      fullName: input.fullName.trim(),
      passwordHash: hashPassword(input.password),
      roleCode: input.roleCode,
      globalRole,
      active: input.active !== false,
      createdAt: new Date(),
    });
    return this.enrichUserRow(inserted);
  }

  public async updateUser(
    userId: string,
    updates: {
      username?: string;
      email?: string;
      fullName?: string;
      roleCode?: string;
      active?: boolean;
      password?: string;
    },
  ): Promise<UserRecord | null> {
    const existing = await this.findUserById(userId);
    if (!existing) return null;
    const nextEmail = updates.email ? updates.email.trim().toLowerCase() : existing.email;
    const nextUsername = updates.username ? sanitizeUsername(updates.username, nextEmail) : existing.username;
    const nextFullName = updates.fullName ? updates.fullName.trim() : existing.fullName;
    const nextRoleCode = updates.roleCode ? updates.roleCode.trim().toLowerCase() : existing.roleCode;
    const nextGlobalRole = nextRoleCode === 'platform_admin' ? 'super_admin' : 'member';
    const nextActive = typeof updates.active === 'boolean' ? updates.active : existing.active;
    const nextPasswordHash =
      updates.password && updates.password.length >= 8 ? hashPassword(updates.password) : existing.passwordHash;

    const updated = await identityRepo.updateUserRow(userId, {
      username: nextUsername,
      email: nextEmail,
      fullName: nextFullName,
      passwordHash: nextPasswordHash,
      roleCode: nextRoleCode,
      globalRole: nextGlobalRole,
      active: nextActive,
    });
    return updated ? this.enrichUserRow(updated) : null;
  }

  public async deleteUser(userId: string): Promise<boolean> {
    return identityRepo.deleteUserRow(userId);
  }

  public async ensureDemoPersonaUser(persona: 'platform_admin' | 'user_admin' | 'user'): Promise<UserRecord> {
    const cfg =
      persona === 'platform_admin'
        ? {
            username: 'admin',
            email: 'admin@collector.local',
            fullName: 'Admin Piattaforma',
            roleCode: 'platform_admin',
          }
        : persona === 'user_admin'
          ? {
              username: 'useradmin',
              email: 'useradmin@collector.local',
              fullName: 'Admin Utenti',
              roleCode: 'user_admin',
            }
          : {
              username: 'operatore',
              email: 'operatore@collector.local',
              fullName: 'Utente Operativo',
              roleCode: 'operator',
            };

    const existing = await this.findUserByEmail(cfg.email);
    if (existing) {
      if (!existing.active || existing.roleCode !== cfg.roleCode || existing.fullName.includes('(Demo)')) {
        const updated = await identityRepo.updateDemoUserBasics(existing.id, cfg.roleCode, cfg.fullName);
        if (updated) return this.enrichUserRow(updated);
      }
      return existing;
    }

    const randomSecret = crypto.randomBytes(24).toString('base64url');
    return this.createUser({
      username: cfg.username,
      email: cfg.email,
      fullName: cfg.fullName,
      password: randomSecret,
      roleCode: cfg.roleCode,
      active: true,
    });
  }

  public async authenticatePassword(identifier: string, password: string): Promise<UserRecord | null> {
    const normalized = identifier.trim().toLowerCase();
    const envAdminUsername = this.envAdminEmail.includes('@')
      ? this.envAdminEmail.slice(0, this.envAdminEmail.indexOf('@'))
      : this.envAdminEmail;

    if (
      this.envAdminEmail &&
      this.envAdminPassword.length >= 8 &&
      (normalized === this.envAdminEmail || normalized === envAdminUsername)
    ) {
      const a = Buffer.from(password, 'utf8');
      const b = Buffer.from(this.envAdminPassword, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        const existing = await this.findUserByEmail(this.envAdminEmail);
        return (
          existing ??
          (await this.createAdminAccount(
            envAdminUsername,
            this.envAdminEmail,
            'Platform Administrator',
            this.envAdminPassword,
          ))
        );
      }
      return null;
    }

    const user = await this.findUserByIdentifier(normalized);
    if (!user || !user.active) return null;
    return verifyPassword(password, user.passwordHash) ? user : null;
  }

  public async createSessionForRequest(
    userId: string,
    req: Request,
  ): Promise<{ token: string; jti: string; expiresAt: string }> {
    const jti = crypto.randomUUID();
    const now = new Date();
    const expiresDate = new Date(now.getTime() + SESSION_TTL_MS);
    const expiresAt = expiresDate.toISOString();
    const ipAddress = extractClientIp(req);
    const userAgent = String(req.headers['user-agent'] ?? '').slice(0, 240);

    await identityRepo.createSessionRow({
      jti,
      tenantId: DEFAULT_WORKSPACE_ID,
      userId,
      ipAddress,
      userAgent,
      createdAt: now,
      expiresAt: expiresDate,
    });

    const token = signSessionToken(userId, jti);
    return { token, jti, expiresAt };
  }

  public async revokeToken(token: string): Promise<void> {
    this.revokedTokens.add(token);
    const verified = verifySessionToken(token);
    if (verified?.jti) {
      await identityRepo.revokeSessionByJtiGlobal(verified.jti);
    }
  }

  public async listActiveSessions(filterUserId: string | null, currentJti: string | null): Promise<SessionRecord[]> {
    return identityRepo.listActiveSessionRows(filterUserId, currentJti, DEFAULT_WORKSPACE_ID);
  }

  public async revokeSessionByJti(jti: string, requesterUserId: string, canManageAll: boolean): Promise<boolean> {
    return identityRepo.revokeSessionByJtiScoped(jti, requesterUserId, canManageAll, DEFAULT_WORKSPACE_ID);
  }

  public async revokeOtherSessions(userId: string, currentJti: string | null): Promise<number> {
    return identityRepo.revokeOtherSessionRows(userId, currentJti, DEFAULT_WORKSPACE_ID);
  }

  public async resolveSessionFromRequest(
    req: Request,
  ): Promise<{ user: UserRecord; token: string; jti: string | null; viaCookie: boolean } | null> {
    const authHeader = req.headers.authorization;
    let token = '';
    let viaCookie = false;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice('Bearer '.length).trim();
      viaCookie = false;
    } else {
      const cookies = parseCookieHeader(req.headers.cookie);
      if (cookies[SESSION_COOKIE_NAME]) {
        token = cookies[SESSION_COOKIE_NAME].trim();
        viaCookie = true;
      }
    }
    if (!token || this.revokedTokens.has(token)) return null;
    const verified = verifySessionToken(token);
    if (!verified) return null;

    if (verified.jti) {
      const sessStatus = await identityRepo.getAndTouchSessionByJti(verified.jti);
      if (sessStatus.found && !sessStatus.valid) {
        return null;
      }
    }

    const user = await this.findUserById(verified.sub);
    if (!user || !user.active) return null;
    return { user, token, jti: verified.jti || null, viaCookie };
  }

  // ---------------------------------------------------------------------------
  // Immutable Tamper-Evident Hash-Chained Audit Trail
  // ---------------------------------------------------------------------------
  private buildAuditCanonicalString(row: {
    tenantId: string;
    actorId: string;
    actorUsername: string;
    actorRole: string;
    action: string;
    resourceType: string;
    resourceId: string;
    detailJson: string;
    createdAt: string;
  }): string {
    return [
      row.tenantId,
      row.actorId,
      row.actorUsername,
      row.actorRole,
      row.action,
      row.resourceType,
      row.resourceId,
      row.detailJson,
      row.createdAt,
    ].join('|');
  }

  public async recordAuditLog(input: {
    tenantId?: string;
    actorId: string;
    actorUsername: string;
    actorRole: string;
    action: string;
    resourceType: string;
    resourceId: string;
    detail?: Record<string, unknown>;
  }): Promise<void> {
    const tenantId = input.tenantId ?? DEFAULT_WORKSPACE_ID;
    const now = new Date();
    const detailObj = input.detail ?? {};
    const detailJson = stableJsonStringify(detailObj);

    await identityRepo.appendAuditLog(
      tenantId,
      {
        actorId: input.actorId,
        actorUsername: input.actorUsername,
        actorRole: input.actorRole,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        detail: detailObj,
        createdAt: now,
      },
      (prevHash, createdAtIso) => {
        const canonical = this.buildAuditCanonicalString({
          tenantId,
          actorId: input.actorId,
          actorUsername: input.actorUsername,
          actorRole: input.actorRole,
          action: input.action,
          resourceType: input.resourceType,
          resourceId: input.resourceId,
          detailJson,
          createdAt: createdAtIso,
        });
        return computeAuditChainHash(prevHash, canonical);
      },
    );
  }

  public async verifyAuditLogChain(tenantId = DEFAULT_WORKSPACE_ID): Promise<AuditChainVerification> {
    const rows = await identityRepo.listAllAuditLogsAsc(tenantId);

    let expectedPrev = 'GENESIS';
    let checkedCount = 0;
    let legacyUnchainedCount = 0;
    let latestHash: string | null = null;

    for (const r of rows) {
      const storedHash = r.entryHash;
      const storedPrev = r.prevHash;
      if (!storedHash || !storedPrev) {
        legacyUnchainedCount += 1;
        continue;
      }
      const canonical = this.buildAuditCanonicalString({
        tenantId: r.tenantId,
        actorId: r.actorId,
        actorUsername: r.actorUsername,
        actorRole: r.actorRole,
        action: r.action,
        resourceType: r.resourceType,
        resourceId: r.resourceId,
        detailJson: stableJsonStringify(r.detail ?? {}),
        createdAt: r.createdAt,
      });
      const recomputed = computeAuditChainHash(expectedPrev, canonical);
      if (storedPrev !== expectedPrev || storedHash !== recomputed) {
        return {
          valid: false,
          checkedCount,
          legacyUnchainedCount,
          brokenAtId: r.id,
          latestHash,
        };
      }
      checkedCount += 1;
      expectedPrev = storedHash;
      latestHash = storedHash;
    }

    return {
      valid: true,
      checkedCount,
      legacyUnchainedCount,
      brokenAtId: null,
      latestHash,
    };
  }

  public async listAuditLogs(tenantId = DEFAULT_WORKSPACE_ID, limit = 500): Promise<AuditLogRecord[]> {
    const safeLimit = Math.max(1, Math.min(1000, limit));
    return identityRepo.listAuditLogsDesc(tenantId, safeLimit);
  }

  public async queryAuditLogs(
    tenantId = DEFAULT_WORKSPACE_ID,
    opts: { page?: number; pageSize?: number; search?: string; action?: string } = {},
  ): Promise<{
    logs: AuditLogRecord[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    actions: string[];
  }> {
    return identityRepo.queryAuditLogs(tenantId, opts);
  }

  public async exportAuditLogs(
    tenantId = DEFAULT_WORKSPACE_ID,
    opts: { search?: string; action?: string; limit?: number } = {},
  ): Promise<AuditLogRecord[]> {
    return identityRepo.exportAuditLogs(tenantId, opts);
  }

  // ---------------------------------------------------------------------------
  // API Keys (Scoped to mono-tenant default workspace, with Expiration & Rotation)
  // ---------------------------------------------------------------------------
  private normalizeApiKeyRow(r: identityRepo.StoredApiKeyRow): ApiKeyRecord {
    const rateLimitTier: ApiKeyRateLimitTier = isValidRateLimitTier(r.rateLimitTier)
      ? r.rateLimitTier
      : DEFAULT_API_KEY_TIER;
    const preset = API_KEY_TIER_PRESETS[rateLimitTier];
    const rateLimitPerMin =
      Number.isFinite(r.rateLimitPerMin) && r.rateLimitPerMin >= MIN_API_KEY_RATE_LIMIT
        ? Math.min(Math.floor(r.rateLimitPerMin), MAX_API_KEY_RATE_LIMIT)
        : preset.rateLimitPerMin;
    const dailyQuota =
      Number.isFinite(r.dailyQuota) && r.dailyQuota >= MIN_API_KEY_DAILY_QUOTA
        ? Math.min(Math.floor(r.dailyQuota), MAX_API_KEY_DAILY_QUOTA)
        : preset.dailyQuota;
    return {
      id: r.id,
      tenantId: r.tenantId,
      name: r.name,
      prefix: r.prefix,
      keyHash: r.keyHash,
      scopes: r.scopes as ApiKeyScope[],
      createdBy: r.createdBy,
      createdAt: r.createdAt,
      lastUsedAt: r.lastUsedAt,
      expiresAt: r.expiresAt,
      rateLimitTier,
      rateLimitPerMin,
      dailyQuota,
      revoked: r.revoked,
    };
  }

  public async listApiKeysForWorkspace(): Promise<ApiKeyRecord[]> {
    const rows = await identityRepo.listApiKeys(DEFAULT_WORKSPACE_ID);
    return rows.map((r) => this.normalizeApiKeyRow(r));
  }

  public async createApiKey(
    name: string,
    scopes: ApiKeyScope[],
    createdByEmail: string,
    expiresInDays?: number | null,
    rateLimitPerMin?: number | null,
    rateLimitTier?: ApiKeyRateLimitTier | null,
    dailyQuota?: number | null,
  ): Promise<{ record: ApiKeyRecord; rawKey: string }> {
    const rawSecret = crypto.randomBytes(24).toString('base64url');
    const rawKey = `udc_live_${rawSecret}`;
    const safeScopes: ApiKeyScope[] = scopes.length > 0 ? scopes : ['results:read', 'runs:read'];
    const now = new Date();
    const expiresAt =
      typeof expiresInDays === 'number' && Number.isFinite(expiresInDays) && expiresInDays > 0
        ? new Date(now.getTime() + Math.min(expiresInDays, 3650) * 86_400_000).toISOString()
        : null;
    const safeTier: ApiKeyRateLimitTier = isValidRateLimitTier(rateLimitTier) ? rateLimitTier : DEFAULT_API_KEY_TIER;
    const preset = API_KEY_TIER_PRESETS[safeTier];
    const safeRateLimit =
      typeof rateLimitPerMin === 'number' &&
      Number.isFinite(rateLimitPerMin) &&
      rateLimitPerMin >= MIN_API_KEY_RATE_LIMIT
        ? Math.min(Math.floor(rateLimitPerMin), MAX_API_KEY_RATE_LIMIT)
        : preset.rateLimitPerMin;
    const safeDailyQuota =
      typeof dailyQuota === 'number' && Number.isFinite(dailyQuota) && dailyQuota >= MIN_API_KEY_DAILY_QUOTA
        ? Math.min(Math.floor(dailyQuota), MAX_API_KEY_DAILY_QUOTA)
        : preset.dailyQuota;

    const inserted = await identityRepo.insertApiKey({
      id: `key-${crypto.randomUUID().slice(0, 8)}`,
      tenantId: DEFAULT_WORKSPACE_ID,
      name: name.trim(),
      prefix: rawKey.slice(0, 16),
      keyHash: hashApiKey(rawKey),
      scopes: safeScopes,
      createdBy: createdByEmail,
      createdAt: now,
      expiresAt,
      rateLimitTier: safeTier,
      rateLimitPerMin: safeRateLimit,
      dailyQuota: safeDailyQuota,
    });
    return { record: this.normalizeApiKeyRow(inserted), rawKey };
  }

  public async updateApiKeyRateLimit(
    keyId: string,
    opts: {
      rateLimitTier?: ApiKeyRateLimitTier;
      rateLimitPerMin?: number;
      dailyQuota?: number;
    },
  ): Promise<ApiKeyRecord | null> {
    const existingRow = await identityRepo.getActiveApiKeyById(keyId, DEFAULT_WORKSPACE_ID);
    if (!existingRow) return null;

    const existing = this.normalizeApiKeyRow(existingRow);
    const nextTier: ApiKeyRateLimitTier = isValidRateLimitTier(opts.rateLimitTier)
      ? opts.rateLimitTier
      : existing.rateLimitTier;
    const preset = API_KEY_TIER_PRESETS[nextTier];

    const nextRateLimit =
      typeof opts.rateLimitPerMin === 'number' && Number.isFinite(opts.rateLimitPerMin)
        ? Math.max(MIN_API_KEY_RATE_LIMIT, Math.min(Math.floor(opts.rateLimitPerMin), MAX_API_KEY_RATE_LIMIT))
        : opts.rateLimitTier && opts.rateLimitTier !== existing.rateLimitTier
          ? preset.rateLimitPerMin
          : existing.rateLimitPerMin;

    const nextDailyQuota =
      typeof opts.dailyQuota === 'number' && Number.isFinite(opts.dailyQuota)
        ? Math.max(MIN_API_KEY_DAILY_QUOTA, Math.min(Math.floor(opts.dailyQuota), MAX_API_KEY_DAILY_QUOTA))
        : opts.rateLimitTier && opts.rateLimitTier !== existing.rateLimitTier
          ? preset.dailyQuota
          : existing.dailyQuota;

    const updated = await identityRepo.updateApiKeyRateLimitRow(keyId, DEFAULT_WORKSPACE_ID, {
      rateLimitTier: nextTier,
      rateLimitPerMin: nextRateLimit,
      dailyQuota: nextDailyQuota,
    });
    return updated ? this.normalizeApiKeyRow(updated) : null;
  }

  public async lookupApiKeyRateLimitPolicy(rawApiKey: string): Promise<{
    keyId: string;
    tier: ApiKeyRateLimitTier;
    rateLimitPerMin: number;
    dailyQuota: number;
  } | null> {
    const trimmed = rawApiKey.trim();
    if (!trimmed.startsWith('udc_live_')) return null;
    const digest = hashApiKey(trimmed);
    const r = await identityRepo.findActiveApiKeyByHash(digest);
    if (!r) return null;
    if (r.expiresAt && new Date(r.expiresAt).getTime() <= Date.now()) {
      return null;
    }
    const normalized = this.normalizeApiKeyRow(r);
    return {
      keyId: normalized.id,
      tier: normalized.rateLimitTier,
      rateLimitPerMin: normalized.rateLimitPerMin,
      dailyQuota: normalized.dailyQuota,
    };
  }

  public async rotateApiKey(
    keyId: string,
    actorEmail: string,
  ): Promise<{ oldKeyId: string; record: ApiKeyRecord; rawKey: string } | null> {
    const existingRow = await identityRepo.getActiveApiKeyById(keyId, DEFAULT_WORKSPACE_ID);
    if (!existingRow) return null;

    const existing = this.normalizeApiKeyRow(existingRow);
    let expiresInDays: number | null = null;
    if (existing.expiresAt) {
      const origMs = new Date(existing.expiresAt).getTime() - new Date(existing.createdAt).getTime();
      if (origMs > 0) {
        expiresInDays = Math.max(1, Math.round(origMs / 86_400_000));
      }
    }

    const rawSecret = crypto.randomBytes(24).toString('base64url');
    const rawKey = `udc_live_${rawSecret}`;
    const now = new Date();
    const expiresAt =
      typeof expiresInDays === 'number' && Number.isFinite(expiresInDays) && expiresInDays > 0
        ? new Date(now.getTime() + Math.min(expiresInDays, 3650) * 86_400_000).toISOString()
        : null;

    const inserted = await identityRepo.rotateApiKeyAtomic(existing.id, DEFAULT_WORKSPACE_ID, {
      id: `key-${crypto.randomUUID().slice(0, 8)}`,
      name: existing.name,
      prefix: rawKey.slice(0, 16),
      keyHash: hashApiKey(rawKey),
      scopes: existing.scopes,
      createdBy: actorEmail,
      createdAt: now,
      expiresAt,
      rateLimitTier: existing.rateLimitTier,
      rateLimitPerMin: existing.rateLimitPerMin,
      dailyQuota: existing.dailyQuota,
    });

    return {
      oldKeyId: existing.id,
      record: this.normalizeApiKeyRow(inserted),
      rawKey,
    };
  }

  public async revokeApiKey(keyId: string): Promise<boolean> {
    return identityRepo.revokeApiKeyRow(keyId, DEFAULT_WORKSPACE_ID);
  }

  public async resolveAuthContext(req: Request, allowApiKey: boolean): Promise<AuthContext | null> {
    if (allowApiKey) {
      const rawApiKey = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : '';
      if (rawApiKey.startsWith('udc_live_')) {
        const digest = hashApiKey(rawApiKey);
        const r = await identityRepo.findActiveApiKeyByHash(digest);
        if (!r) return null;
        if (r.expiresAt && new Date(r.expiresAt).getTime() <= Date.now()) {
          return null;
        }
        const now = new Date();
        await identityRepo.touchApiKeyLastUsed(r.id, now);
        const keyRec: ApiKeyRecord = {
          ...this.normalizeApiKeyRow(r),
          lastUsedAt: now.toISOString(),
        };
        return {
          authType: 'api_key',
          viaCookie: false,
          sessionJti: null,
          user: null,
          apiKey: keyRec,
          tenantId: DEFAULT_WORKSPACE_ID,
          roleCode: 'api_key',
          permissions: [],
          scopes: keyRec.scopes,
        };
      }
    }

    const session = await this.resolveSessionFromRequest(req);
    if (!session) return null;
    const { user, viaCookie, jti } = session;

    return {
      authType: 'session',
      viaCookie,
      sessionJti: jti,
      user,
      apiKey: null,
      tenantId: DEFAULT_WORKSPACE_ID,
      roleCode: user.roleCode,
      permissions: user.permissions,
      scopes: permissionsToApiScopes(user.permissions),
    };
  }
}
