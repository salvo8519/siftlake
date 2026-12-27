import { Clock, Globe, LogOut, MonitorSmartphone, Palette, Rows3, Tag, User } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { type DisplayTimeZone, type Locale, useI18n } from '../i18n/I18nContext';
import { DISPLAY_TIMEZONE_OPTIONS } from '../utils/dateFormat';
import { API_VERSION, APP_VERSION_LABEL, RELEASE_CHANNEL } from '../version';
import { RightDrawer } from './ui/RightDrawer';
import { useTableDensity } from './ui/TableDensityContext';
import { ThemeToggle } from './ui/ThemeContext';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  onOpenSessions: () => void;
}

export function SettingsDrawer({ open, onClose, onOpenSessions }: SettingsDrawerProps) {
  const { user, workspace, logout } = useAuth();
  const { locale, setLocale, displayTimeZone, setDisplayTimeZone, t } = useI18n();
  const { density, setDensity } = useTableDensity();
  const isIt = locale === 'it';

  const handleSignOut = () => {
    onClose();
    void logout();
  };

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={isIt ? 'Impostazioni' : 'Settings'}
      subtitle={isIt ? 'Preferenze interfaccia, lingua e account' : 'Interface preferences, language and account'}
      widthClass="max-w-sm"
    >
      <div className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
        {/* Language */}
        <section className="pb-5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Globe className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span>{t.shell.languageLabel}</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {isIt ? 'Seleziona la lingua della console operativa.' : 'Select the operating console display language.'}
          </p>
          <div
            role="group"
            aria-label={t.shell.languageLabel}
            className="mt-3 grid grid-cols-2 gap-0.5 rounded-md border border-[#dde3ec] bg-[#eef2f6] p-0.5 dark:border-[#293545] dark:bg-[#0f141a]"
          >
            {(
              [
                { code: 'it' as Locale, label: 'Italiano', short: 'IT' },
                { code: 'en' as Locale, label: 'English', short: 'EN' },
              ] as const
            ).map((opt) => {
              const active = locale === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => setLocale(opt.code)}
                  aria-pressed={active}
                  className={`inline-flex items-center justify-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-[#253040] dark:text-slate-100'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">{opt.short}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Display Timezone (UI only) */}
        <section className="py-5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Clock className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span>{isIt ? 'Fuso orario (solo visualizzazione)' : 'Display Timezone (view only)'}</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {isIt
              ? 'Imposta come mostrare le date in console. Database, API, export CSV e cron/job restano sempre in UTC o nel fuso del singolo job.'
              : 'Controls how timestamps are displayed in the console. Database, APIs, CSV exports, and cron/job schedules stay in UTC or each job timezone.'}
          </p>
          <select
            aria-label={isIt ? 'Fuso orario di visualizzazione' : 'Display timezone'}
            data-testid="settings-display-timezone"
            value={displayTimeZone}
            onChange={(e) => setDisplayTimeZone(e.target.value as DisplayTimeZone)}
            className="mt-3 w-full rounded-md border border-[#dde3ec] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 transition-colors focus:border-blue-500 focus:outline-none dark:border-[#293545] dark:bg-[#1e2733] dark:text-slate-100"
          >
            {DISPLAY_TIMEZONE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {isIt ? opt.labelIt : opt.labelEn}
              </option>
            ))}
          </select>
        </section>

        {/* Theme */}
        <section className="py-5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Palette className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span>{isIt ? 'Tema interfaccia' : 'Interface Theme'}</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {isIt ? 'Scegli tra modalità chiara e scura.' : 'Choose between light and dark mode.'}
          </p>
          <div className="mt-3">
            <ThemeToggle variant="drawer" />
          </div>
        </section>

        {/* Table Density */}
        <section className="py-5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Rows3 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span>{t.shell.densityLabel}</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {isIt
              ? 'Regola la spaziatura verticale delle griglie dati.'
              : 'Adjust vertical row spacing across data tables.'}
          </p>
          <div
            role="group"
            aria-label={t.shell.densityLabel}
            className="mt-3 grid grid-cols-2 gap-0.5 rounded-md border border-[#dde3ec] bg-[#eef2f6] p-0.5 dark:border-[#293545] dark:bg-[#0f141a]"
          >
            {(
              [
                { id: 'comfortable', label: t.shell.densityComfortable },
                { id: 'compact', label: t.shell.densityCompact },
              ] as const
            ).map((opt) => {
              const active = density === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDensity(opt.id)}
                  aria-pressed={active}
                  className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-[#253040] dark:text-slate-100'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Account & Sessions */}
        {user && (
          <section className="py-5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <User className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              <span>{isIt ? 'Account e sessione' : 'Account & Session'}</span>
            </div>
            <div className="mt-3 space-y-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{user.fullName}</p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px]">
                <span className="text-blue-700 dark:text-blue-400">{user.roleName}</span>
                <span className="text-slate-300 dark:text-slate-600">·</span>
                <span className="text-slate-500 dark:text-slate-400">{user.username}</span>
              </div>
              {workspace?.name && <p className="text-[11px] text-slate-500 dark:text-slate-400">{workspace.name}</p>}
            </div>

            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={onOpenSessions}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-[#dde3ec] bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-[#293545] dark:bg-[#1e2733] dark:text-slate-200 dark:hover:bg-[#253040]"
              >
                <MonitorSmartphone className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                <span>{t.sessions.triggerLabel}</span>
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-red-200 bg-red-50/70 px-3 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100/80 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400 dark:hover:bg-red-950/60"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{t.shell.signOut}</span>
              </button>
            </div>
          </section>
        )}

        {/* Platform Version */}
        <section className="pt-5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Tag className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span>{isIt ? 'Versione piattaforma' : 'Platform Version'}</span>
          </div>
          <dl className="mt-2.5 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <dt className="text-slate-500 dark:text-slate-400">{isIt ? 'Console' : 'Console'}</dt>
              <dd className="font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
                {APP_VERSION_LABEL}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-500 dark:text-slate-400">{isIt ? 'Contratto API' : 'API Contract'}</dt>
              <dd className="font-mono font-medium text-slate-700 tabular-nums dark:text-slate-300">v{API_VERSION}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-500 dark:text-slate-400">{isIt ? 'Canale' : 'Channel'}</dt>
              <dd className="font-mono text-[11px] capitalize text-slate-600 dark:text-slate-400">{RELEASE_CHANNEL}</dd>
            </div>
          </dl>
        </section>
      </div>
    </RightDrawer>
  );
}
