import { GitBranch, Search } from 'lucide-react';
import { formatDriftPolicyShort } from '../../utils/formatters';
import { FormInput, SectionCard, TablePagination } from '../ui';
import { formatFieldValue } from './shared';
import type { UseDatasetsModel } from './useDatasets';

export function DatasetsTable({ vm }: { vm: UseDatasetsModel }) {
  const {
    locale,
    t,
    numFmt,
    schemas,
    activeDatasetId,
    activeSchema,
    records,
    activeTotal,
    loadingSchemas,
    loadingRecords,
    searchInput,
    setSearchInput,
    debouncedSearch,
    page,
    setPage,
    pageSize,
    setPageSize,
    setInspectingRecord,
    openColumnLineage,
    handleSelectDataset,
    toggleSort,
    renderSortIcon,
    hasExtraColumns,
    fields,
  } = vm;
  return (
    <>
      <SectionCard noPadding overflowHidden>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dde3ec] dark:border-[#293545] px-4">
          <div className="flex items-center gap-1 overflow-x-auto">
            {schemas.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => handleSelectDataset(sc.id)}
                className={`border-b-2 px-3 py-3 text-xs font-medium whitespace-nowrap transition-colors ${
                  activeDatasetId === sc.id
                    ? 'border-blue-700 dark:border-blue-500 font-semibold text-blue-700 dark:text-blue-400'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {sc.name}
                <span className="ml-1.5 font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                  {activeDatasetId === sc.id && !debouncedSearch ? activeTotal : (sc.recordCount ?? 0)}
                </span>
              </button>
            ))}
          </div>

          <div className="my-2 flex flex-wrap items-center gap-2">
            {activeSchema && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                v{activeSchema.version} · {formatDriftPolicyShort(activeSchema.driftPolicy, locale)}
              </span>
            )}
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
              <FormInput
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t.datasets.searchPlaceholder}
                className="pl-8"
              />
            </div>
          </div>
        </div>

        {(loadingSchemas || loadingRecords) && records.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : !activeSchema ? (
          <div className="p-8 text-center text-xs text-slate-400 dark:text-slate-500">{t.datasets.emptyTable}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <tr>
                  {fields.map((field) => {
                    const isNumeric = field.type === 'integer' || field.type === 'decimal';
                    return (
                      <th
                        key={field.name}
                        onClick={() => toggleSort(field.name)}
                        className={`cursor-pointer select-none px-4 py-2.5 whitespace-nowrap ${
                          isNumeric ? 'text-right' : ''
                        }`}
                      >
                        <span>{field.label || field.name}</span>
                        {renderSortIcon(field.name)}
                        <button
                          type="button"
                          title={
                            locale === 'it'
                              ? `Tracciabilità: ${field.label || field.name}`
                              : `Column lineage: ${field.label || field.name}`
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            void openColumnLineage(field.name);
                          }}
                          className="ml-1.5 inline-flex align-middle text-slate-400 dark:text-slate-500 hover:text-blue-700 dark:hover:text-blue-400"
                        >
                          <GitBranch className="h-3 w-3" />
                        </button>
                      </th>
                    );
                  })}
                  {hasExtraColumns && (
                    <th className="px-4 py-2.5 whitespace-nowrap">
                      {locale === 'it' ? 'Campi Extra' : 'Extra Fields'}
                    </th>
                  )}
                  <th
                    onClick={() => toggleSort('updated_at')}
                    className="cursor-pointer select-none px-4 py-2.5 whitespace-nowrap"
                  >
                    {t.datasets.colRun}
                    {renderSortIcon('updated_at')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {records.map((rec) => {
                  const extraKeys = Object.keys(rec.extra ?? {});
                  return (
                    <tr
                      key={rec.recordKey}
                      onClick={() => setInspectingRecord(rec)}
                      className="cursor-pointer hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors"
                    >
                      {fields.map((field, idx) => {
                        const isNumeric = field.type === 'integer' || field.type === 'decimal';
                        const isPk = activeSchema.primaryKey.includes(field.name);
                        const val = formatFieldValue(rec.data[field.name], field, numFmt, locale === 'it');
                        return (
                          <td
                            key={field.name}
                            className={`px-4 py-2.5 whitespace-nowrap ${
                              isNumeric
                                ? 'text-right font-mono tabular-nums text-slate-900 dark:text-slate-100'
                                : isPk || idx === 0
                                  ? 'font-mono font-medium text-slate-900 dark:text-slate-100'
                                  : field.type === 'date' || field.type === 'timestamp'
                                    ? 'font-mono text-slate-600 dark:text-slate-300 tabular-nums'
                                    : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {val}
                          </td>
                        );
                      })}
                      {hasExtraColumns && (
                        <td className="px-4 py-2.5 font-mono text-[11px] text-blue-700 dark:text-blue-400 max-w-xs truncate">
                          {extraKeys.length > 0
                            ? extraKeys.map((k) => `${k}=${String(rec.extra[k])}`).join(' · ')
                            : '—'}
                        </td>
                      )}
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
                        {rec.sourceRunId ? rec.sourceRunId.slice(0, 8) : '—'}
                      </td>
                    </tr>
                  );
                })}
                {records.length === 0 && (
                  <tr>
                    <td
                      colSpan={fields.length + (hasExtraColumns ? 2 : 1)}
                      className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500"
                    >
                      {t.datasets.emptyTable}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <TablePagination
          totalItems={activeTotal}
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
