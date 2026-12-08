import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Copy,
  KeyRound,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import {
  BackupSnapshotRecord,
  BackupTarget,
  EnterpriseKmsPublicConfig,
  KeyRotationReport,
  KmsHealthTestResult,
  KmsProviderType,
  MtlsCertSummary,
  MtlsServiceKey,
  NatsHealthResult,
  OidcConfig,
  OidcProviderPreset,
  WorkerQueueConfig,
  WorkerQueueJobRecord,
  WorkerQueueMetrics,
} from '../types/collector';
import { formatBytes } from '../utils/formatters';
import {
  Button,
  FormInput,
  FormSelect,
  FormTextarea,
  PageHeader,
  SectionCard,
  StatCard,
  useToast,
} from './ui';

export type SecurityTab = 'oidc' | 'kms' | 'mtls' | 'queue' | 'backups';

interface RoleMapEntry {
  group: string;
  role: string;
}

export function EnterpriseSecurityView({
  section,
  refreshSignal,
}: {
  section: SecurityTab;
  refreshSignal: number;
}) {
  const { authFetch, hasPermission } = useAuth();
  const { locale } = useI18n();
  const { pushToast } = useToast();
  const isIt = locale === 'it';
  const dateFmt = isIt ? 'it-IT' : 'en-US';

  const canManageRoles = hasPermission('roles:manage');
  const canManageConnections = hasPermission('connections:manage');
  const canRun = hasPermission('pipeline:run');

  const tab = section;
  const [loading, setLoading] = useState(false);

  // OIDC state
  const [oidc, setOidc] = useState<OidcConfig | null>(null);
  const [oidcCallbackUrl, setOidcCallbackUrl] = useState('');
  const [oidcRoleMapText, setOidcRoleMapText] = useState('');
  const [roleMapEntries, setRoleMapEntries] = useState<RoleMapEntry[]>([]);
  const [roleMapMode, setRoleMapMode] = useState<'guided' | 'json'>('guided');
  const [oidcTestResult, setOidcTestResult] = useState<{ ok: boolean; latencyMs: number; message: string } | null>(null);
  const [savingOidc, setSavingOidc] = useState(false);
  const [testingOidc, setTestingOidc] = useState(false);

  // KMS state
  const [kms, setKms] = useState<EnterpriseKmsPublicConfig | null>(null);
  const [kmsTestResult, setKmsTestResult] = useState<KmsHealthTestResult | null>(null);
  const [rotationReport, setRotationReport] = useState<KeyRotationReport | null>(null);
  const [savingKms, setSavingKms] = useState(false);
  const [testingKms, setTestingKms] = useState(false);
  const [rotatingKey, setRotatingKey] = useState(false);

  // mTLS state
  const [mtlsCerts, setMtlsCerts] = useState<MtlsCertSummary[]>([]);
  const [mtlsServiceKey, setMtlsServiceKey] = useState<MtlsServiceKey>('http_get');
  const [mtlsLabel, setMtlsLabel] = useState('');
  const [mtlsCertPem, setMtlsCertPem] = useState('');
  const [mtlsKeyPem, setMtlsKeyPem] = useState('');
  const [mtlsCaPem, setMtlsCaPem] = useState('');
  const [savingMtls, setSavingMtls] = useState(false);

  // NATS Queue state
  const [queueConfig, setQueueConfig] = useState<WorkerQueueConfig | null>(null);
  const [queueMetrics, setQueueMetrics] = useState<WorkerQueueMetrics | null>(null);
  const [queueJobs, setQueueJobs] = useState<WorkerQueueJobRecord[]>([]);
  const [natsHealth, setNatsHealth] = useState<NatsHealthResult | null>(null);
  const [savingQueue, setSavingQueue] = useState(false);
  const [testingNats, setTestingNats] = useState(false);

  // Backups state
  const [backups, setBackups] = useState<BackupSnapshotRecord[]>([]);
  const [backupTarget, setBackupTarget] = useState<BackupTarget>('full');
  const [runningBackup, setRunningBackup] = useState(false);
  const [verifyingBackupId, setVerifyingBackupId] = useState<string | null>(null);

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
        setRoleMapEntries(
          Object.entries(parsed).map(([group, role]) => ({ group, role: String(role ?? '') })),
        );
        setRoleMapMode('guided');
      } catch {
        pushToast('error', isIt ? 'JSON mappatura gruppi non valido.' : 'Invalid group mapping JSON.');
      }
      return;
    }
    setOidcRoleMapText(JSON.stringify(entriesToRecord(roleMapEntries), null, 2));
    setRoleMapMode('json');
  };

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

  const formatMtlsService = (serviceKey: MtlsServiceKey | string) => {
    switch (serviceKey) {
      case 'http_get':
        return 'HTTP / REST';
      case 'postgres':
        return 'PostgreSQL';
      case 'sql_query':
        return isIt ? 'Query SQL' : 'SQL Query';
      case 'sftp':
        return 'SFTP';
      default:
        return serviceKey;
    }
  };

  const formatQueueStatus = (status: string) => {
    switch (status) {
      case 'QUEUED':
        return isIt ? 'IN CODA' : 'QUEUED';
      case 'RUNNING':
        return isIt ? 'IN CORSO' : 'RUNNING';
      case 'COMPLETED':
        return isIt ? 'COMPLETATO' : 'COMPLETED';
      case 'DLQ':
        return isIt ? 'ERRORE (DLQ)' : 'ERROR (DLQ)';
      default:
        return status;
    }
  };

  const formatBackupTarget = (target: BackupTarget | string) => {
    switch (target) {
      case 'full':
        return isIt ? 'Backup completo' : 'Full Backup';
      case 'sqlite_console':
        return isIt ? 'Database console' : 'Console Database';
      case 'postgres':
        return isIt ? 'Database PostgreSQL' : 'PostgreSQL Database';
      case 'rustfs':
        return isIt ? 'Archivio S3' : 'S3 Storage';
      default:
        return target;
    }
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const requests: Array<Promise<void>> = [];

      if (canManageRoles) {
        requests.push(
          authFetch('/api/admin/security/oidc').then(async (res) => {
            if (res.ok) {
              const b = (await res.json()) as { config: OidcConfig; callbackUrl: string };
              const mapObj = b.config.roleMapping ?? {};
              setOidc(b.config);
              setOidcCallbackUrl(b.callbackUrl ?? '');
              setOidcRoleMapText(JSON.stringify(mapObj, null, 2));
              setRoleMapEntries(
                Object.entries(mapObj).map(([group, role]) => ({ group, role: String(role ?? '') })),
              );
            }
          }),
          authFetch('/api/admin/security/kms').then(async (res) => {
            if (res.ok) {
              const b = (await res.json()) as { kms: EnterpriseKmsPublicConfig };
              setKms(b.kms);
            }
          }),
        );
      }

      if (canManageConnections) {
        requests.push(
          authFetch('/api/admin/security/mtls').then(async (res) => {
            if (res.ok) {
              const b = (await res.json()) as { certificates: MtlsCertSummary[] };
              setMtlsCerts(b.certificates ?? []);
            }
          }),
        );
      }

      requests.push(
        authFetch('/api/admin/queue').then(async (res) => {
          if (res.ok) {
            const b = (await res.json()) as {
              config: WorkerQueueConfig;
              metrics: WorkerQueueMetrics;
              jobs: WorkerQueueJobRecord[];
            };
            setQueueConfig(b.config);
            setQueueMetrics(b.metrics);
            setQueueJobs(b.jobs ?? []);
          }
        }),
        authFetch('/api/admin/backups').then(async (res) => {
          if (res.ok) {
            const b = (await res.json()) as { snapshots: BackupSnapshotRecord[] };
            setBackups(b.snapshots ?? []);
          }
        }),
      );

      await Promise.all(requests);
    } finally {
      setLoading(false);
    }
  }, [authFetch, canManageRoles, canManageConnections]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, refreshSignal]);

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

  const handleSaveMtls = async (e: FormEvent) => {
    e.preventDefault();
    setSavingMtls(true);
    try {
      const res = await authFetch(`/api/admin/security/mtls/${encodeURIComponent(mtlsServiceKey)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: mtlsLabel.trim() || `${mtlsServiceKey.toUpperCase()} Client Cert`,
          certPem: mtlsCertPem,
          keyPem: mtlsKeyPem,
          caPem: mtlsCaPem,
          enabled: true,
        }),
      });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', b.error ?? `HTTP ${res.status}`);
        return;
      }
      setMtlsCerts(b.certificates ?? []);
      setMtlsCertPem('');
      setMtlsKeyPem('');
      setMtlsCaPem('');
      pushToast('success', isIt ? `Certificato mTLS salvato per ${mtlsServiceKey}.` : `mTLS certificate saved for ${mtlsServiceKey}.`);
    } finally {
      setSavingMtls(false);
    }
  };

  const handleDeleteMtls = async (serviceKey: MtlsServiceKey) => {
    const res = await authFetch(`/api/admin/security/mtls/${encodeURIComponent(serviceKey)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const b = await res.json().catch(() => ({}));
      setMtlsCerts(b.certificates ?? []);
      pushToast('info', isIt ? `Certificato mTLS rimosso per ${serviceKey}.` : `mTLS certificate removed.`);
    }
  };

  const handleSaveQueue = async (e: FormEvent) => {
    e.preventDefault();
    if (!queueConfig) return;
    setSavingQueue(true);
    try {
      const res = await authFetch('/api/admin/queue/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(queueConfig),
      });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', b.error ?? `HTTP ${res.status}`);
        return;
      }
      setQueueConfig(b.config);
      pushToast('success', isIt ? 'Configurazione NATS JetStream salvata.' : 'NATS JetStream config saved.');
    } finally {
      setSavingQueue(false);
    }
  };

  const handleTestNats = async () => {
    setTestingNats(true);
    setNatsHealth(null);
    try {
      const res = await authFetch('/api/admin/queue/test', { method: 'POST' });
      const b = await res.json().catch(() => ({}));
      if (b.result) setNatsHealth(b.result as NatsHealthResult);
    } finally {
      setTestingNats(false);
    }
  };

  const handleReplayDlq = async (jobId: string) => {
    const res = await authFetch(`/api/admin/queue/${encodeURIComponent(jobId)}/replay`, {
      method: 'POST',
    });
    const b = await res.json().catch(() => ({}));
    if (!res.ok) {
      pushToast('error', b.error ?? `HTTP ${res.status}`);
      return;
    }
    pushToast(
      b.dispatchedViaJetStream ? 'success' : 'info',
      b.dispatchedViaJetStream
        ? isIt
          ? `Job ${jobId.slice(0, 8)} reinviato nella coda asincrona.`
          : `Job ${jobId.slice(0, 8)} replayed to async queue.`
        : isIt
          ? `Nuovo tentativo registrato: NATS non raggiungibile (${b.job?.errorMessage ?? ''}).`
          : `Replay attempted: NATS offline.`,
    );
    await loadAll();
  };

  const handleRunBackup = async () => {
    setRunningBackup(true);
    try {
      const res = await authFetch('/api/admin/backups/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: backupTarget }),
      });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', b.error ?? `HTTP ${res.status}`);
        return;
      }
      setBackups(b.snapshots ?? []);
      pushToast(
        'success',
        isIt
          ? `Backup ${b.snapshot.id} creato (${formatBytes(b.snapshot.sizeBytes, locale)} · chiave v${b.snapshot.keyVersion}).`
          : `Encrypted backup ${b.snapshot.id} created (${formatBytes(b.snapshot.sizeBytes, locale)}).`,
      );
    } finally {
      setRunningBackup(false);
    }
  };

  const handleVerifyRestore = async (backupId: string) => {
    setVerifyingBackupId(backupId);
    try {
      const res = await authFetch(`/api/admin/backups/${encodeURIComponent(backupId)}/verify-restore`, {
        method: 'POST',
      });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', b.error ?? `HTTP ${res.status}`);
        return;
      }
      setBackups(b.snapshots ?? []);
      pushToast('success', b.detail ?? (isIt ? 'Ripristino verificato con successo.' : 'Restore verified.'));
    } finally {
      setVerifyingBackupId(null);
    }
  };

  const sectionMeta: Record<SecurityTab, { title: string; subtitle: string }> = {
    oidc: {
      title: 'SSO / OIDC',
      subtitle: isIt
        ? 'Configura autenticazione aziendale OpenID Connect (Keycloak, Microsoft Entra ID, Okta) e mappatura automatica dei ruoli.'
        : 'Configure enterprise OpenID Connect SSO (Keycloak, Microsoft Entra ID, Okta) and automatic group-to-role mapping.',
    },
    kms: {
      title: isIt ? 'Chiavi & KMS' : 'Keys & KMS',
      subtitle: isIt
        ? 'Gestisci il provider di cifratura (Locale, HashiCorp Vault, AWS KMS, GCP KMS) e la rotazione delle chiavi senza downtime.'
        : 'Manage the encryption key provider (Local Key Ring, HashiCorp Vault, AWS KMS, GCP KMS) and zero-downtime key rotation.',
    },
    mtls: {
      title: isIt ? 'Certificati mTLS' : 'mTLS Certificates',
      subtitle: isIt
        ? 'Carica e monitora certificati X.509 client e CA bundle per connettori con autenticazione TLS mutua.'
        : 'Upload and monitor client X.509 certificates and CA bundles for mutual-TLS authenticated connectors.',
    },
    queue: {
      title: isIt ? 'Coda Asincrona' : 'Async Queue',
      subtitle: isIt
        ? 'Configura NATS JetStream per l’offload asincrono di payload pesanti, monitora i worker e rigioca i job in Dead Letter Queue.'
        : 'Configure NATS JetStream for async heavy payload offload, monitor workers, and replay Dead Letter Queue jobs.',
    },
    backups: {
      title: isIt ? 'Backup & Ripristino' : 'Backups & Restore',
      subtitle: isIt
        ? 'Crea snapshot cifrati AES-256-GCM con checksum SHA-256 e verifica l’integrità reale del ripristino.'
        : 'Create AES-256-GCM encrypted snapshots with SHA-256 checksums and verify end-to-end restore integrity.',
    },
  };

  const currentMeta = sectionMeta[tab];

  return (
    <div className="space-y-4">
      <PageHeader
        title={currentMeta.title}
        subtitle={currentMeta.subtitle}
        actions={
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={loading}
            icon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
            onClick={() => void loadAll()}
          >
            {isIt ? 'Aggiorna' : 'Refresh'}
          </Button>
        }
      />

      <SectionCard noPadding>
        <div className="p-5">
          {/* SECTION: SSO / OIDC */}
          {tab === 'oidc' && (
            !canManageRoles ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isIt ? 'Richiesto ruolo Admin Piattaforma (roles:manage).' : 'Requires Platform Admin role (roles:manage).'}
              </p>
            ) : !oidc ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">{isIt ? 'Caricamento...' : 'Loading...'}</p>
            ) : (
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
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{isIt ? 'Etichetta pulsante di accesso' : 'Login Button Label'}</span>
                    <FormInput
                      type="text"
                      value={oidc.displayName}
                      onChange={(e) => setOidc({ ...oidc, displayName: e.target.value })}
                    />
                  </label>

                  <label className="block space-y-1 sm:col-span-2">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{isIt ? 'URL Provider (Issuer)' : 'Provider URL (Issuer)'}</span>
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
                                  placeholder={isIt ? 'Ruolo piattaforma (es. platform_admin)' : 'Platform Role (e.g. platform_admin)'}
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
                    {oidcTestResult.ok ? 'OK' : isIt ? 'NON RAGGIUNGIBILE' : 'OFFLINE'} ({oidcTestResult.latencyMs}ms) · {oidcTestResult.message}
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
                    {testingOidc ? (isIt ? 'Verifica in corso...' : 'Testing...') : isIt ? 'Verifica connessione' : 'Test Connection'}
                  </Button>
                </div>
              </form>
            )
          )}

          {/* TAB 2: KMS & ZERO-DOWNTIME KEY ROTATION */}
          {tab === 'kms' && (
            !canManageRoles ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">{isIt ? 'Richiesto permesso roles:manage.' : 'Requires roles:manage.'}</p>
            ) : !kms ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">{isIt ? 'Caricamento...' : 'Loading...'}</p>
            ) : (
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
                          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Location / KeyRing / CryptoKey</span>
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
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={testingKms}
                      onClick={() => void handleTestKms()}
                    >
                      {testingKms ? (isIt ? 'Verifica KMS...' : 'Testing KMS...') : isIt ? 'Testa Connessione KMS' : 'Test KMS Health'}
                    </Button>
                  </div>
                </form>

                {/* Key Ring History */}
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
                          <td className={`px-3 py-2 font-semibold ${k.active ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}>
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
            )
          )}

          {/* TAB 3: mTLS CERTIFICATES */}
          {tab === 'mtls' && (
            !canManageConnections ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">{isIt ? 'Richiesto permesso connections:manage.' : 'Requires connections:manage.'}</p>
            ) : (
              <div className="space-y-5">
                <form
                  onSubmit={(e) => void handleSaveMtls(e)}
                  className="space-y-3 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/50 dark:bg-[#1e2733]/50 p-4"
                >
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {isIt ? 'Carica o aggiorna certificato client (mTLS)' : 'Upload or Update Client Certificate (mTLS)'}
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{isIt ? 'Servizio' : 'Service'}</span>
                      <FormSelect
                        value={mtlsServiceKey}
                        onChange={(e) => setMtlsServiceKey(e.target.value as MtlsServiceKey)}
                      >
                        <option value="http_get">HTTP / REST</option>
                        <option value="postgres">PostgreSQL</option>
                        <option value="sql_query">{isIt ? 'Query SQL' : 'SQL Query'}</option>
                        <option value="sftp">SFTP</option>
                      </FormSelect>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{isIt ? 'Etichetta' : 'Label'}</span>
                      <FormInput
                        type="text"
                        value={mtlsLabel}
                        onChange={(e) => setMtlsLabel(e.target.value)}
                        placeholder={isIt ? 'Certificato client produzione' : 'Production Client Certificate'}
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        {isIt ? 'Certificato Client (PEM)' : 'Client Certificate (PEM)'}
                      </span>
                      <FormTextarea
                        rows={4}
                        required
                        value={mtlsCertPem}
                        onChange={(e) => setMtlsCertPem(e.target.value)}
                        placeholder="-----BEGIN CERTIFICATE-----"
                        className="font-mono text-[10px]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        {isIt ? 'Chiave Privata (PEM)' : 'Private Key (PEM)'}
                      </span>
                      <FormTextarea
                        rows={4}
                        required
                        value={mtlsKeyPem}
                        onChange={(e) => setMtlsKeyPem(e.target.value)}
                        placeholder="-----BEGIN PRIVATE KEY-----"
                        className="font-mono text-[10px]"
                      />
                    </label>
                    <label className="block space-y-1 sm:col-span-2">
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        {isIt ? 'Certificato CA (opzionale)' : 'CA Certificate (optional)'}
                      </span>
                      <FormTextarea
                        rows={2}
                        value={mtlsCaPem}
                        onChange={(e) => setMtlsCaPem(e.target.value)}
                        placeholder="-----BEGIN CERTIFICATE-----"
                        className="font-mono text-[10px]"
                      />
                    </label>
                  </div>
                  <Button type="submit" variant="primary" size="sm" loading={savingMtls}>
                    {savingMtls ? (isIt ? 'Validazione...' : 'Validating...') : isIt ? 'Salva certificato' : 'Save Certificate'}
                  </Button>
                </form>

                <div className="overflow-x-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2">{isIt ? 'Servizio' : 'Service'}</th>
                        <th className="px-3 py-2">{isIt ? 'Soggetto / Emittente' : 'Subject / Issuer'}</th>
                        <th className="px-3 py-2">{isIt ? 'Scadenza' : 'Expiry'}</th>
                        <th className="px-3 py-2">{isIt ? 'Impronta SHA-256' : 'SHA-256 Fingerprint'}</th>
                        <th className="px-3 py-2 text-right">{isIt ? 'Azioni' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] text-[11px]">
                      {mtlsCerts.map((c) => (
                        <tr key={c.serviceKey} className="hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]">
                          <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">{formatMtlsService(c.serviceKey)}</td>
                          <td className="px-3 py-2 font-mono text-slate-700 dark:text-slate-300">
                            <p className="truncate max-w-xs">{c.subject}</p>
                            <p className="truncate max-w-xs text-[10px] text-slate-400 dark:text-slate-500">{c.issuer}</p>
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums">
                            <span className={c.expired ? 'font-semibold text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}>
                              {c.expired ? (isIt ? 'SCADUTO' : 'EXPIRED') : `${c.daysUntilExpiry ?? '—'}${isIt ? 'g' : 'd'}`}
                            </span>
                            {c.validTo && (
                              <span className="ml-1.5 text-[10px] text-slate-400 dark:text-slate-500">
                                ({new Date(c.validTo).toLocaleDateString(dateFmt)})
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">{c.fingerprintSha256.slice(0, 23)}…</td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => void handleDeleteMtls(c.serviceKey)}
                              className="inline-flex items-center gap-1 rounded border border-red-200 dark:border-red-900/60 px-2 py-1 text-[10px] font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>{isIt ? 'Rimuovi' : 'Delete'}</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                      {mtlsCerts.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-3 py-6 text-center text-xs text-slate-400 dark:text-slate-500">
                            {isIt ? 'Nessun certificato client mTLS configurato.' : 'No mTLS client certificates configured.'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          )}

          {/* TAB 4: ASYNC WORKER QUEUE & DLQ */}
          {tab === 'queue' && queueConfig && (
            <div className="space-y-5">
              {queueMetrics && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <StatCard label={isIt ? 'Job Totali' : 'Total Jobs'} value={queueMetrics.total} />
                  <StatCard label={isIt ? 'In Coda' : 'Queued'} value={queueMetrics.queued} tone="accent" />
                  <StatCard label={isIt ? 'In Corso' : 'Running'} value={queueMetrics.running} tone="accent" />
                  <StatCard label={isIt ? 'Completati' : 'Completed'} value={queueMetrics.completed} tone="success" />
                  <StatCard label={isIt ? 'Errori (DLQ)' : 'Errors (DLQ)'} value={queueMetrics.dlq} tone={queueMetrics.dlq > 0 ? 'warning' : 'default'} />
                </div>
              )}

              <form onSubmit={(e) => void handleSaveQueue(e)} className="space-y-3 rounded-md border border-[#dde3ec] dark:border-[#293545] p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200 sm:col-span-3">
                    <input
                      type="checkbox"
                      disabled={!canManageConnections}
                      checked={queueConfig.enabled}
                      onChange={(e) => setQueueConfig({ ...queueConfig, enabled: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-blue-700"
                    />
                    <span>{isIt ? 'Abilita elaborazione distribuita via NATS JetStream' : 'Enable distributed processing via NATS JetStream'}</span>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">URL NATS</span>
                    <FormInput
                      type="text"
                      disabled={!canManageConnections}
                      value={queueConfig.natsUrl}
                      onChange={(e) => setQueueConfig({ ...queueConfig, natsUrl: e.target.value })}
                      className="font-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{isIt ? 'Soglia Offload (MB)' : 'Offload Threshold (MB)'}</span>
                    <FormInput
                      type="number"
                      min={1}
                      disabled={!canManageConnections}
                      value={queueConfig.offloadThresholdMb}
                      onChange={(e) => setQueueConfig({ ...queueConfig, offloadThresholdMb: Number(e.target.value) })}
                      className="font-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{isIt ? 'Tentativi massimi' : 'Max Retries'}</span>
                    <FormInput
                      type="number"
                      min={1}
                      max={10}
                      disabled={!canManageConnections}
                      value={queueConfig.maxRetries}
                      onChange={(e) => setQueueConfig({ ...queueConfig, maxRetries: Number(e.target.value) })}
                      className="font-mono"
                    />
                  </label>
                </div>

                {natsHealth && (
                  <div
                    className={`rounded-md border px-3 py-2 font-mono text-xs ${
                      natsHealth.ok
                        ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-300'
                        : 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {natsHealth.ok ? 'ONLINE' : isIt ? 'NON RAGGIUNGIBILE' : 'OFFLINE'} ({natsHealth.latencyMs}ms) · {natsHealth.message}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {canManageConnections && (
                    <Button type="submit" variant="primary" size="xs" loading={savingQueue}>
                      {savingQueue ? (isIt ? 'Salvataggio...' : 'Saving...') : isIt ? 'Salva configurazione' : 'Save Config'}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    loading={testingNats}
                    onClick={() => void handleTestNats()}
                  >
                    {testingNats ? (isIt ? 'Verifica in corso...' : 'Testing...') : isIt ? 'Testa connessione NATS' : 'Test NATS Connection'}
                  </Button>
                </div>
              </form>

              <div className="overflow-x-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2">{isIt ? 'Job / Sorgente' : 'Job / Source'}</th>
                      <th className="px-3 py-2">{isIt ? 'Canale' : 'Subject'}</th>
                      <th className="px-3 py-2 text-right">{isIt ? 'Dimensione' : 'Size'}</th>
                      <th className="px-3 py-2">{isIt ? 'Stato / Tentativi' : 'Status / Attempts'}</th>
                      <th className="px-3 py-2">{isIt ? 'Errore' : 'Error'}</th>
                      <th className="px-3 py-2 text-right">{isIt ? 'Azioni' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] text-[11px]">
                    {queueJobs.map((j) => (
                      <tr key={j.jobId} className="hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]">
                        <td className="px-3 py-2">
                          <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">{j.sourceId}</p>
                          <p className="font-mono text-[10px] text-slate-400 dark:text-slate-500">{j.jobId.slice(0, 12)}</p>
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">{j.subject}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {formatBytes(j.payloadBytes, locale)}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`font-semibold ${
                              j.status === 'COMPLETED'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : j.status === 'DLQ'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-blue-700 dark:text-blue-400'
                            }`}
                          >
                            {formatQueueStatus(j.status)}
                          </span>
                          <span className="ml-1.5 font-mono text-[10px] text-slate-400 dark:text-slate-500">
                            ({j.attempts}/{j.maxAttempts})
                          </span>
                        </td>
                        <td className="px-3 py-2 max-w-xs truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {j.errorMessage ?? '—'}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {canRun && (j.status === 'DLQ' || j.status === 'QUEUED') && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="xs"
                              onClick={() => void handleReplayDlq(j.jobId)}
                            >
                              {isIt ? 'Riprova' : 'Replay'}
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {queueJobs.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-3 py-6 text-center text-xs text-slate-400 dark:text-slate-500">
                          {isIt ? 'Nessun job presente nella coda asincrona.' : 'No worker jobs recorded yet.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 5: VERIFIED ENCRYPTED BACKUPS */}
          {tab === 'backups' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/60 dark:bg-[#1e2733]/60 px-4 py-3">
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {isIt ? 'Backup cifrati con verifica del ripristino' : 'Encrypted Backups with Restore Verification'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {isIt
                      ? 'Ogni backup è compresso, cifrato con la chiave attiva, firmato con impronta SHA-256 e verificabile tramite ripristino di prova.'
                      : 'Each backup is compressed, encrypted with the active key, SHA-256 signed, and verifiable through a test restore.'}
                  </p>
                </div>
                {canManageRoles && (
                  <div className="flex items-center gap-2">
                    <FormSelect
                      value={backupTarget}
                      onChange={(e) => setBackupTarget(e.target.value as BackupTarget)}
                      className="!w-auto"
                    >
                      <option value="full">{isIt ? 'Backup completo' : 'Full Backup'}</option>
                      <option value="sqlite_console">{isIt ? 'Database console' : 'Console Database'}</option>
                      <option value="postgres">{isIt ? 'Database PostgreSQL' : 'PostgreSQL Database'}</option>
                      <option value="rustfs">{isIt ? 'Archivio S3' : 'S3 Storage'}</option>
                    </FormSelect>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      loading={runningBackup}
                      icon={<Archive className="h-3.5 w-3.5" />}
                      onClick={() => void handleRunBackup()}
                      className="whitespace-nowrap"
                    >
                      {runningBackup ? (isIt ? 'Creazione...' : 'Creating...') : isIt ? 'Esegui backup cifrato' : 'Run Encrypted Backup'}
                    </Button>
                  </div>
                )}
              </div>

              <div className="overflow-x-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2">{isIt ? 'Snapshot / Destinazione' : 'Snapshot / Target'}</th>
                      <th className="px-3 py-2 text-right">{isIt ? 'Dimensione / Chiave' : 'Size / Key'}</th>
                      <th className="px-3 py-2">{isIt ? 'Impronta SHA-256' : 'SHA-256'}</th>
                      <th className="px-3 py-2">{isIt ? 'Verifica Ripristino' : 'Restore Verification'}</th>
                      <th className="px-3 py-2 text-right">{isIt ? 'Azioni' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] text-[11px]">
                    {backups.map((b) => (
                      <tr key={b.id} className="hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]">
                        <td className="px-3 py-2">
                          <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">{b.id}</p>
                          <p className="text-[10px] text-slate-400 dark:text-slate-500">
                            {formatBackupTarget(b.target)} · {new Date(b.createdAt).toLocaleString(dateFmt)}
                          </p>
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {formatBytes(b.sizeBytes, locale)} · v{b.keyVersion}
                        </td>
                        <td className="px-3 py-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">{b.checksumSha256.slice(0, 16)}…</td>
                        <td className="px-3 py-2">
                          {b.restoreVerified ? (
                            <div>
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {isIt ? 'Verificato' : 'Verified'}
                              </span>
                              {b.restoreDetail && (
                                <p className="max-w-xs truncate text-[10px] text-slate-500 dark:text-slate-400">
                                  {b.restoreDetail}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400 dark:text-slate-500">{isIt ? 'Non verificato' : 'Not verified'}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {canManageRoles && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="xs"
                              loading={verifyingBackupId === b.id}
                              onClick={() => void handleVerifyRestore(b.id)}
                            >
                              {verifyingBackupId === b.id
                                ? isIt
                                  ? 'Verifica...'
                                  : 'Verifying...'
                                : isIt
                                  ? 'Verifica ripristino'
                                  : 'Verify Restore'}
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {backups.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-3 py-6 text-center text-xs text-slate-400 dark:text-slate-500">
                          {isIt ? 'Nessun backup cifrato disponibile.' : 'No encrypted backup snapshots yet.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </SectionCard>
    </div>
  );
}
