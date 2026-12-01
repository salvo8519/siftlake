import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import { TableDensityToggle } from './TableDensityContext';

export function usePagination<T>(items: T[], initialPageSize = 10) {
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(initialPageSize);

  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const pageItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, safePage, pageSize]);

  const handlePageSizeChange = (nextSize: number) => {
    setPageSize(nextSize);
    setPage(1);
  };

  return {
    page: safePage,
    pageSize,
    totalItems,
    totalPages,
    pageItems,
    setPage,
    setPageSize: handlePageSizeChange,
  };
}

interface TablePaginationProps {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages?: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  pageSizeOptions?: number[];
}

export function TablePagination({
  page,
  pageSize,
  totalItems,
  totalPages,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [5, 10, 25, 50],
}: TablePaginationProps) {
  const { locale } = useI18n();
  const resolvedTotalPages = totalPages ?? Math.max(1, Math.ceil(totalItems / pageSize));
  const start = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, totalItems);

  return (
    <div
      data-table-pagination
      className="flex flex-wrap items-center justify-between gap-3 border-t border-[#dde3ec] bg-[#eef2f6]/55 px-5 py-2.5 text-xs text-slate-600 dark:border-[#293545] dark:bg-[#0f141a]/60 dark:text-slate-300"
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-mono tabular-nums">
          {locale === 'it'
            ? `Mostra ${start}–${end} di ${totalItems}`
            : `Showing ${start}–${end} of ${totalItems}`}
        </span>
        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <span>{locale === 'it' ? 'Righe:' : 'Rows:'}</span>
          <select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="rounded-md border border-[#dde3ec] bg-white px-2 py-1 font-mono text-xs text-slate-800 focus:border-blue-600 focus:outline-none dark:border-[#293545] dark:bg-[#161d26] dark:text-slate-100 dark:focus:border-blue-500"
          >
            {pageSizeOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </label>
        <TableDensityToggle variant="inline" />
      </div>

      <div className="flex items-center gap-2">
        <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
          {locale === 'it'
            ? `Pagina ${page} / ${resolvedTotalPages}`
            : `Page ${page} / ${resolvedTotalPages}`}
        </span>
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(Math.max(1, page - 1))}
            aria-label={locale === 'it' ? 'Pagina precedente' : 'Previous page'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#dde3ec] bg-white text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-40 dark:border-[#293545] dark:bg-[#161d26] dark:text-slate-200 dark:hover:bg-[#1e2733]"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={page >= resolvedTotalPages}
            onClick={() => onPageChange(Math.min(resolvedTotalPages, page + 1))}
            aria-label={locale === 'it' ? 'Pagina successiva' : 'Next page'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#dde3ec] bg-white text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-40 dark:border-[#293545] dark:bg-[#161d26] dark:text-slate-200 dark:hover:bg-[#1e2733]"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
