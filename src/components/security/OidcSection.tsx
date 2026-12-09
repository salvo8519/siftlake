import { Copy, Plus, X } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type { OidcConfig, OidcProviderPreset } from '../../types/collector';
import { Button, FormInput, FormSelect, FormTextarea, useToast } from '../ui';

interface RoleMapEntry {
  group: string;
  role: string;
}

export interface SecuritySectionProps {
  refreshSignal: number;
  onLoadingChange?: (loading: boolean) => void;
}

export function OidcSection({ refreshSignal, onLoadingChange }: SecuritySectionProps) {
  const { authFetch, hasPermission } = useAuth();
  const { locale } = useI18n();
  const { pushToast } = useToast();
  const isIt = locale === 'it';
  const canManageRoles = hasPermission('roles:manage');

  const [oidc, setOidc] = useState<OidcConfig | null>(null);
  const [oidcCallbackUrl, setOidcCallbackUrl] = useState('');
  const [oidcRoleMapText, setOidcRoleMapText] = useState('');
  const [roleMapEntries, setRoleMapEntries] = useState<RoleMapEntry[]>([]);
  const [roleMapMode, setRoleMapMode] = useState<'guided' | 'json'>('guided');
  const [oidcTestResult, setOidcTestResult] = useState<{ ok: boolean; latencyMs: number; message: string } | null>(
    null,
  );
  const [savingOidc, setSavingOidc] = useState(false);
  const [testingOidc, setTestingOidc] = useState(false);

  const entriesToRecord = (entries: RoleMapEntry[]): Record<string, string> => {
    const map: Record<string, string> = {};
    for (const entry of entries) {
      const group = entry.group.trim();
      const role = entry.role.trim();
      if (group) map[group] = role;
    }
    return map;
  };

  const syncRoleEntries = (next: RoleMapEntry[]) => {
    setRoleMapEntries(next);
    setOidcRoleMapText(JSON.stringify(entriesToRecord(next), null, 2));
  };

  const handleSwitchRoleMapMode = (mode: 'guided' | 'json') => {
    if (mode === roleMapMode) return;
    if (mode === 'guided') {
      try {
        const parsed = JSON.parse(oidcRoleMapText || '{}') as Record<string, unknown>;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('invalid');
        }
        setRoleMapEntries(Object.entries(parsed).map(([group, role]) => ({ group, role: String(role ?? '') })));
        setRoleMapMode('guided');
      } catch {
        pushToast('error', isIt ? 'JSON mappatura gruppi non valido.' : 'Invalid group mapping JSON.');
      }
      return;
    }
    setOidcRoleMapText(JSON.stringify(entriesToRecord(roleMapEntries), null, 2));
    setRoleMapMode('json');
  };

  const load = useCallback(async () => {
    if (!canManageRoles) return;
    onLoadingChange?.(true);
    try {
      const res = await authFetch('/api/admin/security/oidc');
      if (res.ok) {
        const b = (await res.json()) as { config: OidcConfig; callbackUrl: string };
        const mapObj = b.config.roleMapping ?? {};
        setOidc(b.config);
        setOidcCallbackUrl(b.callbackUrl ?? '');
        setOidcRoleMapText(JSON.stringify(mapObj, null, 2));
        setRoleMapEntries(Object.entries(mapObj).map(([group, role]) => ({ group, role: String(role ?? '') })));
      }
    } finally {
      onLoadingChange?.(false);
    }
  }, [authFetch, canManageRoles, onLoadingChange]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const handleSaveOidc = async (e: FormEvent) => {
    e.preventDefault();
    if (!oidc) return;
    let parsedRoleMap: Record<string, string> = oidc.roleMapping;
    if (roleMapMode === 'guided') {
      parsedRoleMap = entriesToRecord(roleMapEntries);
    } else {
      try {
        parsedRoleMap = JSON.parse(oidcRoleMapText || '{}') as Record<string, string>;
      } catch {
        pushToast('error', isIt ? 'JSON mappatura gruppi non valido.' : 'Invalid group mapping JSON.');
        return;
      }
    }
    setSavingOidc(true);
    try {
      const res = await authFetch('/api/admin/security/oidc', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...oidc, roleMapping: parsedRoleMap }),
      });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', b.error ?? `HTTP ${res.status}`);
        return;
      }
      const savedMap = (b.config?.roleMapping ?? parsedRoleMap) as Record<string, string>;
      setOidc(b.config);
      setOidcRoleMapText(JSON.stringify(savedMap, null, 2));
      setRoleMapEntries(Object.entries(savedMap).map(([group, role]) => ({ group, role: String(role ?? '') })));
      pushToast('success', isIt ? 'Configurazione SSO/OIDC salvata.' : 'SSO/OIDC configuration saved.');
    } finally {
      setSavingOidc(false);
    }
  };

  const handleTestOidc = async () => {
    if (!oidc) return;
    setTestingOidc(true);
    setOidcTestResult(null);
    try {
      const res = await authFetch('/api/admin/security/oidc/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issuerUrl: oidc.issuerUrl }),
      });
      const b = await res.json().catch(() => ({}));
      setOidcTestResult({
        ok: Boolean(b.ok),
        latencyMs: Number(b.latencyMs ?? 0),
        message: String(b.message ?? b.error ?? 'Unknown response'),
      });
    } finally {
      setTestingOidc(false);
    }
  };

  if (!canManageRoles) {
    return (
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {isIt ? 'Richiesto ruolo Admin Piattaforma (roles:manage).' : 'Requires Platform Admin role (roles:manage).'}
      </p>
    );
  }

  if (!oidc) {
    return <p className="text-xs text-slate-500 dark:text-slate-400">{isIt ? 'Caricamento...' : 'Loading...'}</p>;
  }

  return (
    <form onSubmit={(e) => void handleSaveOidc(e)} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/60 dark:bg-[#1e2733]/60 px-3.5 py-2.5 text-xs">
        <div className="min-w-0">
          <span className="font-medium text-slate-700 dark:text-slate-300">
            {isIt ? 'URL di Callback (Redirect URI): ' : 'Authorized Redirect URI (Callback): '}
          </span>
          <span className="font-mono text-[11px] text-blue-800 dark:text-blue-400 break-all">{oidcCallbackUrl}</span>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="xs"
          icon={<Copy className="h-3 w-3" />}
          onClick={() => {
            void navigator.clipboard?.writeText(oidcCallbackUrl);
            pushToast('info', isIt ? 'URL di callback copiato.' : 'Callback URI copied.');
          }}
        >
          {isIt ? 'Copia' : 'Copy'}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200 sm:col-span-2">
          <input
            type="checkbox"
            checked={oidc.enabled}
            onChange={(e) => setOidc({ ...oidc, enabled: e.target.checked })}
            className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-blue-700"
          />
          <span>{isIt ? 'Abilita accesso SSO / OIDC' : 'Enable SSO / OIDC Login'}</span>
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Provider</span>
          <FormSelect
            value={oidc.providerPreset}
            onChange={(e) => setOidc({ ...oidc, providerPreset: e.target.value as OidcProviderPreset })}
          >
            <option value="keycloak">Keycloak</option>
            <option value="entra_id">Microsoft Entra ID</option>
            <option value="generic_oidc">{isIt ? 'OpenID Connect generico' : 'Generic OpenID Connect'}</option>
          </FormSelect>
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
            {isIt ? 'Etichetta pulsante di accesso' : 'Login Button Label'}
          </span>
          <FormInput
            type="text"
            value={oidc.displayName}
            onChange={(e) => setOidc({ ...oidc, displayName: e.target.value })}
          />
        </label>

        <label className="block space-y-1 sm:col-span-2">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
            {isIt ? 'URL Provider (Issuer)' : 'Provider URL (Issuer)'}
          </span>
          <FormInput
            type="url"
            value={oidc.issuerUrl}
            onChange={(e) => setOidc({ ...oidc, issuerUrl: e.target.value })}
            placeholder="https://sso.azienda.it/realms/main"
            className="font-mono"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Client ID</span>
          <FormInput
            type="text"
            value={oidc.clientId}
            onChange={(e) => setOidc({ ...oidc, clientId: e.target.value })}
            className="font-mono"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
            {isIt ? 'Client Secret (opzionale)' : 'Client Secret (optional)'}
          </span>
          <FormInput
            type="password"
            value={oidc.clientSecret}
            onChange={(e) => setOidc({ ...oidc, clientSecret: e.target.value })}
            placeholder="••••••••"
            className="font-mono"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
            {isIt ? 'Permessi (Scopes)' : 'Scopes'}
          </span>
          <FormInput
            type="text"
            value={oidc.scopes}
            onChange={(e) => setOidc({ ...oidc, scopes: e.target.value })}
            className="font-mono"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
            {isIt ? 'Attributo Gruppi' : 'Groups Claim'}
          </span>
          <FormInput
            type="text"
            value={oidc.groupClaim}
            onChange={(e) => setOidc({ ...oidc, groupClaim: e.target.value })}
            className="font-mono"
          />
        </label>

        <div className="space-y-2 sm:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {isIt ? 'Mappatura Gruppi → Ruoli piattaforma' : 'Group → Platform Role Mapping'}
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isIt
                  ? 'Se un utente non corrisponde ad alcun gruppo configurato, l’accesso viene bloccato.'
                  : 'Users who do not match any configured group are denied access.'}
              </p>
            </div>
            <div className="inline-flex rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/60 dark:bg-[#1e2733]/60 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => handleSwitchRoleMapMode('guided')}
                className={`rounded px-2.5 py-1 font-medium transition-colors ${
                  roleMapMode === 'guided'
                    ? 'bg-white dark:bg-[#151c27] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {isIt ? 'Mappatura guidata' : 'Guided Mapping'}
              </button>
              <button
                type="button"
                onClick={() => handleSwitchRoleMapMode('json')}
                className={`rounded px-2.5 py-1 font-medium transition-colors ${
                  roleMapMode === 'json'
                    ? 'bg-white dark:bg-[#151c27] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {isIt ? 'JSON avanzato' : 'Advanced JSON'}
              </button>
            </div>
          </div>

          {roleMapMode === 'guided' ? (
            <div className="space-y-2 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/35 dark:bg-[#1e2733]/35 p-3">
              {roleMapEntries.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isIt ? 'Nessuna regola di mappatura configurata.' : 'No role mapping rules configured.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {roleMapEntries.map((entry, idx) => (
                    <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto] items-center">
                      <FormInput
                        type="text"
                        value={entry.group}
                        placeholder={isIt ? 'Gruppo IdP (es. data-admins)' : 'IdP Group (e.g. data-admins)'}
                        onChange={(e) => {
                          const next = roleMapEntries.map((row, i) =>
                            i === idx ? { ...row, group: e.target.value } : row,
                          );
                          syncRoleEntries(next);
                        }}
                        className="font-mono text-xs"
                      />
                      <FormInput
                        type="text"
                        value={entry.role}
                        placeholder={
                          isIt ? 'Ruolo piattaforma (es. platform_admin)' : 'Platform Role (e.g. platform_admin)'
                        }
                        onChange={(e) => {
                          const next = roleMapEntries.map((row, i) =>
                            i === idx ? { ...row, role: e.target.value } : row,
                          );
                          syncRoleEntries(next);
                        }}
                        className="font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => syncRoleEntries(roleMapEntries.filter((_, i) => i !== idx))}
                        title={isIt ? 'Rimuovi regola' : 'Remove rule'}
                        className="inline-flex h-8 w-8 items-center justify-center rounded border border-[#dde3ec] dark:border-[#293545] text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-colors"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <Button
                type="button"
                variant="secondary"
                size="xs"
                icon={<Plus className="h-3 w-3" />}
                onClick={() => syncRoleEntries([...roleMapEntries, { group: '', role: '' }])}
              >
                {isIt ? 'Aggiungi regola' : 'Add Rule'}
              </Button>
            </div>
          ) : (
            <FormTextarea
              rows={4}
              value={oidcRoleMapText}
              onChange={(e) => setOidcRoleMapText(e.target.value)}
              className="font-mono text-[11px]"
            />
          )}
        </div>
      </div>

      {oidcTestResult && (
        <div
          className={`rounded-md border px-3.5 py-2.5 font-mono text-xs ${
            oidcTestResult.ok
              ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-300'
              : 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300'
          }`}
        >
          {oidcTestResult.ok ? 'OK' : isIt ? 'NON RAGGIUNGIBILE' : 'OFFLINE'} ({oidcTestResult.latencyMs}ms) ·{' '}
          {oidcTestResult.message}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button type="submit" variant="primary" size="sm" loading={savingOidc}>
          {savingOidc ? (isIt ? 'Salvataggio...' : 'Saving...') : isIt ? 'Salva configurazione' : 'Save Configuration'}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          loading={testingOidc}
          disabled={!oidc.issuerUrl}
          onClick={() => void handleTestOidc()}
        >
          {testingOidc
            ? isIt
              ? 'Verifica in corso...'
              : 'Testing...'
            : isIt
              ? 'Verifica connessione'
              : 'Test Connection'}
        </Button>
      </div>
    </form>
  );
}
