import fs from 'fs';
import path from 'path';
import SftpClient from 'ssh2-sftp-client';
import { inferFormatFromFilename } from '../parsers.js';
import type { ConnectionsConfigState, SourceFormat } from '../tenantStore.js';
import {
  type AdapterTestResult,
  encodeBufferForStorage,
  type FetchedSourcePayload,
  MAX_PAYLOAD_BYTES,
  type RemoteFileDescriptor,
} from './types.js';

function buildConnectOptions(cfg: ConnectionsConfigState['sftp']) {
  const readyTimeout = Math.max(2000, Math.min(12000, (cfg.timeoutSeconds || 8) * 1000));
  const opts: Record<string, unknown> = {
    host: cfg.host,
    port: cfg.port || 22,
    username: cfg.username,
    readyTimeout,
    retries: 1,
    retry_minTimeout: 500,
  };
  if (cfg.authMethod === 'private_key' && cfg.privateKeyPath) {
    const keyPath = cfg.privateKeyPath.trim();
    if (!keyPath || keyPath.includes('\0') || keyPath.split(/[\\/]/).includes('..')) {
      throw new Error('Percorso chiave privata SSH non valido.');
    }
    const resolvedKeyPath = path.resolve(keyPath);
    if (!fs.existsSync(resolvedKeyPath) || !fs.statSync(resolvedKeyPath).isFile()) {
      throw new Error('Chiave privata SSH non trovata o non accessibile.');
    }
    const rawKey = fs.readFileSync(resolvedKeyPath);
    if (rawKey.length > 64 * 1024 || !/^-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/m.test(rawKey.toString('utf8'))) {
      throw new Error('Il file indicato non contiene una chiave privata PEM/OpenSSH valida.');
    }
    opts.privateKey = rawKey;
  } else {
    opts.password = cfg.password;
  }
  return opts;
}

export async function testSftpConnector(cfg: ConnectionsConfigState['sftp']): Promise<AdapterTestResult> {
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  const endpoint = `${cfg.host}:${cfg.port}`;

  if (!cfg.host || !cfg.username) {
    return {
      service: 'sftp',
      ok: false,
      reachable: false,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint,
      summary: 'Configurazione SFTP incompleta: host e username sono obbligatori.',
      checkedAt,
    };
  }

  const client = new SftpClient();
  try {
    await client.connect(buildConnectOptions(cfg));
    const remoteDir =
      cfg.remotePath && cfg.remotePath.includes('.') ? path.posix.dirname(cfg.remotePath) : cfg.remotePath || '/';
    const entries = await client.list(remoteDir);
    const fileCount = entries.filter((e) => e.type === '-').length;
    return {
      service: 'sftp',
      ok: true,
      reachable: true,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint,
      summary: `Sessione SFTP autenticata (${cfg.authMethod}); directory '${remoteDir}' accessibile (${fileCount} file).`,
      checkedAt,
    };
  } catch (err) {
    return {
      service: 'sftp',
      ok: false,
      reachable: false,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint,
      summary: `Connessione SFTP fallita (${endpoint}): ${err instanceof Error ? err.message : 'errore SSH/SFTP'}.`,
      checkedAt,
    };
  } finally {
    await client.end().catch(() => {});
  }
}

export async function listSftpRemoteFiles(
  cfg: ConnectionsConfigState['sftp'],
  basePath: string,
  recursive: boolean,
): Promise<RemoteFileDescriptor[]> {
  if (!cfg.host || !cfg.username) return [];
  const client = new SftpClient();
  const results: RemoteFileDescriptor[] = [];
  try {
    await client.connect(buildConnectOptions(cfg));
    const startDir =
      basePath && basePath !== '/'
        ? basePath.includes('.')
          ? path.posix.dirname(basePath)
          : basePath
        : cfg.remotePath
          ? path.posix.dirname(cfg.remotePath)
          : '/';

    const walk = async (dir: string, depth: number) => {
      if (depth > 3) return;
      const entries = await client.list(dir);
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const full = path.posix.join(dir, entry.name);
        if (entry.type === 'd') {
          if (recursive) await walk(full, depth + 1);
        } else if (entry.type === '-') {
          results.push({
            path: full,
            filename: entry.name,
            format: inferFormatFromFilename(entry.name, 'csv'),
            sizeBytes: entry.size,
            updatedAt: new Date(entry.modifyTime || Date.now()).toISOString(),
            origin: 'sftp',
          });
        }
      }
    };

    await walk(startDir || '/', 0);
    return results;
  } catch {
    return [];
  } finally {
    await client.end().catch(() => {});
  }
}

export async function fetchSftpFile(
  cfg: ConnectionsConfigState['sftp'],
  remotePath: string,
  fallbackFormat: SourceFormat,
): Promise<FetchedSourcePayload> {
  const started = Date.now();
  if (!cfg.host || !cfg.username) {
    return {
      ok: false,
      mode: 'unavailable',
      durationMs: Math.max(1, Date.now() - started),
      detail: 'Configurazione SFTP incompleta.',
    };
  }

  const client = new SftpClient();
  try {
    await client.connect(buildConnectOptions(cfg));
    const targetPath = remotePath || cfg.remotePath;
    const stat = await client.stat(targetPath);
    if (stat.size > MAX_PAYLOAD_BYTES) {
      return {
        ok: false,
        mode: 'error',
        durationMs: Math.max(1, Date.now() - started),
        detail: `File SFTP '${targetPath}' (${stat.size} B) supera il limite di ${Math.round(MAX_PAYLOAD_BYTES / (1024 * 1024))} MB.`,
      };
    }
    const raw = await client.get(targetPath);
    const buffer = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw), 'utf8');
    const filename = path.posix.basename(targetPath);
    const format = inferFormatFromFilename(filename, fallbackFormat);
    const content = encodeBufferForStorage(buffer, format);
    return {
      ok: true,
      mode: 'live_sftp',
      buffer,
      content,
      filename,
      format,
      sizeBytes: buffer.byteLength,
      durationMs: Math.max(1, Date.now() - started),
      detail: `Scaricato via SFTP reale '${targetPath}' da ${cfg.host}:${cfg.port} (${buffer.byteLength} B).`,
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'unavailable',
      durationMs: Math.max(1, Date.now() - started),
      detail: `SFTP ${cfg.host}:${cfg.port} non raggiungibile o errore trasferimento: ${err instanceof Error ? err.message : 'errore SFTP'}.`,
    };
  } finally {
    await client.end().catch(() => {});
  }
}
