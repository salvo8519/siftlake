import { FormInput } from '../ui';
import type { UseOnboardingWizardReadyModel } from './useOnboardingWizard';

export function SchemaStep({ vm }: { vm: UseOnboardingWizardReadyModel }) {
  const {
    step,
    sampleFilename,
    inferred,
    schemaId,
    setSchemaId,
    schemaName,
    setSchemaName,
    sourceId,
    setSourceId,
    sourceName,
    setSourceName,
    isIt,
  } = vm;
  return (
    <>
      {step === 3 && inferred && (
        <div className="space-y-4">
          <div className="rounded-md border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/35 px-3.5 py-2.5 text-xs text-blue-900 dark:text-blue-200">
            <span className="font-semibold">{sampleFilename}</span> · {inferred.rowsAnalyzed}{' '}
            {isIt ? 'righe analizzate' : 'rows analyzed'} · {inferred.fields.length}{' '}
            {isIt ? 'colonne rilevate' : 'columns detected'} · PK:{' '}
            <span className="font-mono">{inferred.primaryKey.join(', ')}</span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">ID Dataset (Schema)</span>
              <FormInput
                type="text"
                value={schemaId}
                onChange={(e) => setSchemaId(e.target.value)}
                className="font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {isIt ? 'Nome Dataset' : 'Dataset Name'}
              </span>
              <FormInput type="text" value={schemaName} onChange={(e) => setSchemaName(e.target.value)} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">ID Sorgente</span>
              <FormInput
                type="text"
                value={sourceId}
                onChange={(e) => setSourceId(e.target.value)}
                className="font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {isIt ? 'Nome Sorgente' : 'Source Name'}
              </span>
              <FormInput type="text" value={sourceName} onChange={(e) => setSourceName(e.target.value)} />
            </label>
          </div>

          <div className="overflow-x-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2">{isIt ? 'Campo' : 'Field'}</th>
                  <th className="px-3 py-2">{isIt ? 'Tipo rilevato' : 'Inferred Type'}</th>
                  <th className="px-3 py-2">{isIt ? 'Obbligatorio' : 'Required'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {inferred.fields.map((f) => (
                  <tr key={f.name} className="hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]">
                    <td className="px-3 py-1.5 font-mono text-[11px] font-medium text-slate-900 dark:text-slate-100">
                      {f.name}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[11px] text-blue-700 dark:text-blue-400">{f.type}</td>
                    <td className="px-3 py-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                      {f.required ? (isIt ? 'Sì' : 'Yes') : 'No'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
