import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import { useEventStream } from '../../realtime/EventStreamContext';
import type { DashboardSourceHealth, DashboardSummaryResponse } from '../../types/collector';
import { useToast } from '../ui';
import { type DashboardViewProps, POLL_INTERVAL_MS, POLL_INTERVAL_SECONDS, RING_CIRCUMFERENCE } from './shared';

export function useDashboard({ onNavigate, refreshSignal }: DashboardViewProps) {
  const { authFetch, hasPermission } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();
  const { runningSourceIds, schedulerStatus } = useEventStream();
  const [data, setData] = useState<DashboardSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [sourcesPage, setSourcesPage] = useState(1);
  const [sourcesPageSize, setSourcesPageSize] = useState(10);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [inspectingSource, setInspectingSource] = useState<DashboardSourceHealth | null>(null);

  // 30-second auto-refresh polling state
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);
  const nextRefreshAtRef = useRef<number>(Date.now() + POLL_INTERVAL_MS);
  const [nextRefreshAt, setNextRefreshAt] = useState<number>(() => nextRefreshAtRef.current);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(POLL_INTERVAL_SECONDS);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const inFlightRef = useRef(false);

  const canRun = hasPermission('pipeline:run');
  const canManage = hasPermission('connections:manage');
  const dateFmt = locale === 'it' ? 'it-IT' : 'en-US';

  const resetPollTimer = useCallback(() => {
    const next = Date.now() + POLL_INTERVAL_MS;
    nextRefreshAtRef.current = next;
    setNextRefreshAt(next);
    setSecondsRemaining(POLL_INTERVAL_SECONDS);
  }, []);

  const loadSummary = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    try {
      const res = await authFetch('/api/dashboard/summary');
      const body = (await res.json()) as DashboardSummaryResponse;
      if (res.ok) {
        setData(body);
        setLastUpdatedAt(new Date());
      }
    } catch {
      // Preserve last loaded snapshot if a transient polling fetch fails
    } finally {
      inFlightRef.current = false;
      setLoading(false);
      resetPollTimer();
    }
  }, [authFetch, resetPollTimer]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, refreshSignal]);

  useEffect(() => {
    if (!autoRefreshEnabled) return;

    const tick = () => {
      if (document.visibilityState === 'hidden') return;
      const msLeft = nextRefreshAtRef.current - Date.now();
      if (msLeft <= 0) {
        if (!inFlightRef.current) {
          void loadSummary();
        }
        setSecondsRemaining(0);
        return;
      }
      setSecondsRemaining(Math.min(POLL_INTERVAL_SECONDS, Math.ceil(msLeft / 1000)));
    };

    const intervalId = window.setInterval(tick, 1000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [autoRefreshEnabled, loadSummary]);

  const toggleAutoRefresh = () => {
    setAutoRefreshEnabled((prev) => {
      const next = !prev;
      if (next) {
        resetPollTimer();
      }
      return next;
    });
  };

  const handleRunSource = async (sourceId: string) => {
    setRunningId(sourceId);
    try {
      const res = await authFetch(`/api/sources/${encodeURIComponent(sourceId)}/run`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', body.error ?? `HTTP ${res.status}`);
        return;
      }
      pushToast('success', `${sourceId}: ${body.execution?.status ?? 'OK'}`);
      await loadSummary();
    } finally {
      setRunningId(null);
    }
  };

  const pagedSources = useMemo(() => {
    if (!data) return [];
    const start = (sourcesPage - 1) * sourcesPageSize;
    return data.sourceHealth.slice(start, start + sourcesPageSize);
  }, [data, sourcesPage, sourcesPageSize]);

  const nextRefreshClock = useMemo(
    () =>
      new Date(nextRefreshAt).toLocaleTimeString(dateFmt, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    [nextRefreshAt, dateFmt],
  );

  const lastUpdatedClock = useMemo(
    () =>
      lastUpdatedAt
        ? lastUpdatedAt.toLocaleTimeString(dateFmt, {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        : null,
    [lastUpdatedAt, dateFmt],
  );

  const kpis = data?.kpis;
  const chartItems = data?.recentRunsChart ?? [];
  const maxBar = Math.max(1, ...chartItems.map((c) => Math.max(1, c.rowsValid + c.rowsQuarantined)));

  const progressRatio = autoRefreshEnabled ? Math.max(0, Math.min(1, secondsRemaining / POLL_INTERVAL_SECONDS)) : 0;
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progressRatio);

  return {
    authFetch,
    hasPermission,
    locale,
    t,
    pushToast,
    runningSourceIds,
    schedulerStatus,
    data,
    setData,
    loading,
    setLoading,
    runningId,
    setRunningId,
    sourcesPage,
    setSourcesPage,
    sourcesPageSize,
    setSourcesPageSize,
    wizardOpen,
    setWizardOpen,
    inspectingSource,
    setInspectingSource,
    autoRefreshEnabled,
    setAutoRefreshEnabled,
    nextRefreshAtRef,
    nextRefreshAt,
    setNextRefreshAt,
    secondsRemaining,
    setSecondsRemaining,
    lastUpdatedAt,
    setLastUpdatedAt,
    inFlightRef,
    canRun,
    canManage,
    dateFmt,
    resetPollTimer,
    loadSummary,
    toggleAutoRefresh,
    handleRunSource,
    pagedSources,
    nextRefreshClock,
    lastUpdatedClock,
    kpis,
    chartItems,
    maxBar,
    progressRatio,
    strokeDashoffset,
    onNavigate,
    refreshSignal,
  };
}

export type UseDashboardModel = ReturnType<typeof useDashboard>;
