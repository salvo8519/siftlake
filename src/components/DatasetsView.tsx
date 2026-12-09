import { Download, GitBranch } from 'lucide-react';
import { DatasetSchemaDrawer } from './datasets/DatasetSchemaDrawer';
import { DatasetsTable } from './datasets/DatasetsTable';
import { RecordInspectorDrawer } from './datasets/RecordInspectorDrawer';
import { useDatasets } from './datasets/useDatasets';
import { Button, PageHeader } from './ui';

export function DatasetsView({ refreshSignal }: { refreshSignal: number }) {
  const vm = useDatasets({ refreshSignal });
  const { locale, t, activeDatasetId, activeTotal, exporting, openColumnLineage, handleExport } = vm;

  return (
    <div className="space-y-4">
      <PageHeader
        title={t.datasets.heading}
        subtitle={t.datasets.subtitle}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={!activeDatasetId}
              icon={<GitBranch className="h-3.5 w-3.5" />}
              onClick={() => void openColumnLineage()}
            >
              {locale === 'it' ? 'Tracciabilità Colonne' : 'Column Lineage'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={activeTotal === 0 || exporting}
              icon={<Download className="h-3.5 w-3.5" />}
              onClick={() => void handleExport('csv')}
            >
              {t.common.exportCsv}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={activeTotal === 0 || exporting}
              icon={<Download className="h-3.5 w-3.5" />}
              onClick={() => void handleExport('json')}
            >
              {t.common.exportJson}
            </Button>
          </>
        }
      />

      <DatasetsTable vm={vm} />

      <DatasetSchemaDrawer vm={vm} />

      <RecordInspectorDrawer vm={vm} />
    </div>
  );
}
