import { FormInput } from '../ui';
import type { UseConnectionsReadyModel } from './useConnections';

export function LocalDirPanel({ vm }: { vm: UseConnectionsReadyModel }) {
  const { locale, config, setConfig, activeTab } = vm;
  return (
    <>
      {activeTab === 'local_dir' && (
        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {locale === 'it' ? 'Cartella' : 'Directory'}
            </label>
            <FormInput
              type="text"
              value={config.localDir.directory}
              onChange={(e) => setConfig({ ...config, localDir: { ...config.localDir, directory: e.target.value } })}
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
              onChange={(e) => setConfig({ ...config, localDir: { ...config.localDir, filePattern: e.target.value } })}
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
    </>
  );
}
