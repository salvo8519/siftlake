import type { TransformOp } from '../../types/collector';
import { formatRecordPreviewSummary, formatTransformLabel } from '../../utils/formatters';
import { Button, FormInput, FormSelect } from '../ui';
import type { UseOnboardingWizardReadyModel } from './useOnboardingWizard';

export function MappingStep({ vm }: { vm: UseOnboardingWizardReadyModel }) {
  const { locale, step, sourceId, mappings, setMappings, preview, loadingPreview, isIt, runLiveMappingPreview } = vm;
  return (
    <>
      {step === 4 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {isIt
                ? 'Verifica e regola trasformazioni (es. date/decimali EU) con anteprima live riga-per-riga.'
                : 'Adjust column transforms and validate row-by-row output live before running.'}
            </p>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              loading={loadingPreview}
              onClick={() => void runLiveMappingPreview(sourceId, mappings)}
            >
              {loadingPreview
                ? isIt
                  ? 'Calcolo...'
                  : 'Refreshing...'
                : isIt
                  ? 'Aggiorna Anteprima Live'
                  : 'Refresh Live Preview'}
            </Button>
          </div>

          <div className="overflow-x-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2">Target</th>
                  <th className="px-3 py-2">{isIt ? 'Colonna Sorgente' : 'Source Column'}</th>
                  <th className="px-3 py-2">{isIt ? 'Trasformazione' : 'Transform'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {mappings.map((rule, idx) => (
                  <tr key={rule.targetField}>
                    <td className="px-3 py-1.5 font-mono text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                      {rule.targetField}
                    </td>
                    <td className="px-3 py-1.5">
                      <FormInput
                        type="text"
                        value={rule.sourceColumn}
                        onChange={(e) =>
                          setMappings((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, sourceColumn: e.target.value } : r)),
                          )
                        }
                        className="py-1 px-2 font-mono text-[11px]"
                      />
                    </td>
                    <td className="px-3 py-1.5">
                      <FormSelect
                        value={rule.transform}
                        onChange={(e) =>
                          setMappings((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, transform: e.target.value as TransformOp } : r)),
                          )
                        }
                        className="py-1 px-2 text-[11px]"
                      >
                        {(['none', 'trim', 'uppercase', 'lowercase', 'eu_date', 'eu_decimal', 'default'] as const).map(
                          (op) => (
                            <option key={op} value={op}>
                              {formatTransformLabel(op, locale)}
                            </option>
                          ),
                        )}
                      </FormSelect>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {preview && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                <span>
                  {isIt ? 'Righe campione' : 'Sample rows'}:{' '}
                  <strong className="font-mono text-slate-900 dark:text-slate-100">{preview.totalSampleRows}</strong>
                </span>
                <span className="text-slate-400 dark:text-slate-600">·</span>
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  {isIt ? 'Valide' : 'Valid'} {preview.validCount}
                </span>
                <span className="text-slate-400 dark:text-slate-600">·</span>
                <span
                  className={preview.quarantinedCount > 0 ? 'font-semibold text-amber-700 dark:text-amber-400' : ''}
                >
                  {isIt ? 'In quarantena' : 'Quarantined'} {preview.quarantinedCount}
                </span>
              </div>
              <div className="max-h-48 overflow-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-2.5 py-1.5">#</th>
                      <th className="px-2.5 py-1.5">{isIt ? 'Origine → Risultato' : 'Source → Output'}</th>
                      <th className="px-2.5 py-1.5">{isIt ? 'Esito' : 'Outcome'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                    {preview.rows.slice(0, 6).map((row) => (
                      <tr key={row.rowIndex} className="hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]">
                        <td className="px-2.5 py-1.5 font-mono text-slate-400 dark:text-slate-500">{row.rowIndex}</td>
                        <td className="px-2.5 py-1.5 text-slate-700 dark:text-slate-300">
                          <div className="truncate max-w-md text-[10px] text-slate-400 dark:text-slate-500">
                            {formatRecordPreviewSummary(row.raw as Record<string, unknown>)}
                          </div>
                          <div className="truncate max-w-md font-medium text-slate-900 dark:text-slate-100">
                            →{' '}
                            {formatRecordPreviewSummary(
                              (row.status === 'valid' ? row.validated : row.mapped) as Record<string, unknown>,
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-1.5 whitespace-nowrap">
                          <span
                            className={
                              row.status === 'valid'
                                ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                : 'font-semibold text-amber-700 dark:text-amber-400'
                            }
                          >
                            {row.status === 'valid'
                              ? isIt
                                ? 'Valida'
                                : 'Valid'
                              : (row.errorCode ?? (isIt ? 'Quarantena' : 'Quarantine'))}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
