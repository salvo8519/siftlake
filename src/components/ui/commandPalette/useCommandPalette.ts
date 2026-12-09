import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../../auth/AuthContext';
import { useI18n } from '../../../i18n/I18nContext';
import { useEventStream } from '../../../realtime/EventStreamContext';
import type { CollectorSourceRecord } from '../../../types/collector';
import { useTableDensity } from '../TableDensityContext';
import { useTheme } from '../ThemeContext';
import { useToast } from '../ToastContext';
import { buildCommandItems } from './commandItems';
import type { CommandItem, CommandPaletteProps } from './shared';

export function useCommandPalette({ open, onClose, onNavigate, onRunAllPipelines }: CommandPaletteProps) {
  const { authFetch, hasPermission } = useAuth();
  const { locale, t } = useI18n();
  const { density, toggleDensity } = useTableDensity();
  const { theme, resolvedTheme, cycleTheme } = useTheme();
  const { schedulerStatus, toggleScheduler } = useEventStream();
  const { pushToast } = useToast();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [sources, setSources] = useState<CollectorSourceRecord[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const canRun = hasPermission('pipeline:run');
  const canManageUsers = hasPermission('users:manage');
  const canViewGovernance = hasPermission('roles:manage') || hasPermission('users:manage');

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIndex(0);
    window.setTimeout(() => inputRef.current?.focus(), 20);

    let active = true;
    authFetch('/api/sources')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && Array.isArray(data.sources)) {
          setSources(data.sources as CollectorSourceRecord[]);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, authFetch]);

  const items = useMemo<CommandItem[]>(
    () =>
      buildCommandItems({
        t,
        canManageUsers,
        canViewGovernance,
        canRun,
        schedulerStatus,
        density,
        theme,
        resolvedTheme,
        cycleTheme,
        sources,
        locale,
        onNavigate,
        onClose,
        onRunAllPipelines,
        toggleDensity,
        toggleScheduler,
        pushToast,
      }),
    [
      t,
      canManageUsers,
      canViewGovernance,
      canRun,
      schedulerStatus,
      density,
      theme,
      resolvedTheme,
      cycleTheme,
      sources,
      locale,
      onNavigate,
      onClose,
      onRunAllPipelines,
      toggleDensity,
      toggleScheduler,
      pushToast,
    ],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(q)) ||
        item.keywords.toLowerCase().includes(q),
    );
  }, [items, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onClose();
      } else if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        setSelectedIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        setSelectedIndex((prev) => (filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0));
      } else if (ev.key === 'Enter' && filtered[selectedIndex]) {
        ev.preventDefault();
        filtered[selectedIndex].onSelect();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, filtered, selectedIndex, onClose]);

  const grouped: Array<{
    key: 'nav' | 'action' | 'source';
    title: string;
    entries: Array<{ item: CommandItem; flatIdx: number }>;
  }> = [
    { key: 'nav', title: t.commandPalette.groupNavigation, entries: [] },
    { key: 'action', title: t.commandPalette.groupActions, entries: [] },
    { key: 'source', title: t.commandPalette.groupSources, entries: [] },
  ];

  filtered.forEach((item, flatIdx) => {
    const bucket = grouped.find((g) => g.key === item.group);
    if (bucket) bucket.entries.push({ item, flatIdx });
  });

  return {
    authFetch,
    hasPermission,
    locale,
    t,
    density,
    toggleDensity,
    theme,
    resolvedTheme,
    cycleTheme,
    schedulerStatus,
    toggleScheduler,
    pushToast,
    query,
    setQuery,
    selectedIndex,
    setSelectedIndex,
    sources,
    setSources,
    inputRef,
    canRun,
    canManageUsers,
    canViewGovernance,
    items,
    filtered,
    grouped,
    open,
    onClose,
    onNavigate,
    onRunAllPipelines,
  };
}

export type UseCommandPaletteModel = ReturnType<typeof useCommandPalette>;

/** View model after the render guard: open are loaded. */
export type UseCommandPaletteReadyModel = Omit<UseCommandPaletteModel, 'open'> & {
  open: NonNullable<UseCommandPaletteModel['open']>;
};
