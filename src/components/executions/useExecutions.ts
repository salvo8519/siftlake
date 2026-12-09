import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type { DemoExecutionSummary, DemoRunRecord, DemoRustFSObject } from '../../types/collector';
import { useToast } from '../ui';
import type { ExecutionsPayloadResponse, ExecutionsTab } from './shared';

export function useExecutions({ refreshSignal }: { refreshSignal: number }) {
  const { authFetch, hasPermission } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();

  const isIt = locale === 'it';
  const dateFmt = isIt ? 'it-IT' : 'en-US';
  const canRun = hasPermission('pipeline:run');

  const [data, setData] = useState<ExecutionsPayloadResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningAll, setRunningAll] = useState(false);
  const [confirmRunAllOpen, setConfirmRunAllOpen] = useState(false);
  const [lastExecutions, setLastExecutions] = useState<DemoExecutionSummary[]>([]);

  const [activeTab, setActiveTab] = useState<ExecutionsTab>('runs');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [levelFilter, setLevelFilter] = useState<string>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Read-only Detail Inspector state across all 3 tabs
  const [inspectingRun, setInspectingRun] = useState<DemoRunRecord | null>(null);
  const [inspectingObject, setInspectingObject] = useState<DemoRustFSObject | null>(null);
  const [inspectingLog, setInspectingLog] = useState<Record<string, unknown> | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/sources');
      if (res.ok) {
        const body = (await res.json()) as ExecutionsPayloadResponse;
        setData({
          runs: Array.isArray(body.runs) ? body.runs : [],
          rustfsObjects: Array.isArray(body.rustfsObjects) ? body.rustfsObjects : [],
          logs: Array.isArray(body.logs) ? body.logs : [],
        });
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshSignal]);

  useEffect(() => {
    setPage(1);
  }, [activeTab, search, statusFilter, levelFilter]);

  const handleConfirmRunAll = async () => {
    setRunningAll(true);
    try {
      const res = await authFetch('/api/sources/run-all', { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', body.error ?? `HTTP ${res.status}`);
        return;
      }
      const executions = (Array.isArray(body.executions) ? body.executions : []) as DemoExecutionSummary[];
      setLastExecutions(executions);
      const okCount = executions.filter((ex) => ex.status === 'SUCCESS').length;
      const warnCount = executions.filter((ex) => ex.status === 'PARTIAL' || ex.status === 'FAILED').length;
      pushToast(
        warnCount > 0 ? 'info' : 'success',
        isIt
          ? `Esecuzione completata (${executions.length} sorgenti · ${okCount} OK · ${warnCount} con anomalie).`
          : `Execution completed (${executions.length} sources · ${okCount} OK · ${warnCount} with warnings).`,
      );
      setConfirmRunAllOpen(false);
      await loadData();
    } finally {
      setRunningAll(false);
    }
  };

  const filteredRuns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.runs ?? []).filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.source_id.toLowerCase().includes(q) ||
        r.run_id.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q)
      );
    });
  }, [data, search, statusFilter]);

  const filteredObjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.rustfsObjects ?? []).filter(
      (o) =>
        !q ||
        o.source_id.toLowerCase().includes(q) ||
        o.filename.toLowerCase().includes(q) ||
        o.uri.toLowerCase().includes(q),
    );
  }, [data, search]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [...(data?.logs ?? [])].reverse();
    return list.filter((l) => {
      const lvl = String(l.level ?? 'info').toUpperCase();
      if (levelFilter !== 'ALL' && lvl !== levelFilter) return false;
      if (!q) return true;
      return JSON.stringify(l).toLowerCase().includes(q);
    });
  }, [data, search, levelFilter]);

  const stats = useMemo(() => {
    const runs = data?.runs ?? [];
    return {
      total: runs.length,
      success: runs.filter((r) => r.status === 'SUCCESS').length,
      anomalies: runs.filter((r) => r.status === 'PARTIAL' || r.status === 'FAILED').length,
      archives: data?.rustfsObjects.length ?? 0,
    };
  }, [data]);

  const totalForTab =
    activeTab === 'runs' ? filteredRuns.length : activeTab === 'rustfs' ? filteredObjects.length : filteredLogs.length;

  const startIdx = (page - 1) * pageSize;

  return {
    authFetch,
    hasPermission,
    locale,
    t,
    pushToast,
    isIt,
    dateFmt,
    canRun,
    data,
    setData,
    loading,
    setLoading,
    runningAll,
    setRunningAll,
    confirmRunAllOpen,
    setConfirmRunAllOpen,
    lastExecutions,
    setLastExecutions,
    activeTab,
    setActiveTab,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    levelFilter,
    setLevelFilter,
    page,
    setPage,
    pageSize,
    setPageSize,
    inspectingRun,
    setInspectingRun,
    inspectingObject,
    setInspectingObject,
    inspectingLog,
    setInspectingLog,
    loadData,
    handleConfirmRunAll,
    filteredRuns,
    filteredObjects,
    filteredLogs,
    stats,
    totalForTab,
    startIdx,
    refreshSignal,
  };
}

export type UseExecutionsModel = ReturnType<typeof useExecutions>;
