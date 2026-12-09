import type { Request, RequestHandler, Response } from 'express';
import { sendV1Envelope } from '../http/envelope.js';
import {
  type ApiKeyScope,
  type AuthContext,
  DEFAULT_API_KEY_DAILY_QUOTA,
  DEFAULT_API_KEY_RATE_LIMIT,
  DEFAULT_API_KEY_TIER,
  type PlatformAuthStore,
  verifyCsrfForCookieMutation,
} from '../platform.js';
import { createRateLimitMiddleware, createTieredApiRateLimitMiddleware, extractClientIp } from '../security.js';

export type RequireConsoleAuthFn = (req: Request, res: Response) => Promise<AuthContext | null>;
export type RequirePublicApiAuthFn = (
  req: Request,
  res: Response,
  requiredScope?: ApiKeyScope,
) => Promise<AuthContext | null>;

export interface AuthMiddlewareBundle {
  authRateLimiter: RequestHandler;
  publicV1RateLimiter: RequestHandler;
  requireConsoleAuth: RequireConsoleAuthFn;
  requirePublicApiAuth: RequirePublicApiAuthFn;
}

export function createAuthMiddlewareHelpers(authStore: PlatformAuthStore): AuthMiddlewareBundle {
  const authRateLimiter = createRateLimitMiddleware({
    windowMs: 5 * 60 * 1000,
    maxRequests: 40,
    keyPrefix: 'auth',
    message: 'Troppi tentativi di autenticazione. Riprova tra qualche minuto.',
  });

  const publicV1RateLimiter = createTieredApiRateLimitMiddleware({
    globalMaxPerMin: 25_000,
    defaultPolicy: {
      tier: DEFAULT_API_KEY_TIER,
      rateLimitPerMin: DEFAULT_API_KEY_RATE_LIMIT,
      dailyQuota: DEFAULT_API_KEY_DAILY_QUOTA,
    },
    policyResolver: async (req) => {
      const rawKey = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : '';
      if (rawKey) {
        const keyPolicy = await authStore.lookupApiKeyRateLimitPolicy(rawKey);
        if (keyPolicy) {
          return {
            bucketKey: `key:${keyPolicy.keyId}`,
            policy: {
              tier: keyPolicy.tier,
              rateLimitPerMin: keyPolicy.rateLimitPerMin,
              dailyQuota: keyPolicy.dailyQuota,
            },
          };
        }
      }
      return {
        bucketKey: `ip:${extractClientIp(req)}`,
        policy: {
          tier: DEFAULT_API_KEY_TIER,
          rateLimitPerMin: DEFAULT_API_KEY_RATE_LIMIT,
          dailyQuota: DEFAULT_API_KEY_DAILY_QUOTA,
        },
      };
    },
  });

  const requireConsoleAuth: RequireConsoleAuthFn = async (req, res) => {
    const ctx = await authStore.resolveAuthContext(req, false);
    if (!ctx || !ctx.user) {
      res.status(401).json({ error: 'Authentication required' });
      return null;
    }
    if (ctx.viaCookie && !verifyCsrfForCookieMutation(req)) {
      res.status(403).json({ error: 'CSRF validation failed for cookie-authenticated mutation.' });
      return null;
    }
    return ctx;
  };

  const requirePublicApiAuth: RequirePublicApiAuthFn = async (req, res, requiredScope) => {
    const ctx = await authStore.resolveAuthContext(req, true);
    if (!ctx) {
      sendV1Envelope(res, {
        status: 401,
        tenantId: null,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Provide a valid X-API-Key header or Authorization: Bearer <token> with X-Tenant-Id.',
        },
      });
      return null;
    }
    if (requiredScope && !ctx.scopes.includes(requiredScope)) {
      sendV1Envelope(res, {
        status: 403,
        tenantId: ctx.tenantId,
        error: {
          code: 'INSUFFICIENT_SCOPE',
          message: `Missing required scope '${requiredScope}'.`,
          details: { granted_scopes: ctx.scopes },
        },
      });
      return null;
    }
    return ctx;
  };

  return {
    authRateLimiter,
    publicV1RateLimiter,
    requireConsoleAuth,
    requirePublicApiAuth,
  };
}
