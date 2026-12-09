import { Edit3 } from 'lucide-react';
import { formatWebhookEvent } from '../../utils/formatters';
import { Button, DetailField, DetailGrid, DetailSection, DetailStatus, RightDrawer } from '../ui';
import type { UseWebhooksObservabilityModel } from './useWebhooksObservability';

export function WebhookInspectorDrawer({ vm }: { vm: UseWebhooksObservabilityModel }) {
  const { locale, t, canManage, dateFmt, inspectingHook, setInspectingHook, openEditDrawer } = vm;
  return (
    <>
      {/* Read-only Webhook Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingHook)}
        onClose={() => setInspectingHook(null)}
        title={inspectingHook?.name ?? (locale === 'it' ? 'Dettaglio Webhook' : 'Webhook Details')}
        subtitle={inspectingHook?.id}
        footer={
          inspectingHook ? (
            <div className="flex items-center justify-end gap-2">
              <Button variant="secondary" onClick={() => setInspectingHook(null)}>
                {t.common.close}
              </Button>
              {canManage && (
                <Button
                  variant="primary"
                  icon={<Edit3 className="h-3.5 w-3.5" />}
                  onClick={() => {
                    const target = inspectingHook;
                    setInspectingHook(null);
                    openEditDrawer(target);
                  }}
                >
                  {t.webhooks.actionEdit}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {inspectingHook && (
          <div className="space-y-5">
            <DetailSection title={locale === 'it' ? 'Endpoint & Sicurezza' : 'Endpoint & Security'}>
              <DetailGrid>
                <DetailField
                  label="Webhook ID"
                  value={inspectingHook.id}
                  mono
                  copyValue={inspectingHook.id}
                  fullWidth
                />
                <DetailField label="URL" value={inspectingHook.url} mono copyValue={inspectingHook.url} fullWidth />
                <DetailField
                  label={t.webhooks.colStatus}
                  value={
                    <DetailStatus
                      tone={inspectingHook.enabled ? 'emerald' : 'slate'}
                      label={inspectingHook.enabled ? t.common.active : t.common.paused}
                    />
                  }
                />
                <DetailField
                  label={t.webhooks.colSecret}
                  value={inspectingHook.hasSecret ? t.webhooks.signedLabel : t.webhooks.unsignedLabel}
                  mono
                />
                <DetailField
                  label={locale === 'it' ? 'Creato il' : 'Created At'}
                  value={new Date(inspectingHook.createdAt).toLocaleString(dateFmt)}
                  mono
                />
                <DetailField
                  label={locale === 'it' ? 'Aggiornato il' : 'Updated At'}
                  value={new Date(inspectingHook.updatedAt).toLocaleString(dateFmt)}
                  mono
                />
              </DetailGrid>
            </DetailSection>

            <DetailSection title={`${t.webhooks.colEvents} (${inspectingHook.events.length})`} noDivider>
              <div className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] rounded-md border border-[#dde3ec] dark:border-[#293545]">
                {inspectingHook.events.map((ev) => (
                  <div key={ev} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {formatWebhookEvent(ev, locale)}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">{ev}</span>
                  </div>
                ))}
              </div>
            </DetailSection>
          </div>
        )}
      </RightDrawer>
    </>
  );
}
