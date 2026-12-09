import type { Router } from 'express';
import { adapterRegistry, type RegistryServiceKey } from '../adapters/registry.js';
import { createAsyncRouter } from '../middleware/errorHandler.js';
import { buildSourcesYamlPreview, type ConnectionsConfigState, createDefaultConnections } from '../tenantStore.js';
import type { RouteContext } from './context.js';

export function createConnectionsRouter(deps: RouteContext): Router {
  const router = createAsyncRouter();
  const { rootDir, tenantStore, requireConsoleAuth, auditFromCtx } = deps;

  router.get('/api/connections', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    const { config, updatedAt } = await tenantStore.getConnectionsMasked(ctx.tenantId);
    res.json({
      tenantId: ctx.tenantId,
      config,
      yamlPreview: buildSourcesYamlPreview(ctx.tenantId, config),
      updatedAt,
    });
  });

  router.put('/api/connections', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per modificare le connessioni.' });
      return;
    }
    const { config: current } = await tenantStore.getConnections(ctx.tenantId);
    const body = (req.body ?? {}) as Partial<ConnectionsConfigState>;
    const clampPort = (val: unknown, fb: number) =>
      Number.isInteger(Number(val)) && Number(val) >= 1 && Number(val) <= 65535 ? Number(val) : fb;
    const clampPos = (val: unknown, fb: number, max = 86400) =>
      Number.isInteger(Number(val)) && Number(val) >= 1 && Number(val) <= max ? Number(val) : fb;

    const next: ConnectionsConfigState = {
      postgres: {
        host: String(body.postgres?.host ?? current.postgres.host).trim() || 'localhost',
        port: clampPort(body.postgres?.port, current.postgres.port),
        database: String(body.postgres?.database ?? current.postgres.database).trim() || 'collector_db',
        username: String(body.postgres?.username ?? current.postgres.username).trim() || 'collector',
        password: String(body.postgres?.password ?? current.postgres.password),
        sslMode:
          body.postgres?.sslMode === 'require' || body.postgres?.sslMode === 'verify-full'
            ? body.postgres.sslMode
            : 'disable',
        lockTtlSeconds: clampPos(body.postgres?.lockTtlSeconds, current.postgres.lockTtlSeconds, 3600),
      },
      rustfs: {
        endpoint: String(body.rustfs?.endpoint ?? current.rustfs.endpoint).trim() || 'http://localhost:9000',
        region: String(body.rustfs?.region ?? current.rustfs.region).trim() || 'us-east-1',
        bucket: String(body.rustfs?.bucket ?? current.rustfs.bucket).trim() || 'collector-raw',
        accessKey: String(body.rustfs?.accessKey ?? current.rustfs.accessKey).trim(),
        secretKey: String(body.rustfs?.secretKey ?? current.rustfs.secretKey),
        forcePathStyle:
          typeof body.rustfs?.forcePathStyle === 'boolean' ? body.rustfs.forcePathStyle : current.rustfs.forcePathStyle,
      },
      sftp: {
        host: String(body.sftp?.host ?? current.sftp.host).trim() || 'localhost',
        port: clampPort(body.sftp?.port, current.sftp.port),
        username: String(body.sftp?.username ?? current.sftp.username).trim() || 'collector_sftp',
        authMethod: body.sftp?.authMethod === 'private_key' ? 'private_key' : 'password',
        password: String(body.sftp?.password ?? current.sftp.password),
        privateKeyPath: String(body.sftp?.privateKeyPath ?? current.sftp.privateKeyPath).trim(),
        knownHostsPath: String(body.sftp?.knownHostsPath ?? current.sftp.knownHostsPath).trim(),
        remotePath: String(body.sftp?.remotePath ?? current.sftp.remotePath).trim() || '/upload/listings_latest.csv',
        schedule: String(body.sftp?.schedule ?? current.sftp.schedule).trim() || '0 */6 * * *',
        timeoutSeconds: clampPos(body.sftp?.timeoutSeconds, current.sftp.timeoutSeconds, 300),
        maxRetries: clampPos(body.sftp?.maxRetries, current.sftp.maxRetries, 10),
      },
      httpGet: {
        url: String(body.httpGet?.url ?? current.httpGet.url).trim() || 'http://localhost:8088/api/v1/works',
        bearerToken: String(body.httpGet?.bearerToken ?? current.httpGet.bearerToken),
        useConditionalHeaders:
          typeof body.httpGet?.useConditionalHeaders === 'boolean'
            ? body.httpGet.useConditionalHeaders
            : current.httpGet.useConditionalHeaders,
        schedule: String(body.httpGet?.schedule ?? current.httpGet.schedule).trim() || '*/15 * * * *',
        timeoutSeconds: clampPos(body.httpGet?.timeoutSeconds, current.httpGet.timeoutSeconds, 300),
        maxRetries: clampPos(body.httpGet?.maxRetries, current.httpGet.maxRetries, 10),
      },
      localDir: {
        directory: String(body.localDir?.directory ?? current.localDir.directory).trim() || './tests/fixtures',
        filePattern:
          String(body.localDir?.filePattern ?? current.localDir.filePattern).trim() || 'sample_real_estate_dirty.csv',
        schedule: String(body.localDir?.schedule ?? current.localDir.schedule).trim() || '0 2 * * *',
        batchSize: clampPos(body.localDir?.batchSize, current.localDir.batchSize, 50000),
      },
      sqlQuery: {
        dialect:
          body.sqlQuery?.dialect && ['postgresql', 'mysql', 'mssql', 'oracle'].includes(body.sqlQuery.dialect)
            ? body.sqlQuery.dialect
            : current.sqlQuery.dialect,
        host: String(body.sqlQuery?.host ?? current.sqlQuery.host).trim() || 'erp-db.internal',
        port: clampPort(body.sqlQuery?.port, current.sqlQuery.port),
        database: String(body.sqlQuery?.database ?? current.sqlQuery.database).trim() || 'erp_production',
        username: String(body.sqlQuery?.username ?? current.sqlQuery.username).trim() || 'udc_readonly',
        password: String(body.sqlQuery?.password ?? current.sqlQuery.password),
        query: String(body.sqlQuery?.query ?? current.sqlQuery.query).trim() || current.sqlQuery.query,
        sslMode: body.sqlQuery?.sslMode === 'disable' ? 'disable' : 'require',
        timeoutSeconds: clampPos(body.sqlQuery?.timeoutSeconds, current.sqlQuery.timeoutSeconds ?? 15, 120),
      },
      s3Bucket: {
        endpoint:
          String(body.s3Bucket?.endpoint ?? current.s3Bucket.endpoint).trim() || 'https://s3.eu-west-1.amazonaws.com',
        region: String(body.s3Bucket?.region ?? current.s3Bucket.region).trim() || 'eu-west-1',
        bucket: String(body.s3Bucket?.bucket ?? current.s3Bucket.bucket).trim() || 'partner-inbound-feeds',
        prefix: String(body.s3Bucket?.prefix ?? current.s3Bucket.prefix).trim(),
        accessKey: String(body.s3Bucket?.accessKey ?? current.s3Bucket.accessKey).trim(),
        secretKey: String(body.s3Bucket?.secretKey ?? current.s3Bucket.secretKey),
        forcePathStyle:
          typeof body.s3Bucket?.forcePathStyle === 'boolean'
            ? body.s3Bucket.forcePathStyle
            : current.s3Bucket.forcePathStyle,
      },
      ftp: {
        host: String(body.ftp?.host ?? current.ftp.host).trim() || 'ftp.partner.internal',
        port: clampPort(body.ftp?.port, current.ftp.port),
        username: String(body.ftp?.username ?? current.ftp.username).trim() || 'ftp_reader',
        password: String(body.ftp?.password ?? current.ftp.password),
        tls: typeof body.ftp?.tls === 'boolean' ? body.ftp.tls : current.ftp.tls,
        remoteDir: String(body.ftp?.remoteDir ?? current.ftp.remoteDir).trim() || '/exports',
        timeoutSeconds: clampPos(body.ftp?.timeoutSeconds, current.ftp.timeoutSeconds ?? 8, 120),
      },
      webhookPush: {
        enabled:
          typeof body.webhookPush?.enabled === 'boolean' ? body.webhookPush.enabled : current.webhookPush.enabled,
        requireHmac:
          typeof body.webhookPush?.requireHmac === 'boolean'
            ? body.webhookPush.requireHmac
            : current.webhookPush.requireHmac,
        signingSecret: String(body.webhookPush?.signingSecret ?? current.webhookPush.signingSecret),
        maxPayloadMb: clampPos(body.webhookPush?.maxPayloadMb, current.webhookPush.maxPayloadMb, 50),
      },
      observability: {
        env: String(body.observability?.env ?? current.observability.env).trim() || 'local',
        lokiUrl:
          String(body.observability?.lokiUrl ?? current.observability.lokiUrl).trim() ||
          'http://loki:3100/loki/api/v1/push',
        alloyUrl:
          String(body.observability?.alloyUrl ?? current.observability.alloyUrl).trim() || 'http://localhost:12345',
        updateManifestUrl:
          String(body.observability?.updateManifestUrl ?? current.observability.updateManifestUrl).trim() ||
          'https://releases.example.internal/universal-data-collector/manifest.json',
      },
    };
    const saved = await tenantStore.saveConnections(ctx.tenantId, next);
    await auditFromCtx(ctx, 'connections.updated', 'connections', ctx.tenantId);
    res.json({
      tenantId: ctx.tenantId,
      config: saved.config,
      yamlPreview: buildSourcesYamlPreview(ctx.tenantId, saved.config),
      updatedAt: saved.updatedAt,
    });
  });

  router.post('/api/connections/reset', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per ripristinare le connessioni.' });
      return;
    }
    const saved = await tenantStore.saveConnections(ctx.tenantId, createDefaultConnections(ctx.tenantId));
    await auditFromCtx(ctx, 'connections.reset', 'connections', ctx.tenantId);
    res.json({
      tenantId: ctx.tenantId,
      config: saved.config,
      yamlPreview: buildSourcesYamlPreview(ctx.tenantId, saved.config),
      updatedAt: saved.updatedAt,
    });
  });

  router.post('/api/connections/test', async (req, res) => {
    const ctx = await requireConsoleAuth(req, res);
    if (!ctx) return;
    if (!ctx.permissions.includes('connections:manage')) {
      res.status(403).json({ error: 'Permessi insufficienti per testare le connessioni.' });
      return;
    }
    const service = String(req.body?.service ?? '') as RegistryServiceKey;
    const allowedServices: RegistryServiceKey[] = [
      'postgres',
      'rustfs',
      'sftp',
      'http_get',
      'local_dir',
      'sql_query',
      's3_bucket',
      'ftp',
      'webhook_push',
      'loki',
    ];
    if (!allowedServices.includes(service)) {
      res.status(400).json({ error: `Unknown service '${service}'` });
      return;
    }
    const { config } = await tenantStore.getConnections(ctx.tenantId);
    const result = await adapterRegistry.testService(service, config, rootDir, ctx.tenantId);
    res.json(result);
  });

  return router;
}
