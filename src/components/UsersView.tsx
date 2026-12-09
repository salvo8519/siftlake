import { Plus, ShieldAlert } from 'lucide-react';
import { Button, ConfirmModal, PageHeader } from './ui';
import { UserEditorDrawer } from './users/UserEditorDrawer';
import { UserInspectorDrawer } from './users/UserInspectorDrawer';
import { UsersTable } from './users/UsersTable';
import { useUsers } from './users/useUsers';

export function UsersView() {
  const vm = useUsers();
  const { t, canManageUsers, deleteTarget, setDeleteTarget, deleting, openCreateDrawer, handleConfirmDelete } = vm;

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
  const ready = { ...vm, canManageUsers };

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

      <UsersTable vm={ready} />

      <UserInspectorDrawer vm={ready} />

      <UserEditorDrawer vm={ready} />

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
