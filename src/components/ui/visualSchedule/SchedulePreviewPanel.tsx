import { AlertTriangle } from 'lucide-react';
import type { UseVisualScheduleBuilderModel } from './useVisualScheduleBuilder';

export function SchedulePreviewPanel({ vm }: { vm: UseVisualScheduleBuilderModel }) {
  const { isIt, preview, previewLoading, cronExpression, scheduleConfig } = vm;
  return (
    <>
      {/* Live Preview Panel */}
      <div className="border-t border-[#dde3ec] dark:border-[#293545] pt-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-slate-800 dark:text-slate-200">
            {preview
              ? isIt
                ? preview.summaryIt
                : preview.summaryEn
              : isIt
                ? 'Calcolo anteprima...'
                : 'Calculating preview...'}
          </span>
          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
            {preview?.cronExpression ?? cronExpression} · {scheduleConfig.timezone}
          </span>
        </div>

        {preview && !preview.valid ? (
          <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              {isIt
                ? 'Espressione Cron non valida. Verifica i 5 campi.'
                : 'Invalid Cron expression. Verify the 5 fields.'}
            </span>
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] px-2.5 py-2">
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                {isIt ? 'Prossime 5 esecuzioni valide' : 'Next 5 valid runs'}
                {previewLoading ? ' ...' : ''}
              </p>
              {preview && preview.upcomingRuns.length > 0 ? (
                <ul className="space-y-0.5 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
                  {preview.upcomingRuns.map((run) => (
                    <li key={run.runAt} className="flex items-center justify-between gap-2">
                      <span>{run.localLabel}</span>
                      {run.source === 'extra_exception' && (
                        <span className="text-[10px] font-sans font-semibold text-emerald-700 dark:text-emerald-400">
                          {isIt ? 'Extra' : 'Extra'}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  {isIt ? 'Nessuna esecuzione valida trovata.' : 'No valid runs found.'}
                </p>
              )}
            </div>

            <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] px-2.5 py-2">
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                {isIt ? 'Occorrenze escluse (calendari / blackout)' : 'Skipped occurrences (calendars / blackout)'}
              </p>
              {preview && preview.skippedRuns.length > 0 ? (
                <ul className="space-y-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                  {preview.skippedRuns.slice(0, 5).map((skip) => (
                    <li key={skip.runAt} className="truncate">
                      <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400">
                        {skip.localLabel}
                      </span>{' '}
                      · {skip.reason}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  {isIt
                    ? 'Nessuna esclusione imminente sulle prossime esecuzioni.'
                    : 'No exclusions affecting the upcoming runs.'}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
