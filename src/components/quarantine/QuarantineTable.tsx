import { Ban, Search, Wrench } from 'lucide-react';
import { formatQuarantineStatus } from '../../utils/formatters';
import { FormInput, RowActionMenu, SectionCard, TablePagination } from '../ui';
import { statusTone } from './shared';
import type { UseQuarantineModel } from './useQuarantine';

export function QuarantineTable({ vm }: { vm: UseQuarantineModel }) {
  const {
    locale,
    t,
    canRemediate,
    dateFmt,
    items,
    total,
    counts,
    loading,
    statusFilter,
    setStatusFilter,
    search,
    setSearch,
    page,
    setPage,
    pageSize,
    setPageSize,
    selectedIds,
    setSelectedIds,
    setBulkIgnoreOpen,
    bulkIgnoring,
    setIgnoreTarget,
    setInspectingRow,
    openPageRows,
    allOpenPageSelected,
    toggleSelectPage,
    toggleSelectRow,
    openRemediateDrawer,
  } = vm;
  return (
    <>
      <SectionCard noPadding overflowHidden>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dde3ec] dark:border-[#293545] px-4">
          <div className="flex items-center gap-1 overflow-x-auto">
            {(
              [
                { id: 'OPEN', label: t.quarantine.filterOpen },
                { id: 'RESOLVED', label: t.quarantine.filterResolved },
                { id: 'IGNORED', label: t.quarantine.filterIgnored },
                { id: 'ALL', label: t.quarantine.filterAll },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`border-b-2 px-3 py-3 text-xs font-medium whitespace-nowrap transition-colors ${
                  statusFilter === tab.id
                    ? 'border-blue-700 dark:border-blue-500 font-semibold text-blue-700 dark:text-blue-400'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
                <span className="ml-1.5 font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                  {counts[tab.id]}
                </span>
              </button>
            ))}
          </div>

          <div className="relative my-2 w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
            <FormInput
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.quarantine.searchPlaceholder}
              className="pl-8"
            />
          </div>
        </div>

        {/* Contextual Bulk Action Bar */}
        {canRemediate && selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/35 px-4 py-2 text-xs">
            <span className="font-semibold text-blue-900 dark:text-blue-200 tabular-nums">
              {selectedIds.size} {t.bulk.selectedCount}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={bulkIgnoring}
                onClick={() => setBulkIgnoreOpen(true)}
                className="inline-flex items-center gap-1 rounded-md border border-red-200 dark:border-red-900/60 bg-white dark:bg-[#161d26] px-2.5 py-1 text-[11px] font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
              >
                <Ban className="h-3 w-3" />
                <span>{t.bulk.ignoreSelected}</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
              >
                {t.bulk.clearSelection}
              </button>
            </div>
          </div>
        )}

        {loading && items.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <tr>
                  {canRemediate && (
                    <th className="w-9 px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={allOpenPageSelected}
                        disabled={openPageRows.length === 0}
                        onChange={toggleSelectPage}
                        aria-label="Select open rows"
                        className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0f141a] text-blue-700 dark:text-blue-500 disabled:opacity-40"
                      />
                    </th>
                  )}
                  <th className="px-4 py-2.5">{t.quarantine.colId}</th>
                  <th className="px-4 py-2.5">{t.quarantine.colSource}</th>
                  <th className="px-4 py-2.5">{t.quarantine.colError}</th>
                  <th className="px-4 py-2.5">{t.quarantine.colStatus}</th>
                  <th className="px-4 py-2.5">{t.quarantine.colCreated}</th>
                  <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {items.map((row) => {
                  const isOpen = row.resolution_status === 'OPEN';
                  const isSelected = selectedIds.has(row.id);

                  return (
                    <tr
                      key={row.id}
                      onClick={() => setInspectingRow(row)}
                      className={
                        isSelected
                          ? 'cursor-pointer bg-blue-50/40 dark:bg-blue-950/25 hover:bg-blue-50/60 dark:hover:bg-blue-950/35 transition-colors'
                          : 'cursor-pointer hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors'
                      }
                    >
                      {canRemediate && (
                        <td className="w-9 px-3 py-3" onClick={(e) => e.stopPropagation()}>
                          {isOpen ? (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectRow(row.id)}
                              aria-label={`Select #${row.id}`}
                              className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0f141a] text-blue-700 dark:text-blue-500"
                            />
                          ) : (
                            <span className="block h-3.5 w-3.5" />
                          )}
                        </td>
                      )}
                      <td className="px-4 py-3 font-mono text-[11px] font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                        #{row.id}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-[11px] font-medium text-slate-900 dark:text-slate-100">
                          {row.source_id}
                        </p>
                        <p className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                          {locale === 'it' ? 'riga' : 'row'} {row.row_index} · {row.run_id.slice(0, 8)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-[11px] font-semibold text-red-700 dark:text-red-400">
                          {row.error_code}
                        </p>
                        <p className="max-w-md truncate text-[11px] text-slate-600 dark:text-slate-300">
                          {row.error_detail}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`text-[11px] font-semibold ${statusTone(row.resolution_status)}`}>
                          {formatQuarantineStatus(row.resolution_status, locale)}
                        </span>
                        {row.resolved_by && (
                          <p className="text-[10px] text-slate-400 dark:text-slate-500">{row.resolved_by}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {new Date(row.created_at).toLocaleString(dateFmt)}
                      </td>
                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <RowActionMenu
                          ariaLabel={`${t.common.actions} #${row.id}`}
                          items={[
                            ...(canRemediate
                              ? [
                                  {
                                    id: 'remediate',
                                    label: t.quarantine.actionRemediate,
                                    icon: <Wrench className="h-3.5 w-3.5" />,
                                    onClick: () => openRemediateDrawer(row),
                                  },
                                  ...(isOpen
                                    ? [
                                        {
                                          id: 'ignore',
                                          label: t.quarantine.actionIgnore,
                                          icon: <Ban className="h-3.5 w-3.5" />,
                                          danger: true,
                                          dividerBefore: true,
                                          onClick: () => setIgnoreTarget(row),
                                        },
                                      ]
                                    : []),
                                ]
                              : []),
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
                {items.length === 0 && (
                  <tr>
                    <td
                      colSpan={canRemediate ? 7 : 6}
                      className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500"
                    >
                      {t.quarantine.emptyList}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <TablePagination
          totalItems={total}
          page={page}
          pageSize={pageSize}
          onPageChange={(nextPage) => {
            setPage(nextPage);
            setSelectedIds(new Set());
          }}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
            setSelectedIds(new Set());
          }}
        />
      </SectionCard>
    </>
  );
}
