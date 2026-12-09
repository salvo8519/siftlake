import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type { PermissionCode, RoleRecord } from '../../types/collector';
import { usePagination, useToast } from '../ui';
import {
  ALL_PERMISSIONS,
  EMPTY_ROLE_FORM,
  isLockedSystemPermission,
  type PermissionMeta,
  type RoleFormState,
  type RolesViewMode,
} from './shared';

export function useRoles() {
  const { authFetch, hasPermission, refreshSession } = useAuth();
  const { t, locale } = useI18n();
  const { pushToast } = useToast();
  const isIt = locale === 'it';

  const canViewRoles = hasPermission('roles:manage') || hasPermission('users:manage');
  const canManageRoles = hasPermission('roles:manage');

  const [viewMode, setViewMode] = useState<RolesViewMode>('matrix');
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [search, setSearch] = useState<string>('');
  const [togglingCell, setTogglingCell] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [editingRole, setEditingRole] = useState<RoleRecord | null>(null);
  const [form, setForm] = useState<RoleFormState>(EMPTY_ROLE_FORM);
  const [saving, setSaving] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<RoleRecord | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  // Read-only Detail Inspector Drawer
  const [inspectingRole, setInspectingRole] = useState<RoleRecord | null>(null);

  const loadRoles = useCallback(async () => {
    if (!canViewRoles) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/roles');
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      setRoles(Array.isArray(body.roles) ? body.roles : []);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : isIt ? 'Errore caricamento ruoli.' : 'Failed to load roles.',
      );
    } finally {
      setLoading(false);
    }
  }, [authFetch, canViewRoles, isIt, pushToast]);

  useEffect(() => {
    void loadRoles();
  }, [loadRoles]);

  const filteredRoles = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return roles;
    return roles.filter(
      (r) =>
        r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q) || r.description.toLowerCase().includes(q),
    );
  }, [roles, search]);

  const matrixPermissions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ALL_PERMISSIONS;
    const matchedPerms = ALL_PERMISSIONS.filter(
      (p) =>
        p.labelIt.toLowerCase().includes(q) ||
        p.labelEn.toLowerCase().includes(q) ||
        p.descIt.toLowerCase().includes(q) ||
        p.descEn.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q),
    );
    return matchedPerms.length > 0 ? matchedPerms : ALL_PERMISSIONS;
  }, [search]);

  const matrixRoles = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return roles;
    const matchedRoles = roles.filter(
      (r) =>
        r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q) || r.description.toLowerCase().includes(q),
    );
    return matchedRoles.length > 0 ? matchedRoles : roles;
  }, [roles, search]);

  const pagination = usePagination(filteredRoles, 10);

  const openCreateDrawer = () => {
    setEditingRole(null);
    setForm(EMPTY_ROLE_FORM);
    setFormError(null);
    setDrawerOpen(true);
  };

  const openEditDrawer = (role: RoleRecord) => {
    setEditingRole(role);
    setForm({
      name: role.name,
      code: role.code,
      description: role.description,
      permissions: [...role.permissions],
    });
    setFormError(null);
    setDrawerOpen(true);
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    setEditingRole(null);
    setFormError(null);
  };

  const togglePermission = (perm: PermissionCode) => {
    setForm((prev) => {
      const exists = prev.permissions.includes(perm);
      return {
        ...prev,
        permissions: exists ? prev.permissions.filter((p) => p !== perm) : [...prev.permissions, perm],
      };
    });
  };

  const handleMatrixToggle = async (role: RoleRecord, perm: PermissionMeta) => {
    if (!canManageRoles || isLockedSystemPermission(role, perm.code) || togglingCell) return;

    const hasPerm = role.permissions.includes(perm.code);
    if (hasPerm && role.permissions.length <= 1) {
      pushToast(
        'info',
        isIt
          ? 'Ogni ruolo deve mantenere almeno un permesso attivo.'
          : 'Each role must retain at least one active permission.',
      );
      return;
    }

    const nextPermissions: PermissionCode[] = hasPerm
      ? role.permissions.filter((p) => p !== perm.code)
      : [...role.permissions, perm.code];

    const cellKey = `${role.id}:${perm.code}`;
    setTogglingCell(cellKey);
    try {
      const res = await authFetch(`/api/admin/roles/${role.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: role.name,
          description: role.description,
          permissions: nextPermissions,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }

      setRoles((prev) => prev.map((r) => (r.id === role.id ? { ...r, permissions: nextPermissions } : r)));
      const permLabel = isIt ? perm.labelIt : perm.labelEn;
      pushToast(
        'success',
        hasPerm
          ? isIt
            ? `Permesso "${permLabel}" rimosso da ${role.name}.`
            : `Removed "${permLabel}" from ${role.name}.`
          : isIt
            ? `Permesso "${permLabel}" abilitato per ${role.name}.`
            : `Granted "${permLabel}" to ${role.name}.`,
      );
      await refreshSession();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setTogglingCell(null);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (form.permissions.length === 0) {
      setFormError(
        isIt ? 'Seleziona almeno un permesso per il ruolo.' : 'Select at least one permission for this role.',
      );
      return;
    }

    setSaving(true);
    try {
      const url = editingRole ? `/api/admin/roles/${editingRole.id}` : '/api/admin/roles';
      const method = editingRole ? 'PUT' : 'POST';
      const payload = editingRole
        ? {
            name: form.name.trim(),
            description: form.description.trim(),
            permissions: form.permissions,
          }
        : {
            name: form.name.trim(),
            code: form.code.trim(),
            description: form.description.trim(),
            permissions: form.permissions,
          };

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
        editingRole
          ? isIt
            ? `Ruolo "${form.name.trim()}" aggiornato.`
            : `Role "${form.name.trim()}" updated.`
          : isIt
            ? `Ruolo "${form.name.trim()}" creato.`
            : `Role "${form.name.trim()}" created.`,
      );
      await loadRoles();
      await refreshSession();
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
      const res = await authFetch(`/api/admin/roles/${deleteTarget.id}`, { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      pushToast('success', isIt ? `Ruolo "${deleteTarget.name}" eliminato.` : `Role "${deleteTarget.name}" deleted.`);
      setDeleteTarget(null);
      await loadRoles();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeleting(false);
    }
  };

  const formatUserCount = (count: number) =>
    isIt ? `${count} ${count === 1 ? 'utente' : 'utenti'}` : `${count} ${count === 1 ? 'user' : 'users'}`;

  return {
    authFetch,
    hasPermission,
    refreshSession,
    t,
    locale,
    pushToast,
    isIt,
    canViewRoles,
    canManageRoles,
    viewMode,
    setViewMode,
    roles,
    setRoles,
    loading,
    setLoading,
    search,
    setSearch,
    togglingCell,
    setTogglingCell,
    drawerOpen,
    setDrawerOpen,
    editingRole,
    setEditingRole,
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
    inspectingRole,
    setInspectingRole,
    loadRoles,
    filteredRoles,
    matrixPermissions,
    matrixRoles,
    pagination,
    openCreateDrawer,
    openEditDrawer,
    closeDrawer,
    togglePermission,
    handleMatrixToggle,
    handleSubmit,
    handleConfirmDelete,
    formatUserCount,
  };
}

export type UseRolesModel = ReturnType<typeof useRoles>;

/** View model after the render guard: canViewRoles are loaded. */
export type UseRolesReadyModel = Omit<UseRolesModel, 'canViewRoles'> & {
  canViewRoles: NonNullable<UseRolesModel['canViewRoles']>;
};
