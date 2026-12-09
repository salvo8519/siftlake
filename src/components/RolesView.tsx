import { Plus, ShieldAlert } from 'lucide-react';
import { RoleEditorDrawer } from './roles/RoleEditorDrawer';
import { RoleInspectorDrawer } from './roles/RoleInspectorDrawer';
import { RolesTable } from './roles/RolesTable';
import { RolesToolbar } from './roles/RolesToolbar';
import { useRoles } from './roles/useRoles';
import { Button, ConfirmModal, PageHeader, SectionCard } from './ui';

export function RolesView() {
  const vm = useRoles();
  const {
    t,
    canViewRoles,
    canManageRoles,
    deleteTarget,
    setDeleteTarget,
    deleting,
    openCreateDrawer,
    handleConfirmDelete,
  } = vm;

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
  const ready = { ...vm, canViewRoles };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t.rolesView.heading}
        subtitle={t.rolesView.subtitle}
        actions={
          canManageRoles ? (
            <Button variant="primary" size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={openCreateDrawer}>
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
        <RolesToolbar vm={ready} />

        <RolesTable vm={ready} />
      </SectionCard>

      <RoleInspectorDrawer vm={ready} />

      <RoleEditorDrawer vm={ready} />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={t.rolesView.deleteConfirmTitle}
        description={
          deleteTarget ? `${deleteTarget.name} — ${t.rolesView.deleteConfirmDesc}` : t.rolesView.deleteConfirmDesc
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
