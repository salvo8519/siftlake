import { formatBytes } from '../../utils/formatters';
import { Button, DetailCodeBlock, DetailField, DetailGrid, DetailSection, RightDrawer } from '../ui';
import type { UseExecutionsModel } from './useExecutions';

export function RawObjectInspectorDrawer({ vm }: { vm: UseExecutionsModel }) {
  const { locale, t, isIt, dateFmt, inspectingObject, setInspectingObject } = vm;
  return (
    <>
      {/* Read-only S3 Raw Object Inspector */}
      <RightDrawer
        open={Boolean(inspectingObject)}
        onClose={() => setInspectingObject(null)}
        title={inspectingObject?.filename ?? (isIt ? 'Oggetto Archivio S3' : 'S3 Archive Object')}
        subtitle={inspectingObject?.source_id}
        footer={
          <Button variant="secondary" onClick={() => setInspectingObject(null)}>
            {t.common.close}
          </Button>
        }
      >
        {inspectingObject && (
          <div className="space-y-5">
            <DetailSection title={isIt ? 'Metadati Oggetto' : 'Object Metadata'} noDivider={!inspectingObject.preview}>
              <DetailGrid>
                <DetailField
                  label="URI S3"
                  value={inspectingObject.uri}
                  mono
                  copyValue={inspectingObject.uri}
                  fullWidth
                />
                <DetailField label="Bucket" value={inspectingObject.bucket} mono />
                <DetailField label={t.sources.colSource} value={inspectingObject.source_id} mono />
                <DetailField
                  label={isIt ? 'ID Esecuzione' : 'Run ID'}
                  value={inspectingObject.run_id}
                  mono
                  copyValue={inspectingObject.run_id}
                  fullWidth
                />
                <DetailField
                  label={isIt ? 'Dimensione' : 'Size'}
                  value={formatBytes(inspectingObject.sizeBytes, locale)}
                  mono
                />
                <DetailField
                  label={isIt ? 'Archiviato il' : 'Uploaded At'}
                  value={new Date(inspectingObject.uploadedAt).toLocaleString(dateFmt)}
                  mono
                />
                <DetailField
                  label="SHA-256"
                  value={inspectingObject.sha256}
                  mono
                  copyValue={inspectingObject.sha256}
                  fullWidth
                />
              </DetailGrid>
            </DetailSection>
            {inspectingObject.preview && (
              <DetailSection title={isIt ? 'Anteprima Contenuto' : 'Content Preview'} noDivider>
                <DetailCodeBlock content={inspectingObject.preview} />
              </DetailSection>
            )}
          </div>
        )}
      </RightDrawer>
    </>
  );
}
