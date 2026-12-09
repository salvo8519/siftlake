import { Pause, Pencil, Play, Trash2 } from 'lucide-react';
import { formatRunStatus } from '../../utils/formatters';
import { formatJobScheduleMeta, getJobScheduleSummary } from '../shared/scheduleHelpers';
import { RowActionMenu, SectionCard, TablePagination } from '../ui';
import { statusTone } from './shared';
import type { UseJobsModel } from './useJobs';

export function JobsTable({ vm }: { vm: UseJobsModel }) {
  const {
    locale,
    t,
    canManage,
    canRun,
    dateFmt,
    jobs,
    loading,
    busyJobId,
    setDeleteTarget,
    setInspectingJob,
    sourceMap,
    pag,
    openEditDrawer,
    handleRunJob,
    handleToggleEnabled,
    modeLabel,
  } = vm;
  return (
    <>
      {/* Jobs Table */}
      <SectionCard noPadding overflowHidden>
        {loading && jobs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5">{t.jobsView.colJob}</th>
                  <th className="px-4 py-2.5">{t.jobsView.colSource}</th>
                  <th className="px-4 py-2.5">{t.jobsView.colMode}</th>
                  <th className="px-4 py-2.5">{t.jobsView.colRegexFormats}</th>
                  <th className="px-4 py-2.5">{locale === 'it' ? 'Pianificazione' : 'Schedule'}</th>
                  <th className="px-4 py-2.5">{t.jobsView.colStatus}</th>
                  <th className="px-4 py-2.5">{t.jobsView.colLastRun}</th>
                  <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {pag.pageItems.map((job) => {
                  const src = sourceMap.get(job.sourceId);
                  const isRunning = busyJobId === job.id;
                  return (
                    <tr
                      key={job.id}
                      onClick={() => setInspectingJob(job)}
                      className="cursor-pointer hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors"
                    >
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{job.name}</p>
                        <p className="max-w-[240px] truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {job.description || job.basePath || '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-800 dark:text-slate-200">{src?.name ?? job.sourceId}</p>
                        <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          {job.sourceId}
                          {src ? ` · ${src.connector.toUpperCase()}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="font-mono text-[11px] font-semibold uppercase text-blue-700 dark:text-blue-400">
                          {job.mode}
                        </span>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">{modeLabel(job.mode)}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-[11px] font-medium uppercase text-slate-800 dark:text-slate-200">
                          {job.fileFormats.join(' · ')}
                        </p>
                        <p
                          className="max-w-[180px] truncate text-[10px] text-slate-500 dark:text-slate-400"
                          title={job.includeRegex}
                        >
                          {!job.includeRegex || job.includeRegex === '.*\\.(csv|xlsx|json|jsonl|xml|txt|zip|pdf)$'
                            ? locale === 'it'
                              ? 'Tutti i file supportati'
                              : 'All supported files'
                            : locale === 'it'
                              ? `Filtro: ${job.includeRegex}`
                              : `Filter: ${job.includeRegex}`}
                        </p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-[11px] text-slate-600 dark:text-slate-300">
                        <p className="max-w-[200px] truncate font-medium text-slate-800 dark:text-slate-200">
                          {getJobScheduleSummary(job, locale === 'it')}
                        </p>
                        <p className="font-mono text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
                          {formatJobScheduleMeta(job, locale === 'it')}
                        </p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`font-mono text-[11px] font-semibold ${
                            isRunning
                              ? 'text-blue-700 dark:text-blue-400'
                              : job.enabled
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {isRunning ? t.scheduler.runningNow : job.enabled ? t.common.active : t.common.paused}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <p className={`font-mono text-[11px] font-semibold ${statusTone(job.lastStatus)}`}>
                          {job.lastStatus ? formatRunStatus(job.lastStatus, locale) : '—'}
                          {job.lastMatchedCount > 0
                            ? ` (${job.lastMatchedCount} ${locale === 'it' ? 'file' : 'files'})`
                            : ''}
                        </p>
                        <p className="font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                          {job.lastRunAt
                            ? new Date(job.lastRunAt).toLocaleString(dateFmt, {
                                day: '2-digit',
                                month: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <RowActionMenu
                          ariaLabel={`Actions for ${job.name}`}
                          items={[
                            ...(canRun
                              ? [
                                  {
                                    id: 'run',
                                    label: t.jobsView.actionRun,
                                    icon: <Play className="h-3.5 w-3.5" />,
                                    disabled: isRunning,
                                    onClick: () => void handleRunJob(job),
                                  },
                                ]
                              : []),
                            ...(canManage
                              ? [
                                  {
                                    id: 'edit',
                                    label: t.jobsView.actionEdit,
                                    icon: <Pencil className="h-3.5 w-3.5" />,
                                    onClick: () => openEditDrawer(job),
                                  },
                                  {
                                    id: 'toggle',
                                    label: job.enabled ? t.jobsView.actionPause : t.jobsView.actionResume,
                                    icon: job.enabled ? (
                                      <Pause className="h-3.5 w-3.5" />
                                    ) : (
                                      <Play className="h-3.5 w-3.5" />
                                    ),
                                    onClick: () => void handleToggleEnabled(job),
                                  },
                                  {
                                    id: 'delete',
                                    label: t.jobsView.actionDelete,
                                    icon: <Trash2 className="h-3.5 w-3.5" />,
                                    danger: true,
                                    dividerBefore: true,
                                    onClick: () => setDeleteTarget(job),
                                  },
                                ]
                              : []),
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
                {pag.pageItems.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-xs text-slate-400 dark:text-slate-500">
                      {t.common.noData}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <TablePagination
          page={pag.page}
          pageSize={pag.pageSize}
          totalItems={pag.totalItems}
          totalPages={pag.totalPages}
          onPageChange={pag.setPage}
          onPageSizeChange={pag.setPageSize}
        />
      </SectionCard>
    </>
  );
}
