import type { AuditLogRecord } from './auth.js';

export type ConnectorType = 'sftp' | 'http_get' | 'local_dir' | 'sql_query' | 's3_bucket' | 'ftp' | 'webhook_push';

export type SourceFormat = 'csv' | 'xlsx' | 'json' | 'jsonl' | 'xml' | 'txt' | 'zip' | 'pdf';
export type TargetTableType = string;
export type QuarantineResolutionStatus = 'OPEN' | 'RESOLVED' | 'IGNORED';
export type RemoteFileOrigin = 'sftp' | 'ftp' | 's3' | 'disk' | 'http' | 'sql' | 'staged' | 'archive_member';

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

export interface ConnectionsConfig {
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
    sslMode: 'disable' | 'require';
    query: string;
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

export type ConnectionServiceKey =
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

export interface ConnectionTestResult {
  service: ConnectionServiceKey;
  ok: boolean;
  reachable?: boolean;
  latencyMs: number;
  endpoint: string;
  summary: string;
  checkedAt: string;
}

export interface ConnectionsResponse {
  config: ConnectionsConfig;
  yamlPreview: string;
  updatedAt: string;
}

export interface VirtualSourceFile {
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

export interface DemoStageStep {
  stage: string;
  label: string;
  status: 'OK' | 'WARN' | 'SKIPPED' | 'ERROR';
  durationMs: number;
  detail: string;
}

export interface DemoRunRecord {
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

export interface DemoLockRecord {
  source_id: string;
  locked_by: string;
  acquired_at: string;
  expires_at: string;
  active: boolean;
}

export interface DemoQuarantineRow {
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

export interface DemoRustFSObject {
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

export interface DemoExecutionSummary {
  runId: string;
  sourceId: string;
  status: 'SUCCESS' | 'PARTIAL' | 'FAILED' | 'SKIPPED';
  payloadSha256: string;
  rawObjectUri: string | null;
  stages: DemoStageStep[];
  executedAt: string;
  rowsRead?: number;
  rowsValid?: number;
  rowsQuarantined?: number;
}

export interface DashboardSourceHealth {
  id: string;
  name: string;
  connector: ConnectorType;
  format: SourceFormat;
  schedule: string;
  targetTable: TargetTableType;
  enabled: boolean;
  isLocked: boolean;
  totalRuns: number;
  openQuarantine: number;
  lastRunStatus: 'NEVER' | 'RUNNING' | 'SUCCESS' | 'PARTIAL' | 'FAILED' | 'SKIPPED';
  lastRunAt: string | null;
  lastRowsValid: number;
  lastRowsQuarantined: number;
}

export interface DashboardSummaryResponse {
  kpis: {
    activeSources: number;
    totalSources: number;
    totalRuns: number;
    successRatePct: number;
    dataQualityPct: number;
    datasetsCount: number;
    populatedDatasetsCount: number;
    totalDatasetRows: number;
    openQuarantine: number;
    resolvedQuarantine: number;
    ignoredQuarantine: number;
    rustfsObjectCount: number;
  };
  statusCounts: {
    SUCCESS: number;
    PARTIAL: number;
    SKIPPED: number;
    FAILED: number;
  };
  sourceHealth: DashboardSourceHealth[];
  recentRunsChart: Array<{
    runId: string;
    sourceId: string;
    status: string;
    rowsValid: number;
    rowsQuarantined: number;
    finishedAt: string;
  }>;
  recentRuns: DemoRunRecord[];
  recentAudit: AuditLogRecord[];
}

export interface PaginatedQuarantineResponse {
  items: DemoQuarantineRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: { OPEN: number; RESOLVED: number; IGNORED: number; ALL: number };
  sources: Array<{ id: string; name: string; targetTable: TargetTableType }>;
}
