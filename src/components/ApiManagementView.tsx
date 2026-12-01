import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Gauge,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import { ApiKeyRateLimitTier, ApiKeyScope, ApiKeyView } from '../types/collector';
import {
  Button,
  ConfirmModal,
  DetailField,
  DetailGrid,
  DetailSection,
  DetailStatus,
  FormInput,
  FormSelect,
  PageHeader,
  RightDrawer,
  RowActionMenu,
  SectionCard,
  StatCard,
  TablePagination,
  usePagination,
  useToast,
} from './ui';

const ALL_API_SCOPES: Array<{ code: ApiKeyScope; labelIt: string; labelEn: string }> = [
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

interface TierSpec {
  id: ApiKeyRateLimitTier;
  nameIt: string;
  nameEn: string;
  defaultRpm: number;
  defaultDailyQuota: number;
  accentClass: string;
  descIt: string;
  descEn: string;
}

const RATE_LIMIT_TIERS: TierSpec[] = [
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

const TIER_MAP: Record<ApiKeyRateLimitTier, TierSpec> = {
  starter: RATE_LIMIT_TIERS[0],
  pro: RATE_LIMIT_TIERS[1],
  enterprise: RATE_LIMIT_TIERS[2],
};

function getTierLabel(tier: ApiKeyRateLimitTier, isIt: boolean): string {
  const spec = TIER_MAP[tier] ?? TIER_MAP.starter;
  return isIt ? spec.nameIt : spec.nameEn;
}

function formatCompactQuota(value: number, isIt: boolean): string {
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

type KeyStatusFilter = 'all' | 'active' | 'expired' | 'revoked';
type KeyTierFilter = 'all' | ApiKeyRateLimitTier;

function getKeyLifecycle(key: ApiKeyView): {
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

export function ApiManagementView({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const { authFetch, hasPermission } = useAuth();
  const { t, locale } = useI18n();
  const { pushToast } = useToast();
  const isIt = locale === 'it';
  const dateFmt = isIt ? 'it-IT' : 'en-US';
  const canManageKeys = hasPermission('apikeys:manage');

  const [apiKeys, setApiKeys] = useState<ApiKeyView[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<KeyStatusFilter>('all');
  const [tierFilter, setTierFilter] = useState<KeyTierFilter>('all');
  const [scopeFilter, setScopeFilter] = useState<string>('all');

  // Create key drawer state
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [keyName, setKeyName] = useState<string>('');
  const [keyExpiresInDays, setKeyExpiresInDays] = useState<string>('90');
  const [keyTier, setKeyTier] = useState<ApiKeyRateLimitTier>('pro');
  const [keyRateLimitPerMin, setKeyRateLimitPerMin] = useState<string>('300');
  const [keyDailyQuota, setKeyDailyQuota] = useState<string>('100000');
  const [keyScopes, setKeyScopes] = useState<ApiKeyScope[]>([
    'results:read',
    'runs:read',
    'quarantine:read',
  ]);
  const [minting, setMinting] = useState<boolean>(false);

  // Edit rate limit drawer state
  const [rateLimitTarget, setRateLimitTarget] = useState<ApiKeyView | null>(null);
  const [editTier, setEditTier] = useState<ApiKeyRateLimitTier>('starter');
  const [editRpm, setEditRpm] = useState<string>('60');
  const [editDailyQuota, setEditDailyQuota] = useState<string>('10000');
  const [savingRateLimit, setSavingRateLimit] = useState<boolean>(false);

  // One-time plaintext reveal banner
  const [newlyMintedKey, setNewlyMintedKey] = useState<{ name: string; key: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<boolean>(false);

  // Rotate / Revoke state
  const [rotatingKeyId, setRotatingKeyId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyView | null>(null);
  const [revoking, setRevoking] = useState<boolean>(false);

  // Read-only Detail Inspector Drawer
  const [inspectingKey, setInspectingKey] = useState<ApiKeyView | null>(null);

  const loadApiKeys = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/api-keys');
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      setApiKeys(Array.isArray(body.apiKeys) ? (body.apiKeys as ApiKeyView[]) : []);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : isIt
            ? 'Errore caricamento API Keys.'
            : 'Failed to load API keys.',
      );
    } finally {
      setLoading(false);
    }
  }, [authFetch, pushToast, isIt]);

  useEffect(() => {
    void loadApiKeys();
  }, [loadApiKeys, refreshSignal]);

  const stats = useMemo(() => {
    let active = 0;
    let expiringSoon = 0;
    let expired = 0;
    let revoked = 0;
    let allocatedRpm = 0;
    let allocatedDailyQuota = 0;
    const activeByTier: Record<ApiKeyRateLimitTier, number> = {
      starter: 0,
      pro: 0,
      enterprise: 0,
    };
    for (const k of apiKeys) {
      const lc = getKeyLifecycle(k);
      if (lc.state === 'revoked') revoked++;
      else if (lc.state === 'expired') expired++;
      else {
        active++;
        allocatedRpm += k.rateLimitPerMin;
        allocatedDailyQuota += k.dailyQuota;
        const tierKey: ApiKeyRateLimitTier =
          k.rateLimitTier === 'pro' || k.rateLimitTier === 'enterprise' ? k.rateLimitTier : 'starter';
        activeByTier[tierKey]++;
        if (lc.daysRemaining !== null && lc.daysRemaining <= 14) expiringSoon++;
      }
    }
    return {
      total: apiKeys.length,
      active,
      expiringSoon,
      expired,
      revoked,
      allocatedRpm,
      allocatedDailyQuota,
      activeByTier,
    };
  }, [apiKeys]);

  const filteredKeys = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return apiKeys.filter((k) => {
      const lc = getKeyLifecycle(k);
      if (statusFilter !== 'all' && lc.state !== statusFilter) return false;
      if (tierFilter !== 'all' && k.rateLimitTier !== tierFilter) return false;
      if (scopeFilter !== 'all' && !k.scopes.includes(scopeFilter as ApiKeyScope)) return false;
      if (q) {
        const hay = `${k.name} ${k.prefix} ${k.id} ${k.createdBy} ${k.rateLimitTier} ${k.rateLimitPerMin} ${k.scopes.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [apiKeys, searchQuery, statusFilter, tierFilter, scopeFilter]);

  const pagination = usePagination(filteredKeys, 10);

  useEffect(() => {
    pagination.setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, statusFilter, tierFilter, scopeFilter]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    statusFilter !== 'all' ||
    tierFilter !== 'all' ||
    scopeFilter !== 'all';

  const toggleScope = (scope: ApiKeyScope) => {
    setKeyScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  };

  const selectCreateTier = (tier: ApiKeyRateLimitTier) => {
    setKeyTier(tier);
    setKeyRateLimitPerMin(String(TIER_MAP[tier].defaultRpm));
    setKeyDailyQuota(String(TIER_MAP[tier].defaultDailyQuota));
  };

  const selectEditTier = (tier: ApiKeyRateLimitTier) => {
    setEditTier(tier);
    setEditRpm(String(TIER_MAP[tier].defaultRpm));
    setEditDailyQuota(String(TIER_MAP[tier].defaultDailyQuota));
  };

  const openRateLimitDrawer = (item: ApiKeyView) => {
    const tier: ApiKeyRateLimitTier =
      item.rateLimitTier === 'pro' || item.rateLimitTier === 'enterprise'
        ? item.rateLimitTier
        : 'starter';
    setRateLimitTarget(item);
    setEditTier(tier);
    setEditRpm(String(item.rateLimitPerMin));
    setEditDailyQuota(String(item.dailyQuota));
  };

  const handleMintKey = async (e: FormEvent) => {
    e.preventDefault();
    if (!keyName.trim() || keyScopes.length === 0) return;
    const parsedRpm = Number(keyRateLimitPerMin);
    const parsedDaily = Number(keyDailyQuota);
    if (!Number.isInteger(parsedRpm) || parsedRpm < 1 || parsedRpm > 10_000) {
      pushToast(
        'error',
        isIt
          ? 'Inserisci un rate limit intero tra 1 e 10.000 req/min.'
          : 'Enter an integer rate limit between 1 and 10,000 req/min.',
      );
      return;
    }
    if (!Number.isInteger(parsedDaily) || parsedDaily < 100 || parsedDaily > 50_000_000) {
      pushToast(
        'error',
        isIt
          ? 'Inserisci una quota giornaliera intera tra 100 e 50.000.000.'
          : 'Enter an integer daily quota between 100 and 50,000,000.',
      );
      return;
    }
    setMinting(true);
    try {
      const payload: Record<string, unknown> = {
        name: keyName.trim(),
        scopes: keyScopes,
        rateLimitTier: keyTier,
        rateLimitPerMin: parsedRpm,
        dailyQuota: parsedDaily,
      };
      if (keyExpiresInDays) {
        payload.expiresInDays = Number(keyExpiresInDays);
      }
      const res = await authFetch('/api/admin/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      if (typeof body.plaintextKey === 'string') {
        setNewlyMintedKey({ name: keyName.trim(), key: body.plaintextKey });
        setCopiedKey(false);
      }
      pushToast(
        'success',
        isIt
          ? `API Key "${keyName.trim()}" creata (${getTierLabel(keyTier, isIt)} · ${parsedRpm} req/min).`
          : `API Key "${keyName.trim()}" created (${getTierLabel(keyTier, isIt)} · ${parsedRpm} req/min).`,
      );
      setKeyName('');
      setKeyExpiresInDays('90');
      selectCreateTier('pro');
      setKeyScopes(['results:read', 'runs:read', 'quarantine:read']);
      setDrawerOpen(false);
      await loadApiKeys();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : isIt
            ? 'Creazione API Key fallita.'
            : 'Failed to create API key.',
      );
    } finally {
      setMinting(false);
    }
  };

  const handleSaveRateLimit = async (e: FormEvent) => {
    e.preventDefault();
    if (!rateLimitTarget) return;
    const parsedRpm = Number(editRpm);
    const parsedDaily = Number(editDailyQuota);
    if (!Number.isInteger(parsedRpm) || parsedRpm < 1 || parsedRpm > 10_000) {
      pushToast(
        'error',
        isIt
          ? 'Inserisci un rate limit intero tra 1 e 10.000 req/min.'
          : 'Enter an integer rate limit between 1 and 10,000 req/min.',
      );
      return;
    }
    if (!Number.isInteger(parsedDaily) || parsedDaily < 100 || parsedDaily > 50_000_000) {
      pushToast(
        'error',
        isIt
          ? 'Inserisci una quota giornaliera intera tra 100 e 50.000.000.'
          : 'Enter an integer daily quota between 100 and 50,000,000.',
      );
      return;
    }
    setSavingRateLimit(true);
    try {
      const res = await authFetch(
        `/api/admin/api-keys/${encodeURIComponent(rateLimitTarget.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            rateLimitTier: editTier,
            rateLimitPerMin: parsedRpm,
            dailyQuota: parsedDaily,
          }),
        },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      pushToast(
        'success',
        isIt
          ? `Rate limit aggiornato per "${rateLimitTarget.name}" (${getTierLabel(editTier, isIt)} · ${parsedRpm} req/min).`
          : `Rate limit updated for "${rateLimitTarget.name}" (${getTierLabel(editTier, isIt)} · ${parsedRpm} req/min).`,
      );
      setRateLimitTarget(null);
      await loadApiKeys();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : isIt
            ? 'Aggiornamento rate limit fallito.'
            : 'Failed to update rate limit.',
      );
    } finally {
      setSavingRateLimit(false);
    }
  };

  const handleRotateKey = async (target: ApiKeyView) => {
    if (!canManageKeys || target.revoked) return;
    setRotatingKeyId(target.id);
    try {
      const res = await authFetch(`/api/admin/api-keys/${encodeURIComponent(target.id)}/rotate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      if (typeof body.plaintextKey === 'string') {
        setNewlyMintedKey({ name: target.name, key: body.plaintextKey });
        setCopiedKey(false);
      }
      pushToast(
        'success',
        isIt
          ? `API Key "${target.name}" ruotata. La chiave precedente è stata revocata.`
          : `API Key "${target.name}" rotated. Previous key revoked.`,
      );
      await loadApiKeys();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : isIt
            ? 'Rotazione fallita.'
            : 'Failed to rotate API key.',
      );
    } finally {
      setRotatingKeyId(null);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      const res = await authFetch(`/api/admin/api-keys/${encodeURIComponent(revokeTarget.id)}`, {
        method: 'DELETE',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      pushToast(
        'success',
        isIt
          ? `API Key "${revokeTarget.name}" revocata.`
          : `API Key "${revokeTarget.name}" revoked.`,
      );
      setRevokeTarget(null);
      await loadApiKeys();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : isIt
            ? 'Revoca fallita.'
            : 'Failed to revoke API key.',
      );
    } finally {
      setRevoking(false);
    }
  };

  const handleCopyMintedKey = async () => {
    if (!newlyMintedKey) return;
    try {
      await navigator.clipboard.writeText(newlyMintedKey.key);
      setCopiedKey(true);
      pushToast('info', isIt ? 'Chiave copiata negli appunti.' : 'API key copied to clipboard.');
      window.setTimeout(() => setCopiedKey(false), 1800);
    } catch {
      setCopiedKey(false);
    }
  };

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
          value={
            <span className="font-mono">
              {formatCompactQuota(stats.allocatedDailyQuota, isIt)}
            </span>
          }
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
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {isIt ? tier.descIt : tier.descEn}
              </p>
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
                                ({lc.daysRemaining}{isIt ? 'g' : 'd'})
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
        {inspectingKey && (() => {
          const lc = getKeyLifecycle(inspectingKey);
          const tierInfo = TIER_MAP[inspectingKey.rateLimitTier] ?? TIER_MAP.starter;
          return (
            <div className="space-y-5">
              <DetailSection title={isIt ? 'Credenziale & Ciclo di Vita' : 'Credential & Lifecycle'}>
                <DetailGrid>
                  <DetailField label="Key ID" value={inspectingKey.id} mono copyValue={inspectingKey.id} fullWidth />
                  <DetailField label={isIt ? 'Prefisso' : 'Prefix'} value={`${inspectingKey.prefix}…`} mono copyValue={inspectingKey.prefix} />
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
                  <DetailField label="Rate Limit" value={`${inspectingKey.rateLimitPerMin.toLocaleString(dateFmt)} req/min`} mono />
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
              placeholder={
                isIt ? 'es. BI PowerBI Produzione, ERP SAP Sync' : 'e.g. Production BI Sync, ERP Client'
              }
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
            <FormSelect
              value={keyExpiresInDays}
              onChange={(e) => setKeyExpiresInDays(e.target.value)}
              className="py-2"
            >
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

      {/* Edit Rate Limit & Profile Drawer */}
      <RightDrawer
        open={Boolean(rateLimitTarget)}
        onClose={() => setRateLimitTarget(null)}
        title={isIt ? 'Configura Rate Limit & Profilo' : 'Configure Rate Limit & Profile'}
        subtitle={
          rateLimitTarget
            ? `${rateLimitTarget.name} (${rateLimitTarget.prefix}…)`
            : undefined
        }
        widthClass="max-w-md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" size="md" onClick={() => setRateLimitTarget(null)}>
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              form="edit-rate-limit-form"
              variant="primary"
              size="md"
              loading={savingRateLimit}
            >
              {savingRateLimit
                ? isIt
                  ? 'Salvataggio...'
                  : 'Saving...'
                : isIt
                  ? 'Applica Limiti'
                  : 'Apply Limits'}
            </Button>
          </div>
        }
      >
        <form
          id="edit-rate-limit-form"
          onSubmit={(e) => void handleSaveRateLimit(e)}
          className="space-y-4"
        >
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
