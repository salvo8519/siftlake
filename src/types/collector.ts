export type ActiveSection =
  | 'dashboard'
  | 'sources'
  | 'jobs'
  | 'scheduler'
  | 'executions'
  | 'schemas'
  | 'datasets'
  | 'quarantine'
  | 'api'
  | 'connections'
  | 'users'
  | 'roles'
  | 'audit'
  | 'security_oidc'
  | 'security_kms'
  | 'security_mtls'
  | 'security_queue'
  | 'security_backups';

export type Locale = 'it' | 'en';

export type PermissionCode =
  | 'roles:manage'
  | 'users:manage'
  | 'apikeys:manage'
  | 'connections:manage'
  | 'pipeline:run'
  | 'results:read'
  | 'runs:read'
  | 'quarantine:read';

export type ApiKeyScope = 'results:read' | 'runs:read' | 'quarantine:read' | 'pipeline:trigger';

export type ConnectorType =
  | 'sftp'
  | 'http_get'
  | 'local_dir'
  | 'sql_query'
  | 's3_bucket'
  | 'ftp'
  | 'webhook_push';

export type SourceFormat = 'csv' | 'xlsx' | 'json' | 'jsonl' | 'xml' | 'txt' | 'zip' | 'pdf';
export type TargetTableType = string;
export type QuarantineResolutionStatus = 'OPEN' | 'RESOLVED' | 'IGNORED';
export type JobExtractionMode = 'latest' | 'incremental' | 'aggregate';

export interface WorkspaceInfo {
  id: string;
  slug: string;
  name: string;
  mode: string;
}

export interface RoleRecord {
  id: string;
  code: string;
  name: string;
  description: string;
  permissions: PermissionCode[];
  isSystem: boolean;
  userCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  fullName: string;
  roleCode: string;
  roleName: string;
  permissions: PermissionCode[];
  active: boolean;
  createdAt: string;
}

export type ApiKeyRateLimitTier = 'starter' | 'pro' | 'enterprise';

export interface ApiKeyView {
  id: string;
  tenantId: string;
  name: string;
  prefix: string;
  scopes: ApiKeyScope[];
  createdBy: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  rateLimitTier: ApiKeyRateLimitTier;
  rateLimitPerMin: number;
  dailyQuota: number;
  revoked: boolean;
}

export interface V1Envelope<T = unknown> {
  api_version: string;
  request_id: string;
  timestamp: string;
  tenant_id: string | null;
  success: boolean;
  data: T | null;
  meta: Record<string, unknown> | null;
  error: { code: string; message: string; details?: unknown } | null;
}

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
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogRecord {
  id: number;
  tenantId: string;
  actorId: string;
  actorUsername: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  detail: Record<string, unknown>;
  prevHash?: string | null;
  entryHash?: string | null;
  createdAt: string;
}

export interface AuditChainVerification {
  valid: boolean;
  checkedCount: number;
  legacyUnchainedCount: number;
  brokenAtId: number | null;
  latestHash: string | null;
}

export interface UserSessionRecord {
  jti: string;
  userId: string;
  username: string;
  fullName: string;
  roleCode: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revoked: boolean;
  isCurrent?: boolean;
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

export interface SchedulerSourceSchedule {
  sourceId: string;
  sourceName: string;
  schedule: string;
  enabled: boolean;
  validCron: boolean;
  nextRunAt: string | null;
}

export interface SchedulerStatusSnapshot {
  enabled: boolean;
  lastTickAt: string | null;
  totalScheduledRuns: number;
  activeSourcesCount: number;
  nextScheduledSource: {
    sourceId: string;
    sourceName: string;
    schedule: string;
    nextRunAt: string;
  } | null;
  schedules: SchedulerSourceSchedule[];
}

export interface StorageRuntimeStatus {
  activeEngine: 'sqlite-wal' | 'postgresql-16-rls';
  rlsPolicyReady: boolean;
  rlsSessionVariable: string;
  postgresConfigured: boolean;
  migrationsApplied: string[];
}

export interface SystemRuntimeResponse {
  storage: StorageRuntimeStatus;
  scheduler: SchedulerStatusSnapshot;
  sseClients: number;
}

export type ServerEventType =
  | 'connected'
  | 'pipeline:started'
  | 'pipeline:completed'
  | 'source:changed'
  | 'quarantine:changed'
  | 'scheduler:updated'
  | 'scheduler:skipped'
  | 'audit:recorded'
  | 'webhook:delivered'
  | 'worker_queue_updated';

export interface ServerEventMessage {
  type: ServerEventType;
  tenantId: string;
  timestamp: string;
  payload: Record<string, unknown>;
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

export interface PaginatedAuditResponse {
  logs: AuditLogRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  actions: string[];
}

export type WebhookEventType =
  | 'pipeline.failed'
  | 'pipeline.partial'
  | 'pipeline.completed'
  | 'quarantine.threshold'
  | 'schema.drift'
  | 'quality_gate.failed'
  | 'security.auth_failed';

export interface WebhookRecord {
  id: string;
  tenantId: string;
  name: string;
  url: string;
  events: WebhookEventType[];
  hasSecret: boolean;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookDeliveryRecord {
  id: number;
  tenantId: string;
  webhookId: string;
  webhookName: string;
  eventType: string;
  status: 'DELIVERED' | 'FAILED' | 'BLOCKED_SSRF';
  httpStatus: number | null;
  latencyMs: number;
  errorMessage: string | null;
  deliveredAt: string;
}

export interface PaginatedWebhookDeliveriesResponse {
  items: WebhookDeliveryRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ObservabilitySummary {
  uptimeSeconds: number;
  httpRequestsTotal: number;
  httpErrorRatePct: number;
  latencyP50Ms: number;
  latencyP95Ms: number;
  pipelineRunsTotal: number;
  pipelineSuccessRatePct: number;
  openQuarantineRows: number;
  activeSourcesCount: number;
  webhooksEnabledCount: number;
  webhookDeliverySuccessRatePct: number;
  activeSessionsCount: number;
  secretsEncryptedAtRest: boolean;
}

export interface MetricsSummaryResponse {
  observability: ObservabilitySummary;
  auditIntegrity: AuditChainVerification;
  storage: StorageRuntimeStatus;
  prometheusPath: string;
}

export interface JobParserOptions {
  delimiter?: string;
  sheetName?: string;
  skipRows?: number;
  unpackArchives?: boolean;
}

export type ScheduleFrequency = 'minutes' | 'hours' | 'daily' | 'weekly' | 'monthly';
export type ScheduleCalendarKind = 'holidays' | 'maintenance' | 'business_hours' | 'custom';

export type CalendarRule =
  | { id: string; type: 'date'; date: string; label?: string }
  | { id: string; type: 'date_range'; startDate: string; endDate: string; label?: string }
  | { id: string; type: 'weekday_block'; daysOfWeek: number[]; label?: string }
  | { id: string; type: 'time_window'; startTime: string; endTime: string; daysOfWeek?: number[]; label?: string };

export interface ScheduleCalendarRecord {
  id: string;
  tenantId: string;
  name: string;
  description: string;
  kind: ScheduleCalendarKind;
  timezone: string;
  rules: CalendarRule[];
  isDefault: boolean;
  linkedJobsCount?: number;
  createdAt: string;
  updatedAt: string;
}

export type JobScheduleException =
  | { id: string; type: 'exclude_date'; date: string; reason?: string }
  | { id: string; type: 'exclude_range'; startDate: string; endDate: string; reason?: string }
  | { id: string; type: 'blackout_window'; startTime: string; endTime: string; daysOfWeek?: number[]; reason?: string }
  | { id: string; type: 'include_date'; date: string; time: string; reason?: string };

export interface JobScheduleConfig {
  mode: 'visual' | 'cron';
  timezone: string;
  frequency: ScheduleFrequency;
  interval: number;
  hour: number;
  minute: number;
  daysOfWeek: number[];
  dayOfMonth: number;
  calendarIds: string[];
  exceptions: JobScheduleException[];
}

export interface SchedulePreviewRun {
  runAt: string;
  localLabel: string;
  source: 'cron' | 'extra_exception';
  note?: string;
}

export interface ScheduleSkippedRun {
  runAt: string;
  localLabel: string;
  reason: string;
  calendarName?: string;
}

export interface ScheduleEvaluationResult {
  valid: boolean;
  cronExpression: string;
  timezone: string;
  summaryIt: string;
  summaryEn: string;
  nextRunAt: string | null;
  upcomingRuns: SchedulePreviewRun[];
  skippedRuns: ScheduleSkippedRun[];
}

export interface CollectorJobRecord {
  id: string;
  tenantId: string;
  name: string;
  description: string;
  sourceId: string;
  cronExpression: string;
  scheduleConfig?: JobScheduleConfig;
  scheduleSummaryIt?: string;
  scheduleSummaryEn?: string;
  upcomingRuns?: SchedulePreviewRun[];
  skippedRunsCount?: number;
  mode: JobExtractionMode;
  basePath: string;
  recursive: boolean;
  includeRegex: string;
  excludeRegex: string;
  fileFormats: SourceFormat[];
  parserOptions: JobParserOptions;
  retryMax: number;
  timeoutSeconds: number;
  enabled: boolean;
  lastRunAt: string | null;
  lastStatus: string | null;
  lastMatchedCount: number;
  nextRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface JobMatchCandidate {
  path: string;
  filename: string;
  origin: 'staged' | 'disk' | 'archive_member' | 'sftp' | 'ftp' | 's3' | 'http' | 'sql';
  format: string;
  sizeBytes: number;
  updatedAt: string;
  status: 'MATCHED' | 'EXCLUDED' | 'FORMAT_MISMATCH' | 'PATH_MISMATCH';
  reason: string;
}

export interface JobMatchPreviewResult {
  ok: boolean;
  regexError?: string;
  summary: {
    totalScanned: number;
    matchedCount: number;
    excludedCount: number;
    ignoredCount: number;
  };
  matches: JobMatchCandidate[];
}

export type SchemaFieldType = 'string' | 'integer' | 'decimal' | 'boolean' | 'date' | 'timestamp';
export type DriftPolicy = 'STRICT' | 'IGNORE_EXTRA' | 'FLEX';
export type DuplicateStrategy = 'last_wins' | 'first_wins' | 'quarantine';
export type TransformOp = 'none' | 'trim' | 'uppercase' | 'lowercase' | 'eu_date' | 'eu_decimal' | 'default';
export type CrossFieldOp = 'gte' | 'gt' | 'lte' | 'lt' | 'eq' | 'neq';

export interface SchemaFieldDef {
  name: string;
  label?: string;
  type: SchemaFieldType;
  required: boolean;
  min?: number | null;
  max?: number | null;
  minLength?: number | null;
  maxLength?: number | null;
  regex?: string | null;
  enumValues?: string[] | null;
}

export interface CrossFieldRule {
  id: string;
  leftField: string;
  operator: CrossFieldOp;
  rightField: string;
  message?: string;
}

export interface QualityGateConfig {
  maxQuarantinePct: number;
  minRows: number;
  duplicateStrategy: DuplicateStrategy;
}

export interface ColumnMappingRule {
  sourceColumn: string;
  targetField: string;
  transform: TransformOp;
  defaultValue?: string;
}

export interface DatasetSchemaRecord {
  id: string;
  tenantId: string;
  name: string;
  description: string;
  version: number;
  primaryKey: string[];
  fields: SchemaFieldDef[];
  crossFieldRules: CrossFieldRule[];
  driftPolicy: DriftPolicy;
  qualityGate: QualityGateConfig;
  isSystem: boolean;
  recordCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface InferredSchemaResult {
  suggestedId: string;
  suggestedName: string;
  primaryKey: string[];
  fields: SchemaFieldDef[];
  suggestedMappings: ColumnMappingRule[];
  sampleRows: Array<Record<string, unknown>>;
  rowsAnalyzed: number;
  detectedHeaders: string[];
}

export interface DynamicDatasetRecord {
  datasetId: string;
  recordKey: string;
  schemaVersion: number;
  data: Record<string, unknown>;
  extra: Record<string, unknown>;
  sourceId: string;
  sourceRunId: string;
  updatedAt: string;
}

export interface PaginatedDynamicDatasetResponse {
  schema: DatasetSchemaRecord;
  items: DynamicDatasetRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface MappingPreviewRow {
  rowIndex: number;
  raw: Record<string, unknown>;
  mapped: Record<string, unknown>;
  validated: Record<string, unknown>;
  extra: Record<string, unknown>;
  status: 'valid' | 'quarantine';
  errorCode: string | null;
  errorDetail: string | null;
  recordKey: string | null;
}

export interface MappingPreviewResult {
  totalSampleRows: number;
  validCount: number;
  quarantinedCount: number;
  driftColumns: string[];
  detectedHeaders: string[];
  rows: MappingPreviewRow[];
}

export interface SchemaVersionSnapshot {
  schemaId: string;
  version: number;
  primaryKey: string[];
  fields: SchemaFieldDef[];
  crossFieldRules: CrossFieldRule[];
  driftPolicy: DriftPolicy;
  qualityGate: QualityGateConfig;
  changeSummary: string;
  createdBy: string;
  createdAt: string;
}

export interface SchemaFieldDiff {
  field: string;
  change: 'added' | 'removed' | 'modified';
  breaking: boolean;
  details: string[];
}

export interface SchemaDiffResult {
  schemaId: string;
  fromVersion: number;
  toVersion: number;
  breaking: boolean;
  primaryKeyChanged: boolean;
  driftPolicyChanged: { from: DriftPolicy; to: DriftPolicy } | null;
  fieldDiffs: SchemaFieldDiff[];
  crossFieldRulesChanged: boolean;
  summary: string;
}

export interface SchemaBackfillSample {
  recordKey: string;
  fromVersion: number;
  compatible: boolean;
  errorCode: string | null;
  errorDetail: string | null;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface SchemaBackfillResult {
  schemaId: string;
  targetVersion: number;
  dryRun: boolean;
  totalRecords: number;
  compatibleCount: number;
  incompatibleCount: number;
  updatedCount: number;
  quarantinedCount: number;
  samples: SchemaBackfillSample[];
}

export interface ColumnLineageEdge {
  id: number;
  sourceId: string;
  runId: string;
  sourceFile: string;
  sourceColumn: string;
  transform: string;
  targetDatasetId: string;
  schemaVersion: number;
  targetField: string;
  sampleCount: number;
  recordedAt: string;
}

export type OidcProviderPreset = 'keycloak' | 'entra_id' | 'generic_oidc';

export interface OidcConfig {
  enabled: boolean;
  providerPreset: OidcProviderPreset;
  displayName: string;
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
  scopes: string;
  groupClaim: string;
  roleMapping: Record<string, string>;
  allowLocalFallback: boolean;
}

export interface OidcStatusResponse {
  enabled: boolean;
  displayName: string;
  providerPreset: OidcProviderPreset;
  allowLocalFallback: boolean;
  callbackUrl: string;
}

export type KmsProviderType = 'local_env' | 'hashicorp_vault' | 'aws_kms' | 'gcp_kms';

export interface KmsKeyRingEntry {
  version: number;
  provider: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
  retiredAt: string | null;
}

export interface EnterpriseKmsPublicConfig {
  provider: KmsProviderType;
  vaultUrl: string;
  vaultMount: string;
  vaultKeyName: string;
  vaultToken: string;
  awsRegion: string;
  awsKeyArn: string;
  awsAccessKeyId: string;
  awsSecretAccessKey: string;
  gcpProject: string;
  gcpLocation: string;
  gcpKeyRing: string;
  gcpCryptoKey: string;
  gcpServiceAccountJson: string;
  lastRotatedAt: string | null;
  activeKeyVersion: number;
  keyRing: KmsKeyRingEntry[];
}

export interface KmsHealthTestResult {
  ok: boolean;
  reachable: boolean;
  provider: KmsProviderType;
  latencyMs: number;
  message: string;
  activeKeyVersion: number;
}

export interface KeyRotationReport {
  previousVersion: number;
  newVersion: number;
  rotatedAt: string;
  rotatedBy: string;
  reencryptedEntities: {
    connections: number;
    webhooks: number;
    securityConfigs: number;
    mtlsCertificates: number;
    totalSecretsReencrypted: number;
  };
}

export type MtlsServiceKey = 'http_get' | 'postgres' | 'sql_query' | 'sftp';

export interface MtlsCertSummary {
  serviceKey: MtlsServiceKey;
  label: string;
  subject: string;
  issuer: string;
  validFrom: string | null;
  validTo: string | null;
  daysUntilExpiry: number | null;
  expired: boolean;
  fingerprintSha256: string;
  hasPrivateKey: boolean;
  hasCaBundle: boolean;
  enabled: boolean;
  updatedAt: string;
}

export type QueueJobStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'DLQ' | 'REPLAYED';

export interface WorkerQueueConfig {
  enabled: boolean;
  natsUrl: string;
  streamJobs: string;
  streamEvents: string;
  streamDlq: string;
  offloadThresholdMb: number;
  maxRetries: number;
}

export interface WorkerQueueJobRecord {
  jobId: string;
  tenantId: string;
  sourceId: string;
  runId: string | null;
  subject: string;
  payloadBytes: number;
  executionMode: string;
  status: QueueJobStatus;
  workerId: string | null;
  attempts: number;
  maxAttempts: number;
  payloadMeta: Record<string, unknown>;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkerQueueMetrics {
  total: number;
  queued: number;
  running: number;
  completed: number;
  dlq: number;
  replayed: number;
}

export interface NatsHealthResult {
  ok: boolean;
  reachable: boolean;
  natsUrl: string;
  jetstreamEnabled: boolean;
  streams: string[];
  latencyMs: number;
  message: string;
}

export type BackupTarget = 'sqlite_console' | 'postgres' | 'rustfs' | 'full';

export interface BackupSnapshotRecord {
  id: string;
  tenantId: string;
  target: BackupTarget;
  storageUri: string;
  checksumSha256: string;
  sizeBytes: number;
  encrypted: boolean;
  keyVersion: number;
  status: 'COMPLETED' | 'FAILED';
  restoreVerified: boolean;
  restoreVerifiedAt: string | null;
  restoreDetail: string | null;
  createdBy: string;
  createdAt: string;
}


