import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import path from 'path';
import { validateOutboundHttpUrl } from '../connectors.js';
import { inferFormatFromFilename } from '../parsers.js';
import type { ConnectionsConfigState, SourceFormat } from '../tenantStore.js';
import {
  type AdapterTestResult,
  encodeBufferForStorage,
  type FetchedSourcePayload,
  MAX_PAYLOAD_BYTES,
  type RemoteFileDescriptor,
  type RustFsUploadResult,
} from './types.js';

function createS3Client(opts: {
  endpoint: string;
  region: string;
  accessKey: string;
  secretKey: string;
  forcePathStyle: boolean;
}): S3Client {
  return new S3Client({
    endpoint: opts.endpoint || undefined,
    region: opts.region || 'us-east-1',
    forcePathStyle: Boolean(opts.forcePathStyle),
    credentials: {
      accessKeyId: opts.accessKey || 'anonymous',
      secretAccessKey: opts.secretKey || 'anonymous',
    },
    maxAttempts: 2,
  });
}

async function streamToBuffer(body: unknown): Promise<Buffer> {
  if (!body) return Buffer.alloc(0);
  if (Buffer.isBuffer(body)) return body;
  if (typeof (body as { transformToByteArray?: () => Promise<Uint8Array> }).transformToByteArray === 'function') {
    const arr = await (body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray();
    return Buffer.from(arr);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function testS3SourceConnector(cfg: ConnectionsConfigState['s3Bucket']): Promise<AdapterTestResult> {
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  const endpoint = `${cfg.endpoint}/${cfg.bucket}`;

  if (!cfg.bucket) {
    return {
      service: 's3_bucket',
      ok: false,
      reachable: false,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint,
      summary: 'Configurazione S3 Sorgente incompleta: bucket obbligatorio.',
      checkedAt,
    };
  }
  if (cfg.endpoint) {
    const check = validateOutboundHttpUrl(cfg.endpoint);
    if (!check.ok) {
      return {
        service: 's3_bucket',
        ok: false,
        reachable: false,
        latencyMs: Math.max(1, Date.now() - started),
        endpoint,
        summary: `Endpoint S3 bloccato da SSRF guard: ${check.reason}`,
        checkedAt,
      };
    }
  }

  const client = createS3Client(cfg);
  try {
    const res = await client.send(
      new ListObjectsV2Command({
        Bucket: cfg.bucket,
        Prefix: (cfg.prefix || '').replace(/^\/+/, '') || undefined,
        MaxKeys: 25,
      }),
    );
    const count = res.Contents?.length ?? 0;
    return {
      service: 's3_bucket',
      ok: true,
      reachable: true,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint,
      summary: `Bucket S3 '${cfg.bucket}' accessibile (${count} oggetti rilevati con prefix '${cfg.prefix || '/'}').`,
      checkedAt,
    };
  } catch (err) {
    return {
      service: 's3_bucket',
      ok: false,
      reachable: false,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint,
      summary: `Connessione S3 Sorgente fallita (${endpoint}): ${err instanceof Error ? err.message : 'errore S3'}.`,
      checkedAt,
    };
  } finally {
    client.destroy();
  }
}

export async function listS3RemoteFiles(
  cfg: ConnectionsConfigState['s3Bucket'],
  basePath: string,
  recursive: boolean,
): Promise<RemoteFileDescriptor[]> {
  if (!cfg.bucket) return [];
  if (cfg.endpoint && !validateOutboundHttpUrl(cfg.endpoint).ok) return [];
  const client = createS3Client(cfg);
  try {
    const prefix = (basePath && basePath !== '/' ? basePath : cfg.prefix || '').replace(/^\/+/, '');
    const res = await client.send(
      new ListObjectsV2Command({
        Bucket: cfg.bucket,
        Prefix: prefix || undefined,
        Delimiter: recursive ? undefined : '/',
        MaxKeys: 200,
      }),
    );
    const results: RemoteFileDescriptor[] = [];
    for (const obj of res.Contents ?? []) {
      if (!obj.Key || obj.Key.endsWith('/')) continue;
      const filename = path.posix.basename(obj.Key);
      results.push({
        path: obj.Key,
        filename,
        format: inferFormatFromFilename(filename, 'csv'),
        sizeBytes: obj.Size ?? 0,
        updatedAt: obj.LastModified ? obj.LastModified.toISOString() : new Date().toISOString(),
        origin: 's3',
      });
    }
    return results;
  } catch {
    return [];
  } finally {
    client.destroy();
  }
}

export async function fetchS3File(
  cfg: ConnectionsConfigState['s3Bucket'],
  objectKey: string,
  fallbackFormat: SourceFormat,
): Promise<FetchedSourcePayload> {
  const started = Date.now();
  if (!cfg.bucket) {
    return {
      ok: false,
      mode: 'unavailable',
      durationMs: Math.max(1, Date.now() - started),
      detail: 'Bucket S3 Sorgente non configurato.',
    };
  }
  const key = objectKey.replace(/^s3:\/\/[^/]+\//i, '').replace(/^\/+/, '');
  const client = createS3Client(cfg);
  try {
    const res = await client.send(new GetObjectCommand({ Bucket: cfg.bucket, Key: key }));
    const buffer = await streamToBuffer(res.Body);
    if (buffer.byteLength > MAX_PAYLOAD_BYTES) {
      return {
        ok: false,
        mode: 'error',
        durationMs: Math.max(1, Date.now() - started),
        detail: `Oggetto S3 '${key}' supera il limite di ${Math.round(MAX_PAYLOAD_BYTES / (1024 * 1024))} MB.`,
      };
    }
    const filename = path.posix.basename(key);
    const format = inferFormatFromFilename(filename, fallbackFormat);
    const content = encodeBufferForStorage(buffer, format);
    return {
      ok: true,
      mode: 'live_s3',
      buffer,
      content,
      filename,
      format,
      sizeBytes: buffer.byteLength,
      etag: res.ETag ?? null,
      durationMs: Math.max(1, Date.now() - started),
      detail: `Scaricato da S3 reale s3://${cfg.bucket}/${key} (${buffer.byteLength} B).`,
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'unavailable',
      durationMs: Math.max(1, Date.now() - started),
      detail: `Oggetto S3 s3://${cfg.bucket}/${key} non raggiungibile: ${err instanceof Error ? err.message : 'errore S3'}.`,
    };
  } finally {
    client.destroy();
  }
}

export async function testRustFsConnector(cfg: ConnectionsConfigState['rustfs']): Promise<AdapterTestResult> {
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  const endpoint = `${cfg.endpoint}/${cfg.bucket}`;
  const check = validateOutboundHttpUrl(cfg.endpoint);
  if (!check.ok) {
    return {
      service: 'rustfs',
      ok: false,
      reachable: false,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint,
      summary: `Endpoint RustFS S3 non valido: ${check.reason}`,
      checkedAt,
    };
  }

  const client = createS3Client(cfg);
  try {
    await client.send(new HeadBucketCommand({ Bucket: cfg.bucket }));
    return {
      service: 'rustfs',
      ok: true,
      reachable: true,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint,
      summary: `RustFS S3 operativo: bucket raw '${cfg.bucket}' verificato (path-style=${cfg.forcePathStyle}).`,
      checkedAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'errore S3';
    // If the server responded with 404 NotFound, RustFS is reachable and bucket can be auto-created
    const httpCode = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    if (httpCode === 404) {
      return {
        service: 'rustfs',
        ok: true,
        reachable: true,
        latencyMs: Math.max(1, Date.now() - started),
        endpoint,
        summary: `RustFS S3 raggiungibile; bucket '${cfg.bucket}' verra creato automaticamente al primo archivio.`,
        checkedAt,
      };
    }
    return {
      service: 'rustfs',
      ok: false,
      reachable: false,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint,
      summary: `RustFS S3 non raggiungibile (${endpoint}): ${msg}.`,
      checkedAt,
    };
  } finally {
    client.destroy();
  }
}

export async function uploadRawObjectToRustFs(options: {
  cfg: ConnectionsConfigState['rustfs'];
  bucket: string;
  key: string;
  body: Buffer;
  sha256: string;
  contentType?: string;
}): Promise<RustFsUploadResult> {
  const started = Date.now();
  const uri = `s3://${options.bucket}/${options.key}`;
  if (!options.cfg.endpoint || !validateOutboundHttpUrl(options.cfg.endpoint).ok) {
    return {
      uploadedLive: false,
      uri,
      bucket: options.bucket,
      key: options.key,
      durationMs: Math.max(1, Date.now() - started),
      detail: 'RustFS S3 non configurato: archivio registrato nel ledger locale.',
    };
  }

  const client = createS3Client(options.cfg);
  try {
    try {
      await client.send(new HeadBucketCommand({ Bucket: options.bucket }));
    } catch (headErr) {
      const code = (headErr as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
      if (code === 404) {
        await client.send(new CreateBucketCommand({ Bucket: options.bucket }));
      } else {
        throw headErr;
      }
    }

    await client.send(
      new PutObjectCommand({
        Bucket: options.bucket,
        Key: options.key,
        Body: options.body,
        ContentType: options.contentType || 'application/octet-stream',
        Metadata: { sha256: options.sha256 },
      }),
    );

    return {
      uploadedLive: true,
      uri,
      bucket: options.bucket,
      key: options.key,
      durationMs: Math.max(1, Date.now() - started),
      detail: `Caricato oggetto immutabile su RustFS S3 reale (${uri}, ${options.body.byteLength} B).`,
    };
  } catch (err) {
    return {
      uploadedLive: false,
      uri,
      bucket: options.bucket,
      key: options.key,
      durationMs: Math.max(1, Date.now() - started),
      detail: `RustFS S3 offline (${err instanceof Error ? err.message : 'errore rete'}); registrato in archivio locale (${uri}).`,
    };
  } finally {
    client.destroy();
  }
}
