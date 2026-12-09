import { Client as FtpClient } from 'basic-ftp';
import path from 'path';
import { Writable } from 'stream';
import { inferFormatFromFilename } from '../parsers.js';
import type { ConnectionsConfigState, SourceFormat } from '../tenantStore.js';
import {
  type AdapterTestResult,
  encodeBufferForStorage,
  type FetchedSourcePayload,
  MAX_PAYLOAD_BYTES,
  type RemoteFileDescriptor,
} from './types.js';

export async function testFtpConnector(cfg: ConnectionsConfigState['ftp']): Promise<AdapterTestResult> {
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  const endpoint = `${cfg.tls ? 'ftps' : 'ftp'}://${cfg.host}:${cfg.port}`;

  if (!cfg.host) {
    return {
      service: 'ftp',
      ok: false,
      reachable: false,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint,
      summary: 'Configurazione FTP/FTPS incompleta: host obbligatorio.',
      checkedAt,
    };
  }

  const client = new FtpClient(Math.max(2000, Math.min(10000, (cfg.timeoutSeconds ?? 8) * 1000)));
  try {
    await client.access({
      host: cfg.host,
      port: cfg.port || 21,
      user: cfg.username || 'anonymous',
      password: cfg.password || '',
      secure: Boolean(cfg.tls),
    });
    const list = await client.list(cfg.remoteDir || '/');
    const fileCount = list.filter((f) => f.isFile).length;
    return {
      service: 'ftp',
      ok: true,
      reachable: true,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint,
      summary: `Connessione ${cfg.tls ? 'FTPS (TLS)' : 'FTP'} autenticata; directory '${cfg.remoteDir || '/'}' accessibile (${fileCount} file).`,
      checkedAt,
    };
  } catch (err) {
    return {
      service: 'ftp',
      ok: false,
      reachable: false,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint,
      summary: `Connessione ${cfg.tls ? 'FTPS' : 'FTP'} fallita (${endpoint}): ${err instanceof Error ? err.message : 'errore FTP'}.`,
      checkedAt,
    };
  } finally {
    client.close();
  }
}

export async function listFtpRemoteFiles(
  cfg: ConnectionsConfigState['ftp'],
  basePath: string,
  recursive: boolean,
): Promise<RemoteFileDescriptor[]> {
  if (!cfg.host) return [];
  const client = new FtpClient(Math.max(2000, Math.min(10000, (cfg.timeoutSeconds ?? 8) * 1000)));
  const results: RemoteFileDescriptor[] = [];
  try {
    await client.access({
      host: cfg.host,
      port: cfg.port || 21,
      user: cfg.username || 'anonymous',
      password: cfg.password || '',
      secure: Boolean(cfg.tls),
    });

    const startDir =
      basePath && basePath !== '/'
        ? basePath.includes('.')
          ? path.posix.dirname(basePath)
          : basePath
        : cfg.remoteDir || '/';
    const walk = async (dir: string, depth: number) => {
      if (depth > 3) return;
      const entries = await client.list(dir);
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const full = path.posix.join(dir, entry.name);
        if (entry.isDirectory) {
          if (recursive) await walk(full, depth + 1);
        } else if (entry.isFile) {
          results.push({
            path: full,
            filename: entry.name,
            format: inferFormatFromFilename(entry.name, 'csv'),
            sizeBytes: entry.size,
            updatedAt: entry.modifiedAt ? entry.modifiedAt.toISOString() : new Date().toISOString(),
            origin: 'ftp',
          });
        }
      }
    };

    await walk(startDir || '/', 0);
    return results;
  } catch {
    return [];
  } finally {
    client.close();
  }
}

export async function fetchFtpFile(
  cfg: ConnectionsConfigState['ftp'],
  remotePath: string,
  fallbackFormat: SourceFormat,
): Promise<FetchedSourcePayload> {
  const started = Date.now();
  if (!cfg.host) {
    return {
      ok: false,
      mode: 'unavailable',
      durationMs: Math.max(1, Date.now() - started),
      detail: 'Configurazione FTP/FTPS incompleta.',
    };
  }

  const client = new FtpClient(Math.max(2000, Math.min(10000, (cfg.timeoutSeconds ?? 8) * 1000)));
  try {
    await client.access({
      host: cfg.host,
      port: cfg.port || 21,
      user: cfg.username || 'anonymous',
      password: cfg.password || '',
      secure: Boolean(cfg.tls),
    });

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const sink = new Writable({
      write(chunk, _enc, cb) {
        const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += b.byteLength;
        if (totalBytes > MAX_PAYLOAD_BYTES) {
          cb(new Error(`File FTP supera il limite di ${Math.round(MAX_PAYLOAD_BYTES / (1024 * 1024))} MB.`));
          return;
        }
        chunks.push(b);
        cb();
      },
    });

    await client.downloadTo(sink, remotePath);
    const buffer = Buffer.concat(chunks);
    const filename = path.posix.basename(remotePath);
    const format = inferFormatFromFilename(filename, fallbackFormat);
    const content = encodeBufferForStorage(buffer, format);

    return {
      ok: true,
      mode: 'live_ftp',
      buffer,
      content,
      filename,
      format,
      sizeBytes: buffer.byteLength,
      durationMs: Math.max(1, Date.now() - started),
      detail: `Scaricato via ${cfg.tls ? 'FTPS' : 'FTP'} reale '${remotePath}' (${buffer.byteLength} B).`,
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'unavailable',
      durationMs: Math.max(1, Date.now() - started),
      detail: `${cfg.tls ? 'FTPS' : 'FTP'} ${cfg.host}:${cfg.port} non raggiungibile: ${err instanceof Error ? err.message : 'errore FTP'}.`,
    };
  } finally {
    client.close();
  }
}
