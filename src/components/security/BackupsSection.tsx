import { Archive, CheckCircle2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type { BackupSnapshotRecord, BackupTarget } from '../../types/collector';
import { formatBytes } from '../../utils/formatters';
import { Button, FormSelect, useToast } from '../ui';
import type { SecuritySectionProps } from './OidcSection';

export function BackupsSection({ refreshSignal, onLoadingChange }: SecuritySectionProps) {
  const { authFetch, hasPermission } = useAuth();
  const { locale } = useI18n();
  const { pushToast } = useToast();
  const isIt = locale === 'it';
  const dateFmt = isIt ? 'it-IT' : 'en-US';
  const canManageRoles = hasPermission('roles:manage');

  const [backups, setBackups] = useState<BackupSnapshotRecord[]>([]);
  const [backupTarget, setBackupTarget] = useState<BackupTarget>('full');
  const [runningBackup, setRunningBackup] = useState(false);
  const [verifyingBackupId, setVerifyingBackupId] = useState<string | null>(null);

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

  const load = useCallback(async () => {
    onLoadingChange?.(true);
    try {
      const res = await authFetch('/api/admin/backups');
      if (res.ok) {
        const b = (await res.json()) as { snapshots: BackupSnapshotRecord[] };
        setBackups(b.snapshots ?? []);
      }
    } finally {
      onLoadingChange?.(false);
    }
  }, [authFetch, onLoadingChange]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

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

  return (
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
              data-testid="backups-create-btn"
              loading={runningBackup}
              icon={<Archive className="h-3.5 w-3.5" />}
              onClick={() => void handleRunBackup()}
              className="whitespace-nowrap"
            >
              {runningBackup
                ? isIt
                  ? 'Creazione...'
                  : 'Creating...'
                : isIt
                  ? 'Esegui backup cifrato'
                  : 'Run Encrypted Backup'}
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
                <td className="px-3 py-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  {b.checksumSha256.slice(0, 16)}…
                </td>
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
                    <span className="text-slate-400 dark:text-slate-500">
                      {isIt ? 'Non verificato' : 'Not verified'}
                    </span>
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
  );
}
