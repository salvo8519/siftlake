import { Check, Copy, ExternalLink, Gauge, KeyRound, Plus, RefreshCw, Shield, X } from 'lucide-react';
import { ApiKeyInspectorDrawer } from './apiManagement/ApiKeyInspectorDrawer';
import { ApiKeysTable } from './apiManagement/ApiKeysTable';
import { CreateApiKeyDrawer } from './apiManagement/CreateApiKeyDrawer';
import { EditRateLimitDrawer } from './apiManagement/EditRateLimitDrawer';
import { formatCompactQuota, RATE_LIMIT_TIERS } from './apiManagement/shared';
import { useApiManagement } from './apiManagement/useApiManagement';
import { Button, ConfirmModal, PageHeader, StatCard } from './ui';

export function ApiManagementView({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const vm = useApiManagement({ refreshSignal });
  const {
    t,
    isIt,
    dateFmt,
    canManageKeys,
    loading,
    tierFilter,
    setTierFilter,
    setDrawerOpen,
    newlyMintedKey,
    setNewlyMintedKey,
    copiedKey,
    revokeTarget,
    setRevokeTarget,
    revoking,
    loadApiKeys,
    stats,
    handleConfirmRevoke,
    handleCopyMintedKey,
  } = vm;

  return (
    <div className="space-y-5">
      {/* Header */}
      <PageHeader
        title={t.apiView.heading}
        subtitle={t.apiView.subtitle}
        actions={
          <>
            <a
              href="/api/docs"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#1e2733] px-3 py-1.5 font-mono text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-[#eef2f6] dark:hover:bg-[#253040] whitespace-nowrap transition-colors"
            >
              <span>{t.apiView.openScalarNewBtn}</span>
              <ExternalLink className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
            </a>
            <a
              href="/api/v1/openapi.json"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#1e2733] px-3 py-1.5 font-mono text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-[#eef2f6] dark:hover:bg-[#253040] whitespace-nowrap transition-colors"
            >
              <span>{t.apiView.openapiJsonBtn}</span>
              <ExternalLink className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
            </a>
            <Button
              variant="secondary"
              size="sm"
              disabled={loading}
              icon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
              onClick={() => void loadApiKeys()}
            >
              {t.common.refresh}
            </Button>
            {canManageKeys && (
              <Button
                variant="primary"
                size="sm"
                icon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => setDrawerOpen(true)}
              >
                {t.apiView.newApiKeyBtn}
              </Button>
            )}
          </>
        }
      />

      {/* KPI Strip — Flat Material single-elevation */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label={isIt ? 'Chiavi Totali / Attive' : 'Total / Active Keys'}
          icon={<KeyRound className="h-4 w-4" />}
          value={
            <span className="font-mono">
              {stats.total}{' '}
              <span className="text-sm font-medium text-emerald-700 dark:text-emerald-400">/ {stats.active}</span>
            </span>
          }
        />
        <StatCard
          label={isIt ? 'Capacità Allocata' : 'Allocated Throughput'}
          icon={<Gauge className="h-4 w-4" />}
          tone="accent"
          value={
            <span className="font-mono">
              {stats.allocatedRpm.toLocaleString(dateFmt)}{' '}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400">req/min</span>
            </span>
          }
        />
        <StatCard
          label={isIt ? 'In Scadenza (≤14g) / Scadute' : 'Expiring (≤14d) / Expired'}
          tone="warning"
          value={<span className="font-mono">{stats.expiringSoon + stats.expired}</span>}
        />
        <StatCard
          label={isIt ? 'Quota Giornaliera Allocata' : 'Allocated Daily Quota'}
          icon={<Shield className="h-4 w-4" />}
          value={<span className="font-mono">{formatCompactQuota(stats.allocatedDailyQuota, isIt)}</span>}
        />
      </div>

      {/* Operational Rate Limit Profiles */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {RATE_LIMIT_TIERS.map((tier) => {
          const isSelected = tierFilter === tier.id;
          return (
            <button
              key={tier.id}
              type="button"
              onClick={() => setTierFilter(isSelected ? 'all' : tier.id)}
              className={`rounded-lg border p-3.5 text-left transition-colors ${
                isSelected
                  ? 'border-blue-600 dark:border-blue-500 bg-blue-50/50 dark:bg-blue-950/35'
                  : 'border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] hover:border-slate-300 dark:hover:border-slate-600 hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`font-mono text-xs font-bold uppercase tracking-wide ${tier.accentClass}`}>
                  {isIt ? tier.nameIt : tier.nameEn}
                </span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {stats.activeByTier[tier.id]} {isIt ? 'attive' : 'active'}
                </span>
              </div>
              <p className="mt-1.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {tier.defaultRpm.toLocaleString(dateFmt)} req/min{' '}
                <span className="font-normal text-slate-400 dark:text-slate-500">·</span>{' '}
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {formatCompactQuota(tier.defaultDailyQuota, isIt)}
                </span>
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{isIt ? tier.descIt : tier.descEn}</p>
            </button>
          );
        })}
      </div>

      {/* One-time plaintext reveal banner */}
      {newlyMintedKey && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/35 p-4 space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                {t.apiView.plaintextBannerTitle} · {newlyMintedKey.name}
              </p>
              <p className="mt-0.5 text-[11px] text-emerald-800 dark:text-emerald-300/90">
                {t.apiView.plaintextBannerHint}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setNewlyMintedKey(null)}
              aria-label={t.common.close}
              className="rounded p-1 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/40"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <code className="flex-1 break-all rounded-md border border-emerald-300 dark:border-emerald-800/70 bg-white dark:bg-[#0f141a] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100">
              {newlyMintedKey.key}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyMintedKey()}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 px-3 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors"
            >
              {copiedKey ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey ? t.apiView.copiedKeyBtn : t.apiView.copyKeyBtn}</span>
            </button>
          </div>
        </div>
      )}

      <ApiKeysTable vm={vm} />

      <ApiKeyInspectorDrawer vm={vm} />

      <CreateApiKeyDrawer vm={vm} />

      <EditRateLimitDrawer vm={vm} />

      {/* Revoke API Key Confirmation Modal */}
      <ConfirmModal
        open={Boolean(revokeTarget)}
        title={t.apiView.revokeConfirmTitle}
        description={`${revokeTarget?.name ?? ''} (${revokeTarget?.prefix ?? ''}…). ${t.apiView.revokeConfirmDesc}`}
        confirmLabel={t.apiView.revokeBtn}
        cancelLabel={t.common.cancel}
        tone="danger"
        busy={revoking}
        onConfirm={() => void handleConfirmRevoke()}
        onClose={() => setRevokeTarget(null)}
      />
    </div>
  );
}
