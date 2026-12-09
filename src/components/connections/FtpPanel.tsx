import { FormInput } from '../ui';
import type { UseConnectionsReadyModel } from './useConnections';

export function FtpPanel({ vm }: { vm: UseConnectionsReadyModel }) {
  const { locale, config, setConfig, activeTab } = vm;
  return (
    <>
      {activeTab === 'ftp' && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Host FTP / FTPS</label>
            <FormInput
              type="text"
              value={config.ftp.host}
              onChange={(e) => setConfig({ ...config, ftp: { ...config.ftp, host: e.target.value } })}
              className="py-2 font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {locale === 'it' ? 'Porta' : 'Port'}
            </label>
            <FormInput
              type="number"
              min={1}
              max={65535}
              value={config.ftp.port}
              onChange={(e) => setConfig({ ...config, ftp: { ...config.ftp, port: Number(e.target.value) || 21 } })}
              className="py-2 font-mono tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {locale === 'it' ? 'Cartella remota' : 'Remote Directory'}
            </label>
            <FormInput
              type="text"
              value={config.ftp.remoteDir}
              onChange={(e) => setConfig({ ...config, ftp: { ...config.ftp, remoteDir: e.target.value } })}
              className="py-2 font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {locale === 'it' ? 'Utente' : 'Username'}
            </label>
            <FormInput
              type="text"
              value={config.ftp.username}
              onChange={(e) => setConfig({ ...config, ftp: { ...config.ftp, username: e.target.value } })}
              className="py-2 font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Password</label>
            <FormInput
              type="password"
              value={config.ftp.password}
              onChange={(e) => setConfig({ ...config, ftp: { ...config.ftp, password: e.target.value } })}
              className="py-2 font-mono"
            />
          </div>
          <div className="flex items-end pb-2">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={config.ftp.tls}
                onChange={(e) => setConfig({ ...config, ftp: { ...config.ftp, tls: e.target.checked } })}
                className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0f141a] text-blue-700 dark:text-blue-500"
              />
              <span>{locale === 'it' ? 'Connessione cifrata FTPS (TLS)' : 'Explicit FTPS (TLS)'}</span>
            </label>
          </div>
        </div>
      )}
    </>
  );
}
