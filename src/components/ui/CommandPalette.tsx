import {
  Activity,
  AlertTriangle,
  Archive,
  BookOpen,
  CalendarClock,
  ClipboardList,
  Clock,
  Database,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lock,
  Moon,
  Play,
  Rows3,
  Search,
  ServerCog,
  Settings2,
  Shield,
  ShieldCheck,
  Sun,
  TableProperties,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import { useEventStream } from '../../realtime/EventStreamContext';
import type { ActiveSection, CollectorSourceRecord } from '../../types/collector';
import { useTableDensity } from './TableDensityContext';
import { useTheme } from './ThemeContext';
import { useToast } from './ToastContext';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (section: ActiveSection) => void;
  onRunAllPipelines: () => void;
}

interface CommandItem {
  id: string;
  group: 'nav' | 'action' | 'source';
  label: string;
  subtitle?: string;
  keywords: string;
  icon: typeof LayoutDashboard;
  onSelect: () => void;
}

export function CommandPalette({ open, onClose, onNavigate, onRunAllPipelines }: CommandPaletteProps) {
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

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [
      {
        id: 'nav-dashboard',
        group: 'nav',
        label: t.nav.dashboard,
        subtitle: t.titles.dashboard,
        keywords: 'dashboard kpi overview home',
        icon: LayoutDashboard,
        onSelect: () => {
          onNavigate('dashboard');
          onClose();
        },
      },
      {
        id: 'nav-sources',
        group: 'nav',
        label: t.nav.sources,
        subtitle: t.titles.sources,
        keywords: 'sources connectors mapping payload sftp http local',
        icon: Workflow,
        onSelect: () => {
          onNavigate('sources');
          onClose();
        },
      },
      {
        id: 'nav-jobs',
        group: 'nav',
        label: t.nav.jobs,
        subtitle: t.titles.jobs,
        keywords: 'jobs extraction regex batch aggregate zip excel pdf parser retry',
        icon: Layers,
        onSelect: () => {
          onNavigate('jobs');
          onClose();
        },
      },
      {
        id: 'nav-scheduler',
        group: 'nav',
        label: t.nav.scheduler,
        subtitle: t.titles.scheduler,
        keywords: 'scheduler cron schedule timer pause resume calendar upcoming',
        icon: CalendarClock,
        onSelect: () => {
          onNavigate('scheduler');
          onClose();
        },
      },
      {
        id: 'nav-executions',
        group: 'nav',
        label: t.nav.executions,
        subtitle: t.titles.executions,
        keywords: 'executions runs pipeline monitor logs rustfs s3 archive history',
        icon: Activity,
        onSelect: () => {
          onNavigate('executions');
          onClose();
        },
      },
      {
        id: 'nav-schemas',
        group: 'nav',
        label: t.nav.schemas,
        subtitle: t.titles.schemas,
        keywords: 'schemas contracts drift quality gate mapping auto discovery',
        icon: TableProperties,
        onSelect: () => {
          onNavigate('schemas');
          onClose();
        },
      },
      {
        id: 'nav-datasets',
        group: 'nav',
        label: t.nav.datasets,
        subtitle: t.titles.datasets,
        keywords: 'datasets results records export csv json',
        icon: Database,
        onSelect: () => {
          onNavigate('datasets');
          onClose();
        },
      },
      {
        id: 'nav-quarantine',
        group: 'nav',
        label: t.nav.quarantine,
        subtitle: t.titles.quarantine,
        keywords: 'quarantine errors anomalies remediation',
        icon: AlertTriangle,
        onSelect: () => {
          onNavigate('quarantine');
          onClose();
        },
      },
      {
        id: 'nav-connections',
        group: 'nav',
        label: t.nav.connections,
        subtitle: t.titles.connections,
        keywords: 'connections postgres rustfs sftp http loki yaml',
        icon: Settings2,
        onSelect: () => {
          onNavigate('connections');
          onClose();
        },
      },
      {
        id: 'nav-api',
        group: 'nav',
        label: t.nav.api,
        subtitle: t.titles.api,
        keywords: 'api management x-api-key keys docs openapi rest v1',
        icon: BookOpen,
        onSelect: () => {
          onNavigate('api');
          onClose();
        },
      },
    ];

    if (canManageUsers) {
      list.push({
        id: 'nav-users',
        group: 'nav',
        label: t.nav.users,
        subtitle: t.titles.users,
        keywords: 'users accounts rbac',
        icon: Users,
        onSelect: () => {
          onNavigate('users');
          onClose();
        },
      });
    }
    if (canViewGovernance) {
      list.push(
        {
          id: 'nav-roles',
          group: 'nav',
          label: t.nav.roles,
          subtitle: t.titles.roles,
          keywords: 'roles permissions rbac matrix',
          icon: Shield,
          onSelect: () => {
            onNavigate('roles');
            onClose();
          },
        },
        {
          id: 'nav-audit',
          group: 'nav',
          label: t.nav.audit,
          subtitle: t.titles.audit,
          keywords: 'audit logs history security trail',
          icon: ClipboardList,
          onSelect: () => {
            onNavigate('audit');
            onClose();
          },
        },
        {
          id: 'nav-security-oidc',
          group: 'nav',
          label: `${t.nav.securityGroup} · ${t.nav.security_oidc}`,
          subtitle: t.titles.security_oidc,
          keywords: 'oidc sso keycloak entra okta login callback security sicurezza',
          icon: ShieldCheck,
          onSelect: () => {
            onNavigate('security_oidc');
            onClose();
          },
        },
        {
          id: 'nav-security-kms',
          group: 'nav',
          label: `${t.nav.securityGroup} · ${t.nav.security_kms}`,
          subtitle: t.titles.security_kms,
          keywords: 'kms vault aws gcp chiavi keys rotation encryption cifratura security sicurezza',
          icon: KeyRound,
          onSelect: () => {
            onNavigate('security_kms');
            onClose();
          },
        },
        {
          id: 'nav-security-mtls',
          group: 'nav',
          label: `${t.nav.securityGroup} · ${t.nav.security_mtls}`,
          subtitle: t.titles.security_mtls,
          keywords: 'mtls tls certificates x509 pem certificati security sicurezza',
          icon: Lock,
          onSelect: () => {
            onNavigate('security_mtls');
            onClose();
          },
        },
        {
          id: 'nav-security-queue',
          group: 'nav',
          label: `${t.nav.securityGroup} · ${t.nav.security_queue}`,
          subtitle: t.titles.security_queue,
          keywords: 'nats jetstream queue dlq worker async coda asincrona security sicurezza',
          icon: ServerCog,
          onSelect: () => {
            onNavigate('security_queue');
            onClose();
          },
        },
        {
          id: 'nav-security-backups',
          group: 'nav',
          label: `${t.nav.securityGroup} · ${t.nav.security_backups}`,
          subtitle: t.titles.security_backups,
          keywords: 'backup backups restore snapshot disaster recovery ripristino security sicurezza',
          icon: Archive,
          onSelect: () => {
            onNavigate('security_backups');
            onClose();
          },
        },
      );
    }

    if (canRun) {
      list.push({
        id: 'act-run-all',
        group: 'action',
        label: t.commandPalette.actionRunAll,
        subtitle:
          locale === 'it' ? 'Avvia manualmente tutte le sorgenti abilitate' : 'Manually trigger all enabled sources',
        keywords: 'run pipeline execute trigger all',
        icon: Play,
        onSelect: () => {
          onClose();
          onRunAllPipelines();
        },
      });
      list.push({
        id: 'act-toggle-scheduler',
        group: 'action',
        label: t.commandPalette.actionToggleScheduler,
        subtitle: schedulerStatus?.enabled ? t.scheduler.active : t.scheduler.paused,
        keywords: 'scheduler cron pause resume toggle',
        icon: Clock,
        onSelect: () => {
          onClose();
          toggleScheduler()
            .then((next) => {
              if (next) {
                pushToast(
                  'success',
                  next.enabled
                    ? locale === 'it'
                      ? 'Cron Scheduler riattivato.'
                      : 'Cron Scheduler resumed.'
                    : locale === 'it'
                      ? 'Cron Scheduler messo in pausa.'
                      : 'Cron Scheduler paused.',
                );
              }
            })
            .catch((err) => {
              pushToast('error', err instanceof Error ? err.message : 'Scheduler toggle failed');
            });
        },
      });
    }

    list.push({
      id: 'act-density',
      group: 'action',
      label: t.commandPalette.actionToggleDensity,
      subtitle: density === 'compact' ? t.shell.densityCompact : t.shell.densityComfortable,
      keywords: 'density compact comfortable table ui',
      icon: Rows3,
      onSelect: () => {
        toggleDensity();
        onClose();
      },
    });

    list.push({
      id: 'act-theme',
      group: 'action',
      label: locale === 'it' ? 'Cambia tema (Chiaro / Scuro)' : 'Switch theme (Light / Dark)',
      subtitle:
        locale === 'it'
          ? theme === 'dark'
            ? 'Attivo: Scuro'
            : 'Attivo: Chiaro'
          : theme === 'dark'
            ? 'Active: Dark'
            : 'Active: Light',
      keywords: 'theme dark light mode appearance tema scuro chiaro',
      icon: resolvedTheme === 'dark' ? Sun : Moon,
      onSelect: () => {
        cycleTheme();
        onClose();
      },
    });

    for (const src of sources) {
      list.push({
        id: `src-${src.id}`,
        group: 'source',
        label: src.name,
        subtitle: `${src.id} · ${src.connector.toUpperCase()} · ${src.schedule}`,
        keywords: `${src.id} ${src.name} ${src.connector} ${src.targetTable} ${src.endpointOrPath}`,
        icon: Workflow,
        onSelect: () => {
          onNavigate('sources');
          onClose();
        },
      });
    }

    return list;
  }, [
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
  ]);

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

  if (!open) return null;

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

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/55 px-4 pt-[12vh] backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-lg border border-[#dde3ec] bg-white shadow-2xl dark:border-[#293545] dark:bg-[#161d26]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[#dde3ec] px-4 py-3 dark:border-[#293545]">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.commandPalette.placeholder}
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-[#1e2733] dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[380px] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              {t.commandPalette.emptyResults}
            </div>
          ) : (
            grouped
              .filter((g) => g.entries.length > 0)
              .map((group) => (
                <div key={group.key} className="mb-2 last:mb-0">
                  <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                    {group.title}
                  </p>
                  <div className="space-y-0.5">
                    {group.entries.map(({ item, flatIdx }) => {
                      const Icon = item.icon;
                      const isSelected = flatIdx === selectedIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onMouseEnter={() => setSelectedIndex(flatIdx)}
                          onClick={item.onSelect}
                          className={`flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left transition-colors ${
                            isSelected
                              ? 'bg-blue-50 text-blue-900 dark:bg-blue-500/15 dark:text-blue-200'
                              : 'text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-[#1e2733]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                isSelected ? 'text-blue-700 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500'
                              }`}
                            />
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium">{item.label}</p>
                              {item.subtitle && (
                                <p className="truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                  {item.subtitle}
                                </p>
                              )}
                            </div>
                          </div>
                          {isSelected && (
                            <span className="shrink-0 rounded border border-blue-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-blue-700 dark:border-blue-500/30 dark:bg-[#0f141a] dark:text-blue-400">
                              Enter
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#dde3ec] bg-[#eef2f6]/60 px-4 py-2 text-[11px] text-slate-500 dark:border-[#293545] dark:bg-[#0f141a]/70 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border border-[#dde3ec] bg-white px-1 py-0.5 font-mono text-[10px] dark:border-[#293545] dark:bg-[#161d26]">
                ↑↓
              </kbd>{' '}
              {t.commandPalette.hintNavigate}
            </span>
            <span>
              <kbd className="rounded border border-[#dde3ec] bg-white px-1 py-0.5 font-mono text-[10px] dark:border-[#293545] dark:bg-[#161d26]">
                Enter
              </kbd>{' '}
              {t.commandPalette.hintSelect}
            </span>
            <span>
              <kbd className="rounded border border-[#dde3ec] bg-white px-1 py-0.5 font-mono text-[10px] dark:border-[#293545] dark:bg-[#161d26]">
                Esc
              </kbd>{' '}
              {t.commandPalette.hintClose}
            </span>
          </div>
          <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
