import { Plus, RefreshCw } from 'lucide-react';
import type { JobExtractionMode } from '../types/collector';
import { JobEditorDrawer } from './jobs/JobEditorDrawer';
import { JobInspectorDrawer } from './jobs/JobInspectorDrawer';
import { JobsTable } from './jobs/JobsTable';
import { useJobs } from './jobs/useJobs';
import { Button, ConfirmModal, FilterBar, FormSelect, PageHeader } from './ui';

export function JobsView({ refreshSignal }: { refreshSignal: number }) {
  const vm = useJobs({ refreshSignal });
  const {
    t,
    canManage,
    jobs,
    search,
    setSearch,
    modeFilter,
    setModeFilter,
    deleteTarget,
    setDeleteTarget,
    deleting,
    loadData,
    filteredJobs,
    openCreateDrawer,
    handleConfirmDelete,
  } = vm;

  return (
    <div className="space-y-5">
      <PageHeader
        title={t.jobsView.heading}
        subtitle={t.jobsView.subtitle}
        actions={
          <>
            <Button variant="secondary" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => void loadData()}>
              {t.common.refresh}
            </Button>
            {canManage && (
              <Button variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={openCreateDrawer}>
                {t.jobsView.newJobBtn}
              </Button>
            )}
          </>
        }
      />

      <FilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder={t.jobsView.searchPlaceholder}
        showReset={Boolean(search || modeFilter !== 'ALL')}
        onReset={() => {
          setSearch('');
          setModeFilter('ALL');
        }}
        countLabel={`${filteredJobs.length} / ${jobs.length}`}
      >
        <FormSelect
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value as 'ALL' | JobExtractionMode)}
          className="!w-auto min-w-[160px]"
        >
          <option value="ALL">{t.jobsView.allModes}</option>
          <option value="latest">{t.jobsView.modeLatest}</option>
          <option value="incremental">{t.jobsView.modeIncremental}</option>
          <option value="aggregate">{t.jobsView.modeAggregate}</option>
        </FormSelect>
      </FilterBar>

      <JobsTable vm={vm} />

      <JobInspectorDrawer vm={vm} />

      <JobEditorDrawer vm={vm} />

      {/* Delete Job Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={t.jobsView.deleteConfirmTitle}
        description={`${deleteTarget?.name ?? ''}. ${t.jobsView.deleteConfirmDesc}`}
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
        tone="danger"
        busy={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
