import { AlertTriangle, Play, Workflow } from 'lucide-react';
import { formatRunStatus } from '../../utils/formatters';
import { RowActionMenu, SectionCard, TablePagination } from '../ui';
import { statusTextClass } from './shared';
import type { UseDashboardModel } from './useDashboard';

export function SourceHealthTable({ vm }: { vm: UseDashboardModel }) {
  const {
    locale,
    t,
    runningSourceIds,
    schedulerStatus,
    data,
    runningId,
    sourcesPage,
    setSourcesPage,
    sourcesPageSize,
    setSourcesPageSize,
    setInspectingSource,
    canRun,
    dateFmt,
    handleRunSource,
    pagedSources,
    onNavigate,
  } = vm;
  return (
    <>
      {/* Source Health Table — Paginated + ERP RowActionMenu */}
      <SectionCard
        noPadding
        overflowHidden
        title={
          <div className="flex flex-wrap items-center gap-3">
            <span>{t.dashboard.sourcesHealthTitle}</span>
            {schedulerStatus?.nextScheduledSource && schedulerStatus.enabled && (
              <span className="font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400">
                {t.scheduler.nextRun}:{' '}
                <strong className="font-medium text-slate-700 dark:text-slate-200">
                  {schedulerStatus.nextScheduledSource.sourceId}
                </strong>{' '}
                (
                {new Date(schedulerStatus.nextScheduledSource.nextRunAt).toLocaleTimeString(dateFmt, {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                )
              </span>
            )}
          </div>
        }
        actions={
          <button
            type="button"
            onClick={() => onNavigate('sources')}
            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
          >
            {t.dashboard.openSources}
          </button>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5">{t.dashboard.colSource}</th>
                <th className="px-4 py-2.5">{t.dashboard.colConnector}</th>
                <th className="px-4 py-2.5">{t.dashboard.colSchedule}</th>
                <th className="px-4 py-2.5">{t.dashboard.colLastStatus}</th>
                <th className="px-4 py-2.5 text-right">{t.dashboard.colQuarantine}</th>
                <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
              {pagedSources.map((src) => {
                const isLiveRunning = runningId === src.id || runningSourceIds.has(src.id);
                return (
                  <tr
                    key={src.id}
                    onClick={() => setInspectingSource(src)}
                    className="cursor-pointer hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors"
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{src.name}</p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {src.id} · {src.targetTable}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {src.connector.toUpperCase()} · {src.format.toUpperCase()}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {src.schedule}
                    </td>
                    <td className="px-4 py-3">
                      {isLiveRunning ? (
                        <span className="font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                          {t.scheduler.runningNow}
                        </span>
                      ) : (
                        <>
                          <span className={`text-[11px] font-semibold ${statusTextClass(src.lastRunStatus)}`}>
                            {formatRunStatus(src.lastRunStatus, locale)}
                          </span>
                          {src.lastRunAt && (
                            <span className="ml-2 font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                              {new Date(src.lastRunAt).toLocaleTimeString(dateFmt, {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          )}
                        </>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      <span
                        className={
                          src.openQuarantine > 0
                            ? 'font-semibold text-amber-700 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {src.openQuarantine}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <RowActionMenu
                        ariaLabel={`${t.common.actions} ${src.name}`}
                        items={[
                          {
                            id: 'run',
                            label: t.dashboard.runNow,
                            icon: <Play className="h-3.5 w-3.5" />,
                            disabled: !canRun || !src.enabled || runningId === src.id,
                            onClick: () => void handleRunSource(src.id),
                          },
                          {
                            id: 'manage',
                            label: t.dashboard.openSources,
                            icon: <Workflow className="h-3.5 w-3.5" />,
                            onClick: () => onNavigate('sources'),
                          },
                          ...(src.openQuarantine > 0
                            ? [
                                {
                                  id: 'quarantine',
                                  label: t.dashboard.openQuarantine,
                                  icon: <AlertTriangle className="h-3.5 w-3.5" />,
                                  onClick: () => onNavigate('quarantine'),
                                },
                              ]
                            : []),
                        ]}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <TablePagination
          totalItems={data?.sourceHealth.length ?? 0}
          page={sourcesPage}
          pageSize={sourcesPageSize}
          onPageChange={setSourcesPage}
          onPageSizeChange={(size) => {
            setSourcesPageSize(size);
            setSourcesPage(1);
          }}
        />
      </SectionCard>
    </>
  );
}
