import { Plug, RotateCcw, Save } from 'lucide-react';
import { FtpPanel } from './connections/FtpPanel';
import { HttpGetPanel } from './connections/HttpGetPanel';
import { LocalDirPanel } from './connections/LocalDirPanel';
import { ObservabilityPanel } from './connections/ObservabilityPanel';
import { PostgresPanel } from './connections/PostgresPanel';
import { RustfsPanel } from './connections/RustfsPanel';
import { S3BucketPanel } from './connections/S3BucketPanel';
import { SftpPanel } from './connections/SftpPanel';
import { SqlQueryPanel } from './connections/SqlQueryPanel';
import { useConnections } from './connections/useConnections';
import { WebhookPushPanel } from './connections/WebhookPushPanel';
import { CONNECTOR_TABS } from './shared/connectorMetadata';
import { Button, ConfirmModal, PageHeader, SectionCard, TablePagination } from './ui';
import { WebhooksObservabilityPanel } from './WebhooksObservabilityPanel';

export function ConnectionsView() {
  const vm = useConnections();
  const {
    t,
    locale,
    isViewer,
    config,
    activeTab,
    setActiveTab,
    loading,
    saving,
    testingKey,
    testResults,
    resetModalOpen,
    setResetModalOpen,
    diagPag,
    saveConfig,
    resetDefaults,
    testService,
    testAllServices,
    currentTabMeta,
    activeTestResult,
    currentTabLabel,
  } = vm;

  if (loading || !config) {
    return (
      <div className="rounded-lg border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] p-6 text-xs text-slate-500 dark:text-slate-400">
        {t.connections.loading}
      </div>
    );
  }
  const ready = { ...vm, config };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t.connections.heading}
        subtitle={t.connections.subtitle}
        actions={
          <>
            <Button
              variant="primary"
              size="sm"
              loading={saving}
              disabled={isViewer}
              icon={<Save className="h-3.5 w-3.5" />}
              onClick={() => void saveConfig(false)}
            >
              {saving ? t.connections.savingBtn : t.connections.saveBtn}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={testingKey !== null}
              icon={<Plug className="h-3.5 w-3.5" />}
              onClick={() => void testAllServices()}
            >
              {testingKey === 'all' ? t.connections.testingBtn : t.connections.testAllBtn}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={saving || isViewer}
              icon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={() => setResetModalOpen(true)}
            >
              {t.connections.resetBtn}
            </Button>
          </>
        }
      />

      {isViewer && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/35 px-4 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-300">
          {t.connections.viewerReadOnly}
        </div>
      )}

      <SectionCard bodyClassName="p-5">
        <div className="space-y-3">
          <div>
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
              {locale === 'it' ? 'Connettori Sorgente (Ingresso)' : 'Source Connectors (Inbound)'}
            </p>
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#eef2f6] dark:bg-[#0f141a] border border-[#dde3ec] dark:border-[#293545] p-1">
              {CONNECTOR_TABS.filter((tab) => tab.group === 'source').map((tab) => {
                const tr = tab.testKey ? testResults[tab.testKey] : undefined;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white dark:bg-[#1e2733] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <span>{locale === 'it' ? tab.labelIt : tab.labelEn}</span>
                    {tr && (
                      <span
                        className={`ml-2 font-mono text-[11px] ${
                          tr.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {tr.ok ? 'OK' : 'ERR'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {locale === 'it' ? 'Infrastruttura & Destinazioni' : 'Platform Infrastructure & Targets'}
            </p>
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#eef2f6] dark:bg-[#0f141a] border border-[#dde3ec] dark:border-[#293545] p-1">
              {CONNECTOR_TABS.filter((tab) => tab.group === 'infra').map((tab) => {
                const tr = tab.testKey ? testResults[tab.testKey] : undefined;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white dark:bg-[#1e2733] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <span>{locale === 'it' ? tab.labelIt : tab.labelEn}</span>
                    {tr && (
                      <span
                        className={`ml-2 font-mono text-[11px] ${
                          tr.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {tr.ok ? 'OK' : 'ERR'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-5">
          <SftpPanel vm={ready} />

          <HttpGetPanel vm={ready} />

          <LocalDirPanel vm={ready} />

          <SqlQueryPanel vm={ready} />

          <S3BucketPanel vm={ready} />

          <FtpPanel vm={ready} />

          <WebhookPushPanel vm={ready} />

          <PostgresPanel vm={ready} />

          <RustfsPanel vm={ready} />

          <ObservabilityPanel vm={ready} />

          {activeTab === 'webhooks' && <WebhooksObservabilityPanel />}

          {currentTabMeta.testKey && (
            <div className="mt-5 flex flex-col gap-3 border-t border-[#e9eef5] dark:border-[#1e2836] pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-slate-600 dark:text-slate-300">
                {activeTestResult ? (
                  <span>
                    <span
                      className={`font-mono font-semibold ${
                        activeTestResult.ok
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {activeTestResult.ok ? 'OK' : 'ERROR'}
                    </span>
                    <span className="mx-2 text-slate-300 dark:text-slate-600" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {activeTestResult.latencyMs} ms
                    </span>
                    <span className="mx-2 text-slate-300 dark:text-slate-600" aria-hidden="true">
                      ·
                    </span>
                    <span>{activeTestResult.summary}</span>
                  </span>
                ) : (
                  <span>{t.connections.testHint}</span>
                )}
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={testingKey !== null}
                icon={<Plug className="h-3.5 w-3.5" />}
                onClick={() => void testService(currentTabMeta.testKey!)}
              >
                {testingKey === currentTabMeta.testKey
                  ? t.connections.testingBtn
                  : `${t.connections.testBtnPrefix} ${currentTabLabel}`}
              </Button>
            </div>
          )}
        </div>
      </SectionCard>

      {Object.keys(testResults).length > 0 && (
        <SectionCard title={t.connections.diagnosticsTitle} noPadding overflowHidden>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-2.5">{locale === 'it' ? 'Servizio' : 'Service'}</th>
                  <th className="px-4 py-2.5">{locale === 'it' ? 'Stato' : 'Status'}</th>
                  <th className="px-4 py-2.5">Endpoint</th>
                  <th className="px-4 py-2.5 text-right">{locale === 'it' ? 'Latenza' : 'Latency'}</th>
                  <th className="px-5 py-2.5">{locale === 'it' ? 'Dettaglio' : 'Detail'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {diagPag.pageItems.map((tr) => (
                  <tr key={tr.service} className="hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]">
                    <td className="whitespace-nowrap px-5 py-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {tr.service}
                    </td>
                    <td
                      className={`whitespace-nowrap px-4 py-3 font-mono font-semibold ${
                        tr.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {tr.ok ? 'OK' : 'ERROR'}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">{tr.endpoint}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                      {tr.latencyMs} ms
                    </td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{tr.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePagination
            page={diagPag.page}
            pageSize={diagPag.pageSize}
            totalItems={diagPag.totalItems}
            totalPages={diagPag.totalPages}
            onPageChange={diagPag.setPage}
            onPageSizeChange={diagPag.setPageSize}
          />
        </SectionCard>
      )}

      <ConfirmModal
        open={resetModalOpen}
        title={t.connections.resetConfirmTitle}
        description={t.connections.resetConfirmDesc}
        confirmLabel={t.connections.resetBtn}
        cancelLabel={t.common.cancel}
        tone="danger"
        busy={saving}
        onClose={() => setResetModalOpen(false)}
        onConfirm={() => void resetDefaults()}
      />
    </div>
  );
}
