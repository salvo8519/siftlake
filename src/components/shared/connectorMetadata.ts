import type { ConnectionServiceKey, ConnectorType, SourceFormat } from '../../types/collector';

export interface SourceConnectorMeta {
  type: ConnectorType;
  serviceKey: ConnectionServiceKey;
  tabLabelIt: string;
  tabLabelEn: string;
  wizardLabelIt: string;
  wizardLabelEn: string;
  selectLabel: string;
  defaultEndpoint: string;
  wizardSelectable: boolean;
}

export const SOURCE_CONNECTOR_CATALOG: readonly SourceConnectorMeta[] = [
  {
    type: 'sftp',
    serviceKey: 'sftp',
    tabLabelIt: 'SFTP',
    tabLabelEn: 'SFTP',
    wizardLabelIt: 'Server SFTP Esterno',
    wizardLabelEn: 'External SFTP Server',
    selectLabel: 'SFTP',
    defaultEndpoint: '/upload/feed.csv',
    wizardSelectable: true,
  },
  {
    type: 'http_get',
    serviceKey: 'http_get',
    tabLabelIt: 'HTTP / REST',
    tabLabelEn: 'HTTP / REST',
    wizardLabelIt: 'Endpoint HTTP / REST GET',
    wizardLabelEn: 'HTTP / REST GET Endpoint',
    selectLabel: 'HTTP / REST API',
    defaultEndpoint: 'https://api.example.org/data.json',
    wizardSelectable: true,
  },
  {
    type: 'local_dir',
    serviceKey: 'local_dir',
    tabLabelIt: 'Cartella Locale',
    tabLabelEn: 'Local Directory',
    wizardLabelIt: 'Directory Locale / File Upload',
    wizardLabelEn: 'Local Directory / File Upload',
    selectLabel: 'Local Directory',
    defaultEndpoint: './data/incoming',
    wizardSelectable: true,
  },
  {
    type: 'sql_query',
    serviceKey: 'sql_query',
    tabLabelIt: 'SQL Esterno',
    tabLabelEn: 'External SQL',
    wizardLabelIt: 'Database SQL (PostgreSQL/MySQL)',
    wizardLabelEn: 'SQL Database (PostgreSQL/MySQL)',
    selectLabel: 'External SQL (SELECT)',
    defaultEndpoint: 'SELECT * FROM public.export_view',
    wizardSelectable: true,
  },
  {
    type: 's3_bucket',
    serviceKey: 's3_bucket',
    tabLabelIt: 'S3 Sorgente',
    tabLabelEn: 'S3 Source',
    wizardLabelIt: 'Bucket S3',
    wizardLabelEn: 'S3 Bucket',
    selectLabel: 'S3 Bucket Source',
    defaultEndpoint: 's3://data-bucket/incoming/',
    wizardSelectable: true,
  },
  {
    type: 'ftp',
    serviceKey: 'ftp',
    tabLabelIt: 'FTP / FTPS',
    tabLabelEn: 'FTP / FTPS',
    wizardLabelIt: 'Server FTP / FTPS',
    wizardLabelEn: 'FTP / FTPS Server',
    selectLabel: 'FTP / FTPS',
    defaultEndpoint: '/incoming/export.csv',
    wizardSelectable: true,
  },
  {
    type: 'webhook_push',
    serviceKey: 'webhook_push',
    tabLabelIt: 'Webhook Push',
    tabLabelEn: 'Webhook Push',
    wizardLabelIt: 'Webhook Push (/api/v1/ingest)',
    wizardLabelEn: 'Webhook Push (/api/v1/ingest)',
    selectLabel: 'Webhook Push (/api/v1/ingest)',
    defaultEndpoint: '/api/v1/ingest',
    wizardSelectable: false,
  },
];

export const WIZARD_CONNECTOR_OPTIONS: readonly SourceConnectorMeta[] = [
  ...SOURCE_CONNECTOR_CATALOG.filter((c) => c.type === 'local_dir'),
  ...SOURCE_CONNECTOR_CATALOG.filter((c) => c.wizardSelectable && c.type !== 'local_dir'),
];

export type ConnectorTabId = ConnectorType | 'postgres' | 'rustfs' | 'observability' | 'webhooks';

export interface ConnectorTabMeta {
  id: ConnectorTabId;
  group: 'source' | 'infra';
  labelIt: string;
  labelEn: string;
  testKey?: ConnectionServiceKey;
}

export const INFRA_CONNECTOR_TABS: readonly ConnectorTabMeta[] = [
  { id: 'postgres', group: 'infra', labelIt: 'PostgreSQL', labelEn: 'PostgreSQL', testKey: 'postgres' },
  { id: 'rustfs', group: 'infra', labelIt: 'Archivio S3', labelEn: 'S3 Archive', testKey: 'rustfs' },
  { id: 'observability', group: 'infra', labelIt: 'Osservabilità', labelEn: 'Observability', testKey: 'loki' },
  { id: 'webhooks', group: 'infra', labelIt: 'Alert & Webhook', labelEn: 'Alerts & Webhooks' },
];

export const CONNECTOR_TABS: readonly ConnectorTabMeta[] = [
  ...SOURCE_CONNECTOR_CATALOG.map(
    (c): ConnectorTabMeta => ({
      id: c.type,
      group: 'source',
      labelIt: c.tabLabelIt,
      labelEn: c.tabLabelEn,
      testKey: c.serviceKey,
    }),
  ),
  ...INFRA_CONNECTOR_TABS,
];

export const TESTABLE_CONNECTION_SERVICES: readonly ConnectionServiceKey[] = CONNECTOR_TABS.flatMap((tab) =>
  tab.testKey ? [tab.testKey] : [],
);

export const SOURCE_FORMAT_OPTIONS: readonly { value: SourceFormat; label: string }[] = [
  { value: 'csv', label: 'CSV' },
  { value: 'xlsx', label: 'Excel (.xlsx / .xls)' },
  { value: 'json', label: 'JSON' },
  { value: 'jsonl', label: 'JSONL / NDJSON' },
  { value: 'xml', label: 'XML' },
  { value: 'txt', label: 'TXT (Delimited / Key-Value)' },
  { value: 'zip', label: 'ZIP Archive (Multi-file)' },
  { value: 'pdf', label: 'PDF (Text / Tabular)' },
];

export function inferSourceFormatFromFilename(filename: string): SourceFormat {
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
