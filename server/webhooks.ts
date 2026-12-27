import crypto from 'crypto';
import type { WebhookDeliveryRecord, WebhookEventType, WebhookRecord } from '../shared/types/api.js';
import { SsrfRedirectBlockedError, safeFollowFetch, validateOutboundHttpUrl } from './connectors.js';
import { decryptSecret, encryptSecret, signWebhookPayload } from './crypto.js';
import { DEFAULT_WORKSPACE_ID } from './db/migrate.js';
import { toIso } from './db/repositories/utils.js';
import { type WebhookDbRow, webhooksRepo } from './db/repositories/webhooksRepo.js';
import { eventBus } from './eventBus.js';

export type { WebhookDeliveryRecord, WebhookEventType, WebhookRecord };

export const ALL_WEBHOOK_EVENTS: WebhookEventType[] = [
  'pipeline.failed',
  'pipeline.partial',
  'pipeline.completed',
  'quarantine.threshold',
  'schema.drift',
  'quality_gate.failed',
  'security.auth_failed',
];

function mapWebhookRow(r: WebhookDbRow): WebhookRecord {
  const events = Array.isArray(r.events)
    ? r.events.filter((e): e is WebhookEventType => ALL_WEBHOOK_EVENTS.includes(e as WebhookEventType))
    : [];
  return {
    id: r.id,
    tenantId: r.tenantId,
    name: r.name,
    url: r.url,
    events,
    hasSecret: Boolean(r.secretEnc && r.secretEnc.trim().length > 0),
    enabled: Boolean(r.enabled),
    createdAt: toIso(r.createdAt),
    updatedAt: toIso(r.updatedAt),
  };
}

export class WebhookManager {
  public async listWebhooks(tenantId = DEFAULT_WORKSPACE_ID): Promise<WebhookRecord[]> {
    const rows = await webhooksRepo.list(tenantId);
    return rows.map(mapWebhookRow);
  }

  public async getWebhookById(tenantId: string, id: string): Promise<(WebhookRecord & { secretEnc: string }) | null> {
    const r = await webhooksRepo.getById(tenantId, id);
    if (!r) return null;
    return {
      ...mapWebhookRow(r),
      secretEnc: r.secretEnc ?? '',
    };
  }

  public async createWebhook(
    tenantId: string,
    input: { name: string; url: string; events: WebhookEventType[]; secret?: string; enabled?: boolean },
  ): Promise<WebhookRecord> {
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

    const id = `wh-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date();
    const secretEnc = input.secret?.trim() ? encryptSecret(input.secret.trim()) : '';

    const inserted = await webhooksRepo.insert(tenantId, {
      id,
      name: input.name.trim(),
      url: input.url.trim(),
      events: safeEvents,
      secretEnc,
      enabled: input.enabled !== false,
      now,
    });

    return mapWebhookRow(inserted);
  }

  public async updateWebhook(
    tenantId: string,
    id: string,
    updates: { name?: string; url?: string; events?: WebhookEventType[]; secret?: string; enabled?: boolean },
  ): Promise<WebhookRecord | null> {
    const existing = await this.getWebhookById(tenantId, id);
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
    const nextEnabled = typeof updates.enabled === 'boolean' ? updates.enabled : existing.enabled;
    let nextSecretEnc = existing.secretEnc;
    if (typeof updates.secret === 'string' && updates.secret.trim().length > 0) {
      nextSecretEnc = encryptSecret(updates.secret.trim());
    }

    const updated = await webhooksRepo.update(tenantId, id, {
      name: nextName,
      url: nextUrl,
      events: nextEvents,
      secretEnc: nextSecretEnc,
      enabled: nextEnabled,
      now: new Date(),
    });

    return updated ? mapWebhookRow(updated) : null;
  }

  public async deleteWebhook(tenantId: string, id: string): Promise<boolean> {
    return webhooksRepo.delete(tenantId, id);
  }

  public async listDeliveries(
    tenantId = DEFAULT_WORKSPACE_ID,
    page = 1,
    pageSize = 10,
  ): Promise<{ items: WebhookDeliveryRecord[]; total: number; page: number; pageSize: number; totalPages: number }> {
    const result = await webhooksRepo.listDeliveries(tenantId, page, pageSize);
    return {
      items: result.rows.map((r) => ({
        id: Number(r.id),
        tenantId: r.tenantId,
        webhookId: r.webhookId,
        webhookName: r.webhookName,
        eventType: r.eventType,
        status: r.status as WebhookDeliveryRecord['status'],
        httpStatus: r.httpStatus ?? null,
        latencyMs: Number(r.latencyMs ?? 0),
        errorMessage: r.errorMessage ?? null,
        deliveredAt: toIso(r.deliveredAt),
      })),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      totalPages: result.totalPages,
    };
  }

  public async deliverSingle(
    tenantId: string,
    webhook: WebhookRecord & { secretEnc: string },
    eventType: string,
    data: Record<string, unknown>,
  ): Promise<WebhookDeliveryRecord> {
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
        const { response: res } = await safeFollowFetch(
          webhook.url,
          {
            method: 'POST',
            headers,
            body: bodyJson,
            signal: controller.signal,
          },
          2,
        );
        httpStatus = res.status;
        if (!res.ok) {
          status = 'FAILED';
          errorMessage = `HTTP ${res.status} ${res.statusText}`;
        }
      } catch (err) {
        if (err instanceof SsrfRedirectBlockedError) {
          status = 'BLOCKED_SSRF';
          errorMessage = err.message;
        } else {
          status = 'FAILED';
          errorMessage = err instanceof Error ? err.message : 'Network delivery error';
        }
      } finally {
        clearTimeout(timer);
      }
    }

    const latencyMs = Math.max(1, Date.now() - start);
    const deliveredAt = new Date();
    const inserted = await webhooksRepo.recordDelivery(tenantId, {
      webhookId: webhook.id,
      eventType,
      status,
      httpStatus,
      latencyMs,
      payloadPreview: bodyJson.slice(0, 500),
      errorMessage,
      deliveredAt,
    });

    const record: WebhookDeliveryRecord = {
      id: Number(inserted.id),
      tenantId,
      webhookId: webhook.id,
      webhookName: webhook.name,
      eventType,
      status,
      httpStatus,
      latencyMs,
      errorMessage,
      deliveredAt: toIso(inserted.deliveredAt),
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
    const rows = await webhooksRepo.listEnabled(tenantId);

    const matching = rows
      .map((r) => ({ ...mapWebhookRow(r), secretEnc: r.secretEnc ?? '' }))
      .filter((w) => w.events.includes(eventType));

    if (matching.length === 0) return;

    await Promise.allSettled(matching.map((wh) => this.deliverSingle(tenantId, wh, eventType, data)));
  }
}

export const webhookManager = new WebhookManager();
