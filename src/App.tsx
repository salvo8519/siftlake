import { Component, ErrorInfo, ReactNode, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  BookOpen,
  CalendarClock,
  ClipboardList,
  Database,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Search,
  ServerCog,
  Settings,
  Settings2,
  Shield,
  ShieldCheck,
  TableProperties,
  Users,
  Workflow,
} from 'lucide-react';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { ApiManagementView } from './components/ApiManagementView';
import { AuditLogsView } from './components/AuditLogsView';
import { ConnectionsView } from './components/ConnectionsView';
import { DashboardView } from './components/DashboardView';
import { DatasetsView } from './components/DatasetsView';
import { EnterpriseSecurityView } from './components/EnterpriseSecurityView';
import { ExecutionsView } from './components/ExecutionsView';
import { JobsView } from './components/JobsView';
import { LoginView } from './components/LoginView';
import { QuarantineView } from './components/QuarantineView';
import { RolesView } from './components/RolesView';
import { SchedulerView } from './components/SchedulerView';
import { SchemasView } from './components/SchemasView';
import { SessionsDrawer } from './components/SessionsDrawer';
import { SettingsDrawer } from './components/SettingsDrawer';
import { SourcesView } from './components/SourcesView';
import { UsersView } from './components/UsersView';
import { CommandPalette } from './components/ui/CommandPalette';
import { PinnableSidebar, SidebarNavItem, SidebarSection } from './components/ui/PinnableSidebar';
import { TableDensityProvider } from './components/ui/TableDensityContext';
import { ThemeProvider, ThemeQuickToggle } from './components/ui/ThemeContext';
import { ToastProvider, useToast } from './components/ui/ToastContext';
import { I18nProvider, useI18n } from './i18n/I18nContext';
import { EventStreamProvider, useEventStream } from './realtime/EventStreamContext';
import { ActiveSection, DemoExecutionSummary } from './types/collector';
import { APP_VERSION_LABEL } from './version';

interface NavEntry extends SidebarNavItem<ActiveSection> {
  group: 'ops' | 'governance' | 'security';
}

const NAV_CONFIG: NavEntry[] = [
  { id: 'dashboard', group: 'ops', icon: LayoutDashboard },
  { id: 'sources', group: 'ops', icon: Workflow },
  { id: 'jobs', group: 'ops', icon: Layers },
  { id: 'scheduler', group: 'ops', icon: CalendarClock },
  { id: 'executions', group: 'ops', icon: Activity },
  { id: 'schemas', group: 'ops', icon: TableProperties },
  { id: 'datasets', group: 'ops', icon: Database },
  { id: 'quarantine', group: 'ops', icon: AlertTriangle },
  { id: 'connections', group: 'ops', icon: Settings2 },
  { id: 'api', group: 'ops', icon: BookOpen },
  { id: 'users', group: 'governance', icon: Users },
  { id: 'roles', group: 'governance', icon: Shield },
  { id: 'audit', group: 'governance', icon: ClipboardList },
  { id: 'security_oidc', group: 'security', icon: ShieldCheck },
  { id: 'security_kms', group: 'security', icon: KeyRound },
  { id: 'security_mtls', group: 'security', icon: Lock },
  { id: 'security_queue', group: 'security', icon: ServerCog },
  { id: 'security_backups', group: 'security', icon: Archive },
];

function AuthenticatedConsole() {
  const { workspace, hasPermission, authFetch, logout } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();
  const { eventTick } = useEventStream();

  const [activeSection, setActiveSection] = useState<ActiveSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [paletteOpen, setPaletteOpen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [sessionsOpen, setSessionsOpen] = useState<boolean>(false);
  const [refreshSignal, setRefreshSignal] = useState<number>(0);
  const [runningAll, setRunningAll] = useState<boolean>(false);

  const canRunPipeline = hasPermission('pipeline:run');
  const canManageUsers = hasPermission('users:manage');
  const canViewGovernance = hasPermission('roles:manage') || hasPermission('users:manage');
  const combinedRefresh = refreshSignal + eventTick;

  useEffect(() => {
    const onGlobalKeyDown = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (ev.key === 'Escape' && mobileMenuOpen) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [mobileMenuOpen]);

  const handleNavigate = (section: ActiveSection) => {
    setActiveSection(section);
    setMobileMenuOpen(false);
  };

  const handleRunAllPipelines = async () => {
    if (!canRunPipeline || runningAll) return;
    setRunningAll(true);
    try {
      const res = await authFetch('/api/sources/run-all', { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      const executions = (Array.isArray(body.executions) ? body.executions : []) as DemoExecutionSummary[];
      const okCount = executions.filter((ex) => ex.status === 'SUCCESS').length;
      const warnCount = executions.filter((ex) => ex.status === 'PARTIAL' || ex.status === 'FAILED').length;
      pushToast(
        warnCount > 0 ? 'info' : 'success',
        locale === 'it'
          ? `Pipeline completata (${executions.length} sorgenti · ${okCount} OK · ${warnCount} con anomalie).`
          : `Pipeline completed (${executions.length} sources · ${okCount} OK · ${warnCount} with warnings).`,
      );
      setRefreshSignal((s) => s + 1);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : locale === 'it' ? 'Esecuzione fallita.' : 'Pipeline run failed.',
      );
    } finally {
      setRunningAll(false);
    }
  };

  const opsNav = NAV_CONFIG.filter((n) => n.group === 'ops');
  const governanceNav = NAV_CONFIG.filter((n) => {
    if (n.group !== 'governance') return false;
    if (n.id === 'users') return canManageUsers;
    return canViewGovernance;
  });
  const securityNav = NAV_CONFIG.filter((n) => n.group === 'security' && canViewGovernance);

  const sidebarSections: SidebarSection<ActiveSection>[] = [
    { id: 'ops', label: t.nav.operationsGroup, items: opsNav },
    { id: 'governance', label: t.nav.governanceGroup, items: governanceNav },
    { id: 'security', label: t.nav.securityGroup, items: securityNav },
  ];

  const isSecuritySection = activeSection.startsWith('security_');
  const isGovernanceSection =
    activeSection === 'users' || activeSection === 'roles' || activeSection === 'audit';

  return (
    <div className="flex min-h-screen bg-[#f5f7fa] text-slate-900 dark:bg-[#0f141a] dark:text-slate-100">
      <PinnableSidebar<ActiveSection>
        brand={t.brand}
        activeId={activeSection}
        onSelect={handleNavigate}
        sections={sidebarSections}
        getLabel={(id) => t.nav[id]}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[#dde3ec] bg-white px-4 dark:border-[#293545] dark:bg-[#161d26] lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={t.shell.openMenuAria}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#dde3ec] bg-white text-slate-700 hover:bg-slate-50 dark:border-[#293545] dark:bg-[#1e2733] dark:text-slate-200 dark:hover:bg-[#253040] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">
              <span className="hidden font-medium text-slate-600 dark:text-slate-300 sm:inline">
                {workspace?.name ?? t.brand}
              </span>
              <span className="hidden sm:inline" aria-hidden="true">
                /
              </span>
              {(isSecuritySection || isGovernanceSection) && (
                <>
                  <span className="hidden font-medium text-slate-500 dark:text-slate-400 md:inline">
                    {isSecuritySection ? t.nav.securityGroup : t.nav.governanceGroup}
                  </span>
                  <span className="hidden md:inline" aria-hidden="true">
                    /
                  </span>
                </>
              )}
              <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                {t.titles[activeSection]}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label={t.shell.commandTrigger}
              className="hidden items-center gap-2 rounded-md border border-[#dde3ec] bg-[#eef2f6]/60 px-2.5 py-1.5 text-xs text-slate-500 transition-colors hover:border-slate-300 hover:bg-white hover:text-slate-800 dark:border-[#293545] dark:bg-[#0f141a] dark:text-slate-400 dark:hover:border-slate-600 dark:hover:bg-[#1e2733] dark:hover:text-slate-100 md:inline-flex"
            >
              <Search className="h-3.5 w-3.5 text-slate-400" />
              <span>{t.shell.commandTrigger}</span>
              <kbd className="rounded border border-[#dde3ec] bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-400 dark:border-[#293545] dark:bg-[#161d26] dark:text-slate-500">
                Ctrl+K
              </kbd>
            </button>

            <span
              className="mx-0.5 hidden h-5 w-px bg-[#dde3ec] dark:bg-[#293545] md:inline-block"
              aria-hidden="true"
            />

            <span
              className="hidden font-mono text-[11px] font-medium text-slate-500 tabular-nums whitespace-nowrap dark:text-slate-400 sm:inline"
              title={`SiftLake ${APP_VERSION_LABEL}`}
            >
              {APP_VERSION_LABEL}
            </span>

            <ThemeQuickToggle />

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title={locale === 'it' ? 'Impostazioni' : 'Settings'}
              aria-label={locale === 'it' ? 'Apri impostazioni' : 'Open settings'}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#dde3ec] bg-white text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 dark:border-[#293545] dark:bg-[#1e2733] dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-[#253040] dark:hover:text-slate-100"
            >
              <Settings className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => void logout()}
              title={locale === 'it' ? 'Esci' : 'Sign out'}
              aria-label={locale === 'it' ? 'Esci dalla sessione' : 'Sign out'}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#dde3ec] bg-white text-slate-600 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-[#293545] dark:bg-[#1e2733] dark:text-slate-300 dark:hover:border-rose-500/40 dark:hover:bg-rose-500/10 dark:hover:text-rose-400"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 sm:p-6">
          {activeSection === 'dashboard' && (
            <DashboardView onNavigate={handleNavigate} refreshSignal={combinedRefresh} />
          )}
          {activeSection === 'sources' && <SourcesView refreshSignal={combinedRefresh} />}
          {activeSection === 'jobs' && <JobsView refreshSignal={combinedRefresh} />}
          {activeSection === 'scheduler' && <SchedulerView refreshSignal={combinedRefresh} />}
          {activeSection === 'executions' && <ExecutionsView refreshSignal={combinedRefresh} />}
          {activeSection === 'schemas' && <SchemasView refreshSignal={combinedRefresh} />}
          {activeSection === 'datasets' && <DatasetsView refreshSignal={combinedRefresh} />}
          {activeSection === 'quarantine' && <QuarantineView refreshSignal={combinedRefresh} />}
          {activeSection === 'connections' && <ConnectionsView />}
          {activeSection === 'api' && <ApiManagementView refreshSignal={combinedRefresh} />}
          {activeSection === 'users' && <UsersView />}
          {activeSection === 'roles' && <RolesView />}
          {activeSection === 'audit' && <AuditLogsView refreshSignal={combinedRefresh} />}
          {activeSection === 'security_oidc' && (
            <EnterpriseSecurityView section="oidc" refreshSignal={combinedRefresh} />
          )}
          {activeSection === 'security_kms' && (
            <EnterpriseSecurityView section="kms" refreshSignal={combinedRefresh} />
          )}
          {activeSection === 'security_mtls' && (
            <EnterpriseSecurityView section="mtls" refreshSignal={combinedRefresh} />
          )}
          {activeSection === 'security_queue' && (
            <EnterpriseSecurityView section="queue" refreshSignal={combinedRefresh} />
          )}
          {activeSection === 'security_backups' && (
            <EnterpriseSecurityView section="backups" refreshSignal={combinedRefresh} />
          )}
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigate={handleNavigate}
        onRunAllPipelines={() => void handleRunAllPipelines()}
      />

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onOpenSessions={() => {
          setSettingsOpen(false);
          setSessionsOpen(true);
        }}
      />

      <SessionsDrawer open={sessionsOpen} onClose={() => setSessionsOpen(false)} />
    </div>
  );
}

function AppGate() {
  const { ready, user } = useAuth();
  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f5f7fa] text-xs text-slate-500 dark:bg-[#0f141a] dark:text-slate-400">
        SiftLake...
      </div>
    );
  }
  if (!user) {
    return <LoginView />;
  }
  return <AuthenticatedConsole />;
}

class ConsoleErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Errore imprevisto nella console.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[UDC Console ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#f5f7fa] p-6 dark:bg-[#0f141a]">
          <div className="w-full max-w-md rounded-lg border border-[#dde3ec] bg-white p-6 space-y-3 dark:border-[#293545] dark:bg-[#161d26]">
            <h1 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Errore di rendering della Console
            </h1>
            <p className="font-mono text-xs text-red-700 break-words dark:text-red-400">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="rounded-md bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              Riprova
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <ConsoleErrorBoundary>
      <ThemeProvider>
        <I18nProvider>
          <TableDensityProvider>
            <ToastProvider>
              <AuthProvider>
                <EventStreamProvider>
                  <AppGate />
                </EventStreamProvider>
              </AuthProvider>
            </ToastProvider>
          </TableDensityProvider>
        </I18nProvider>
      </ThemeProvider>
    </ConsoleErrorBoundary>
  );
}
