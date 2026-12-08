import type { Response } from 'express';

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

interface SseClient {
  id: string;
  tenantId: string;
  userId: string;
  res: Response;
}

class RealtimeEventBus {
  private clients = new Map<string, SseClient>();
  private heartbeatTimer: NodeJS.Timeout | null = null;

  public registerClient(id: string, tenantId: string, userId: string, res: Response): void {
    this.clients.set(id, { id, tenantId, userId, res });
    this.ensureHeartbeat();

    this.writeEvent(res, {
      type: 'connected',
      tenantId,
      timestamp: new Date().toISOString(),
      payload: { clientId: id, activeClients: this.getClientCount(tenantId) },
    });
  }

  public unregisterClient(id: string): void {
    this.clients.delete(id);
    if (this.clients.size === 0 && this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  public getClientCount(tenantId?: string): number {
    if (!tenantId) return this.clients.size;
    let count = 0;
    for (const c of this.clients.values()) {
      if (c.tenantId === tenantId) count++;
    }
    return count;
  }

  public publish(tenantId: string, type: ServerEventType, payload: Record<string, unknown> = {}): void {
    const event: ServerEventMessage = {
      type,
      tenantId,
      timestamp: new Date().toISOString(),
      payload,
    };

    for (const [id, client] of this.clients.entries()) {
      if (client.tenantId !== tenantId) continue;
      try {
        this.writeEvent(client.res, event);
      } catch {
        this.clients.delete(id);
      }
    }
  }

  private writeEvent(res: Response, event: ServerEventMessage): void {
    res.write(`event: ${event.type}\n`);
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  }

  private ensureHeartbeat(): void {
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = setInterval(() => {
      for (const [id, client] of this.clients.entries()) {
        try {
          client.res.write(': ping\n\n');
        } catch {
          this.clients.delete(id);
        }
      }
    }, 25000);
    if (typeof this.heartbeatTimer.unref === 'function') {
      this.heartbeatTimer.unref();
    }
  }
}

export const eventBus = new RealtimeEventBus();
