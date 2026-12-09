import crypto from 'crypto';
import type { NatsConnection } from 'nats';
import type {
  NatsHealthResult,
  QueueJobStatus,
  WorkerQueueConfig,
  WorkerQueueJobRecord,
} from '../shared/types/security.js';
import { queueRepo, type WorkerQueueJobDbRow } from './db/repositories/queueRepo.js';
import { normalizeUuidOrNull, toIso } from './db/repositories/utils.js';
import { eventBus } from './eventBus.js';

export type { NatsHealthResult, QueueJobStatus, WorkerQueueConfig, WorkerQueueJobRecord };

const textEncoder = new TextEncoder();

export function defaultQueueConfig(): WorkerQueueConfig {
  return {
    enabled: Boolean(process.env.NATS_URL?.trim()),
    natsUrl: process.env.NATS_URL?.trim() || 'nats://nats:4222',
    streamJobs: 'UDC_JOBS',
    streamEvents: 'UDC_EVENTS',
    streamDlq: 'UDC_DLQ',
    offloadThresholdMb: Number(process.env.UDC_OFFLOAD_THRESHOLD_MB || 50),
    maxRetries: 3,
  };
}

function mapQueueJobRow(r: WorkerQueueJobDbRow): WorkerQueueJobRecord {
  return {
    jobId: r.jobId,
    tenantId: r.tenantId,
    sourceId: r.sourceId,
    runId: r.runId ?? null,
    subject: r.subject,
    payloadBytes: Number(r.payloadBytes ?? 0),
    executionMode: r.executionMode ?? 'jetstream',
    status: r.status as QueueJobStatus,
    workerId: r.workerId ?? null,
    attempts: Number(r.attempts ?? 0),
    maxAttempts: Number(r.maxAttempts ?? 3),
    payloadMeta: (r.payloadMeta ?? {}) as Record<string, unknown>,
    errorMessage: r.errorMessage ?? null,
    createdAt: toIso(r.createdAt),
    updatedAt: toIso(r.updatedAt),
  };
}

class NatsJetStreamOrchestrator {
  public async getConfig(tenantId: string): Promise<WorkerQueueConfig> {
    const parsed = (await queueRepo.getRawConfig(tenantId)) as Partial<WorkerQueueConfig> | null;
    const base = defaultQueueConfig();
    if (!parsed) return base;
    return {
      ...base,
      ...parsed,
      offloadThresholdMb: Math.max(1, Math.min(2048, Number(parsed.offloadThresholdMb ?? base.offloadThresholdMb))),
      maxRetries: Math.max(1, Math.min(10, Number(parsed.maxRetries ?? base.maxRetries))),
    };
  }

  public async saveConfig(tenantId: string, incoming: Partial<WorkerQueueConfig>): Promise<WorkerQueueConfig> {
    const current = await this.getConfig(tenantId);

    const next: WorkerQueueConfig = {
      enabled: typeof incoming.enabled === 'boolean' ? incoming.enabled : current.enabled,
      natsUrl: String(incoming.natsUrl ?? current.natsUrl).trim() || 'nats://nats:4222',
      streamJobs: String(incoming.streamJobs ?? current.streamJobs).trim() || 'UDC_JOBS',
      streamEvents: String(incoming.streamEvents ?? current.streamEvents).trim() || 'UDC_EVENTS',
      streamDlq: String(incoming.streamDlq ?? current.streamDlq).trim() || 'UDC_DLQ',
      offloadThresholdMb: Math.max(
        1,
        Math.min(2048, Number(incoming.offloadThresholdMb ?? current.offloadThresholdMb) || 50),
      ),
      maxRetries: Math.max(1, Math.min(10, Number(incoming.maxRetries ?? current.maxRetries) || 3)),
    };

    await queueRepo.saveRawConfig(tenantId, next as unknown as Record<string, unknown>, new Date());
    return next;
  }

  private async ensureStreams(nc: NatsConnection, cfg: WorkerQueueConfig): Promise<string[]> {
    const jsm = await nc.jetstreamManager();
    const specs = [
      { name: cfg.streamJobs, subjects: ['udc.jobs.dispatch', 'udc.jobs.dispatch.>'] },
      { name: cfg.streamEvents, subjects: ['udc.jobs.events', 'udc.jobs.events.>'] },
      { name: cfg.streamDlq, subjects: ['udc.jobs.dlq', 'udc.jobs.dlq.>'] },
    ];
    const ensured: string[] = [];
    for (const s of specs) {
      try {
        await jsm.streams.info(s.name);
      } catch {
        await jsm.streams.add({
          name: s.name,
          subjects: s.subjects,
          max_age: 7 * 24 * 60 * 60 * 1_000_000_000, // 7 days in nanoseconds
        });
      }
      ensured.push(s.name);
    }
    return ensured;
  }

  /**
   * Real NATS JetStream connectivity handshake (zero mocks).
   */
  public async testConnection(tenantId: string): Promise<NatsHealthResult> {
    const start = Date.now();
    const cfg = await this.getConfig(tenantId);
    let nc: NatsConnection | null = null;
    try {
      const { connect } = await import('nats');
      nc = await connect({
        servers: cfg.natsUrl,
        timeout: 2500,
        reconnect: false,
        maxReconnectAttempts: 0,
      });
      const streams = await this.ensureStreams(nc, cfg);
      return {
        ok: true,
        reachable: true,
        natsUrl: cfg.natsUrl,
        jetstreamEnabled: true,
        streams,
        latencyMs: Date.now() - start,
        message: `NATS JetStream connesso (${cfg.natsUrl}) — Stream pronti: ${streams.join(', ')}.`,
      };
    } catch (err) {
      return {
        ok: false,
        reachable: false,
        natsUrl: cfg.natsUrl,
        jetstreamEnabled: false,
        streams: [],
        latencyMs: Date.now() - start,
        message: `NATS JetStream offline o irraggiungibile su ${cfg.natsUrl} (${err instanceof Error ? err.message : String(err)}).`,
      };
    } finally {
      if (nc) {
        try {
          await nc.close();
        } catch {
          // ignore
        }
      }
    }
  }

  public async shouldOffloadToWorker(tenantId: string, payloadBytes: number): Promise<boolean> {
    const cfg = await this.getConfig(tenantId);
    if (!cfg.enabled) return false;
    return payloadBytes >= cfg.offloadThresholdMb * 1024 * 1024;
  }

  public async dispatchJob(
    tenantId: string,
    params: {
      sourceId: string;
      runId?: string;
      payloadBytes: number;
      payloadMeta: Record<string, unknown>;
      actor: string;
    },
  ): Promise<{ dispatchedViaJetStream: boolean; job: WorkerQueueJobRecord; warning?: string }> {
    const cfg = await this.getConfig(tenantId);
    const jobId = `job-${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const subject = `udc.jobs.dispatch.${params.sourceId}`;

    const command = {
      job_id: jobId,
      tenant_id: tenantId,
      source_id: params.sourceId,
      run_id: params.runId ?? null,
      payload_bytes: params.payloadBytes,
      payload_meta: params.payloadMeta,
      dispatched_by: params.actor,
      dispatched_at: now,
    };

    let dispatchedViaJetStream = false;
    let status: QueueJobStatus = 'QUEUED';
    let errorMessage: string | null = null;
    let warning: string | undefined;

    if (cfg.enabled) {
      let nc: NatsConnection | null = null;
      try {
        const { connect } = await import('nats');
        nc = await connect({
          servers: cfg.natsUrl,
          timeout: 2500,
          reconnect: false,
          maxReconnectAttempts: 0,
        });
        await this.ensureStreams(nc, cfg);
        const js = nc.jetstream();
        await js.publish(subject, textEncoder.encode(JSON.stringify(command)), { msgID: jobId });
        dispatchedViaJetStream = true;
      } catch (err) {
        status = 'DLQ';
        errorMessage = `Broker NATS JetStream irraggiungibile (${err instanceof Error ? err.message : String(err)}). Job spostato in DLQ per replay manuale.`;
        warning = errorMessage;
      } finally {
        if (nc) {
          try {
            await nc.close();
          } catch {
            // ignore
          }
        }
      }
    } else {
      status = 'DLQ';
      errorMessage =
        'Dispatch NATS JetStream disabilitato nella configurazione: abilita NATS e riesegui Replay dalla DLQ.';
      warning = errorMessage;
    }

    const inserted = await queueRepo.insertJob(tenantId, {
      jobId,
      sourceId: params.sourceId,
      runId: normalizeUuidOrNull(params.runId),
      subject,
      payloadBytes: params.payloadBytes,
      status,
      attempts: dispatchedViaJetStream ? 1 : 0,
      maxAttempts: cfg.maxRetries,
      payloadMeta: params.payloadMeta,
      errorMessage,
      now: new Date(now),
    });

    const job = mapQueueJobRow(inserted);
    eventBus.publish(tenantId, 'worker_queue_updated', {
      jobId,
      sourceId: params.sourceId,
      status,
      dispatchedViaJetStream,
    });

    return { dispatchedViaJetStream, job, warning };
  }

  public async listJobs(tenantId: string, status?: string): Promise<WorkerQueueJobRecord[]> {
    const rows = await queueRepo.listJobs(tenantId, status);
    return rows.map(mapQueueJobRow);
  }

  public async getJob(tenantId: string, jobId: string): Promise<WorkerQueueJobRecord | null> {
    const row = await queueRepo.getJob(tenantId, jobId);
    return row ? mapQueueJobRow(row) : null;
  }

  public async getQueueMetrics(tenantId: string): Promise<{
    queued: number;
    running: number;
    completed: number;
    dlq: number;
    replayed: number;
    total: number;
  }> {
    const jobs = await this.listJobs(tenantId);
    const counts = { queued: 0, running: 0, completed: 0, dlq: 0, replayed: 0, total: jobs.length };
    for (const j of jobs) {
      if (j.status === 'QUEUED') counts.queued++;
      else if (j.status === 'RUNNING') counts.running++;
      else if (j.status === 'COMPLETED') counts.completed++;
      else if (j.status === 'DLQ') counts.dlq++;
      else if (j.status === 'REPLAYED') counts.replayed++;
    }
    return counts;
  }

  public async replayDlqJob(
    tenantId: string,
    jobId: string,
    actor: string,
  ): Promise<{ ok: true; job: WorkerQueueJobRecord; dispatchedViaJetStream: boolean } | { ok: false; error: string }> {
    const existing = await this.getJob(tenantId, jobId);
    if (!existing) return { ok: false, error: `Job '${jobId}' non trovato nella coda.` };

    const cfg = await this.getConfig(tenantId);
    const now = new Date().toISOString();
    let dispatchedViaJetStream = false;
    let nextStatus: QueueJobStatus = 'REPLAYED';
    let errMsg: string | null = null;

    if (cfg.enabled) {
      let nc: NatsConnection | null = null;
      try {
        const { connect } = await import('nats');
        nc = await connect({
          servers: cfg.natsUrl,
          timeout: 2500,
          reconnect: false,
          maxReconnectAttempts: 0,
        });
        await this.ensureStreams(nc, cfg);
        const js = nc.jetstream();
        await js.publish(
          existing.subject,
          textEncoder.encode(
            JSON.stringify({
              job_id: existing.jobId,
              tenant_id: tenantId,
              source_id: existing.sourceId,
              run_id: existing.runId,
              payload_bytes: existing.payloadBytes,
              payload_meta: existing.payloadMeta,
              replayed_by: actor,
              replayed_at: now,
            }),
          ),
        );
        dispatchedViaJetStream = true;
        nextStatus = 'QUEUED';
      } catch (err) {
        errMsg = `Replay NATS fallito (${err instanceof Error ? err.message : String(err)}).`;
        nextStatus = 'DLQ';
      } finally {
        if (nc) {
          try {
            await nc.close();
          } catch {
            // ignore
          }
        }
      }
    }

    const updatedRow = await queueRepo.recordReplayAttempt(tenantId, jobId, nextStatus, errMsg, new Date(now));
    if (!updatedRow) {
      return { ok: false, error: `Job '${jobId}' non trovato nella coda.` };
    }
    const updated = mapQueueJobRow(updatedRow);
    eventBus.publish(tenantId, 'worker_queue_updated', {
      jobId,
      sourceId: updated.sourceId,
      status: updated.status,
      replayed: true,
    });

    return { ok: true, job: updated, dispatchedViaJetStream };
  }
}

export const natsQueue = new NatsJetStreamOrchestrator();
