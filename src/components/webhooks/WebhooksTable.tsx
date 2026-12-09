import { Edit3, PauseCircle, PlayCircle, Plus, Send, Trash2 } from 'lucide-react';
import { formatWebhookEvent } from '../../utils/formatters';
import { Button, RowActionMenu, SectionCard, TablePagination } from '../ui';
import type { UseWebhooksObservabilityModel } from './useWebhooksObservability';

export function WebhooksTable({ vm }: { vm: UseWebhooksObservabilityModel }) {
  const {
    locale,
    t,
    canManage,
    webhooks,
    setDeleteTarget,
    testingId,
    setInspectingHook,
    hooksPag,
    openCreateDrawer,
    openEditDrawer,
    handleToggleEnabled,
    handleSendTest,
  } = vm;
  return (
    <>
      {/* Configured Alert Webhooks Table */}
      <SectionCard
        title={t.webhooks.heading}
        subtitle={t.webhooks.subtitle}
        noPadding
        overflowHidden
        actions={
          <Button
            variant="primary"
            size="sm"
            disabled={!canManage}
            icon={<Plus className="h-3.5 w-3.5" />}
            onClick={openCreateDrawer}
          >
            {t.webhooks.newBtn}
          </Button>
        }
      >
        {webhooks.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
            {t.webhooks.emptyWebhooks}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-2.5">{t.webhooks.colName}</th>
                  <th className="px-3 py-2.5">{t.webhooks.colUrl}</th>
                  <th className="px-3 py-2.5">{t.webhooks.colEvents}</th>
                  <th className="px-3 py-2.5">{t.webhooks.colSecret}</th>
                  <th className="px-3 py-2.5">{t.webhooks.colStatus}</th>
                  <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {hooksPag.pageItems.map((hook) => (
                  <tr
                    key={hook.id}
                    onClick={() => setInspectingHook(hook)}
                    className="cursor-pointer hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors"
                  >
                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-slate-100">{hook.name}</td>
                    <td
                      className="max-w-[240px] truncate px-3 py-2.5 font-mono text-[11px] text-slate-700 dark:text-slate-300"
                      title={hook.url}
                    >
                      {hook.url}
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-slate-600 dark:text-slate-300">
                      {hook.events.map((ev) => formatWebhookEvent(ev, locale)).join(', ')}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-slate-600 dark:text-slate-300">
                      {hook.hasSecret ? t.webhooks.signedLabel : t.webhooks.unsignedLabel}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] font-semibold">
                      <span
                        className={
                          hook.enabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'
                        }
                      >
                        {hook.enabled ? t.common.active : t.common.paused}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                      <RowActionMenu
                        ariaLabel={`${t.common.actions} ${hook.name}`}
                        items={[
                          {
                            id: 'test',
                            label: t.webhooks.actionTest,
                            icon: <Send className="h-3.5 w-3.5" />,
                            disabled: !canManage || testingId === hook.id,
                            onClick: () => void handleSendTest(hook),
                          },
                          {
                            id: 'edit',
                            label: t.webhooks.actionEdit,
                            icon: <Edit3 className="h-3.5 w-3.5" />,
                            disabled: !canManage,
                            onClick: () => openEditDrawer(hook),
                          },
                          {
                            id: 'toggle',
                            label: t.webhooks.actionToggle,
                            icon: hook.enabled ? (
                              <PauseCircle className="h-3.5 w-3.5" />
                            ) : (
                              <PlayCircle className="h-3.5 w-3.5" />
                            ),
                            disabled: !canManage,
                            onClick: () => void handleToggleEnabled(hook),
                          },
                          {
                            id: 'delete',
                            label: t.webhooks.actionDelete,
                            icon: <Trash2 className="h-3.5 w-3.5" />,
                            danger: true,
                            disabled: !canManage,
                            onClick: () => setDeleteTarget(hook),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <TablePagination
          page={hooksPag.page}
          pageSize={hooksPag.pageSize}
          totalItems={hooksPag.totalItems}
          totalPages={hooksPag.totalPages}
          onPageChange={hooksPag.setPage}
          onPageSizeChange={hooksPag.setPageSize}
        />
      </SectionCard>
    </>
  );
}
