import { LogOut, RefreshCw, ShieldOff } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import type { UserSessionRecord } from '../types/collector';
import { formatRoleLabel } from '../utils/formatters';
import { Button, RightDrawer, RowActionMenu, SectionCard, TablePagination, usePagination, useToast } from './ui';

interface SessionsDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function SessionsDrawer({ open, onClose }: SessionsDrawerProps) {
  const { authFetch, hasPermission } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();
  const canViewAll = hasPermission('users:manage');
  const dateFmt = locale === 'it' ? 'it-IT' : 'en-US';

  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [sessions, setSessions] = useState<UserSessionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyJti, setBusyJti] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);

  const pag = usePagination(sessions, 10);

  const loadSessions = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    try {
      const qs = canViewAll && scope === 'all' ? '?scope=all' : '?scope=mine';
      const res = await authFetch(`/api/auth/sessions${qs}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      setSessions(Array.isArray(body.sessions) ? body.sessions : []);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to load sessions.');
    } finally {
      setLoading(false);
    }
  }, [authFetch, canViewAll, open, pushToast, scope]);

  useEffect(() => {
    if (open) {
      void loadSessions();
    }
  }, [open, loadSessions]);

  const handleRevokeSession = async (session: UserSessionRecord) => {
    if (session.isCurrent) return;
    setBusyJti(session.jti);
    try {
      const res = await authFetch(`/api/auth/sessions/${encodeURIComponent(session.jti)}`, {
        method: 'DELETE',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      pushToast(
        'success',
        locale === 'it' ? `Sessione di ${session.username} revocata.` : `Session for ${session.username} revoked.`,
      );
      await loadSessions();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to revoke session.');
    } finally {
      setBusyJti(null);
    }
  };

  const handleRevokeOthers = async () => {
    setRevokingOthers(true);
    try {
      const res = await authFetch('/api/auth/sessions/revoke-others', { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      const revokedCount = Number(body.revokedCount ?? 0);
      pushToast(
        'success',
        locale === 'it' ? `${revokedCount} altre sessioni revocate.` : `${revokedCount} other session(s) revoked.`,
      );
      await loadSessions();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to revoke sessions.');
    } finally {
      setRevokingOthers(false);
    }
  };

  const otherActiveCount = sessions.filter((s) => !s.isCurrent && !s.revoked).length;

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={t.sessions.drawerTitle}
      subtitle={t.sessions.drawerSubtitle}
      widthClass="max-w-2xl"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <Button
            type="button"
            variant="danger"
            size="sm"
            loading={revokingOthers}
            disabled={otherActiveCount === 0}
            icon={<ShieldOff className="h-3.5 w-3.5" />}
            onClick={() => void handleRevokeOthers()}
          >
            {t.sessions.revokeOthersBtn}
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            {t.common.close}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {canViewAll ? (
            <div className="inline-flex rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6] dark:bg-[#1e2733] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setScope('mine')}
                className={`rounded px-2.5 py-1 font-medium transition-colors ${
                  scope === 'mine'
                    ? 'bg-white dark:bg-[#161d26] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {t.sessions.scopeMine}
              </button>
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`rounded px-2.5 py-1 font-medium transition-colors ${
                  scope === 'all'
                    ? 'bg-white dark:bg-[#161d26] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {t.sessions.scopeAll}
              </button>
            </div>
          ) : (
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{t.sessions.scopeMine}</span>
          )}

          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={loading}
            icon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
            onClick={() => void loadSessions()}
          >
            {t.common.refresh}
          </Button>
        </div>

        <SectionCard noPadding>
          {loading && sessions.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">{t.common.loading}</div>
          ) : sessions.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400 dark:text-slate-500">{t.sessions.emptyList}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <th className="px-4 py-2.5">{t.sessions.colUser}</th>
                    <th className="px-3 py-2.5">{t.sessions.colIp}</th>
                    <th className="px-3 py-2.5">{t.sessions.colLastSeen}</th>
                    <th className="px-3 py-2.5">{t.sessions.colStatus}</th>
                    <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                  {pag.pageItems.map((s) => (
                    <tr key={s.jti} className="hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{s.username}</div>
                        <div className="text-[11px] text-slate-400 dark:text-slate-500">
                          {formatRoleLabel(s.roleCode, locale)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-mono text-[11px] text-slate-800 dark:text-slate-200">
                          {s.ipAddress || '—'}
                        </div>
                        <div
                          className="max-w-[180px] truncate text-[10px] text-slate-400 dark:text-slate-500"
                          title={s.userAgent}
                        >
                          {s.userAgent || '—'}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                        {new Date(s.lastSeenAt).toLocaleString(dateFmt)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] font-semibold">
                        {s.isCurrent ? (
                          <span className="text-blue-700 dark:text-blue-400">{t.sessions.currentLabel}</span>
                        ) : s.revoked ? (
                          <span className="text-slate-400 dark:text-slate-500">{t.apiView.revokedLabel}</span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400">{t.common.active}</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <RowActionMenu
                          ariaLabel={`${t.common.actions} ${s.username}`}
                          items={[
                            {
                              id: 'revoke',
                              label: t.sessions.revokeAction,
                              icon: <LogOut className="h-3.5 w-3.5" />,
                              danger: true,
                              disabled: Boolean(s.isCurrent) || s.revoked || busyJti === s.jti,
                              onClick: () => void handleRevokeSession(s),
                            },
                          ]}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <TablePagination
            page={pag.page}
            pageSize={pag.pageSize}
            totalItems={pag.totalItems}
            totalPages={pag.totalPages}
            onPageChange={pag.setPage}
            onPageSizeChange={pag.setPageSize}
          />
        </SectionCard>
      </div>
    </RightDrawer>
  );
}
