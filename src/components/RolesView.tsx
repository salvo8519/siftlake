import { FormEvent, Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Grid3X3,
  List,
  Loader2,
  Lock,
  Minus,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import { PermissionCode, RoleRecord } from '../types/collector';
import {
  Button,
  ConfirmModal,
  DetailField,
  DetailGrid,
  DetailSection,
  DetailStatus,
  FormInput,
  FormTextarea,
  PageHeader,
  RightDrawer,
  RowActionMenu,
  SectionCard,
  TablePagination,
  usePagination,
  useToast,
} from './ui';

type PermissionGroupId = 'admin' | 'ops' | 'read';
type RolesViewMode = 'matrix' | 'list';

interface PermissionMeta {
  code: PermissionCode;
  group: PermissionGroupId;
  labelIt: string;
  labelEn: string;
  shortIt: string;
  shortEn: string;
  descIt: string;
  descEn: string;
}

const PERMISSION_GROUPS: Array<{ id: PermissionGroupId; labelIt: string; labelEn: string }> = [
  { id: 'admin', labelIt: 'Amministrazione & Accessi', labelEn: 'Administration & Access' },
  { id: 'ops', labelIt: 'Operazioni & Pipeline', labelEn: 'Operations & Pipelines' },
  { id: 'read', labelIt: 'Consultazione & Monitoraggio', labelEn: 'Read & Monitoring' },
];

const ALL_PERMISSIONS: PermissionMeta[] = [
  {
    code: 'roles:manage',
    group: 'admin',
    labelIt: 'Gestione Ruoli e Permessi',
    labelEn: 'Manage Roles & Permissions',
    shortIt: 'Ruoli',
    shortEn: 'Roles',
    descIt: 'Crea, modifica ed elimina ruoli e permessi della piattaforma.',
    descEn: 'Create, edit, and delete platform roles and permissions.',
  },
  {
    code: 'users:manage',
    group: 'admin',
    labelIt: 'Gestione Utenti',
    labelEn: 'Manage Users',
    shortIt: 'Utenti',
    shortEn: 'Users',
    descIt: 'Aggiunge, modifica, disattiva o elimina account utente.',
    descEn: 'Add, edit, disable, or delete user accounts.',
  },
  {
    code: 'apikeys:manage',
    group: 'admin',
    labelIt: 'Gestione Chiavi API',
    labelEn: 'Manage API Keys',
    shortIt: 'Chiavi API',
    shortEn: 'API Keys',
    descIt: 'Genera, configura e revoca chiavi di accesso API.',
    descEn: 'Generate, configure, and revoke API access keys.',
  },
  {
    code: 'connections:manage',
    group: 'ops',
    labelIt: 'Sorgenti & Connessioni',
    labelEn: 'Sources & Connections',
    shortIt: 'Connessioni',
    shortEn: 'Connections',
    descIt: 'Gestisce sorgenti dati, job di acquisizione e impostazioni di connessione.',
    descEn: 'Configure data sources, ingestion jobs, and connection settings.',
  },
  {
    code: 'pipeline:run',
    group: 'ops',
    labelIt: 'Esecuzione Pipeline & Quarantena',
    labelEn: 'Run Pipelines & Quarantine',
    shortIt: 'Pipeline',
    shortEn: 'Pipelines',
    descIt: 'Avvia acquisizioni, carica file e corregge i record in quarantena.',
    descEn: 'Run pipelines, upload files, and remediate quarantined records.',
  },
  {
    code: 'results:read',
    group: 'read',
    labelIt: 'Lettura Dataset & Risultati',
    labelEn: 'Read Datasets & Results',
    shortIt: 'Dataset',
    shortEn: 'Datasets',
    descIt: 'Consulta tutti i dataset pubblicati e i risultati acquisiti via console o API.',
    descEn: 'Query all published datasets and collected records via console or API.',
  },
  {
    code: 'runs:read',
    group: 'read',
    labelIt: 'Storico Esecuzioni & Archivio S3',
    labelEn: 'Execution History & S3 Archive',
    shortIt: 'Esecuzioni',
    shortEn: 'Runs',
    descIt: 'Consulta lo storico delle esecuzioni, i log di sistema e gli archivi grezzi S3.',
    descEn: 'Inspect execution history, engine logs, and archived raw S3 files.',
  },
  {
    code: 'quarantine:read',
    group: 'read',
    labelIt: 'Lettura Quarantena',
    labelEn: 'Read Quarantine',
    shortIt: 'Quarantena',
    shortEn: 'Quarantine',
    descIt: 'Visualizza i record scartati in quarantena e i relativi errori di validazione.',
    descEn: 'Inspect quarantined records and their validation errors.',
  },
];

interface RoleFormState {
  name: string;
  code: string;
  description: string;
  permissions: PermissionCode[];
}

const EMPTY_ROLE_FORM: RoleFormState = {
  name: '',
  code: '',
  description: '',
  permissions: ['results:read', 'runs:read', 'quarantine:read'],
};

function isLockedSystemPermission(role: RoleRecord, perm: PermissionCode): boolean {
  return role.code === 'platform_admin' && (perm === 'roles:manage' || perm === 'users:manage');
}

export function RolesView() {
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
        r.name.toLowerCase().includes(q) ||
        r.code.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q),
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
        r.name.toLowerCase().includes(q) ||
        r.code.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q),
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
        isIt
          ? 'Seleziona almeno un permesso per il ruolo.'
          : 'Select at least one permission for this role.',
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
      pushToast(
        'success',
        isIt ? `Ruolo "${deleteTarget.name}" eliminato.` : `Role "${deleteTarget.name}" deleted.`,
      );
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

  if (!canViewRoles) {
    return (
      <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/35 p-6">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" />
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t.rolesView.heading}</h2>
            <p className="mt-1 text-xs text-amber-900 dark:text-amber-300">{t.rolesView.noPermission}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={t.rolesView.heading}
        subtitle={t.rolesView.subtitle}
        actions={
          canManageRoles ? (
            <Button
              variant="primary"
              size="sm"
              icon={<Plus className="h-3.5 w-3.5" />}
              onClick={openCreateDrawer}
            >
              {t.rolesView.newRoleBtn}
            </Button>
          ) : undefined
        }
      />

      {!canManageRoles && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/35 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-300">
          {t.rolesView.readOnlyHint}
        </div>
      )}

      <SectionCard noPadding overflowHidden>
        <div className="flex flex-col gap-3 border-b border-[#dde3ec] dark:border-[#293545] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="relative w-full sm:max-w-md sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <FormInput
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                pagination.setPage(1);
              }}
              placeholder={
                viewMode === 'matrix'
                  ? isIt
                    ? 'Filtra ruolo o permesso...'
                    : 'Filter role or permission...'
                  : t.rolesView.searchPlaceholder
              }
              className="pl-9"
            />
          </div>

          <div className="flex items-center justify-between gap-3 sm:justify-end">
            <span className="whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {viewMode === 'matrix'
                ? isIt
                  ? `${matrixRoles.length} ruoli · ${matrixPermissions.length} permessi`
                  : `${matrixRoles.length} roles · ${matrixPermissions.length} permissions`
                : isIt
                  ? `${filteredRoles.length} ${filteredRoles.length === 1 ? 'ruolo' : 'ruoli'}`
                  : `${filteredRoles.length} ${filteredRoles.length === 1 ? 'role' : 'roles'}`}
            </span>
            <div
              role="group"
              aria-label={isIt ? 'Modalità visualizzazione ruoli' : 'Roles view mode'}
              className="inline-flex shrink-0 items-center rounded-md border border-[#dde3ec] bg-[#eef2f6] p-0.5 dark:border-[#293545] dark:bg-[#0f141a]"
            >
              <button
                type="button"
                onClick={() => setViewMode('matrix')}
                aria-pressed={viewMode === 'matrix'}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  viewMode === 'matrix'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-[#253040] dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <Grid3X3 className="h-3.5 w-3.5" />
                <span>{isIt ? 'Matrice' : 'Matrix'}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-pressed={viewMode === 'list'}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  viewMode === 'list'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-[#253040] dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                <span>{isIt ? 'Elenco' : 'List'}</span>
              </button>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="px-5 py-12 text-center text-xs text-slate-500 dark:text-slate-400">{t.rolesView.loading}</div>
        ) : viewMode === 'matrix' ? (
          matrixRoles.length === 0 ? (
            <div className="px-5 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              {t.rolesView.emptyList}
            </div>
          ) : (
            <>
              <div className="relative isolate overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90">
                      <th className="sticky left-0 z-10 w-[156px] min-w-[156px] max-w-[156px] sm:w-[270px] sm:min-w-[270px] sm:max-w-none border-r border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6] dark:bg-[#1e2733] px-3 py-2.5 sm:px-5 sm:py-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] dark:shadow-[4px_0_8px_-4px_rgba(0,0,0,0.35)]">
                        {isIt ? 'Permesso' : 'Permission'}
                      </th>
                      {matrixRoles.map((role) => (
                        <th
                          key={role.id}
                          className="relative min-w-[138px] sm:min-w-[162px] border-r last:border-r-0 border-[#e9eef5] dark:border-[#243040] px-2.5 py-2.5 sm:px-3 sm:py-3 text-center align-top"
                        >
                          <button
                            type="button"
                            onClick={() => setInspectingRole(role)}
                            className={`group block w-full text-center focus:outline-none ${
                              canManageRoles ? 'px-5' : 'px-1'
                            }`}
                            title={isIt ? 'Apri dettaglio ruolo' : 'Inspect role details'}
                          >
                            <div className="text-xs font-semibold leading-snug text-slate-900 group-hover:text-blue-700 dark:text-slate-100 dark:group-hover:text-blue-400 transition-colors">
                              {role.name}
                            </div>
                            <div className="mt-1 flex items-center justify-center gap-1 whitespace-nowrap text-[10px] font-normal text-slate-500 dark:text-slate-400">
                              <span>{formatUserCount(role.userCount)}</span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  role.isSystem
                                    ? 'font-medium text-blue-700 dark:text-blue-400'
                                    : 'font-medium text-emerald-700 dark:text-emerald-400'
                                }
                              >
                                {role.isSystem
                                  ? isIt
                                    ? 'Sistema'
                                    : 'System'
                                  : isIt
                                    ? 'Custom'
                                    : 'Custom'}
                              </span>
                            </div>
                          </button>
                          {canManageRoles && (
                            <div className="absolute right-1 top-1.5">
                              <RowActionMenu
                                ariaLabel={`${t.common.actions} ${role.name}`}
                                items={[
                                  {
                                    id: 'edit',
                                    label: t.rolesView.editBtn,
                                    icon: <Pencil className="h-3.5 w-3.5" />,
                                    onClick: () => openEditDrawer(role),
                                  },
                                  {
                                    id: 'delete',
                                    label: t.rolesView.deleteBtn,
                                    icon: <Trash2 className="h-3.5 w-3.5" />,
                                    danger: true,
                                    dividerBefore: true,
                                    disabled: role.isSystem || role.userCount > 0,
                                    onClick: () => setDeleteTarget(role),
                                  },
                                ]}
                              />
                            </div>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                    {PERMISSION_GROUPS.map((group) => {
                      const groupPerms = matrixPermissions.filter((p) => p.group === group.id);
                      if (groupPerms.length === 0) return null;
                      return (
                        <Fragment key={group.id}>
                          <tr className="bg-[#f5f7fa] dark:bg-[#19222e]">
                            <td className="sticky left-0 z-10 w-[156px] min-w-[156px] max-w-[156px] sm:w-[270px] sm:min-w-[270px] sm:max-w-none border-r border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa] dark:bg-[#19222e] px-3 py-2 sm:px-5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] dark:shadow-[4px_0_8px_-4px_rgba(0,0,0,0.35)]">
                              {isIt ? group.labelIt : group.labelEn}
                            </td>
                            <td colSpan={matrixRoles.length} className="bg-[#f5f7fa] dark:bg-[#19222e]" />
                          </tr>
                          {groupPerms.map((perm) => (
                            <tr
                              key={perm.code}
                              className="group hover:bg-[#f8fafc] dark:hover:bg-[#1a2330] transition-colors"
                            >
                              <td className="sticky left-0 z-10 w-[156px] min-w-[156px] max-w-[156px] sm:w-[270px] sm:min-w-[270px] sm:max-w-none border-r border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] group-hover:bg-[#f8fafc] dark:group-hover:bg-[#1a2330] px-3 py-2.5 sm:px-5 sm:py-3 transition-colors shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] dark:shadow-[4px_0_8px_-4px_rgba(0,0,0,0.35)]">
                                <div className="font-medium leading-snug text-slate-900 dark:text-slate-100">
                                  {isIt ? perm.labelIt : perm.labelEn}
                                </div>
                                <div className="hidden sm:block mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                  {isIt ? perm.descIt : perm.descEn}
                                </div>
                              </td>
                              {matrixRoles.map((role) => {
                                const granted = role.permissions.includes(perm.code);
                                const locked = isLockedSystemPermission(role, perm.code);
                                const cellKey = `${role.id}:${perm.code}`;
                                const busy = togglingCell === cellKey;
                                const permName = isIt ? perm.labelIt : perm.labelEn;

                                return (
                                  <td
                                    key={role.id}
                                    className="border-r last:border-r-0 border-[#e9eef5] dark:border-[#243040] px-2.5 py-2.5 sm:px-3 sm:py-3 text-center"
                                  >
                                    {canManageRoles ? (
                                      <button
                                        type="button"
                                        disabled={locked || togglingCell !== null}
                                        onClick={() => void handleMatrixToggle(role, perm)}
                                        aria-label={`${role.name} — ${permName}: ${
                                          granted ? (isIt ? 'abilitato' : 'enabled') : isIt ? 'disabilitato' : 'disabled'
                                        }`}
                                        aria-pressed={granted}
                                        title={
                                          locked
                                            ? isIt
                                              ? 'Permesso protetto per Admin Piattaforma'
                                              : 'Protected permission for Platform Admin'
                                            : granted
                                              ? isIt
                                                ? `Rimuovi "${permName}" da ${role.name}`
                                                : `Remove "${permName}" from ${role.name}`
                                              : isIt
                                                ? `Abilita "${permName}" per ${role.name}`
                                                : `Grant "${permName}" to ${role.name}`
                                        }
                                        className={`mx-auto inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
                                          locked
                                            ? 'cursor-not-allowed border-blue-200/80 bg-blue-50/70 text-blue-600 dark:border-blue-900/60 dark:bg-blue-950/35 dark:text-blue-400'
                                            : granted
                                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:border-emerald-300 hover:bg-emerald-100/80 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-400 dark:hover:bg-emerald-950/70'
                                              : 'border-[#dde3ec] bg-white text-slate-300 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-500 dark:border-[#293545] dark:bg-[#0f141a] dark:text-slate-600 dark:hover:border-slate-600 dark:hover:text-slate-400'
                                        }`}
                                      >
                                        {busy ? (
                                          <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600 dark:text-blue-400" />
                                        ) : locked ? (
                                          <Lock className="h-3.5 w-3.5" />
                                        ) : granted ? (
                                          <Check className="h-4 w-4 stroke-[2.5]" />
                                        ) : (
                                          <Minus className="h-3.5 w-3.5" />
                                        )}
                                      </button>
                                    ) : (
                                      <span
                                        title={
                                          granted
                                            ? isIt
                                              ? 'Abilitato'
                                              : 'Granted'
                                            : isIt
                                              ? 'Non abilitato'
                                              : 'Not granted'
                                        }
                                        className={`mx-auto inline-flex h-7 w-7 items-center justify-center rounded-md ${
                                          granted
                                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                                            : 'text-slate-300 dark:text-slate-600'
                                        }`}
                                      >
                                        {granted ? (
                                          <Check className="h-4 w-4 stroke-[2.5]" />
                                        ) : (
                                          <Minus className="h-3.5 w-3.5" />
                                        )}
                                      </span>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </Fragment>
                      );
                    })}
                  </tbody>

                  <tfoot>
                    <tr className="border-t border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/60 dark:bg-[#1e2733]/70">
                      <td className="sticky left-0 z-10 w-[156px] min-w-[156px] max-w-[156px] sm:w-[270px] sm:min-w-[270px] sm:max-w-none border-r border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6] dark:bg-[#1e2733] px-3 py-2.5 sm:px-5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 shadow-[4px_0_8px_-4px_rgba(15,23,42,0.08)] dark:shadow-[4px_0_8px_-4px_rgba(0,0,0,0.35)]">
                        {isIt ? 'Permessi attivi' : 'Active permissions'}
                      </td>
                      {matrixRoles.map((role) => (
                        <td
                          key={role.id}
                          className="border-r last:border-r-0 border-[#e9eef5] dark:border-[#243040] px-2.5 py-2.5 sm:px-3 text-center font-mono text-xs font-semibold text-slate-700 dark:text-slate-200 tabular-nums"
                        >
                          {role.permissions.length} / {ALL_PERMISSIONS.length}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                </table>
              </div>

              {canManageRoles && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e9eef5] dark:border-[#1e2836] px-4 py-2.5 sm:px-5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>
                    {isIt
                      ? 'Tocca una cella per modificare un permesso, oppure il nome del ruolo per i dettagli.'
                      : 'Tap any cell to toggle a permission, or click a role header for full details.'}
                  </span>
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <Lock className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                    <span>{isIt ? 'Permesso protetto di sistema' : 'Protected system permission'}</span>
                  </span>
                </div>
              )}
            </>
          )
        ) : filteredRoles.length === 0 ? (
          <div className="px-5 py-12 text-center text-xs text-slate-500 dark:text-slate-400">{t.rolesView.emptyList}</div>
        ) : (
          <>
            {/* Mobile compact cards for List View */}
            <div className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] md:hidden">
              {pagination.pageItems.map((role) => {
                const permLabels = role.permissions.map((code) => {
                  const meta = ALL_PERMISSIONS.find((p) => p.code === code);
                  return meta ? (isIt ? meta.shortIt : meta.shortEn) : code;
                });
                return (
                  <div
                    key={role.id}
                    onClick={() => setInspectingRole(role)}
                    className="cursor-pointer px-4 py-3.5 hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{role.name}</span>
                          <span
                            className={`font-mono text-[10px] font-semibold ${
                              role.isSystem
                                ? 'text-blue-700 dark:text-blue-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {role.isSystem ? t.rolesView.systemLabel : t.rolesView.customLabel}
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                          {role.description || '—'}
                        </p>
                      </div>
                      {canManageRoles && (
                        <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
                          <RowActionMenu
                            ariaLabel={`${t.common.actions} ${role.name}`}
                            items={[
                              {
                                id: 'edit',
                                label: t.rolesView.editBtn,
                                icon: <Pencil className="h-3.5 w-3.5" />,
                                onClick: () => openEditDrawer(role),
                              },
                              {
                                id: 'delete',
                                label: t.rolesView.deleteBtn,
                                icon: <Trash2 className="h-3.5 w-3.5" />,
                                danger: true,
                                dividerBefore: true,
                                disabled: role.isSystem || role.userCount > 0,
                                onClick: () => setDeleteTarget(role),
                              },
                            ]}
                          />
                        </div>
                      )}
                    </div>
                    <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-[#e9eef5] dark:border-[#1e2836] pt-2 text-[11px]">
                      <div className="min-w-0 truncate text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                          {role.permissions.length}/{ALL_PERMISSIONS.length}
                        </span>
                        <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                        <span>
                          {permLabels.slice(0, 3).join(', ')}
                          {permLabels.length > 3 ? ` +${permLabels.length - 3}` : ''}
                        </span>
                      </div>
                      <span className="shrink-0 whitespace-nowrap font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                        {formatUserCount(role.userCount)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop table for List View */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <th className="px-5 py-2.5">{t.rolesView.colRole}</th>
                    <th className="px-4 py-2.5">{t.rolesView.colPermissions}</th>
                    <th className="px-4 py-2.5 text-right">{t.rolesView.colUsers}</th>
                    <th className="px-4 py-2.5">{t.rolesView.colType}</th>
                    {canManageRoles && <th className="px-5 py-2.5 text-right">{t.rolesView.colActions}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                  {pagination.pageItems.map((role) => {
                    const permLabels = role.permissions.map((code) => {
                      const meta = ALL_PERMISSIONS.find((p) => p.code === code);
                      return meta ? (isIt ? meta.shortIt : meta.shortEn) : code;
                    });
                    return (
                      <tr
                        key={role.id}
                        onClick={() => setInspectingRole(role)}
                        className="cursor-pointer hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors"
                      >
                        <td className="px-5 py-3">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{role.name}</div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {role.description || '—'}
                          </div>
                        </td>
                        <td className="max-w-sm px-4 py-3">
                          <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                            {role.permissions.length}/{ALL_PERMISSIONS.length}
                          </span>
                          <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {permLabels.slice(0, 3).join(', ')}
                            {permLabels.length > 3 ? ` +${permLabels.length - 3}` : ''}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                          {role.userCount}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`font-mono text-[11px] font-semibold ${
                              role.isSystem
                                ? 'text-blue-700 dark:text-blue-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {role.isSystem ? t.rolesView.systemLabel : t.rolesView.customLabel}
                          </span>
                        </td>
                        {canManageRoles && (
                          <td className="px-5 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                            <RowActionMenu
                              ariaLabel={`${t.common.actions} ${role.name}`}
                              items={[
                                {
                                  id: 'edit',
                                  label: t.rolesView.editBtn,
                                  icon: <Pencil className="h-3.5 w-3.5" />,
                                  onClick: () => openEditDrawer(role),
                                },
                                {
                                  id: 'delete',
                                  label: t.rolesView.deleteBtn,
                                  icon: <Trash2 className="h-3.5 w-3.5" />,
                                  danger: true,
                                  dividerBefore: true,
                                  disabled: role.isSystem || role.userCount > 0,
                                  onClick: () => setDeleteTarget(role),
                                },
                              ]}
                            />
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <TablePagination
              page={pagination.page}
              pageSize={pagination.pageSize}
              totalItems={pagination.totalItems}
              totalPages={pagination.totalPages}
              onPageChange={pagination.setPage}
              onPageSizeChange={pagination.setPageSize}
            />
          </>
        )}
      </SectionCard>

      {/* Read-only Role Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingRole)}
        onClose={() => setInspectingRole(null)}
        title={inspectingRole?.name ?? (isIt ? 'Dettaglio Ruolo' : 'Role Details')}
        subtitle={
          inspectingRole
            ? `${formatUserCount(inspectingRole.userCount)} · ${
                inspectingRole.isSystem ? t.rolesView.systemLabel : t.rolesView.customLabel
              }`
            : undefined
        }
        footer={
          inspectingRole ? (
            <div className="flex items-center justify-end gap-2">
              <Button variant="secondary" onClick={() => setInspectingRole(null)}>
                {t.common.close}
              </Button>
              {canManageRoles && (
                <Button
                  variant="primary"
                  icon={<Pencil className="h-3.5 w-3.5" />}
                  onClick={() => {
                    const target = inspectingRole;
                    setInspectingRole(null);
                    openEditDrawer(target);
                  }}
                >
                  {t.rolesView.editBtn}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {inspectingRole && (
          <div className="space-y-5">
            <DetailSection title={isIt ? 'Identità Ruolo' : 'Role Identity'}>
              <DetailGrid>
                <DetailField label={t.rolesView.colCode} value={inspectingRole.code} mono copyValue={inspectingRole.code} />
                <DetailField
                  label={t.rolesView.colType}
                  value={
                    <DetailStatus
                      tone={inspectingRole.isSystem ? 'blue' : 'emerald'}
                      label={inspectingRole.isSystem ? t.rolesView.systemLabel : t.rolesView.customLabel}
                    />
                  }
                />
                <DetailField label={t.rolesView.colUsers} value={String(inspectingRole.userCount)} mono />
                <DetailField
                  label={isIt ? 'Aggiornato il' : 'Updated At'}
                  value={
                    inspectingRole.updatedAt
                      ? new Date(inspectingRole.updatedAt).toLocaleString(isIt ? 'it-IT' : 'en-US')
                      : undefined
                  }
                  mono
                />
                <DetailField
                  label={isIt ? 'Descrizione' : 'Description'}
                  value={inspectingRole.description}
                  fullWidth
                />
              </DetailGrid>
            </DetailSection>

            <DetailSection
              title={`${t.rolesView.colPermissions} (${inspectingRole.permissions.length}/${ALL_PERMISSIONS.length})`}
              noDivider
            >
              <div className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] rounded-md border border-[#dde3ec] dark:border-[#293545]">
                {inspectingRole.permissions.map((permCode) => {
                  const meta = ALL_PERMISSIONS.find((p) => p.code === permCode);
                  return (
                    <div key={permCode} className="px-3 py-2.5 text-xs">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {meta ? (isIt ? meta.labelIt : meta.labelEn) : permCode}
                      </div>
                      {meta && (
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {isIt ? meta.descIt : meta.descEn}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </DetailSection>
          </div>
        )}
      </RightDrawer>

      <RightDrawer
        open={drawerOpen}
        onClose={closeDrawer}
        title={editingRole ? t.rolesView.drawerEditTitle : t.rolesView.drawerCreateTitle}
        subtitle={editingRole ? t.rolesView.drawerEditSubtitle : t.rolesView.drawerCreateSubtitle}
        footer={
          <>
            <Button variant="secondary" size="md" onClick={closeDrawer}>
              {t.rolesView.cancelBtn}
            </Button>
            <Button type="submit" form="role-drawer-form" variant="primary" size="md" loading={saving}>
              {saving ? t.rolesView.savingBtn : t.rolesView.saveBtn}
            </Button>
          </>
        }
      >
        <form id="role-drawer-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300">
              {formError}
            </div>
          )}

          <div>
            <label htmlFor="r-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t.rolesView.nameLabel}
            </label>
            <FormInput
              id="r-name"
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              placeholder={isIt ? 'Analista Dati' : 'Data Analyst'}
              className="mt-1 py-2"
            />
          </div>

          <div>
            <label htmlFor="r-code" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t.rolesView.codeLabel}
            </label>
            <FormInput
              id="r-code"
              type="text"
              required
              disabled={Boolean(editingRole)}
              value={form.code}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  code: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '_'),
                }))
              }
              placeholder="data_analyst"
              className="mt-1 py-2 font-mono"
            />
          </div>

          <div>
            <label htmlFor="r-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t.rolesView.descriptionLabel}
            </label>
            <FormTextarea
              id="r-desc"
              rows={2}
              value={form.description}
              onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
              className="mt-1 py-2"
            />
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              {t.rolesView.permissionsLabel}
            </p>
            <div className="space-y-2">
              {ALL_PERMISSIONS.map((perm) => {
                const checked = form.permissions.includes(perm.code);
                const lockedSystemAdminPerm =
                  editingRole?.code === 'platform_admin' &&
                  (perm.code === 'roles:manage' || perm.code === 'users:manage');
                return (
                  <label
                    key={perm.code}
                    className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs transition-colors ${
                      checked
                        ? 'border-blue-300 dark:border-blue-700 bg-blue-50/50 dark:bg-blue-950/35'
                        : 'border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#0f141a] hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={lockedSystemAdminPerm}
                      onChange={() => togglePermission(perm.code)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0f141a] text-blue-700 dark:text-blue-500 focus:ring-blue-600"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {isIt ? perm.labelIt : perm.labelEn}
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {isIt ? perm.descIt : perm.descEn}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        </form>
      </RightDrawer>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={t.rolesView.deleteConfirmTitle}
        description={
          deleteTarget
            ? `${deleteTarget.name} — ${t.rolesView.deleteConfirmDesc}`
            : t.rolesView.deleteConfirmDesc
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
