import { Plug } from 'lucide-react';
import { WIZARD_CONNECTOR_OPTIONS } from '../shared/connectorMetadata';
import { Button, FormInput } from '../ui';
import type { UseOnboardingWizardReadyModel } from './useOnboardingWizard';

export function ConnectorStep({ vm }: { vm: UseOnboardingWizardReadyModel }) {
  const {
    step,
    connector,
    setConnector,
    endpointOrPath,
    setEndpointOrPath,
    testingConnector,
    connectorTestResult,
    setConnectorTestResult,
    isIt,
    handleTestConnector,
  } = vm;
  return (
    <>
      {step === 1 && (
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {isIt ? 'Seleziona il protocollo sorgente' : 'Select source protocol'}
            </label>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {WIZARD_CONNECTOR_OPTIONS.map((opt) => (
                <button
                  key={opt.type}
                  type="button"
                  onClick={() => {
                    setConnector(opt.type);
                    setEndpointOrPath(opt.defaultEndpoint);
                    setConnectorTestResult(null);
                  }}
                  className={`rounded-md border p-3 text-left transition-colors ${
                    connector === opt.type
                      ? 'border-blue-600 dark:border-blue-500 bg-blue-50/70 dark:bg-blue-950/35'
                      : 'border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#0f141a]/60 hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {isIt ? opt.wizardLabelIt : opt.wizardLabelEn}
                  </p>
                  <p className="mt-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    {opt.type.toUpperCase()}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {isIt ? 'Percorso remoto, URL o Query SQL' : 'Remote path, URL, or SQL Query'}
            </span>
            <FormInput
              type="text"
              value={endpointOrPath}
              onChange={(e) => setEndpointOrPath(e.target.value)}
              className="font-mono"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/60 dark:bg-[#1e2733]/60 px-3.5 py-3">
            <div className="text-xs">
              <p className="font-medium text-slate-800 dark:text-slate-200">
                {isIt ? 'Test connettività adapter' : 'Adapter connectivity test'}
              </p>
              {connectorTestResult ? (
                <p
                  className={`mt-0.5 font-mono text-[11px] ${
                    connectorTestResult.ok
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {connectorTestResult.ok ? 'OK' : isIt ? 'NON RAGGIUNGIBILE' : 'OFFLINE'} (
                  {connectorTestResult.latencyMs}ms) · {connectorTestResult.summary}
                </p>
              ) : (
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {isIt
                    ? "Verifica opzionale dell'adapter configurato in Connessioni."
                    : 'Optional connectivity check against configured Connections.'}
                </p>
              )}
            </div>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              loading={testingConnector}
              icon={<Plug className="h-3.5 w-3.5" />}
              onClick={() => void handleTestConnector()}
            >
              {testingConnector ? (isIt ? 'Test...' : 'Testing...') : isIt ? 'Testa Connettore' : 'Test Connector'}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
