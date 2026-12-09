import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type { ColumnLineageEdge, DatasetSchemaRecord } from '../../types/collector';
import { formatTransformLabel } from '../../utils/formatters';
import { RightDrawer } from '../ui';

interface SchemaLineageDrawerProps {
  schema: DatasetSchemaRecord | null;
  onClose: () => void;
}

export function SchemaLineageDrawer({ schema, onClose }: SchemaLineageDrawerProps) {
  const { authFetch } = useAuth();
  const { locale, t } = useI18n();
  const [edges, setEdges] = useState<ColumnLineageEdge[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!schema) return;
    let active = true;
    setEdges([]);
    setLoading(true);
    void (async () => {
      try {
        const res = await authFetch(`/api/lineage?datasetId=${encodeURIComponent(schema.id)}`);
        if (active && res.ok) {
          const b = (await res.json()) as { edges: ColumnLineageEdge[] };
          setEdges(b.edges ?? []);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [schema, authFetch]);

  return (
    <RightDrawer
      open={Boolean(schema)}
      onClose={onClose}
      title={
        schema
          ? `${locale === 'it' ? 'Tracciabilità Colonne' : 'Column Data Lineage'} · ${schema.id}`
          : locale === 'it'
            ? 'Tracciabilità Colonne'
            : 'Column Data Lineage'
      }
      subtitle={
        locale === 'it'
          ? 'Tracciabilità end-to-end da file sorgente e colonna di ingresso fino al campo target validato.'
          : 'End-to-end traceability from source file and incoming column to validated target field.'
      }
      widthClass="max-w-3xl"
    >
      {loading ? (
        <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
      ) : edges.length === 0 ? (
        <p className="py-8 text-center text-xs text-slate-400 dark:text-slate-500">
          {locale === 'it'
            ? 'Nessun evento di tracciabilità registrato per questo dataset. Esegui almeno una pipeline.'
            : 'No lineage edges recorded yet for this dataset. Run a pipeline first.'}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733] text-[10px] font-semibold uppercase text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-3 py-2">{locale === 'it' ? 'Campo Destinazione' : 'Target Field'}</th>
                <th className="px-3 py-2">
                  {locale === 'it' ? 'Colonna Sorgente → Trasformazione' : 'Source Column → Transform'}
                </th>
                <th className="px-3 py-2">{locale === 'it' ? 'Sorgente / File' : 'Source / File'}</th>
                <th className="px-3 py-2 text-right">{locale === 'it' ? 'Righe' : 'Rows'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] text-[11px]">
              {edges.map((edge) => (
                <tr key={edge.id}>
                  <td className="px-3 py-2 font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {edge.targetField}{' '}
                    <span className="text-[10px] text-slate-400 dark:text-slate-500">v{edge.schemaVersion}</span>
                  </td>
                  <td className="px-3 py-2 text-blue-700 dark:text-blue-400">
                    <span className="font-mono">{edge.sourceColumn}</span> →{' '}
                    <span className="text-slate-600 dark:text-slate-300">
                      {formatTransformLabel(edge.transform, locale)}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">
                    {edge.sourceId} · {edge.sourceFile}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {edge.sampleCount}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </RightDrawer>
  );
}
