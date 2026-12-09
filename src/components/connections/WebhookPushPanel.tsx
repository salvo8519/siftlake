import { FormInput } from '../ui';
import type { UseConnectionsReadyModel } from './useConnections';

export function WebhookPushPanel({ vm }: { vm: UseConnectionsReadyModel }) {
  const { locale, config, setConfig, activeTab } = vm;
  return (
    <>
      {activeTab === 'webhook_push' && (
        <div className="space-y-4">
          <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/60 dark:bg-[#1e2733]/60 px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              {locale === 'it' ? 'Endpoint di Ricezione Push: ' : 'Passive Ingestion Endpoint: '}
            </span>
            <code className="font-mono text-blue-700 dark:text-blue-400">POST /api/v1/ingest/:sourceId</code>
            <span className="ml-2 text-slate-500 dark:text-slate-400">(CSV, XLSX, ZIP, PDF, JSON, XML, TXT)</span>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {locale === 'it' ? 'Segreto firma HMAC' : 'HMAC Signing Secret'}
              </label>
              <FormInput
                type="password"
                value={config.webhookPush.signingSecret}
                onChange={(e) =>
                  setConfig({ ...config, webhookPush: { ...config.webhookPush, signingSecret: e.target.value } })
                }
                className="py-2 font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {locale === 'it' ? 'Dimensione massima (MB)' : 'Max Payload (MB)'}
              </label>
              <FormInput
                type="number"
                min={1}
                max={50}
                value={config.webhookPush.maxPayloadMb}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    webhookPush: { ...config.webhookPush, maxPayloadMb: Number(e.target.value) || 5 },
                  })
                }
                className="py-2 font-mono tabular-nums"
              />
            </div>
            <div className="flex flex-col justify-end gap-2 pb-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={config.webhookPush.enabled}
                  onChange={(e) =>
                    setConfig({ ...config, webhookPush: { ...config.webhookPush, enabled: e.target.checked } })
                  }
                  className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0f141a] text-blue-700 dark:text-blue-500"
                />
                <span>{locale === 'it' ? 'Abilita Webhook Push' : 'Enable Webhook Push'}</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={config.webhookPush.requireHmac}
                  onChange={(e) =>
                    setConfig({ ...config, webhookPush: { ...config.webhookPush, requireHmac: e.target.checked } })
                  }
                  className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0f141a] text-blue-700 dark:text-blue-500"
                />
                <span>{locale === 'it' ? 'Richiedi firma HMAC-SHA256' : 'Require HMAC-SHA256 signature'}</span>
              </label>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
