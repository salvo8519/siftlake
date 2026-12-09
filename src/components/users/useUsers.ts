import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type { AuthUser, RoleRecord } from '../../types/collector';
import { usePagination, useToast } from '../ui';
import { EMPTY_FORM, type UserFormState } from './shared';

export function useUsers() {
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

  return {
    authFetch,
    currentUser,
    hasPermission,
    refreshSession,
    t,
    locale,
    pushToast,
    canManageUsers,
    isPlatformAdmin,
    users,
    setUsers,
    roles,
    setRoles,
    loading,
    setLoading,
    search,
    setSearch,
    roleFilter,
    setRoleFilter,
    drawerOpen,
    setDrawerOpen,
    editingUser,
    setEditingUser,
    form,
    setForm,
    saving,
    setSaving,
    formError,
    setFormError,
    deleteTarget,
    setDeleteTarget,
    deleting,
    setDeleting,
    inspectingUser,
    setInspectingUser,
    loadData,
    assignableRoles,
    filteredUsers,
    pagination,
    canModifyRow,
    openCreateDrawer,
    openEditDrawer,
    closeDrawer,
    handleSubmit,
    handleConfirmDelete,
  };
}

export type UseUsersModel = ReturnType<typeof useUsers>;

/** View model after the render guard: canManageUsers are loaded. */
export type UseUsersReadyModel = Omit<UseUsersModel, 'canManageUsers'> & {
  canManageUsers: NonNullable<UseUsersModel['canManageUsers']>;
};
