import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { decryptSecret, encryptSecret, maskSecretForUi, resolveSecretUpdate } from './crypto.js';
import { getConsoleDb } from './db.js';
import {
  ALL_UNIVERSAL_FORMATS,
  buildSimplePdfBuffer,
  buildXlsxBuffer,
  buildZipBuffer,
  inferFormatFromFilename,
  UniversalFormat,
} from './parsers.js';

export interface ConnectionsConfigState {
  postgres: {
    host: string;
    port: number;
    database: string;
    username: string;
    password: string;
    sslMode: 'disable' | 'require' | 'verify-full';
    lockTtlSeconds: number;
  };
  rustfs: {
    endpoint: string;
    region: string;
    bucket: string;
    accessKey: string;
    secretKey: string;
    forcePathStyle: boolean;
  };
  sftp: {
    host: string;
    port: number;
    username: string;
    authMethod: 'password' | 'private_key';
    password: string;
    privateKeyPath: string;
    knownHostsPath: string;
    remotePath: string;
    schedule: string;
    timeoutSeconds: number;
    maxRetries: number;
  };
  httpGet: {
    url: string;
    bearerToken: string;
    useConditionalHeaders: boolean;
    schedule: string;
    timeoutSeconds: number;
    maxRetries: number;
  };
  localDir: {
    directory: string;
    filePattern: string;
    schedule: string;
    batchSize: number;
  };
  sqlQuery: {
    dialect: 'postgresql' | 'mysql' | 'mssql' | 'oracle';
    host: string;
    port: number;
    database: string;
    username: string;
    password: string;
    query: string;
    sslMode: 'disable' | 'require';
    timeoutSeconds?: number;
  };
  s3Bucket: {
    endpoint: string;
    region: string;
    bucket: string;
    prefix: string;
    accessKey: string;
    secretKey: string;
    forcePathStyle: boolean;
  };
  ftp: {
    host: string;
    port: number;
    username: string;
    password: string;
    tls: boolean;
    remoteDir: string;
    timeoutSeconds?: number;
  };
  webhookPush: {
    enabled: boolean;
    requireHmac: boolean;
    signingSecret: string;
    maxPayloadMb: number;
  };
  observability: {
    env: string;
    lokiUrl: string;
    alloyUrl: string;
    updateManifestUrl: string;
  };
}

export type ConnectorType =
  | 'sftp'
  | 'http_get'
  | 'local_dir'
  | 'sql_query'
  | 's3_bucket'
  | 'ftp'
  | 'webhook_push';
export type SourceFormat = UniversalFormat;
export type TargetTableType = string;
export const DATASET_ID_RE = /^[a-z][a-z0-9_]{1,62}$/;
export type QuarantineResolutionStatus = 'OPEN' | 'RESOLVED' | 'IGNORED';

export const ALL_CONNECTOR_TYPES: ConnectorType[] = [
  'sftp',
  'http_get',
  'local_dir',
  'sql_query',
  's3_bucket',
  'ftp',
  'webhook_push',
];
export const ALL_SOURCE_FORMATS: SourceFormat[] = [...ALL_UNIVERSAL_FORMATS];

export interface CollectorSourceRecord {
  id: string;
  tenantId: string;
  name: string;
  description: string;
  connector: ConnectorType;
  format: SourceFormat;
  schedule: string;
  endpointOrPath: string;
  targetTable: TargetTableType;
  conflictKey: string;
  batchSize: number;
  enabled: boolean;
  httpEtag?: string | null;
  httpLastModified?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VirtualFile {
  id: string;
  sourceId: string;
  connector: ConnectorType;
  remotePath: string;
  filename: string;
  format: SourceFormat;
  content: string;
  sizeBytes: number;
  updatedAt: string;
  active: boolean;
}

export interface DemoStage {
  stage: string;
  label: string;
  status: 'OK' | 'WARN' | 'SKIPPED' | 'ERROR';
  durationMs: number;
  detail: string;
}

export interface DemoRunRow {
  run_id: string;
  source_id: string;
  payload_sha256: string;
  started_at: string;
  finished_at: string;
  status: 'RUNNING' | 'SUCCESS' | 'PARTIAL' | 'FAILED' | 'SKIPPED';
  rows_read: number;
  rows_valid: number;
  rows_quarantined: number;
  error_summary: string | null;
}

export interface DemoLockRow {
  source_id: string;
  locked_by: string;
  acquired_at: string;
  expires_at: string;
  active: boolean;
}

export interface DemoQuarantineEntry {
  id: number;
  run_id: string;
  source_id: string;
  row_index: number;
  error_code: string;
  error_detail: string;
  raw_record: unknown;
  created_at: string;
  resolution_status: QuarantineResolutionStatus;
  resolution_note: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
}

export interface DemoRustFSObj {
  uri: string;
  bucket: string;
  key: string;
  source_id: string;
  run_id: string;
  filename: string;
  sha256: string;
  sizeBytes: number;
  uploadedAt: string;
  preview: string;
}

export interface DemoExecution {
  runId: string;
  sourceId: string;
  status: 'SUCCESS' | 'PARTIAL' | 'FAILED' | 'SKIPPED';
  payloadSha256: string;
  rawObjectUri: string | null;
  stages: DemoStage[];
  executedAt: string;
  rowsRead?: number;
  rowsValid?: number;
  rowsQuarantined?: number;
}

export function createDefaultConnections(tenantId: string): ConnectionsConfigState {
  const safeBucket = `collector-raw-${tenantId.replace(/^tenant-/, '').replace(/[^a-z0-9-]/g, '').slice(0, 24) || 'main'}`;
  return {
    postgres: {
      host: process.env.POSTGRES_HOST || 'localhost',
      port: Number(process.env.POSTGRES_PORT || 5432),
      database: process.env.POSTGRES_DB || 'collector_db',
      username: process.env.POSTGRES_USER || 'collector',
      password: '',
      sslMode: 'disable',
      lockTtlSeconds: 300,
    },
    rustfs: {
      endpoint: process.env.RUSTFS_ENDPOINT || 'http://localhost:9000',
      region: process.env.RUSTFS_REGION || 'us-east-1',
      bucket: safeBucket,
      accessKey: process.env.RUSTFS_ACCESS_KEY || '',
      secretKey: '',
      forcePathStyle: true,
    },
    sftp: {
      host: process.env.SFTP_HOST || 'localhost',
      port: Number(process.env.SFTP_PORT || 2222),
      username: process.env.SFTP_USER || 'collector_sftp',
      authMethod: 'password',
      password: '',
      privateKeyPath: '',
      knownHostsPath: '',
      remotePath: '/upload/listings_latest.csv',
      schedule: '0 */6 * * *',
      timeoutSeconds: 30,
      maxRetries: 3,
    },
    httpGet: {
      url: process.env.INFRA_HTTP_ENDPOINT || 'http://localhost:8088/api/v1/works',
      bearerToken: '',
      useConditionalHeaders: true,
      schedule: '*/15 * * * *',
      timeoutSeconds: 20,
      maxRetries: 4,
    },
    localDir: {
      directory: './tests/fixtures',
      filePattern: 'sample_real_estate_dirty.csv',
      schedule: '0 2 * * *',
      batchSize: 500,
    },
    sqlQuery: {
      dialect: 'postgresql',
      host: 'erp-db.internal',
      port: 5432,
      database: 'erp_production',
      username: 'udc_readonly',
      password: '',
      query: 'SELECT asset_code, municipality_code, zone_code, property_type, area_sqm, price_eur, quote_date FROM vw_real_estate_export WHERE updated_at >= NOW() - INTERVAL \'1 day\'',
      sslMode: 'require',
      timeoutSeconds: 15,
    },
    s3Bucket: {
      endpoint: 'https://s3.eu-west-1.amazonaws.com',
      region: 'eu-west-1',
      bucket: 'partner-inbound-feeds',
      prefix: 'inbound/daily/',
      accessKey: '',
      secretKey: '',
      forcePathStyle: false,
    },
    ftp: {
      host: 'ftp.partner.internal',
      port: 21,
      username: 'ftp_reader',
      password: '',
      tls: true,
      remoteDir: '/exports',
      timeoutSeconds: 8,
    },
    webhookPush: {
      enabled: true,
      requireHmac: true,
      signingSecret: '',
      maxPayloadMb: 10,
    },
    observability: {
      env: process.env.COLLECTOR_ENV || 'local',
      lokiUrl: process.env.LOKI_PUSH_URL || 'http://loki:3100/loki/api/v1/push',
      alloyUrl: 'http://localhost:12345',
      updateManifestUrl: 'https://releases.example.internal/universal-data-collector/manifest.json',
    },
  };
}

export function buildSourcesYamlPreview(tenantId: string, c: ConnectionsConfigState): string {
  const q = (v: string) => JSON.stringify(v);
  const pgDsn = `postgres://${c.postgres.username}:\${POSTGRES_PASSWORD:-CHANGE_ME}@${c.postgres.host}:${c.postgres.port}/${c.postgres.database}?sslmode=${c.postgres.sslMode}`;
  return [
    `# Generated for tenant: ${tenantId}`,
    'version: "1.0"',
    '',
    'global:',
    `  env: ${q(c.observability.env)}`,
    '  staging_dir: "${COLLECTOR_STAGING_DIR:-/tmp/collector/staging}"',
    '  rust_engine_bin: "${COLLECTOR_RUST_ENGINE_BIN:-./rust-engine/target/release/rust-engine}"',
    `  lock_ttl_seconds: ${c.postgres.lockTtlSeconds}`,
    `  postgres_dsn: ${q(pgDsn)}`,
    '  rustfs:',
    `    endpoint: ${q(c.rustfs.endpoint)}`,
    `    region: ${q(c.rustfs.region)}`,
    `    bucket: ${q(c.rustfs.bucket)}`,
    `    access_key: ${q(c.rustfs.accessKey)}`,
    '    secret_key: "${RUSTFS_SECRET_KEY:-CHANGE_ME}"',
    `    force_path_style: ${c.rustfs.forcePathStyle}`,
    '  updater:',
    `    manifest_url: ${q(c.observability.updateManifestUrl)}`,
    '    timeout_seconds: 30',
    '',
    'sources:',
    '  - id: "re_sftp_listings"',
    '    enabled: true',
    `    schedule: ${q(c.sftp.schedule)}`,
    '    connector: "sftp"',
    '    format: "csv"',
    `    batch_size: ${c.localDir.batchSize}`,
    '    sftp:',
    `      host: ${q(c.sftp.host)}`,
    `      port: ${c.sftp.port}`,
    `      username: ${q(c.sftp.username)}`,
    c.sftp.authMethod === 'password' ? '      password: "${SFTP_PASSWORD:-CHANGE_ME}"' : '      password: ""',
    `      private_key_path: ${q(c.sftp.authMethod === 'private_key' ? c.sftp.privateKeyPath : '')}`,
    `      known_hosts_path: ${q(c.sftp.knownHostsPath)}`,
    `      remote_path: ${q(c.sftp.remotePath)}`,
    `      timeout_seconds: ${c.sftp.timeoutSeconds}`,
    `      max_retries: ${c.sftp.maxRetries}`,
    '      base_backoff_ms: 500',
    '    target:',
    '      table: "real_estate_assets"',
    '      quarantine_table: "quarantine_rows"',
    '      conflict_columns: ["asset_code"]',
    '',
    '  - id: "infra_http_works"',
    '    enabled: true',
    `    schedule: ${q(c.httpGet.schedule)}`,
    '    connector: "http_get"',
    '    format: "json"',
    '    batch_size: 250',
    '    http_get:',
    `      url: ${q(c.httpGet.url)}`,
    '      bearer_token: "${INFRA_HTTP_BEARER_TOKEN:-}"',
    `      timeout_seconds: ${c.httpGet.timeoutSeconds}`,
    `      max_retries: ${c.httpGet.maxRetries}`,
    '      base_backoff_ms: 400',
    `      use_conditional_headers: ${c.httpGet.useConditionalHeaders}`,
    '    target:',
    '      table: "infrastructure_works"',
    '      quarantine_table: "quarantine_rows"',
    '      conflict_columns: ["work_code"]',
    '',
    '  - id: "public_csv_feed"',
    '    enabled: true',
    `    schedule: ${q(c.localDir.schedule)}`,
    '    connector: "local_dir"',
    '    format: "csv"',
    `    batch_size: ${c.localDir.batchSize}`,
    '    local_dir:',
    `      directory: ${q(c.localDir.directory)}`,
    `      file_pattern: ${q(c.localDir.filePattern)}`,
    '    target:',
    '      table: "real_estate_assets"',
    '      quarantine_table: "quarantine_rows"',
    '      conflict_columns: ["asset_code"]',
  ].join('\n');
}

const lastExecutionsByTenant = new Map<string, DemoExecution[]>();

export class TenantDataStore {
  private rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = rootDir;
  }

  private readFixture(relPath: string): string {
    const abs = path.resolve(this.rootDir, relPath);
    if (!abs.startsWith(this.rootDir + path.sep) || !fs.existsSync(abs)) return '';
    return fs.readFileSync(abs, 'utf8');
  }

  public ensureTenantSeeded(tenantId: string): void {
    const db = getConsoleDb();
    const now = new Date().toISOString();

    const connRow = db.prepare('SELECT tenant_id FROM tenant_connections WHERE tenant_id = ?').get(tenantId);
    if (!connRow) {
      const seeded = this.encryptConnectionsConfig(createDefaultConnections(tenantId), null);
      db.prepare('INSERT INTO tenant_connections (tenant_id, config_json, updated_at) VALUES (?, ?, ?)').run(
        tenantId,
        JSON.stringify(seeded),
        now,
      );
    }

    const fileCnt = db
      .prepare('SELECT COUNT(*) AS cnt FROM tenant_virtual_files WHERE tenant_id = ?')
      .get(tenantId) as { cnt: number };
    if (Number(fileCnt.cnt) === 0) {
      const dirtyCsv = this.readFixture('tests/fixtures/sample_real_estate_dirty.csv');
      const cleanCsv = this.readFixture('tests/fixtures/sample_real_estate.csv');
      const infraJson = this.readFixture('tests/fixtures/sample_infra_works.json');
      const ins = db.prepare(
        `INSERT INTO tenant_virtual_files
          (id, tenant_id, source_id, connector, remote_path, filename, format, content, size_bytes, updated_at, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      ins.run(
        'sftp-listings-latest',
        tenantId,
        're_sftp_listings',
        'sftp',
        '/upload/listings_latest.csv',
        'listings_latest.csv',
        'csv',
        dirtyCsv,
        Buffer.byteLength(dirtyCsv, 'utf8'),
        now,
        1,
      );
      ins.run(
        'sftp-listings-clean',
        tenantId,
        're_sftp_listings',
        'sftp',
        '/upload/listings_clean.csv',
        'listings_clean.csv',
        'csv',
        cleanCsv,
        Buffer.byteLength(cleanCsv, 'utf8'),
        now,
        0,
      );
      ins.run(
        'http-infra-works',
        tenantId,
        'infra_http_works',
        'http_get',
        '/api/v1/works',
        'works.json',
        'json',
        infraJson,
        Buffer.byteLength(infraJson, 'utf8'),
        now,
        1,
      );
      ins.run(
        'local-real-estate-dirty',
        tenantId,
        'public_csv_feed',
        'local_dir',
        './tests/fixtures/sample_real_estate_dirty.csv',
        'sample_real_estate_dirty.csv',
        'csv',
        dirtyCsv,
        Buffer.byteLength(dirtyCsv, 'utf8'),
        now,
        1,
      );
    }
  }

  private mergeWithDefaults(tenantId: string, partial: Partial<ConnectionsConfigState>): ConnectionsConfigState {
    const def = createDefaultConnections(tenantId);
    return {
      postgres: { ...def.postgres, ...(partial.postgres ?? {}) },
      rustfs: { ...def.rustfs, ...(partial.rustfs ?? {}) },
      sftp: { ...def.sftp, ...(partial.sftp ?? {}) },
      httpGet: { ...def.httpGet, ...(partial.httpGet ?? {}) },
      localDir: { ...def.localDir, ...(partial.localDir ?? {}) },
      sqlQuery: { ...def.sqlQuery, ...(partial.sqlQuery ?? {}) },
      s3Bucket: { ...def.s3Bucket, ...(partial.s3Bucket ?? {}) },
      ftp: { ...def.ftp, ...(partial.ftp ?? {}) },
      webhookPush: { ...def.webhookPush, ...(partial.webhookPush ?? {}) },
      observability: { ...def.observability, ...(partial.observability ?? {}) },
    };
  }

  private decryptConnectionsConfig(raw: ConnectionsConfigState): ConnectionsConfigState {
    const safeDecrypt = (val: string): string => {
      try {
        return decryptSecret(val);
      } catch {
        return '';
      }
    };
    return {
      ...raw,
      postgres: { ...raw.postgres, password: safeDecrypt(raw.postgres.password) },
      rustfs: { ...raw.rustfs, secretKey: safeDecrypt(raw.rustfs.secretKey) },
      sftp: { ...raw.sftp, password: safeDecrypt(raw.sftp.password) },
      httpGet: { ...raw.httpGet, bearerToken: safeDecrypt(raw.httpGet.bearerToken) },
      sqlQuery: { ...raw.sqlQuery, password: safeDecrypt(raw.sqlQuery.password) },
      s3Bucket: { ...raw.s3Bucket, secretKey: safeDecrypt(raw.s3Bucket.secretKey) },
      ftp: { ...raw.ftp, password: safeDecrypt(raw.ftp.password) },
      webhookPush: { ...raw.webhookPush, signingSecret: safeDecrypt(raw.webhookPush.signingSecret) },
    };
  }

  private encryptConnectionsConfig(
    incoming: ConnectionsConfigState,
    existingRaw: ConnectionsConfigState | null,
  ): ConnectionsConfigState {
    return {
      ...incoming,
      postgres: {
        ...incoming.postgres,
        password: existingRaw
          ? resolveSecretUpdate(incoming.postgres.password, existingRaw.postgres.password)
          : encryptSecret(incoming.postgres.password || ''),
      },
      rustfs: {
        ...incoming.rustfs,
        secretKey: existingRaw
          ? resolveSecretUpdate(incoming.rustfs.secretKey, existingRaw.rustfs.secretKey)
          : encryptSecret(incoming.rustfs.secretKey || ''),
      },
      sftp: {
        ...incoming.sftp,
        password: existingRaw
          ? resolveSecretUpdate(incoming.sftp.password, existingRaw.sftp.password)
          : encryptSecret(incoming.sftp.password || ''),
      },
      httpGet: {
        ...incoming.httpGet,
        bearerToken: existingRaw
          ? resolveSecretUpdate(incoming.httpGet.bearerToken, existingRaw.httpGet.bearerToken)
          : encryptSecret(incoming.httpGet.bearerToken || ''),
      },
      sqlQuery: {
        ...incoming.sqlQuery,
        password: existingRaw
          ? resolveSecretUpdate(incoming.sqlQuery.password, existingRaw.sqlQuery?.password ?? '')
          : encryptSecret(incoming.sqlQuery.password || ''),
      },
      s3Bucket: {
        ...incoming.s3Bucket,
        secretKey: existingRaw
          ? resolveSecretUpdate(incoming.s3Bucket.secretKey, existingRaw.s3Bucket?.secretKey ?? '')
          : encryptSecret(incoming.s3Bucket.secretKey || ''),
      },
      ftp: {
        ...incoming.ftp,
        password: existingRaw
          ? resolveSecretUpdate(incoming.ftp.password, existingRaw.ftp?.password ?? '')
          : encryptSecret(incoming.ftp.password || ''),
      },
      webhookPush: {
        ...incoming.webhookPush,
        signingSecret: existingRaw
          ? resolveSecretUpdate(incoming.webhookPush.signingSecret, existingRaw.webhookPush?.signingSecret ?? '')
          : encryptSecret(incoming.webhookPush.signingSecret || ''),
      },
    };
  }

  private getRawConnections(tenantId: string): { config: ConnectionsConfigState; updatedAt: string } {
    this.ensureTenantSeeded(tenantId);
    const db = getConsoleDb();
    const row = db
      .prepare('SELECT config_json, updated_at FROM tenant_connections WHERE tenant_id = ?')
      .get(tenantId) as { config_json: string; updated_at: string };
    return {
      config: this.mergeWithDefaults(tenantId, JSON.parse(row.config_json) as Partial<ConnectionsConfigState>),
      updatedAt: row.updated_at,
    };
  }

  public getConnections(tenantId: string): { config: ConnectionsConfigState; updatedAt: string } {
    const raw = this.getRawConnections(tenantId);
    return {
      config: this.decryptConnectionsConfig(raw.config),
      updatedAt: raw.updatedAt,
    };
  }

  public getConnectionsMasked(tenantId: string): { config: ConnectionsConfigState; updatedAt: string } {
    const raw = this.getRawConnections(tenantId);
    return {
      config: {
        ...raw.config,
        postgres: { ...raw.config.postgres, password: maskSecretForUi(raw.config.postgres.password) },
        rustfs: { ...raw.config.rustfs, secretKey: maskSecretForUi(raw.config.rustfs.secretKey) },
        sftp: { ...raw.config.sftp, password: maskSecretForUi(raw.config.sftp.password) },
        httpGet: { ...raw.config.httpGet, bearerToken: maskSecretForUi(raw.config.httpGet.bearerToken) },
        sqlQuery: { ...raw.config.sqlQuery, password: maskSecretForUi(raw.config.sqlQuery.password) },
        s3Bucket: { ...raw.config.s3Bucket, secretKey: maskSecretForUi(raw.config.s3Bucket.secretKey) },
        ftp: { ...raw.config.ftp, password: maskSecretForUi(raw.config.ftp.password) },
        webhookPush: { ...raw.config.webhookPush, signingSecret: maskSecretForUi(raw.config.webhookPush.signingSecret) },
      },
      updatedAt: raw.updatedAt,
    };
  }

  public saveConnections(tenantId: string, config: ConnectionsConfigState): { config: ConnectionsConfigState; updatedAt: string } {
    this.ensureTenantSeeded(tenantId);
    const db = getConsoleDb();
    const existingRow = db
      .prepare('SELECT config_json FROM tenant_connections WHERE tenant_id = ?')
      .get(tenantId) as { config_json: string } | undefined;
    const existingRaw = existingRow ? (JSON.parse(existingRow.config_json) as ConnectionsConfigState) : null;
    const encrypted = this.encryptConnectionsConfig(config, existingRaw);

    const now = new Date().toISOString();
    db.prepare('INSERT OR REPLACE INTO tenant_connections (tenant_id, config_json, updated_at) VALUES (?, ?, ?)').run(
      tenantId,
      JSON.stringify(encrypted),
      now,
    );
    // Sync active SFTP virtual file if path matches
    const match = db
      .prepare('SELECT id FROM tenant_virtual_files WHERE tenant_id = ? AND source_id = ? AND remote_path = ?')
      .get(tenantId, 're_sftp_listings', config.sftp.remotePath) as { id: string } | undefined;
    if (match) {
      db.prepare('UPDATE tenant_virtual_files SET active = CASE WHEN id = ? THEN 1 ELSE 0 END WHERE tenant_id = ? AND source_id = ?').run(
        match.id,
        tenantId,
        're_sftp_listings',
      );
    }
    return this.getConnectionsMasked(tenantId);
  }

  // ---------------------------------------------------------------------------
  // Config-Driven Collector Sources CRUD
  // ---------------------------------------------------------------------------
  private mapSourceRow(r: Record<string, unknown>): CollectorSourceRecord {
    const rawFmt = String(r.format ?? 'csv') as SourceFormat;
    const format: SourceFormat = ALL_SOURCE_FORMATS.includes(rawFmt) ? rawFmt : 'csv';
    return {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      name: String(r.name),
      description: String(r.description ?? ''),
      connector: String(r.connector) as ConnectorType,
      format,
      schedule: String(r.schedule),
      endpointOrPath: String(r.endpoint_or_path ?? ''),
      targetTable: String(r.target_table || 'real_estate_assets'),
      conflictKey: String(r.conflict_key),
      batchSize: Number(r.batch_size),
      enabled: Number(r.enabled) === 1,
      httpEtag: r.http_etag ? String(r.http_etag) : null,
      httpLastModified: r.http_last_modified ? String(r.http_last_modified) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  public updateSourceHttpCache(
    tenantId: string,
    sourceId: string,
    etag: string | null,
    lastModified: string | null,
  ): void {
    const db = getConsoleDb();
    db.prepare(
      'UPDATE collector_sources SET http_etag = ?, http_last_modified = ?, updated_at = ? WHERE tenant_id = ? AND id = ?',
    ).run(etag, lastModified, new Date().toISOString(), tenantId, sourceId);
  }

  public listSources(tenantId: string): CollectorSourceRecord[] {
    this.ensureTenantSeeded(tenantId);
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT * FROM collector_sources WHERE tenant_id = ? ORDER BY created_at ASC, id ASC')
      .all(tenantId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapSourceRow(r));
  }

  public getSource(tenantId: string, sourceId: string): CollectorSourceRecord | null {
    this.ensureTenantSeeded(tenantId);
    const db = getConsoleDb();
    const row = db
      .prepare('SELECT * FROM collector_sources WHERE tenant_id = ? AND id = ?')
      .get(tenantId, sourceId) as Record<string, unknown> | undefined;
    return row ? this.mapSourceRow(row) : null;
  }

  private buildSamplePayloadForSource(
    targetTable: TargetTableType,
    format: SourceFormat,
    sourceId: string,
    schemaFields?: Array<{ name: string; type: string; enumValues?: string[] }>,
  ): string {
    const codePrefix = sourceId.replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase() || 'SRC';
    const today = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();

    let rows: Array<Record<string, unknown>>;
    if (targetTable === 'infrastructure_works') {
      rows = [
        {
          codice_cantiere: `${codePrefix}-W01`,
          impresa: 'Impresa Costruzioni Nord S.p.A.',
          categoria: 'VIABILITA',
          avanzamento_pct: 64.5,
          importo_eur: 1450000,
          data_report: nowIso,
        },
        {
          codice_cantiere: `${codePrefix}-W02`,
          impresa: 'Consorzio Reti Idriche',
          categoria: 'IDRICO',
          avanzamento_pct: 120.0,
          importo_eur: 620000,
          data_report: nowIso,
        },
      ];
    } else if (targetTable === 'real_estate_assets') {
      rows = [
        {
          codice_immobile: `${codePrefix}-001`,
          codice_comune: 'F205',
          zona_omi: 'B1',
          tipologia: 'RESIDENZIALE',
          superficie_mq: 92.5,
          prezzo_eur: 415000,
          data_rilevazione: today,
        },
        {
          codice_immobile: `${codePrefix}-002`,
          codice_comune: 'H501',
          zona_omi: 'C2',
          tipologia: 'COMMERCIALE',
          superficie_mq: -15,
          prezzo_eur: 290000,
          data_rilevazione: today,
        },
      ];
    } else if (schemaFields && schemaFields.length > 0) {
      rows = [1, 2].map((idx) => {
        const rec: Record<string, unknown> = {};
        for (const f of schemaFields) {
          if (f.enumValues && f.enumValues.length > 0) {
            rec[f.name] = f.enumValues[(idx - 1) % f.enumValues.length];
          } else if (f.type === 'integer') {
            rec[f.name] = idx * 10;
          } else if (f.type === 'decimal') {
            rec[f.name] = idx * 125.5;
          } else if (f.type === 'boolean') {
            rec[f.name] = idx === 1;
          } else if (f.type === 'date') {
            rec[f.name] = today;
          } else if (f.type === 'timestamp') {
            rec[f.name] = nowIso;
          } else {
            rec[f.name] = `${codePrefix}-${String(idx).padStart(3, '0')}`;
          }
        }
        return rec;
      });
    } else {
      rows = [
        { id: `${codePrefix}-001`, name: 'Record Alpha', amount: 1200.5, created_date: today },
        { id: `${codePrefix}-002`, name: 'Record Beta', amount: 890.0, created_date: today },
      ];
    }

    const headers = Object.keys(rows[0]);
    const csvLines = [headers.join(','), ...rows.map((r) => headers.map((h) => String(r[h])).join(','))];

    if (format === 'json') return JSON.stringify(rows, null, 2);
    if (format === 'jsonl') return rows.map((r) => JSON.stringify(r)).join('\n');
    if (format === 'xml') {
      return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<records>',
        ...rows.map(
          (r) =>
            `  <record>${headers.map((h) => `<${h}>${String(r[h])}</${h}>`).join('')}</record>`,
        ),
        '</records>',
      ].join('\n');
    }
    if (format === 'txt') {
      return [headers.join('|'), ...rows.map((r) => headers.map((h) => String(r[h])).join('|'))].join('\n');
    }
    if (format === 'xlsx') {
      return `base64:${buildXlsxBuffer(rows, 'Data').toString('base64')}`;
    }
    if (format === 'pdf') {
      return `base64:${buildSimplePdfBuffer(csvLines).toString('base64')}`;
    }
    if (format === 'zip') {
      const zipBuf = buildZipBuffer([
        { name: `${sourceId}_part1.csv`, content: csvLines.slice(0, 2).join('\n') },
        { name: `${sourceId}_part2.csv`, content: [csvLines[0], csvLines[2]].join('\n') },
      ]);
      return `base64:${zipBuf.toString('base64')}`;
    }
    return csvLines.join('\n');
  }

  public createSource(
    tenantId: string,
    input: {
      id: string;
      name: string;
      description?: string;
      connector: ConnectorType;
      format: SourceFormat;
      schedule: string;
      endpointOrPath: string;
      targetTable: TargetTableType;
      conflictKey?: string;
      batchSize?: number;
      enabled?: boolean;
      initialPayload?: string;
      schemaFields?: Array<{ name: string; type: string; enumValues?: string[] }>;
    },
  ): CollectorSourceRecord {
    this.ensureTenantSeeded(tenantId);
    const db = getConsoleDb();
    const now = new Date().toISOString();
    const conflictKey =
      input.conflictKey?.trim() ||
      (input.targetTable === 'infrastructure_works'
        ? 'work_code'
        : input.targetTable === 'real_estate_assets'
          ? 'asset_code'
          : 'id');
    const batchSize = Math.max(10, Math.min(50000, Number(input.batchSize || 500)));
    const enabled = input.enabled !== false ? 1 : 0;

    db.prepare(
      `INSERT INTO collector_sources
        (id, tenant_id, name, description, connector, format, schedule, endpoint_or_path, target_table, conflict_key, batch_size, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.id,
      tenantId,
      input.name.trim(),
      (input.description ?? '').trim(),
      input.connector,
      input.format,
      input.schedule.trim() || '0 */6 * * *',
      input.endpointOrPath.trim(),
      input.targetTable,
      conflictKey,
      batchSize,
      enabled,
      now,
      now,
    );

    const payload =
      input.initialPayload && input.initialPayload.trim().length > 0
        ? input.initialPayload
        : this.buildSamplePayloadForSource(input.targetTable, input.format, input.id, input.schemaFields);
    const filename = `${input.id}_latest.${input.format}`;
    this.upsertVirtualFile(tenantId, input.id, filename, payload);

    return this.getSource(tenantId, input.id)!;
  }

  public updateSource(
    tenantId: string,
    sourceId: string,
    updates: {
      name?: string;
      description?: string;
      connector?: ConnectorType;
      format?: SourceFormat;
      schedule?: string;
      endpointOrPath?: string;
      targetTable?: TargetTableType;
      conflictKey?: string;
      batchSize?: number;
      enabled?: boolean;
    },
  ): CollectorSourceRecord | null {
    const existing = this.getSource(tenantId, sourceId);
    if (!existing) return null;
    const db = getConsoleDb();
    const nextTable = updates.targetTable ?? existing.targetTable;
    const nextConflict =
      updates.conflictKey?.trim() ||
      (nextTable !== existing.targetTable
        ? nextTable === 'infrastructure_works'
          ? 'work_code'
          : nextTable === 'real_estate_assets'
            ? 'asset_code'
            : 'id'
        : existing.conflictKey);
    const nextConnector = updates.connector ?? existing.connector;
    const nextFormat = updates.format ?? existing.format;
    const nextBatch =
      updates.batchSize !== undefined ? Math.max(10, Math.min(50000, Number(updates.batchSize))) : existing.batchSize;
    const nextEnabled = typeof updates.enabled === 'boolean' ? (updates.enabled ? 1 : 0) : existing.enabled ? 1 : 0;
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE collector_sources
       SET name = ?, description = ?, connector = ?, format = ?, schedule = ?, endpoint_or_path = ?,
           target_table = ?, conflict_key = ?, batch_size = ?, enabled = ?, updated_at = ?
       WHERE tenant_id = ? AND id = ?`,
    ).run(
      updates.name?.trim() || existing.name,
      updates.description !== undefined ? updates.description.trim() : existing.description,
      nextConnector,
      nextFormat,
      updates.schedule?.trim() || existing.schedule,
      updates.endpointOrPath !== undefined ? updates.endpointOrPath.trim() : existing.endpointOrPath,
      nextTable,
      nextConflict,
      nextBatch,
      nextEnabled,
      now,
      tenantId,
      sourceId,
    );

    return this.getSource(tenantId, sourceId);
  }

  public deleteSource(tenantId: string, sourceId: string): boolean {
    const db = getConsoleDb();
    db.prepare('DELETE FROM tenant_virtual_files WHERE tenant_id = ? AND source_id = ?').run(tenantId, sourceId);
    db.prepare('DELETE FROM collector_locks WHERE tenant_id = ? AND source_id = ?').run(tenantId, sourceId);
    db.prepare('DELETE FROM source_mappings WHERE tenant_id = ? AND source_id = ?').run(tenantId, sourceId);
    const res = db.prepare('DELETE FROM collector_sources WHERE tenant_id = ? AND id = ?').run(tenantId, sourceId);
    return Number(res.changes) > 0;
  }

  public listVirtualFiles(tenantId: string): VirtualFile[] {
    this.ensureTenantSeeded(tenantId);
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT * FROM tenant_virtual_files WHERE tenant_id = ? ORDER BY source_id, id')
      .all(tenantId) as Array<Record<string, unknown>>;
    return rows.map((r) => {
      const rawFmt = String(r.format ?? 'csv') as SourceFormat;
      const format: SourceFormat = ALL_SOURCE_FORMATS.includes(rawFmt)
        ? rawFmt
        : inferFormatFromFilename(String(r.filename), 'csv');
      return {
        id: String(r.id),
        sourceId: String(r.source_id),
        connector: String(r.connector) as ConnectorType,
        remotePath: String(r.remote_path),
        filename: String(r.filename),
        format,
        content: String(r.content),
        sizeBytes: Number(r.size_bytes),
        updatedAt: String(r.updated_at),
        active: Number(r.active) === 1,
      };
    });
  }

  public selectVirtualFile(tenantId: string, sourceId: string, fileId: string): boolean {
    this.ensureTenantSeeded(tenantId);
    const db = getConsoleDb();
    const target = db
      .prepare('SELECT remote_path FROM tenant_virtual_files WHERE tenant_id = ? AND source_id = ? AND id = ?')
      .get(tenantId, sourceId, fileId) as { remote_path: string } | undefined;
    if (!target) return false;
    db.prepare('UPDATE tenant_virtual_files SET active = CASE WHEN id = ? THEN 1 ELSE 0 END WHERE tenant_id = ? AND source_id = ?').run(
      fileId,
      tenantId,
      sourceId,
    );
    if (sourceId === 're_sftp_listings') {
      const { config } = this.getConnections(tenantId);
      config.sftp.remotePath = target.remote_path;
      this.saveConnections(tenantId, config);
    }
    return true;
  }

  public upsertVirtualFile(
    tenantId: string,
    sourceId: string,
    filename: string,
    content: string,
    fileId?: string,
  ): void {
    this.ensureTenantSeeded(tenantId);
    const db = getConsoleDb();
    const { config } = this.getConnections(tenantId);
    const sourceRec = this.getSource(tenantId, sourceId);
    const connector: ConnectorType =
      sourceRec?.connector ??
      (sourceId === 're_sftp_listings' ? 'sftp' : sourceId === 'infra_http_works' ? 'http_get' : 'local_dir');
    const format: SourceFormat = inferFormatFromFilename(filename, sourceRec?.format ?? 'csv');
    const remotePath =
      connector === 'sftp' || connector === 'ftp'
        ? `/upload/${filename}`
        : connector === 'http_get' || connector === 'webhook_push'
          ? sourceRec?.endpointOrPath || `/api/v1/ingest/${sourceId}`
          : connector === 's3_bucket'
            ? `s3://${config.s3Bucket.bucket}/${config.s3Bucket.prefix}${filename}`
            : connector === 'sql_query'
              ? `sql://${config.sqlQuery.host}/${config.sqlQuery.database}/${filename}`
              : `${config.localDir.directory}/${filename}`;
    const now = new Date().toISOString();
    const sizeBytes = content.startsWith('base64:')
      ? Buffer.from(content.slice(7), 'base64').length
      : Buffer.byteLength(content, 'utf8');

    const existing = db
      .prepare('SELECT id FROM tenant_virtual_files WHERE tenant_id = ? AND source_id = ? AND (id = ? OR filename = ?)')
      .get(tenantId, sourceId, fileId ?? '', filename) as { id: string } | undefined;

    const activeId = existing?.id ?? `${connector}-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(
      `INSERT OR REPLACE INTO tenant_virtual_files
        (id, tenant_id, source_id, connector, remote_path, filename, format, content, size_bytes, updated_at, active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    ).run(activeId, tenantId, sourceId, connector, remotePath, filename, format, content, sizeBytes, now);

    db.prepare('UPDATE tenant_virtual_files SET active = CASE WHEN id = ? THEN 1 ELSE 0 END WHERE tenant_id = ? AND source_id = ?').run(
      activeId,
      tenantId,
      sourceId,
    );

    if (sourceId === 're_sftp_listings') {
      config.sftp.remotePath = remotePath;
      this.saveConnections(tenantId, config);
    } else if (sourceId === 'public_csv_feed') {
      config.localDir.filePattern = filename;
      this.saveConnections(tenantId, config);
    }
  }

  public setSimulatedLock(tenantId: string, sourceId: string, acquire: boolean): void {
    this.ensureTenantSeeded(tenantId);
    const db = getConsoleDb();
    const { config } = this.getConnections(tenantId);
    const now = new Date();
    if (acquire) {
      db.prepare(
        `INSERT OR REPLACE INTO collector_locks (tenant_id, source_id, locked_by, acquired_at, expires_at, active)
         VALUES (?, ?, ?, ?, ?, 1)`,
      ).run(
        tenantId,
        sourceId,
        'external-worker-simulated:pid-9412',
        now.toISOString(),
        new Date(now.getTime() + config.postgres.lockTtlSeconds * 1000).toISOString(),
      );
    } else {
      db.prepare('UPDATE collector_locks SET active = 0 WHERE tenant_id = ? AND source_id = ?').run(tenantId, sourceId);
    }
  }

  public listRuns(tenantId: string): DemoRunRow[] {
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT * FROM collector_runs WHERE tenant_id = ? ORDER BY started_at DESC LIMIT 200')
      .all(tenantId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      run_id: String(r.run_id),
      source_id: String(r.source_id),
      payload_sha256: String(r.payload_sha256),
      started_at: String(r.started_at),
      finished_at: String(r.finished_at),
      status: String(r.status) as DemoRunRow['status'],
      rows_read: Number(r.rows_read),
      rows_valid: Number(r.rows_valid),
      rows_quarantined: Number(r.rows_quarantined),
      error_summary: r.error_summary ? String(r.error_summary) : null,
    }));
  }

  public listLocks(tenantId: string): DemoLockRow[] {
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT * FROM collector_locks WHERE tenant_id = ? ORDER BY source_id ASC')
      .all(tenantId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      source_id: String(r.source_id),
      locked_by: String(r.locked_by),
      acquired_at: String(r.acquired_at),
      expires_at: String(r.expires_at),
      active: Number(r.active) === 1,
    }));
  }

  private mapQuarantineRow(r: Record<string, unknown>): DemoQuarantineEntry {
    const rawStatus = String(r.resolution_status ?? 'OPEN').toUpperCase();
    const resolution_status: QuarantineResolutionStatus =
      rawStatus === 'RESOLVED' || rawStatus === 'IGNORED' ? rawStatus : 'OPEN';
    return {
      id: Number(r.id),
      run_id: String(r.run_id),
      source_id: String(r.source_id),
      row_index: Number(r.row_index),
      error_code: String(r.error_code),
      error_detail: String(r.error_detail),
      raw_record: JSON.parse(String(r.raw_record_json)),
      created_at: String(r.created_at),
      resolution_status,
      resolution_note: r.resolution_note ? String(r.resolution_note) : null,
      resolved_by: r.resolved_by ? String(r.resolved_by) : null,
      resolved_at: r.resolved_at ? String(r.resolved_at) : null,
    };
  }

  public listQuarantineRows(tenantId: string): DemoQuarantineEntry[] {
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT * FROM quarantine_rows WHERE tenant_id = ? ORDER BY id DESC LIMIT 400')
      .all(tenantId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapQuarantineRow(r));
  }

  public getQuarantineRow(tenantId: string, id: number): DemoQuarantineEntry | null {
    const db = getConsoleDb();
    const row = db
      .prepare('SELECT * FROM quarantine_rows WHERE tenant_id = ? AND id = ?')
      .get(tenantId, id) as Record<string, unknown> | undefined;
    return row ? this.mapQuarantineRow(row) : null;
  }

  public markQuarantineResolved(
    tenantId: string,
    id: number,
    resolvedBy: string,
    note: string,
    updatedRawRecord: Record<string, unknown>,
  ): DemoQuarantineEntry | null {
    const db = getConsoleDb();
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE quarantine_rows
       SET resolution_status = 'RESOLVED', resolution_note = ?, resolved_by = ?, resolved_at = ?, raw_record_json = ?
       WHERE tenant_id = ? AND id = ?`,
    ).run(note || 'Rettificato e riprocessato nella tabella target', resolvedBy, now, JSON.stringify(updatedRawRecord), tenantId, id);
    return this.getQuarantineRow(tenantId, id);
  }

  public ignoreQuarantineRow(tenantId: string, id: number, resolvedBy: string, note: string): DemoQuarantineEntry | null {
    const db = getConsoleDb();
    const now = new Date().toISOString();
    const res = db.prepare(
      `UPDATE quarantine_rows
       SET resolution_status = 'IGNORED', resolution_note = ?, resolved_by = ?, resolved_at = ?
       WHERE tenant_id = ? AND id = ?`,
    ).run(note || 'Archiviato come anomalia ignorata', resolvedBy, now, tenantId, id);
    if (Number(res.changes) === 0) return null;
    return this.getQuarantineRow(tenantId, id);
  }

  public queryQuarantineRows(
    tenantId: string,
    opts: {
      page?: number;
      pageSize?: number;
      status?: string;
      search?: string;
      sourceId?: string;
    } = {},
  ): {
    items: DemoQuarantineEntry[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    counts: { OPEN: number; RESOLVED: number; IGNORED: number; ALL: number };
  } {
    const db = getConsoleDb();

    const countRows = db
      .prepare(
        `SELECT COALESCE(UPPER(resolution_status), 'OPEN') AS st, COUNT(*) AS cnt
         FROM quarantine_rows
         WHERE tenant_id = ?
         GROUP BY COALESCE(UPPER(resolution_status), 'OPEN')`,
      )
      .all(tenantId) as Array<{ st: string; cnt: number }>;

    const counts = { OPEN: 0, RESOLVED: 0, IGNORED: 0, ALL: 0 };
    for (const r of countRows) {
      const c = Number(r.cnt);
      counts.ALL += c;
      if (r.st === 'OPEN') counts.OPEN = c;
      else if (r.st === 'RESOLVED') counts.RESOLVED = c;
      else if (r.st === 'IGNORED') counts.IGNORED = c;
    }

    const whereParts: string[] = ['tenant_id = ?'];
    const params: Array<string | number> = [tenantId];

    const status = (opts.status ?? '').trim().toUpperCase();
    if (status === 'OPEN' || status === 'RESOLVED' || status === 'IGNORED') {
      whereParts.push("COALESCE(UPPER(resolution_status), 'OPEN') = ?");
      params.push(status);
    }

    const sourceId = (opts.sourceId ?? '').trim();
    if (sourceId && sourceId !== 'ALL') {
      whereParts.push('source_id = ?');
      params.push(sourceId);
    }

    const search = (opts.search ?? '').trim().toLowerCase();
    if (search) {
      const like = `%${search}%`;
      whereParts.push(
        '(LOWER(source_id) LIKE ? OR LOWER(error_code) LIKE ? OR LOWER(error_detail) LIKE ? OR LOWER(raw_record_json) LIKE ?)',
      );
      params.push(like, like, like, like);
    }

    const whereClause = whereParts.join(' AND ');
    const filteredCount = db
      .prepare(`SELECT COUNT(*) AS cnt FROM quarantine_rows WHERE ${whereClause}`)
      .get(...params) as { cnt: number };
    const total = Number(filteredCount.cnt);

    const safePageSize = Math.max(1, Math.min(200, Number.isInteger(Number(opts.pageSize)) ? Number(opts.pageSize) : 10));
    const totalPages = Math.max(1, Math.ceil(total / safePageSize));
    const requestedPage = Number.isInteger(Number(opts.page)) && Number(opts.page) >= 1 ? Number(opts.page) : 1;
    const safePage = Math.min(requestedPage, totalPages);
    const offset = (safePage - 1) * safePageSize;

    const rows = db
      .prepare(
        `SELECT * FROM quarantine_rows
         WHERE ${whereClause}
         ORDER BY id DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, safePageSize, offset) as Array<Record<string, unknown>>;

    return {
      items: rows.map((r) => this.mapQuarantineRow(r)),
      total,
      page: safePage,
      pageSize: safePageSize,
      totalPages,
      counts,
    };
  }

  public bulkIgnoreQuarantineRows(tenantId: string, ids: number[], resolvedBy: string, note: string): number {
    const cleanIds = Array.from(new Set(ids.filter((n) => Number.isInteger(n) && n > 0))).slice(0, 500);
    if (cleanIds.length === 0) return 0;
    const db = getConsoleDb();
    const now = new Date().toISOString();
    const placeholders = cleanIds.map(() => '?').join(', ');
    const res = db
      .prepare(
        `UPDATE quarantine_rows
         SET resolution_status = 'IGNORED', resolution_note = ?, resolved_by = ?, resolved_at = ?
         WHERE tenant_id = ? AND COALESCE(UPPER(resolution_status), 'OPEN') = 'OPEN' AND id IN (${placeholders})`,
      )
      .run(note || 'Archiviato in blocco come anomalia ignorata', resolvedBy, now, tenantId, ...cleanIds);
    return Number(res.changes);
  }

  public getDashboardSummary(tenantId: string) {
    this.ensureTenantSeeded(tenantId);
    const sources = this.listSources(tenantId);
    const runs = this.listRuns(tenantId);
    const locks = this.listLocks(tenantId);
    const quarantine = this.listQuarantineRows(tenantId);
    const rustfsObjects = this.listRustFSObjects(tenantId);

    const openQuarantine = quarantine.filter((q) => q.resolution_status === 'OPEN').length;
    const resolvedQuarantine = quarantine.filter((q) => q.resolution_status === 'RESOLVED').length;
    const ignoredQuarantine = quarantine.filter((q) => q.resolution_status === 'IGNORED').length;

    const statusCounts = {
      SUCCESS: runs.filter((r) => r.status === 'SUCCESS').length,
      PARTIAL: runs.filter((r) => r.status === 'PARTIAL').length,
      SKIPPED: runs.filter((r) => r.status === 'SKIPPED').length,
      FAILED: runs.filter((r) => r.status === 'FAILED').length,
    };

    const nonSkippedRuns = statusCounts.SUCCESS + statusCounts.PARTIAL + statusCounts.FAILED;
    const successRatePct =
      nonSkippedRuns > 0
        ? Math.round(((statusCounts.SUCCESS + statusCounts.PARTIAL * 0.5) / nonSkippedRuns) * 1000) / 10
        : 100;

    const totalRowsRead = runs.reduce((acc, r) => acc + r.rows_read, 0);
    const totalRowsValid = runs.reduce((acc, r) => acc + r.rows_valid, 0);
    const dataQualityPct = totalRowsRead > 0 ? Math.round((totalRowsValid / totalRowsRead) * 1000) / 10 : 100;

    const lockMap = new Map(locks.map((l) => [l.source_id, l]));
    const sourceHealth = sources.map((src) => {
      const srcRuns = runs.filter((r) => r.source_id === src.id);
      const lastRun = srcRuns[0] ?? null;
      const openQ = quarantine.filter((q) => q.source_id === src.id && q.resolution_status === 'OPEN').length;
      const lock = lockMap.get(src.id);
      const isLocked = Boolean(lock && lock.active && new Date(lock.expires_at).getTime() > Date.now());
      return {
        id: src.id,
        name: src.name,
        connector: src.connector,
        format: src.format,
        schedule: src.schedule,
        targetTable: src.targetTable,
        enabled: src.enabled,
        isLocked,
        totalRuns: srcRuns.length,
        openQuarantine: openQ,
        lastRunStatus: lastRun?.status ?? 'NEVER',
        lastRunAt: lastRun?.finished_at ?? null,
        lastRowsValid: lastRun?.rows_valid ?? 0,
        lastRowsQuarantined: lastRun?.rows_quarantined ?? 0,
      };
    });

    const recentRunsChart = runs
      .slice(0, 12)
      .reverse()
      .map((r) => ({
        runId: r.run_id,
        sourceId: r.source_id,
        status: r.status,
        rowsValid: r.rows_valid,
        rowsQuarantined: r.rows_quarantined,
        finishedAt: r.finished_at,
      }));

    const db = getConsoleDb();
    const dsRowsRow = db
      .prepare('SELECT COUNT(*) AS cnt, COUNT(DISTINCT dataset_id) AS populated_ds FROM dataset_records WHERE tenant_id = ?')
      .get(tenantId) as { cnt: number; populated_ds: number } | undefined;
    const schemasRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM dataset_schemas WHERE tenant_id = ?')
      .get(tenantId) as { cnt: number } | undefined;

    return {
      kpis: {
        activeSources: sources.filter((s) => s.enabled).length,
        totalSources: sources.length,
        totalRuns: runs.length,
        successRatePct,
        dataQualityPct,
        datasetsCount: Number(schemasRow?.cnt ?? 0),
        populatedDatasetsCount: Number(dsRowsRow?.populated_ds ?? 0),
        totalDatasetRows: Number(dsRowsRow?.cnt ?? 0),
        openQuarantine,
        resolvedQuarantine,
        ignoredQuarantine,
        rustfsObjectCount: rustfsObjects.length,
      },
      statusCounts,
      sourceHealth,
      recentRunsChart,
      recentRuns: runs.slice(0, 8),
    };
  }

  public listRustFSObjects(tenantId: string): DemoRustFSObj[] {
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT * FROM rustfs_objects WHERE tenant_id = ? ORDER BY uploaded_at DESC LIMIT 100')
      .all(tenantId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      uri: String(r.uri),
      bucket: String(r.bucket),
      key: String(r.object_key),
      source_id: String(r.source_id),
      run_id: String(r.run_id),
      filename: String(r.filename),
      sha256: String(r.sha256),
      sizeBytes: Number(r.size_bytes),
      uploadedAt: String(r.uploaded_at),
      preview: String(r.preview),
    }));
  }

  public listLogs(tenantId: string): Array<Record<string, unknown>> {
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT payload_json FROM collector_logs WHERE tenant_id = ? ORDER BY id DESC LIMIT 150')
      .all(tenantId) as Array<{ payload_json: string }>;
    return rows.reverse().map((r) => JSON.parse(r.payload_json) as Record<string, unknown>);
  }

  public setLastExecutions(tenantId: string, executions: DemoExecution[]): void {
    lastExecutionsByTenant.set(tenantId, executions);
  }
}
