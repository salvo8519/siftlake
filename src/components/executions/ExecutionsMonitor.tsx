import { Search } from 'lucide-react';
import { formatBytes, formatEngineComponent, formatRunStatus } from '../../utils/formatters';
import { FormInput, FormSelect, SectionCard, TablePagination } from '../ui';
import { statusClass } from './shared';
import type { UseExecutionsModel } from './useExecutions';

export function ExecutionsMonitor({ vm }: { vm: UseExecutionsModel }) {
  const {
    locale,
    t,
    isIt,
    dateFmt,
    data,
    loading,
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
    setInspectingRun,
    setInspectingObject,
    setInspectingLog,
    filteredRuns,
    filteredObjects,
    filteredLogs,
    totalForTab,
    startIdx,
  } = vm;
  return (
    <>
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
    </>
  );
}
