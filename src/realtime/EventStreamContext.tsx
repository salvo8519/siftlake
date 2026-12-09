import type React from 'react';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import type { SchedulerStatusSnapshot, ServerEventMessage, ServerEventType } from '../types/collector';

interface EventStreamContextValue {
  connected: boolean;
  eventTick: number;
  lastEvent: ServerEventMessage | null;
  runningSourceIds: Set<string>;
  schedulerStatus: SchedulerStatusSnapshot | null;
  refreshSchedulerStatus: () => Promise<void>;
  toggleScheduler: (enabled?: boolean) => Promise<SchedulerStatusSnapshot | null>;
}

const EventStreamContext = createContext<EventStreamContextValue | undefined>(undefined);

const EVENT_TYPES: ServerEventType[] = [
  'connected',
  'pipeline:started',
  'pipeline:completed',
  'source:changed',
  'quarantine:changed',
  'scheduler:updated',
  'audit:recorded',
  'worker_queue_updated',
];

export function EventStreamProvider({ children }: { children: React.ReactNode }) {
  const { user, authFetch } = useAuth();
  const [connected, setConnected] = useState<boolean>(false);
  const [eventTick, setEventTick] = useState<number>(0);
  const [lastEvent, setLastEvent] = useState<ServerEventMessage | null>(null);
  const [runningSourceIds, setRunningSourceIds] = useState<Set<string>>(() => new Set());
  const [schedulerStatus, setSchedulerStatus] = useState<SchedulerStatusSnapshot | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const refreshSchedulerStatus = useCallback(async () => {
    if (!user) return;
    try {
      const res = await authFetch('/api/scheduler/status');
      if (res.ok) {
        const data = (await res.json()) as SchedulerStatusSnapshot;
        setSchedulerStatus(data);
      }
    } catch {
      // Ignore transient network errors
    }
  }, [user, authFetch]);

  const toggleScheduler = useCallback(
    async (enabled?: boolean): Promise<SchedulerStatusSnapshot | null> => {
      if (!user) return null;
      const res = await authFetch('/api/scheduler/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(typeof enabled === 'boolean' ? { enabled } : {}),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error ?? `HTTP ${res.status}`);
      }
      const data = (await res.json()) as SchedulerStatusSnapshot;
      setSchedulerStatus(data);
      return data;
    },
    [user, authFetch],
  );

  useEffect(() => {
    if (!user) {
      setConnected(false);
      setRunningSourceIds(new Set());
      setSchedulerStatus(null);
      return;
    }

    void refreshSchedulerStatus();

    let closed = false;
    let source: EventSource | null = null;

    const connect = () => {
      if (closed) return;
      try {
        source = new EventSource('/api/events', { withCredentials: true });
      } catch {
        setConnected(false);
        return;
      }

      source.onopen = () => {
        setConnected(true);
      };

      const handleTypedEvent = (ev: MessageEvent) => {
        try {
          const msg = JSON.parse(String(ev.data)) as ServerEventMessage;
          setLastEvent(msg);

          if (msg.type === 'connected') {
            setConnected(true);
            return;
          }

          if (msg.type === 'pipeline:started') {
            const sid = typeof msg.payload?.sourceId === 'string' ? msg.payload.sourceId : '';
            if (sid) {
              setRunningSourceIds((prev) => {
                const next = new Set(prev);
                next.add(sid);
                return next;
              });
            }
            return;
          }

          if (msg.type === 'pipeline:completed') {
            const sid = typeof msg.payload?.sourceId === 'string' ? msg.payload.sourceId : '';
            if (sid) {
              setRunningSourceIds((prev) => {
                if (!prev.has(sid)) return prev;
                const next = new Set(prev);
                next.delete(sid);
                return next;
              });
            }
            setEventTick((t) => t + 1);
            return;
          }

          if (msg.type === 'source:changed' || msg.type === 'scheduler:updated') {
            void refreshSchedulerStatus();
            setEventTick((t) => t + 1);
            return;
          }

          if (
            msg.type === 'quarantine:changed' ||
            msg.type === 'audit:recorded' ||
            msg.type === 'worker_queue_updated'
          ) {
            setEventTick((t) => t + 1);
          }
        } catch {
          // Ignore malformed event
        }
      };

      for (const evtName of EVENT_TYPES) {
        source.addEventListener(evtName, handleTypedEvent as EventListener);
      }

      source.onerror = () => {
        setConnected(false);
        if (source) {
          source.close();
          source = null;
        }
        if (!closed) {
          reconnectTimerRef.current = window.setTimeout(connect, 4000);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (source) {
        source.close();
      }
    };
  }, [user, refreshSchedulerStatus]);

  return (
    <EventStreamContext.Provider
      value={{
        connected,
        eventTick,
        lastEvent,
        runningSourceIds,
        schedulerStatus,
        refreshSchedulerStatus,
        toggleScheduler,
      }}
    >
      {children}
    </EventStreamContext.Provider>
  );
}

export function useEventStream(): EventStreamContextValue {
  const ctx = useContext(EventStreamContext);
  if (!ctx) {
    throw new Error('useEventStream must be used within EventStreamProvider');
  }
  return ctx;
}
