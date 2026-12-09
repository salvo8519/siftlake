import { Button, FormInput, FormSelect, RightDrawer } from '../ui';
import { ALL_API_SCOPES, formatCompactQuota, RATE_LIMIT_TIERS } from './shared';
import type { UseApiManagementModel } from './useApiManagement';

export function CreateApiKeyDrawer({ vm }: { vm: UseApiManagementModel }) {
  const {
    t,
    isIt,
    drawerOpen,
    setDrawerOpen,
    keyName,
    setKeyName,
    keyExpiresInDays,
    setKeyExpiresInDays,
    keyTier,
    keyRateLimitPerMin,
    setKeyRateLimitPerMin,
    keyDailyQuota,
    setKeyDailyQuota,
    keyScopes,
    minting,
    toggleScope,
    selectCreateTier,
    handleMintKey,
  } = vm;
  return (
    <>
      {/* Create New API Key Drawer */}
      <RightDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={t.apiView.newApiKeyBtn}
        subtitle={
          isIt
            ? 'Genera una nuova credenziale X-API-Key con piano rate limit, quota giornaliera e scope granulari.'
            : 'Mint a new X-API-Key credential with rate limit tier, daily quota, and granular scopes.'
        }
        widthClass="max-w-lg"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" size="md" onClick={() => setDrawerOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              form="create-api-key-form"
              variant="primary"
              size="md"
              loading={minting}
              disabled={!keyName.trim() || keyScopes.length === 0}
            >
              {minting ? (isIt ? 'Generazione...' : 'Creating...') : t.apiView.mintKeyBtn}
            </Button>
          </div>
        }
      >
        <form id="create-api-key-form" onSubmit={(e) => void handleMintKey(e)} className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.apiView.keyNameLabel}</span>
            <FormInput
              type="text"
              required
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder={isIt ? 'es. BI PowerBI Produzione, ERP SAP Sync' : 'e.g. Production BI Sync, ERP Client'}
              className="py-2"
            />
          </label>

          {/* Operational Rate Limit Profile Selection */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {isIt ? 'Profilo di Quota' : 'Quota Profile'}
            </span>
            <div className="grid grid-cols-3 gap-2">
              {RATE_LIMIT_TIERS.map((tier) => {
                const selected = keyTier === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => selectCreateTier(tier.id)}
                    className={`rounded-md border p-2.5 text-left transition-colors ${
                      selected
                        ? 'border-blue-600 dark:border-blue-500 bg-blue-50/50 dark:bg-blue-950/35'
                        : 'border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#0f141a] hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <p className={`font-mono text-[11px] font-bold uppercase ${tier.accentClass}`}>
                      {isIt ? tier.nameIt : tier.nameEn}
                    </p>
                    <p className="mt-1 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {tier.defaultRpm}/min
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatCompactQuota(tier.defaultDailyQuota, isIt)}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {isIt ? 'Rate Limit (req/min)' : 'Rate Limit (req/min)'}
              </span>
              <FormInput
                type="number"
                required
                min={1}
                max={10000}
                step={1}
                value={keyRateLimitPerMin}
                onChange={(e) => setKeyRateLimitPerMin(e.target.value)}
                className="py-2 font-mono tabular-nums"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {isIt ? 'Quota Giornaliera (req/gg)' : 'Daily Quota (req/day)'}
              </span>
              <FormInput
                type="number"
                required
                min={100}
                max={50000000}
                step={100}
                value={keyDailyQuota}
                onChange={(e) => setKeyDailyQuota(e.target.value)}
                className="py-2 font-mono tabular-nums"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {isIt ? 'Scadenza chiave' : 'Key expiration'}
            </span>
            <FormSelect value={keyExpiresInDays} onChange={(e) => setKeyExpiresInDays(e.target.value)} className="py-2">
              <option value="30">{isIt ? '30 giorni' : '30 days'}</option>
              <option value="90">{isIt ? '90 giorni (consigliato)' : '90 days (recommended)'}</option>
              <option value="180">{isIt ? '180 giorni' : '180 days'}</option>
              <option value="365">{isIt ? '365 giorni' : '365 days'}</option>
              <option value="">{isIt ? 'Nessuna scadenza' : 'Never expires'}</option>
            </FormSelect>
          </label>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t.apiView.keyScopesLabel}
            </span>
            <div className="divide-y divide-[#dde3ec] dark:divide-[#293545] rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa]/60 dark:bg-[#0f141a]/70">
              {ALL_API_SCOPES.map((scope) => {
                const checked = keyScopes.includes(scope.code);
                return (
                  <label
                    key={scope.code}
                    className="flex cursor-pointer items-start gap-2.5 px-3 py-2.5 text-xs hover:bg-[#eef2f6]/60 dark:hover:bg-[#1c2532]"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleScope(scope.code)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0f141a] text-blue-700 dark:text-blue-500"
                    />
                    <div className="min-w-0">
                      <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">{scope.code}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {isIt ? scope.labelIt : scope.labelEn}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        </form>
      </RightDrawer>
    </>
  );
}
