import { type NextFunction, type Request, type RequestHandler, type Response, Router } from 'express';
import { sendV1Envelope } from '../http/envelope.js';
import { logger } from '../logger.js';

/**
 * Express 4 Router wrapper that forwards rejected Promises from async route handlers
 * to `next(err)` so `jsonErrorHandler` handles them cleanly.
 */
export function createAsyncRouter(): Router {
  const router = Router();
  const methods = ['get', 'post', 'put', 'patch', 'delete', 'all'] as const;
  for (const method of methods) {
    const orig = router[method].bind(router);
    (router as unknown as Record<string, unknown>)[method] = (path: unknown, ...handlers: unknown[]) => {
      const wrapped = handlers.map((h) => {
        if (typeof h !== 'function' || h.length === 4) return h;
        return (req: Request, res: Response, next: NextFunction) => {
          Promise.resolve((h as RequestHandler)(req, res, next)).catch(next);
        };
      });
      return (orig as (...args: unknown[]) => unknown)(path, ...wrapped);
    };
  }
  return router;
}

export function apiNotFoundHandler(req: Request, res: Response): void {
  if (req.path.startsWith('/v1/') || req.originalUrl.startsWith('/api/v1/')) {
    sendV1Envelope(res, {
      status: 404,
      tenantId: null,
      error: {
        code: 'NOT_FOUND',
        message: `Endpoint '${req.method} ${req.originalUrl}' not found.`,
      },
    });
    return;
  }
  res.status(404).json({ error: `Endpoint '${req.method} ${req.originalUrl}' not found.` });
}

export function jsonErrorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) return;
  const status =
    typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number' ? err.status : 500;
  const message = status < 500 && err instanceof Error ? err.message : 'Internal server error';
  if (status >= 500) {
    logger.error({ err, method: req.method, path: req.originalUrl }, 'unhandled request error');
  }
  if (req.originalUrl.startsWith('/api/v1/')) {
    sendV1Envelope(res, {
      status,
      tenantId: null,
      error: { code: status < 500 ? 'BAD_REQUEST' : 'INTERNAL_ERROR', message },
    });
    return;
  }
  res.status(status).json({ error: message });
}
