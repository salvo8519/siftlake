import crypto from 'crypto';
import type { NatsConnection } from 'nats';
import { getConsoleDb } from './db.js';
import { eventBus } from './eventBus.js';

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

export interface NatsHealthResult {
  ok: boolean;
  reachable: boolean;
  natsUrl: string;
  jetstreamEnabled: boolean;
  streams: string[];
  latencyMs: number;
  message: string;
}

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

class NatsJetStreamOrchestrator {
  public getConfig(tenantId: string): WorkerQueueConfig {
    const db = getConsoleDb();
    const row = db
      .prepare('SELECT queue_json FROM enterprise_security_config WHERE tenant_id = ?')
      .get(tenantId) as { queue_json: string } | undefined;
    const base = defaultQueueConfig();
    if (!row || !row.queue_json) return base;
    try {
      const parsed = JSON.parse(row.queue_json) as Partial<WorkerQueueConfig>;
      return {
        ...base,
        ...parsed,
        offloadThresholdMb: Math.max(1, Math.min(2048, Number(parsed.offloadThresholdMb ?? base.offloadThresholdMb))),
        maxRetries: Math.max(1, Math.min(10, Number(parsed.maxRetries ?? base.maxRetries))),
      };
    } catch {
      return base;
    }
  }

  public saveConfig(tenantId: string, incoming: Partial<WorkerQueueConfig>): WorkerQueueConfig {
    const db = getConsoleDb();
    const row = db
      .prepare('SELECT oidc_json, kms_json, queue_json FROM enterprise_security_config WHERE tenant_id = ?')
      .get(tenantId) as { oidc_json: string; kms_json: string; queue_json: string } | undefined;
    const current = this.getConfig(tenantId);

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

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO enterprise_security_config (tenant_id, oidc_json, kms_json, queue_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (tenant_id) DO UPDATE SET queue_json = excluded.queue_json, updated_at = excluded.updated_at`,
    ).run(tenantId, row?.oidc_json ?? '{}', row?.kms_json ?? '{}', JSON.stringify(next), now);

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
    const cfg = this.getConfig(tenantId);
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

  public shouldOffloadToWorker(tenantId: string, payloadBytes: number): boolean {
    const cfg = this.getConfig(tenantId);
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
    const cfg = this.getConfig(tenantId);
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
      errorMessage = 'Dispatch NATS JetStream disabilitato nella configurazione: abilita NATS e riesegui Replay dalla DLQ.';
      warning = errorMessage;
    }

    const db = getConsoleDb();
    db.prepare(
      `INSERT INTO worker_queue_jobs
        (job_id, tenant_id, source_id, run_id, subject, payload_bytes, execution_mode, status, worker_id, attempts, max_attempts, payload_meta_json, error_message, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'jetstream', ?, NULL, ?, ?, ?, ?, ?, ?)`,
    ).run(
      jobId,
      tenantId,
      params.sourceId,
      params.runId ?? null,
      subject,
      params.payloadBytes,
      status,
      dispatchedViaJetStream ? 1 : 0,
      cfg.maxRetries,
      JSON.stringify(params.payloadMeta),
      errorMessage,
      now,
      now,
    );

    const job = this.getJob(tenantId, jobId)!;
    eventBus.publish(tenantId, 'worker_queue_updated', {
      jobId,
      sourceId: params.sourceId,
      status,
      dispatchedViaJetStream,
    });

    return { dispatchedViaJetStream, job, warning };
  }

  public listJobs(tenantId: string, status?: string): WorkerQueueJobRecord[] {
    const db = getConsoleDb();
    const rows = status
      ? (db
          .prepare('SELECT * FROM worker_queue_jobs WHERE tenant_id = ? AND status = ? ORDER BY created_at DESC LIMIT 100')
          .all(tenantId, status) as Array<Record<string, unknown>>)
      : (db
          .prepare('SELECT * FROM worker_queue_jobs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100')
          .all(tenantId) as Array<Record<string, unknown>>);

    return rows.map((r) => ({
      jobId: String(r.job_id),
      tenantId: String(r.tenant_id),
      sourceId: String(r.source_id),
      runId: r.run_id ? String(r.run_id) : null,
      subject: String(r.subject),
      payloadBytes: Number(r.payload_bytes ?? 0),
      executionMode: String(r.execution_mode ?? 'jetstream'),
      status: String(r.status) as QueueJobStatus,
      workerId: r.worker_id ? String(r.worker_id) : null,
      attempts: Number(r.attempts ?? 0),
      maxAttempts: Number(r.max_attempts ?? 3),
      payloadMeta: JSON.parse(String(r.payload_meta_json ?? '{}')) as Record<string, unknown>,
      errorMessage: r.error_message ? String(r.error_message) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  public getJob(tenantId: string, jobId: string): WorkerQueueJobRecord | null {
    return this.listJobs(tenantId).find((j) => j.jobId === jobId) ?? null;
  }

  public getQueueMetrics(tenantId: string): {
    queued: number;
    running: number;
    completed: number;
    dlq: number;
    replayed: number;
    total: number;
  } {
    const jobs = this.listJobs(tenantId);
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
    const existing = this.getJob(tenantId, jobId);
    if (!existing) return { ok: false, error: `Job '${jobId}' non trovato nella coda.` };

    const cfg = this.getConfig(tenantId);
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

    const db = getConsoleDb();
    db.prepare(
      `UPDATE worker_queue_jobs
       SET status = ?, attempts = attempts + 1, error_message = ?, updated_at = ?
       WHERE tenant_id = ? AND job_id = ?`,
    ).run(nextStatus, errMsg, now, tenantId, jobId);

    const updated = this.getJob(tenantId, jobId)!;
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
