import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  CollectorSourceRecord,
  ConnectionsConfig,
  ConnectorType,
  DemoExecutionSummary,
  DemoLockRecord,
  DemoQuarantineRow,
  DemoRunRecord,
  DemoRustFSObject,
  DemoStageStep,
  QuarantineResolutionStatus,
  SourceFormat,
  TargetTableType,
  VirtualSourceFile,
} from '../shared/types/sources.js';
import { decryptSecret, encryptSecret, maskSecretForUi, resolveSecretUpdate } from './crypto.js';
import {
  type CollectorSourceDbRow,
  type QuarantineRowDbRow,
  tenantDataRepo,
} from './db/repositories/tenantDataRepo.js';
import { toIso, toIsoOrNull } from './db/repositories/utils.js';
import {
  ALL_UNIVERSAL_FORMATS,
  buildSimplePdfBuffer,
  buildXlsxBuffer,
  buildZipBuffer,
  inferFormatFromFilename,
} from './parsers.js';

export type { CollectorSourceRecord, ConnectorType, QuarantineResolutionStatus, SourceFormat, TargetTableType };

export type ConnectionsConfigState = ConnectionsConfig;
export type VirtualFile = VirtualSourceFile;
export type DemoStage = DemoStageStep;
export type DemoRunRow = DemoRunRecord;
export type DemoLockRow = DemoLockRecord;
export type DemoQuarantineEntry = DemoQuarantineRow;
export type DemoRustFSObj = DemoRustFSObject;
export type DemoExecution = DemoExecutionSummary;

export const DATASET_ID_RE = /^[a-z][a-z0-9_]{1,62}$/;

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

export function createDefaultConnections(tenantId: string): ConnectionsConfigState {
  const safeBucket = `collector-raw-${
    tenantId
      .replace(/^tenant-/, '')
      .replace(/[^a-z0-9-]/g, '')
      .slice(0, 24) || 'main'
  }`;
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
      query:
        "SELECT asset_code, municipality_code, zone_code, property_type, area_sqm, price_eur, quote_date FROM vw_real_estate_export WHERE updated_at >= NOW() - INTERVAL '1 day'",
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

  public async ensureTenantSeeded(tenantId: string): Promise<void> {
    const now = new Date();

    const connRow = await tenantDataRepo.getConnection(tenantId);
    if (!connRow) {
      const seeded = this.encryptConnectionsConfig(createDefaultConnections(tenantId), null);
      await tenantDataRepo.insertConnectionIfMissing(tenantId, seeded as unknown as Record<string, unknown>, now);
    }

    const fileCnt = await tenantDataRepo.countVirtualFiles(tenantId);
    if (fileCnt === 0) {
      const dirtyCsv = this.readFixture('tests/fixtures/sample_real_estate_dirty.csv');
      const cleanCsv = this.readFixture('tests/fixtures/sample_real_estate.csv');
      const infraJson = this.readFixture('tests/fixtures/sample_infra_works.json');
      await tenantDataRepo.insertVirtualFilesIfMissing(tenantId, [
        {
          id: 'sftp-listings-latest',
          sourceId: 're_sftp_listings',
          connector: 'sftp',
          remotePath: '/upload/listings_latest.csv',
          filename: 'listings_latest.csv',
          format: 'csv',
          content: dirtyCsv,
          sizeBytes: Buffer.byteLength(dirtyCsv, 'utf8'),
          updatedAt: now,
          active: true,
        },
        {
          id: 'sftp-listings-clean',
          sourceId: 're_sftp_listings',
          connector: 'sftp',
          remotePath: '/upload/listings_clean.csv',
          filename: 'listings_clean.csv',
          format: 'csv',
          content: cleanCsv,
          sizeBytes: Buffer.byteLength(cleanCsv, 'utf8'),
          updatedAt: now,
          active: false,
        },
        {
          id: 'http-infra-works',
          sourceId: 'infra_http_works',
          connector: 'http_get',
          remotePath: '/api/v1/works',
          filename: 'works.json',
          format: 'json',
          content: infraJson,
          sizeBytes: Buffer.byteLength(infraJson, 'utf8'),
          updatedAt: now,
          active: true,
        },
        {
          id: 'local-real-estate-dirty',
          sourceId: 'public_csv_feed',
          connector: 'local_dir',
          remotePath: './tests/fixtures/sample_real_estate_dirty.csv',
          filename: 'sample_real_estate_dirty.csv',
          format: 'csv',
          content: dirtyCsv,
          sizeBytes: Buffer.byteLength(dirtyCsv, 'utf8'),
          updatedAt: now,
          active: true,
        },
      ]);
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

  private async getRawConnections(tenantId: string): Promise<{ config: ConnectionsConfigState; updatedAt: string }> {
    await this.ensureTenantSeeded(tenantId);
    const row = await tenantDataRepo.getConnection(tenantId);
    const rawConfig = (row?.config ?? {}) as Partial<ConnectionsConfigState>;
    return {
      config: this.mergeWithDefaults(tenantId, rawConfig),
      updatedAt: toIso(row?.updatedAt),
    };
  }

  public async getConnections(tenantId: string): Promise<{ config: ConnectionsConfigState; updatedAt: string }> {
    const raw = await this.getRawConnections(tenantId);
    return {
      config: this.decryptConnectionsConfig(raw.config),
      updatedAt: raw.updatedAt,
    };
  }

  public async getConnectionsMasked(tenantId: string): Promise<{ config: ConnectionsConfigState; updatedAt: string }> {
    const raw = await this.getRawConnections(tenantId);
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
        webhookPush: {
          ...raw.config.webhookPush,
          signingSecret: maskSecretForUi(raw.config.webhookPush.signingSecret),
        },
      },
      updatedAt: raw.updatedAt,
    };
  }

  public async saveConnections(
    tenantId: string,
    config: ConnectionsConfigState,
  ): Promise<{ config: ConnectionsConfigState; updatedAt: string }> {
    await this.ensureTenantSeeded(tenantId);
    const existingRow = await tenantDataRepo.getConnection(tenantId);
    const existingRaw = existingRow ? (existingRow.config as unknown as ConnectionsConfigState) : null;
    const encrypted = this.encryptConnectionsConfig(config, existingRaw);

    await tenantDataRepo.saveConnectionAndSyncVirtualFile(
      tenantId,
      encrypted as unknown as Record<string, unknown>,
      config.sftp.remotePath,
      new Date(),
    );
    return this.getConnectionsMasked(tenantId);
  }

  // ---------------------------------------------------------------------------
  // Config-Driven Collector Sources CRUD
  // ---------------------------------------------------------------------------
  private mapSourceRow(r: CollectorSourceDbRow): CollectorSourceRecord {
    const rawFmt = String(r.format ?? 'csv') as SourceFormat;
    const format: SourceFormat = ALL_SOURCE_FORMATS.includes(rawFmt) ? rawFmt : 'csv';
    return {
      id: r.id,
      tenantId: r.tenantId,
      name: r.name,
      description: r.description ?? '',
      connector: r.connector as ConnectorType,
      format,
      schedule: r.schedule,
      endpointOrPath: r.endpointOrPath ?? '',
      targetTable: r.targetTable || 'real_estate_assets',
      conflictKey: r.conflictKey,
      batchSize: Number(r.batchSize),
      enabled: Boolean(r.enabled),
      httpEtag: r.httpEtag ?? null,
      httpLastModified: r.httpLastModified ?? null,
      createdAt: toIso(r.createdAt),
      updatedAt: toIso(r.updatedAt),
    };
  }

  public async updateSourceHttpCache(
    tenantId: string,
    sourceId: string,
    etag: string | null,
    lastModified: string | null,
  ): Promise<void> {
    await tenantDataRepo.updateSourceHttpCache(tenantId, sourceId, etag, lastModified, new Date());
  }

  public async listSources(tenantId: string): Promise<CollectorSourceRecord[]> {
    await this.ensureTenantSeeded(tenantId);
    const rows = await tenantDataRepo.listSources(tenantId);
    return rows.map((r) => this.mapSourceRow(r));
  }

  public async getSource(tenantId: string, sourceId: string): Promise<CollectorSourceRecord | null> {
    await this.ensureTenantSeeded(tenantId);
    const row = await tenantDataRepo.getSource(tenantId, sourceId);
    return row ? this.mapSourceRow(row) : null;
  }

  private buildSamplePayloadForSource(
    targetTable: TargetTableType,
    format: SourceFormat,
    sourceId: string,
    schemaFields?: Array<{ name: string; type: string; enumValues?: string[] }>,
  ): string {
    const codePrefix =
      sourceId
        .replace(/[^a-z0-9]/gi, '')
        .slice(0, 6)
        .toUpperCase() || 'SRC';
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
        ...rows.map((r) => `  <record>${headers.map((h) => `<${h}>${String(r[h])}</${h}>`).join('')}</record>`),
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

  public async createSource(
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
  ): Promise<CollectorSourceRecord> {
    await this.ensureTenantSeeded(tenantId);
    const now = new Date();
    const conflictKey =
      input.conflictKey?.trim() ||
      (input.targetTable === 'infrastructure_works'
        ? 'work_code'
        : input.targetTable === 'real_estate_assets'
          ? 'asset_code'
          : 'id');
    const batchSize = Math.max(10, Math.min(50000, Number(input.batchSize || 500)));
    const enabled = input.enabled !== false;

    const inserted = await tenantDataRepo.insertSource(tenantId, {
      id: input.id,
      name: input.name.trim(),
      description: (input.description ?? '').trim(),
      connector: input.connector,
      format: input.format,
      schedule: input.schedule.trim() || '0 */6 * * *',
      endpointOrPath: input.endpointOrPath.trim(),
      targetTable: input.targetTable,
      conflictKey,
      batchSize,
      enabled,
      now,
    });

    const payload =
      input.initialPayload && input.initialPayload.trim().length > 0
        ? input.initialPayload
        : this.buildSamplePayloadForSource(input.targetTable, input.format, input.id, input.schemaFields);
    const filename = `${input.id}_latest.${input.format}`;
    await this.upsertVirtualFile(tenantId, input.id, filename, payload);

    return this.mapSourceRow(inserted);
  }

  public async updateSource(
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
  ): Promise<CollectorSourceRecord | null> {
    const existing = await this.getSource(tenantId, sourceId);
    if (!existing) return null;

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
    const nextEnabled = typeof updates.enabled === 'boolean' ? updates.enabled : existing.enabled;

    const updated = await tenantDataRepo.updateSource(tenantId, sourceId, {
      name: updates.name?.trim() || existing.name,
      description: updates.description !== undefined ? updates.description.trim() : existing.description,
      connector: nextConnector,
      format: nextFormat,
      schedule: updates.schedule?.trim() || existing.schedule,
      endpointOrPath: updates.endpointOrPath !== undefined ? updates.endpointOrPath.trim() : existing.endpointOrPath,
      targetTable: nextTable,
      conflictKey: nextConflict,
      batchSize: nextBatch,
      enabled: nextEnabled,
      now: new Date(),
    });

    return updated ? this.mapSourceRow(updated) : null;
  }

  public async deleteSource(tenantId: string, sourceId: string): Promise<boolean> {
    return tenantDataRepo.deleteSourceCascade(tenantId, sourceId);
  }

  public async listVirtualFiles(tenantId: string): Promise<VirtualFile[]> {
    await this.ensureTenantSeeded(tenantId);
    const rows = await tenantDataRepo.listVirtualFiles(tenantId);
    return rows.map((r) => {
      const rawFmt = String(r.format ?? 'csv') as SourceFormat;
      const format: SourceFormat = ALL_SOURCE_FORMATS.includes(rawFmt)
        ? rawFmt
        : inferFormatFromFilename(r.filename, 'csv');
      return {
        id: r.id,
        sourceId: r.sourceId,
        connector: r.connector as ConnectorType,
        remotePath: r.remotePath,
        filename: r.filename,
        format,
        content: r.content,
        sizeBytes: Number(r.sizeBytes),
        updatedAt: toIso(r.updatedAt),
        active: Boolean(r.active),
      };
    });
  }

  public async selectVirtualFile(tenantId: string, sourceId: string, fileId: string): Promise<boolean> {
    await this.ensureTenantSeeded(tenantId);
    const target = await tenantDataRepo.selectVirtualFile(tenantId, sourceId, fileId);
    if (!target) return false;
    if (sourceId === 're_sftp_listings') {
      const { config } = await this.getConnections(tenantId);
      config.sftp.remotePath = target.remotePath;
      await this.saveConnections(tenantId, config);
    }
    return true;
  }

  public async upsertVirtualFile(
    tenantId: string,
    sourceId: string,
    filename: string,
    content: string,
    fileId?: string,
  ): Promise<void> {
    await this.ensureTenantSeeded(tenantId);
    const [{ config }, sourceRec] = await Promise.all([
      this.getConnections(tenantId),
      this.getSource(tenantId, sourceId),
    ]);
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
    const now = new Date();
    const sizeBytes = content.startsWith('base64:')
      ? Buffer.from(content.slice(7), 'base64').length
      : Buffer.byteLength(content, 'utf8');

    await tenantDataRepo.upsertVirtualFileAndActivate(tenantId, {
      sourceId,
      connector,
      remotePath,
      filename,
      format,
      content,
      sizeBytes,
      now,
      fileId,
      fallbackId: `${connector}-${crypto.randomUUID().slice(0, 8)}`,
    });

    if (sourceId === 're_sftp_listings') {
      config.sftp.remotePath = remotePath;
      await this.saveConnections(tenantId, config);
    } else if (sourceId === 'public_csv_feed') {
      config.localDir.filePattern = filename;
      await this.saveConnections(tenantId, config);
    }
  }

  public async setSimulatedLock(tenantId: string, sourceId: string, acquire: boolean): Promise<void> {
    await this.ensureTenantSeeded(tenantId);
    const { config } = await this.getConnections(tenantId);
    const now = new Date();
    if (acquire) {
      await tenantDataRepo.upsertLock(
        tenantId,
        sourceId,
        'external-worker-simulated:pid-9412',
        now,
        new Date(now.getTime() + config.postgres.lockTtlSeconds * 1000),
      );
    } else {
      await tenantDataRepo.releaseLock(tenantId, sourceId);
    }
  }

  public async listRuns(tenantId: string): Promise<DemoRunRow[]> {
    const rows = await tenantDataRepo.listRuns(tenantId, 200);
    return rows.map((r) => ({
      run_id: r.runId,
      source_id: r.sourceId,
      payload_sha256: r.payloadSha256,
      started_at: toIso(r.startedAt),
      finished_at: toIso(r.finishedAt ?? r.startedAt),
      status: r.status as DemoRunRow['status'],
      rows_read: Number(r.rowsRead),
      rows_valid: Number(r.rowsValid),
      rows_quarantined: Number(r.rowsQuarantined),
      error_summary: r.errorSummary ?? null,
    }));
  }

  public async listLocks(tenantId: string): Promise<DemoLockRow[]> {
    const rows = await tenantDataRepo.listLocks(tenantId);
    return rows.map((r) => ({
      source_id: r.sourceId,
      locked_by: r.lockedBy,
      acquired_at: toIso(r.acquiredAt),
      expires_at: toIso(r.expiresAt),
      active: Boolean(r.active),
    }));
  }

  private mapQuarantineRow(r: QuarantineRowDbRow): DemoQuarantineEntry {
    const rawStatus = String(r.resolutionStatus ?? 'OPEN').toUpperCase();
    const resolution_status: QuarantineResolutionStatus =
      rawStatus === 'RESOLVED' || rawStatus === 'IGNORED' ? rawStatus : 'OPEN';
    return {
      id: Number(r.id),
      run_id: r.runId,
      source_id: r.sourceId,
      row_index: Number(r.rowIndex),
      error_code: r.errorCode,
      error_detail: r.errorDetail,
      raw_record: r.rawRecord ?? {},
      created_at: toIso(r.createdAt),
      resolution_status,
      resolution_note: r.resolutionNote ?? null,
      resolved_by: r.resolvedBy ?? null,
      resolved_at: toIsoOrNull(r.resolvedAt),
    };
  }

  public async listQuarantineRows(tenantId: string): Promise<DemoQuarantineEntry[]> {
    const rows = await tenantDataRepo.listQuarantineRows(tenantId, 400);
    return rows.map((r) => this.mapQuarantineRow(r));
  }

  public async getQuarantineRow(tenantId: string, id: number): Promise<DemoQuarantineEntry | null> {
    const row = await tenantDataRepo.getQuarantineRow(tenantId, id);
    return row ? this.mapQuarantineRow(row) : null;
  }

  public async markQuarantineResolved(
    tenantId: string,
    id: number,
    resolvedBy: string,
    note: string,
    updatedRawRecord: Record<string, unknown>,
  ): Promise<DemoQuarantineEntry | null> {
    const row = await tenantDataRepo.markQuarantineResolved(
      tenantId,
      id,
      resolvedBy,
      note || 'Rettificato e riprocessato nella tabella target',
      updatedRawRecord,
      new Date(),
    );
    return row ? this.mapQuarantineRow(row) : null;
  }

  public async ignoreQuarantineRow(
    tenantId: string,
    id: number,
    resolvedBy: string,
    note: string,
  ): Promise<DemoQuarantineEntry | null> {
    const row = await tenantDataRepo.ignoreQuarantineRow(
      tenantId,
      id,
      resolvedBy,
      note || 'Archiviato come anomalia ignorata',
      new Date(),
    );
    return row ? this.mapQuarantineRow(row) : null;
  }

  public async queryQuarantineRows(
    tenantId: string,
    opts: {
      page?: number;
      pageSize?: number;
      status?: string;
      search?: string;
      sourceId?: string;
    } = {},
  ): Promise<{
    items: DemoQuarantineEntry[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    counts: { OPEN: number; RESOLVED: number; IGNORED: number; ALL: number };
  }> {
    const pageSize = Number.isInteger(Number(opts.pageSize)) ? Number(opts.pageSize) : 10;
    const page = Number.isInteger(Number(opts.page)) && Number(opts.page) >= 1 ? Number(opts.page) : 1;
    const result = await tenantDataRepo.queryQuarantineRows(tenantId, {
      page,
      pageSize,
      status: (opts.status ?? '').trim().toUpperCase(),
      search: (opts.search ?? '').trim(),
      sourceId: (opts.sourceId ?? '').trim(),
    });
    return {
      items: result.rows.map((r) => this.mapQuarantineRow(r)),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      totalPages: result.totalPages,
      counts: result.counts,
    };
  }

  public async bulkIgnoreQuarantineRows(
    tenantId: string,
    ids: number[],
    resolvedBy: string,
    note: string,
  ): Promise<number> {
    const cleanIds = Array.from(new Set(ids.filter((n) => Number.isInteger(n) && n > 0))).slice(0, 500);
    if (cleanIds.length === 0) return 0;
    return tenantDataRepo.bulkIgnoreQuarantineRows(
      tenantId,
      cleanIds,
      resolvedBy,
      note || 'Archiviato in blocco come anomalia ignorata',
      new Date(),
    );
  }

  public async getDashboardSummary(tenantId: string) {
    await this.ensureTenantSeeded(tenantId);
    const [sources, runs, locks, quarantine, rustfsObjects, dsStats] = await Promise.all([
      this.listSources(tenantId),
      this.listRuns(tenantId),
      this.listLocks(tenantId),
      this.listQuarantineRows(tenantId),
      this.listRustFSObjects(tenantId),
      tenantDataRepo.getDashboardDatasetStats(tenantId),
    ]);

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

    return {
      kpis: {
        activeSources: sources.filter((s) => s.enabled).length,
        totalSources: sources.length,
        totalRuns: runs.length,
        successRatePct,
        dataQualityPct,
        datasetsCount: dsStats.datasetsCount,
        populatedDatasetsCount: dsStats.populatedDatasetsCount,
        totalDatasetRows: dsStats.totalDatasetRows,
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

  public async listRustFSObjects(tenantId: string): Promise<DemoRustFSObj[]> {
    const rows = await tenantDataRepo.listRustfsObjects(tenantId, 100);
    return rows.map((r) => ({
      uri: r.uri,
      bucket: r.bucket,
      key: r.objectKey,
      source_id: r.sourceId,
      run_id: r.runId,
      filename: r.filename,
      sha256: r.sha256,
      sizeBytes: Number(r.sizeBytes),
      uploadedAt: toIso(r.uploadedAt),
      preview: r.preview,
    }));
  }

  public async listLogs(tenantId: string): Promise<Array<Record<string, unknown>>> {
    return tenantDataRepo.listLogs(tenantId, 150);
  }

  public setLastExecutions(tenantId: string, executions: DemoExecution[]): void {
    lastExecutionsByTenant.set(tenantId, executions);
  }
}
