export type SchemaFieldType = 'string' | 'integer' | 'decimal' | 'boolean' | 'date' | 'timestamp';
export type DriftPolicy = 'STRICT' | 'IGNORE_EXTRA' | 'FLEX';
export type DuplicateStrategy = 'last_wins' | 'first_wins' | 'quarantine';
export type TransformOp = 'none' | 'trim' | 'uppercase' | 'lowercase' | 'eu_date' | 'eu_decimal' | 'default';
export type CrossFieldOp = 'gte' | 'gt' | 'lte' | 'lt' | 'eq' | 'neq';

export interface SchemaFieldDef {
  name: string;
  label?: string;
  type: SchemaFieldType;
  required: boolean;
  min?: number | null;
  max?: number | null;
  minLength?: number | null;
  maxLength?: number | null;
  regex?: string | null;
  enumValues?: string[] | null;
}

export interface CrossFieldRule {
  id: string;
  leftField: string;
  operator: CrossFieldOp;
  rightField: string;
  message?: string;
}

export interface QualityGateConfig {
  maxQuarantinePct: number;
  minRows: number;
  duplicateStrategy: DuplicateStrategy;
}

export interface ColumnMappingRule {
  sourceColumn: string;
  targetField: string;
  transform: TransformOp;
  defaultValue?: string;
}

export interface DatasetSchemaRecord {
  id: string;
  tenantId: string;
  name: string;
  description: string;
  version: number;
  primaryKey: string[];
  fields: SchemaFieldDef[];
  crossFieldRules: CrossFieldRule[];
  driftPolicy: DriftPolicy;
  qualityGate: QualityGateConfig;
  isSystem: boolean;
  recordCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface InferredSchemaResult {
  suggestedId: string;
  suggestedName: string;
  primaryKey: string[];
  fields: SchemaFieldDef[];
  suggestedMappings: ColumnMappingRule[];
  sampleRows: Array<Record<string, unknown>>;
  rowsAnalyzed: number;
  detectedHeaders: string[];
}

export interface DynamicDatasetRecord {
  datasetId: string;
  recordKey: string;
  schemaVersion: number;
  data: Record<string, unknown>;
  extra: Record<string, unknown>;
  sourceId: string;
  sourceRunId: string;
  updatedAt: string;
}

export interface PaginatedDynamicDatasetResponse {
  schema: DatasetSchemaRecord;
  items: DynamicDatasetRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface MappingPreviewRow {
  rowIndex: number;
  raw: Record<string, unknown>;
  mapped: Record<string, unknown>;
  validated: Record<string, unknown>;
  extra: Record<string, unknown>;
  status: 'valid' | 'quarantine';
  errorCode: string | null;
  errorDetail: string | null;
  recordKey: string | null;
}

export interface MappingPreviewResult {
  totalSampleRows: number;
  validCount: number;
  quarantinedCount: number;
  driftColumns: string[];
  detectedHeaders: string[];
  rows: MappingPreviewRow[];
}

export interface SchemaVersionSnapshot {
  schemaId: string;
  version: number;
  primaryKey: string[];
  fields: SchemaFieldDef[];
  crossFieldRules: CrossFieldRule[];
  driftPolicy: DriftPolicy;
  qualityGate: QualityGateConfig;
  changeSummary: string;
  createdBy: string;
  createdAt: string;
}

export interface SchemaFieldDiff {
  field: string;
  change: 'added' | 'removed' | 'modified';
  breaking: boolean;
  details: string[];
}

export interface SchemaDiffResult {
  schemaId: string;
  fromVersion: number;
  toVersion: number;
  breaking: boolean;
  primaryKeyChanged: boolean;
  driftPolicyChanged: { from: DriftPolicy; to: DriftPolicy } | null;
  fieldDiffs: SchemaFieldDiff[];
  crossFieldRulesChanged: boolean;
  summary: string;
}

export interface SchemaBackfillSample {
  recordKey: string;
  fromVersion: number;
  compatible: boolean;
  errorCode: string | null;
  errorDetail: string | null;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface SchemaBackfillResult {
  schemaId: string;
  targetVersion: number;
  dryRun: boolean;
  totalRecords: number;
  compatibleCount: number;
  incompatibleCount: number;
  updatedCount: number;
  quarantinedCount: number;
  samples: SchemaBackfillSample[];
}

export interface ColumnLineageEdge {
  id: number;
  sourceId: string;
  runId: string;
  sourceFile: string;
  sourceColumn: string;
  transform: string;
  targetDatasetId: string;
  schemaVersion: number;
  targetField: string;
  sampleCount: number;
  recordedAt: string;
}
