import { ArrowUpRight } from 'lucide-react';
import { formatAuditAction, formatRunStatus } from '../../utils/formatters';
import { SectionCard } from '../ui';
import { statusTextClass } from './shared';
import type { UseDashboardModel } from './useDashboard';

export function TrendAndActivity({ vm }: { vm: UseDashboardModel }) {
  const { locale, t, data, dateFmt, chartItems, maxBar, onNavigate } = vm;
  return (
    <>
      {/* Main Grid: Trend Chart + Recent Activity */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <SectionCard
          className="lg:col-span-8"
          title={t.dashboard.chartTitle}
          actions={
            data && (
              <div className="flex items-center gap-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                <span className="text-emerald-700 dark:text-emerald-400">
                  {locale === 'it' ? 'OK' : 'OK'} {data.statusCounts.SUCCESS}
                </span>
                <span>·</span>
                <span className="text-amber-700 dark:text-amber-400">
                  {locale === 'it' ? 'Parziali' : 'Partial'} {data.statusCounts.PARTIAL}
                </span>
                <span>·</span>
                <span>
                  {locale === 'it' ? 'Saltate' : 'Skipped'} {data.statusCounts.SKIPPED}
                </span>
                <span>·</span>
                <span className="text-red-700 dark:text-red-400">
                  {locale === 'it' ? 'Fallite' : 'Failed'} {data.statusCounts.FAILED}
                </span>
              </div>
            )
          }
        >
          {chartItems.length === 0 ? (
            <div className="flex h-44 items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              {t.dashboard.chartEmpty}
            </div>
          ) : (
            <>
              <div className="mt-2 flex h-44 items-end gap-2 px-1">
                {chartItems.map((item) => {
                  const total = item.rowsValid + item.rowsQuarantined;
                  const validHeightPct = total > 0 ? Math.max(8, Math.round((item.rowsValid / maxBar) * 100)) : 6;
                  const quarHeightPct =
                    item.rowsQuarantined > 0 ? Math.max(8, Math.round((item.rowsQuarantined / maxBar) * 100)) : 0;
                  return (
                    <div
                      key={item.runId}
                      title={`${item.sourceId} · ${item.status} · valid=${item.rowsValid}, quarantine=${item.rowsQuarantined}`}
                      className="flex min-w-0 flex-1 flex-col items-center gap-1.5"
                    >
                      <div className="flex h-32 w-full max-w-[36px] flex-col justify-end overflow-hidden rounded-t bg-[#eef2f6] dark:bg-[#1e2733]">
                        {quarHeightPct > 0 && (
                          <div
                            className="w-full bg-amber-500 dark:bg-amber-400"
                            style={{ height: `${quarHeightPct}%` }}
                          />
                        )}
                        <div
                          className={`w-full ${
                            item.status === 'FAILED'
                              ? 'bg-red-500 dark:bg-red-400'
                              : item.status === 'SKIPPED'
                                ? 'bg-slate-300 dark:bg-slate-600'
                                : 'bg-blue-700 dark:bg-blue-500'
                          }`}
                          style={{ height: `${validHeightPct}%` }}
                        />
                      </div>
                      <span className="w-full truncate text-center font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        {item.sourceId.slice(0, 8)}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-end gap-x-4 gap-y-1 border-t border-[#e9eef5] pt-2.5 text-[11px] text-slate-500 dark:border-[#1e2836] dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-blue-700 dark:bg-blue-500" />
                  {locale === 'it' ? 'Righe valide' : 'Valid rows'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-amber-500 dark:bg-amber-400" />
                  {locale === 'it' ? 'Quarantena' : 'Quarantined'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-slate-300 dark:bg-slate-600" />
                  {locale === 'it' ? 'Saltata' : 'Skipped'}
                </span>
              </div>
            </>
          )}
        </SectionCard>

        <SectionCard
          className="lg:col-span-4"
          title={(data?.recentAudit?.length ?? 0) > 0 ? t.dashboard.recentAuditTitle : t.dashboard.recentRunsTitle}
          actions={
            <button
              type="button"
              onClick={() => onNavigate((data?.recentAudit?.length ?? 0) > 0 ? 'audit' : 'sources')}
              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline"
            >
              <span>{t.common.all}</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          }
        >
          <div className="-my-1 divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
            {(data?.recentAudit?.length ?? 0) > 0 ? (
              data!.recentAudit.slice(0, 6).map((ev) => (
                <div key={ev.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-slate-800 dark:text-slate-200">
                      {formatAuditAction(ev.action, locale)}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {ev.actorUsername}
                      {ev.resourceId && !ev.action.startsWith('auth.') ? ` · ${ev.resourceId}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                    {new Date(ev.createdAt).toLocaleTimeString(dateFmt, { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))
            ) : (data?.recentRuns?.length ?? 0) > 0 ? (
              data!.recentRuns.slice(0, 6).map((r) => (
                <div key={r.run_id} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-[11px] font-medium text-slate-800 dark:text-slate-200">
                      {r.source_id}
                    </p>
                    <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {r.rows_valid} {locale === 'it' ? 'valide' : 'valid'} · {r.rows_quarantined}{' '}
                      {locale === 'it' ? 'quar.' : 'quar.'}
                    </p>
                  </div>
                  <span className={`shrink-0 text-[11px] font-semibold ${statusTextClass(r.status)}`}>
                    {formatRunStatus(r.status, locale)}
                  </span>
                </div>
              ))
            ) : (
              <p className="py-6 text-center text-xs text-slate-400 dark:text-slate-500">{t.common.noData}</p>
            )}
          </div>
        </SectionCard>
      </div>
    </>
  );
}
