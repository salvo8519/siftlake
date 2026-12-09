import { Button, FormInput, FormSelect, RightDrawer } from '../ui';
import type { UseUsersReadyModel } from './useUsers';

export function UserEditorDrawer({ vm }: { vm: UseUsersReadyModel }) {
  const { t, drawerOpen, editingUser, form, setForm, saving, formError, assignableRoles, closeDrawer, handleSubmit } =
    vm;
  return (
    <>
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
    </>
  );
}
