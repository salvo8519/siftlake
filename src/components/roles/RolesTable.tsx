import { Check, Loader2, Lock, Minus, Pencil, Trash2 } from 'lucide-react';
import { Fragment } from 'react';
import { RowActionMenu, TablePagination } from '../ui';
import { ALL_PERMISSIONS, isLockedSystemPermission, PERMISSION_GROUPS } from './shared';
import type { UseRolesReadyModel } from './useRoles';

export function RolesTable({ vm }: { vm: UseRolesReadyModel }) {
  const {
    t,
    isIt,
    canManageRoles,
    viewMode,
    loading,
    togglingCell,
    setDeleteTarget,
    setInspectingRole,
    filteredRoles,
    matrixPermissions,
    matrixRoles,
    pagination,
    openEditDrawer,
    handleMatrixToggle,
    formatUserCount,
  } = vm;
  return (
    <>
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
                              {role.isSystem ? (isIt ? 'Sistema' : 'System') : isIt ? 'Custom' : 'Custom'}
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
    </>
  );
}
