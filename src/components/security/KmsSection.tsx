import { RotateCcw } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type {
  EnterpriseKmsPublicConfig,
  KeyRotationReport,
  KmsHealthTestResult,
  KmsProviderType,
} from '../../types/collector';
import { Button, FormInput, FormSelect, useToast } from '../ui';
import type { SecuritySectionProps } from './OidcSection';

export function KmsSection({ refreshSignal, onLoadingChange }: SecuritySectionProps) {
  const { authFetch, hasPermission } = useAuth();
  const { locale } = useI18n();
  const { pushToast } = useToast();
  const isIt = locale === 'it';
  const dateFmt = isIt ? 'it-IT' : 'en-US';
  const canManageRoles = hasPermission('roles:manage');

  const [kms, setKms] = useState<EnterpriseKmsPublicConfig | null>(null);
  const [kmsTestResult, setKmsTestResult] = useState<KmsHealthTestResult | null>(null);
  const [rotationReport, setRotationReport] = useState<KeyRotationReport | null>(null);
  const [savingKms, setSavingKms] = useState(false);
  const [testingKms, setTestingKms] = useState(false);
  const [rotatingKey, setRotatingKey] = useState(false);

  const formatKmsProvider = (provider: KmsProviderType | string) => {
    switch (provider) {
      case 'local_env':
        return isIt ? 'Archivio chiavi locale' : 'Local Key Ring';
      case 'hashicorp_vault':
        return 'HashiCorp Vault';
      case 'aws_kms':
        return 'AWS KMS';
      case 'gcp_kms':
        return 'Google Cloud KMS';
      default:
        return provider;
    }
  };

  const load = useCallback(async () => {
    if (!canManageRoles) return;
    onLoadingChange?.(true);
    try {
      const res = await authFetch('/api/admin/security/kms');
      if (res.ok) {
        const b = (await res.json()) as { kms: EnterpriseKmsPublicConfig };
        setKms(b.kms);
      }
    } finally {
      onLoadingChange?.(false);
    }
  }, [authFetch, canManageRoles, onLoadingChange]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const handleSaveKms = async (e: FormEvent) => {
    e.preventDefault();
    if (!kms) return;
    setSavingKms(true);
    try {
      const res = await authFetch('/api/admin/security/kms', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(kms),
      });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', b.error ?? `HTTP ${res.status}`);
        return;
      }
      setKms(b.kms);
      pushToast('success', isIt ? 'Provider KMS aggiornato.' : 'KMS provider updated.');
    } finally {
      setSavingKms(false);
    }
  };

  const handleTestKms = async () => {
    setTestingKms(true);
    setKmsTestResult(null);
    try {
      const res = await authFetch('/api/admin/security/kms/test', { method: 'POST' });
      const b = await res.json().catch(() => ({}));
      if (b.result) setKmsTestResult(b.result as KmsHealthTestResult);
    } finally {
      setTestingKms(false);
    }
  };

  const handleRotateMasterKey = async () => {
    setRotatingKey(true);
    try {
      const res = await authFetch('/api/admin/security/rotate-key', { method: 'POST' });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', b.error ?? `HTTP ${res.status}`);
        return;
      }
      setRotationReport(b.report as KeyRotationReport);
      if (b.kms) setKms(b.kms as EnterpriseKmsPublicConfig);
      pushToast(
        'success',
        isIt
          ? `Master Key ruotata da v${b.report.previousVersion} a v${b.report.newVersion} (${b.report.reencryptedEntities.totalSecretsReencrypted} segreti ricifrati).`
          : `Master Key rotated from v${b.report.previousVersion} to v${b.report.newVersion}.`,
      );
    } finally {
      setRotatingKey(false);
    }
  };

  if (!canManageRoles) {
    return (
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {isIt ? 'Richiesto permesso roles:manage.' : 'Requires roles:manage.'}
      </p>
    );
  }

  if (!kms) {
    return <p className="text-xs text-slate-500 dark:text-slate-400">{isIt ? 'Caricamento...' : 'Loading...'}</p>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/60 dark:bg-[#1e2733]/60 px-4 py-3">
        <div>
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {isIt ? 'Chiave Master Attiva' : 'Active Master Key'}:{' '}
            <span className="font-mono text-blue-700 dark:text-blue-400">v{kms.activeKeyVersion}</span> ·{' '}
            <span className="text-slate-600 dark:text-slate-300">{formatKmsProvider(kms.provider)}</span>
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {isIt
              ? 'La rotazione genera una nuova versione della chiave e ricifra automaticamente connessioni, webhook, configurazioni SSO e certificati mTLS senza interruzioni.'
              : 'Rotation mints a new key version and atomically re-encrypts connections, webhooks, SSO settings, and mTLS keys with zero downtime.'}
          </p>
        </div>
        <Button
          type="button"
          variant="primary"
          size="sm"
          data-testid="kms-rotate-btn"
          disabled={rotatingKey}
          icon={<RotateCcw className={`h-3.5 w-3.5 ${rotatingKey ? 'animate-spin' : ''}`} />}
          onClick={() => void handleRotateMasterKey()}
          className="whitespace-nowrap"
        >
          {rotatingKey ? (isIt ? 'Rotazione...' : 'Rotating...') : isIt ? 'Ruota chiave master' : 'Rotate Master Key'}
        </Button>
      </div>

      {rotationReport && (
        <div className="rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/35 px-3.5 py-2.5 text-xs text-emerald-900 dark:text-emerald-200">
          <span className="font-mono font-semibold">
            v{rotationReport.previousVersion} → v{rotationReport.newVersion}
          </span>{' '}
          ·{' '}
          {isIt
            ? `${rotationReport.reencryptedEntities.totalSecretsReencrypted} segreti ricifrati (connessioni: ${rotationReport.reencryptedEntities.connections}, webhook: ${rotationReport.reencryptedEntities.webhooks}, sicurezza: ${rotationReport.reencryptedEntities.securityConfigs}, mTLS: ${rotationReport.reencryptedEntities.mtlsCertificates})`
            : `${rotationReport.reencryptedEntities.totalSecretsReencrypted} secrets re-encrypted (connections: ${rotationReport.reencryptedEntities.connections}, webhooks: ${rotationReport.reencryptedEntities.webhooks}, security: ${rotationReport.reencryptedEntities.securityConfigs}, mTLS: ${rotationReport.reencryptedEntities.mtlsCertificates})`}
        </div>
      )}

      <form onSubmit={(e) => void handleSaveKms(e)} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block space-y-1 sm:col-span-2">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {isIt ? 'Provider gestione chiavi (KMS)' : 'Key Management Provider (KMS)'}
            </span>
            <FormSelect
              value={kms.provider}
              onChange={(e) => setKms({ ...kms, provider: e.target.value as KmsProviderType })}
            >
              <option value="local_env">{isIt ? 'Archivio chiavi locale' : 'Local Key Ring'}</option>
              <option value="hashicorp_vault">HashiCorp Vault</option>
              <option value="aws_kms">AWS KMS</option>
              <option value="gcp_kms">Google Cloud KMS</option>
            </FormSelect>
          </label>

          {kms.provider === 'hashicorp_vault' && (
            <>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Vault Address</span>
                <FormInput
                  type="url"
                  value={kms.vaultUrl}
                  onChange={(e) => setKms({ ...kms, vaultUrl: e.target.value })}
                  className="font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Transit Mount / Key</span>
                <FormInput
                  type="text"
                  value={kms.vaultKeyName}
                  onChange={(e) => setKms({ ...kms, vaultKeyName: e.target.value })}
                  className="font-mono"
                />
              </label>
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Vault Token</span>
                <FormInput
                  type="password"
                  value={kms.vaultToken}
                  onChange={(e) => setKms({ ...kms, vaultToken: e.target.value })}
                  className="font-mono"
                />
              </label>
            </>
          )}

          {kms.provider === 'aws_kms' && (
            <>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">AWS Region</span>
                <FormInput
                  type="text"
                  value={kms.awsRegion}
                  onChange={(e) => setKms({ ...kms, awsRegion: e.target.value })}
                  className="font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">KMS Key ARN</span>
                <FormInput
                  type="text"
                  value={kms.awsKeyArn}
                  onChange={(e) => setKms({ ...kms, awsKeyArn: e.target.value })}
                  className="font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">AWS Access Key ID</span>
                <FormInput
                  type="text"
                  value={kms.awsAccessKeyId}
                  onChange={(e) => setKms({ ...kms, awsAccessKeyId: e.target.value })}
                  className="font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">AWS Secret Access Key</span>
                <FormInput
                  type="password"
                  value={kms.awsSecretAccessKey}
                  onChange={(e) => setKms({ ...kms, awsSecretAccessKey: e.target.value })}
                  className="font-mono"
                />
              </label>
            </>
          )}

          {kms.provider === 'gcp_kms' && (
            <>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">GCP Project ID</span>
                <FormInput
                  type="text"
                  value={kms.gcpProject}
                  onChange={(e) => setKms({ ...kms, gcpProject: e.target.value })}
                  className="font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Location / KeyRing / CryptoKey
                </span>
                <FormInput
                  type="text"
                  value={`${kms.gcpLocation}/${kms.gcpKeyRing}/${kms.gcpCryptoKey}`}
                  onChange={(e) => {
                    const [loc = '', ring = '', key = ''] = e.target.value.split('/');
                    setKms({ ...kms, gcpLocation: loc, gcpKeyRing: ring, gcpCryptoKey: key });
                  }}
                  className="font-mono"
                />
              </label>
            </>
          )}
        </div>

        {kmsTestResult && (
          <div
            className={`rounded-md border px-3.5 py-2.5 font-mono text-xs ${
              kmsTestResult.ok
                ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-300'
                : 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300'
            }`}
          >
            {kmsTestResult.ok ? 'OK' : 'OFFLINE'} ({kmsTestResult.latencyMs}ms) · {kmsTestResult.message}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="primary" size="sm" loading={savingKms}>
            {savingKms ? (isIt ? 'Salvataggio...' : 'Saving...') : isIt ? 'Salva Provider KMS' : 'Save KMS Provider'}
          </Button>
          <Button type="button" variant="secondary" size="sm" loading={testingKms} onClick={() => void handleTestKms()}>
            {testingKms
              ? isIt
                ? 'Verifica KMS...'
                : 'Testing KMS...'
              : isIt
                ? 'Testa Connessione KMS'
                : 'Test KMS Health'}
          </Button>
        </div>
      </form>

      <div className="overflow-x-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <tr>
              <th className="px-3 py-2">{isIt ? 'Versione' : 'Version'}</th>
              <th className="px-3 py-2">Provider</th>
              <th className="px-3 py-2">{isIt ? 'Stato' : 'Status'}</th>
              <th className="px-3 py-2">{isIt ? 'Creata da' : 'Created By'}</th>
              <th className="px-3 py-2">{isIt ? 'Data creazione' : 'Created At'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] text-[11px]">
            {kms.keyRing.map((k) => (
              <tr key={k.version} className="hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]">
                <td className="px-3 py-2 font-mono font-semibold text-slate-900 dark:text-slate-100">v{k.version}</td>
                <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{formatKmsProvider(k.provider)}</td>
                <td
                  className={`px-3 py-2 font-semibold ${k.active ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}
                >
                  {k.active ? (isIt ? 'Attiva' : 'Active') : isIt ? 'Ritirata' : 'Retired'}
                </td>
                <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{k.createdBy}</td>
                <td className="px-3 py-2 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {new Date(k.createdAt).toLocaleString(dateFmt)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
