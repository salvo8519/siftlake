import https from 'https';
import path from 'path';
import {
  PayloadTooLargeError,
  readResponseBodyWithLimit,
  SsrfRedirectBlockedError,
  safeFollowFetch,
  validateOutboundHttpUrl,
} from '../connectors.js';
import type { MtlsRuntimeTlsOptions } from '../mtls.js';
import { inferFormatFromFilename } from '../parsers.js';
import type { ConnectionsConfigState, SourceFormat } from '../tenantStore.js';
import {
  type AdapterTestResult,
  encodeBufferForStorage,
  type FetchedSourcePayload,
  MAX_PAYLOAD_BYTES,
} from './types.js';

function httpsRequestWithMtls(
  url: URL,
  method: 'HEAD' | 'GET',
  headers: Record<string, string>,
  mtls: MtlsRuntimeTlsOptions,
  timeoutMs: number,
): Promise<{ status: number; statusText: string; headers: Record<string, string>; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: url.hostname,
        port: url.port ? Number(url.port) : 443,
        path: `${url.pathname}${url.search}`,
        method,
        headers,
        cert: mtls.cert,
        key: mtls.key,
        ca: mtls.ca,
        rejectUnauthorized: mtls.rejectUnauthorized,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total <= MAX_PAYLOAD_BYTES + 1) {
            chunks.push(chunk);
          }
        });
        res.on('end', () => {
          const outHeaders: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (typeof v === 'string') outHeaders[k.toLowerCase()] = v;
            else if (Array.isArray(v)) outHeaders[k.toLowerCase()] = v.join(', ');
          }
          resolve({
            status: res.statusCode ?? 0,
            statusText: res.statusMessage ?? '',
            headers: outHeaders,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error(`HTTPS mTLS timeout after ${timeoutMs}ms`));
    });
    req.on('error', reject);
    req.end();
  });
}

export async function testHttpConnector(
  cfg: ConnectionsConfigState['httpGet'],
  mtls?: MtlsRuntimeTlsOptions | null,
): Promise<AdapterTestResult> {
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  const checked = validateOutboundHttpUrl(cfg.url);
  if (!checked.ok) {
    return {
      service: 'http_get',
      ok: false,
      reachable: false,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint: cfg.url || '(empty)',
      summary: `URL HTTP non valido o bloccato da policy SSRF: ${checked.reason}`,
      checkedAt,
    };
  }

  const timeoutMs = Math.max(1500, Math.min(8000, (cfg.timeoutSeconds || 8) * 1000));
  const headers: Record<string, string> = { 'User-Agent': 'UniversalDataCollector/3.0' };
  if (cfg.bearerToken) headers.Authorization = `Bearer ${cfg.bearerToken}`;

  if (mtls && checked.url.protocol === 'https:') {
    try {
      const res = await httpsRequestWithMtls(checked.url, 'HEAD', headers, mtls, timeoutMs);
      const ok = res.status >= 200 && res.status < 405;
      return {
        service: 'http_get',
        ok,
        reachable: true,
        latencyMs: Math.max(1, Date.now() - started),
        endpoint: checked.url.toString(),
        summary: ok
          ? `Endpoint HTTPS mTLS verificato (HTTP ${res.status}, certificato client attivo, ETag=${cfg.useConditionalHeaders ? 'ON' : 'OFF'}).`
          : `Endpoint HTTPS mTLS raggiungibile ma ha risposto HTTP ${res.status} ${res.statusText}.`,
        checkedAt,
      };
    } catch (err) {
      return {
        service: 'http_get',
        ok: false,
        reachable: false,
        latencyMs: Math.max(1, Date.now() - started),
        endpoint: checked.url.toString(),
        summary: `Handshake HTTPS mTLS fallito: ${err instanceof Error ? err.message : 'errore TLS'}.`,
        checkedAt,
      };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const { response: res } = await safeFollowFetch(checked.url.toString(), {
      method: 'HEAD',
      headers,
      signal: controller.signal,
    });
    clearTimeout(timer);
    const ok = res.status >= 200 && res.status < 405;
    return {
      service: 'http_get',
      ok,
      reachable: true,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint: checked.url.toString(),
      summary: ok
        ? `Endpoint HTTP/REST raggiungibile (HTTP ${res.status}, ETag=${cfg.useConditionalHeaders ? 'ON' : 'OFF'}).`
        : `Endpoint HTTP raggiungibile ma ha risposto HTTP ${res.status} ${res.statusText}.`,
      checkedAt,
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      service: 'http_get',
      ok: false,
      reachable: false,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint: checked.url.toString(),
      summary: `Endpoint HTTP/REST non raggiungibile: ${err instanceof Error ? err.message : 'errore di rete'}.`,
      checkedAt,
    };
  }
}

export async function fetchHttpLivePayload(options: {
  url: string;
  bearerToken?: string;
  timeoutSeconds?: number;
  maxRetries?: number;
  useConditionalHeaders?: boolean;
  etag?: string | null;
  lastModified?: string | null;
  fallbackFormat: SourceFormat;
  mtls?: MtlsRuntimeTlsOptions | null;
}): Promise<FetchedSourcePayload> {
  const started = Date.now();
  const checked = validateOutboundHttpUrl(options.url);
  if (!checked.ok) {
    return {
      ok: false,
      mode: 'error',
      durationMs: Math.max(1, Date.now() - started),
      detail: `URL bloccato da SSRF guard: ${checked.reason}`,
    };
  }

  const maxAttempts = Math.max(1, Math.min(3, options.maxRetries ?? 2));
  const timeoutMs = Math.max(1500, Math.min(15000, (options.timeoutSeconds ?? 10) * 1000));
  let lastError = 'Network request failed';
  let lastHttpErrorStatus: number | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const headers: Record<string, string> = {
      Accept: '*/*',
      'User-Agent': 'UniversalDataCollector/3.0',
    };
    if (options.bearerToken) headers.Authorization = `Bearer ${options.bearerToken}`;
    if (options.useConditionalHeaders) {
      if (options.etag) headers['If-None-Match'] = options.etag;
      if (options.lastModified) headers['If-Modified-Since'] = options.lastModified;
    }

    try {
      let status: number;
      let statusText: string;
      let resHeaders: Record<string, string>;
      let buffer: Buffer;

      if (options.mtls && checked.url.protocol === 'https:') {
        const res = await httpsRequestWithMtls(checked.url, 'GET', headers, options.mtls, timeoutMs);
        status = res.status;
        statusText = res.statusText;
        resHeaders = res.headers;
        buffer = res.body;
      } else {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const { response: res } = await safeFollowFetch(checked.url.toString(), {
            method: 'GET',
            headers,
            signal: controller.signal,
          });
          status = res.status;
          statusText = res.statusText;
          resHeaders = {};
          res.headers.forEach((v, k) => {
            resHeaders[k.toLowerCase()] = v;
          });
          buffer =
            status === 304 || status < 200 || status >= 300
              ? Buffer.alloc(0)
              : await readResponseBodyWithLimit(res, MAX_PAYLOAD_BYTES);
        } finally {
          clearTimeout(timer);
        }
      }

      if (status === 304) {
        return {
          ok: true,
          mode: 'not_modified',
          etag: resHeaders['etag'] ?? options.etag ?? null,
          lastModified: resHeaders['last-modified'] ?? options.lastModified ?? null,
          durationMs: Math.max(1, Date.now() - started),
          detail: `HTTP 304 Not Modified da ${checked.url.host} (cache ETag/If-Modified-Since valida).`,
        };
      }

      if (status < 200 || status >= 300) {
        lastHttpErrorStatus = status;
        lastError = `HTTP ${status} ${statusText}`;
        if (status >= 400 && status < 500 && status !== 429) break;
        continue;
      }

      if (buffer.byteLength > MAX_PAYLOAD_BYTES) {
        return {
          ok: false,
          mode: 'error',
          durationMs: Math.max(1, Date.now() - started),
          detail: `Payload HTTP supera il limite di sicurezza (${Math.round(MAX_PAYLOAD_BYTES / (1024 * 1024))} MB).`,
        };
      }

      const cd = resHeaders['content-disposition'] ?? '';
      const cdMatch = cd.match(/filename\*?=(?:UTF-8''|")?([^";\r\n]+)/i);
      const rawName = cdMatch
        ? decodeURIComponent(cdMatch[1].replace(/"/g, '').trim())
        : path.posix.basename(checked.url.pathname);
      const filename = rawName && rawName.includes('.') ? rawName : `${rawName || 'payload'}.${options.fallbackFormat}`;
      const detectedFormat = inferFormatFromFilename(filename, options.fallbackFormat);
      const content = encodeBufferForStorage(buffer, detectedFormat);

      return {
        ok: true,
        mode: 'live_http',
        buffer,
        content,
        filename,
        format: detectedFormat,
        sizeBytes: buffer.byteLength,
        etag: resHeaders['etag'] ?? null,
        lastModified: resHeaders['last-modified'] ?? null,
        durationMs: Math.max(1, Date.now() - started),
        detail: `HTTP ${status}${options.mtls && checked.url.protocol === 'https:' ? ' (mTLS)' : ''} live fetch (${filename}, ${buffer.byteLength} B, tentativo ${attempt}/${maxAttempts}).`,
      };
    } catch (err) {
      if (err instanceof SsrfRedirectBlockedError) {
        return {
          ok: false,
          mode: 'error',
          durationMs: Math.max(1, Date.now() - started),
          detail: `URL bloccato da SSRF guard: ${err.message}`,
        };
      }
      if (err instanceof PayloadTooLargeError) {
        return {
          ok: false,
          mode: 'error',
          durationMs: Math.max(1, Date.now() - started),
          detail: err.message,
        };
      }
      lastError = err instanceof Error ? err.message : 'Network error';
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, attempt * 200));
      }
    }
  }

  // Explicit HTTP 4xx/5xx from a live endpoint MUST fail loudly (never silently fall back to stale staged data!)
  if (lastHttpErrorStatus !== null) {
    return {
      ok: false,
      mode: 'error',
      durationMs: Math.max(1, Date.now() - started),
      detail: `Endpoint ${checked.url.toString()} ha restituito errore (${lastError}).`,
    };
  }

  return {
    ok: false,
    mode: 'unavailable',
    durationMs: Math.max(1, Date.now() - started),
    detail: `Endpoint ${checked.url.toString()} non raggiungibile (${lastError}).`,
  };
}
