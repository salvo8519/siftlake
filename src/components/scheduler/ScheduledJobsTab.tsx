import { Pause, Pencil, Play } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import type { CollectorJobRecord, CollectorSourceRecord } from '../../types/collector';
import { formatJobScheduleMeta, formatRelativeTime, getJobScheduleSummary } from '../shared/scheduleHelpers';
import { FilterBar, FormSelect, RowActionMenu, SectionCard, TablePagination, usePagination } from '../ui';

interface ScheduledJobsTabProps {
  jobs: CollectorJobRecord[];
  orderedJobs: CollectorJobRecord[];
  sourceMap: Map<string, CollectorSourceRecord>;
  loading: boolean;
  engineEnabled: boolean;
  busyJobId: string | null;
  canManage: boolean;
  canRun: boolean;
  search: string;
  statusFilter: 'ALL' | 'ACTIVE' | 'PAUSED';
  onSearchChange: (val: string) => void;
  onStatusFilterChange: (val: 'ALL' | 'ACTIVE' | 'PAUSED') => void;
  onInspectJob: (job: CollectorJobRecord) => void;
  onEditSchedule: (job: CollectorJobRecord) => void;
  onToggleJobSchedule: (job: CollectorJobRecord) => void;
  onRunJobNow: (job: CollectorJobRecord) => void;
}

export function ScheduledJobsTab({
  jobs,
  orderedJobs,
  sourceMap,
  loading,
  engineEnabled,
  busyJobId,
  canManage,
  canRun,
  search,
  statusFilter,
  onSearchChange,
  onStatusFilterChange,
  onInspectJob,
  onEditSchedule,
  onToggleJobSchedule,
  onRunJobNow,
}: ScheduledJobsTabProps) {
  const { locale, t } = useI18n();
  const isIt = locale === 'it';
  const dateFmt = isIt ? 'it-IT' : 'en-US';
  const pag = usePagination(orderedJobs, 10);

  return (
    <>
      <FilterBar
        searchValue={search}
        onSearchChange={onSearchChange}
        searchPlaceholder={
          isIt ? 'Cerca job, sorgente o espressione Cron...' : 'Search job, source, or Cron expression...'
        }
        showReset={Boolean(search || statusFilter !== 'ALL')}
        onReset={() => {
          onSearchChange('');
          onStatusFilterChange('ALL');
        }}
        countLabel={`${orderedJobs.length} / ${jobs.length}`}
      >
        <FormSelect
          value={statusFilter}
          onChange={(e) => onStatusFilterChange(e.target.value as 'ALL' | 'ACTIVE' | 'PAUSED')}
          className="!w-auto min-w-[150px]"
        >
          <option value="ALL">{isIt ? 'Tutti gli stati' : 'All statuses'}</option>
          <option value="ACTIVE">{t.common.active}</option>
          <option value="PAUSED">{t.common.paused}</option>
        </FormSelect>
      </FilterBar>

      <SectionCard title={isIt ? 'Coda pianificazioni' : 'Schedule Queue'} noPadding overflowHidden>
        {loading && jobs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[#dde3ec] bg-[#eef2f6]/80 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:border-[#293545] dark:bg-[#1e2733]/90 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5">{t.scheduler.colNextRun}</th>
                  <th className="px-4 py-2.5">{t.jobsView.colJob}</th>
                  <th className="px-4 py-2.5">{t.jobsView.colSource}</th>
                  <th className="px-4 py-2.5">{isIt ? 'Frequenza & Calendari' : 'Frequency & Calendars'}</th>
                  <th className="px-4 py-2.5">{t.jobsView.colStatus}</th>
                  <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {pag.pageItems.map((job) => {
                  const src = sourceMap.get(job.sourceId);
                  const isBusy = busyJobId === job.id;
                  const scheduledActive = engineEnabled && job.enabled;

                  return (
                    <tr
                      key={job.id}
                      onClick={() => onInspectJob(job)}
                      className="cursor-pointer transition-colors hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]"
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        {scheduledActive && job.nextRunAt ? (
                          <div>
                            <p className="font-mono text-[11px] font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                              {new Date(job.nextRunAt).toLocaleString(dateFmt, {
                                day: '2-digit',
                                month: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </p>
                            <p className="font-mono text-[10px] text-blue-700 tabular-nums dark:text-blue-400">
                              {formatRelativeTime(job.nextRunAt, isIt)}
                            </p>
                          </div>
                        ) : (
                          <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                            {!engineEnabled
                              ? isIt
                                ? 'Motore in pausa'
                                : 'Engine paused'
                              : isIt
                                ? 'Job in pausa'
                                : 'Job paused'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{job.name}</p>
                        <p className="max-w-[240px] truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {job.description || '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-800 dark:text-slate-200">{src?.name ?? job.sourceId}</p>
                        <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          {job.sourceId}
                          {src ? ` · ${src.connector.toUpperCase()}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-[11px] font-medium text-slate-800 dark:text-slate-200">
                          {getJobScheduleSummary(job, isIt)}
                        </p>
                        <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          {formatJobScheduleMeta(job, isIt, { includeTimezone: true })}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] font-semibold">
                        <span
                          className={
                            job.enabled
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }
                        >
                          {job.enabled ? t.common.active : t.common.paused}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <RowActionMenu
                          ariaLabel={`${t.common.actions} ${job.name}`}
                          items={[
                            ...(canManage
                              ? [
                                  {
                                    id: 'edit-schedule',
                                    label: isIt ? 'Modifica pianificazione' : 'Edit schedule',
                                    icon: <Pencil className="h-3.5 w-3.5" />,
                                    onClick: () => onEditSchedule(job),
                                  },
                                  {
                                    id: 'toggle',
                                    label: job.enabled ? t.jobsView.actionPause : t.jobsView.actionResume,
                                    icon: job.enabled ? (
                                      <Pause className="h-3.5 w-3.5" />
                                    ) : (
                                      <Play className="h-3.5 w-3.5" />
                                    ),
                                    disabled: isBusy,
                                    onClick: () => onToggleJobSchedule(job),
                                  },
                                ]
                              : []),
                            ...(canRun
                              ? [
                                  {
                                    id: 'run-now',
                                    label: t.jobsView.actionRun,
                                    icon: <Play className="h-3.5 w-3.5" />,
                                    dividerBefore: canManage,
                                    disabled: isBusy,
                                    onClick: () => onRunJobNow(job),
                                  },
                                ]
                              : []),
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
                {orderedJobs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                      {t.common.noData}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <TablePagination
          totalItems={orderedJobs.length}
          page={pag.page}
          pageSize={pag.pageSize}
          onPageChange={pag.setPage}
          onPageSizeChange={pag.setPageSize}
        />
      </SectionCard>
    </>
  );
}
