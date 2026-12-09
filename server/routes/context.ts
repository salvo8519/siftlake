import type { RequestHandler } from 'express';
import type { AuditFromCtxFn } from '../http/envelope.js';
import type { RequireConsoleAuthFn, RequirePublicApiAuthFn } from '../middleware/auth.js';
import type { PlatformAuthStore } from '../platform.js';
import type { CollectorCronScheduler } from '../scheduler.js';
import type { TenantDataStore } from '../tenantStore.js';

export interface RouteContext {
  rootDir: string;
  authStore: PlatformAuthStore;
  tenantStore: TenantDataStore;
  scheduler: CollectorCronScheduler;
  authRateLimiter: RequestHandler;
  requireConsoleAuth: RequireConsoleAuthFn;
  requirePublicApiAuth: RequirePublicApiAuthFn;
  auditFromCtx: AuditFromCtxFn;
}
