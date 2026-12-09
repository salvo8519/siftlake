import { CheckCircle2, Database } from 'lucide-react';
import { formatRunStatus } from '../../utils/formatters';
import { Button } from '../ui';
import type { UseOnboardingWizardReadyModel } from './useOnboardingWizard';

export function ExecuteStep({ vm }: { vm: UseOnboardingWizardReadyModel }) {
  const { locale, step, schemaId, sourceId, execSummary, isIt, onClose, onNavigate } = vm;
  return (
    <>
      {step === 5 && execSummary && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/35 p-6 text-center space-y-3">
          <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-600 dark:text-emerald-400" />
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            {isIt ? 'Pipeline configurata ed eseguita!' : 'Pipeline configured and executed!'}
          </h3>
          <p className="text-xs text-slate-700 dark:text-slate-300 tabular-nums">
            <span className="font-mono">
              {sourceId} → {schemaId}
            </span>{' '}
            · {formatRunStatus(execSummary.status, locale)} · {execSummary.valid} {isIt ? 'valide' : 'valid'} ·{' '}
            {execSummary.quarantined} {isIt ? 'in quarantena' : 'quarantined'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            <Button
              type="button"
              variant="primary"
              size="sm"
              icon={<Database className="h-3.5 w-3.5" />}
              onClick={() => {
                onClose();
                onNavigate('datasets');
              }}
            >
              {isIt ? 'Apri Dataset Validati' : 'Open Validated Datasets'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                onClose();
                onNavigate('sources');
              }}
            >
              {isIt ? 'Vai alle Sorgenti' : 'Go to Sources'}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
