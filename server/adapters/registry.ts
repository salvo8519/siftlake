import crypto from 'crypto';
import { probeHttpEndpoint } from '../connectors.js';
import { DEFAULT_WORKSPACE_ID } from '../db/migrate.js';
import { mtlsManager } from '../mtls.js';
import type { ConnectionsConfigState, ConnectorType } from '../tenantStore.js';
import { fetchHttpLivePayload, testHttpConnector } from './httpAdapter.js';
import { fetchLocalDiskFile, listLocalDirFiles, testLocalDirConnector } from './localDirAdapter.js';
import type {
  AdapterTestResult,
  FetchedSourcePayload,
  RemoteFileDescriptor,
  RustFsUploadResult,
  SourceFetchRequest,
} from './types.js';

export type RegistryServiceKey =
  | 'postgres'
  | 'rustfs'
  | 'sftp'
  | 'http_get'
  | 'local_dir'
  | 'sql_query'
  | 's3_bucket'
  | 'ftp'
  | 'webhook_push'
  | 'loki';

/**
 * Hexagonal Connector Adapter Registry (Zero Mocks).
 * Routes diagnostics, live directory/bucket listing, payload fetching,
 * and RustFS S3 archival exclusively through real protocol drivers.
 * Heavy protocol drivers (S3, SFTP, FTP, SQL) are dynamically imported on demand
 * so the HTTP server binds port 3000 immediately on cold boot.
 */
export class ConnectorAdapterRegistry {
  public async testService(
    service: RegistryServiceKey,
    config: ConnectionsConfigState,
    rootDir: string,
    tenantId: string = DEFAULT_WORKSPACE_ID,
  ): Promise<AdapterTestResult> {
    const checkedAt = new Date().toISOString();
    switch (service) {
      case 'postgres': {
        const { testTargetPostgresConnector } = await import('./sqlAdapter.js');
        return testTargetPostgresConnector(
          config.postgres,
          await mtlsManager.getRuntimeTlsOptions(tenantId, 'postgres'),
        );
      }
      case 'rustfs': {
        const { testRustFsConnector } = await import('./s3Adapter.js');
        return testRustFsConnector(config.rustfs);
      }
      case 'sftp': {
        const { testSftpConnector } = await import('./sftpAdapter.js');
        return testSftpConnector(config.sftp);
      }
      case 'ftp': {
        const { testFtpConnector } = await import('./ftpAdapter.js');
        return testFtpConnector(config.ftp);
      }
      case 's3_bucket': {
        const { testS3SourceConnector } = await import('./s3Adapter.js');
        return testS3SourceConnector(config.s3Bucket);
      }
      case 'sql_query': {
        const { testExternalSqlConnector } = await import('./sqlAdapter.js');
        return testExternalSqlConnector(config.sqlQuery, await mtlsManager.getRuntimeTlsOptions(tenantId, 'sql_query'));
      }
      case 'http_get':
        return testHttpConnector(config.httpGet, await mtlsManager.getRuntimeTlsOptions(tenantId, 'http_get'));
      case 'local_dir':
        return testLocalDirConnector(rootDir, config.localDir);
      case 'webhook_push': {
        const wh = config.webhookPush;
        const ok = Boolean(wh.enabled) && (!wh.requireHmac || Boolean(wh.signingSecret));
        return {
          service: 'webhook_push',
          ok,
          reachable: true,
          latencyMs: 1,
          endpoint: 'POST /api/v1/ingest/:sourceId',
          summary: !wh.enabled
            ? 'Endpoint Webhook Push disabilitato nella configurazione.'
            : wh.requireHmac && !wh.signingSecret
              ? 'HMAC richiesto ma signingSecret non configurato.'
              : `Endpoint Webhook Push attivo (max ${wh.maxPayloadMb} MB · HMAC-SHA256=${wh.requireHmac ? 'ON' : 'OFF'}).`,
          checkedAt,
        };
      }
      case 'loki': {
        const readyUrl = config.observability.lokiUrl.replace(/\/loki\/api\/v1\/push\/?$/, '/ready');
        const probe = await probeHttpEndpoint(readyUrl, 2500);
        return {
          service: 'loki',
          ok: probe.reachable && (probe.status ?? 500) < 400,
          reachable: probe.reachable,
          latencyMs: probe.latencyMs,
          endpoint: config.observability.lokiUrl,
          summary: probe.reachable
            ? `Loki raggiungibile (HTTP ${probe.status}, ${probe.latencyMs} ms, env=${config.observability.env}).`
            : `Loki non raggiungibile (${readyUrl}): ${probe.error ?? 'offline'}.`,
          checkedAt,
        };
      }
    }
  }

  public async listRemoteFiles(options: {
    connector: ConnectorType;
    basePath: string;
    recursive: boolean;
    config: ConnectionsConfigState;
    rootDir: string;
  }): Promise<RemoteFileDescriptor[]> {
    switch (options.connector) {
      case 'sftp': {
        const { listSftpRemoteFiles } = await import('./sftpAdapter.js');
        return listSftpRemoteFiles(options.config.sftp, options.basePath, options.recursive);
      }
      case 'ftp': {
        const { listFtpRemoteFiles } = await import('./ftpAdapter.js');
        return listFtpRemoteFiles(options.config.ftp, options.basePath, options.recursive);
      }
      case 's3_bucket': {
        const { listS3RemoteFiles } = await import('./s3Adapter.js');
        return listS3RemoteFiles(options.config.s3Bucket, options.basePath, options.recursive);
      }
      case 'local_dir':
        return listLocalDirFiles(
          options.rootDir,
          options.basePath || options.config.localDir.directory,
          options.recursive,
        );
      default:
        return [];
    }
  }

  public async fetchFromSource(req: SourceFetchRequest): Promise<FetchedSourcePayload> {
    const tenantId = req.tenantId ?? DEFAULT_WORKSPACE_ID;
    switch (req.connector) {
      case 'http_get':
        return fetchHttpLivePayload({
          url: req.endpointOrPath || req.config.httpGet.url,
          bearerToken: req.config.httpGet.bearerToken || undefined,
          timeoutSeconds: req.config.httpGet.timeoutSeconds,
          maxRetries: req.config.httpGet.maxRetries,
          useConditionalHeaders: req.config.httpGet.useConditionalHeaders,
          etag: req.etag,
          lastModified: req.lastModified,
          fallbackFormat: req.format,
          mtls: await mtlsManager.getRuntimeTlsOptions(tenantId, 'http_get'),
        });
      case 'local_dir':
        return fetchLocalDiskFile(req.rootDir, req.targetFilename || req.endpointOrPath, req.format);
      case 'sftp': {
        const { fetchSftpFile } = await import('./sftpAdapter.js');
        return fetchSftpFile(req.config.sftp, req.targetFilename || req.endpointOrPath, req.format);
      }
      case 'ftp': {
        const { fetchFtpFile } = await import('./ftpAdapter.js');
        return fetchFtpFile(req.config.ftp, req.targetFilename || req.endpointOrPath, req.format);
      }
      case 's3_bucket': {
        const { fetchS3File } = await import('./s3Adapter.js');
        return fetchS3File(req.config.s3Bucket, req.targetFilename || req.endpointOrPath, req.format);
      }
      case 'sql_query': {
        const { fetchExternalSqlRows } = await import('./sqlAdapter.js');
        return fetchExternalSqlRows(
          req.config.sqlQuery,
          req.endpointOrPath,
          await mtlsManager.getRuntimeTlsOptions(tenantId, 'sql_query'),
        );
      }
      case 'webhook_push':
        return {
          ok: false,
          mode: 'unavailable',
          durationMs: 1,
          detail: 'Sorgente in modalità push passiva: inviare payload a POST /api/v1/ingest/:sourceId.',
        };
    }
  }

  public async archiveToRustFs(options: {
    config: ConnectionsConfigState['rustfs'];
    bucket: string;
    key: string;
    body: Buffer;
    sha256: string;
    contentType?: string;
  }): Promise<RustFsUploadResult> {
    const { uploadRawObjectToRustFs } = await import('./s3Adapter.js');
    return uploadRawObjectToRustFs({
      cfg: options.config,
      bucket: options.bucket,
      key: options.key,
      body: options.body,
      sha256: options.sha256,
      contentType: options.contentType,
    });
  }

  /**
   * Timing-safe HMAC-SHA256 verification for inbound Webhook Push requests.
   * Accepts `sha256=<hex>` or raw `<hex>` computed over raw request body or `${timestamp}.${rawBody}`.
   */
  public verifyInboundWebhookHmac(
    secret: string,
    rawBody: string,
    signatureHeader: string | undefined,
    timestampHeader?: string | undefined,
  ): boolean {
    if (!secret || !signatureHeader) return false;
    const provided = signatureHeader.trim().replace(/^sha256=/i, '');
    if (!/^[a-f0-9]{64}$/i.test(provided)) return false;

    const candidates = [rawBody];
    if (timestampHeader) {
      candidates.push(`${timestampHeader}.${rawBody}`);
    }

    const providedBuf = Buffer.from(provided.toLowerCase(), 'hex');
    for (const payload of candidates) {
      const expectedHex = crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
      const expectedBuf = Buffer.from(expectedHex, 'hex');
      if (providedBuf.length === expectedBuf.length && crypto.timingSafeEqual(providedBuf, expectedBuf)) {
        return true;
      }
    }
    return false;
  }
}

export const adapterRegistry = new ConnectorAdapterRegistry();
