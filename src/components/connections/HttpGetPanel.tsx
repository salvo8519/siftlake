import { FormInput } from '../ui';
import type { UseConnectionsReadyModel } from './useConnections';

export function HttpGetPanel({ vm }: { vm: UseConnectionsReadyModel }) {
  const { locale, config, setConfig, activeTab } = vm;
  return (
    <>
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
              onChange={(e) => setConfig({ ...config, httpGet: { ...config.httpGet, bearerToken: e.target.value } })}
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
                {locale === 'it'
                  ? 'Header condizionali (ETag / If-Modified-Since)'
                  : 'Conditional Headers (ETag / If-Modified-Since)'}
              </span>
            </label>
          </div>
        </div>
      )}
    </>
  );
}
