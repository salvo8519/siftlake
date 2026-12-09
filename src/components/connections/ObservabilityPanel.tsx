import { FormInput, FormSelect } from '../ui';
import type { UseConnectionsReadyModel } from './useConnections';

export function ObservabilityPanel({ vm }: { vm: UseConnectionsReadyModel }) {
  const { locale, config, setConfig, activeTab } = vm;
  return (
    <>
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
    </>
  );
}
