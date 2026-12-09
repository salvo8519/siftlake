import { formatWebhookEvent } from '../../utils/formatters';
import { Button, DetailCodeBlock, DetailField, DetailGrid, DetailSection, DetailStatus, RightDrawer } from '../ui';
import type { UseWebhooksObservabilityModel } from './useWebhooksObservability';

export function DeliveryInspectorDrawer({ vm }: { vm: UseWebhooksObservabilityModel }) {
  const { locale, t, dateFmt, inspectingDelivery, setInspectingDelivery } = vm;
  return (
    <>
      {/* Read-only Webhook Delivery Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingDelivery)}
        onClose={() => setInspectingDelivery(null)}
        title={
          inspectingDelivery
            ? `${locale === 'it' ? 'Consegna' : 'Delivery'} #${inspectingDelivery.id}`
            : locale === 'it'
              ? 'Dettaglio Consegna'
              : 'Delivery Detail'
        }
        subtitle={
          inspectingDelivery
            ? `${inspectingDelivery.webhookName} · ${formatWebhookEvent(inspectingDelivery.eventType, locale)}`
            : undefined
        }
        footer={
          <Button variant="secondary" onClick={() => setInspectingDelivery(null)}>
            {t.common.close}
          </Button>
        }
      >
        {inspectingDelivery && (
          <div className="space-y-5">
            <DetailSection
              title={locale === 'it' ? 'Esito Consegna' : 'Delivery Outcome'}
              noDivider={!inspectingDelivery.errorMessage}
            >
              <DetailGrid>
                <DetailField
                  label={locale === 'it' ? 'ID Consegna' : 'Delivery ID'}
                  value={`#${inspectingDelivery.id}`}
                  mono
                />
                <DetailField
                  label={t.webhooks.colHttp}
                  value={
                    <DetailStatus
                      tone={inspectingDelivery.status === 'DELIVERED' ? 'emerald' : 'red'}
                      label={`${
                        inspectingDelivery.status === 'DELIVERED'
                          ? locale === 'it'
                            ? 'Consegnato'
                            : 'Delivered'
                          : locale === 'it'
                            ? 'Fallito'
                            : 'Failed'
                      }${inspectingDelivery.httpStatus ? ` (HTTP ${inspectingDelivery.httpStatus})` : ''}`}
                    />
                  }
                />
                <DetailField label={t.webhooks.colName} value={inspectingDelivery.webhookName} />
                <DetailField
                  label={t.webhooks.colEvent}
                  value={formatWebhookEvent(inspectingDelivery.eventType, locale)}
                />
                <DetailField label={t.webhooks.colLatency} value={`${inspectingDelivery.latencyMs} ms`} mono />
                <DetailField
                  label={t.webhooks.colDeliveredAt}
                  value={new Date(inspectingDelivery.deliveredAt).toLocaleString(dateFmt)}
                  mono
                />
              </DetailGrid>
            </DetailSection>

            {inspectingDelivery.errorMessage && (
              <DetailSection title={locale === 'it' ? 'Messaggio di Errore' : 'Error Message'} noDivider>
                <DetailCodeBlock content={inspectingDelivery.errorMessage} />
              </DetailSection>
            )}
          </div>
        )}
      </RightDrawer>
    </>
  );
}
