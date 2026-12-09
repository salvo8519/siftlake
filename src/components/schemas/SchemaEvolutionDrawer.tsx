import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type {
  DatasetSchemaRecord,
  SchemaBackfillResult,
  SchemaDiffResult,
  SchemaVersionSnapshot,
} from '../../types/collector';
import { formatDriftPolicyShort } from '../../utils/formatters';
import { Button, FormSelect, FormTextarea, RightDrawer, useToast } from '../ui';

interface SchemaEvolutionDrawerProps {
  schema: DatasetSchemaRecord | null;
  canManage: boolean;
  onClose: () => void;
  onBackfillComplete: () => void;
}

export function SchemaEvolutionDrawer({ schema, canManage, onClose, onBackfillComplete }: SchemaEvolutionDrawerProps) {
  const { authFetch } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();

  const [versions, setVersions] = useState<SchemaVersionSnapshot[]>([]);
  const [fromVer, setFromVer] = useState<number>(1);
  const [toVer, setToVer] = useState<number>(1);
  const [diffResult, setDiffResult] = useState<SchemaDiffResult | null>(null);
  const [backfillDefaultsJson, setBackfillDefaultsJson] = useState<string>('{}');
  const [quarantineIncompat, setQuarantineIncompat] = useState<boolean>(false);
  const [backfillResult, setBackfillResult] = useState<SchemaBackfillResult | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [runningBackfill, setRunningBackfill] = useState<boolean>(false);

  useEffect(() => {
    if (!schema) return;
    let active = true;
    setVersions([]);
    setDiffResult(null);
    setBackfillResult(null);
    setBackfillDefaultsJson('{}');
    setLoading(true);
    void (async () => {
      try {
        const res = await authFetch(`/api/schemas/${encodeURIComponent(schema.id)}/versions`);
        if (!active || !res.ok) return;
        const b = (await res.json()) as { versions: SchemaVersionSnapshot[] };
        const list = b.versions ?? [];
        setVersions(list);
        if (list.length >= 2) {
          const newest = list[0].version;
          const prev = list[1].version;
          setFromVer(prev);
          setToVer(newest);
          const diffRes = await authFetch(`/api/schemas/${encodeURIComponent(schema.id)}/diff`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fromVersion: prev, toVersion: newest }),
          });
          if (active && diffRes.ok) {
            const db = (await diffRes.json()) as { diff: SchemaDiffResult };
            setDiffResult(db.diff);
          }
        } else if (list.length === 1) {
          setFromVer(list[0].version);
          setToVer(list[0].version);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [schema, authFetch]);

  const handleCompareVersions = async () => {
    if (!schema) return;
    const res = await authFetch(`/api/schemas/${encodeURIComponent(schema.id)}/diff`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromVersion: fromVer, toVersion: toVer }),
    });
    const b = await res.json().catch(() => ({}));
    if (res.ok && b.diff) {
      setDiffResult(b.diff as SchemaDiffResult);
    } else {
      pushToast('error', b.error ?? (locale === 'it' ? 'Confronto versioni non riuscito.' : 'Version diff failed.'));
    }
  };

  const handleRunBackfill = async (dryRun: boolean) => {
    if (!schema) return;
    let defaultsObj: Record<string, unknown> = {};
    try {
      defaultsObj = JSON.parse(backfillDefaultsJson || '{}') as Record<string, unknown>;
    } catch {
      pushToast('error', locale === 'it' ? 'JSON valori default non valido.' : 'Invalid defaults JSON.');
      return;
    }
    setRunningBackfill(true);
    try {
      const res = await authFetch(`/api/schemas/${encodeURIComponent(schema.id)}/backfill`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dryRun,
          defaultValues: defaultsObj,
          quarantineIncompatible: quarantineIncompat,
        }),
      });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', b.error ?? `HTTP ${res.status}`);
        return;
      }
      setBackfillResult(b.backfill as SchemaBackfillResult);
      pushToast(
        'success',
        dryRun
          ? locale === 'it'
            ? `Simulazione completata: ${b.backfill.compatibleCount}/${b.backfill.totalRecords} record compatibili.`
            : `Simulation completed: ${b.backfill.compatibleCount}/${b.backfill.totalRecords} compatible records.`
          : locale === 'it'
            ? `Backfill eseguito: ${b.backfill.updatedCount} aggiornati, ${b.backfill.quarantinedCount} in quarantena.`
            : `Backfill completed: ${b.backfill.updatedCount} updated, ${b.backfill.quarantinedCount} quarantined.`,
      );
      if (!dryRun) onBackfillComplete();
    } finally {
      setRunningBackfill(false);
    }
  };

  return (
    <RightDrawer
      open={Boolean(schema)}
      onClose={onClose}
      title={
        schema
          ? `${locale === 'it' ? 'Evoluzione Schema & Backfill' : 'Schema Evolution & Backfill'} · ${schema.id}`
          : 'Schema Evolution'
      }
      subtitle={
        locale === 'it'
          ? 'Confronta versioni immutabili (v1 → vN), verifica breaking changes e rilancia backfill controllato.'
          : 'Compare immutable schema versions, detect breaking changes, and execute dry-run or live backfill.'
      }
      widthClass="max-w-3xl"
    >
      {loading ? (
        <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
      ) : (
        <div className="space-y-5">
          <div className="space-y-3 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa] dark:bg-[#0f141a]/70 p-3.5">
            <div className="flex flex-wrap items-end gap-2">
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  {locale === 'it' ? 'Da Versione' : 'From Version'}
                </span>
                <FormSelect
                  value={fromVer}
                  onChange={(e) => setFromVer(Number(e.target.value))}
                  className="!w-auto font-mono"
                >
                  {versions.map((v) => (
                    <option key={v.version} value={v.version}>
                      v{v.version} ({v.fields.length} {locale === 'it' ? 'campi' : 'fields'})
                    </option>
                  ))}
                </FormSelect>
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  {locale === 'it' ? 'A Versione' : 'To Version'}
                </span>
                <FormSelect
                  value={toVer}
                  onChange={(e) => setToVer(Number(e.target.value))}
                  className="!w-auto font-mono"
                >
                  {versions.map((v) => (
                    <option key={v.version} value={v.version}>
                      v{v.version} ({v.fields.length} {locale === 'it' ? 'campi' : 'fields'})
                    </option>
                  ))}
                </FormSelect>
              </label>
              <Button variant="primary" size="sm" onClick={() => void handleCompareVersions()}>
                {locale === 'it' ? 'Confronta versioni' : 'Compare Versions'}
              </Button>
            </div>

            {diffResult && (
              <div className="space-y-2 border-t border-[#dde3ec] dark:border-[#293545] pt-3">
                <p className="text-xs text-slate-700 dark:text-slate-300">
                  <span
                    className={
                      diffResult.breaking
                        ? 'font-semibold text-red-700 dark:text-red-400'
                        : 'font-semibold text-emerald-700 dark:text-emerald-400'
                    }
                  >
                    {diffResult.breaking
                      ? locale === 'it'
                        ? 'MODIFICA INCOMPATIBILE'
                        : 'BREAKING CHANGE'
                      : locale === 'it'
                        ? 'COMPATIBILE'
                        : 'COMPATIBLE'}
                  </span>{' '}
                  · {diffResult.summary}
                </p>
                {diffResult.fieldDiffs.length > 0 && (
                  <div className="divide-y divide-[#dde3ec] dark:divide-[#293545] rounded border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26]">
                    {diffResult.fieldDiffs.map((fd) => (
                      <div
                        key={fd.field}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 font-mono text-[11px]"
                      >
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {fd.change.toUpperCase()} {fd.field}
                        </span>
                        <span
                          className={
                            fd.breaking ? 'text-red-700 dark:text-red-400' : 'text-slate-600 dark:text-slate-300'
                          }
                        >
                          {fd.details.join(' · ')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="space-y-3 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] p-3.5">
            <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {locale === 'it'
                ? 'Aggiornamento Storico verso Versione Corrente'
                : 'Controlled Backfill to Current Version'}
            </h4>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                {locale === 'it' ? 'Valori predefiniti per nuovi campi (JSON)' : 'Default values for new fields (JSON)'}
              </span>
              <FormTextarea
                rows={2}
                value={backfillDefaultsJson}
                onChange={(e) => setBackfillDefaultsJson(e.target.value)}
                className="font-mono"
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={quarantineIncompat}
                onChange={(e) => setQuarantineIncompat(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 dark:border-[#293545] text-blue-700"
              />
              <span>
                {locale === 'it'
                  ? 'Invia in quarantena i record storici incompatibili durante il backfill'
                  : 'Quarantine incompatible historical records during live backfill'}
              </span>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" loading={runningBackfill} onClick={() => void handleRunBackfill(true)}>
                {locale === 'it' ? 'Simula Backfill' : 'Simulate Backfill'}
              </Button>
              {canManage && (
                <Button variant="primary" loading={runningBackfill} onClick={() => void handleRunBackfill(false)}>
                  {locale === 'it' ? 'Esegui Backfill' : 'Execute Backfill'}
                </Button>
              )}
            </div>

            {backfillResult && (
              <div className="rounded border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa] dark:bg-[#0f141a] p-3 text-xs space-y-1">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  {backfillResult.dryRun
                    ? locale === 'it'
                      ? 'SIMULAZIONE'
                      : 'SIMULATION'
                    : locale === 'it'
                      ? 'ESEGUITO'
                      : 'EXECUTED'}{' '}
                  → v{backfillResult.targetVersion} · {locale === 'it' ? 'totali' : 'total'}{' '}
                  {backfillResult.totalRecords} · {locale === 'it' ? 'compatibili' : 'compatible'}{' '}
                  {backfillResult.compatibleCount} · {locale === 'it' ? 'incompatibili' : 'incompatible'}{' '}
                  {backfillResult.incompatibleCount} · {locale === 'it' ? 'aggiornati' : 'updated'}{' '}
                  {backfillResult.updatedCount} · {locale === 'it' ? 'in quarantena' : 'quarantined'}{' '}
                  {backfillResult.quarantinedCount}
                </p>
              </div>
            )}
          </div>

          <div className="overflow-x-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733] text-[10px] font-semibold uppercase text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2">{locale === 'it' ? 'Versione' : 'Version'}</th>
                  <th className="px-3 py-2">{locale === 'it' ? 'Campi / Extra' : 'Fields / Extra'}</th>
                  <th className="px-3 py-2">{locale === 'it' ? 'Riepilogo' : 'Summary'}</th>
                  <th className="px-3 py-2">{locale === 'it' ? 'Autore' : 'Author'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] text-[11px]">
                {versions.map((v) => (
                  <tr key={v.version}>
                    <td className="px-3 py-2 font-mono font-semibold text-slate-900 dark:text-slate-100">
                      v{v.version}
                    </td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                      {v.fields.length} · {formatDriftPolicyShort(v.driftPolicy, locale)}
                    </td>
                    <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{v.changeSummary}</td>
                    <td className="px-3 py-2 font-mono text-slate-500 dark:text-slate-400">{v.createdBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </RightDrawer>
  );
}
