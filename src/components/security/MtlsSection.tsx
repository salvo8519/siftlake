import { Trash2 } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type { MtlsCertSummary, MtlsServiceKey } from '../../types/collector';
import { Button, FormInput, FormSelect, FormTextarea, useToast } from '../ui';
import type { SecuritySectionProps } from './OidcSection';

export function MtlsSection({ refreshSignal, onLoadingChange }: SecuritySectionProps) {
  const { authFetch, hasPermission } = useAuth();
  const { locale } = useI18n();
  const { pushToast } = useToast();
  const isIt = locale === 'it';
  const dateFmt = isIt ? 'it-IT' : 'en-US';
  const canManageConnections = hasPermission('connections:manage');

  const [mtlsCerts, setMtlsCerts] = useState<MtlsCertSummary[]>([]);
  const [mtlsServiceKey, setMtlsServiceKey] = useState<MtlsServiceKey>('http_get');
  const [mtlsLabel, setMtlsLabel] = useState('');
  const [mtlsCertPem, setMtlsCertPem] = useState('');
  const [mtlsKeyPem, setMtlsKeyPem] = useState('');
  const [mtlsCaPem, setMtlsCaPem] = useState('');
  const [savingMtls, setSavingMtls] = useState(false);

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

  const load = useCallback(async () => {
    if (!canManageConnections) return;
    onLoadingChange?.(true);
    try {
      const res = await authFetch('/api/admin/security/mtls');
      if (res.ok) {
        const b = (await res.json()) as { certificates: MtlsCertSummary[] };
        setMtlsCerts(b.certificates ?? []);
      }
    } finally {
      onLoadingChange?.(false);
    }
  }, [authFetch, canManageConnections, onLoadingChange]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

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
      pushToast(
        'success',
        isIt ? `Certificato mTLS salvato per ${mtlsServiceKey}.` : `mTLS certificate saved for ${mtlsServiceKey}.`,
      );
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

  if (!canManageConnections) {
    return (
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {isIt ? 'Richiesto permesso connections:manage.' : 'Requires connections:manage.'}
      </p>
    );
  }

  return (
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
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {isIt ? 'Servizio' : 'Service'}
            </span>
            <FormSelect value={mtlsServiceKey} onChange={(e) => setMtlsServiceKey(e.target.value as MtlsServiceKey)}>
              <option value="http_get">HTTP / REST</option>
              <option value="postgres">PostgreSQL</option>
              <option value="sql_query">{isIt ? 'Query SQL' : 'SQL Query'}</option>
              <option value="sftp">SFTP</option>
            </FormSelect>
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {isIt ? 'Etichetta' : 'Label'}
            </span>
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
                <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">
                  {formatMtlsService(c.serviceKey)}
                </td>
                <td className="px-3 py-2 font-mono text-slate-700 dark:text-slate-300">
                  <p className="truncate max-w-xs">{c.subject}</p>
                  <p className="truncate max-w-xs text-[10px] text-slate-400 dark:text-slate-500">{c.issuer}</p>
                </td>
                <td className="px-3 py-2 font-mono tabular-nums">
                  <span
                    className={
                      c.expired
                        ? 'font-semibold text-red-700 dark:text-red-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }
                  >
                    {c.expired ? (isIt ? 'SCADUTO' : 'EXPIRED') : `${c.daysUntilExpiry ?? '—'}${isIt ? 'g' : 'd'}`}
                  </span>
                  {c.validTo && (
                    <span className="ml-1.5 text-[10px] text-slate-400 dark:text-slate-500">
                      ({new Date(c.validTo).toLocaleDateString(dateFmt)})
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  {c.fingerprintSha256.slice(0, 23)}…
                </td>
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
  );
}
