import { Activity, AlertTriangle, CheckCircle2, HardDrive, Play, RefreshCw, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import type { DemoExecutionSummary, DemoRunRecord, DemoRustFSObject } from '../types/collector';
import { formatBytes, formatEngineComponent, formatRunStatus } from '../utils/formatters';
import {
  Button,
  ConfirmModal,
  DetailCodeBlock,
  DetailField,
  DetailGrid,
  DetailSection,
  DetailStatus,
  FormInput,
  FormSelect,
  PageHeader,
  RightDrawer,
  SectionCard,
  StatCard,
  TablePagination,
  useToast,
} from './ui';

interface ExecutionsPayloadResponse {
  runs: DemoRunRecord[];
  rustfsObjects: DemoRustFSObject[];
  logs: Array<Record<string, unknown>>;
}

type ExecutionsTab = 'runs' | 'rustfs' | 'logs';

function statusClass(status: string): string {
  if (status === 'SUCCESS') return 'text-emerald-700 dark:text-emerald-400';
  if (status === 'PARTIAL') return 'text-amber-700 dark:text-amber-400';
  if (status === 'FAILED') return 'text-red-700 dark:text-red-400';
  if (status === 'SKIPPED') return 'text-slate-500 dark:text-slate-400';
  return 'text-slate-400 dark:text-slate-500';
}

export function ExecutionsView({ refreshSignal }: { refreshSignal: number }) {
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

  return (
    <div className="space-y-5">
      <PageHeader
        title={t.titles.executions}
        subtitle={
          isIt
            ? 'Monitoraggio esecuzioni, archivio raw S3 immutabile e log strutturati del motore di raccolta.'
            : 'Execution ledger, immutable raw S3 archive, and structured collector engine logs.'
        }
        actions={
          <>
            <Button variant="secondary" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => void loadData()}>
              {t.common.refresh}
            </Button>
            {canRun && (
              <Button
                variant="primary"
                disabled={runningAll}
                icon={<Play className="h-3.5 w-3.5" />}
                onClick={() => setConfirmRunAllOpen(true)}
              >
                {isIt ? 'Esegui tutte' : 'Run all'}
              </Button>
            )}
          </>
        }
      />

      {/* Execution KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label={isIt ? 'Esecuzioni registrate' : 'Recorded Runs'}
          icon={<Activity className="h-4 w-4" />}
          value={<span className="font-mono">{stats.total.toLocaleString(dateFmt)}</span>}
        />
        <StatCard
          label={isIt ? 'Completate' : 'Completed'}
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="success"
          value={<span className="font-mono">{stats.success.toLocaleString(dateFmt)}</span>}
        />
        <StatCard
          label={isIt ? 'Parziali / Fallite' : 'Partial / Failed'}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone={stats.anomalies > 0 ? 'warning' : 'default'}
          value={<span className="font-mono">{stats.anomalies.toLocaleString(dateFmt)}</span>}
        />
        <StatCard
          label={isIt ? 'File archiviati S3' : 'Archived S3 Files'}
          icon={<HardDrive className="h-4 w-4" />}
          value={<span className="font-mono">{stats.archives.toLocaleString(dateFmt)}</span>}
        />
      </div>

      {/* Latest Manual Batch Banner */}
      {lastExecutions.length > 0 && (
        <SectionCard
          title={t.sources.lastExecTitle}
          actions={
            <button
              type="button"
              onClick={() => setLastExecutions([])}
              className="text-[11px] text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200"
            >
              {t.common.close}
            </button>
          }
        >
          <div className="-my-1 divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
            {lastExecutions.map((ex) => (
              <div key={ex.runId} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-xs">
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{ex.sourceId}</span>
                  <span className={`font-semibold ${statusClass(ex.status)}`}>{ex.status}</span>
                  <span className="text-slate-400 dark:text-slate-500">{ex.runId.slice(0, 8)}</span>
                </div>
                <span className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {ex.stages[ex.stages.length - 1]?.detail ?? ''}
                </span>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {/* Main Monitoring Card (Runs / S3 Archive / Engine Logs) */}
      <SectionCard noPadding overflowHidden>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dde3ec] px-4 dark:border-[#293545]">
          <div className="flex items-center gap-1 overflow-x-auto">
            {(
              [
                { id: 'runs', label: t.sources.tabRuns, count: data?.runs.length ?? 0 },
                { id: 'rustfs', label: t.sources.tabRustfs, count: data?.rustfsObjects.length ?? 0 },
                { id: 'logs', label: t.sources.tabLogs, count: data?.logs.length ?? 0 },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`border-b-2 px-3 py-3 text-xs font-medium whitespace-nowrap transition-colors ${
                  activeTab === tab.id
                    ? 'border-blue-700 font-semibold text-blue-700 dark:border-blue-500 dark:text-blue-400'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
                <span className="ml-1.5 font-mono text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          <div className="my-2 flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {activeTab === 'runs' && (
              <FormSelect
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="!w-auto min-w-[130px]"
              >
                <option value="ALL">{isIt ? 'Tutti gli esiti' : 'All outcomes'}</option>
                <option value="SUCCESS">{formatRunStatus('SUCCESS', locale)}</option>
                <option value="PARTIAL">{formatRunStatus('PARTIAL', locale)}</option>
                <option value="FAILED">{formatRunStatus('FAILED', locale)}</option>
                <option value="SKIPPED">{formatRunStatus('SKIPPED', locale)}</option>
              </FormSelect>
            )}
            {activeTab === 'logs' && (
              <FormSelect
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value)}
                className="!w-auto min-w-[120px]"
              >
                <option value="ALL">{isIt ? 'Tutti i livelli' : 'All levels'}</option>
                <option value="INFO">INFO</option>
                <option value="WARN">WARN</option>
                <option value="ERROR">ERROR</option>
              </FormSelect>
            )}
            <div className="relative flex-1 sm:w-60 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
              <FormInput
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isIt ? 'Cerca run, sorgente o messaggio...' : 'Search run, source, or log...'}
                className="pl-8"
              />
            </div>
          </div>
        </div>

        {loading && !data ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : activeTab === 'runs' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dde3ec] bg-[#eef2f6]/80 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:border-[#293545] dark:bg-[#1e2733]/90 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5">{isIt ? 'ID Esecuzione' : 'Run ID'}</th>
                  <th className="px-4 py-2.5">{t.sources.colSource}</th>
                  <th className="px-4 py-2.5">{t.sources.colStatus}</th>
                  <th className="px-4 py-2.5 text-right">{isIt ? 'Righe elaborate' : 'Processed Rows'}</th>
                  <th className="px-4 py-2.5">{t.sources.colFinished}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {filteredRuns.slice(startIdx, startIdx + pageSize).map((r) => (
                  <tr
                    key={r.run_id}
                    onClick={() => setInspectingRun(r)}
                    className="cursor-pointer transition-colors hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]"
                  >
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                      {r.run_id.slice(0, 12)}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] font-medium text-slate-900 dark:text-slate-100">
                      {r.source_id}
                    </td>
                    <td className={`px-4 py-2.5 text-[11px] font-semibold ${statusClass(r.status)}`}>
                      {formatRunStatus(r.status, locale)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-[11px] tabular-nums">
                      <span className="text-slate-700 dark:text-slate-200">{r.rows_valid.toLocaleString(dateFmt)}</span>
                      <span className="text-slate-400 dark:text-slate-500">
                        {' '}
                        / {r.rows_read.toLocaleString(dateFmt)} {isIt ? 'valide' : 'valid'}
                      </span>
                      {r.rows_quarantined > 0 && (
                        <span className="ml-1.5 font-semibold text-amber-700 dark:text-amber-400">
                          · {r.rows_quarantined.toLocaleString(dateFmt)} {isIt ? 'quar.' : 'quar.'}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap dark:text-slate-400">
                      {new Date(r.finished_at).toLocaleString(dateFmt)}
                    </td>
                  </tr>
                ))}
                {filteredRuns.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                      {t.common.noData}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : activeTab === 'rustfs' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dde3ec] bg-[#eef2f6]/80 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:border-[#293545] dark:bg-[#1e2733]/90 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5">{t.sources.colSource}</th>
                  <th className="px-4 py-2.5">{isIt ? 'File archiviato' : 'Archived File'}</th>
                  <th className="px-4 py-2.5 text-right">{isIt ? 'Dimensione' : 'Size'}</th>
                  <th className="px-4 py-2.5">{isIt ? 'Archiviato il' : 'Archived At'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {filteredObjects.slice(startIdx, startIdx + pageSize).map((obj) => (
                  <tr
                    key={obj.uri}
                    onClick={() => setInspectingObject(obj)}
                    className="cursor-pointer transition-colors hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]"
                  >
                    <td className="px-4 py-2.5 font-mono text-[11px] font-medium text-slate-900 dark:text-slate-100">
                      {obj.source_id}
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-slate-800 dark:text-slate-200">{obj.filename}</p>
                      <p className="max-w-md truncate font-mono text-[10px] text-slate-400 dark:text-slate-500">
                        {obj.uri}
                      </p>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap dark:text-slate-300">
                      {formatBytes(obj.sizeBytes, locale)}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap dark:text-slate-400">
                      {new Date(obj.uploadedAt).toLocaleString(dateFmt)}
                    </td>
                  </tr>
                ))}
                {filteredObjects.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                      {t.common.noData}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dde3ec] bg-[#eef2f6]/80 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:border-[#293545] dark:bg-[#1e2733]/90 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5">{isIt ? 'Ora' : 'Time'}</th>
                  <th className="px-4 py-2.5">{isIt ? 'Livello' : 'Level'}</th>
                  <th className="px-4 py-2.5">{isIt ? 'Componente' : 'Component'}</th>
                  <th className="px-4 py-2.5">{t.sources.colSource}</th>
                  <th className="px-4 py-2.5">{isIt ? 'Messaggio' : 'Message'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {filteredLogs.slice(startIdx, startIdx + pageSize).map((log, idx) => {
                  const lvl = String(log.level ?? 'info');
                  return (
                    <tr
                      key={`${String(log.timestamp)}-${idx}`}
                      onClick={() => setInspectingLog(log)}
                      className="cursor-pointer transition-colors hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]"
                    >
                      <td className="px-4 py-2 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap dark:text-slate-400">
                        {log.timestamp ? new Date(String(log.timestamp)).toLocaleTimeString(dateFmt) : '—'}
                      </td>
                      <td
                        className={`px-4 py-2 font-mono text-[11px] font-semibold uppercase ${
                          lvl === 'error'
                            ? 'text-red-700 dark:text-red-400'
                            : lvl === 'warn'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {lvl}
                      </td>
                      <td className="px-4 py-2 text-[11px] text-slate-700 dark:text-slate-300">
                        {formatEngineComponent(String(log.component ?? ''), locale)}
                      </td>
                      <td className="px-4 py-2 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                        {String(log.source_id ?? '—')}
                      </td>
                      <td className="px-4 py-2 text-xs text-slate-800 dark:text-slate-200">{String(log.msg ?? '')}</td>
                    </tr>
                  );
                })}
                {filteredLogs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                      {t.common.noData}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <TablePagination
          totalItems={totalForTab}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      </SectionCard>

      {/* Safe Confirmation Modal for Manual Bulk Execution */}
      <ConfirmModal
        open={confirmRunAllOpen}
        onClose={() => setConfirmRunAllOpen(false)}
        onConfirm={() => void handleConfirmRunAll()}
        title={isIt ? 'Eseguire tutte le sorgenti attive?' : 'Run all active sources?'}
        description={
          isIt
            ? 'Questa operazione avvia manualmente il ciclo completo di estrazione, validazione e archiviazione raw su tutte le sorgenti attive.'
            : 'This will manually trigger the full extraction, validation, and raw archiving cycle across all active sources.'
        }
        confirmLabel={isIt ? 'Avvia esecuzione' : 'Start execution'}
        cancelLabel={t.common.cancel}
        tone="primary"
        busy={runningAll}
      />

      {/* Read-only Run Detail Inspector */}
      <RightDrawer
        open={Boolean(inspectingRun)}
        onClose={() => setInspectingRun(null)}
        title={inspectingRun ? `Run · ${inspectingRun.run_id.slice(0, 12)}` : 'Run Detail'}
        subtitle={inspectingRun ? inspectingRun.source_id : undefined}
        footer={
          <Button variant="secondary" onClick={() => setInspectingRun(null)}>
            {t.common.close}
          </Button>
        }
      >
        {inspectingRun &&
          (() => {
            const durationMs =
              inspectingRun.started_at && inspectingRun.finished_at
                ? Math.max(
                    0,
                    new Date(inspectingRun.finished_at).getTime() - new Date(inspectingRun.started_at).getTime(),
                  )
                : null;
            return (
              <div className="space-y-5">
                <DetailSection title={isIt ? 'Esito & Identità' : 'Outcome & Identity'}>
                  <DetailGrid>
                    <DetailField
                      label="Run ID"
                      value={inspectingRun.run_id}
                      mono
                      copyValue={inspectingRun.run_id}
                      fullWidth
                    />
                    <DetailField
                      label={t.sources.colSource}
                      value={inspectingRun.source_id}
                      mono
                      copyValue={inspectingRun.source_id}
                    />
                    <DetailField
                      label={t.sources.colStatus}
                      value={
                        <DetailStatus
                          tone={
                            inspectingRun.status === 'SUCCESS'
                              ? 'emerald'
                              : inspectingRun.status === 'PARTIAL'
                                ? 'amber'
                                : inspectingRun.status === 'FAILED'
                                  ? 'red'
                                  : 'slate'
                          }
                          label={formatRunStatus(inspectingRun.status, locale)}
                        />
                      }
                    />
                    <DetailField
                      label={isIt ? 'Avviato il' : 'Started At'}
                      value={new Date(inspectingRun.started_at).toLocaleString(dateFmt)}
                      mono
                    />
                    <DetailField
                      label={t.sources.colFinished}
                      value={new Date(inspectingRun.finished_at).toLocaleString(dateFmt)}
                      mono
                    />
                    <DetailField
                      label={isIt ? 'Durata' : 'Duration'}
                      value={durationMs !== null ? `${durationMs} ms` : undefined}
                      mono
                    />
                  </DetailGrid>
                </DetailSection>

                <DetailSection
                  title={isIt ? 'Metriche & Integrità' : 'Metrics & Integrity'}
                  noDivider={!inspectingRun.error_summary}
                >
                  <DetailGrid>
                    <DetailField
                      label={isIt ? 'Righe lette' : 'Rows Read'}
                      value={inspectingRun.rows_read.toLocaleString(dateFmt)}
                      mono
                    />
                    <DetailField
                      label={isIt ? 'Righe valide' : 'Rows Valid'}
                      value={inspectingRun.rows_valid.toLocaleString(dateFmt)}
                      mono
                    />
                    <DetailField
                      label={isIt ? 'In quarantena' : 'Quarantined'}
                      value={inspectingRun.rows_quarantined.toLocaleString(dateFmt)}
                      mono
                      valueClassName={
                        inspectingRun.rows_quarantined > 0 ? 'font-semibold text-amber-700 dark:text-amber-400' : ''
                      }
                    />
                    <DetailField
                      label={isIt ? 'Impronta file (SHA-256)' : 'Payload SHA-256'}
                      value={inspectingRun.payload_sha256}
                      mono
                      copyValue={inspectingRun.payload_sha256}
                      fullWidth
                    />
                  </DetailGrid>
                </DetailSection>

                {inspectingRun.error_summary && (
                  <DetailSection title={isIt ? 'Dettaglio Errore' : 'Error Summary'} noDivider>
                    <DetailCodeBlock content={inspectingRun.error_summary} />
                  </DetailSection>
                )}
              </div>
            );
          })()}
      </RightDrawer>

      {/* Read-only S3 Raw Object Inspector */}
      <RightDrawer
        open={Boolean(inspectingObject)}
        onClose={() => setInspectingObject(null)}
        title={inspectingObject?.filename ?? (isIt ? 'Oggetto Archivio S3' : 'S3 Archive Object')}
        subtitle={inspectingObject?.source_id}
        footer={
          <Button variant="secondary" onClick={() => setInspectingObject(null)}>
            {t.common.close}
          </Button>
        }
      >
        {inspectingObject && (
          <div className="space-y-5">
            <DetailSection title={isIt ? 'Metadati Oggetto' : 'Object Metadata'} noDivider={!inspectingObject.preview}>
              <DetailGrid>
                <DetailField
                  label="URI S3"
                  value={inspectingObject.uri}
                  mono
                  copyValue={inspectingObject.uri}
                  fullWidth
                />
                <DetailField label="Bucket" value={inspectingObject.bucket} mono />
                <DetailField label={t.sources.colSource} value={inspectingObject.source_id} mono />
                <DetailField
                  label={isIt ? 'ID Esecuzione' : 'Run ID'}
                  value={inspectingObject.run_id}
                  mono
                  copyValue={inspectingObject.run_id}
                  fullWidth
                />
                <DetailField
                  label={isIt ? 'Dimensione' : 'Size'}
                  value={formatBytes(inspectingObject.sizeBytes, locale)}
                  mono
                />
                <DetailField
                  label={isIt ? 'Archiviato il' : 'Uploaded At'}
                  value={new Date(inspectingObject.uploadedAt).toLocaleString(dateFmt)}
                  mono
                />
                <DetailField
                  label="SHA-256"
                  value={inspectingObject.sha256}
                  mono
                  copyValue={inspectingObject.sha256}
                  fullWidth
                />
              </DetailGrid>
            </DetailSection>
            {inspectingObject.preview && (
              <DetailSection title={isIt ? 'Anteprima Contenuto' : 'Content Preview'} noDivider>
                <DetailCodeBlock content={inspectingObject.preview} />
              </DetailSection>
            )}
          </div>
        )}
      </RightDrawer>

      {/* Read-only Engine Log Inspector */}
      <RightDrawer
        open={Boolean(inspectingLog)}
        onClose={() => setInspectingLog(null)}
        title={isIt ? 'Dettaglio Log Motore' : 'Engine Log Entry'}
        subtitle={
          inspectingLog
            ? `${formatEngineComponent(String(inspectingLog.component ?? ''), locale)} · ${String(inspectingLog.level ?? 'info').toUpperCase()}`
            : undefined
        }
        footer={
          <Button variant="secondary" onClick={() => setInspectingLog(null)}>
            {t.common.close}
          </Button>
        }
      >
        {inspectingLog &&
          (() => {
            const lvl = String(inspectingLog.level ?? 'info').toLowerCase();
            return (
              <div className="space-y-5">
                <DetailSection title={isIt ? 'Evento' : 'Event'}>
                  <DetailGrid>
                    <DetailField
                      label={isIt ? 'Data / Ora' : 'Timestamp'}
                      value={
                        inspectingLog.timestamp
                          ? new Date(String(inspectingLog.timestamp)).toLocaleString(dateFmt)
                          : undefined
                      }
                      mono
                    />
                    <DetailField
                      label={isIt ? 'Livello' : 'Level'}
                      value={
                        <DetailStatus
                          tone={lvl === 'error' ? 'red' : lvl === 'warn' ? 'amber' : 'blue'}
                          label={lvl.toUpperCase()}
                        />
                      }
                    />
                    <DetailField
                      label={isIt ? 'Componente' : 'Component'}
                      value={formatEngineComponent(String(inspectingLog.component ?? ''), locale)}
                    />
                    <DetailField label={t.sources.colSource} value={String(inspectingLog.source_id ?? '—')} mono />
                  </DetailGrid>
                </DetailSection>
                <DetailSection title={isIt ? 'Messaggio & Payload Completo' : 'Message & Full Event'} noDivider>
                  <DetailCodeBlock
                    label={isIt ? 'Messaggio' : 'Message'}
                    content={String(inspectingLog.msg ?? '')}
                    maxHeightClass="max-h-40"
                  />
                  <div className="pt-2">
                    <DetailCodeBlock label="JSON" content={JSON.stringify(inspectingLog, null, 2)} />
                  </div>
                </DetailSection>
              </div>
            );
          })()}
      </RightDrawer>
    </div>
  );
}
