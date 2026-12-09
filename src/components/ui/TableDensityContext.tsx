import { Rows2, Rows3 } from 'lucide-react';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';

export type TableDensity = 'comfortable' | 'compact';

const STORAGE_KEY = 'udc_table_density';

interface TableDensityContextValue {
  density: TableDensity;
  setDensity: (next: TableDensity) => void;
  toggleDensity: () => void;
}

const TableDensityContext = createContext<TableDensityContextValue | null>(null);

function readInitialDensity(): TableDensity {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'compact' || saved === 'comfortable') {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted frames
  }
  return 'comfortable';
}

export function TableDensityProvider({ children }: { children: ReactNode }) {
  const [density, setDensityState] = useState<TableDensity>(readInitialDensity);

  useEffect(() => {
    document.documentElement.dataset.tableDensity = density;
    try {
      window.localStorage.setItem(STORAGE_KEY, density);
    } catch {
      // Ignore storage persistence errors
    }
  }, [density]);

  const setDensity = (next: TableDensity) => setDensityState(next);
  const toggleDensity = () => setDensityState((prev) => (prev === 'comfortable' ? 'compact' : 'comfortable'));

  return (
    <TableDensityContext.Provider value={{ density, setDensity, toggleDensity }}>
      {children}
    </TableDensityContext.Provider>
  );
}

export function useTableDensity(): TableDensityContextValue {
  const ctx = useContext(TableDensityContext);
  if (!ctx) {
    throw new Error('useTableDensity must be used within TableDensityProvider');
  }
  return ctx;
}

interface TableDensityToggleProps {
  variant?: 'header' | 'inline';
}

export function TableDensityToggle({ variant = 'header' }: TableDensityToggleProps) {
  const { density, setDensity } = useTableDensity();
  const { t } = useI18n();

  if (variant === 'inline') {
    return (
      <div
        role="group"
        aria-label={t.shell.densityLabel}
        className="inline-flex items-center rounded-md border border-[#dde3ec] bg-white p-0.5 dark:border-[#293545] dark:bg-[#161d26]"
      >
        <button
          type="button"
          aria-pressed={density === 'comfortable'}
          title={t.shell.densityComfortable}
          onClick={() => setDensity('comfortable')}
          className={`inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium transition-colors ${
            density === 'comfortable'
              ? 'bg-[#eef2f6] text-slate-900 dark:bg-[#253040] dark:text-slate-100'
              : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          <Rows2 className="h-3 w-3" />
          <span className="hidden md:inline">{t.shell.densityComfortable}</span>
        </button>
        <button
          type="button"
          aria-pressed={density === 'compact'}
          title={t.shell.densityCompact}
          onClick={() => setDensity('compact')}
          className={`inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium transition-colors ${
            density === 'compact'
              ? 'bg-[#eef2f6] text-slate-900 dark:bg-[#253040] dark:text-slate-100'
              : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          <Rows3 className="h-3 w-3" />
          <span className="hidden md:inline">{t.shell.densityCompact}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label={t.shell.densityLabel}
      className="inline-flex shrink-0 items-center rounded-md border border-[#dde3ec] bg-[#eef2f6]/90 p-0.5 dark:border-[#293545] dark:bg-[#0f141a]"
    >
      <button
        type="button"
        aria-pressed={density === 'comfortable'}
        title={`${t.shell.densityLabel}: ${t.shell.densityComfortable}`}
        onClick={() => setDensity('comfortable')}
        className={`inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
          density === 'comfortable'
            ? 'bg-white text-slate-900 shadow-xs dark:bg-[#253040] dark:text-slate-100'
            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
        }`}
      >
        <Rows2 className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden xl:inline">{t.shell.densityComfortable}</span>
      </button>
      <button
        type="button"
        aria-pressed={density === 'compact'}
        title={`${t.shell.densityLabel}: ${t.shell.densityCompact}`}
        onClick={() => setDensity('compact')}
        className={`inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
          density === 'compact'
            ? 'bg-white text-slate-900 shadow-xs dark:bg-[#253040] dark:text-slate-100'
            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
        }`}
      >
        <Rows3 className="h-3.5 w-3.5 shrink-0" />
        <span className="hidden xl:inline">{t.shell.densityCompact}</span>
      </button>
    </div>
  );
}
