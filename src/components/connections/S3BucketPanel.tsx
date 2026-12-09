import { FormInput } from '../ui';
import type { UseConnectionsReadyModel } from './useConnections';

export function S3BucketPanel({ vm }: { vm: UseConnectionsReadyModel }) {
  const { locale, config, setConfig, activeTab } = vm;
  return (
    <>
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
              onChange={(e) => setConfig({ ...config, s3Bucket: { ...config.s3Bucket, accessKey: e.target.value } })}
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
              onChange={(e) => setConfig({ ...config, s3Bucket: { ...config.s3Bucket, secretKey: e.target.value } })}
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
    </>
  );
}
