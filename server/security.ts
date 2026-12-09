import type { NextFunction, Request, RequestHandler, Response } from 'express';

export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  next();
}

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  maxRequestsResolver?: (req: Request) => number | null | undefined;
  keyPrefix: string;
  keyGenerator?: (req: Request) => string;
  message?: string | ((limit: number) => string);
}

interface BucketEntry {
  timestamps: number[];
}

export class SlidingWindowRateLimiter {
  private buckets = new Map<string, BucketEntry>();
  private readonly windowMs: number;
  private readonly maxRequests: number;

  constructor(windowMs: number, maxRequests: number) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
  }

  public check(
    key: string,
    now = Date.now(),
    maxRequestsOverride?: number,
  ): {
    allowed: boolean;
    limit: number;
    remaining: number;
    resetAtMs: number;
    retryAfterSec: number;
  } {
    const effectiveLimit =
      typeof maxRequestsOverride === 'number' && Number.isFinite(maxRequestsOverride) && maxRequestsOverride >= 1
        ? Math.floor(maxRequestsOverride)
        : this.maxRequests;
    const cutoff = now - this.windowMs;
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { timestamps: [] };
      this.buckets.set(key, bucket);
    }

    // Prune expired timestamps
    while (bucket.timestamps.length > 0 && bucket.timestamps[0] <= cutoff) {
      bucket.timestamps.shift();
    }

    if (this.buckets.size > 10_000) {
      for (const [k, b] of this.buckets) {
        if (b.timestamps.length === 0 || b.timestamps[b.timestamps.length - 1] <= cutoff) {
          this.buckets.delete(k);
        }
      }
    }

    if (bucket.timestamps.length >= effectiveLimit) {
      const oldest = bucket.timestamps[0] ?? now;
      const resetAtMs = oldest + this.windowMs;
      const retryAfterSec = Math.max(1, Math.ceil((resetAtMs - now) / 1000));
      return {
        allowed: false,
        limit: effectiveLimit,
        remaining: 0,
        resetAtMs,
        retryAfterSec,
      };
    }

    bucket.timestamps.push(now);
    const resetAtMs = (bucket.timestamps[0] ?? now) + this.windowMs;
    return {
      allowed: true,
      limit: effectiveLimit,
      remaining: Math.max(0, effectiveLimit - bucket.timestamps.length),
      resetAtMs,
      retryAfterSec: 0,
    };
  }
}

export function extractClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export interface ApiRateLimitPolicy {
  tier: string;
  rateLimitPerMin: number;
  dailyQuota: number;
}

export interface TieredRateLimitOptions {
  defaultPolicy: ApiRateLimitPolicy;
  globalMaxPerMin: number;
  policyResolver: (
    req: Request,
  ) => { bucketKey: string; policy: ApiRateLimitPolicy } | Promise<{ bucketKey: string; policy: ApiRateLimitPolicy }>;
}

export function createTieredApiRateLimitMiddleware(opts: TieredRateLimitOptions): RequestHandler {
  const globalLimiter = new SlidingWindowRateLimiter(60_000, opts.globalMaxPerMin);
  const minuteLimiter = new SlidingWindowRateLimiter(60_000, opts.defaultPolicy.rateLimitPerMin);
  const dailyBuckets = new Map<string, { dayKey: string; count: number }>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    // Layer 1: Global platform burst shield against extreme traffic spikes
    const globalCheck = globalLimiter.check('global:v1', now, opts.globalMaxPerMin);
    if (!globalCheck.allowed) {
      res.setHeader('Retry-After', String(globalCheck.retryAfterSec));
      res.setHeader('X-RateLimit-Scope', 'platform-global');
      res.status(429).json({
        error: 'Capacita globale API temporaneamente satura. Riprova tra qualche secondo.',
        code: 'PLATFORM_RATE_LIMIT_EXCEEDED',
        retryAfterSeconds: globalCheck.retryAfterSec,
      });
      return;
    }

    Promise.resolve(opts.policyResolver(req))
      .then(({ bucketKey, policy }) => {
        const minuteCheck = minuteLimiter.check(`v1:min:${bucketKey}`, now, policy.rateLimitPerMin);

        const todayKey = new Date(now).toISOString().slice(0, 10);
        let daily = dailyBuckets.get(bucketKey);
        if (!daily || daily.dayKey !== todayKey) {
          daily = { dayKey: todayKey, count: 0 };
          dailyBuckets.set(bucketKey, daily);
        }
        if (dailyBuckets.size > 10_000) {
          for (const [k, v] of dailyBuckets) {
            if (v.dayKey !== todayKey) dailyBuckets.delete(k);
          }
        }

        res.setHeader('X-RateLimit-Tier', policy.tier);
        res.setHeader('X-RateLimit-Limit', String(minuteCheck.limit));
        res.setHeader('X-RateLimit-Remaining', String(minuteCheck.remaining));
        res.setHeader('X-RateLimit-Reset', String(Math.floor(minuteCheck.resetAtMs / 1000)));
        res.setHeader('X-RateLimit-Daily-Limit', String(policy.dailyQuota));
        res.setHeader('X-RateLimit-Daily-Remaining', String(Math.max(0, policy.dailyQuota - daily.count)));

        // Layer 2: Per-key per-minute sliding window
        if (!minuteCheck.allowed) {
          res.setHeader('Retry-After', String(minuteCheck.retryAfterSec));
          res.status(429).json({
            error: `Rate limit piano ${policy.tier.toUpperCase()} superato (${minuteCheck.limit} req/min).`,
            code: 'RATE_LIMIT_EXCEEDED',
            tier: policy.tier,
            limit: minuteCheck.limit,
            retryAfterSeconds: minuteCheck.retryAfterSec,
          });
          return;
        }

        // Layer 3: Per-key daily commercial quota
        if (daily.count >= policy.dailyQuota) {
          const nextMidnightMs = Date.UTC(
            new Date(now).getUTCFullYear(),
            new Date(now).getUTCMonth(),
            new Date(now).getUTCDate() + 1,
          );
          const retryAfterSec = Math.max(1, Math.ceil((nextMidnightMs - now) / 1000));
          res.setHeader('Retry-After', String(retryAfterSec));
          res.setHeader('X-RateLimit-Daily-Remaining', '0');
          res.status(429).json({
            error: `Quota giornaliera piano ${policy.tier.toUpperCase()} esaurita (${policy.dailyQuota} req/giorno).`,
            code: 'DAILY_QUOTA_EXCEEDED',
            tier: policy.tier,
            dailyQuota: policy.dailyQuota,
            retryAfterSeconds: retryAfterSec,
          });
          return;
        }

        daily.count += 1;
        res.setHeader('X-RateLimit-Daily-Remaining', String(Math.max(0, policy.dailyQuota - daily.count)));
        next();
      })
      .catch(next);
  };
}

export function createRateLimitMiddleware(opts: RateLimitOptions): RequestHandler {
  const limiter = new SlidingWindowRateLimiter(opts.windowMs, opts.maxRequests);

  return (req: Request, res: Response, next: NextFunction): void => {
    const rawKey = opts.keyGenerator ? opts.keyGenerator(req) : extractClientIp(req);
    const key = `${opts.keyPrefix}:${rawKey}`;
    const resolvedLimit = opts.maxRequestsResolver ? opts.maxRequestsResolver(req) : undefined;
    const effectiveLimit =
      typeof resolvedLimit === 'number' && Number.isFinite(resolvedLimit) && resolvedLimit >= 1
        ? Math.floor(resolvedLimit)
        : opts.maxRequests;
    const result = limiter.check(key, Date.now(), effectiveLimit);

    res.setHeader('X-RateLimit-Limit', String(result.limit));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.floor(result.resetAtMs / 1000)));

    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      const msg =
        typeof opts.message === 'function'
          ? opts.message(result.limit)
          : (opts.message ?? 'Troppe richieste. Riprova tra qualche secondo.');
      res.status(429).json({
        error: msg,
        code: 'RATE_LIMIT_EXCEEDED',
        limit: result.limit,
        retryAfterSeconds: result.retryAfterSec,
      });
      return;
    }

    next();
  };
}
