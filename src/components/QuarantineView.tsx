import { QuarantineInspectorDrawer } from './quarantine/QuarantineInspectorDrawer';
import { QuarantineTable } from './quarantine/QuarantineTable';
import { RemediateDrawer } from './quarantine/RemediateDrawer';
import { useQuarantine } from './quarantine/useQuarantine';
import { ConfirmModal, PageHeader } from './ui';

export function QuarantineView({ refreshSignal }: { refreshSignal: number }) {
  const vm = useQuarantine({ refreshSignal });
  const {
    t,
    selectedIds,
    bulkIgnoreOpen,
    setBulkIgnoreOpen,
    bulkIgnoring,
    ignoreTarget,
    setIgnoreTarget,
    ignoring,
    handleConfirmIgnore,
    handleConfirmBulkIgnore,
  } = vm;

  return (
    <div className="space-y-4">
      <PageHeader title={t.quarantine.heading} subtitle={t.quarantine.subtitle} />

      <QuarantineTable vm={vm} />

      <QuarantineInspectorDrawer vm={vm} />

      <RemediateDrawer vm={vm} />

      {/* Single Ignore ConfirmModal */}
      <ConfirmModal
        open={Boolean(ignoreTarget)}
        title={t.quarantine.ignoreConfirmTitle}
        description={`#${ignoreTarget?.id ?? ''} (${ignoreTarget?.source_id ?? ''}). ${t.quarantine.ignoreConfirmDesc}`}
        confirmLabel={t.common.confirm}
        cancelLabel={t.common.cancel}
        tone="danger"
        busy={ignoring}
        inputLabel={t.quarantine.ignoreReasonLabel}
        inputPlaceholder={t.quarantine.ignoreReasonPlaceholder}
        onConfirm={(reason) => void handleConfirmIgnore(reason)}
        onClose={() => setIgnoreTarget(null)}
      />

      {/* Bulk Ignore ConfirmModal */}
      <ConfirmModal
        open={bulkIgnoreOpen}
        title={t.bulk.ignoreConfirmTitle}
        description={`${selectedIds.size} ${t.bulk.selectedCount}. ${t.bulk.ignoreConfirmDesc}`}
        confirmLabel={t.bulk.ignoreSelected}
        cancelLabel={t.common.cancel}
        tone="danger"
        busy={bulkIgnoring}
        inputLabel={t.quarantine.ignoreReasonLabel}
        inputPlaceholder={t.quarantine.ignoreReasonPlaceholder}
        onConfirm={(reason) => void handleConfirmBulkIgnore(reason)}
        onClose={() => setBulkIgnoreOpen(false)}
      />
    </div>
  );
}
