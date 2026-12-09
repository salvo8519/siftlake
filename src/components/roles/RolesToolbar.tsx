import { Grid3X3, List, Search } from 'lucide-react';
import { FormInput } from '../ui';
import type { UseRolesReadyModel } from './useRoles';

export function RolesToolbar({ vm }: { vm: UseRolesReadyModel }) {
  const {
    t,
    isIt,
    viewMode,
    setViewMode,
    search,
    setSearch,
    filteredRoles,
    matrixPermissions,
    matrixRoles,
    pagination,
  } = vm;
  return (
    <>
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
    </>
  );
}
