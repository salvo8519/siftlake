import crypto from 'crypto';
import { validateOutboundHttpUrl } from './connectors.js';
import { decryptSecret, encryptSecret, signWebhookPayload } from './crypto.js';
import { DEFAULT_WORKSPACE_ID, getConsoleDb } from './db.js';
import { eventBus } from './eventBus.js';

export type WebhookEventType =
  | 'pipeline.failed'
  | 'pipeline.partial'
  | 'pipeline.completed'
  | 'quarantine.threshold'
  | 'schema.drift'
  | 'quality_gate.failed'
  | 'security.auth_failed';

export const ALL_WEBHOOK_EVENTS: WebhookEventType[] = [
  'pipeline.failed',
  'pipeline.partial',
  'pipeline.completed',
  'quarantine.threshold',
  'schema.drift',
  'quality_gate.failed',
  'security.auth_failed',
];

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

function mapWebhookRow(r: Record<string, unknown>): WebhookRecord {
  let events: WebhookEventType[] = [];
  try {
    const parsed = JSON.parse(String(r.events_json ?? '[]'));
    if (Array.isArray(parsed)) {
      events = parsed.filter((e): e is WebhookEventType => ALL_WEBHOOK_EVENTS.includes(e as WebhookEventType));
    }
  } catch {
    events = [];
  }
  return {
    id: String(r.id),
    tenantId: String(r.tenant_id),
    name: String(r.name),
    url: String(r.url),
    events,
    hasSecret: Boolean(r.secret_enc && String(r.secret_enc).trim().length > 0),
    enabled: Number(r.enabled) === 1,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export class WebhookManager {
  public listWebhooks(tenantId = DEFAULT_WORKSPACE_ID): WebhookRecord[] {
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT * FROM alert_webhooks WHERE tenant_id = ? ORDER BY created_at DESC')
      .all(tenantId) as Array<Record<string, unknown>>;
    return rows.map(mapWebhookRow);
  }

  public getWebhookById(tenantId: string, id: string): (WebhookRecord & { secretEnc: string }) | null {
    const db = getConsoleDb();
    const r = db
      .prepare('SELECT * FROM alert_webhooks WHERE tenant_id = ? AND id = ?')
      .get(tenantId, id) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      ...mapWebhookRow(r),
      secretEnc: String(r.secret_enc ?? ''),
    };
  }

  public createWebhook(
    tenantId: string,
    input: { name: string; url: string; events: WebhookEventType[]; secret?: string; enabled?: boolean },
  ): WebhookRecord {
    const urlCheck = validateOutboundHttpUrl(input.url);
    if (!urlCheck.ok) {
      throw new Error(`URL webhook non consentito: ${urlCheck.reason}`);
    }
    const safeEvents = Array.from(
      new Set(input.events.filter((e): e is WebhookEventType => ALL_WEBHOOK_EVENTS.includes(e))),
    );
    if (safeEvents.length === 0) {
      throw new Error('Seleziona almeno un evento di notifica.');
    }

    const db = getConsoleDb();
    const id = `wh-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const secretEnc = input.secret?.trim() ? encryptSecret(input.secret.trim()) : '';

    db.prepare(
      `INSERT INTO alert_webhooks
        (id, tenant_id, name, url, events_json, secret_enc, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      tenantId,
      input.name.trim(),
      input.url.trim(),
      JSON.stringify(safeEvents),
      secretEnc,
      input.enabled === false ? 0 : 1,
      now,
      now,
    );

    return this.getWebhookById(tenantId, id)!;
  }

  public updateWebhook(
    tenantId: string,
    id: string,
    updates: { name?: string; url?: string; events?: WebhookEventType[]; secret?: string; enabled?: boolean },
  ): WebhookRecord | null {
    const existing = this.getWebhookById(tenantId, id);
    if (!existing) return null;

    const nextUrl = updates.url !== undefined ? updates.url.trim() : existing.url;
    const urlCheck = validateOutboundHttpUrl(nextUrl);
    if (!urlCheck.ok) {
      throw new Error(`URL webhook non consentito: ${urlCheck.reason}`);
    }

    const nextEvents =
      updates.events !== undefined
        ? Array.from(new Set(updates.events.filter((e): e is WebhookEventType => ALL_WEBHOOK_EVENTS.includes(e))))
        : existing.events;
    if (nextEvents.length === 0) {
      throw new Error('Seleziona almeno un evento di notifica.');
    }

    const nextName = updates.name?.trim() || existing.name;
    const nextEnabled = typeof updates.enabled === 'boolean' ? (updates.enabled ? 1 : 0) : existing.enabled ? 1 : 0;
    let nextSecretEnc = existing.secretEnc;
    if (typeof updates.secret === 'string' && updates.secret.trim().length > 0) {
      nextSecretEnc = encryptSecret(updates.secret.trim());
    }

    const now = new Date().toISOString();
    const db = getConsoleDb();
    db.prepare(
      `UPDATE alert_webhooks
       SET name = ?, url = ?, events_json = ?, secret_enc = ?, enabled = ?, updated_at = ?
       WHERE tenant_id = ? AND id = ?`,
    ).run(nextName, nextUrl, JSON.stringify(nextEvents), nextSecretEnc, nextEnabled, now, tenantId, id);

    return this.getWebhookById(tenantId, id);
  }

  public deleteWebhook(tenantId: string, id: string): boolean {
    const db = getConsoleDb();
    const res = db.prepare('DELETE FROM alert_webhooks WHERE tenant_id = ? AND id = ?').run(tenantId, id);
    return Number(res.changes) > 0;
  }

  public listDeliveries(
    tenantId = DEFAULT_WORKSPACE_ID,
    page = 1,
    pageSize = 10,
  ): { items: WebhookDeliveryRecord[]; total: number; page: number; pageSize: number; totalPages: number } {
    const db = getConsoleDb();
    const cntRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM webhook_deliveries WHERE tenant_id = ?')
      .get(tenantId) as { cnt: number };
    const total = Number(cntRow.cnt ?? 0);
    const safeSize = Math.max(1, Math.min(100, pageSize));
    const totalPages = Math.max(1, Math.ceil(total / safeSize));
    const safePage = Math.min(Math.max(1, page), totalPages);
    const offset = (safePage - 1) * safeSize;

    const rows = db
      .prepare(
        `SELECT d.*, COALESCE(w.name, d.webhook_id) AS webhook_name
         FROM webhook_deliveries d
         LEFT JOIN alert_webhooks w ON w.id = d.webhook_id AND w.tenant_id = d.tenant_id
         WHERE d.tenant_id = ?
         ORDER BY d.id DESC
         LIMIT ? OFFSET ?`,
      )
      .all(tenantId, safeSize, offset) as Array<Record<string, unknown>>;

    return {
      items: rows.map((r) => ({
        id: Number(r.id),
        tenantId: String(r.tenant_id),
        webhookId: String(r.webhook_id),
        webhookName: String(r.webhook_name ?? r.webhook_id),
        eventType: String(r.event_type),
        status: String(r.status) as WebhookDeliveryRecord['status'],
        httpStatus: r.http_status === null || r.http_status === undefined ? null : Number(r.http_status),
        latencyMs: Number(r.latency_ms ?? 0),
        errorMessage: r.error_message ? String(r.error_message) : null,
        deliveredAt: String(r.delivered_at),
      })),
      total,
      page: safePage,
      pageSize: safeSize,
      totalPages,
    };
  }

  public async deliverSingle(
    tenantId: string,
    webhook: WebhookRecord & { secretEnc: string },
    eventType: string,
    data: Record<string, unknown>,
  ): Promise<WebhookDeliveryRecord> {
    const db = getConsoleDb();
    const deliveryId = crypto.randomUUID();
    const timestamp = new Date().toISOString();
    const bodyObj = {
      id: deliveryId,
      event: eventType,
      tenant_id: tenantId,
      timestamp,
      data,
    };
    const bodyJson = JSON.stringify(bodyObj);
    const start = Date.now();

    let status: WebhookDeliveryRecord['status'] = 'DELIVERED';
    let httpStatus: number | null = null;
    let errorMessage: string | null = null;

    const urlCheck = validateOutboundHttpUrl(webhook.url);
    if (!urlCheck.ok) {
      status = 'BLOCKED_SSRF';
      errorMessage = urlCheck.reason ?? 'Blocked by SSRF policy';
    } else {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'User-Agent': 'Universal-Data-Collector-Webhook/1.0',
        'X-UDC-Event': eventType,
        'X-UDC-Delivery-Id': deliveryId,
        'X-UDC-Timestamp': timestamp,
      };
      if (webhook.secretEnc) {
        try {
          const plainSecret = decryptSecret(webhook.secretEnc);
          if (plainSecret) {
            headers['X-UDC-Signature-256'] = `sha256=${signWebhookPayload(plainSecret, timestamp, bodyJson)}`;
          }
        } catch {
          // Ignore malformed secret
        }
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const res = await fetch(webhook.url, {
          method: 'POST',
          headers,
          body: bodyJson,
          signal: controller.signal,
        });
        httpStatus = res.status;
        if (!res.ok) {
          status = 'FAILED';
          errorMessage = `HTTP ${res.status} ${res.statusText}`;
        }
      } catch (err) {
        status = 'FAILED';
        errorMessage = err instanceof Error ? err.message : 'Network delivery error';
      } finally {
        clearTimeout(timer);
      }
    }

    const latencyMs = Math.max(1, Date.now() - start);
    const deliveredAt = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO webhook_deliveries
          (tenant_id, webhook_id, event_type, status, http_status, latency_ms, payload_preview, error_message, delivered_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        tenantId,
        webhook.id,
        eventType,
        status,
        httpStatus,
        latencyMs,
        bodyJson.slice(0, 500),
        errorMessage,
        deliveredAt,
      );

    const record: WebhookDeliveryRecord = {
      id: Number(info.lastInsertRowid),
      tenantId,
      webhookId: webhook.id,
      webhookName: webhook.name,
      eventType,
      status,
      httpStatus,
      latencyMs,
      errorMessage,
      deliveredAt,
    };

    eventBus.publish(tenantId, 'webhook:delivered', {
      webhookId: webhook.id,
      eventType,
      status,
      httpStatus,
    });

    return record;
  }

  public async dispatchEvent(
    tenantId: string,
    eventType: WebhookEventType,
    data: Record<string, unknown>,
  ): Promise<void> {
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT * FROM alert_webhooks WHERE tenant_id = ? AND enabled = 1')
      .all(tenantId) as Array<Record<string, unknown>>;

    const matching = rows
      .map((r) => ({ ...mapWebhookRow(r), secretEnc: String(r.secret_enc ?? '') }))
      .filter((w) => w.events.includes(eventType));

    if (matching.length === 0) return;

    await Promise.allSettled(
      matching.map((wh) => this.deliverSingle(tenantId, wh, eventType, data)),
    );
  }
}

export const webhookManager = new WebhookManager();
