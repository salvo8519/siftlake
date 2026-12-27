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
  'metadata.azure.internal',
  'instance-data',
  '100.100.100.200',
  '0.0.0.0',
  '::',
]);

function extractMappedIpv4FromIpv6(lower: string): string | null {
  // Handle dotted IPv4-mapped IPv6 (e.g. ::ffff:169.254.169.254)
  const dottedMatch = /(?:^|:)ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(lower);
  if (dottedMatch) return dottedMatch[1];
  // Handle hex-normalized IPv4-mapped IPv6 (Node URL normalizes [::ffff:169.254.169.254] -> [::ffff:a9fe:a9fe])
  const hexMatch = /(?:^|:)ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
  if (hexMatch) {
    const hi = Number.parseInt(hexMatch[1], 16);
    const lo = Number.parseInt(hexMatch[2], 16);
    return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
  }
  return null;
}

function isPrivateOrBlockedMetadataHost(hostname: string): boolean {
  const lower = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (BLOCKED_HOSTS.has(lower)) return true;
  if (lower.startsWith('169.254.')) return true;
  if (lower.startsWith('0.')) return true;
  if (lower.startsWith('fe80:') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
    return true;
  }
  if (lower.startsWith('fc') || lower.startsWith('fd')) {
    // Only treat as IPv6 ULA when colon is present (avoid blocking normal hostnames like 'fd.example.com')
    if (lower.includes(':')) return true;
  }
  if (lower.includes(':')) {
    const mappedV4 = extractMappedIpv4FromIpv6(lower);
    if (mappedV4) {
      if (BLOCKED_HOSTS.has(mappedV4) || mappedV4.startsWith('169.254.') || mappedV4.startsWith('0.')) {
        return true;
      }
    }
  }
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

export class SsrfRedirectBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SsrfRedirectBlockedError';
  }
}

export class PayloadTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PayloadTooLargeError';
  }
}

export async function safeFollowFetch(
  initialUrl: string,
  init: RequestInit,
  maxRedirects = 3,
): Promise<{ response: Response; finalUrl: URL }> {
  let current = validateOutboundHttpUrl(initialUrl);
  if (!current.ok) {
    throw new SsrfRedirectBlockedError(current.reason);
  }

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await fetch(current.url.toString(), { ...init, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) {
        return { response: res, finalUrl: current.url };
      }
      if (hop === maxRedirects) {
        throw new SsrfRedirectBlockedError(`Too many HTTP redirects (max ${maxRedirects}).`);
      }
      let nextUrlStr: string;
      try {
        nextUrlStr = new URL(loc, current.url).toString();
      } catch {
        throw new SsrfRedirectBlockedError(`Invalid redirect Location '${loc}'.`);
      }
      const nextChecked = validateOutboundHttpUrl(nextUrlStr);
      if (!nextChecked.ok) {
        throw new SsrfRedirectBlockedError(`Redirect blocked by SSRF guard: ${nextChecked.reason}`);
      }
      current = nextChecked;
      continue;
    }
    return { response: res, finalUrl: current.url };
  }

  throw new SsrfRedirectBlockedError(`Too many HTTP redirects (max ${maxRedirects}).`);
}

export async function readResponseBodyWithLimit(res: Response, maxBytes: number): Promise<Buffer> {
  const clHeader = res.headers.get('content-length');
  if (clHeader) {
    const declared = Number(clHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await res.body?.cancel().catch(() => {});
      throw new PayloadTooLargeError(
        `Response payload exceeds ${Math.round(maxBytes / (1024 * 1024))} MB safety limit.`,
      );
    }
  }
  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new PayloadTooLargeError(
        `Response payload exceeds ${Math.round(maxBytes / (1024 * 1024))} MB safety limit.`,
      );
    }
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new PayloadTooLargeError(
            `Response payload exceeds ${Math.round(maxBytes / (1024 * 1024))} MB safety limit.`,
          );
        }
        chunks.push(Buffer.from(value));
      }
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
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

      const { response: res } = await safeFollowFetch(checked.url.toString(), {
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

      const contentBuf = await readResponseBodyWithLimit(res, 2 * 1024 * 1024);
      const content = contentBuf.toString('utf8');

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
    const { response: res } = await safeFollowFetch(checked.url.toString(), {
      method: 'HEAD',
      signal: controller.signal,
    });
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
