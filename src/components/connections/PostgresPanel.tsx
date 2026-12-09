import { FormInput, FormSelect } from '../ui';
import type { UseConnectionsReadyModel } from './useConnections';

export function PostgresPanel({ vm }: { vm: UseConnectionsReadyModel }) {
  const { locale, config, setConfig, activeTab } = vm;
  return (
    <>
      {activeTab === 'postgres' && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Host PostgreSQL</label>
            <FormInput
              type="text"
              value={config.postgres.host}
              onChange={(e) => setConfig({ ...config, postgres: { ...config.postgres, host: e.target.value } })}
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
              value={config.postgres.port}
              onChange={(e) =>
                setConfig({ ...config, postgres: { ...config.postgres, port: Number(e.target.value) || 5432 } })
              }
              className="py-2 font-mono tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {locale === 'it' ? 'Nome database' : 'Database'}
            </label>
            <FormInput
              type="text"
              value={config.postgres.database}
              onChange={(e) => setConfig({ ...config, postgres: { ...config.postgres, database: e.target.value } })}
              className="py-2 font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {locale === 'it' ? 'Utente' : 'Username'}
            </label>
            <FormInput
              type="text"
              value={config.postgres.username}
              onChange={(e) => setConfig({ ...config, postgres: { ...config.postgres, username: e.target.value } })}
              className="py-2 font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Password</label>
            <FormInput
              type="password"
              value={config.postgres.password}
              onChange={(e) => setConfig({ ...config, postgres: { ...config.postgres, password: e.target.value } })}
              className="py-2 font-mono"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {locale === 'it' ? 'Modalità SSL' : 'SSL Mode'}
              </label>
              <FormSelect
                value={config.postgres.sslMode}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    postgres: {
                      ...config.postgres,
                      sslMode:
                        e.target.value === 'require' || e.target.value === 'verify-full' ? e.target.value : 'disable',
                    },
                  })
                }
                className="py-2"
              >
                <option value="disable">{locale === 'it' ? 'Disabilitato' : 'Disabled'}</option>
                <option value="require">{locale === 'it' ? 'Obbligatorio (require)' : 'Required'}</option>
                <option value="verify-full">{locale === 'it' ? 'Verifica completa' : 'Verify Full'}</option>
              </FormSelect>
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {locale === 'it' ? 'Durata Lock (s)' : 'Lock TTL (s)'}
              </label>
              <FormInput
                type="number"
                min={10}
                max={3600}
                value={config.postgres.lockTtlSeconds}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    postgres: { ...config.postgres, lockTtlSeconds: Number(e.target.value) || 300 },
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
