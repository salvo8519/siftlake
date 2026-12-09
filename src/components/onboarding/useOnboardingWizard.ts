import { type ChangeEvent, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type {
  ColumnMappingRule,
  ConnectorType,
  InferredSchemaResult,
  MappingPreviewResult,
  SourceFormat,
} from '../../types/collector';
import { inferSourceFormatFromFilename, WIZARD_CONNECTOR_OPTIONS } from '../shared/connectorMetadata';
import { useToast } from '../ui';
import type { OnboardingWizardModalProps } from './shared';

export function useOnboardingWizard({ open, onClose, onNavigate, onCompleted }: OnboardingWizardModalProps) {
  const { authFetch } = useAuth();
  const { locale } = useI18n();
  const { pushToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<number>(1);
  const [connector, setConnector] = useState<ConnectorType>('local_dir');
  const [endpointOrPath, setEndpointOrPath] = useState<string>('./data/incoming');
  const [testingConnector, setTestingConnector] = useState<boolean>(false);
  const [connectorTestResult, setConnectorTestResult] = useState<{
    ok: boolean;
    summary: string;
    latencyMs: number;
  } | null>(null);

  // Step 2: Sample file
  const [sampleFilename, setSampleFilename] = useState<string>('');
  const [sampleContent, setSampleContent] = useState<string>('');
  const [sampleFormat, setSampleFormat] = useState<SourceFormat>('csv');
  const [inferring, setInferring] = useState<boolean>(false);

  // Step 3: Schema
  const [inferred, setInferred] = useState<InferredSchemaResult | null>(null);
  const [schemaId, setSchemaId] = useState<string>('');
  const [schemaName, setSchemaName] = useState<string>('');
  const [sourceId, setSourceId] = useState<string>('');
  const [sourceName, setSourceName] = useState<string>('');
  const [creatingResources, setCreatingResources] = useState<boolean>(false);
  const [resourcesCreated, setResourcesCreated] = useState<boolean>(false);

  // Step 4: Mapping & Live Preview
  const [mappings, setMappings] = useState<ColumnMappingRule[]>([]);
  const [preview, setPreview] = useState<MappingPreviewResult | null>(null);
  const [loadingPreview, setLoadingPreview] = useState<boolean>(false);

  // Step 5: Execute
  const [executing, setExecuting] = useState<boolean>(false);
  const [execSummary, setExecSummary] = useState<{
    runId: string;
    status: string;
    valid: number;
    quarantined: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedConnMeta = useMemo(
    () => WIZARD_CONNECTOR_OPTIONS.find((c) => c.type === connector) ?? WIZARD_CONNECTOR_OPTIONS[0],
    [connector],
  );

  const isIt = locale === 'it';

  const stepsMeta = [
    { num: 1, label: isIt ? 'Connettore' : 'Connector' },
    { num: 2, label: isIt ? 'File Esempio' : 'Sample File' },
    { num: 3, label: isIt ? 'Schema & Contratto' : 'Schema & Contract' },
    { num: 4, label: isIt ? 'Mapping Live' : 'Live Mapping' },
    { num: 5, label: isIt ? 'Esecuzione' : 'Execute' },
  ];

  const handleTestConnector = async () => {
    setTestingConnector(true);
    setErrorMsg(null);
    try {
      const res = await authFetch('/api/connections/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ service: selectedConnMeta.serviceKey }),
      });
      const body = await res.json().catch(() => ({}));
      const first = Array.isArray(body.results) ? body.results[0] : typeof body.ok === 'boolean' ? body : null;
      if (first) {
        setConnectorTestResult({
          ok: Boolean(first.ok),
          summary: String(first.summary ?? (first.ok ? 'Connessione verificata.' : 'Connessione non raggiungibile.')),
          latencyMs: Number(first.latencyMs ?? 0),
        });
      } else {
        setConnectorTestResult({
          ok: false,
          summary: body.error ?? 'Test non riuscito',
          latencyMs: 0,
        });
      }
    } finally {
      setTestingConnector(false);
    }
  };

  const handleLoadSampleFile = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setInferring(true);
    try {
      const fmt = inferSourceFormatFromFilename(file.name);
      const isBinary = ['xlsx', 'zip', 'pdf'].includes(fmt);
      let content = '';
      if (isBinary) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ''));
          reader.onerror = () => reject(new Error('Errore lettura file'));
          reader.readAsDataURL(file);
        });
        const b64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
        content = `base64:${b64}`;
      } else {
        content = await file.text();
      }
      setSampleFilename(file.name);
      setSampleContent(content);
      setSampleFormat(fmt);

      const res = await authFetch('/api/schemas/infer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name, content, format: fmt }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(body.error ?? `HTTP ${res.status}`);
        return;
      }
      const inf = body.inferred as InferredSchemaResult;
      const suffix = Math.floor(100 + Math.random() * 900);
      setInferred(inf);
      setSchemaId(`${inf.suggestedId}_${suffix}`);
      setSchemaName(inf.suggestedName);
      setSourceId(`src_${inf.suggestedId}_${suffix}`);
      setSourceName(`${inf.suggestedName} (${connector.toUpperCase()})`);
      setMappings(
        inf.fields.map((f) => {
          const sug = inf.suggestedMappings.find((m) => m.targetField === f.name);
          return (
            sug ?? {
              sourceColumn: f.name,
              targetField: f.name,
              transform: f.type === 'date' ? 'eu_date' : f.type === 'decimal' ? 'eu_decimal' : 'trim',
            }
          );
        }),
      );
      setResourcesCreated(false);
      setStep(3);
    } finally {
      setInferring(false);
      ev.target.value = '';
    }
  };

  const handleLoadQuickExampleCsv = async () => {
    setErrorMsg(null);
    setInferring(true);
    try {
      const sampleCsv = [
        'codice_ordine;cliente;importo_eur;data_ordine;stato',
        'ORD-2026-001;Azienda Alfa Srl;1.450,50;12/03/2026;CONFERMATO',
        'ORD-2026-002;Beta Logistica Spa;890,00;15/03/2026;IN_ATTESA',
        'ORD-2026-003;Gamma Tech Srl;3.210,75;18/03/2026;CONFERMATO',
      ].join('\n');
      setSampleFilename('ordini_esempio.csv');
      setSampleContent(sampleCsv);
      setSampleFormat('csv');

      const res = await authFetch('/api/schemas/infer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: 'ordini_esempio.csv', content: sampleCsv, format: 'csv' }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(body.error ?? `HTTP ${res.status}`);
        return;
      }
      const inf = body.inferred as InferredSchemaResult;
      const suffix = Math.floor(100 + Math.random() * 900);
      setInferred(inf);
      setSchemaId(`${inf.suggestedId}_${suffix}`);
      setSchemaName(inf.suggestedName);
      setSourceId(`src_${inf.suggestedId}_${suffix}`);
      setSourceName(`${inf.suggestedName} (${connector.toUpperCase()})`);
      setMappings(
        inf.fields.map((f) => {
          const sug = inf.suggestedMappings.find((m) => m.targetField === f.name);
          return (
            sug ?? {
              sourceColumn: f.name,
              targetField: f.name,
              transform: f.type === 'date' ? 'eu_date' : f.type === 'decimal' ? 'eu_decimal' : 'trim',
            }
          );
        }),
      );
      setResourcesCreated(false);
      setStep(3);
    } finally {
      setInferring(false);
    }
  };

  const runLiveMappingPreview = async (targetSourceId: string, rules: ColumnMappingRule[]) => {
    setLoadingPreview(true);
    setErrorMsg(null);
    try {
      const res = await authFetch(`/api/sources/${encodeURIComponent(targetSourceId)}/mapping/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mappings: rules,
          sampleContent,
          sampleFileName: sampleFilename,
          sampleFormat,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(body.error ?? `HTTP ${res.status}`);
        return;
      }
      setPreview(body.preview as MappingPreviewResult);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleProvisionSchemaAndSource = async () => {
    if (!inferred) return;
    setCreatingResources(true);
    setErrorMsg(null);
    try {
      const cleanSchemaId = schemaId
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '_');
      const cleanSourceId = sourceId
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '_');

      if (!resourcesCreated) {
        const schemaRes = await authFetch('/api/schemas', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: cleanSchemaId,
            name: schemaName.trim() || cleanSchemaId,
            description: `Creato via Onboarding Wizard da ${sampleFilename}`,
            primaryKey: inferred.primaryKey,
            fields: inferred.fields,
            driftPolicy: 'IGNORE_EXTRA',
            qualityGate: { maxQuarantinePct: 100, minRows: 0, duplicateStrategy: 'last_wins' },
          }),
        });
        const schemaBody = await schemaRes.json().catch(() => ({}));
        if (!schemaRes.ok && schemaRes.status !== 409) {
          setErrorMsg(schemaBody.error ?? `Schema HTTP ${schemaRes.status}`);
          return;
        }

        const srcRes = await authFetch('/api/sources', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: cleanSourceId,
            name: sourceName.trim() || cleanSourceId,
            description: `Pipeline guidata da ${sampleFilename}`,
            connector,
            format: sampleFormat,
            targetTable: cleanSchemaId,
            schedule: '0 */6 * * *',
            endpointOrPath: endpointOrPath.trim() || sampleFilename,
            batchSize: 500,
            enabled: true,
            initialPayload: sampleContent,
          }),
        });
        const srcBody = await srcRes.json().catch(() => ({}));
        if (!srcRes.ok && srcRes.status !== 409) {
          setErrorMsg(srcBody.error ?? `Source HTTP ${srcRes.status}`);
          return;
        }
        setSchemaId(cleanSchemaId);
        setSourceId(cleanSourceId);
        setResourcesCreated(true);
      }

      setStep(4);
      await runLiveMappingPreview(cleanSourceId, mappings);
    } finally {
      setCreatingResources(false);
    }
  };

  const handleSaveMappingAndExecute = async () => {
    setExecuting(true);
    setErrorMsg(null);
    try {
      const saveMapRes = await authFetch(`/api/sources/${encodeURIComponent(sourceId)}/mapping`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mappings }),
      });
      if (!saveMapRes.ok) {
        const b = await saveMapRes.json().catch(() => ({}));
        setErrorMsg(b.error ?? 'Salvataggio mapping fallito');
        return;
      }

      const runRes = await authFetch(`/api/sources/${encodeURIComponent(sourceId)}/run`, {
        method: 'POST',
      });
      const runBody = await runRes.json().catch(() => ({}));
      if (!runRes.ok) {
        setErrorMsg(runBody.error ?? `Run HTTP ${runRes.status}`);
        return;
      }
      const ex = runBody.execution;
      const runRecord = runBody.run;
      setExecSummary({
        runId: String(ex?.runId ?? runRecord?.run_id ?? 'run'),
        status: String(ex?.status ?? runRecord?.status ?? 'SUCCESS'),
        valid: Number(ex?.rowsValid ?? runRecord?.rows_valid ?? preview?.validCount ?? 0),
        quarantined: Number(ex?.rowsQuarantined ?? runRecord?.rows_quarantined ?? preview?.quarantinedCount ?? 0),
      });
      setStep(5);
      pushToast(
        'success',
        isIt
          ? `Pipeline '${sourceId}' creata ed eseguita con successo.`
          : `Pipeline '${sourceId}' created and executed.`,
      );
      onCompleted?.();
    } finally {
      setExecuting(false);
    }
  };

  return {
    authFetch,
    locale,
    pushToast,
    fileInputRef,
    step,
    setStep,
    connector,
    setConnector,
    endpointOrPath,
    setEndpointOrPath,
    testingConnector,
    setTestingConnector,
    connectorTestResult,
    setConnectorTestResult,
    sampleFilename,
    setSampleFilename,
    sampleContent,
    setSampleContent,
    sampleFormat,
    setSampleFormat,
    inferring,
    setInferring,
    inferred,
    setInferred,
    schemaId,
    setSchemaId,
    schemaName,
    setSchemaName,
    sourceId,
    setSourceId,
    sourceName,
    setSourceName,
    creatingResources,
    setCreatingResources,
    resourcesCreated,
    setResourcesCreated,
    mappings,
    setMappings,
    preview,
    setPreview,
    loadingPreview,
    setLoadingPreview,
    executing,
    setExecuting,
    execSummary,
    setExecSummary,
    errorMsg,
    setErrorMsg,
    selectedConnMeta,
    isIt,
    stepsMeta,
    handleTestConnector,
    handleLoadSampleFile,
    handleLoadQuickExampleCsv,
    runLiveMappingPreview,
    handleProvisionSchemaAndSource,
    handleSaveMappingAndExecute,
    open,
    onClose,
    onNavigate,
    onCompleted,
  };
}

export type UseOnboardingWizardModel = ReturnType<typeof useOnboardingWizard>;

/** View model after the render guard: open are loaded. */
export type UseOnboardingWizardReadyModel = Omit<UseOnboardingWizardModel, 'open'> & {
  open: NonNullable<UseOnboardingWizardModel['open']>;
};
