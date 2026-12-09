import { formatTransformLabel } from '../../utils/formatters';
import { RightDrawer } from '../ui';
import type { UseDatasetsModel } from './useDatasets';

export function DatasetSchemaDrawer({ vm }: { vm: UseDatasetsModel }) {
  const { locale, t, activeDatasetId, activeSchema, lineageField, setLineageField, lineageEdges, loadingLineage } = vm;
  return (
    <>
      <RightDrawer
        open={Boolean(lineageField)}
        onClose={() => setLineageField(null)}
        title={`${locale === 'it' ? 'Tracciabilità Colonne' : 'Column Lineage'} · ${activeSchema?.name ?? activeDatasetId}${lineageField && lineageField !== '*' ? `.${lineageField}` : ''}`}
        subtitle={
          locale === 'it'
            ? 'Origine del dato: file sorgente, colonna di partenza e trasformazione applicata.'
            : 'Data provenance: source file, incoming column, and applied transform.'
        }
        widthClass="max-w-2xl"
      >
        {loadingLineage ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : lineageEdges.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-400 dark:text-slate-500">
            {locale === 'it'
              ? 'Nessuna traccia registrata per questa colonna. Esegui una pipeline verso questo dataset.'
              : 'No lineage edges recorded for this column yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2">{locale === 'it' ? 'Campo Destinazione' : 'Target Field'}</th>
                  <th className="px-3 py-2">
                    {locale === 'it' ? 'Colonna Sorgente → Trasformazione' : 'Source Column → Transform'}
                  </th>
                  <th className="px-3 py-2">{locale === 'it' ? 'Sorgente / File' : 'Source / File'}</th>
                  <th className="px-3 py-2 text-right">{locale === 'it' ? 'Righe' : 'Rows'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] font-mono text-[11px]">
                {lineageEdges.map((edge) => (
                  <tr key={edge.id} className="hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]">
                    <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">
                      {edge.targetField}{' '}
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">v{edge.schemaVersion}</span>
                    </td>
                    <td className="px-3 py-2 text-blue-700 dark:text-blue-400">
                      {edge.sourceColumn} →{' '}
                      <span className="font-sans text-slate-600 dark:text-slate-300">
                        {formatTransformLabel(edge.transform, locale)}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                      {edge.sourceId} · {edge.sourceFile}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700 dark:text-slate-300">
                      {edge.sampleCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </RightDrawer>
    </>
  );
}
