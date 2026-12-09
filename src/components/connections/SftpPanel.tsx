import { FormInput, FormSelect } from '../ui';
import type { UseConnectionsReadyModel } from './useConnections';

export function SftpPanel({ vm }: { vm: UseConnectionsReadyModel }) {
  const { locale, config, setConfig, activeTab } = vm;
  return (
    <>
      {activeTab === 'sftp' && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Host SFTP</label>
            <FormInput
              type="text"
              value={config.sftp.host}
              onChange={(e) => setConfig({ ...config, sftp: { ...config.sftp, host: e.target.value } })}
              className="py-2 font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {locale === 'it' ? 'Porta TCP' : 'TCP Port'}
            </label>
            <FormInput
              type="number"
              min={1}
              max={65535}
              value={config.sftp.port}
              onChange={(e) => setConfig({ ...config, sftp: { ...config.sftp, port: Number(e.target.value) || 2222 } })}
              className="py-2 font-mono tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {locale === 'it' ? 'Utente SSH / SFTP' : 'SSH / SFTP Username'}
            </label>
            <FormInput
              type="text"
              value={config.sftp.username}
              onChange={(e) => setConfig({ ...config, sftp: { ...config.sftp, username: e.target.value } })}
              className="py-2 font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {locale === 'it' ? 'Metodo Autenticazione' : 'Auth Method'}
            </label>
            <FormSelect
              value={config.sftp.authMethod}
              onChange={(e) =>
                setConfig({
                  ...config,
                  sftp: {
                    ...config.sftp,
                    authMethod: e.target.value === 'private_key' ? 'private_key' : 'password',
                  },
                })
              }
              className="py-2"
            >
              <option value="password">Password</option>
              <option value="private_key">
                {locale === 'it' ? 'Chiave Privata SSH (PEM / Ed25519)' : 'SSH Private Key (PEM / Ed25519)'}
              </option>
            </FormSelect>
          </div>
          {config.sftp.authMethod === 'password' ? (
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Password</label>
              <FormInput
                type="password"
                value={config.sftp.password}
                onChange={(e) => setConfig({ ...config, sftp: { ...config.sftp, password: e.target.value } })}
                className="py-2 font-mono"
              />
            </div>
          ) : (
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {locale === 'it' ? 'Percorso Chiave Privata' : 'Private Key Path'}
              </label>
              <FormInput
                type="text"
                placeholder="/etc/collector/keys/id_ed25519"
                value={config.sftp.privateKeyPath}
                onChange={(e) => setConfig({ ...config, sftp: { ...config.sftp, privateKeyPath: e.target.value } })}
                className="py-2 font-mono"
              />
            </div>
          )}
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {locale === 'it' ? 'Percorso Remoto' : 'Remote Path'}
            </label>
            <FormInput
              type="text"
              value={config.sftp.remotePath}
              onChange={(e) => setConfig({ ...config, sftp: { ...config.sftp, remotePath: e.target.value } })}
              className="py-2 font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {locale === 'it' ? 'File known_hosts' : 'known_hosts Path'}
            </label>
            <FormInput
              type="text"
              placeholder="/etc/collector/known_hosts"
              value={config.sftp.knownHostsPath}
              onChange={(e) => setConfig({ ...config, sftp: { ...config.sftp, knownHostsPath: e.target.value } })}
              className="py-2 font-mono"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Timeout (s)</label>
              <FormInput
                type="number"
                min={1}
                max={300}
                value={config.sftp.timeoutSeconds}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    sftp: { ...config.sftp, timeoutSeconds: Number(e.target.value) || 30 },
                  })
                }
                className="py-2 font-mono tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {locale === 'it' ? 'Tentativi max' : 'Max Retries'}
              </label>
              <FormInput
                type="number"
                min={1}
                max={10}
                value={config.sftp.maxRetries}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    sftp: { ...config.sftp, maxRetries: Number(e.target.value) || 3 },
                  })
                }
                className="py-2 font-mono tabular-nums"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
