import { ChangeEvent, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Database,
  Play,
  Plug,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import {
  ActiveSection,
  ColumnMappingRule,
  ConnectionServiceKey,
  ConnectorType,
  InferredSchemaResult,
  MappingPreviewResult,
  SourceFormat,
  TransformOp,
} from '../types/collector';
import { formatRecordPreviewSummary, formatRunStatus, formatTransformLabel } from '../utils/formatters';
import { Button, FormInput, FormSelect, useToast } from './ui';

interface OnboardingWizardModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (section: ActiveSection) => void;
  onCompleted?: () => void;
}

const CONNECTOR_OPTIONS: Array<{
  type: ConnectorType;
  serviceKey: ConnectionServiceKey;
  labelIt: string;
  labelEn: string;
  defaultEndpoint: string;
}> = [
  { type: 'local_dir', serviceKey: 'local_dir', labelIt: 'Directory Locale / File Upload', labelEn: 'Local Directory / File Upload', defaultEndpoint: './data/incoming' },
  { type: 'sftp', serviceKey: 'sftp', labelIt: 'Server SFTP Esterno', labelEn: 'External SFTP Server', defaultEndpoint: '/upload/feed.csv' },
  { type: 'http_get', serviceKey: 'http_get', labelIt: 'Endpoint HTTP / REST GET', labelEn: 'HTTP / REST GET Endpoint', defaultEndpoint: 'https://api.example.org/data.json' },
  { type: 's3_bucket', serviceKey: 's3_bucket', labelIt: 'Bucket S3', labelEn: 'S3 Bucket', defaultEndpoint: 's3://data-bucket/incoming/' },
  { type: 'sql_query', serviceKey: 'sql_query', labelIt: 'Database SQL (PostgreSQL/MySQL)', labelEn: 'SQL Database (PostgreSQL/MySQL)', defaultEndpoint: 'SELECT * FROM public.export_view' },
  { type: 'ftp', serviceKey: 'ftp', labelIt: 'Server FTP / FTPS', labelEn: 'FTP / FTPS Server', defaultEndpoint: '/incoming/export.csv' },
];

function inferFormatFromName(filename: string): SourceFormat {
  const ext = filename.split('.').pop()?.toLowerCase() ?? 'csv';
  if (ext === 'xlsx' || ext === 'xls') return 'xlsx';
  if (ext === 'json') return 'json';
  if (ext === 'jsonl' || ext === 'ndjson') return 'jsonl';
  if (ext === 'xml') return 'xml';
  if (ext === 'txt' || ext === 'tsv') return 'txt';
  if (ext === 'zip') return 'zip';
  if (ext === 'pdf') return 'pdf';
  return 'csv';
}

export function OnboardingWizardModal({
  open,
  onClose,
  onNavigate,
  onCompleted,
}: OnboardingWizardModalProps) {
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
    () => CONNECTOR_OPTIONS.find((c) => c.type === connector) ?? CONNECTOR_OPTIONS[0],
    [connector],
  );

  if (!open) return null;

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
      const first = Array.isArray(body.results)
        ? body.results[0]
        : typeof body.ok === 'boolean'
          ? body
          : null;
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
      const fmt = inferFormatFromName(file.name);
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
      const cleanSchemaId = schemaId.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
      const cleanSourceId = sourceId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');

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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#dde3ec] dark:border-[#293545] px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {isIt ? 'Onboarding Guidato Nuova Pipeline' : 'Guided New Pipeline Onboarding'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {isIt
                ? 'Configura connettore, schema auto-rilevato, mapping live ed esecuzione in 5 passi.'
                : 'Configure connector, auto-discovered schema, live mapping preview, and first run in 5 steps.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-[#1e2733] hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Stepper */}
        <div className="flex items-center gap-1 border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/70 dark:bg-[#1e2733]/70 px-5 py-2.5 overflow-x-auto">
          {stepsMeta.map((s) => (
            <div key={s.num} className="flex items-center gap-1.5 whitespace-nowrap text-xs">
              <span
                className={`inline-flex h-5 w-5 items-center justify-center rounded-full font-mono text-[10px] font-semibold ${
                  step === s.num
                    ? 'bg-blue-700 dark:bg-blue-600 text-white'
                    : step > s.num
                      ? 'bg-emerald-600 text-white'
                      : 'border border-[#cbd5e1] dark:border-[#334155] bg-white dark:bg-[#0f141a] text-slate-500 dark:text-slate-400'
                }`}
              >
                {s.num}
              </span>
              <span className={step === s.num ? 'font-semibold text-slate-900 dark:text-slate-100' : 'text-slate-500 dark:text-slate-400'}>
                {s.label}
              </span>
              {s.num < 5 && <span className="mx-1 text-slate-300 dark:text-slate-600">/</span>}
            </div>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {isIt ? 'Seleziona il protocollo sorgente' : 'Select source protocol'}
                </label>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {CONNECTOR_OPTIONS.map((opt) => (
                    <button
                      key={opt.type}
                      type="button"
                      onClick={() => {
                        setConnector(opt.type);
                        setEndpointOrPath(opt.defaultEndpoint);
                        setConnectorTestResult(null);
                      }}
                      className={`rounded-md border p-3 text-left transition-colors ${
                        connector === opt.type
                          ? 'border-blue-600 dark:border-blue-500 bg-blue-50/70 dark:bg-blue-950/35'
                          : 'border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#0f141a]/60 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {isIt ? opt.labelIt : opt.labelEn}
                      </p>
                      <p className="mt-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400">{opt.type.toUpperCase()}</p>
                    </button>
                  ))}
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {isIt ? 'Percorso remoto, URL o Query SQL' : 'Remote path, URL, or SQL Query'}
                </span>
                <FormInput
                  type="text"
                  value={endpointOrPath}
                  onChange={(e) => setEndpointOrPath(e.target.value)}
                  className="font-mono"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/60 dark:bg-[#1e2733]/60 px-3.5 py-3">
                <div className="text-xs">
                  <p className="font-medium text-slate-800 dark:text-slate-200">
                    {isIt ? 'Test connettività adapter' : 'Adapter connectivity test'}
                  </p>
                  {connectorTestResult ? (
                    <p
                      className={`mt-0.5 font-mono text-[11px] ${
                        connectorTestResult.ok
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {connectorTestResult.ok ? 'OK' : isIt ? 'NON RAGGIUNGIBILE' : 'OFFLINE'} ({connectorTestResult.latencyMs}ms) ·{' '}
                      {connectorTestResult.summary}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {isIt
                        ? "Verifica opzionale dell'adapter configurato in Connessioni."
                        : 'Optional connectivity check against configured Connections.'}
                    </p>
                  )}
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  loading={testingConnector}
                  icon={<Plug className="h-3.5 w-3.5" />}
                  onClick={() => void handleTestConnector()}
                >
                  {testingConnector ? (isIt ? 'Test...' : 'Testing...') : isIt ? 'Testa Connettore' : 'Test Connector'}
                </Button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="rounded-lg border border-dashed border-[#cbd5e1] dark:border-[#334155] bg-[#eef2f6]/60 dark:bg-[#1e2733]/50 p-6 text-center space-y-3">
                <Upload className="mx-auto h-7 w-7 text-blue-700 dark:text-blue-400" />
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {isIt
                      ? 'Carica un file reale di esempio (CSV, Excel, JSON, JSONL, XML, TXT, PDF tabellare o ZIP)'
                      : 'Upload a real sample file (CSV, Excel, JSON, JSONL, XML, TXT, tabular PDF, or ZIP)'}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {isIt
                      ? 'Il motore rileva automaticamente colonne, tipi di dato, date/decimali EU e chiave primaria.'
                      : 'The engine automatically detects columns, data types, EU dates/decimals, and primary key.'}
                  </p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xlsx,.xls,.json,.jsonl,.ndjson,.xml,.txt,.zip,.pdf"
                  onChange={(e) => void handleLoadSampleFile(e)}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    loading={inferring}
                    icon={<Upload className="h-3.5 w-3.5" />}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {inferring ? (isIt ? 'Analisi...' : 'Analyzing...') : isIt ? 'Scegli File...' : 'Choose File...'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={inferring}
                    icon={<Wand2 className="h-3.5 w-3.5" />}
                    onClick={() => void handleLoadQuickExampleCsv()}
                  >
                    {isIt ? 'Usa CSV Ordini EU di prova' : 'Use EU Orders sample CSV'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {step === 3 && inferred && (
            <div className="space-y-4">
              <div className="rounded-md border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/35 px-3.5 py-2.5 text-xs text-blue-900 dark:text-blue-200">
                <span className="font-semibold">{sampleFilename}</span> · {inferred.rowsAnalyzed}{' '}
                {isIt ? 'righe analizzate' : 'rows analyzed'} · {inferred.fields.length}{' '}
                {isIt ? 'colonne rilevate' : 'columns detected'} · PK:{' '}
                <span className="font-mono">{inferred.primaryKey.join(', ')}</span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">ID Dataset (Schema)</span>
                  <FormInput
                    type="text"
                    value={schemaId}
                    onChange={(e) => setSchemaId(e.target.value)}
                    className="font-mono"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {isIt ? 'Nome Dataset' : 'Dataset Name'}
                  </span>
                  <FormInput
                    type="text"
                    value={schemaName}
                    onChange={(e) => setSchemaName(e.target.value)}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">ID Sorgente</span>
                  <FormInput
                    type="text"
                    value={sourceId}
                    onChange={(e) => setSourceId(e.target.value)}
                    className="font-mono"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {isIt ? 'Nome Sorgente' : 'Source Name'}
                  </span>
                  <FormInput
                    type="text"
                    value={sourceName}
                    onChange={(e) => setSourceName(e.target.value)}
                  />
                </label>
              </div>

              <div className="overflow-x-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2">{isIt ? 'Campo' : 'Field'}</th>
                      <th className="px-3 py-2">{isIt ? 'Tipo rilevato' : 'Inferred Type'}</th>
                      <th className="px-3 py-2">{isIt ? 'Obbligatorio' : 'Required'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                    {inferred.fields.map((f) => (
                      <tr key={f.name} className="hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]">
                        <td className="px-3 py-1.5 font-mono text-[11px] font-medium text-slate-900 dark:text-slate-100">{f.name}</td>
                        <td className="px-3 py-1.5 font-mono text-[11px] text-blue-700 dark:text-blue-400">{f.type}</td>
                        <td className="px-3 py-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                          {f.required ? (isIt ? 'Sì' : 'Yes') : 'No'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {isIt
                    ? 'Verifica e regola trasformazioni (es. date/decimali EU) con anteprima live riga-per-riga.'
                    : 'Adjust column transforms and validate row-by-row output live before running.'}
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  loading={loadingPreview}
                  onClick={() => void runLiveMappingPreview(sourceId, mappings)}
                >
                  {loadingPreview ? (isIt ? 'Calcolo...' : 'Refreshing...') : isIt ? 'Aggiorna Anteprima Live' : 'Refresh Live Preview'}
                </Button>
              </div>

              <div className="overflow-x-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Target</th>
                      <th className="px-3 py-2">{isIt ? 'Colonna Sorgente' : 'Source Column'}</th>
                      <th className="px-3 py-2">{isIt ? 'Trasformazione' : 'Transform'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                    {mappings.map((rule, idx) => (
                      <tr key={rule.targetField}>
                        <td className="px-3 py-1.5 font-mono text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                          {rule.targetField}
                        </td>
                        <td className="px-3 py-1.5">
                          <FormInput
                            type="text"
                            value={rule.sourceColumn}
                            onChange={(e) =>
                              setMappings((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, sourceColumn: e.target.value } : r)),
                              )
                            }
                            className="py-1 px-2 font-mono text-[11px]"
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <FormSelect
                            value={rule.transform}
                            onChange={(e) =>
                              setMappings((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, transform: e.target.value as TransformOp } : r,
                                ),
                              )
                            }
                            className="py-1 px-2 text-[11px]"
                          >
                            {(['none', 'trim', 'uppercase', 'lowercase', 'eu_date', 'eu_decimal', 'default'] as const).map(
                              (op) => (
                                <option key={op} value={op}>
                                  {formatTransformLabel(op, locale)}
                                </option>
                              ),
                            )}
                          </FormSelect>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {preview && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                    <span>
                      {isIt ? 'Righe campione' : 'Sample rows'}: <strong className="font-mono text-slate-900 dark:text-slate-100">{preview.totalSampleRows}</strong>
                    </span>
                    <span className="text-slate-400 dark:text-slate-600">·</span>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {isIt ? 'Valide' : 'Valid'} {preview.validCount}
                    </span>
                    <span className="text-slate-400 dark:text-slate-600">·</span>
                    <span className={preview.quarantinedCount > 0 ? 'font-semibold text-amber-700 dark:text-amber-400' : ''}>
                      {isIt ? 'In quarantena' : 'Quarantined'} {preview.quarantinedCount}
                    </span>
                  </div>
                  <div className="max-h-48 overflow-auto rounded-md border border-[#dde3ec] dark:border-[#293545]">
                    <table className="w-full text-left text-[11px]">
                      <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="px-2.5 py-1.5">#</th>
                          <th className="px-2.5 py-1.5">{isIt ? 'Origine → Risultato' : 'Source → Output'}</th>
                          <th className="px-2.5 py-1.5">{isIt ? 'Esito' : 'Outcome'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                        {preview.rows.slice(0, 6).map((row) => (
                          <tr key={row.rowIndex} className="hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532]">
                            <td className="px-2.5 py-1.5 font-mono text-slate-400 dark:text-slate-500">{row.rowIndex}</td>
                            <td className="px-2.5 py-1.5 text-slate-700 dark:text-slate-300">
                              <div className="truncate max-w-md text-[10px] text-slate-400 dark:text-slate-500">
                                {formatRecordPreviewSummary(row.raw as Record<string, unknown>)}
                              </div>
                              <div className="truncate max-w-md font-medium text-slate-900 dark:text-slate-100">
                                → {formatRecordPreviewSummary((row.status === 'valid' ? row.validated : row.mapped) as Record<string, unknown>)}
                              </div>
                            </td>
                            <td className="px-2.5 py-1.5 whitespace-nowrap">
                              <span
                                className={
                                  row.status === 'valid'
                                    ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                    : 'font-semibold text-amber-700 dark:text-amber-400'
                                }
                              >
                                {row.status === 'valid' ? (isIt ? 'Valida' : 'Valid') : row.errorCode ?? (isIt ? 'Quarantena' : 'Quarantine')}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 5 && execSummary && (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/35 p-6 text-center space-y-3">
              <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-600 dark:text-emerald-400" />
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {isIt ? 'Pipeline configurata ed eseguita!' : 'Pipeline configured and executed!'}
              </h3>
              <p className="text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                <span className="font-mono">{sourceId} → {schemaId}</span> · {formatRunStatus(execSummary.status, locale)} ·{' '}
                {execSummary.valid} {isIt ? 'valide' : 'valid'} · {execSummary.quarantined}{' '}
                {isIt ? 'in quarantena' : 'quarantined'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  icon={<Database className="h-3.5 w-3.5" />}
                  onClick={() => {
                    onClose();
                    onNavigate('datasets');
                  }}
                >
                  {isIt ? 'Apri Dataset Validati' : 'Open Validated Datasets'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    onClose();
                    onNavigate('sources');
                  }}
                >
                  {isIt ? 'Vai alle Sorgenti' : 'Go to Sources'}
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/70 dark:bg-[#1e2733]/70 px-5 py-3">
          <div>
            {step > 1 && step < 5 && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={<ArrowLeft className="h-3.5 w-3.5" />}
                onClick={() => setStep((s) => Math.max(1, s - 1))}
              >
                {isIt ? 'Indietro' : 'Back'}
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {step === 1 && (
              <Button type="button" variant="primary" size="sm" onClick={() => setStep(2)}>
                <span>{isIt ? 'Avanti: File Esempio' : 'Next: Sample File'}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}
            {step === 3 && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={creatingResources}
                disabled={!schemaId.trim() || !sourceId.trim()}
                onClick={() => void handleProvisionSchemaAndSource()}
              >
                <span>
                  {creatingResources
                    ? isIt
                      ? 'Creazione...'
                      : 'Creating...'
                    : isIt
                      ? 'Crea & Apri Mapping Live'
                      : 'Create & Live Mapping'}
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}
            {step === 4 && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={executing}
                icon={<Play className="h-3.5 w-3.5" />}
                onClick={() => void handleSaveMappingAndExecute()}
              >
                {executing
                  ? isIt
                    ? 'Esecuzione...'
                    : 'Running...'
                  : isIt
                    ? 'Salva Mapping & Esegui Pipeline'
                    : 'Save Mapping & Run Pipeline'}
              </Button>
            )}
            {step === 5 && (
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                {isIt ? 'Chiudi' : 'Close'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
