import { ArrowRightLeft, FileCode2, Pause, Pencil, Play, Trash2, Unlock } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import type { CollectorSourceRecord, DemoLockRecord, DemoRunRecord } from '../../types/collector';
import { formatRunStatus } from '../../utils/formatters';
import { Button, RowActionMenu } from '../ui';

export function sourceStatusClass(status: string): string {
  if (status === 'SUCCESS') return 'text-emerald-700 dark:text-emerald-400';
  if (status === 'PARTIAL') return 'text-amber-700 dark:text-amber-400';
  if (status === 'FAILED') return 'text-red-700 dark:text-red-400';
  if (status === 'SKIPPED') return 'text-slate-500 dark:text-slate-400';
  return 'text-slate-400 dark:text-slate-500';
}

interface SourcesTableProps {
  pageSources: CollectorSourceRecord[];
  filteredCount: number;
  lockMap: Map<string, DemoLockRecord>;
  latestRunBySource: Map<string, DemoRunRecord>;
  runningSourceIds: Set<string>;
  selectedIds: Set<string>;
  allPageSelected: boolean;
  canBulkSelect: boolean;
  canRun: boolean;
  canManage: boolean;
  busy: boolean;
  onToggleSelectPage: () => void;
  onToggleSelectRow: (id: string) => void;
  onClearSelection: () => void;
  onBulkAction: (action: 'run' | 'pause' | 'resume') => void;
  onOpenBulkDelete: () => void;
  onInspect: (src: CollectorSourceRecord) => void;
  onRunSource: (sourceId: string) => void;
  onOpenPayload: (src: CollectorSourceRecord) => void;
  onReleaseLock: (src: CollectorSourceRecord) => void;
  onEdit: (src: CollectorSourceRecord) => void;
  onOpenMapping: (src: CollectorSourceRecord) => void;
  onToggleEnabled: (src: CollectorSourceRecord) => void;
  onRequestDelete: (src: CollectorSourceRecord) => void;
}

export function SourcesTable({
  pageSources,
  filteredCount,
  lockMap,
  latestRunBySource,
  runningSourceIds,
  selectedIds,
  allPageSelected,
  canBulkSelect,
  canRun,
  canManage,
  busy,
  onToggleSelectPage,
  onToggleSelectRow,
  onClearSelection,
  onBulkAction,
  onOpenBulkDelete,
  onInspect,
  onRunSource,
  onOpenPayload,
  onReleaseLock,
  onEdit,
  onOpenMapping,
  onToggleEnabled,
  onRequestDelete,
}: SourcesTableProps) {
  const { locale, t } = useI18n();

  return (
    <>
      {canBulkSelect && selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200 bg-blue-50/70 px-4 py-2 text-xs dark:border-blue-900/60 dark:bg-blue-950/35">
          <span className="font-semibold text-blue-900 tabular-nums dark:text-blue-200">
            {selectedIds.size} {t.bulk.selectedCount}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {canRun && (
              <Button
                variant="secondary"
                size="xs"
                disabled={busy}
                icon={<Play className="h-3 w-3 text-blue-700 dark:text-blue-400" />}
                onClick={() => onBulkAction('run')}
              >
                {t.bulk.runSelected}
              </Button>
            )}
            {canManage && (
              <>
                <Button
                  variant="secondary"
                  size="xs"
                  disabled={busy}
                  icon={<Pause className="h-3 w-3" />}
                  onClick={() => onBulkAction('pause')}
                >
                  {t.bulk.pauseSelected}
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  disabled={busy}
                  icon={<Play className="h-3 w-3" />}
                  onClick={() => onBulkAction('resume')}
                >
                  {t.bulk.resumeSelected}
                </Button>
                <Button
                  variant="danger"
                  size="xs"
                  disabled={busy}
                  icon={<Trash2 className="h-3 w-3" />}
                  onClick={onOpenBulkDelete}
                >
                  {t.bulk.deleteSelected}
                </Button>
              </>
            )}
            <button
              type="button"
              onClick={onClearSelection}
              className="ml-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            >
              {t.bulk.clearSelection}
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#dde3ec] bg-[#eef2f6]/80 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:border-[#293545] dark:bg-[#1e2733]/90 dark:text-slate-300">
            <tr>
              {canBulkSelect && (
                <th className="w-9 px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={onToggleSelectPage}
                    aria-label="Select page sources"
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 dark:border-[#293545]"
                  />
                </th>
              )}
              <th className="px-4 py-2.5">{t.sources.colSource}</th>
              <th className="px-4 py-2.5">{t.sources.colConnector}</th>
              <th className="px-4 py-2.5">{t.sources.colTarget}</th>
              <th className="px-4 py-2.5">{t.sources.colStatus}</th>
              <th className="px-4 py-2.5">{t.sources.colLastRun}</th>
              <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
            {pageSources.map((src) => {
              const lock = lockMap.get(src.id);
              const isLocked = Boolean(lock?.active && new Date(lock.expires_at).getTime() > Date.now());
              const lastRun = latestRunBySource.get(src.id);
              const isRunning = runningSourceIds.has(src.id);
              const isSelected = selectedIds.has(src.id);

              return (
                <tr
                  key={src.id}
                  onClick={() => onInspect(src)}
                  className={
                    isSelected
                      ? 'cursor-pointer bg-blue-50/50 transition-colors hover:bg-blue-50/70 dark:bg-blue-950/30 dark:hover:bg-blue-950/40'
                      : 'cursor-pointer transition-colors hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]'
                  }
                >
                  {canBulkSelect && (
                    <td className="w-9 px-3 py-3" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelectRow(src.id)}
                        aria-label={`Select ${src.name}`}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 dark:border-[#293545]"
                      />
                    </td>
                  )}
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900 dark:text-slate-100">{src.name}</p>
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{src.id}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-mono text-[11px] font-medium text-slate-800 dark:text-slate-200">
                      {src.connector.toUpperCase()} · {src.format.toUpperCase()}
                    </p>
                    <p className="max-w-[240px] truncate font-mono text-[10px] text-slate-400 dark:text-slate-500">
                      {src.endpointOrPath || '—'}
                    </p>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                    {src.targetTable}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] font-semibold">
                    {isRunning ? (
                      <span className="text-blue-700 dark:text-blue-400">{t.scheduler.runningNow}</span>
                    ) : (
                      <span
                        className={
                          src.enabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'
                        }
                      >
                        {src.enabled ? t.common.active : t.common.paused}
                      </span>
                    )}
                    {isLocked && (
                      <span className="ml-2 text-amber-700 dark:text-amber-400">· {t.sources.lockedBadge}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px]">
                    {lastRun ? (
                      <div>
                        <span className={`font-semibold ${sourceStatusClass(lastRun.status)}`}>
                          {formatRunStatus(lastRun.status, locale)}
                        </span>
                        <span className="ml-1.5 text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
                          {lastRun.rows_valid}/{lastRun.rows_read}
                        </span>
                      </div>
                    ) : (
                      <span className="text-slate-400 dark:text-slate-500">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                    <RowActionMenu
                      ariaLabel={`${t.common.actions} ${src.name}`}
                      items={[
                        ...(canRun
                          ? [
                              {
                                id: 'run',
                                label: t.sources.actionRun,
                                icon: <Play className="h-3.5 w-3.5" />,
                                disabled: !src.enabled || busy,
                                onClick: () => onRunSource(src.id),
                              },
                              {
                                id: 'payload',
                                label: t.sources.actionPayload,
                                icon: <FileCode2 className="h-3.5 w-3.5" />,
                                onClick: () => onOpenPayload(src),
                              },
                              ...(isLocked
                                ? [
                                    {
                                      id: 'lock',
                                      label: t.sources.actionReleaseLock,
                                      icon: <Unlock className="h-3.5 w-3.5" />,
                                      onClick: () => onReleaseLock(src),
                                    },
                                  ]
                                : []),
                            ]
                          : []),
                        ...(canManage
                          ? [
                              {
                                id: 'edit',
                                label: t.sources.actionEdit,
                                icon: <Pencil className="h-3.5 w-3.5" />,
                                dividerBefore: canRun,
                                onClick: () => onEdit(src),
                              },
                              {
                                id: 'mapping',
                                label: t.sources.actionMapping,
                                icon: <ArrowRightLeft className="h-3.5 w-3.5" />,
                                onClick: () => onOpenMapping(src),
                              },
                              {
                                id: 'toggle',
                                label: src.enabled ? t.sources.actionPause : t.sources.actionResume,
                                icon: src.enabled ? (
                                  <Pause className="h-3.5 w-3.5" />
                                ) : (
                                  <Play className="h-3.5 w-3.5" />
                                ),
                                onClick: () => onToggleEnabled(src),
                              },
                              {
                                id: 'delete',
                                label: t.sources.actionDelete,
                                icon: <Trash2 className="h-3.5 w-3.5" />,
                                danger: true,
                                dividerBefore: true,
                                onClick: () => onRequestDelete(src),
                              },
                            ]
                          : []),
                      ]}
                    />
                  </td>
                </tr>
              );
            })}
            {filteredCount === 0 && (
              <tr>
                <td
                  colSpan={canBulkSelect ? 7 : 6}
                  className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500"
                >
                  {t.common.noData}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
