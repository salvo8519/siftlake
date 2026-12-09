export type PermissionCode =
  | 'roles:manage'
  | 'users:manage'
  | 'apikeys:manage'
  | 'connections:manage'
  | 'pipeline:run'
  | 'results:read'
  | 'runs:read'
  | 'quarantine:read';

export type ApiKeyScope = 'results:read' | 'runs:read' | 'quarantine:read' | 'pipeline:trigger';

export type ApiKeyRateLimitTier = 'starter' | 'pro' | 'enterprise';

export interface WorkspaceInfo {
  id: string;
  slug: string;
  name: string;
  mode: string;
}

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

export interface AuthUser {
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

export interface ApiKeyView {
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

export interface UserSessionRecord {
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

export interface PaginatedAuditResponse {
  logs: AuditLogRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  actions: string[];
}
