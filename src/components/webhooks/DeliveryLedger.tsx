import { formatWebhookEvent } from '../../utils/formatters';
import { SectionCard, TablePagination } from '../ui';
import type { UseWebhooksObservabilityModel } from './useWebhooksObservability';

export function DeliveryLedger({ vm }: { vm: UseWebhooksObservabilityModel }) {
  const {
    locale,
    t,
    dateFmt,
    deliveries,
    deliveriesTotal,
    delivPage,
    setDelivPage,
    delivPageSize,
    setDelivPageSize,
    setInspectingDelivery,
  } = vm;
  return (
    <>
      {/* Webhook Delivery Ledger */}
      <SectionCard title={t.webhooks.deliveriesTitle} noPadding overflowHidden>
        {deliveries.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
            {t.webhooks.emptyDeliveries}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-2.5">{t.webhooks.colDeliveredAt}</th>
                  <th className="px-3 py-2.5">{t.webhooks.colName}</th>
                  <th className="px-3 py-2.5">{t.webhooks.colEvent}</th>
                  <th className="px-3 py-2.5">{t.webhooks.colHttp}</th>
                  <th className="px-4 py-2.5 text-right">{t.webhooks.colLatency}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {deliveries.map((d) => (
                  <tr
                    key={d.id}
                    onClick={() => setInspectingDelivery(d)}
                    className="cursor-pointer hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors"
                  >
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {new Date(d.deliveredAt).toLocaleString(dateFmt)}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-slate-100">{d.webhookName}</td>
                    <td className="px-3 py-2.5 text-[11px] text-blue-700 dark:text-blue-400">
                      {formatWebhookEvent(d.eventType, locale)}
                    </td>
                    <td className="px-3 py-2.5 text-[11px]">
                      <span
                        className={`font-semibold ${
                          d.status === 'DELIVERED'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {d.status === 'DELIVERED'
                          ? locale === 'it'
                            ? 'Consegnato'
                            : 'Delivered'
                          : locale === 'it'
                            ? 'Fallito'
                            : 'Failed'}
                        {d.httpStatus ? ` (HTTP ${d.httpStatus})` : ''}
                      </span>
                      {d.errorMessage && (
                        <span className="ml-2 text-slate-400 dark:text-slate-500" title={d.errorMessage}>
                          · {d.errorMessage.slice(0, 60)}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                      {d.latencyMs} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <TablePagination
          totalItems={deliveriesTotal}
          page={delivPage}
          pageSize={delivPageSize}
          onPageChange={setDelivPage}
          onPageSizeChange={(sz) => {
            setDelivPageSize(sz);
            setDelivPage(1);
          }}
        />
      </SectionCard>
    </>
  );
}
