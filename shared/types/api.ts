import type { AuditChainVerification } from './auth.js';
import type { SchedulerStatusSnapshot } from './schedules.js';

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

export interface StorageRuntimeStatus {
  driver: 'pglite' | 'postgresql';
  activeEngine: 'pglite-pg18-rls' | 'postgresql-18-rls';
  serverVersion: string;
  rlsEnforced: boolean;
  rlsProtectedTables: number;
  rlsSessionVariable: string;
  rlsRole: string;
  postgresConfigured: boolean;
  migrationsAppliedCount: number;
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
