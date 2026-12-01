import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';

export type ThemeMode = 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'udc_theme';

interface ThemeContextValue {
  theme: ThemeMode;
  resolvedTheme: ResolvedTheme;
  setTheme: (next: ThemeMode) => void;
  cycleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark') return raw;
  } catch {
    // ignore storage errors
  }
  return 'light';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);
  const resolvedTheme: ResolvedTheme = theme;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.classList.toggle('dark', resolvedTheme === 'dark');
    root.style.colorScheme = resolvedTheme;
  }, [resolvedTheme]);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const cycleTheme = useCallback(() => {
    setTheme(theme === 'light' ? 'dark' : 'light');
  }, [theme, setTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, resolvedTheme, setTheme, cycleTheme }),
    [theme, resolvedTheme, setTheme, cycleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}

export function ThemeQuickToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const { locale } = useI18n();
  const isIt = locale === 'it';
  const isDark = resolvedTheme === 'dark';

  const label = isDark
    ? isIt
      ? 'Passa al tema chiaro'
      : 'Switch to light theme'
    : isIt
      ? 'Passa al tema scuro'
      : 'Switch to dark theme';

  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      title={label}
      aria-label={label}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#dde3ec] bg-white text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 dark:border-[#293545] dark:bg-[#1e2733] dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-[#253040] dark:hover:text-slate-100"
    >
      {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}

export function ThemeLightDarkSwitch() {
  const { resolvedTheme, setTheme } = useTheme();
  const { locale } = useI18n();
  const isIt = locale === 'it';
  const isDark = resolvedTheme === 'dark';

  return (
    <div
      role="group"
      aria-label={isIt ? 'Tema chiaro o scuro' : 'Light or dark theme'}
      className="inline-flex items-center rounded-lg border border-[#dde3ec] bg-[#eef2f6]/80 p-0.5 shadow-2xs backdrop-blur-xs dark:border-[#293545] dark:bg-[#161d26]/90"
    >
      <button
        type="button"
        onClick={() => setTheme('light')}
        title={isIt ? 'Tema chiaro' : 'Light theme'}
        aria-label={isIt ? 'Tema chiaro' : 'Light theme'}
        aria-pressed={!isDark}
        className={`inline-flex h-7 w-8 items-center justify-center rounded-md transition-colors ${
          !isDark
            ? 'bg-white text-slate-900 shadow-xs'
            : 'text-slate-400 hover:text-slate-200'
        }`}
      >
        <Sun className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => setTheme('dark')}
        title={isIt ? 'Tema scuro' : 'Dark theme'}
        aria-label={isIt ? 'Tema scuro' : 'Dark theme'}
        aria-pressed={isDark}
        className={`inline-flex h-7 w-8 items-center justify-center rounded-md transition-colors ${
          isDark
            ? 'bg-[#253040] text-slate-100 shadow-xs'
            : 'text-slate-500 hover:text-slate-900'
        }`}
      >
        <Moon className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function ThemeToggle({ variant = 'header' }: { variant?: 'header' | 'sidebar' | 'drawer' }) {
  const { theme, setTheme } = useTheme();
  const { locale } = useI18n();
  const isIt = locale === 'it';

  const options: Array<{ id: ThemeMode; label: string; icon: typeof Sun }> = [
    { id: 'light', label: isIt ? 'Chiaro' : 'Light', icon: Sun },
    { id: 'dark', label: isIt ? 'Scuro' : 'Dark', icon: Moon },
  ];

  return (
    <div
      role="group"
      aria-label={isIt ? 'Tema interfaccia' : 'Interface theme'}
      className={`items-center rounded-md border border-[#dde3ec] bg-[#eef2f6] p-0.5 dark:border-[#293545] dark:bg-[#0f141a] ${
        variant === 'drawer' ? 'grid w-full grid-cols-2 gap-0.5' : 'inline-flex'
      }`}
    >
      {options.map((opt) => {
        const Icon = opt.icon;
        const active = theme === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => setTheme(opt.id)}
            title={opt.label}
            aria-label={opt.label}
            aria-pressed={active}
            className={`inline-flex items-center justify-center gap-1.5 rounded px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
              active
                ? 'bg-white text-slate-900 shadow-xs dark:bg-[#253040] dark:text-slate-100'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" />
            {(variant === 'sidebar' || variant === 'drawer') && <span>{opt.label}</span>}
          </button>
        );
      })}
    </div>
  );
}

