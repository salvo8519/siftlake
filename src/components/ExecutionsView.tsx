import { Activity, AlertTriangle, CheckCircle2, HardDrive, Play, RefreshCw } from 'lucide-react';
import { formatEngineComponent } from '../utils/formatters';
import { ExecutionsMonitor } from './executions/ExecutionsMonitor';
import { RawObjectInspectorDrawer } from './executions/RawObjectInspectorDrawer';
import { RunInspectorDrawer } from './executions/RunInspectorDrawer';
import { statusClass } from './executions/shared';
import { useExecutions } from './executions/useExecutions';
import {
  Button,
  ConfirmModal,
  DetailCodeBlock,
  DetailField,
  DetailGrid,
  DetailSection,
  DetailStatus,
  PageHeader,
  RightDrawer,
  SectionCard,
  StatCard,
} from './ui';

export function ExecutionsView({ refreshSignal }: { refreshSignal: number }) {
  const vm = useExecutions({ refreshSignal });
  const {
    locale,
    t,
    isIt,
    dateFmt,
    canRun,
    runningAll,
    confirmRunAllOpen,
    setConfirmRunAllOpen,
    lastExecutions,
    setLastExecutions,
    inspectingLog,
    setInspectingLog,
    loadData,
    handleConfirmRunAll,
    stats,
  } = vm;

  return (
    <div className="space-y-5">
      <PageHeader
        title={t.titles.executions}
        subtitle={
          isIt
            ? 'Monitoraggio esecuzioni, archivio raw S3 immutabile e log strutturati del motore di raccolta.'
            : 'Execution ledger, immutable raw S3 archive, and structured collector engine logs.'
        }
        actions={
          <>
            <Button variant="secondary" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => void loadData()}>
              {t.common.refresh}
            </Button>
            {canRun && (
              <Button
                variant="primary"
                disabled={runningAll}
                icon={<Play className="h-3.5 w-3.5" />}
                onClick={() => setConfirmRunAllOpen(true)}
              >
                {isIt ? 'Esegui tutte' : 'Run all'}
              </Button>
            )}
          </>
        }
      />

      {/* Execution KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label={isIt ? 'Esecuzioni registrate' : 'Recorded Runs'}
          icon={<Activity className="h-4 w-4" />}
          value={<span className="font-mono">{stats.total.toLocaleString(dateFmt)}</span>}
        />
        <StatCard
          label={isIt ? 'Completate' : 'Completed'}
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="success"
          value={<span className="font-mono">{stats.success.toLocaleString(dateFmt)}</span>}
        />
        <StatCard
          label={isIt ? 'Parziali / Fallite' : 'Partial / Failed'}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone={stats.anomalies > 0 ? 'warning' : 'default'}
          value={<span className="font-mono">{stats.anomalies.toLocaleString(dateFmt)}</span>}
        />
        <StatCard
          label={isIt ? 'File archiviati S3' : 'Archived S3 Files'}
          icon={<HardDrive className="h-4 w-4" />}
          value={<span className="font-mono">{stats.archives.toLocaleString(dateFmt)}</span>}
        />
      </div>

      {/* Latest Manual Batch Banner */}
      {lastExecutions.length > 0 && (
        <SectionCard
          title={t.sources.lastExecTitle}
          actions={
            <button
              type="button"
              onClick={() => setLastExecutions([])}
              className="text-[11px] text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200"
            >
              {t.common.close}
            </button>
          }
        >
          <div className="-my-1 divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
            {lastExecutions.map((ex) => (
              <div key={ex.runId} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-xs">
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{ex.sourceId}</span>
                  <span className={`font-semibold ${statusClass(ex.status)}`}>{ex.status}</span>
                  <span className="text-slate-400 dark:text-slate-500">{ex.runId.slice(0, 8)}</span>
                </div>
                <span className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {ex.stages[ex.stages.length - 1]?.detail ?? ''}
                </span>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      <ExecutionsMonitor vm={vm} />

      {/* Safe Confirmation Modal for Manual Bulk Execution */}
      <ConfirmModal
        open={confirmRunAllOpen}
        onClose={() => setConfirmRunAllOpen(false)}
        onConfirm={() => void handleConfirmRunAll()}
        title={isIt ? 'Eseguire tutte le sorgenti attive?' : 'Run all active sources?'}
        description={
          isIt
            ? 'Questa operazione avvia manualmente il ciclo completo di estrazione, validazione e archiviazione raw su tutte le sorgenti attive.'
            : 'This will manually trigger the full extraction, validation, and raw archiving cycle across all active sources.'
        }
        confirmLabel={isIt ? 'Avvia esecuzione' : 'Start execution'}
        cancelLabel={t.common.cancel}
        tone="primary"
        busy={runningAll}
      />

      <RunInspectorDrawer vm={vm} />

      <RawObjectInspectorDrawer vm={vm} />

      {/* Read-only Engine Log Inspector */}
      <RightDrawer
        open={Boolean(inspectingLog)}
        onClose={() => setInspectingLog(null)}
        title={isIt ? 'Dettaglio Log Motore' : 'Engine Log Entry'}
        subtitle={
          inspectingLog
            ? `${formatEngineComponent(String(inspectingLog.component ?? ''), locale)} · ${String(inspectingLog.level ?? 'info').toUpperCase()}`
            : undefined
        }
        footer={
          <Button variant="secondary" onClick={() => setInspectingLog(null)}>
            {t.common.close}
          </Button>
        }
      >
        {inspectingLog &&
          (() => {
            const lvl = String(inspectingLog.level ?? 'info').toLowerCase();
            return (
              <div className="space-y-5">
                <DetailSection title={isIt ? 'Evento' : 'Event'}>
                  <DetailGrid>
                    <DetailField
                      label={isIt ? 'Data / Ora' : 'Timestamp'}
                      value={
                        inspectingLog.timestamp
                          ? new Date(String(inspectingLog.timestamp)).toLocaleString(dateFmt)
                          : undefined
                      }
                      mono
                    />
                    <DetailField
                      label={isIt ? 'Livello' : 'Level'}
                      value={
                        <DetailStatus
                          tone={lvl === 'error' ? 'red' : lvl === 'warn' ? 'amber' : 'blue'}
                          label={lvl.toUpperCase()}
                        />
                      }
                    />
                    <DetailField
                      label={isIt ? 'Componente' : 'Component'}
                      value={formatEngineComponent(String(inspectingLog.component ?? ''), locale)}
                    />
                    <DetailField label={t.sources.colSource} value={String(inspectingLog.source_id ?? '—')} mono />
                  </DetailGrid>
                </DetailSection>
                <DetailSection title={isIt ? 'Messaggio & Payload Completo' : 'Message & Full Event'} noDivider>
                  <DetailCodeBlock
                    label={isIt ? 'Messaggio' : 'Message'}
                    content={String(inspectingLog.msg ?? '')}
                    maxHeightClass="max-h-40"
                  />
                  <div className="pt-2">
                    <DetailCodeBlock label="JSON" content={JSON.stringify(inspectingLog, null, 2)} />
                  </div>
                </DetailSection>
              </div>
            );
          })()}
      </RightDrawer>
    </div>
  );
}
