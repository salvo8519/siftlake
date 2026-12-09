import { Pencil, Search, Trash2 } from 'lucide-react';
import { FormInput, FormSelect, RowActionMenu, SectionCard, TablePagination } from '../ui';
import type { UseUsersReadyModel } from './useUsers';

export function UsersTable({ vm }: { vm: UseUsersReadyModel }) {
  const {
    currentUser,
    t,
    locale,
    roles,
    loading,
    search,
    setSearch,
    roleFilter,
    setRoleFilter,
    setDeleteTarget,
    setInspectingUser,
    filteredUsers,
    pagination,
    canModifyRow,
    openEditDrawer,
  } = vm;
  return (
    <>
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
    </>
  );
}
