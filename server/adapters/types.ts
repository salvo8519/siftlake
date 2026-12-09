import type { RemoteFileOrigin } from '../../shared/types/sources.js';
import type { ConnectionsConfigState, ConnectorType, SourceFormat } from '../tenantStore.js';

export type { RemoteFileOrigin };

export interface RemoteFileDescriptor {
  path: string;
  filename: string;
  format: SourceFormat;
  sizeBytes: number;
  updatedAt: string;
  origin: RemoteFileOrigin;
}

export interface FetchedSourcePayload {
  ok: boolean;
  mode:
    | 'live_sftp'
    | 'live_ftp'
    | 'live_s3'
    | 'live_sql'
    | 'live_http'
    | 'live_disk'
    | 'not_modified'
    | 'unavailable'
    | 'error';
  buffer?: Buffer;
  content?: string; // utf8 text or 'base64:...'
  filename?: string;
  format?: SourceFormat;
  sizeBytes?: number;
  etag?: string | null;
  lastModified?: string | null;
  durationMs: number;
  detail: string;
}

export interface AdapterTestResult {
  service: string;
  ok: boolean;
  reachable: boolean;
  latencyMs: number;
  endpoint: string;
  summary: string;
  checkedAt: string;
}

export interface RustFsUploadResult {
  uploadedLive: boolean;
  uri: string;
  bucket: string;
  key: string;
  durationMs: number;
  detail: string;
}

export interface SourceFetchRequest {
  connector: ConnectorType;
  endpointOrPath: string;
  format: SourceFormat;
  rootDir: string;
  config: ConnectionsConfigState;
  tenantId?: string;
  etag?: string | null;
  lastModified?: string | null;
  targetFilename?: string;
}

export const MAX_PAYLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export function isBinaryFormat(format: SourceFormat | string): boolean {
  return format === 'xlsx' || format === 'zip' || format === 'pdf';
}

export function encodeBufferForStorage(buf: Buffer, format: SourceFormat | string): string {
  if (isBinaryFormat(format)) {
    return `base64:${buf.toString('base64')}`;
  }
  // Check for NUL bytes indicating binary content even if extension wasn't explicit
  const sampleLen = Math.min(buf.length, 512);
  for (let i = 0; i < sampleLen; i++) {
    if (buf[i] === 0) {
      return `base64:${buf.toString('base64')}`;
    }
  }
  return buf.toString('utf8');
}
