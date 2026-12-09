import type { Request } from 'express';
import { eventBus } from '../eventBus.js';
import { type AuthContext, type PlatformAuthStore, paginateArray, sendV1Envelope } from '../platform.js';

export { paginateArray, sendV1Envelope };

export function sanitizeDownloadSlug(raw: string): string {
  const cleaned = raw
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return cleaned || 'dataset';
}

export function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function resolveOidcCallbackUrl(req: Request): string {
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && /^https?:\/\//i.test(appUrl)) {
    return `${appUrl.replace(/\/+$/, '')}/api/auth/oidc/callback`;
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
    .split(',')[0]
    .trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000')
    .split(',')[0]
    .trim();
  return `${proto}://${host}/api/auth/oidc/callback`;
}

export type AuditFromCtxFn = (
  ctx: AuthContext,
  action: string,
  resourceType: string,
  resourceId: string,
  detail?: Record<string, unknown>,
) => Promise<void>;

export function createAuditFromCtx(authStore: PlatformAuthStore): AuditFromCtxFn {
  return async (ctx, action, resourceType, resourceId, detail) => {
    await authStore.recordAuditLog({
      tenantId: ctx.tenantId,
      actorId: ctx.user?.id ?? ctx.apiKey?.id ?? 'system',
      actorUsername: ctx.user?.username ?? ctx.apiKey?.prefix ?? 'api_key',
      actorRole: ctx.roleCode,
      action,
      resourceType,
      resourceId,
      detail,
    });
    eventBus.publish(ctx.tenantId, 'audit:recorded', { action, resourceType, resourceId });
  };
}
