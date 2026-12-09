import { Upload, Wand2 } from 'lucide-react';
import { Button } from '../ui';
import type { UseOnboardingWizardReadyModel } from './useOnboardingWizard';

export function SampleFileStep({ vm }: { vm: UseOnboardingWizardReadyModel }) {
  const { fileInputRef, step, inferring, isIt, handleLoadSampleFile, handleLoadQuickExampleCsv } = vm;
  return (
    <>
      {step === 2 && (
        <div className="space-y-4">
          <div className="rounded-lg border border-dashed border-[#cbd5e1] dark:border-[#334155] bg-[#eef2f6]/60 dark:bg-[#1e2733]/50 p-6 text-center space-y-3">
            <Upload className="mx-auto h-7 w-7 text-blue-700 dark:text-blue-400" />
            <div>
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {isIt
                  ? 'Carica un file reale di esempio (CSV, Excel, JSON, JSONL, XML, TXT, PDF tabellare o ZIP)'
                  : 'Upload a real sample file (CSV, Excel, JSON, JSONL, XML, TXT, tabular PDF, or ZIP)'}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {isIt
                  ? 'Il motore rileva automaticamente colonne, tipi di dato, date/decimali EU e chiave primaria.'
                  : 'The engine automatically detects columns, data types, EU dates/decimals, and primary key.'}
              </p>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls,.json,.jsonl,.ndjson,.xml,.txt,.zip,.pdf"
              onChange={(e) => void handleLoadSampleFile(e)}
              className="hidden"
            />
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={inferring}
                icon={<Upload className="h-3.5 w-3.5" />}
                onClick={() => fileInputRef.current?.click()}
              >
                {inferring ? (isIt ? 'Analisi...' : 'Analyzing...') : isIt ? 'Scegli File...' : 'Choose File...'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={inferring}
                icon={<Wand2 className="h-3.5 w-3.5" />}
                onClick={() => void handleLoadQuickExampleCsv()}
              >
                {isIt ? 'Usa CSV Ordini EU di prova' : 'Use EU Orders sample CSV'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
