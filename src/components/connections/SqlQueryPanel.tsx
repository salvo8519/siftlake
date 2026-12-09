import { FormInput, FormSelect, FormTextarea } from '../ui';
import type { UseConnectionsReadyModel } from './useConnections';

export function SqlQueryPanel({ vm }: { vm: UseConnectionsReadyModel }) {
  const { locale, config, setConfig, activeTab } = vm;
  return (
    <>
      {activeTab === 'sql_query' && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {locale === 'it' ? 'Motore SQL' : 'SQL Dialect'}
            </label>
            <FormSelect
              value={config.sqlQuery.dialect}
              onChange={(e) =>
                setConfig({
                  ...config,
                  sqlQuery: {
                    ...config.sqlQuery,
                    dialect:
                      e.target.value === 'mysql' || e.target.value === 'mssql' || e.target.value === 'oracle'
                        ? e.target.value
                        : 'postgresql',
                  },
                })
              }
              className="py-2"
            >
              <option value="postgresql">PostgreSQL</option>
              <option value="mysql">MySQL / MariaDB</option>
              <option value="mssql">SQL Server (MSSQL)</option>
              <option value="oracle">Oracle</option>
            </FormSelect>
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Host</label>
            <FormInput
              type="text"
              value={config.sqlQuery.host}
              onChange={(e) => setConfig({ ...config, sqlQuery: { ...config.sqlQuery, host: e.target.value } })}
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
              value={config.sqlQuery.port}
              onChange={(e) =>
                setConfig({ ...config, sqlQuery: { ...config.sqlQuery, port: Number(e.target.value) || 5432 } })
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
              value={config.sqlQuery.database}
              onChange={(e) => setConfig({ ...config, sqlQuery: { ...config.sqlQuery, database: e.target.value } })}
              className="py-2 font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {locale === 'it' ? 'Utente (sola lettura)' : 'Username (Read-Only)'}
            </label>
            <FormInput
              type="text"
              value={config.sqlQuery.username}
              onChange={(e) => setConfig({ ...config, sqlQuery: { ...config.sqlQuery, username: e.target.value } })}
              className="py-2 font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Password</label>
            <FormInput
              type="password"
              value={config.sqlQuery.password}
              onChange={(e) => setConfig({ ...config, sqlQuery: { ...config.sqlQuery, password: e.target.value } })}
              className="py-2 font-mono"
            />
          </div>
          <div className="md:col-span-2 lg:col-span-3 space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {locale === 'it' ? 'Query di Estrazione (solo SELECT)' : 'Extraction Query (Read-Only SELECT)'}
            </label>
            <FormTextarea
              rows={3}
              value={config.sqlQuery.query}
              onChange={(e) => setConfig({ ...config, sqlQuery: { ...config.sqlQuery, query: e.target.value } })}
              className="py-2 font-mono"
            />
          </div>
        </div>
      )}
    </>
  );
}
