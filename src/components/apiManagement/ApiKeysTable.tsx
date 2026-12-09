import { RotateCcw, Search, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { Button, FormInput, FormSelect, RowActionMenu, SectionCard, TablePagination } from '../ui';
import {
  ALL_API_SCOPES,
  formatCompactQuota,
  getKeyLifecycle,
  type KeyStatusFilter,
  type KeyTierFilter,
  RATE_LIMIT_TIERS,
  TIER_MAP,
} from './shared';
import type { UseApiManagementModel } from './useApiManagement';

export function ApiKeysTable({ vm }: { vm: UseApiManagementModel }) {
  const {
    t,
    isIt,
    dateFmt,
    canManageKeys,
    apiKeys,
    loading,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    tierFilter,
    setTierFilter,
    scopeFilter,
    setScopeFilter,
    rotatingKeyId,
    setRevokeTarget,
    setInspectingKey,
    filteredKeys,
    pagination,
    hasActiveFilters,
    openRateLimitDrawer,
    handleRotateKey,
  } = vm;
  return (
    <>
      {/* Main API Keys Management Table */}
      <SectionCard noPadding overflowHidden>
        {/* Filter Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dde3ec] dark:border-[#293545] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
              <FormInput
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isIt
                    ? 'Cerca nome chiave, prefisso, tier, autore o scope...'
                    : 'Search key name, prefix, tier, author, or scope...'
                }
                className="pl-8"
              />
            </div>

            <FormSelect
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as KeyStatusFilter)}
              aria-label={isIt ? 'Filtra per stato' : 'Filter by status'}
              className="!w-auto"
            >
              <option value="all">{isIt ? 'Tutti gli stati' : 'All statuses'}</option>
              <option value="active">{t.apiView.activeLabel}</option>
              <option value="expired">{isIt ? 'SCADUTA' : 'EXPIRED'}</option>
              <option value="revoked">{t.apiView.revokedLabel}</option>
            </FormSelect>

            <FormSelect
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value as KeyTierFilter)}
              aria-label={isIt ? 'Filtra per profilo di quota' : 'Filter by quota profile'}
              className="!w-auto"
            >
              <option value="all">{isIt ? 'Tutti i profili' : 'All profiles'}</option>
              {RATE_LIMIT_TIERS.map((tier) => (
                <option key={tier.id} value={tier.id}>
                  {isIt ? tier.nameIt : tier.nameEn} ({tier.defaultRpm}/min)
                </option>
              ))}
            </FormSelect>

            <FormSelect
              value={scopeFilter}
              onChange={(e) => setScopeFilter(e.target.value)}
              aria-label={isIt ? 'Filtra per scope' : 'Filter by scope'}
              className="!w-auto font-mono"
            >
              <option value="all">{isIt ? 'Tutti gli scope' : 'All scopes'}</option>
              {ALL_API_SCOPES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code}
                </option>
              ))}
            </FormSelect>

            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                icon={<X className="h-3 w-3" />}
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                  setTierFilter('all');
                  setScopeFilter('all');
                }}
              >
                Reset
              </Button>
            )}
          </div>

          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
            {filteredKeys.length} / {apiKeys.length} · X-API-Key
          </span>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-4 py-2.5">{isIt ? 'Integrazione & Prefisso' : 'Integration & Prefix'}</th>
                <th className="px-4 py-2.5">{isIt ? 'Scope Autorizzati' : 'Authorized Scopes'}</th>
                <th className="px-4 py-2.5">{isIt ? 'Rate Limit' : 'Rate Limit'}</th>
                <th className="px-4 py-2.5">{isIt ? 'Stato' : 'Status'}</th>
                <th className="px-4 py-2.5">{isIt ? 'Scadenza' : 'Expires'}</th>
                <th className="px-4 py-2.5">{isIt ? 'Ultimo Utilizzo / Creata' : 'Last Used / Created'}</th>
                <th className="px-4 py-2.5 text-right">{isIt ? 'Azioni' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
              {loading && apiKeys.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    {t.common.loading}
                  </td>
                </tr>
              ) : pagination.pageItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-xs text-slate-400 dark:text-slate-500">
                    {hasActiveFilters
                      ? isIt
                        ? 'Nessuna API Key corrisponde ai filtri selezionati.'
                        : 'No API keys match the selected filters.'
                      : t.apiView.emptyKeys}
                  </td>
                </tr>
              ) : (
                pagination.pageItems.map((item) => {
                  const lc = getKeyLifecycle(item);
                  const isRotating = rotatingKeyId === item.id;
                  const tierInfo = TIER_MAP[item.rateLimitTier] ?? TIER_MAP.starter;
                  return (
                    <tr
                      key={item.id}
                      onClick={() => setInspectingKey(item)}
                      className="cursor-pointer hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors"
                    >
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{item.name}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {item.prefix}… · {item.createdBy}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                        {item.scopes.length > 0 ? item.scopes.join(' · ') : '—'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <div className="font-mono text-[11px] tabular-nums">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              <span className={`uppercase ${tierInfo.accentClass}`}>
                                {isIt ? tierInfo.nameIt : tierInfo.nameEn}
                              </span>{' '}
                              <span className="text-slate-300 dark:text-slate-600">·</span>{' '}
                              {item.rateLimitPerMin.toLocaleString(dateFmt)} req/min
                            </p>
                            <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                              {formatCompactQuota(item.dailyQuota, isIt)}
                            </p>
                          </div>
                          {canManageKeys && !item.revoked && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openRateLimitDrawer(item);
                              }}
                              title={isIt ? 'Modifica rate limit e profilo' : 'Configure rate limit & profile'}
                              aria-label={isIt ? 'Modifica rate limit e profilo' : 'Configure rate limit & profile'}
                              className="rounded p-1 text-slate-400 dark:text-slate-500 hover:bg-[#eef2f6] dark:hover:bg-[#253040] hover:text-blue-700 dark:hover:text-blue-400"
                            >
                              <SlidersHorizontal className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] font-semibold">
                        {lc.state === 'active' && (
                          <span className="text-emerald-700 dark:text-emerald-400">{t.apiView.activeLabel}</span>
                        )}
                        {lc.state === 'expired' && (
                          <span className="text-amber-700 dark:text-amber-400">{isIt ? 'SCADUTA' : 'EXPIRED'}</span>
                        )}
                        {lc.state === 'revoked' && (
                          <span className="text-red-700 dark:text-red-400">{t.apiView.revokedLabel}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] tabular-nums">
                        {item.expiresAt ? (
                          <div>
                            <span
                              className={
                                lc.state === 'expired'
                                  ? 'text-red-700 dark:text-red-400 font-semibold'
                                  : lc.daysRemaining !== null && lc.daysRemaining <= 14
                                    ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                    : 'text-slate-700 dark:text-slate-300'
                              }
                            >
                              {new Date(item.expiresAt).toLocaleDateString(dateFmt)}
                            </span>
                            {lc.state === 'active' && lc.daysRemaining !== null && (
                              <span className="ml-1.5 text-[10px] text-slate-400 dark:text-slate-500">
                                ({lc.daysRemaining}
                                {isIt ? 'g' : 'd'})
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500">
                            {isIt ? 'Senza scadenza' : 'No expiry'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                        <p>
                          {item.lastUsedAt
                            ? new Date(item.lastUsedAt).toLocaleString(dateFmt)
                            : isIt
                              ? 'Mai utilizzata'
                              : 'Never used'}
                        </p>
                        <p className="mt-0.5 text-[10px] text-slate-400 dark:text-slate-500">
                          {new Date(item.createdAt).toLocaleDateString(dateFmt)}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        {canManageKeys && !item.revoked ? (
                          <RowActionMenu
                            items={[
                              {
                                id: 'rate-limit',
                                label: isIt ? 'Configura Rate Limit' : 'Configure Rate Limit',
                                icon: <SlidersHorizontal className="h-3.5 w-3.5" />,
                                onClick: () => openRateLimitDrawer(item),
                              },
                              {
                                id: 'rotate',
                                label: isRotating
                                  ? isIt
                                    ? 'Rotazione...'
                                    : 'Rotating...'
                                  : isIt
                                    ? 'Ruota chiave'
                                    : 'Rotate key',
                                icon: <RotateCcw className="h-3.5 w-3.5" />,
                                disabled: isRotating,
                                onClick: () => void handleRotateKey(item),
                              },
                              {
                                id: 'revoke',
                                label: t.apiView.revokeBtn,
                                icon: <Trash2 className="h-3.5 w-3.5" />,
                                danger: true,
                                dividerBefore: true,
                                onClick: () => setRevokeTarget(item),
                              },
                            ]}
                          />
                        ) : (
                          <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <TablePagination
          totalItems={pagination.totalItems}
          page={pagination.page}
          pageSize={pagination.pageSize}
          onPageChange={pagination.setPage}
          onPageSizeChange={pagination.setPageSize}
        />
      </SectionCard>
    </>
  );
}
