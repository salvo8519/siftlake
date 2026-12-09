import { CONNECTOR_TABS } from '../shared/connectorMetadata';
import type { UseConnectionsReadyModel } from './useConnections';

/** One labelled row of connector tabs (source connectors or platform infrastructure), with the last test result per tab. */
export function ConnectorTabGroup({
  vm,
  group,
  label,
  labelClassName,
}: {
  vm: UseConnectionsReadyModel;
  group: 'source' | 'infra';
  label: string;
  labelClassName: string;
}) {
  const { locale, activeTab, setActiveTab, testResults } = vm;
  return (
    <div>
      <p className={`mb-1.5 text-[10px] font-semibold uppercase tracking-wider ${labelClassName}`}>{label}</p>
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#eef2f6] dark:bg-[#0f141a] border border-[#dde3ec] dark:border-[#293545] p-1">
        {CONNECTOR_TABS.filter((tab) => tab.group === group).map((tab) => {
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
  );
}
