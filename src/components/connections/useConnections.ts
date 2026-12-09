import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type {
  ConnectionServiceKey,
  ConnectionsConfig,
  ConnectionsResponse,
  ConnectionTestResult,
} from '../../types/collector';
import {
  CONNECTOR_TABS,
  type ConnectorTabId as ConnectorTab,
  TESTABLE_CONNECTION_SERVICES,
} from '../shared/connectorMetadata';
import { usePagination, useToast } from '../ui';

export function useConnections() {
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
      pushToast('error', err instanceof Error ? err.message : locale === 'it' ? 'Errore salvataggio.' : 'Save failed.');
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
        locale === 'it' ? 'Parametri ripristinati ai valori predefiniti.' : 'Connection settings restored to defaults.',
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : locale === 'it' ? 'Errore ripristino.' : 'Reset failed.');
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
    const keys = TESTABLE_CONNECTION_SERVICES;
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

  const currentTabMeta = CONNECTOR_TABS.find((tab) => tab.id === activeTab)!;
  const activeTestResult = currentTabMeta.testKey ? testResults[currentTabMeta.testKey] : undefined;
  const currentTabLabel = locale === 'it' ? currentTabMeta.labelIt : currentTabMeta.labelEn;

  return {
    authFetch,
    hasPermission,
    t,
    locale,
    pushToast,
    isViewer,
    config,
    setConfig,
    activeTab,
    setActiveTab,
    loading,
    setLoading,
    saving,
    setSaving,
    testingKey,
    setTestingKey,
    testResults,
    setTestResults,
    resetModalOpen,
    setResetModalOpen,
    testResultRows,
    diagPag,
    loadConfig,
    saveConfig,
    resetDefaults,
    testService,
    testAllServices,
    currentTabMeta,
    activeTestResult,
    currentTabLabel,
  };
}

export type UseConnectionsModel = ReturnType<typeof useConnections>;

/** View model after the render guard: config are loaded. */
export type UseConnectionsReadyModel = Omit<UseConnectionsModel, 'config'> & {
  config: NonNullable<UseConnectionsModel['config']>;
};
