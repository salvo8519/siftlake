import { ArrowLeft, ArrowRight, Play, X } from 'lucide-react';
import { ConnectorStep } from './onboarding/ConnectorStep';
import { ExecuteStep } from './onboarding/ExecuteStep';
import { MappingStep } from './onboarding/MappingStep';
import { SampleFileStep } from './onboarding/SampleFileStep';
import { SchemaStep } from './onboarding/SchemaStep';
import type { OnboardingWizardModalProps } from './onboarding/shared';
import { useOnboardingWizard } from './onboarding/useOnboardingWizard';
import { Button } from './ui';

export function OnboardingWizardModal({ open, onClose, onNavigate, onCompleted }: OnboardingWizardModalProps) {
  const vm = useOnboardingWizard({ open, onClose, onNavigate, onCompleted });
  const {
    step,
    setStep,
    schemaId,
    sourceId,
    creatingResources,
    executing,
    errorMsg,
    isIt,
    stepsMeta,
    handleProvisionSchemaAndSource,
    handleSaveMappingAndExecute,
  } = vm;

  if (!open) return null;
  const ready = { ...vm, open };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#dde3ec] dark:border-[#293545] px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {isIt ? 'Onboarding Guidato Nuova Pipeline' : 'Guided New Pipeline Onboarding'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {isIt
                ? 'Configura connettore, schema auto-rilevato, mapping live ed esecuzione in 5 passi.'
                : 'Configure connector, auto-discovered schema, live mapping preview, and first run in 5 steps.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-[#1e2733] hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Stepper */}
        <div className="flex items-center gap-1 border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/70 dark:bg-[#1e2733]/70 px-5 py-2.5 overflow-x-auto">
          {stepsMeta.map((s) => (
            <div key={s.num} className="flex items-center gap-1.5 whitespace-nowrap text-xs">
              <span
                className={`inline-flex h-5 w-5 items-center justify-center rounded-full font-mono text-[10px] font-semibold ${
                  step === s.num
                    ? 'bg-blue-700 dark:bg-blue-600 text-white'
                    : step > s.num
                      ? 'bg-emerald-600 text-white'
                      : 'border border-[#cbd5e1] dark:border-[#334155] bg-white dark:bg-[#0f141a] text-slate-500 dark:text-slate-400'
                }`}
              >
                {s.num}
              </span>
              <span
                className={
                  step === s.num
                    ? 'font-semibold text-slate-900 dark:text-slate-100'
                    : 'text-slate-500 dark:text-slate-400'
                }
              >
                {s.label}
              </span>
              {s.num < 5 && <span className="mx-1 text-slate-300 dark:text-slate-600">/</span>}
            </div>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          <ConnectorStep vm={ready} />

          <SampleFileStep vm={ready} />

          <SchemaStep vm={ready} />

          <MappingStep vm={ready} />

          <ExecuteStep vm={ready} />
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/70 dark:bg-[#1e2733]/70 px-5 py-3">
          <div>
            {step > 1 && step < 5 && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={<ArrowLeft className="h-3.5 w-3.5" />}
                onClick={() => setStep((s) => Math.max(1, s - 1))}
              >
                {isIt ? 'Indietro' : 'Back'}
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {step === 1 && (
              <Button type="button" variant="primary" size="sm" onClick={() => setStep(2)}>
                <span>{isIt ? 'Avanti: File Esempio' : 'Next: Sample File'}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}
            {step === 3 && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={creatingResources}
                disabled={!schemaId.trim() || !sourceId.trim()}
                onClick={() => void handleProvisionSchemaAndSource()}
              >
                <span>
                  {creatingResources
                    ? isIt
                      ? 'Creazione...'
                      : 'Creating...'
                    : isIt
                      ? 'Crea & Apri Mapping Live'
                      : 'Create & Live Mapping'}
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}
            {step === 4 && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={executing}
                icon={<Play className="h-3.5 w-3.5" />}
                onClick={() => void handleSaveMappingAndExecute()}
              >
                {executing
                  ? isIt
                    ? 'Esecuzione...'
                    : 'Running...'
                  : isIt
                    ? 'Salva Mapping & Esegui Pipeline'
                    : 'Save Mapping & Run Pipeline'}
              </Button>
            )}
            {step === 5 && (
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                {isIt ? 'Chiudi' : 'Close'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
