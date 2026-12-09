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
  ServerCog,
  Settings2,
  Shield,
  ShieldCheck,
  Sun,
  TableProperties,
  Users,
  Workflow,
} from 'lucide-react';
import type { useI18n } from '../../../i18n/I18nContext';
import type { useEventStream } from '../../../realtime/EventStreamContext';
import type { CollectorSourceRecord } from '../../../types/collector';
import type { useTableDensity } from '../TableDensityContext';
import type { useTheme } from '../ThemeContext';
import type { useToast } from '../ToastContext';
import type { CommandItem, CommandPaletteProps } from './shared';

/** Everything the command list depends on (the deps of the original useMemo). */
export interface CommandItemsContext {
  t: ReturnType<typeof useI18n>['t'];
  canManageUsers: boolean;
  canViewGovernance: boolean;
  canRun: boolean;
  schedulerStatus: ReturnType<typeof useEventStream>['schedulerStatus'];
  density: ReturnType<typeof useTableDensity>['density'];
  theme: ReturnType<typeof useTheme>['theme'];
  resolvedTheme: ReturnType<typeof useTheme>['resolvedTheme'];
  cycleTheme: ReturnType<typeof useTheme>['cycleTheme'];
  sources: CollectorSourceRecord[];
  locale: ReturnType<typeof useI18n>['locale'];
  onNavigate: CommandPaletteProps['onNavigate'];
  onClose: CommandPaletteProps['onClose'];
  onRunAllPipelines: CommandPaletteProps['onRunAllPipelines'];
  toggleDensity: ReturnType<typeof useTableDensity>['toggleDensity'];
  toggleScheduler: ReturnType<typeof useEventStream>['toggleScheduler'];
  pushToast: ReturnType<typeof useToast>['pushToast'];
}

/** Builds the palette commands; pure, so the hook memoizes it on the same deps. */
export function buildCommandItems({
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
}: CommandItemsContext): CommandItem[] {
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
}
