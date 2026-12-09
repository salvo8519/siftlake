import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { Response } from 'express';
import { eventBus } from '../server/eventBus.js';

interface MockSseResponse {
  chunks: string[];
  throwOnWrite: boolean;
  res: Response;
}

function createMockSseResponse(throwOnWrite = false): MockSseResponse {
  const mock: MockSseResponse = {
    chunks: [],
    throwOnWrite,
    res: null as unknown as Response,
  };
  mock.res = {
    write(chunk: string) {
      if (mock.throwOnWrite) {
        throw new Error('EPIPE simulated client disconnect');
      }
      mock.chunks.push(chunk);
      return true;
    },
  } as unknown as Response;
  return mock;
}

describe('RealtimeEventBus (SSE)', () => {
  const registeredIds: string[] = [];

  afterEach(() => {
    while (registeredIds.length > 0) {
      const id = registeredIds.pop();
      if (id) eventBus.unregisterClient(id);
    }
  });

  it('registers a client, emits an initial connected event, and cleans up on unregister', () => {
    const mock = createMockSseResponse();
    registeredIds.push('sse-1');
    eventBus.registerClient('sse-1', 'tenant-alpha', 'user-1', mock.res);

    assert.equal(eventBus.getClientCount('tenant-alpha'), 1);
    assert.ok(eventBus.getClientCount() >= 1);

    const payloadText = mock.chunks.join('');
    assert.match(payloadText, /event: connected\n/);
    const dataLine = payloadText.split('\n').find((line) => line.startsWith('data: '));
    assert.ok(dataLine, 'expected SSE data line');
    const parsed = JSON.parse(dataLine.slice(6)) as {
      type: string;
      tenantId: string;
      payload: { clientId: string; activeClients: number };
    };
    assert.equal(parsed.type, 'connected');
    assert.equal(parsed.tenantId, 'tenant-alpha');
    assert.equal(parsed.payload.clientId, 'sse-1');
    assert.equal(parsed.payload.activeClients, 1);

    eventBus.unregisterClient('sse-1');
    assert.equal(eventBus.getClientCount('tenant-alpha'), 0);
  });

  it('strictly isolates published events by tenantId', () => {
    const clientA = createMockSseResponse();
    const clientB = createMockSseResponse();
    registeredIds.push('sse-a', 'sse-b');

    eventBus.registerClient('sse-a', 'tenant-a', 'user-a', clientA.res);
    eventBus.registerClient('sse-b', 'tenant-b', 'user-b', clientB.res);
    clientA.chunks.length = 0;
    clientB.chunks.length = 0;

    eventBus.publish('tenant-a', 'pipeline:completed', { runId: 'run-123', status: 'SUCCESS' });

    assert.ok(clientA.chunks.join('').includes('event: pipeline:completed'));
    assert.ok(clientA.chunks.join('').includes('"runId":"run-123"'));
    assert.equal(clientB.chunks.length, 0, 'tenant-b must never receive tenant-a events');
  });

  it('evicts broken SSE clients automatically when write throws', () => {
    const flaky = createMockSseResponse(false);
    registeredIds.push('sse-flaky');
    eventBus.registerClient('sse-flaky', 'tenant-err', 'user-err', flaky.res);
    assert.equal(eventBus.getClientCount('tenant-err'), 1);

    flaky.throwOnWrite = true;
    eventBus.publish('tenant-err', 'webhook:delivered', { webhookId: 'wh-1' });

    assert.equal(eventBus.getClientCount('tenant-err'), 0, 'broken client should be evicted');
  });
});
