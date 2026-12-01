import { useEffect, useState } from 'react';
import { Plug, RotateCcw, Save } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import {
  ConnectionsConfig,
  ConnectionsResponse,
  ConnectionServiceKey,
  ConnectionTestResult,
} from '../types/collector';
import {
  Button,
  ConfirmModal,
  FormInput,
  FormSelect,
  FormTextarea,
  PageHeader,
  SectionCard,
  TablePagination,
  usePagination,
  useToast,
} from './ui';
import { WebhooksObservabilityPanel } from './WebhooksObservabilityPanel';

type ConnectorTab =
  | 'sftp'
  | 'http_get'
  | 'local_dir'
  | 'sql_query'
  | 's3_bucket'
  | 'ftp'
  | 'webhook_push'
  | 'postgres'
  | 'rustfs'
  | 'observability'
  | 'webhooks';

interface ConnectorTabMeta {
  id: ConnectorTab;
  group: 'source' | 'infra';
  labelIt: string;
  labelEn: string;
  testKey?: ConnectionServiceKey;
}

const CONNECTOR_TABS: ConnectorTabMeta[] = [
  // Group 1: Inbound Source Connectors (Swiss-army knife)
  { id: 'sftp', group: 'source', labelIt: 'SFTP', labelEn: 'SFTP', testKey: 'sftp' },
  { id: 'http_get', group: 'source', labelIt: 'HTTP / REST', labelEn: 'HTTP / REST', testKey: 'http_get' },
  { id: 'local_dir', group: 'source', labelIt: 'Cartella Locale', labelEn: 'Local Directory', testKey: 'local_dir' },
  { id: 'sql_query', group: 'source', labelIt: 'SQL Esterno', labelEn: 'External SQL', testKey: 'sql_query' },
  { id: 's3_bucket', group: 'source', labelIt: 'S3 Sorgente', labelEn: 'S3 Source', testKey: 's3_bucket' },
  { id: 'ftp', group: 'source', labelIt: 'FTP / FTPS', labelEn: 'FTP / FTPS', testKey: 'ftp' },
  { id: 'webhook_push', group: 'source', labelIt: 'Webhook Push', labelEn: 'Webhook Push', testKey: 'webhook_push' },
  // Group 2: Platform Infrastructure & Targets
  { id: 'postgres', group: 'infra', labelIt: 'PostgreSQL', labelEn: 'PostgreSQL', testKey: 'postgres' },
  { id: 'rustfs', group: 'infra', labelIt: 'Archivio S3', labelEn: 'S3 Archive', testKey: 'rustfs' },
  { id: 'observability', group: 'infra', labelIt: 'Osservabilità', labelEn: 'Observability', testKey: 'loki' },
  { id: 'webhooks', group: 'infra', labelIt: 'Alert & Webhook', labelEn: 'Alerts & Webhooks' },
];

export function ConnectionsView() {
  const { authFetch, hasPermission } = useAuth();
  const { t, locale } = useI18n();
  const { pushToast } = useToast();
  const isViewer = !hasPermission('connections:manage');

  const [config, setConfig] = useState<ConnectionsConfig | null>(null);
  const [activeTab, setActiveTab] = useState<ConnectorTab>('sftp');
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [testingKey, setTestingKey] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Partial<Record<ConnectionServiceKey, ConnectionTestResult>>>({});
  const [resetModalOpen, setResetModalOpen] = useState<boolean>(false);

  const testResultRows = Object.values(testResults) as ConnectionTestResult[];
  const diagPag = usePagination(testResultRows, 10);

  const loadConfig = async () => {
    setLoading(true);
    setTestResults({});
    try {
      const res = await authFetch('/api/connections');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: ConnectionsResponse = await res.json();
      setConfig(data.config);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : locale === 'it'
            ? 'Impossibile caricare le connessioni.'
            : 'Failed to load connections.',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveConfig = async (silent = false): Promise<boolean> => {
    if (!config || isViewer) return false;
    setSaving(true);
    try {
      const res = await authFetch('/api/connections', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error ?? `HTTP ${res.status}`);
      }
      const data: ConnectionsResponse = await res.json();
      setConfig(data.config);
      if (!silent) {
        pushToast(
          'success',
          locale === 'it'
            ? 'Configurazione connessioni salvata e sincronizzata.'
            : 'Connection configuration saved and synced.',
        );
      }
      return true;
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : locale === 'it' ? 'Errore salvataggio.' : 'Save failed.',
      );
      return false;
    } finally {
      setSaving(false);
    }
  };

  const resetDefaults = async () => {
    if (isViewer) return;
    setSaving(true);
    try {
      const res = await authFetch('/api/connections/reset', { method: 'POST' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: ConnectionsResponse = await res.json();
      setConfig(data.config);
      setTestResults({});
      setResetModalOpen(false);
      pushToast(
        'success',
        locale === 'it'
          ? 'Parametri ripristinati ai valori predefiniti.'
          : 'Connection settings restored to defaults.',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : locale === 'it' ? 'Errore ripristino.' : 'Reset failed.',
      );
    } finally {
      setSaving(false);
    }
  };

  const testService = async (service: ConnectionServiceKey) => {
    setTestingKey(service);
    if (!isViewer) {
      await saveConfig(true);
    }
    try {
      const res = await authFetch('/api/connections/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ service }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const result: ConnectionTestResult = await res.json();
      setTestResults((prev) => ({ ...prev, [service]: result }));
      pushToast(result.ok ? 'success' : 'error', `${service}: ${result.summary}`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : `Test ${service} failed.`);
    } finally {
      setTestingKey(null);
    }
  };

  const testAllServices = async () => {
    setTestingKey('all');
    if (!isViewer) {
      const saved = await saveConfig(true);
      if (!saved) {
        setTestingKey(null);
        return;
      }
    }
    const keys: ConnectionServiceKey[] = [
      'sftp',
      'http_get',
      'local_dir',
      'sql_query',
      's3_bucket',
      'ftp',
      'webhook_push',
      'postgres',
      'rustfs',
      'loki',
    ];
    const nextResults: Partial<Record<ConnectionServiceKey, ConnectionTestResult>> = {};
    for (const key of keys) {
      try {
        const res = await authFetch('/api/connections/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ service: key }),
        });
        if (res.ok) {
          nextResults[key] = await res.json();
        }
      } catch {
        // Continue batch diagnostics
      }
    }
    setTestResults(nextResults);
    setTestingKey(null);
    const okCount = Object.values(nextResults).filter((r) => r?.ok).length;
    pushToast(
      okCount === keys.length ? 'success' : 'info',
      locale === 'it'
        ? `Diagnostica completata: ${okCount}/${keys.length} connettori validati.`
        : `Diagnostics completed: ${okCount}/${keys.length} connectors validated.`,
    );
  };

  if (loading || !config) {
    return (
      <div className="rounded-lg border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] p-6 text-xs text-slate-500 dark:text-slate-400">
        {t.connections.loading}
      </div>
    );
  }

  const currentTabMeta = CONNECTOR_TABS.find((tab) => tab.id === activeTab)!;
  const activeTestResult = currentTabMeta.testKey ? testResults[currentTabMeta.testKey] : undefined;
  const currentTabLabel = locale === 'it' ? currentTabMeta.labelIt : currentTabMeta.labelEn;

  return (
    <div className="space-y-5">
      <PageHeader
        title={t.connections.heading}
        subtitle={t.connections.subtitle}
        actions={
          <>
            <Button
              variant="primary"
              size="sm"
              loading={saving}
              disabled={isViewer}
              icon={<Save className="h-3.5 w-3.5" />}
              onClick={() => void saveConfig(false)}
            >
              {saving ? t.connections.savingBtn : t.connections.saveBtn}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={testingKey !== null}
              icon={<Plug className="h-3.5 w-3.5" />}
              onClick={() => void testAllServices()}
            >
              {testingKey === 'all' ? t.connections.testingBtn : t.connections.testAllBtn}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={saving || isViewer}
              icon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={() => setResetModalOpen(true)}
            >
              {t.connections.resetBtn}
            </Button>
          </>
        }
      />

      {isViewer && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/35 px-4 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-300">
          {t.connections.viewerReadOnly}
        </div>
      )}

      <SectionCard bodyClassName="p-5">
        <div className="space-y-3">
          <div>
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
              {locale === 'it' ? 'Connettori Sorgente (Ingresso)' : 'Source Connectors (Inbound)'}
            </p>
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#eef2f6] dark:bg-[#0f141a] border border-[#dde3ec] dark:border-[#293545] p-1">
              {CONNECTOR_TABS.filter((tab) => tab.group === 'source').map((tab) => {
                const tr = tab.testKey ? testResults[tab.testKey] : undefined;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white dark:bg-[#1e2733] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <span>{locale === 'it' ? tab.labelIt : tab.labelEn}</span>
                    {tr && (
                      <span
                        className={`ml-2 font-mono text-[11px] ${
                          tr.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {tr.ok ? 'OK' : 'ERR'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {locale === 'it' ? 'Infrastruttura & Destinazioni' : 'Platform Infrastructure & Targets'}
            </p>
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#eef2f6] dark:bg-[#0f141a] border border-[#dde3ec] dark:border-[#293545] p-1">
              {CONNECTOR_TABS.filter((tab) => tab.group === 'infra').map((tab) => {
                const tr = tab.testKey ? testResults[tab.testKey] : undefined;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white dark:bg-[#1e2733] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <span>{locale === 'it' ? tab.labelIt : tab.labelEn}</span>
                    {tr && (
                      <span
                        className={`ml-2 font-mono text-[11px] ${
                          tr.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {tr.ok ? 'OK' : 'ERR'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-5">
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
                  onChange={(e) =>
                    setConfig({ ...config, sftp: { ...config.sftp, port: Number(e.target.value) || 2222 } })
                  }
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
                    onChange={(e) =>
                      setConfig({ ...config, sftp: { ...config.sftp, privateKeyPath: e.target.value } })
                    }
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

          {activeTab === 'http_get' && (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              <div className="md:col-span-2 space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'URL Endpoint (JSON / REST)' : 'Endpoint URL (JSON / REST)'}
                </label>
                <FormInput
                  type="url"
                  value={config.httpGet.url}
                  onChange={(e) => setConfig({ ...config, httpGet: { ...config.httpGet, url: e.target.value } })}
                  className="py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Bearer Token</label>
                <FormInput
                  type="password"
                  placeholder="API_BEARER_TOKEN"
                  value={config.httpGet.bearerToken}
                  onChange={(e) =>
                    setConfig({ ...config, httpGet: { ...config.httpGet, bearerToken: e.target.value } })
                  }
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
                    value={config.httpGet.timeoutSeconds}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        httpGet: { ...config.httpGet, timeoutSeconds: Number(e.target.value) || 20 },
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
                    value={config.httpGet.maxRetries}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        httpGet: { ...config.httpGet, maxRetries: Number(e.target.value) || 4 },
                      })
                    }
                    className="py-2 font-mono tabular-nums"
                  />
                </div>
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={config.httpGet.useConditionalHeaders}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        httpGet: { ...config.httpGet, useConditionalHeaders: e.target.checked },
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0f141a] text-blue-700 dark:text-blue-500"
                  />
                  <span>
                    {locale === 'it' ? 'Header condizionali (ETag / If-Modified-Since)' : 'Conditional Headers (ETag / If-Modified-Since)'}
                  </span>
                </label>
              </div>
            </div>
          )}

          {activeTab === 'local_dir' && (
            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'Cartella' : 'Directory'}
                </label>
                <FormInput
                  type="text"
                  value={config.localDir.directory}
                  onChange={(e) =>
                    setConfig({ ...config, localDir: { ...config.localDir, directory: e.target.value } })
                  }
                  className="py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'Filtro File (glob)' : 'File Pattern (glob)'}
                </label>
                <FormInput
                  type="text"
                  value={config.localDir.filePattern}
                  onChange={(e) =>
                    setConfig({ ...config, localDir: { ...config.localDir, filePattern: e.target.value } })
                  }
                  className="py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'Dimensione Batch' : 'Batch Size'}
                </label>
                <FormInput
                  type="number"
                  min={1}
                  max={50000}
                  value={config.localDir.batchSize}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      localDir: { ...config.localDir, batchSize: Number(e.target.value) || 500 },
                    })
                  }
                  className="py-2 font-mono tabular-nums"
                />
              </div>
            </div>
          )}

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
                          e.target.value === 'mysql' ||
                          e.target.value === 'mssql' ||
                          e.target.value === 'oracle'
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
                  onChange={(e) =>
                    setConfig({ ...config, sqlQuery: { ...config.sqlQuery, database: e.target.value } })
                  }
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
                  onChange={(e) =>
                    setConfig({ ...config, sqlQuery: { ...config.sqlQuery, username: e.target.value } })
                  }
                  className="py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Password</label>
                <FormInput
                  type="password"
                  value={config.sqlQuery.password}
                  onChange={(e) =>
                    setConfig({ ...config, sqlQuery: { ...config.sqlQuery, password: e.target.value } })
                  }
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

          {activeTab === 's3_bucket' && (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'Endpoint S3' : 'S3 Endpoint URL'}
                </label>
                <FormInput
                  type="url"
                  value={config.s3Bucket.endpoint}
                  onChange={(e) => setConfig({ ...config, s3Bucket: { ...config.s3Bucket, endpoint: e.target.value } })}
                  className="py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'Bucket sorgente' : 'Source Bucket'}
                </label>
                <FormInput
                  type="text"
                  value={config.s3Bucket.bucket}
                  onChange={(e) => setConfig({ ...config, s3Bucket: { ...config.s3Bucket, bucket: e.target.value } })}
                  className="py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'Prefisso / Cartella' : 'Prefix / Folder'}
                </label>
                <FormInput
                  type="text"
                  value={config.s3Bucket.prefix}
                  onChange={(e) => setConfig({ ...config, s3Bucket: { ...config.s3Bucket, prefix: e.target.value } })}
                  className="py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'Regione' : 'Region'}
                </label>
                <FormInput
                  type="text"
                  value={config.s3Bucket.region}
                  onChange={(e) => setConfig({ ...config, s3Bucket: { ...config.s3Bucket, region: e.target.value } })}
                  className="py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'Chiave di accesso' : 'Access Key'}
                </label>
                <FormInput
                  type="text"
                  value={config.s3Bucket.accessKey}
                  onChange={(e) =>
                    setConfig({ ...config, s3Bucket: { ...config.s3Bucket, accessKey: e.target.value } })
                  }
                  className="py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'Chiave segreta' : 'Secret Key'}
                </label>
                <FormInput
                  type="password"
                  value={config.s3Bucket.secretKey}
                  onChange={(e) =>
                    setConfig({ ...config, s3Bucket: { ...config.s3Bucket, secretKey: e.target.value } })
                  }
                  className="py-2 font-mono"
                />
              </div>
              <div className="flex items-end pb-1">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={config.s3Bucket.forcePathStyle}
                    onChange={(e) =>
                      setConfig({ ...config, s3Bucket: { ...config.s3Bucket, forcePathStyle: e.target.checked } })
                    }
                    className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0f141a] text-blue-700 dark:text-blue-500"
                  />
                  <span>{locale === 'it' ? 'Stile percorso S3 (Path-Style)' : 'Force Path-Style S3'}</span>
                </label>
              </div>
            </div>
          )}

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

          {activeTab === 'webhook_push' && (
            <div className="space-y-4">
              <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/60 dark:bg-[#1e2733]/60 px-3.5 py-2.5 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  {locale === 'it' ? 'Endpoint di Ricezione Push: ' : 'Passive Ingestion Endpoint: '}
                </span>
                <code className="font-mono text-blue-700 dark:text-blue-400">POST /api/v1/ingest/:sourceId</code>
                <span className="ml-2 text-slate-500 dark:text-slate-400">
                  (CSV, XLSX, ZIP, PDF, JSON, XML, TXT)
                </span>
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    {locale === 'it' ? 'Segreto firma HMAC' : 'HMAC Signing Secret'}
                  </label>
                  <FormInput
                    type="password"
                    value={config.webhookPush.signingSecret}
                    onChange={(e) =>
                      setConfig({ ...config, webhookPush: { ...config.webhookPush, signingSecret: e.target.value } })
                    }
                    className="py-2 font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    {locale === 'it' ? 'Dimensione massima (MB)' : 'Max Payload (MB)'}
                  </label>
                  <FormInput
                    type="number"
                    min={1}
                    max={50}
                    value={config.webhookPush.maxPayloadMb}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        webhookPush: { ...config.webhookPush, maxPayloadMb: Number(e.target.value) || 5 },
                      })
                    }
                    className="py-2 font-mono tabular-nums"
                  />
                </div>
                <div className="flex flex-col justify-end gap-2 pb-1">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={config.webhookPush.enabled}
                      onChange={(e) =>
                        setConfig({ ...config, webhookPush: { ...config.webhookPush, enabled: e.target.checked } })
                      }
                      className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0f141a] text-blue-700 dark:text-blue-500"
                    />
                    <span>{locale === 'it' ? 'Abilita Webhook Push' : 'Enable Webhook Push'}</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={config.webhookPush.requireHmac}
                      onChange={(e) =>
                        setConfig({ ...config, webhookPush: { ...config.webhookPush, requireHmac: e.target.checked } })
                      }
                      className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0f141a] text-blue-700 dark:text-blue-500"
                    />
                    <span>{locale === 'it' ? 'Richiedi firma HMAC-SHA256' : 'Require HMAC-SHA256 signature'}</span>
                  </label>
                </div>
              </div>
            </div>
          )}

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
                  onChange={(e) =>
                    setConfig({ ...config, postgres: { ...config.postgres, database: e.target.value } })
                  }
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
                  onChange={(e) =>
                    setConfig({ ...config, postgres: { ...config.postgres, username: e.target.value } })
                  }
                  className="py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Password</label>
                <FormInput
                  type="password"
                  value={config.postgres.password}
                  onChange={(e) =>
                    setConfig({ ...config, postgres: { ...config.postgres, password: e.target.value } })
                  }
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
                            e.target.value === 'require' || e.target.value === 'verify-full'
                              ? e.target.value
                              : 'disable',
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

          {activeTab === 'rustfs' && (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'Endpoint S3' : 'S3 Endpoint'}
                </label>
                <FormInput
                  type="url"
                  value={config.rustfs.endpoint}
                  onChange={(e) => setConfig({ ...config, rustfs: { ...config.rustfs, endpoint: e.target.value } })}
                  className="py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'Bucket archivio' : 'Raw Archive Bucket'}
                </label>
                <FormInput
                  type="text"
                  value={config.rustfs.bucket}
                  onChange={(e) => setConfig({ ...config, rustfs: { ...config.rustfs, bucket: e.target.value } })}
                  className="py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'Regione' : 'Region'}
                </label>
                <FormInput
                  type="text"
                  value={config.rustfs.region}
                  onChange={(e) => setConfig({ ...config, rustfs: { ...config.rustfs, region: e.target.value } })}
                  className="py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'Chiave di accesso' : 'Access Key'}
                </label>
                <FormInput
                  type="text"
                  value={config.rustfs.accessKey}
                  onChange={(e) => setConfig({ ...config, rustfs: { ...config.rustfs, accessKey: e.target.value } })}
                  className="py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'Chiave segreta' : 'Secret Key'}
                </label>
                <FormInput
                  type="password"
                  value={config.rustfs.secretKey}
                  onChange={(e) => setConfig({ ...config, rustfs: { ...config.rustfs, secretKey: e.target.value } })}
                  className="py-2 font-mono"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={config.rustfs.forcePathStyle}
                    onChange={(e) =>
                      setConfig({ ...config, rustfs: { ...config.rustfs, forcePathStyle: e.target.checked } })
                    }
                    className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0f141a] text-blue-700 dark:text-blue-500"
                  />
                  <span>{locale === 'it' ? 'Stile percorso S3 (Path-Style)' : 'Force Path-Style S3'}</span>
                </label>
              </div>
            </div>
          )}

          {activeTab === 'observability' && (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'Ambiente' : 'Environment'}
                </label>
                <FormSelect
                  value={config.observability.env}
                  onChange={(e) =>
                    setConfig({ ...config, observability: { ...config.observability, env: e.target.value } })
                  }
                  className="py-2"
                >
                  <option value="local">{locale === 'it' ? 'Locale' : 'Local'}</option>
                  <option value="staging">Staging</option>
                  <option value="production">{locale === 'it' ? 'Produzione' : 'Production'}</option>
                </FormSelect>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'URL invio log (Loki)' : 'Log Push URL (Loki)'}
                </label>
                <FormInput
                  type="url"
                  value={config.observability.lokiUrl}
                  onChange={(e) =>
                    setConfig({ ...config, observability: { ...config.observability, lokiUrl: e.target.value } })
                  }
                  className="py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'URL collettore telemetria (Alloy)' : 'Telemetry Collector URL (Alloy)'}
                </label>
                <FormInput
                  type="url"
                  value={config.observability.alloyUrl}
                  onChange={(e) =>
                    setConfig({ ...config, observability: { ...config.observability, alloyUrl: e.target.value } })
                  }
                  className="py-2 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {locale === 'it' ? 'URL manifest aggiornamenti' : 'Auto-Update Manifest URL'}
                </label>
                <FormInput
                  type="url"
                  value={config.observability.updateManifestUrl}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      observability: { ...config.observability, updateManifestUrl: e.target.value },
                    })
                  }
                  className="py-2 font-mono"
                />
              </div>
            </div>
          )}

          {activeTab === 'webhooks' && <WebhooksObservabilityPanel />}

          {currentTabMeta.testKey && (
            <div className="mt-5 flex flex-col gap-3 border-t border-[#e9eef5] dark:border-[#1e2836] pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-slate-600 dark:text-slate-300">
                {activeTestResult ? (
                  <span>
                    <span
                      className={`font-mono font-semibold ${
                        activeTestResult.ok
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {activeTestResult.ok ? 'OK' : 'ERROR'}
                    </span>
                    <span className="mx-2 text-slate-300 dark:text-slate-600" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {activeTestResult.latencyMs} ms
                    </span>
                    <span className="mx-2 text-slate-300 dark:text-slate-600" aria-hidden="true">
                      ·
                    </span>
                    <span>{activeTestResult.summary}</span>
                  </span>
                ) : (
                  <span>{t.connections.testHint}</span>
                )}
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={testingKey !== null}
                icon={<Plug className="h-3.5 w-3.5" />}
                onClick={() => void testService(currentTabMeta.testKey!)}
              >
                {testingKey === currentTabMeta.testKey
                  ? t.connections.testingBtn
                  : `${t.connections.testBtnPrefix} ${currentTabLabel}`}
              </Button>
            </div>
          )}
        </div>
      </SectionCard>

      {Object.keys(testResults).length > 0 && (
        <SectionCard title={t.connections.diagnosticsTitle} noPadding overflowHidden>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-2.5">{locale === 'it' ? 'Servizio' : 'Service'}</th>
                  <th className="px-4 py-2.5">{locale === 'it' ? 'Stato' : 'Status'}</th>
                  <th className="px-4 py-2.5">Endpoint</th>
                  <th className="px-4 py-2.5 text-right">{locale === 'it' ? 'Latenza' : 'Latency'}</th>
                  <th className="px-5 py-2.5">{locale === 'it' ? 'Dettaglio' : 'Detail'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {diagPag.pageItems.map((tr) => (
                  <tr key={tr.service} className="hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]">
                    <td className="whitespace-nowrap px-5 py-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {tr.service}
                    </td>
                    <td
                      className={`whitespace-nowrap px-4 py-3 font-mono font-semibold ${
                        tr.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {tr.ok ? 'OK' : 'ERROR'}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">{tr.endpoint}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                      {tr.latencyMs} ms
                    </td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{tr.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePagination
            page={diagPag.page}
            pageSize={diagPag.pageSize}
            totalItems={diagPag.totalItems}
            totalPages={diagPag.totalPages}
            onPageChange={diagPag.setPage}
            onPageSizeChange={diagPag.setPageSize}
          />
        </SectionCard>
      )}

      <ConfirmModal
        open={resetModalOpen}
        title={t.connections.resetConfirmTitle}
        description={t.connections.resetConfirmDesc}
        confirmLabel={t.connections.resetBtn}
        cancelLabel={t.common.cancel}
        tone="danger"
        busy={saving}
        onClose={() => setResetModalOpen(false)}
        onConfirm={() => void resetDefaults()}
      />
    </div>
  );
}
