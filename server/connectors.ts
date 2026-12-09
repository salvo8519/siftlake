import fs from 'fs';
import net from 'net';
import path from 'path';

export interface OutboundFetchResult {
  ok: boolean;
  mode: 'live_http' | 'live_disk' | 'not_modified' | 'fallback_staged' | 'error';
  content?: string;
  filename?: string;
  sizeBytes?: number;
  etag?: string | null;
  lastModified?: string | null;
  durationMs: number;
  detail: string;
}

const BLOCKED_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.goog',
  '100.100.100.200',
  '0.0.0.0',
  '::',
]);

function isPrivateOrBlockedMetadataHost(hostname: string): boolean {
  const lower = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (BLOCKED_HOSTS.has(lower)) return true;
  if (lower.startsWith('169.254.')) return true;
  if (lower.startsWith('fe80:')) return true;
  return false;
}

export function validateOutboundHttpUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; reason: string } {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, reason: `Unsupported protocol '${parsed.protocol}'` };
    }
    if (isPrivateOrBlockedMetadataHost(parsed.hostname)) {
      return { ok: false, reason: `Blocked metadata or link-local host '${parsed.hostname}'` };
    }
    return { ok: true, url: parsed };
  } catch {
    return { ok: false, reason: 'Invalid URL syntax' };
  }
}

export async function fetchLiveHttpSource(options: {
  url: string;
  bearerToken?: string;
  timeoutSeconds?: number;
  maxRetries?: number;
  useConditionalHeaders?: boolean;
  etag?: string | null;
  lastModified?: string | null;
}): Promise<OutboundFetchResult> {
  const started = Date.now();
  const checked = validateOutboundHttpUrl(options.url);
  if (!checked.ok) {
    return {
      ok: false,
      mode: 'error',
      durationMs: Math.max(1, Date.now() - started),
      detail: checked.reason,
    };
  }

  const maxAttempts = Math.max(1, Math.min(3, options.maxRetries ?? 2));
  const timeoutMs = Math.max(1500, Math.min(15000, (options.timeoutSeconds ?? 8) * 1000));
  let lastError = 'Network request failed';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = {
        Accept: 'application/json, text/csv, text/plain;q=0.9',
        'User-Agent': 'UniversalDataCollector/1.0',
      };
      if (options.bearerToken) {
        headers.Authorization = `Bearer ${options.bearerToken}`;
      }
      if (options.useConditionalHeaders) {
        if (options.etag) headers['If-None-Match'] = options.etag;
        if (options.lastModified) headers['If-Modified-Since'] = options.lastModified;
      }

      const res = await fetch(checked.url.toString(), {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.status === 304) {
        return {
          ok: true,
          mode: 'not_modified',
          etag: res.headers.get('etag') ?? options.etag ?? null,
          lastModified: res.headers.get('last-modified') ?? options.lastModified ?? null,
          durationMs: Math.max(1, Date.now() - started),
          detail: `HTTP 304 Not Modified da ${checked.url.host} (cache condizionale valida).`,
        };
      }

      if (!res.ok) {
        lastError = `HTTP ${res.status} ${res.statusText}`;
        if (res.status >= 400 && res.status < 500 && res.status !== 429) {
          break;
        }
        continue;
      }

      const content = await res.text();
      if (Buffer.byteLength(content, 'utf8') > 2 * 1024 * 1024) {
        return {
          ok: false,
          mode: 'error',
          durationMs: Math.max(1, Date.now() - started),
          detail: 'Response payload exceeds 2 MB safety limit.',
        };
      }

      const pathnameBase = path.posix.basename(checked.url.pathname) || 'payload.json';
      return {
        ok: true,
        mode: 'live_http',
        content,
        filename: pathnameBase.includes('.') ? pathnameBase : `${pathnameBase}.json`,
        sizeBytes: Buffer.byteLength(content, 'utf8'),
        etag: res.headers.get('etag'),
        lastModified: res.headers.get('last-modified'),
        durationMs: Math.max(1, Date.now() - started),
        detail: `HTTP ${res.status} live fetch da ${checked.url.toString()} (${Buffer.byteLength(content, 'utf8')} B, tentativo ${attempt}/${maxAttempts}).`,
      };
    } catch (err) {
      clearTimeout(timer);
      lastError = err instanceof Error ? err.message : 'Network error';
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, attempt * 250));
      }
    }
  }

  return {
    ok: false,
    mode: 'fallback_staged',
    durationMs: Math.max(1, Date.now() - started),
    detail: `Endpoint ${checked.url.toString()} non raggiungibile (${lastError}).`,
  };
}

export function readLiveLocalFile(rootDir: string, relativePath: string): OutboundFetchResult {
  const started = Date.now();
  const cleaned = relativePath.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\0')) {
    return {
      ok: false,
      mode: 'fallback_staged',
      durationMs: Math.max(1, Date.now() - started),
      detail: 'Percorso locale non valido o fuori workspace.',
    };
  }
  const abs = path.resolve(rootDir, cleaned);
  if (!abs.startsWith(rootDir + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return {
      ok: false,
      mode: 'fallback_staged',
      durationMs: Math.max(1, Date.now() - started),
      detail: `File locale '${cleaned}' non presente su disco; uso payload staged.`,
    };
  }
  const stat = fs.statSync(abs);
  if (stat.size > 2 * 1024 * 1024) {
    return {
      ok: false,
      mode: 'error',
      durationMs: Math.max(1, Date.now() - started),
      detail: 'File locale superiore al limite di 2 MB.',
    };
  }
  const content = fs.readFileSync(abs, 'utf8');
  return {
    ok: true,
    mode: 'live_disk',
    content,
    filename: path.basename(abs),
    sizeBytes: stat.size,
    durationMs: Math.max(1, Date.now() - started),
    detail: `Letto file reale su disco '${cleaned}' (${stat.size} B).`,
  };
}

export async function probeTcpPort(
  host: string,
  port: number,
  timeoutMs = 1500,
): Promise<{ reachable: boolean; latencyMs: number; error?: string }> {
  const started = Date.now();
  if (isPrivateOrBlockedMetadataHost(host)) {
    return { reachable: false, latencyMs: 1, error: 'Host blocked by SSRF policy' };
  }
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (reachable: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ reachable, latencyMs: Math.max(1, Date.now() - started), error });
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false, 'Connection timeout'));
    socket.once('error', (err) => finish(false, err.message));
    try {
      socket.connect(port, host);
    } catch (err) {
      finish(false, err instanceof Error ? err.message : 'TCP connect failed');
    }
  });
}

export async function probeHttpEndpoint(
  rawUrl: string,
  timeoutMs = 2000,
): Promise<{ reachable: boolean; status?: number; latencyMs: number; error?: string }> {
  const started = Date.now();
  const checked = validateOutboundHttpUrl(rawUrl);
  if (!checked.ok) {
    return { reachable: false, latencyMs: 1, error: checked.reason };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(checked.url.toString(), { method: 'HEAD', signal: controller.signal });
    clearTimeout(timer);
    return { reachable: true, status: res.status, latencyMs: Math.max(1, Date.now() - started) };
  } catch (err) {
    clearTimeout(timer);
    return {
      reachable: false,
      latencyMs: Math.max(1, Date.now() - started),
      error: err instanceof Error ? err.message : 'HTTP probe failed',
    };
  }
}
