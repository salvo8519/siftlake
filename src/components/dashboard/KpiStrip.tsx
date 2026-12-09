import { AlertTriangle, Database, HardDrive, Play, Workflow } from 'lucide-react';
import { StatCard } from '../ui';
import type { UseDashboardModel } from './useDashboard';

export function KpiStrip({ vm }: { vm: UseDashboardModel }) {
  const { locale, t, dateFmt, kpis, onNavigate } = vm;
  return (
    <>
      {/* KPI Strip — Flat Material single-elevation */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard
          label={t.dashboard.kpiActiveSources}
          icon={<Workflow className="h-4 w-4" />}
          value={
            <span className="font-mono">
              {kpis?.activeSources ?? 0}
              <span className="text-sm font-normal text-slate-400 dark:text-slate-500">
                {' '}
                / {kpis?.totalSources ?? 0}
              </span>
            </span>
          }
        />

        <StatCard
          label={t.dashboard.kpiSuccessRate}
          icon={<Play className="h-4 w-4" />}
          tone={(kpis?.successRatePct ?? 100) >= 95 ? 'success' : 'warning'}
          value={<span className="font-mono">{kpis?.successRatePct ?? 100}%</span>}
          subValue={<span className="font-mono">{kpis?.totalRuns ?? 0} run</span>}
        />

        <StatCard
          label={t.dashboard.kpiDatasetRows}
          icon={<Database className="h-4 w-4" />}
          onClick={() => onNavigate('datasets')}
          value={<span className="font-mono">{(kpis?.totalDatasetRows ?? 0).toLocaleString(dateFmt)}</span>}
          subValue={
            <span className="font-mono">
              {kpis?.populatedDatasetsCount ?? 0} / {kpis?.datasetsCount ?? 0}{' '}
              {locale === 'it' ? 'dataset attivi' : 'active datasets'}
            </span>
          }
        />

        <StatCard
          label={t.dashboard.kpiOpenQuarantine}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone={(kpis?.openQuarantine ?? 0) > 0 ? 'warning' : 'default'}
          onClick={() => onNavigate('quarantine')}
          value={<span className="font-mono">{kpis?.openQuarantine ?? 0}</span>}
          subValue={
            <span className="font-mono">
              {kpis?.resolvedQuarantine ?? 0} {locale === 'it' ? 'risolte' : 'resolved'} ·{' '}
              {kpis?.ignoredQuarantine ?? 0} {locale === 'it' ? 'ignorate' : 'ignored'}
            </span>
          }
        />

        <StatCard
          className="col-span-2 lg:col-span-1"
          label={t.dashboard.kpiRustfsObjects}
          icon={<HardDrive className="h-4 w-4" />}
          value={<span className="font-mono">{kpis?.rustfsObjectCount ?? 0}</span>}
          subValue={
            <span className="font-mono">
              {locale === 'it' ? 'Qualità' : 'Quality'} {kpis?.dataQualityPct ?? 100}%
            </span>
          }
        />
      </div>
    </>
  );
}
