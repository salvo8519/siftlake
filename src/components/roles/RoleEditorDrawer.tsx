import { Button, FormInput, FormTextarea, RightDrawer } from '../ui';
import { ALL_PERMISSIONS } from './shared';
import type { UseRolesReadyModel } from './useRoles';

export function RoleEditorDrawer({ vm }: { vm: UseRolesReadyModel }) {
  const {
    t,
    isIt,
    drawerOpen,
    editingRole,
    form,
    setForm,
    saving,
    formError,
    closeDrawer,
    togglePermission,
    handleSubmit,
  } = vm;
  return (
    <>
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
    </>
  );
}
