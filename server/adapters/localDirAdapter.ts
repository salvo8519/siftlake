import fs from 'fs';
import path from 'path';
import { inferFormatFromFilename } from '../parsers.js';
import type { ConnectionsConfigState, SourceFormat } from '../tenantStore.js';
import {
  type AdapterTestResult,
  encodeBufferForStorage,
  type FetchedSourcePayload,
  MAX_PAYLOAD_BYTES,
  type RemoteFileDescriptor,
} from './types.js';

const BLOCKED_TOP_DIRS = new Set(['data', 'server', 'node_modules', 'dist', 'src']);

function resolveContainedPath(rootDir: string, inputPath: string): string | null {
  const cleaned = (inputPath || '').trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\0')) return null;
  const segments = cleaned.split('/').filter(Boolean);
  if (segments.length === 0) return null;
  if (segments.some((seg) => seg.startsWith('.'))) return null;
  if (BLOCKED_TOP_DIRS.has(segments[0].toLowerCase())) return null;

  const resolvedRoot = path.resolve(rootDir);
  const abs = path.resolve(resolvedRoot, cleaned);
  if (!abs.startsWith(resolvedRoot + path.sep)) return null;

  if (fs.existsSync(abs)) {
    try {
      const realRoot = fs.realpathSync(resolvedRoot);
      const realAbs = fs.realpathSync(abs);
      if (realAbs !== realRoot && !realAbs.startsWith(realRoot + path.sep)) {
        return null;
      }
    } catch {
      return null;
    }
  }
  return abs;
}

export function testLocalDirConnector(rootDir: string, cfg: ConnectionsConfigState['localDir']): AdapterTestResult {
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  const abs = resolveContainedPath(rootDir, cfg.directory || 'tests/fixtures');
  if (!abs) {
    return {
      service: 'local_dir',
      ok: false,
      reachable: false,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint: cfg.directory || '(empty)',
      summary: 'Percorso locale non valido o fuori dal workspace autorizzato.',
      checkedAt,
    };
  }
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
    return {
      service: 'local_dir',
      ok: false,
      reachable: false,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint: cfg.directory,
      summary: `Directory locale '${cfg.directory}' non trovata su disco.`,
      checkedAt,
    };
  }
  const files = listLocalDirFiles(rootDir, cfg.directory, true);
  return {
    service: 'local_dir',
    ok: true,
    reachable: true,
    latencyMs: Math.max(1, Date.now() - started),
    endpoint: cfg.directory,
    summary: `Directory locale accessibile (${files.length} file rilevati, pattern '${cfg.filePattern || '*'}').`,
    checkedAt,
  };
}

export function listLocalDirFiles(rootDir: string, dirPath: string, recursive: boolean): RemoteFileDescriptor[] {
  const absBase = resolveContainedPath(rootDir, dirPath);
  if (!absBase || !fs.existsSync(absBase)) return [];
  const stat = fs.statSync(absBase);
  const results: RemoteFileDescriptor[] = [];

  if (stat.isFile()) {
    const filename = path.basename(absBase);
    results.push({
      path: path.relative(rootDir, absBase).replace(/\\/g, '/'),
      filename,
      format: inferFormatFromFilename(filename, 'csv'),
      sizeBytes: stat.size,
      updatedAt: stat.mtime.toISOString(),
      origin: 'disk',
    });
    return results;
  }

  const walk = (dir: string, depth: number) => {
    if (depth > 5) return;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'dist') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (recursive) walk(full, depth + 1);
      } else if (entry.isFile()) {
        const st = fs.statSync(full);
        results.push({
          path: path.relative(rootDir, full).replace(/\\/g, '/'),
          filename: entry.name,
          format: inferFormatFromFilename(entry.name, 'txt'),
          sizeBytes: st.size,
          updatedAt: st.mtime.toISOString(),
          origin: 'disk',
        });
      }
    }
  };

  walk(absBase, 0);
  return results;
}

export function fetchLocalDiskFile(
  rootDir: string,
  relativePath: string,
  fallbackFormat: SourceFormat,
): FetchedSourcePayload {
  const started = Date.now();
  const abs = resolveContainedPath(rootDir, relativePath);
  if (!abs || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return {
      ok: false,
      mode: 'unavailable',
      durationMs: Math.max(1, Date.now() - started),
      detail: `File locale '${relativePath}' non presente su disco.`,
    };
  }
  const stat = fs.statSync(abs);
  if (stat.size > MAX_PAYLOAD_BYTES) {
    return {
      ok: false,
      mode: 'error',
      durationMs: Math.max(1, Date.now() - started),
      detail: `File locale '${relativePath}' supera il limite di ${Math.round(MAX_PAYLOAD_BYTES / (1024 * 1024))} MB.`,
    };
  }
  const buffer = fs.readFileSync(abs);
  const filename = path.basename(abs);
  const format = inferFormatFromFilename(filename, fallbackFormat);
  const content = encodeBufferForStorage(buffer, format);

  return {
    ok: true,
    mode: 'live_disk',
    buffer,
    content,
    filename,
    format,
    sizeBytes: buffer.byteLength,
    durationMs: Math.max(1, Date.now() - started),
    detail: `Letto file reale su disco '${relativePath}' (${buffer.byteLength} B).`,
  };
}
