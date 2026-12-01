import crypto from 'crypto';
import type { Request, Response } from 'express';
import { computeAuditChainHash } from './crypto.js';
import { DEFAULT_WORKSPACE_ID, DEFAULT_WORKSPACE_NAME, getConsoleDb } from './db.js';
import { API_VERSION } from './openapi.js';
import { extractClientIp } from './security.js';

export type PermissionCode =
  | 'roles:manage'
  | 'users:manage'
  | 'apikeys:manage'
  | 'connections:manage'
  | 'pipeline:run'
  | 'results:read'
  | 'runs:read'
  | 'quarantine:read';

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

export type ApiKeyScope = 'results:read' | 'runs:read' | 'quarantine:read' | 'pipeline:trigger';

export interface RoleRecord {
  id: string;
  code: string;
  name: string;
  description: string;
  permissions: PermissionCode[];
  isSystem: boolean;
  userCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface UserRecord {
  id: string;
  username: string;
  email: string;
  fullName: string;
  passwordHash: string;
  roleCode: string;
  roleName: string;
  permissions: PermissionCode[];
  active: boolean;
  createdAt: string;
}

export interface PublicUserView {
  id: string;
  username: string;
  email: string;
  fullName: string;
  roleCode: string;
  roleName: string;
  permissions: PermissionCode[];
  active: boolean;
  createdAt: string;
}

export type ApiKeyRateLimitTier = 'starter' | 'pro' | 'enterprise';

export const API_KEY_TIER_PRESETS: Record<
  ApiKeyRateLimitTier,
  { rateLimitPerMin: number; dailyQuota: number }
> = {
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

export interface PublicApiKeyView {
  id: string;
  tenantId: string;
  name: string;
  prefix: string;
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

export interface SessionRecord {
  jti: string;
  userId: string;
  username: string;
  fullName: string;
  roleCode: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revoked: boolean;
  isCurrent?: boolean;
}

export interface AuditLogRecord {
  id: number;
  tenantId: string;
  actorId: string;
  actorUsername: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  detail: Record<string, unknown>;
  prevHash: string | null;
  entryHash: string | null;
  createdAt: string;
}

export interface AuditChainVerification {
  valid: boolean;
  checkedCount: number;
  legacyUnchainedCount: number;
  brokenAtId: number | null;
  latestHash: string | null;
}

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

export function isRequestHttps(req: Request): boolean {
  const fwdProto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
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
  const base = (raw.trim() || fallbackEmail.split('@')[0] || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '');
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
    getConsoleDb();
    this.envAdminEmail = (process.env.COLLECTOR_ADMIN_EMAIL ?? '').trim().toLowerCase();
    this.envAdminPassword = (process.env.COLLECTOR_ADMIN_PASSWORD ?? '').trim();

    if (this.envAdminEmail && this.envAdminPassword.length >= 8) {
      const existing = this.findUserByEmail(this.envAdminEmail);
      if (!existing) {
        this.createAdminAccount(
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

  public needsBootstrap(): boolean {
    const db = getConsoleDb();
    const row = db.prepare('SELECT COUNT(*) AS cnt FROM console_users').get() as { cnt: number };
    return Number(row.cnt) === 0;
  }

  public isDemoLoginEnabled(): boolean {
    return process.env.NODE_ENV !== 'production' || process.env.COLLECTOR_DEMO_LOGIN === 'true';
  }

  // ---------------------------------------------------------------------------
  // Roles CRUD
  // ---------------------------------------------------------------------------
  private mapRoleRow(r: Record<string, unknown>): RoleRecord {
    const db = getConsoleDb();
    const code = String(r.code);
    const cntRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM console_users WHERE role_code = ?')
      .get(code) as { cnt: number };
    let perms: PermissionCode[] = [];
    try {
      const parsed = JSON.parse(String(r.permissions_json));
      if (Array.isArray(parsed)) {
        perms = parsed.filter((p): p is PermissionCode => ALL_PERMISSIONS.includes(p as PermissionCode));
      }
    } catch {
      perms = [];
    }
    return {
      id: String(r.id),
      code,
      name: String(r.name),
      description: String(r.description),
      permissions: perms,
      isSystem: Number(r.is_system) === 1,
      userCount: Number(cntRow.cnt),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  public listRoles(): RoleRecord[] {
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT * FROM console_roles ORDER BY is_system DESC, created_at ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapRoleRow(r));
  }

  public getRoleById(id: string): RoleRecord | null {
    const db = getConsoleDb();
    const r = db.prepare('SELECT * FROM console_roles WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return r ? this.mapRoleRow(r) : null;
  }

  public getRoleByCode(code: string): RoleRecord | null {
    const db = getConsoleDb();
    const r = db
      .prepare('SELECT * FROM console_roles WHERE code = ?')
      .get(code.trim().toLowerCase()) as Record<string, unknown> | undefined;
    return r ? this.mapRoleRow(r) : null;
  }

  public createRole(input: {
    code: string;
    name: string;
    description: string;
    permissions: PermissionCode[];
  }): RoleRecord {
    const db = getConsoleDb();
    const cleanCode = input.code
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_|_$/g, '');
    const id = `role-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const safePerms = Array.from(
      new Set(input.permissions.filter((p): p is PermissionCode => ALL_PERMISSIONS.includes(p))),
    );
    db.prepare(
      `INSERT INTO console_roles (id, code, name, description, permissions_json, is_system, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
    ).run(id, cleanCode, input.name.trim(), input.description.trim(), JSON.stringify(safePerms), now, now);
    return this.getRoleById(id)!;
  }

  public updateRole(
    id: string,
    input: { name?: string; description?: string; permissions?: PermissionCode[] },
  ): RoleRecord | null {
    const existing = this.getRoleById(id);
    if (!existing) return null;
    const db = getConsoleDb();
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

    const now = new Date().toISOString();
    db.prepare(
      'UPDATE console_roles SET name = ?, description = ?, permissions_json = ?, updated_at = ? WHERE id = ?',
    ).run(nextName, nextDesc, JSON.stringify(nextPerms), now, id);
    return this.getRoleById(id);
  }

  public deleteRole(id: string): { ok: true } | { ok: false; reason: string; status: number } {
    const existing = this.getRoleById(id);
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
    const db = getConsoleDb();
    db.prepare('DELETE FROM console_roles WHERE id = ?').run(id);
    return { ok: true };
  }

  // ---------------------------------------------------------------------------
  // Users CRUD (Mono-tenant, Multi-user)
  // ---------------------------------------------------------------------------
  private mapUserRow(r: Record<string, unknown>): UserRecord {
    const email = String(r.email);
    const rawUsername = String(r.username ?? '').trim();
    const username = rawUsername || sanitizeUsername('', email);
    let roleCode = String(r.role_code ?? '').trim();
    if (!roleCode) {
      roleCode = String(r.global_role) === 'super_admin' ? 'platform_admin' : 'operator';
    }
    const role = this.getRoleByCode(roleCode) ?? this.getRoleByCode('viewer');
    return {
      id: String(r.id),
      username,
      email,
      fullName: String(r.full_name),
      passwordHash: String(r.password_hash),
      roleCode: role?.code ?? 'viewer',
      roleName: role?.name ?? 'Viewer',
      permissions: role?.permissions ?? ['results:read'],
      active: Number(r.active) === 1,
      createdAt: String(r.created_at),
    };
  }

  public findUserById(id: string): UserRecord | null {
    const db = getConsoleDb();
    const r = db.prepare('SELECT * FROM console_users WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return r ? this.mapUserRow(r) : null;
  }

  public findUserByEmail(email: string): UserRecord | null {
    const db = getConsoleDb();
    const r = db
      .prepare('SELECT * FROM console_users WHERE LOWER(email) = ?')
      .get(email.trim().toLowerCase()) as Record<string, unknown> | undefined;
    return r ? this.mapUserRow(r) : null;
  }

  public findUserByIdentifier(identifier: string): UserRecord | null {
    const clean = identifier.trim().toLowerCase();
    if (!clean) return null;
    const db = getConsoleDb();
    const r = db
      .prepare(
        `SELECT * FROM console_users
         WHERE LOWER(email) = ?
            OR LOWER(username) = ?
            OR (instr(email, '@') > 1 AND LOWER(substr(email, 1, instr(email, '@') - 1)) = ?)
         ORDER BY created_at ASC
         LIMIT 1`,
      )
      .get(clean, clean, clean) as Record<string, unknown> | undefined;
    return r ? this.mapUserRow(r) : null;
  }

  public listUsers(): UserRecord[] {
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT * FROM console_users ORDER BY created_at DESC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapUserRow(r));
  }

  public createAdminAccount(username: string, email: string, fullName: string, password: string): UserRecord {
    return this.createUser({
      username: sanitizeUsername(username, email),
      email,
      fullName: fullName.trim() || 'Admin Piattaforma',
      password,
      roleCode: 'platform_admin',
      active: true,
    });
  }

  public createUser(input: {
    username: string;
    email: string;
    fullName: string;
    password: string;
    roleCode: string;
    active?: boolean;
  }): UserRecord {
    const db = getConsoleDb();
    const normalizedEmail = input.email.trim().toLowerCase();
    const normalizedUsername = sanitizeUsername(input.username, normalizedEmail);
    const id = `usr-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const globalRole = input.roleCode === 'platform_admin' ? 'super_admin' : 'member';
    const isActive = input.active === false ? 0 : 1;

    db.prepare(
      `INSERT INTO console_users
        (id, username, email, full_name, password_hash, role_code, global_role, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      normalizedUsername,
      normalizedEmail,
      input.fullName.trim(),
      hashPassword(input.password),
      input.roleCode,
      globalRole,
      isActive,
      now,
    );

    return this.findUserById(id)!;
  }

  public updateUser(
    userId: string,
    updates: {
      username?: string;
      email?: string;
      fullName?: string;
      roleCode?: string;
      active?: boolean;
      password?: string;
    },
  ): UserRecord | null {
    const existing = this.findUserById(userId);
    if (!existing) return null;
    const db = getConsoleDb();
    const nextEmail = updates.email ? updates.email.trim().toLowerCase() : existing.email;
    const nextUsername = updates.username
      ? sanitizeUsername(updates.username, nextEmail)
      : existing.username;
    const nextFullName = updates.fullName ? updates.fullName.trim() : existing.fullName;
    const nextRoleCode = updates.roleCode ? updates.roleCode.trim().toLowerCase() : existing.roleCode;
    const nextGlobalRole = nextRoleCode === 'platform_admin' ? 'super_admin' : 'member';
    const nextActive = typeof updates.active === 'boolean' ? (updates.active ? 1 : 0) : existing.active ? 1 : 0;
    const nextPasswordHash =
      updates.password && updates.password.length >= 8 ? hashPassword(updates.password) : existing.passwordHash;

    db.prepare(
      `UPDATE console_users
       SET username = ?, email = ?, full_name = ?, password_hash = ?, role_code = ?, global_role = ?, active = ?
       WHERE id = ?`,
    ).run(nextUsername, nextEmail, nextFullName, nextPasswordHash, nextRoleCode, nextGlobalRole, nextActive, userId);

    return this.findUserById(userId);
  }

  public deleteUser(userId: string): boolean {
    const db = getConsoleDb();
    const res = db.prepare('DELETE FROM console_users WHERE id = ?').run(userId);
    return Number(res.changes) > 0;
  }

  public ensureDemoPersonaUser(persona: 'platform_admin' | 'user_admin' | 'user'): UserRecord {
    const db = getConsoleDb();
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

    const existing = this.findUserByEmail(cfg.email);
    if (existing) {
      if (!existing.active || existing.roleCode !== cfg.roleCode || existing.fullName.includes('(Demo)')) {
        db.prepare('UPDATE console_users SET active = 1, role_code = ?, full_name = ? WHERE id = ?').run(
          cfg.roleCode,
          cfg.fullName,
          existing.id,
        );
        return this.findUserById(existing.id)!;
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

  public authenticatePassword(identifier: string, password: string): UserRecord | null {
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
        const existing = this.findUserByEmail(this.envAdminEmail);
        return (
          existing ??
          this.createAdminAccount(envAdminUsername, this.envAdminEmail, 'Platform Administrator', this.envAdminPassword)
        );
      }
      return null;
    }

    const user = this.findUserByIdentifier(normalized);
    if (!user || !user.active) return null;
    return verifyPassword(password, user.passwordHash) ? user : null;
  }

  public createSessionForRequest(userId: string, req: Request): { token: string; jti: string; expiresAt: string } {
    const db = getConsoleDb();
    const jti = crypto.randomUUID();
    const now = new Date();
    const nowIso = now.toISOString();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
    const ipAddress = extractClientIp(req);
    const userAgent = String(req.headers['user-agent'] ?? '').slice(0, 240);

    db.prepare(
      `INSERT INTO user_sessions (jti, user_id, ip_address, user_agent, created_at, last_seen_at, expires_at, revoked)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
    ).run(jti, userId, ipAddress, userAgent, nowIso, nowIso, expiresAt);

    const token = signSessionToken(userId, jti);
    return { token, jti, expiresAt };
  }

  public revokeToken(token: string): void {
    this.revokedTokens.add(token);
    const verified = verifySessionToken(token);
    if (verified?.jti) {
      const db = getConsoleDb();
      db.prepare('UPDATE user_sessions SET revoked = 1 WHERE jti = ?').run(verified.jti);
    }
  }

  public listActiveSessions(filterUserId: string | null, currentJti: string | null): SessionRecord[] {
    const db = getConsoleDb();
    const nowIso = new Date().toISOString();
    const sql = filterUserId
      ? `SELECT s.*, u.username, u.full_name, u.role_code
         FROM user_sessions s
         JOIN console_users u ON u.id = s.user_id
         WHERE s.revoked = 0 AND s.expires_at > ? AND s.user_id = ?
         ORDER BY s.last_seen_at DESC`
      : `SELECT s.*, u.username, u.full_name, u.role_code
         FROM user_sessions s
         JOIN console_users u ON u.id = s.user_id
         WHERE s.revoked = 0 AND s.expires_at > ?
         ORDER BY s.last_seen_at DESC`;
    const rows = (filterUserId
      ? db.prepare(sql).all(nowIso, filterUserId)
      : db.prepare(sql).all(nowIso)) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      jti: String(r.jti),
      userId: String(r.user_id),
      username: String(r.username ?? ''),
      fullName: String(r.full_name ?? ''),
      roleCode: String(r.role_code ?? ''),
      ipAddress: String(r.ip_address ?? 'unknown'),
      userAgent: String(r.user_agent ?? ''),
      createdAt: String(r.created_at),
      lastSeenAt: String(r.last_seen_at),
      expiresAt: String(r.expires_at),
      revoked: Number(r.revoked) === 1,
      isCurrent: Boolean(currentJti && String(r.jti) === currentJti),
    }));
  }

  public revokeSessionByJti(jti: string, requesterUserId: string, canManageAll: boolean): boolean {
    const db = getConsoleDb();
    const res = canManageAll
      ? db.prepare('UPDATE user_sessions SET revoked = 1 WHERE jti = ? AND revoked = 0').run(jti)
      : db.prepare('UPDATE user_sessions SET revoked = 1 WHERE jti = ? AND user_id = ? AND revoked = 0').run(jti, requesterUserId);
    return Number(res.changes) > 0;
  }

  public revokeOtherSessions(userId: string, currentJti: string | null): number {
    const db = getConsoleDb();
    const res = currentJti
      ? db.prepare('UPDATE user_sessions SET revoked = 1 WHERE user_id = ? AND jti != ? AND revoked = 0').run(userId, currentJti)
      : db.prepare('UPDATE user_sessions SET revoked = 1 WHERE user_id = ? AND revoked = 0').run(userId);
    return Number(res.changes);
  }

  public resolveSessionFromRequest(
    req: Request,
  ): { user: UserRecord; token: string; jti: string | null; viaCookie: boolean } | null {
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
      const db = getConsoleDb();
      const sess = db
        .prepare('SELECT revoked, expires_at FROM user_sessions WHERE jti = ?')
        .get(verified.jti) as { revoked: number; expires_at: string } | undefined;
      if (sess) {
        if (Number(sess.revoked) === 1 || new Date(sess.expires_at).getTime() <= Date.now()) {
          return null;
        }
        db.prepare('UPDATE user_sessions SET last_seen_at = ? WHERE jti = ?').run(new Date().toISOString(), verified.jti);
      }
    }

    const user = this.findUserById(verified.sub);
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

  public recordAuditLog(input: {
    tenantId?: string;
    actorId: string;
    actorUsername: string;
    actorRole: string;
    action: string;
    resourceType: string;
    resourceId: string;
    detail?: Record<string, unknown>;
  }): void {
    const db = getConsoleDb();
    const tenantId = input.tenantId ?? DEFAULT_WORKSPACE_ID;
    const now = new Date().toISOString();
    const detailJson = JSON.stringify(input.detail ?? {});

    const latest = db
      .prepare('SELECT entry_hash FROM audit_logs WHERE tenant_id = ? AND entry_hash IS NOT NULL ORDER BY id DESC LIMIT 1')
      .get(tenantId) as { entry_hash: string } | undefined;
    const prevHash = latest?.entry_hash ?? 'GENESIS';
    const canonical = this.buildAuditCanonicalString({
      tenantId,
      actorId: input.actorId,
      actorUsername: input.actorUsername,
      actorRole: input.actorRole,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      detailJson,
      createdAt: now,
    });
    const entryHash = computeAuditChainHash(prevHash, canonical);

    db.prepare(
      `INSERT INTO audit_logs
        (tenant_id, actor_id, actor_username, actor_role, action, resource_type, resource_id, detail_json, prev_hash, entry_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      tenantId,
      input.actorId,
      input.actorUsername,
      input.actorRole,
      input.action,
      input.resourceType,
      input.resourceId,
      detailJson,
      prevHash,
      entryHash,
      now,
    );
  }

  private mapAuditRow(r: Record<string, unknown>): AuditLogRecord {
    let detail: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(String(r.detail_json ?? '{}'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        detail = parsed as Record<string, unknown>;
      }
    } catch {
      detail = {};
    }
    return {
      id: Number(r.id),
      tenantId: String(r.tenant_id),
      actorId: String(r.actor_id),
      actorUsername: String(r.actor_username),
      actorRole: String(r.actor_role),
      action: String(r.action),
      resourceType: String(r.resource_type),
      resourceId: String(r.resource_id),
      detail,
      prevHash: r.prev_hash ? String(r.prev_hash) : null,
      entryHash: r.entry_hash ? String(r.entry_hash) : null,
      createdAt: String(r.created_at),
    };
  }

  public verifyAuditLogChain(tenantId = DEFAULT_WORKSPACE_ID): AuditChainVerification {
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT * FROM audit_logs WHERE tenant_id = ? ORDER BY id ASC')
      .all(tenantId) as Array<Record<string, unknown>>;

    let expectedPrev = 'GENESIS';
    let checkedCount = 0;
    let legacyUnchainedCount = 0;
    let latestHash: string | null = null;

    for (const r of rows) {
      const storedHash = r.entry_hash ? String(r.entry_hash) : null;
      const storedPrev = r.prev_hash ? String(r.prev_hash) : null;
      if (!storedHash || !storedPrev) {
        legacyUnchainedCount += 1;
        continue;
      }
      const canonical = this.buildAuditCanonicalString({
        tenantId: String(r.tenant_id),
        actorId: String(r.actor_id),
        actorUsername: String(r.actor_username),
        actorRole: String(r.actor_role),
        action: String(r.action),
        resourceType: String(r.resource_type),
        resourceId: String(r.resource_id),
        detailJson: String(r.detail_json ?? '{}'),
        createdAt: String(r.created_at),
      });
      const recomputed = computeAuditChainHash(expectedPrev, canonical);
      if (storedPrev !== expectedPrev || storedHash !== recomputed) {
        return {
          valid: false,
          checkedCount,
          legacyUnchainedCount,
          brokenAtId: Number(r.id),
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

  public listAuditLogs(tenantId = DEFAULT_WORKSPACE_ID, limit = 500): AuditLogRecord[] {
    const db = getConsoleDb();
    const safeLimit = Math.max(1, Math.min(1000, limit));
    const rows = db
      .prepare('SELECT * FROM audit_logs WHERE tenant_id = ? ORDER BY id DESC LIMIT ?')
      .all(tenantId, safeLimit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapAuditRow(r));
  }

  public queryAuditLogs(
    tenantId = DEFAULT_WORKSPACE_ID,
    opts: { page?: number; pageSize?: number; search?: string; action?: string } = {},
  ): {
    logs: AuditLogRecord[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    actions: string[];
  } {
    const db = getConsoleDb();
    const whereParts: string[] = ['tenant_id = ?'];
    const params: Array<string | number> = [tenantId];

    const action = (opts.action ?? '').trim();
    if (action && action.toUpperCase() !== 'ALL') {
      whereParts.push('action = ?');
      params.push(action);
    }

    const search = (opts.search ?? '').trim().toLowerCase();
    if (search) {
      const like = `%${search}%`;
      whereParts.push(
        '(LOWER(actor_username) LIKE ? OR LOWER(actor_role) LIKE ? OR LOWER(action) LIKE ? OR LOWER(resource_type) LIKE ? OR LOWER(resource_id) LIKE ? OR LOWER(detail_json) LIKE ?)',
      );
      params.push(like, like, like, like, like, like);
    }

    const whereClause = whereParts.join(' AND ');
    const countRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM audit_logs WHERE ${whereClause}`)
      .get(...params) as { cnt: number };
    const total = Number(countRow.cnt);

    const safePageSize = Math.max(1, Math.min(200, Number.isInteger(Number(opts.pageSize)) ? Number(opts.pageSize) : 10));
    const totalPages = Math.max(1, Math.ceil(total / safePageSize));
    const requestedPage = Number.isInteger(Number(opts.page)) && Number(opts.page) >= 1 ? Number(opts.page) : 1;
    const safePage = Math.min(requestedPage, totalPages);
    const offset = (safePage - 1) * safePageSize;

    const rows = db
      .prepare(
        `SELECT * FROM audit_logs
         WHERE ${whereClause}
         ORDER BY id DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, safePageSize, offset) as Array<Record<string, unknown>>;

    const actionRows = db
      .prepare('SELECT DISTINCT action FROM audit_logs WHERE tenant_id = ? ORDER BY action ASC')
      .all(tenantId) as Array<{ action: string }>;

    return {
      logs: rows.map((r) => this.mapAuditRow(r)),
      total,
      page: safePage,
      pageSize: safePageSize,
      totalPages,
      actions: actionRows.map((a) => String(a.action)),
    };
  }

  public exportAuditLogs(
    tenantId = DEFAULT_WORKSPACE_ID,
    opts: { search?: string; action?: string; limit?: number } = {},
  ): AuditLogRecord[] {
    const db = getConsoleDb();
    const whereParts: string[] = ['tenant_id = ?'];
    const params: Array<string | number> = [tenantId];

    const action = (opts.action ?? '').trim();
    if (action && action.toUpperCase() !== 'ALL') {
      whereParts.push('action = ?');
      params.push(action);
    }

    const search = (opts.search ?? '').trim().toLowerCase();
    if (search) {
      const like = `%${search}%`;
      whereParts.push(
        '(LOWER(actor_username) LIKE ? OR LOWER(actor_role) LIKE ? OR LOWER(action) LIKE ? OR LOWER(resource_type) LIKE ? OR LOWER(resource_id) LIKE ? OR LOWER(detail_json) LIKE ?)',
      );
      params.push(like, like, like, like, like, like);
    }

    const limit = Math.max(1, Math.min(5000, opts.limit ?? 5000));
    const rows = db
      .prepare(`SELECT * FROM audit_logs WHERE ${whereParts.join(' AND ')} ORDER BY id DESC LIMIT ?`)
      .all(...params, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapAuditRow(r));
  }

  // ---------------------------------------------------------------------------
  // API Keys (Scoped to mono-tenant default workspace, with Expiration & Rotation)
  // ---------------------------------------------------------------------------
  private mapApiKeyRow(r: Record<string, unknown>): ApiKeyRecord {
    const rawTier = String(r.rate_limit_tier ?? '');
    const rateLimitTier: ApiKeyRateLimitTier = isValidRateLimitTier(rawTier)
      ? rawTier
      : DEFAULT_API_KEY_TIER;
    const preset = API_KEY_TIER_PRESETS[rateLimitTier];
    const rawLimit = Number(r.rate_limit_per_min);
    const rateLimitPerMin =
      Number.isFinite(rawLimit) && rawLimit >= MIN_API_KEY_RATE_LIMIT
        ? Math.min(Math.floor(rawLimit), MAX_API_KEY_RATE_LIMIT)
        : preset.rateLimitPerMin;
    const rawDaily = Number(r.daily_quota);
    const dailyQuota =
      Number.isFinite(rawDaily) && rawDaily >= MIN_API_KEY_DAILY_QUOTA
        ? Math.min(Math.floor(rawDaily), MAX_API_KEY_DAILY_QUOTA)
        : preset.dailyQuota;
    return {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      name: String(r.name),
      prefix: String(r.prefix),
      keyHash: String(r.key_hash),
      scopes: JSON.parse(String(r.scopes_json)) as ApiKeyScope[],
      createdBy: String(r.created_by),
      createdAt: String(r.created_at),
      lastUsedAt: r.last_used_at ? String(r.last_used_at) : null,
      expiresAt: r.expires_at ? String(r.expires_at) : null,
      rateLimitTier,
      rateLimitPerMin,
      dailyQuota,
      revoked: Number(r.revoked) === 1,
    };
  }

  public listApiKeysForWorkspace(): ApiKeyRecord[] {
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT * FROM tenant_api_keys WHERE tenant_id = ? ORDER BY created_at DESC')
      .all(DEFAULT_WORKSPACE_ID) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapApiKeyRow(r));
  }

  public createApiKey(
    name: string,
    scopes: ApiKeyScope[],
    createdByEmail: string,
    expiresInDays?: number | null,
    rateLimitPerMin?: number | null,
    rateLimitTier?: ApiKeyRateLimitTier | null,
    dailyQuota?: number | null,
  ): { record: ApiKeyRecord; rawKey: string } {
    const db = getConsoleDb();
    const rawSecret = crypto.randomBytes(24).toString('base64url');
    const rawKey = `udc_live_${rawSecret}`;
    const safeScopes: ApiKeyScope[] = scopes.length > 0 ? scopes : ['results:read', 'runs:read'];
    const now = new Date();
    const expiresAt =
      typeof expiresInDays === 'number' && Number.isFinite(expiresInDays) && expiresInDays > 0
        ? new Date(now.getTime() + Math.min(expiresInDays, 3650) * 86_400_000).toISOString()
        : null;
    const safeTier: ApiKeyRateLimitTier = isValidRateLimitTier(rateLimitTier)
      ? rateLimitTier
      : DEFAULT_API_KEY_TIER;
    const preset = API_KEY_TIER_PRESETS[safeTier];
    const safeRateLimit =
      typeof rateLimitPerMin === 'number' &&
      Number.isFinite(rateLimitPerMin) &&
      rateLimitPerMin >= MIN_API_KEY_RATE_LIMIT
        ? Math.min(Math.floor(rateLimitPerMin), MAX_API_KEY_RATE_LIMIT)
        : preset.rateLimitPerMin;
    const safeDailyQuota =
      typeof dailyQuota === 'number' &&
      Number.isFinite(dailyQuota) &&
      dailyQuota >= MIN_API_KEY_DAILY_QUOTA
        ? Math.min(Math.floor(dailyQuota), MAX_API_KEY_DAILY_QUOTA)
        : preset.dailyQuota;

    const record: ApiKeyRecord = {
      id: `key-${crypto.randomUUID().slice(0, 8)}`,
      tenantId: DEFAULT_WORKSPACE_ID,
      name: name.trim(),
      prefix: rawKey.slice(0, 16),
      keyHash: hashApiKey(rawKey),
      scopes: safeScopes,
      createdBy: createdByEmail,
      createdAt: now.toISOString(),
      lastUsedAt: null,
      expiresAt,
      rateLimitTier: safeTier,
      rateLimitPerMin: safeRateLimit,
      dailyQuota: safeDailyQuota,
      revoked: false,
    };
    db.prepare(
      `INSERT INTO tenant_api_keys
        (id, tenant_id, name, prefix, key_hash, scopes_json, created_by, created_at, last_used_at, expires_at, rate_limit_tier, rate_limit_per_min, daily_quota, revoked)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, 0)`,
    ).run(
      record.id,
      record.tenantId,
      record.name,
      record.prefix,
      record.keyHash,
      JSON.stringify(record.scopes),
      record.createdBy,
      record.createdAt,
      record.expiresAt,
      record.rateLimitTier,
      record.rateLimitPerMin,
      record.dailyQuota,
    );
    return { record, rawKey };
  }

  public updateApiKeyRateLimit(
    keyId: string,
    opts: {
      rateLimitTier?: ApiKeyRateLimitTier;
      rateLimitPerMin?: number;
      dailyQuota?: number;
    },
  ): ApiKeyRecord | null {
    const db = getConsoleDb();
    const existingRow = db
      .prepare('SELECT * FROM tenant_api_keys WHERE id = ? AND tenant_id = ? AND revoked = 0')
      .get(keyId, DEFAULT_WORKSPACE_ID) as Record<string, unknown> | undefined;
    if (!existingRow) return null;

    const existing = this.mapApiKeyRow(existingRow);
    const nextTier: ApiKeyRateLimitTier = isValidRateLimitTier(opts.rateLimitTier)
      ? opts.rateLimitTier
      : existing.rateLimitTier;
    const preset = API_KEY_TIER_PRESETS[nextTier];

    const nextRateLimit =
      typeof opts.rateLimitPerMin === 'number' && Number.isFinite(opts.rateLimitPerMin)
        ? Math.max(
            MIN_API_KEY_RATE_LIMIT,
            Math.min(Math.floor(opts.rateLimitPerMin), MAX_API_KEY_RATE_LIMIT),
          )
        : opts.rateLimitTier && opts.rateLimitTier !== existing.rateLimitTier
          ? preset.rateLimitPerMin
          : existing.rateLimitPerMin;

    const nextDailyQuota =
      typeof opts.dailyQuota === 'number' && Number.isFinite(opts.dailyQuota)
        ? Math.max(
            MIN_API_KEY_DAILY_QUOTA,
            Math.min(Math.floor(opts.dailyQuota), MAX_API_KEY_DAILY_QUOTA),
          )
        : opts.rateLimitTier && opts.rateLimitTier !== existing.rateLimitTier
          ? preset.dailyQuota
          : existing.dailyQuota;

    const res = db
      .prepare(
        `UPDATE tenant_api_keys
         SET rate_limit_tier = ?, rate_limit_per_min = ?, daily_quota = ?
         WHERE id = ? AND tenant_id = ? AND revoked = 0`,
      )
      .run(nextTier, nextRateLimit, nextDailyQuota, keyId, DEFAULT_WORKSPACE_ID);
    if (Number(res.changes) === 0) return null;
    const updatedRow = db
      .prepare('SELECT * FROM tenant_api_keys WHERE id = ? AND tenant_id = ?')
      .get(keyId, DEFAULT_WORKSPACE_ID) as Record<string, unknown> | undefined;
    return updatedRow ? this.mapApiKeyRow(updatedRow) : null;
  }

  public lookupApiKeyRateLimitPolicy(rawApiKey: string): {
    keyId: string;
    tier: ApiKeyRateLimitTier;
    rateLimitPerMin: number;
    dailyQuota: number;
  } | null {
    const trimmed = rawApiKey.trim();
    if (!trimmed.startsWith('udc_live_')) return null;
    const db = getConsoleDb();
    const digest = hashApiKey(trimmed);
    const r = db
      .prepare(
        'SELECT id, rate_limit_tier, rate_limit_per_min, daily_quota, expires_at FROM tenant_api_keys WHERE key_hash = ? AND revoked = 0',
      )
      .get(digest) as
      | {
          id?: unknown;
          rate_limit_tier?: unknown;
          rate_limit_per_min?: unknown;
          daily_quota?: unknown;
          expires_at?: unknown;
        }
      | undefined;
    if (!r) return null;
    if (r.expires_at && new Date(String(r.expires_at)).getTime() <= Date.now()) {
      return null;
    }
    const tier: ApiKeyRateLimitTier = isValidRateLimitTier(r.rate_limit_tier)
      ? r.rate_limit_tier
      : DEFAULT_API_KEY_TIER;
    const preset = API_KEY_TIER_PRESETS[tier];
    const rpm = Number(r.rate_limit_per_min);
    const daily = Number(r.daily_quota);
    return {
      keyId: String(r.id),
      tier,
      rateLimitPerMin:
        Number.isFinite(rpm) && rpm >= MIN_API_KEY_RATE_LIMIT
          ? Math.min(Math.floor(rpm), MAX_API_KEY_RATE_LIMIT)
          : preset.rateLimitPerMin,
      dailyQuota:
        Number.isFinite(daily) && daily >= MIN_API_KEY_DAILY_QUOTA
          ? Math.min(Math.floor(daily), MAX_API_KEY_DAILY_QUOTA)
          : preset.dailyQuota,
    };
  }

  public rotateApiKey(
    keyId: string,
    actorEmail: string,
  ): { oldKeyId: string; record: ApiKeyRecord; rawKey: string } | null {
    const db = getConsoleDb();
    const existingRow = db
      .prepare('SELECT * FROM tenant_api_keys WHERE id = ? AND tenant_id = ? AND revoked = 0')
      .get(keyId, DEFAULT_WORKSPACE_ID) as Record<string, unknown> | undefined;
    if (!existingRow) return null;

    const existing = this.mapApiKeyRow(existingRow);
    let expiresInDays: number | null = null;
    if (existing.expiresAt) {
      const origMs = new Date(existing.expiresAt).getTime() - new Date(existing.createdAt).getTime();
      if (origMs > 0) {
        expiresInDays = Math.max(1, Math.round(origMs / 86_400_000));
      }
    }

    db.prepare('UPDATE tenant_api_keys SET revoked = 1 WHERE id = ? AND tenant_id = ?').run(keyId, DEFAULT_WORKSPACE_ID);
    const created = this.createApiKey(
      existing.name,
      existing.scopes,
      actorEmail,
      expiresInDays,
      existing.rateLimitPerMin,
      existing.rateLimitTier,
      existing.dailyQuota,
    );
    return { oldKeyId: existing.id, ...created };
  }

  public revokeApiKey(keyId: string): boolean {
    const db = getConsoleDb();
    const res = db
      .prepare('UPDATE tenant_api_keys SET revoked = 1 WHERE id = ? AND tenant_id = ?')
      .run(keyId, DEFAULT_WORKSPACE_ID);
    return Number(res.changes) > 0;
  }

  public resolveAuthContext(req: Request, allowApiKey: boolean): AuthContext | null {
    const db = getConsoleDb();
    if (allowApiKey) {
      const rawApiKey = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : '';
      if (rawApiKey.startsWith('udc_live_')) {
        const digest = hashApiKey(rawApiKey);
        const r = db
          .prepare('SELECT * FROM tenant_api_keys WHERE key_hash = ? AND revoked = 0')
          .get(digest) as Record<string, unknown> | undefined;
        if (!r) return null;
        if (r.expires_at && new Date(String(r.expires_at)).getTime() <= Date.now()) {
          return null;
        }
        const now = new Date().toISOString();
        db.prepare('UPDATE tenant_api_keys SET last_used_at = ? WHERE id = ?').run(now, String(r.id));
        const keyRec: ApiKeyRecord = {
          ...this.mapApiKeyRow(r),
          lastUsedAt: now,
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

    const session = this.resolveSessionFromRequest(req);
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
