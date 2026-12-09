import { ConfirmModal } from './ui';
import { DeliveryInspectorDrawer } from './webhooks/DeliveryInspectorDrawer';
import { DeliveryLedger } from './webhooks/DeliveryLedger';
import { RuntimeSummary } from './webhooks/RuntimeSummary';
import { useWebhooksObservability } from './webhooks/useWebhooksObservability';
import { WebhookEditorDrawer } from './webhooks/WebhookEditorDrawer';
import { WebhookInspectorDrawer } from './webhooks/WebhookInspectorDrawer';
import { WebhooksTable } from './webhooks/WebhooksTable';

export function WebhooksObservabilityPanel() {
  const vm = useWebhooksObservability();
  const { t, deleteTarget, setDeleteTarget, deleting, handleConfirmDelete } = vm;

  return (
    <div className="space-y-5">
      <RuntimeSummary vm={vm} />

      <WebhooksTable vm={vm} />

      <DeliveryLedger vm={vm} />

      <WebhookInspectorDrawer vm={vm} />

      <DeliveryInspectorDrawer vm={vm} />

      <WebhookEditorDrawer vm={vm} />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={t.webhooks.deleteConfirmTitle}
        description={
          deleteTarget
            ? `${deleteTarget.name} (${deleteTarget.url}) — ${t.webhooks.deleteConfirmDesc}`
            : t.webhooks.deleteConfirmDesc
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
