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

export interface EnterpriseKmsConfig {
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
}

export interface EnterpriseKmsPublicConfig extends EnterpriseKmsConfig {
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
