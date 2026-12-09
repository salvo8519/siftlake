import { SlidersHorizontal } from 'lucide-react';
import { Button, DetailField, DetailGrid, DetailSection, DetailStatus, RightDrawer } from '../ui';
import { ALL_API_SCOPES, getKeyLifecycle, TIER_MAP } from './shared';
import type { UseApiManagementModel } from './useApiManagement';

export function ApiKeyInspectorDrawer({ vm }: { vm: UseApiManagementModel }) {
  const { t, isIt, dateFmt, canManageKeys, inspectingKey, setInspectingKey, openRateLimitDrawer } = vm;
  return (
    <>
      {/* Read-only API Key Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingKey)}
        onClose={() => setInspectingKey(null)}
        title={inspectingKey?.name ?? (isIt ? 'Dettaglio API Key' : 'API Key Details')}
        subtitle={inspectingKey ? `${inspectingKey.prefix}… · ${inspectingKey.rateLimitTier.toUpperCase()}` : undefined}
        footer={
          inspectingKey ? (
            <div className="flex items-center justify-end gap-2">
              <Button variant="secondary" onClick={() => setInspectingKey(null)}>
                {t.common.close}
              </Button>
              {canManageKeys && !inspectingKey.revoked && (
                <Button
                  variant="primary"
                  icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
                  onClick={() => {
                    const target = inspectingKey;
                    setInspectingKey(null);
                    openRateLimitDrawer(target);
                  }}
                >
                  {isIt ? 'Configura Rate Limit' : 'Configure Rate Limit'}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {inspectingKey &&
          (() => {
            const lc = getKeyLifecycle(inspectingKey);
            const tierInfo = TIER_MAP[inspectingKey.rateLimitTier] ?? TIER_MAP.starter;
            return (
              <div className="space-y-5">
                <DetailSection title={isIt ? 'Credenziale & Ciclo di Vita' : 'Credential & Lifecycle'}>
                  <DetailGrid>
                    <DetailField label="Key ID" value={inspectingKey.id} mono copyValue={inspectingKey.id} fullWidth />
                    <DetailField
                      label={isIt ? 'Prefisso' : 'Prefix'}
                      value={`${inspectingKey.prefix}…`}
                      mono
                      copyValue={inspectingKey.prefix}
                    />
                    <DetailField
                      label={isIt ? 'Stato' : 'Status'}
                      value={
                        <DetailStatus
                          tone={lc.state === 'active' ? 'emerald' : lc.state === 'expired' ? 'amber' : 'red'}
                          label={
                            lc.state === 'active'
                              ? t.apiView.activeLabel
                              : lc.state === 'expired'
                                ? isIt
                                  ? 'SCADUTA'
                                  : 'EXPIRED'
                                : t.apiView.revokedLabel
                          }
                        />
                      }
                    />
                    <DetailField label={isIt ? 'Creata da' : 'Created By'} value={inspectingKey.createdBy} mono />
                    <DetailField
                      label={isIt ? 'Creata il' : 'Created At'}
                      value={new Date(inspectingKey.createdAt).toLocaleString(dateFmt)}
                      mono
                    />
                    <DetailField
                      label={isIt ? 'Ultimo Utilizzo' : 'Last Used'}
                      value={
                        inspectingKey.lastUsedAt
                          ? new Date(inspectingKey.lastUsedAt).toLocaleString(dateFmt)
                          : isIt
                            ? 'Mai utilizzata'
                            : 'Never used'
                      }
                      mono
                    />
                    <DetailField
                      label={isIt ? 'Scadenza' : 'Expires At'}
                      value={
                        inspectingKey.expiresAt
                          ? new Date(inspectingKey.expiresAt).toLocaleString(dateFmt)
                          : isIt
                            ? 'Senza scadenza'
                            : 'No expiry'
                      }
                      mono
                    />
                  </DetailGrid>
                </DetailSection>

                <DetailSection title={isIt ? 'Profilo & Rate Limit' : 'Quota Profile & Rate Limit'}>
                  <DetailGrid>
                    <DetailField
                      label={isIt ? 'Profilo' : 'Profile'}
                      value={(isIt ? tierInfo.nameIt : tierInfo.nameEn).toUpperCase()}
                      mono
                    />
                    <DetailField
                      label="Rate Limit"
                      value={`${inspectingKey.rateLimitPerMin.toLocaleString(dateFmt)} req/min`}
                      mono
                    />
                    <DetailField
                      label={isIt ? 'Quota Giornaliera' : 'Daily Quota'}
                      value={`${inspectingKey.dailyQuota.toLocaleString(dateFmt)} req/${isIt ? 'gg' : 'day'}`}
                      mono
                      fullWidth
                    />
                  </DetailGrid>
                </DetailSection>

                <DetailSection
                  title={`${isIt ? 'Scope Autorizzati' : 'Authorized Scopes'} (${inspectingKey.scopes.length})`}
                  noDivider
                >
                  <div className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] rounded-md border border-[#dde3ec] dark:border-[#293545]">
                    {inspectingKey.scopes.map((scopeCode) => {
                      const meta = ALL_API_SCOPES.find((s) => s.code === scopeCode);
                      return (
                        <div key={scopeCode} className="px-3 py-2 text-xs">
                          <p className="font-mono font-semibold text-blue-700 dark:text-blue-400">{scopeCode}</p>
                          {meta && (
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              {isIt ? meta.labelIt : meta.labelEn}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </DetailSection>
              </div>
            );
          })()}
      </RightDrawer>
    </>
  );
}
