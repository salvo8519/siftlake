import { Pencil, Plus, Search, ShieldAlert, Trash2 } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import type { AuthUser, RoleRecord } from '../types/collector';
import { formatPermissionLabel } from '../utils/formatters';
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
  TablePagination,
  usePagination,
  useToast,
} from './ui';

interface UserFormState {
  fullName: string;
  username: string;
  email: string;
  roleCode: string;
  password: string;
  active: boolean;
}

const EMPTY_FORM: UserFormState = {
  fullName: '',
  username: '',
  email: '',
  roleCode: 'operator',
  password: '',
  active: true,
};

export function UsersView() {
  const { authFetch, user: currentUser, hasPermission, refreshSession } = useAuth();
  const { t, locale } = useI18n();
  const { pushToast } = useToast();

  const canManageUsers = hasPermission('users:manage');
  const isPlatformAdmin = hasPermission('roles:manage');

  const [users, setUsers] = useState<AuthUser[]>([]);
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [search, setSearch] = useState<string>('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');

  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [editingUser, setEditingUser] = useState<AuthUser | null>(null);
  const [form, setForm] = useState<UserFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<AuthUser | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  // Read-only Detail Inspector Drawer
  const [inspectingUser, setInspectingUser] = useState<AuthUser | null>(null);

  const loadData = useCallback(async () => {
    if (!canManageUsers) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [usersRes, rolesRes] = await Promise.all([authFetch('/api/admin/users'), authFetch('/api/admin/roles')]);
      const usersBody = await usersRes.json().catch(() => ({}));
      const rolesBody = await rolesRes.json().catch(() => ({}));
      if (!usersRes.ok) {
        throw new Error(usersBody.error ?? `HTTP ${usersRes.status}`);
      }
      setUsers(Array.isArray(usersBody.users) ? usersBody.users : []);
      if (rolesRes.ok && Array.isArray(rolesBody.roles)) {
        setRoles(rolesBody.roles);
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : locale === 'it' ? 'Errore caricamento utenti.' : 'Failed to load users.',
      );
    } finally {
      setLoading(false);
    }
  }, [authFetch, canManageUsers, locale, pushToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const assignableRoles = useMemo(() => {
    if (isPlatformAdmin) return roles;
    return roles.filter((r) => !r.permissions.includes('roles:manage'));
  }, [roles, isPlatformAdmin]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'ALL' && u.roleCode !== roleFilter) return false;
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.roleName.toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter]);

  const pagination = usePagination(filteredUsers, 10);

  const canModifyRow = (target: AuthUser): boolean => {
    if (!canManageUsers) return false;
    if (isPlatformAdmin) return true;
    return !target.permissions.includes('roles:manage');
  };

  const openCreateDrawer = () => {
    setEditingUser(null);
    const defaultRole =
      assignableRoles.find((r) => r.code === 'operator')?.code ?? assignableRoles[0]?.code ?? 'operator';
    setForm({ ...EMPTY_FORM, roleCode: defaultRole });
    setFormError(null);
    setDrawerOpen(true);
  };

  const openEditDrawer = (target: AuthUser) => {
    setEditingUser(target);
    setForm({
      fullName: target.fullName,
      username: target.username,
      email: target.email,
      roleCode: target.roleCode,
      password: '',
      active: target.active,
    });
    setFormError(null);
    setDrawerOpen(true);
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    setEditingUser(null);
    setFormError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!editingUser && form.password.length < 8) {
      setFormError(
        locale === 'it' ? 'La password deve contenere almeno 8 caratteri.' : 'Password must be at least 8 characters.',
      );
      return;
    }
    if (editingUser && form.password.length > 0 && form.password.length < 8) {
      setFormError(
        locale === 'it'
          ? 'La nuova password deve contenere almeno 8 caratteri.'
          : 'New password must be at least 8 characters.',
      );
      return;
    }

    setSaving(true);
    try {
      const url = editingUser ? `/api/admin/users/${editingUser.id}` : '/api/admin/users';
      const method = editingUser ? 'PUT' : 'POST';
      const payload: Record<string, unknown> = {
        fullName: form.fullName.trim(),
        username: form.username.trim(),
        email: form.email.trim(),
        roleCode: form.roleCode,
        active: form.active,
      };
      if (form.password.length > 0) {
        payload.password = form.password;
      }

      const res = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }

      closeDrawer();
      pushToast(
        'success',
        editingUser
          ? locale === 'it'
            ? `Utente "${form.username.trim()}" aggiornato.`
            : `User "${form.username.trim()}" updated.`
          : locale === 'it'
            ? `Utente "${form.username.trim()}" creato.`
            : `User "${form.username.trim()}" created.`,
      );
      await loadData();
      if (editingUser && currentUser && editingUser.id === currentUser.id) {
        await refreshSession();
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/admin/users/${deleteTarget.id}`, { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      pushToast(
        'success',
        locale === 'it' ? `Utente "${deleteTarget.username}" eliminato.` : `User "${deleteTarget.username}" deleted.`,
      );
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeleting(false);
    }
  };

  if (!canManageUsers) {
    return (
      <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/35 p-6">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" />
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t.usersView.heading}</h2>
            <p className="mt-1 text-xs text-amber-900 dark:text-amber-300">{t.usersView.noPermission}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={t.usersView.heading}
        subtitle={t.usersView.subtitle}
        actions={
          <Button variant="primary" size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={openCreateDrawer}>
            {t.usersView.newUserBtn}
          </Button>
        }
      />

      <SectionCard noPadding overflowHidden>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dde3ec] dark:border-[#293545] px-5 py-3">
          <div className="relative min-w-[220px] flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <FormInput
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                pagination.setPage(1);
              }}
              placeholder={t.usersView.searchPlaceholder}
              className="pl-9"
            />
          </div>

          <div className="flex items-center gap-3">
            <FormSelect
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                pagination.setPage(1);
              }}
              className="!w-auto font-medium"
            >
              <option value="ALL">{t.usersView.roleFilterAll}</option>
              {roles.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.name}
                </option>
              ))}
            </FormSelect>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {filteredUsers.length}
            </span>
          </div>
        </div>

        {loading ? (
          <div className="px-5 py-12 text-center text-xs text-slate-500 dark:text-slate-400">{t.usersView.loading}</div>
        ) : filteredUsers.length === 0 ? (
          <div className="px-5 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            {t.usersView.emptyList}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-2.5">{t.usersView.colUser}</th>
                  <th className="px-4 py-2.5">{t.usersView.colUsername}</th>
                  <th className="px-4 py-2.5">{t.usersView.colRole}</th>
                  <th className="px-4 py-2.5">{t.usersView.colStatus}</th>
                  <th className="px-4 py-2.5">{t.usersView.colCreated}</th>
                  <th className="px-5 py-2.5 text-right">{t.usersView.colActions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {pagination.pageItems.map((u) => {
                  const editable = canModifyRow(u);
                  const isSelf = currentUser?.id === u.id;
                  return (
                    <tr
                      key={u.id}
                      onClick={() => setInspectingUser(u)}
                      className="cursor-pointer hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors"
                    >
                      <td className="px-5 py-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {u.fullName}
                          {isSelf && (
                            <span className="ml-2 font-mono text-[10px] font-semibold text-blue-700 dark:text-blue-400">
                              ({locale === 'it' ? 'tu' : 'you'})
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{u.email}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">{u.username}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`text-xs font-medium ${
                            u.roleCode === 'platform_admin'
                              ? 'text-blue-700 dark:text-blue-400'
                              : u.roleCode === 'user_admin'
                                ? 'text-indigo-700 dark:text-indigo-400'
                                : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {u.roleName}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`font-mono text-[11px] font-semibold ${
                            u.active ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {u.active ? t.usersView.activeLabel : t.usersView.disabledLabel}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {u.createdAt
                          ? new Date(u.createdAt).toLocaleDateString(locale === 'it' ? 'it-IT' : 'en-US')
                          : '—'}
                      </td>
                      <td className="px-5 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <RowActionMenu
                          ariaLabel={`${t.common.actions} ${u.username}`}
                          items={[
                            {
                              id: 'edit',
                              label: t.usersView.editBtn,
                              icon: <Pencil className="h-3.5 w-3.5" />,
                              disabled: !editable,
                              onClick: () => openEditDrawer(u),
                            },
                            {
                              id: 'delete',
                              label: t.usersView.deleteBtn,
                              icon: <Trash2 className="h-3.5 w-3.5" />,
                              danger: true,
                              dividerBefore: true,
                              disabled: !editable || isSelf,
                              onClick: () => setDeleteTarget(u),
                            },
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <TablePagination
          page={pagination.page}
          pageSize={pagination.pageSize}
          totalItems={pagination.totalItems}
          totalPages={pagination.totalPages}
          onPageChange={pagination.setPage}
          onPageSizeChange={pagination.setPageSize}
        />
      </SectionCard>

      {/* Read-only User Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingUser)}
        onClose={() => setInspectingUser(null)}
        title={inspectingUser?.fullName ?? (locale === 'it' ? 'Dettaglio Utente' : 'User Details')}
        subtitle={inspectingUser ? `@${inspectingUser.username} · ${inspectingUser.roleName}` : undefined}
        footer={
          inspectingUser ? (
            <div className="flex items-center justify-end gap-2">
              <Button variant="secondary" onClick={() => setInspectingUser(null)}>
                {t.common.close}
              </Button>
              {canModifyRow(inspectingUser) && (
                <Button
                  variant="primary"
                  icon={<Pencil className="h-3.5 w-3.5" />}
                  onClick={() => {
                    const target = inspectingUser;
                    setInspectingUser(null);
                    openEditDrawer(target);
                  }}
                >
                  {t.usersView.editBtn}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {inspectingUser && (
          <div className="space-y-5">
            <DetailSection title={locale === 'it' ? 'Profilo & Accesso' : 'Profile & Access'}>
              <DetailGrid>
                <DetailField
                  label={locale === 'it' ? 'ID Utente' : 'User ID'}
                  value={inspectingUser.id}
                  mono
                  copyValue={inspectingUser.id}
                  fullWidth
                />
                <DetailField
                  label={t.usersView.colUsername}
                  value={inspectingUser.username}
                  mono
                  copyValue={inspectingUser.username}
                />
                <DetailField
                  label={t.usersView.colStatus}
                  value={
                    <DetailStatus
                      tone={inspectingUser.active ? 'emerald' : 'slate'}
                      label={inspectingUser.active ? t.usersView.activeLabel : t.usersView.disabledLabel}
                    />
                  }
                />
                <DetailField
                  label="Email"
                  value={inspectingUser.email}
                  mono
                  copyValue={inspectingUser.email}
                  fullWidth
                />
                <DetailField label={t.usersView.colRole} value={inspectingUser.roleName} />
                <DetailField
                  label={t.usersView.colCreated}
                  value={
                    inspectingUser.createdAt
                      ? new Date(inspectingUser.createdAt).toLocaleString(locale === 'it' ? 'it-IT' : 'en-US')
                      : undefined
                  }
                  mono
                />
              </DetailGrid>
            </DetailSection>

            <DetailSection
              title={`${locale === 'it' ? 'Permessi Effettivi' : 'Effective Permissions'} (${inspectingUser.permissions.length})`}
              noDivider
            >
              {inspectingUser.permissions.length === 0 ? (
                <p className="text-xs text-slate-400 dark:text-slate-500">—</p>
              ) : (
                <div className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] rounded-md border border-[#dde3ec] dark:border-[#293545]">
                  {inspectingUser.permissions.map((perm) => (
                    <div key={perm} className="px-3 py-2 text-xs text-slate-700 dark:text-slate-300">
                      {formatPermissionLabel(perm, locale)}
                    </div>
                  ))}
                </div>
              )}
            </DetailSection>
          </div>
        )}
      </RightDrawer>

      <RightDrawer
        open={drawerOpen}
        onClose={closeDrawer}
        title={editingUser ? t.usersView.drawerEditTitle : t.usersView.drawerCreateTitle}
        subtitle={editingUser ? t.usersView.drawerEditSubtitle : t.usersView.drawerCreateSubtitle}
        footer={
          <>
            <Button variant="secondary" size="md" onClick={closeDrawer}>
              {t.usersView.cancelBtn}
            </Button>
            <Button type="submit" form="user-drawer-form" variant="primary" size="md" loading={saving}>
              {saving ? t.usersView.creatingBtn : t.usersView.saveBtn}
            </Button>
          </>
        }
      >
        <form id="user-drawer-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300">
              {formError}
            </div>
          )}

          <div>
            <label htmlFor="u-fullname" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t.usersView.fullNameLabel}
            </label>
            <FormInput
              id="u-fullname"
              type="text"
              required
              value={form.fullName}
              onChange={(e) => setForm((prev) => ({ ...prev, fullName: e.target.value }))}
              placeholder="Laura Bianchi"
              className="mt-1 py-2"
            />
          </div>

          <div>
            <label htmlFor="u-username" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t.usersView.usernameLabel}
            </label>
            <FormInput
              id="u-username"
              type="text"
              required
              value={form.username}
              onChange={(e) => setForm((prev) => ({ ...prev, username: e.target.value }))}
              placeholder="laura.bianchi"
              className="mt-1 py-2 font-mono"
            />
          </div>

          <div>
            <label htmlFor="u-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t.usersView.emailLabel}
            </label>
            <FormInput
              id="u-email"
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
              placeholder="laura.bianchi@organizzazione.it"
              className="mt-1 py-2 font-mono"
            />
          </div>

          <div>
            <label htmlFor="u-role" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t.usersView.roleLabel}
            </label>
            <FormSelect
              id="u-role"
              value={form.roleCode}
              onChange={(e) => setForm((prev) => ({ ...prev, roleCode: e.target.value }))}
              className="mt-1 py-2"
            >
              {assignableRoles.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.name}
                </option>
              ))}
            </FormSelect>
          </div>

          <div>
            <label htmlFor="u-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {editingUser ? t.usersView.passwordOptionalHint : t.usersView.passwordLabel}
            </label>
            <FormInput
              id="u-password"
              type="password"
              required={!editingUser}
              minLength={editingUser ? 0 : 8}
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => setForm((prev) => ({ ...prev, password: e.target.value }))}
              className="mt-1 py-2 font-mono"
            />
          </div>

          <label className="flex items-center gap-2.5 rounded-lg border border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/60 dark:bg-[#1e2733]/60 px-3.5 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm((prev) => ({ ...prev, active: e.target.checked }))}
              className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0f141a] text-blue-700 dark:text-blue-500 focus:ring-blue-600"
            />
            <span>{t.usersView.activeCheckbox}</span>
          </label>
        </form>
      </RightDrawer>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={t.usersView.deleteConfirmTitle}
        description={
          deleteTarget
            ? `${deleteTarget.fullName} (${deleteTarget.username}) — ${t.usersView.deleteConfirmDesc}`
            : t.usersView.deleteConfirmDesc
        }
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
        tone="danger"
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
