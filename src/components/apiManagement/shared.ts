import type { ApiKeyRateLimitTier, ApiKeyScope, ApiKeyView } from '../../types/collector';

export const ALL_API_SCOPES: Array<{ code: ApiKeyScope; labelIt: string; labelEn: string }> = [
  {
    code: 'results:read',
    labelIt: 'Lettura schemi e record dataset (/api/v1/datasets/*)',
    labelEn: 'Read dataset schemas and records (/api/v1/datasets/*)',
  },
  {
    code: 'runs:read',
    labelIt: 'Lettura storico esecuzioni e oggetti raw (/api/v1/runs, /raw-objects)',
    labelEn: 'Read run history and raw archive objects (/api/v1/runs, /raw-objects)',
  },
  {
    code: 'quarantine:read',
    labelIt: 'Lettura record isolati in quarantena (/api/v1/quarantine)',
    labelEn: 'Read quarantined records (/api/v1/quarantine)',
  },
  {
    code: 'pipeline:trigger',
    labelIt: 'Avvio programmatico pipeline di raccolta (POST /api/v1/runs/trigger)',
    labelEn: 'Programmatically trigger collection pipelines (POST /api/v1/runs/trigger)',
  },
];

export interface TierSpec {
  id: ApiKeyRateLimitTier;
  nameIt: string;
  nameEn: string;
  defaultRpm: number;
  defaultDailyQuota: number;
  accentClass: string;
  descIt: string;
  descEn: string;
}

export const RATE_LIMIT_TIERS: TierSpec[] = [
  {
    id: 'starter',
    nameIt: 'Base',
    nameEn: 'Basic',
    defaultRpm: 60,
    defaultDailyQuota: 10_000,
    accentClass: 'text-slate-700 dark:text-slate-300',
    descIt: 'Sviluppo, test e connettori leggeri',
    descEn: 'Development, testing & light connectors',
  },
  {
    id: 'pro',
    nameIt: 'Standard',
    nameEn: 'Standard',
    defaultRpm: 300,
    defaultDailyQuota: 100_000,
    accentClass: 'text-blue-700 dark:text-blue-400',
    descIt: 'Produzione, BI e sincronizzazioni ERP',
    descEn: 'Production, BI & ERP sync workloads',
  },
  {
    id: 'enterprise',
    nameIt: 'Alto volume',
    nameEn: 'High Volume',
    defaultRpm: 1_200,
    defaultDailyQuota: 1_000_000,
    accentClass: 'text-emerald-700 dark:text-emerald-400',
    descIt: 'Volumi elevati e integrazioni in tempo reale',
    descEn: 'High volume & real-time integrations',
  },
];

export const TIER_MAP: Record<ApiKeyRateLimitTier, TierSpec> = {
  starter: RATE_LIMIT_TIERS[0],
  pro: RATE_LIMIT_TIERS[1],
  enterprise: RATE_LIMIT_TIERS[2],
};

export function getTierLabel(tier: ApiKeyRateLimitTier, isIt: boolean): string {
  const spec = TIER_MAP[tier] ?? TIER_MAP.starter;
  return isIt ? spec.nameIt : spec.nameEn;
}

export function formatCompactQuota(value: number, isIt: boolean): string {
  if (value >= 1_000_000) {
    const m = value / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M/${isIt ? 'gg' : 'day'}`;
  }
  if (value >= 1_000) {
    const k = value / 1_000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}k/${isIt ? 'gg' : 'day'}`;
  }
  return `${value}/${isIt ? 'gg' : 'day'}`;
}

export type KeyStatusFilter = 'all' | 'active' | 'expired' | 'revoked';
export type KeyTierFilter = 'all' | ApiKeyRateLimitTier;

export function getKeyLifecycle(key: ApiKeyView): {
  state: 'active' | 'expired' | 'revoked';
  daysRemaining: number | null;
} {
  if (key.revoked) {
    return { state: 'revoked', daysRemaining: null };
  }
  if (key.expiresAt) {
    const diffMs = new Date(key.expiresAt).getTime() - Date.now();
    const days = Math.ceil(diffMs / 86_400_000);
    if (diffMs <= 0) {
      return { state: 'expired', daysRemaining: 0 };
    }
    return { state: 'active', daysRemaining: days };
  }
  return { state: 'active', daysRemaining: null };
}
