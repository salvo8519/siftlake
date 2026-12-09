import { FormInput } from '../ui';
import type { UseConnectionsReadyModel } from './useConnections';

export function RustfsPanel({ vm }: { vm: UseConnectionsReadyModel }) {
  const { locale, config, setConfig, activeTab } = vm;
  return (
    <>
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
    </>
  );
}
