import { useCallback, useEffect, useState } from 'react';
import { Download, Eye, RefreshCw, Search, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import { AuditChainVerification, AuditLogRecord, PaginatedAuditResponse } from '../types/collector';
import { formatAuditAction } from '../utils/formatters';
import {
  Button,
  DetailCodeBlock,
  DetailField,
  DetailGrid,
  DetailSection,
  FormInput,
  FormSelect,
  PageHeader,
  RightDrawer,
  RowActionMenu,
  SectionCard,
  TablePagination,
  useToast,
} from './ui';

export function AuditLogsView({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const { authFetch, hasPermission } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();
  const dateFmt = locale === 'it' ? 'it-IT' : 'en-US';

  const canRead = hasPermission('roles:manage') || hasPermission('users:manage');
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [actionTypes, setActionTypes] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [inspecting, setInspecting] = useState<AuditLogRecord | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verification, setVerification] = useState<AuditChainVerification | null>(null);
  const [exportingFormat, setExportingFormat] = useState<'csv' | 'json' | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, actionFilter]);

  const loadLogs = useCallback(async () => {
    if (!canRead) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (actionFilter !== 'ALL') params.set('action', actionFilter);

      const res = await authFetch(`/api/audit-logs?${params.toString()}`);
      if (res.ok) {
        const body = (await res.json()) as PaginatedAuditResponse;
        setLogs(body.logs ?? []);
        setTotal(body.total ?? 0);
        setActionTypes(body.actions ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch, canRead, page, pageSize, debouncedSearch, actionFilter]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs, refreshSignal]);

  const handleVerifyChain = async () => {
    setVerifying(true);
    try {
      const res = await authFetch('/api/audit-logs/verify');
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      const result = body as AuditChainVerification;
      setVerification(result);
      pushToast(
        result.valid ? 'success' : 'error',
        result.valid
          ? `${t.audit.chainValidLabel} (${result.checkedCount})`
          : `${t.audit.chainBrokenLabel} #${result.brokenAtId}`,
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    setExportingFormat(format);
    try {
      const params = new URLSearchParams({ format });
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (actionFilter !== 'ALL') params.set('action', actionFilter);
      const res = await authFetch(`/api/audit-logs/export?${params.toString()}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `audit-logs-${new Date().toISOString().slice(0, 10)}.${format}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExportingFormat(null);
    }
  };

  if (!canRead) {
    return (
      <div className="rounded-lg border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] p-8 text-center text-xs text-slate-600 dark:text-slate-300">
        {t.audit.noPermission}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t.audit.heading}
        subtitle={t.audit.subtitle}
        actions={
          <>
            <Button
              variant="primary"
              size="sm"
              loading={verifying}
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
              onClick={() => void handleVerifyChain()}
            >
              {verifying ? t.audit.verifyingChainBtn : t.audit.verifyChainBtn}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={exportingFormat !== null}
              icon={<Download className="h-3.5 w-3.5" />}
              onClick={() => void handleExport('csv')}
            >
              {t.common.exportCsv}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={exportingFormat !== null}
              icon={<Download className="h-3.5 w-3.5" />}
              onClick={() => void handleExport('json')}
            >
              {t.common.exportJson}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={loading}
              icon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
              onClick={() => void loadLogs()}
            >
              {t.common.refresh}
            </Button>
          </>
        }
      />

      {verification && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-xs ${
            verification.valid
              ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-900 dark:text-emerald-200'
              : 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200'
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {verification.valid ? (
              <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            ) : (
              <ShieldAlert className="h-4 w-4 text-red-700 dark:text-red-400" />
            )}
            <span>
              {verification.valid
                ? `${t.audit.chainValidLabel} · ${verification.checkedCount} record`
                : `${t.audit.chainBrokenLabel} #${verification.brokenAtId}`}
            </span>
          </div>
          {verification.latestHash && (
            <span className="font-mono text-[11px] opacity-80">
              HEAD: {verification.latestHash.slice(0, 16)}…
            </span>
          )}
        </div>
      )}

      <SectionCard noPadding overflowHidden>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#dde3ec] dark:border-[#293545] px-4 py-3">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
            <FormInput
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t.audit.searchPlaceholder}
              className="pl-8"
            />
          </div>

          <FormSelect
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="!w-auto"
          >
            <option value="ALL">{t.audit.actionFilterAll}</option>
            {actionTypes.map((act) => (
              <option key={act} value={act}>
                {formatAuditAction(act, locale)}
              </option>
            ))}
          </FormSelect>
        </div>

        {loading && logs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-2.5">{t.audit.colTime}</th>
                  <th className="px-4 py-2.5">{t.audit.colActor}</th>
                  <th className="px-4 py-2.5">{t.audit.colAction}</th>
                  <th className="px-4 py-2.5">{t.audit.colResource}</th>
                  <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {logs.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setInspecting(row)}
                    className="cursor-pointer hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors"
                  >
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {new Date(row.createdAt).toLocaleString(dateFmt)}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="font-medium text-slate-900 dark:text-slate-100">{row.actorUsername}</span>
                      <span className="ml-1.5 font-mono text-[10px] text-slate-400 dark:text-slate-500">
                        · {row.actorRole}
                      </span>
                    </td>
                    <td className="px-4 py-2.5" title={row.action}>
                      <span className="font-medium text-blue-700 dark:text-blue-400">
                        {formatAuditAction(row.action, locale)}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {row.resourceType} · {row.resourceId}
                    </td>
                    <td className="px-4 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                      <RowActionMenu
                        ariaLabel={`${t.common.actions} #${row.id}`}
                        items={[
                          {
                            id: 'inspect',
                            label: t.audit.inspectDetail,
                            icon: <Eye className="h-3.5 w-3.5" />,
                            onClick: () => setInspecting(row),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
                {logs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                      {t.audit.emptyList}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <TablePagination
          totalItems={total}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      </SectionCard>

      <RightDrawer
        open={Boolean(inspecting)}
        onClose={() => setInspecting(null)}
        title={inspecting ? `${t.audit.drawerTitle} #${inspecting.id}` : t.audit.drawerTitle}
        subtitle={
          inspecting
            ? `${formatAuditAction(inspecting.action, locale)} · ${inspecting.actorUsername}`
            : undefined
        }
        footer={
          inspecting ? (
            <div className="flex items-center justify-end">
              <Button variant="secondary" onClick={() => setInspecting(null)}>
                {t.common.close}
              </Button>
            </div>
          ) : undefined
        }
      >
        {inspecting && (
          <div className="space-y-5">
            <DetailSection title={locale === 'it' ? 'Evento & Operatore' : 'Event & Actor'}>
              <DetailGrid>
                <DetailField
                  label={t.audit.colTime}
                  value={new Date(inspecting.createdAt).toLocaleString(dateFmt)}
                  mono
                />
                <DetailField
                  label={t.audit.colActor}
                  value={`${inspecting.actorUsername} (${inspecting.actorRole})`}
                />
                <DetailField
                  label={t.audit.colAction}
                  value={formatAuditAction(inspecting.action, locale)}
                />
                <DetailField
                  label={locale === 'it' ? 'Codice Evento' : 'Event Code'}
                  value={inspecting.action}
                  mono
                  copyValue={inspecting.action}
                />
                <DetailField
                  label={t.audit.colResource}
                  value={`${inspecting.resourceType} / ${inspecting.resourceId}`}
                  mono
                  copyValue={inspecting.resourceId}
                  fullWidth
                />
              </DetailGrid>
            </DetailSection>

            {(inspecting.entryHash || inspecting.prevHash) && (
              <DetailSection title={locale === 'it' ? 'Catena Crittografica' : 'Integrity Chain'}>
                <DetailGrid>
                  <DetailField
                    label={t.audit.hashLabel}
                    value={inspecting.entryHash ?? '—'}
                    mono
                    copyValue={inspecting.entryHash ?? undefined}
                    fullWidth
                  />
                  <DetailField
                    label={locale === 'it' ? 'Hash Precedente' : 'Previous Hash'}
                    value={
                      inspecting.prevHash ??
                      (locale === 'it' ? 'Origine (GENESIS)' : 'Origin (GENESIS)')
                    }
                    mono
                    copyValue={inspecting.prevHash ?? undefined}
                    fullWidth
                  />
                </DetailGrid>
              </DetailSection>
            )}

            <DetailSection title={t.audit.colDetail} noDivider>
              <DetailCodeBlock
                content={JSON.stringify(inspecting.detail, null, 2)}
                label={t.audit.colDetail}
              />
            </DetailSection>
          </div>
        )}
      </RightDrawer>
    </div>
  );
}

