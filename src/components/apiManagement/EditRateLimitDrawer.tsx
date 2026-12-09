import { Button, FormInput, RightDrawer } from '../ui';
import { formatCompactQuota, RATE_LIMIT_TIERS } from './shared';
import type { UseApiManagementModel } from './useApiManagement';

export function EditRateLimitDrawer({ vm }: { vm: UseApiManagementModel }) {
  const {
    t,
    isIt,
    dateFmt,
    rateLimitTarget,
    setRateLimitTarget,
    editTier,
    editRpm,
    setEditRpm,
    editDailyQuota,
    setEditDailyQuota,
    savingRateLimit,
    selectEditTier,
    handleSaveRateLimit,
  } = vm;
  return (
    <>
      {/* Edit Rate Limit & Profile Drawer */}
      <RightDrawer
        open={Boolean(rateLimitTarget)}
        onClose={() => setRateLimitTarget(null)}
        title={isIt ? 'Configura Rate Limit & Profilo' : 'Configure Rate Limit & Profile'}
        subtitle={rateLimitTarget ? `${rateLimitTarget.name} (${rateLimitTarget.prefix}…)` : undefined}
        widthClass="max-w-md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" size="md" onClick={() => setRateLimitTarget(null)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="edit-rate-limit-form" variant="primary" size="md" loading={savingRateLimit}>
              {savingRateLimit ? (isIt ? 'Salvataggio...' : 'Saving...') : isIt ? 'Applica Limiti' : 'Apply Limits'}
            </Button>
          </div>
        }
      >
        <form id="edit-rate-limit-form" onSubmit={(e) => void handleSaveRateLimit(e)} className="space-y-4">
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {isIt ? 'Seleziona Profilo di Quota' : 'Select Quota Profile'}
            </span>
            <div className="space-y-2">
              {RATE_LIMIT_TIERS.map((tier) => {
                const selected = editTier === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => selectEditTier(tier.id)}
                    className={`w-full rounded-md border p-3 text-left transition-colors ${
                      selected
                        ? 'border-blue-600 dark:border-blue-500 bg-blue-50/50 dark:bg-blue-950/35'
                        : 'border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#0f141a] hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-mono text-xs font-bold uppercase ${tier.accentClass}`}>
                        {isIt ? tier.nameIt : tier.nameEn}
                      </span>
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {tier.defaultRpm.toLocaleString(dateFmt)} req/min ·{' '}
                        {formatCompactQuota(tier.defaultDailyQuota, isIt)}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {isIt ? tier.descIt : tier.descEn}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {isIt ? 'Limite al Minuto (req/min)' : 'Per-Minute Limit (req/min)'}
              </span>
              <FormInput
                type="number"
                required
                min={1}
                max={10000}
                step={1}
                value={editRpm}
                onChange={(e) => setEditRpm(e.target.value)}
                className="py-2 font-mono tabular-nums"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {isIt ? 'Quota Giornaliera' : 'Daily Quota'}
              </span>
              <FormInput
                type="number"
                required
                min={100}
                max={50000000}
                step={100}
                value={editDailyQuota}
                onChange={(e) => setEditDailyQuota(e.target.value)}
                className="py-2 font-mono tabular-nums"
              />
            </label>
          </div>

          <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/60 dark:bg-[#1e2733]/60 px-3 py-2.5 text-[11px] text-slate-600 dark:text-slate-300">
            {isIt
              ? 'Le modifiche entrano in vigore immediatamente sulle richieste API senza dover ruotare la chiave.'
              : 'Changes take effect immediately on API requests without rotating the key.'}
          </div>
        </form>
      </RightDrawer>
    </>
  );
}
