import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type { ApiKeyRateLimitTier, ApiKeyScope, ApiKeyView } from '../../types/collector';
import { usePagination, useToast } from '../ui';
import { getKeyLifecycle, getTierLabel, type KeyStatusFilter, type KeyTierFilter, TIER_MAP } from './shared';

export function useApiManagement({ refreshSignal = 0 }: { refreshSignal?: number }) {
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
  const [keyScopes, setKeyScopes] = useState<ApiKeyScope[]>(['results:read', 'runs:read', 'quarantine:read']);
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
        err instanceof Error ? err.message : isIt ? 'Errore caricamento API Keys.' : 'Failed to load API keys.',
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
        const hay =
          `${k.name} ${k.prefix} ${k.id} ${k.createdBy} ${k.rateLimitTier} ${k.rateLimitPerMin} ${k.scopes.join(' ')}`.toLowerCase();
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
    searchQuery.trim().length > 0 || statusFilter !== 'all' || tierFilter !== 'all' || scopeFilter !== 'all';

  const toggleScope = (scope: ApiKeyScope) => {
    setKeyScopes((prev) => (prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]));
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
      item.rateLimitTier === 'pro' || item.rateLimitTier === 'enterprise' ? item.rateLimitTier : 'starter';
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
        err instanceof Error ? err.message : isIt ? 'Creazione API Key fallita.' : 'Failed to create API key.',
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
      const res = await authFetch(`/api/admin/api-keys/${encodeURIComponent(rateLimitTarget.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rateLimitTier: editTier,
          rateLimitPerMin: parsedRpm,
          dailyQuota: parsedDaily,
        }),
      });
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
        err instanceof Error ? err.message : isIt ? 'Rotazione fallita.' : 'Failed to rotate API key.',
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
        isIt ? `API Key "${revokeTarget.name}" revocata.` : `API Key "${revokeTarget.name}" revoked.`,
      );
      setRevokeTarget(null);
      await loadApiKeys();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : isIt ? 'Revoca fallita.' : 'Failed to revoke API key.');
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

  return {
    authFetch,
    hasPermission,
    t,
    locale,
    pushToast,
    isIt,
    dateFmt,
    canManageKeys,
    apiKeys,
    setApiKeys,
    loading,
    setLoading,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    tierFilter,
    setTierFilter,
    scopeFilter,
    setScopeFilter,
    drawerOpen,
    setDrawerOpen,
    keyName,
    setKeyName,
    keyExpiresInDays,
    setKeyExpiresInDays,
    keyTier,
    setKeyTier,
    keyRateLimitPerMin,
    setKeyRateLimitPerMin,
    keyDailyQuota,
    setKeyDailyQuota,
    keyScopes,
    setKeyScopes,
    minting,
    setMinting,
    rateLimitTarget,
    setRateLimitTarget,
    editTier,
    setEditTier,
    editRpm,
    setEditRpm,
    editDailyQuota,
    setEditDailyQuota,
    savingRateLimit,
    setSavingRateLimit,
    newlyMintedKey,
    setNewlyMintedKey,
    copiedKey,
    setCopiedKey,
    rotatingKeyId,
    setRotatingKeyId,
    revokeTarget,
    setRevokeTarget,
    revoking,
    setRevoking,
    inspectingKey,
    setInspectingKey,
    loadApiKeys,
    stats,
    filteredKeys,
    pagination,
    hasActiveFilters,
    toggleScope,
    selectCreateTier,
    selectEditTier,
    openRateLimitDrawer,
    handleMintKey,
    handleSaveRateLimit,
    handleRotateKey,
    handleConfirmRevoke,
    handleCopyMintedKey,
    refreshSignal,
  };
}

export type UseApiManagementModel = ReturnType<typeof useApiManagement>;
