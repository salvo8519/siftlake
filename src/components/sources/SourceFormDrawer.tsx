import { type FormEvent, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type {
  CollectorSourceRecord,
  ConnectorType,
  DatasetSchemaRecord,
  SourceFormat,
  TargetTableType,
} from '../../types/collector';
import { SOURCE_CONNECTOR_CATALOG, SOURCE_FORMAT_OPTIONS } from '../shared/connectorMetadata';
import { Button, FormInput, FormSelect, FormTextarea, RightDrawer, useToast } from '../ui';

interface SourceFormDrawerProps {
  open: boolean;
  editingSource: CollectorSourceRecord | null;
  schemas: DatasetSchemaRecord[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function SourceFormDrawer({ open, editingSource, schemas, onClose, onSaved }: SourceFormDrawerProps) {
  const { authFetch } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();

  const [fId, setFId] = useState('');
  const [fName, setFName] = useState('');
  const [fDesc, setFDesc] = useState('');
  const [fConnector, setFConnector] = useState<ConnectorType>('sftp');
  const [fFormat, setFFormat] = useState<SourceFormat>('csv');
  const [fTarget, setFTarget] = useState<TargetTableType>('');
  const [fSchedule, setFSchedule] = useState('0 */6 * * *');
  const [fEndpoint, setFEndpoint] = useState('/upload/feed_latest.csv');
  const [fBatchSize, setFBatchSize] = useState(500);
  const [fEnabled, setFEnabled] = useState(true);
  const [fInitialPayload, setFInitialPayload] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [savingSource, setSavingSource] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingSource) {
      setFId(editingSource.id);
      setFName(editingSource.name);
      setFDesc(editingSource.description);
      setFConnector(editingSource.connector);
      setFFormat(editingSource.format);
      setFTarget(editingSource.targetTable);
      setFSchedule(editingSource.schedule);
      setFEndpoint(editingSource.endpointOrPath);
      setFBatchSize(editingSource.batchSize);
      setFEnabled(editingSource.enabled);
    } else {
      setFId('');
      setFName('');
      setFDesc('');
      setFConnector('sftp');
      setFFormat('csv');
      setFTarget(schemas[0]?.id ?? '');
      setFSchedule('0 */6 * * *');
      setFEndpoint('/upload/feed_custom.csv');
      setFBatchSize(500);
      setFEnabled(true);
    }
    setFInitialPayload('');
    setFormError(null);
  }, [open, editingSource, schemas]);

  const handleSaveSource = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSource(true);
    setFormError(null);
    try {
      const url = editingSource ? `/api/sources/${encodeURIComponent(editingSource.id)}` : '/api/sources';
      const method = editingSource ? 'PUT' : 'POST';
      const payload = editingSource
        ? {
            name: fName,
            description: fDesc,
            connector: fConnector,
            format: fFormat,
            targetTable: fTarget,
            schedule: fSchedule,
            endpointOrPath: fEndpoint,
            batchSize: fBatchSize,
            enabled: fEnabled,
          }
        : {
            id: fId,
            name: fName,
            description: fDesc,
            connector: fConnector,
            format: fFormat,
            targetTable: fTarget,
            schedule: fSchedule,
            endpointOrPath: fEndpoint,
            batchSize: fBatchSize,
            enabled: fEnabled,
            initialPayload: fInitialPayload.trim() || undefined,
          };

      const res = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(body.error ?? `HTTP ${res.status}`);
        return;
      }
      onClose();
      pushToast('success', editingSource ? `${fName} aggiornata.` : `${fName} creata.`);
      await onSaved();
    } finally {
      setSavingSource(false);
    }
  };

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={editingSource ? t.sources.drawerEditTitle : t.sources.drawerCreateTitle}
      subtitle={editingSource ? t.sources.drawerEditSubtitle : t.sources.drawerCreateSubtitle}
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form="source-crud-form" variant="primary" loading={savingSource}>
            {savingSource ? t.common.saving : t.common.save}
          </Button>
        </div>
      }
    >
      <form id="source-crud-form" onSubmit={(e) => void handleSaveSource(e)} className="space-y-4">
        {formError && (
          <div className="rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
            {formError}
          </div>
        )}

        {!editingSource && (
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldId}</span>
            <FormInput
              type="text"
              required
              value={fId}
              onChange={(e) => setFId(e.target.value)}
              placeholder="ordini_sftp"
              className="font-mono"
            />
          </label>
        )}

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldName}</span>
          <FormInput type="text" required value={fName} onChange={(e) => setFName(e.target.value)} />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldDesc}</span>
          <FormInput type="text" value={fDesc} onChange={(e) => setFDesc(e.target.value)} />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldConnector}</span>
            <FormSelect value={fConnector} onChange={(e) => setFConnector(e.target.value as ConnectorType)}>
              {SOURCE_CONNECTOR_CATALOG.map((opt) => (
                <option key={opt.type} value={opt.type}>
                  {opt.selectLabel}
                </option>
              ))}
            </FormSelect>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldFormat}</span>
            <FormSelect value={fFormat} onChange={(e) => setFFormat(e.target.value as SourceFormat)}>
              {SOURCE_FORMAT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </FormSelect>
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldTarget}</span>
          <FormSelect
            value={fTarget}
            onChange={(e) => setFTarget(e.target.value as TargetTableType)}
            className="font-mono"
          >
            {schemas.length > 0 ? (
              schemas.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.id} — {sc.name} (v{sc.version})
                </option>
              ))
            ) : (
              <option value="">{locale === 'it' ? 'Nessuno schema registrato' : 'No registered schemas'}</option>
            )}
            {schemas.length > 0 && !schemas.some((sc) => sc.id === fTarget) && fTarget && (
              <option value={fTarget}>{fTarget}</option>
            )}
          </FormSelect>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldSchedule}</span>
            <FormInput
              type="text"
              required
              value={fSchedule}
              onChange={(e) => setFSchedule(e.target.value)}
              className="font-mono"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldBatchSize}</span>
            <FormInput
              type="number"
              min={10}
              max={50000}
              value={fBatchSize}
              onChange={(e) => setFBatchSize(Number(e.target.value))}
              className="font-mono tabular-nums"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.fieldEndpoint}</span>
          <FormInput
            type="text"
            value={fEndpoint}
            onChange={(e) => setFEndpoint(e.target.value)}
            className="font-mono"
          />
        </label>

        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={fEnabled}
            onChange={(e) => setFEnabled(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 dark:border-[#293545] text-blue-700"
          />
          <span>{t.sources.fieldEnabled}</span>
        </label>

        {!editingSource && (
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {t.sources.fieldInitialPayload}
            </span>
            <FormTextarea
              rows={5}
              value={fInitialPayload}
              onChange={(e) => setFInitialPayload(e.target.value)}
              className="font-mono text-[11px]"
            />
          </label>
        )}
      </form>
    </RightDrawer>
  );
}
