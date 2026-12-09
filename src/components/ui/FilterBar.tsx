import { Search, X } from 'lucide-react';
import type React from 'react';

export interface FilterBarProps {
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  children?: React.ReactNode;
  onReset?: () => void;
  showReset?: boolean;
  resetLabel?: string;
  countLabel?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export const FilterBar: React.FC<FilterBarProps> = ({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Cerca...',
  children,
  onReset,
  showReset = false,
  resetLabel = 'Reset',
  countLabel,
  actions,
  className = '',
}) => {
  return (
    <div
      className={`bg-white dark:bg-[#161d26] border border-[#dde3ec] dark:border-[#293545] rounded-lg px-3.5 py-2.5 flex flex-wrap items-center gap-2.5 ${className}`}
    >
      {onSearchChange !== undefined && (
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchValue ?? ''}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full pl-8 pr-7 py-1.5 text-xs rounded-md bg-[#f5f7fa] dark:bg-[#0f141a] border border-[#dde3ec] dark:border-[#293545] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-[#0f141a] focus:border-blue-600 dark:focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:focus:ring-blue-500/20 transition-colors"
          />
          {searchValue && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}

      {showReset && onReset && (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-[#eef2f6] dark:hover:bg-[#1e2733] rounded-md transition-colors"
        >
          <X className="w-3.5 h-3.5" />
          {resetLabel}
        </button>
      )}

      {(countLabel || actions) && (
        <div className="ml-auto flex items-center gap-2.5">
          {countLabel && (
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
              {countLabel}
            </span>
          )}
          {actions}
        </div>
      )}
    </div>
  );
};
