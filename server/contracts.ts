import { getConsoleDb } from './db.js';
import { parseUniversalPayload, ParserOptions, UniversalFormat } from './parsers.js';
import { DATASET_ID_RE } from './tenantStore.js';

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

export interface ValidatedDynamicRecord {
  rowIndex: number;
  recordKey: string;
  data: Record<string, unknown>;
  extra: Record<string, unknown>;
}

export interface ContractQuarantineError {
  rowIndex: number;
  errorCode: string;
  errorDetail: string;
  rawRecord: Record<string, unknown>;
}

export interface BatchContractResult {
  rowsRead: number;
  validRecords: ValidatedDynamicRecord[];
  quarantineErrors: ContractQuarantineError[];
  driftColumns: string[];
  duplicateCount: number;
  gatePassed: boolean;
  gateFailureReason: string | null;
  qualityScorePct: number;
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

const SAFE_FIELD_NAME_RE = /^[a-z][a-z0-9_]{0,62}$/;
const UNSAFE_REGEX_RE = /(\([^)]*[+*][^)]*\)[+*])|(\.\*\.\*)/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EU_DATE_RE = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/;
const EU_DECIMAL_RE = /^[+-]?\s*[€$£]?\s*\d{1,3}(?:\.\d{3})*,\d+$/;

const BUILTIN_ALIASES: Record<string, Record<string, string[]>> = {
  real_estate_assets: {
    asset_code: ['codice_immobile', 'asset_code', 'codice'],
    municipality_code: ['codice_comune', 'municipality_code', 'comune'],
    zone_code: ['zona_omi', 'zone_code', 'zona'],
    property_type: ['tipologia', 'property_type', 'tipo'],
    area_sqm: ['superficie_mq', 'area_sqm', 'superficie'],
    price_eur: ['prezzo_eur', 'price_eur', 'prezzo'],
    quote_date: ['data_rilevazione', 'quote_date', 'data'],
  },
  infrastructure_works: {
    work_code: ['codice_cantiere', 'work_code', 'codice'],
    contractor_name: ['impresa', 'contractor_name', 'appaltatore'],
    category: ['categoria', 'category'],
    progress_pct: ['avanzamento_pct', 'progress_pct', 'avanzamento'],
    budget_eur: ['importo_eur', 'budget_eur', 'budget'],
    reported_at: ['data_report', 'reported_at', 'timestamp'],
  },
};

export function normalizeIdentifier(raw: string, fallback = 'field'): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return fallback;
  const prefixed = /^[a-z]/.test(cleaned) ? cleaned : `f_${cleaned}`;
  return prefixed.slice(0, 62);
}

export function isRegexSafe(pattern: string): boolean {
  if (!pattern || pattern.length > 128) return false;
  if (UNSAFE_REGEX_RE.test(pattern)) return false;
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

export function applyTransform(rawValue: unknown, transform: TransformOp, defaultValue?: string): unknown {
  const isEmpty = rawValue === undefined || rawValue === null || String(rawValue).trim() === '';
  if (transform === 'default') {
    return isEmpty ? (defaultValue ?? '') : rawValue;
  }
  if (isEmpty) return rawValue;
  const str = String(rawValue);
  switch (transform) {
    case 'trim':
      return str.trim();
    case 'uppercase':
      return str.trim().toUpperCase();
    case 'lowercase':
      return str.trim().toLowerCase();
    case 'eu_date': {
      const trimmed = str.trim();
      if (ISO_DATE_RE.test(trimmed)) return trimmed;
      const m = trimmed.match(EU_DATE_RE);
      if (!m) return trimmed;
      const dd = m[1].padStart(2, '0');
      const mm = m[2].padStart(2, '0');
      const yyyy = m[3];
      return `${yyyy}-${mm}-${dd}`;
    }
    case 'eu_decimal': {
      const stripped = str.trim().replace(/[€$£\s]/g, '');
      if (stripped.includes(',')) {
        return stripped.replace(/\./g, '').replace(',', '.');
      }
      return stripped;
    }
    case 'none':
    default:
      return rawValue;
  }
}

export function applyColumnMapping(
  rawFields: Record<string, unknown>,
  schema: DatasetSchemaRecord,
  mappings: ColumnMappingRule[],
): { mapped: Record<string, unknown>; unmapped: Record<string, unknown> } {
  const mapped: Record<string, unknown> = {};
  const consumedSourceKeys = new Set<string>();
  const rawEntries = Object.entries(rawFields);
  const rawLowerMap = new Map<string, { key: string; value: unknown }>();
  const rawNormMap = new Map<string, { key: string; value: unknown }>();
  const normKey = (s: string) =>
    s
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  for (const [k, v] of rawEntries) {
    rawLowerMap.set(k.trim().toLowerCase(), { key: k, value: v });
    rawNormMap.set(normKey(k), { key: k, value: v });
  }

  // 1. Apply explicit declarative mappings first
  for (const rule of mappings) {
    const srcCol = rule.sourceColumn.trim();
    const targetField = rule.targetField.trim();
    if (!targetField) continue;

    let rawVal: unknown = undefined;
    if (srcCol) {
      if (Object.prototype.hasOwnProperty.call(rawFields, srcCol)) {
        rawVal = rawFields[srcCol];
        consumedSourceKeys.add(srcCol);
      } else {
        const hit = rawLowerMap.get(srcCol.toLowerCase()) ?? rawNormMap.get(normKey(srcCol));
        if (hit) {
          rawVal = hit.value;
          consumedSourceKeys.add(hit.key);
        }
      }
    }
    mapped[targetField] = applyTransform(rawVal, rule.transform || 'none', rule.defaultValue);
  }

  // 2. Fill remaining schema fields by exact name match or built-in domain alias
  const aliasesForSchema = BUILTIN_ALIASES[schema.id] ?? {};
  for (const field of schema.fields) {
    if (Object.prototype.hasOwnProperty.call(mapped, field.name)) continue;

    if (Object.prototype.hasOwnProperty.call(rawFields, field.name)) {
      mapped[field.name] = rawFields[field.name];
      consumedSourceKeys.add(field.name);
      continue;
    }

    const lowerHit = rawLowerMap.get(field.name.toLowerCase());
    if (lowerHit) {
      mapped[field.name] = lowerHit.value;
      consumedSourceKeys.add(lowerHit.key);
      continue;
    }

    const aliases = aliasesForSchema[field.name] ?? [];
    for (const alias of aliases) {
      const hit = rawLowerMap.get(alias.toLowerCase());
      if (hit) {
        mapped[field.name] = hit.value;
        consumedSourceKeys.add(hit.key);
        break;
      }
    }
  }

  // 3. Collect unmapped extra columns for drift inspection
  const unmapped: Record<string, unknown> = {};
  for (const [k, v] of rawEntries) {
    if (!consumedSourceKeys.has(k)) {
      unmapped[k] = v;
    }
  }

  return { mapped, unmapped };
}

function coerceAndValidateField(
  field: SchemaFieldDef,
  rawVal: unknown,
): { ok: true; value: unknown } | { ok: false; code: string; detail: string } {
  const isMissing = rawVal === undefined || rawVal === null || String(rawVal).trim() === '';
  if (isMissing) {
    if (field.required) {
      return {
        ok: false,
        code: `MISSING_${field.name.toUpperCase()}`,
        detail: `Campo obbligatorio '${field.name}' mancante o vuoto.`,
      };
    }
    return { ok: true, value: null };
  }

  const strVal = String(rawVal).trim();

  if (field.type === 'integer' || field.type === 'decimal') {
    const normalizedNum =
      typeof rawVal === 'number'
        ? rawVal
        : Number(strVal.replace(/[€$£\s]/g, '').replace(EU_DECIMAL_RE.test(strVal) ? /\./g : /(?!)/, '').replace(',', '.'));
    if (!Number.isFinite(normalizedNum)) {
      return {
        ok: false,
        code: `INVALID_${field.name.toUpperCase()}`,
        detail: `Campo '${field.name}' non è un numero valido ('${strVal}').`,
      };
    }
    if (field.type === 'integer' && !Number.isInteger(normalizedNum)) {
      return {
        ok: false,
        code: `INVALID_${field.name.toUpperCase()}`,
        detail: `Campo '${field.name}' richiede un intero valido ('${strVal}').`,
      };
    }
    if (field.min !== undefined && field.min !== null && normalizedNum < field.min) {
      return {
        ok: false,
        code: `RANGE_${field.name.toUpperCase()}`,
        detail: `Campo '${field.name}' (${normalizedNum}) inferiore al minimo consentito (${field.min}).`,
      };
    }
    if (field.max !== undefined && field.max !== null && normalizedNum > field.max) {
      return {
        ok: false,
        code: `RANGE_${field.name.toUpperCase()}`,
        detail: `Campo '${field.name}' (${normalizedNum}) superiore al massimo consentito (${field.max}).`,
      };
    }
    return { ok: true, value: normalizedNum };
  }

  if (field.type === 'boolean') {
    if (typeof rawVal === 'boolean') return { ok: true, value: rawVal };
    const low = strVal.toLowerCase();
    if (['true', '1', 'yes', 'si', 'sì', 'y'].includes(low)) return { ok: true, value: true };
    if (['false', '0', 'no', 'n'].includes(low)) return { ok: true, value: false };
    return {
      ok: false,
      code: `INVALID_${field.name.toUpperCase()}`,
      detail: `Campo booleano '${field.name}' non valido ('${strVal}').`,
    };
  }

  if (field.type === 'date') {
    let isoDate = strVal;
    const euMatch = strVal.match(EU_DATE_RE);
    if (euMatch) {
      isoDate = `${euMatch[3]}-${euMatch[2].padStart(2, '0')}-${euMatch[1].padStart(2, '0')}`;
    } else if (isoDate.length > 10 && /^\d{4}-\d{2}-\d{2}T/.test(isoDate)) {
      isoDate = isoDate.slice(0, 10);
    }
    if (!ISO_DATE_RE.test(isoDate) || Number.isNaN(Date.parse(`${isoDate}T00:00:00Z`))) {
      return {
        ok: false,
        code: `INVALID_${field.name.toUpperCase()}`,
        detail: `Campo data '${field.name}' non valido ('${strVal}', atteso YYYY-MM-DD).`,
      };
    }
    return { ok: true, value: isoDate };
  }

  if (field.type === 'timestamp') {
    const parsed = Date.parse(strVal);
    if (Number.isNaN(parsed)) {
      return {
        ok: false,
        code: `INVALID_${field.name.toUpperCase()}`,
        detail: `Campo timestamp '${field.name}' non valido ('${strVal}').`,
      };
    }
    return { ok: true, value: new Date(parsed).toISOString() };
  }

  // string
  if (field.minLength !== undefined && field.minLength !== null && strVal.length < field.minLength) {
    return {
      ok: false,
      code: `LENGTH_${field.name.toUpperCase()}`,
      detail: `Campo '${field.name}' troppo corto (min ${field.minLength} caratteri).`,
    };
  }
  if (field.maxLength !== undefined && field.maxLength !== null && strVal.length > field.maxLength) {
    return {
      ok: false,
      code: `LENGTH_${field.name.toUpperCase()}`,
      detail: `Campo '${field.name}' troppo lungo (max ${field.maxLength} caratteri).`,
    };
  }
  if (field.enumValues && field.enumValues.length > 0) {
    const allowedUpper = field.enumValues.map((v) => v.trim().toUpperCase());
    const idx = allowedUpper.indexOf(strVal.toUpperCase());
    if (idx === -1) {
      return {
        ok: false,
        code: `ENUM_${field.name.toUpperCase()}`,
        detail: `Valore '${strVal}' non ammesso per '${field.name}' (consentiti: ${field.enumValues.join(', ')}).`,
      };
    }
    return { ok: true, value: field.enumValues[idx] };
  }
  if (field.regex && field.regex.trim()) {
    if (!isRegexSafe(field.regex.trim())) {
      return {
        ok: false,
        code: `REGEX_UNSAFE_${field.name.toUpperCase()}`,
        detail: `Pattern regex non sicuro su '${field.name}'.`,
      };
    }
    const re = new RegExp(field.regex.trim());
    if (!re.test(strVal)) {
      return {
        ok: false,
        code: `REGEX_${field.name.toUpperCase()}`,
        detail: `Valore '${strVal}' non rispetta il pattern '${field.regex}' su '${field.name}'.`,
      };
    }
  }
  return { ok: true, value: strVal };
}

function evaluateCrossFieldRule(rule: CrossFieldRule, data: Record<string, unknown>): boolean {
  const left = data[rule.leftField];
  const right = data[rule.rightField];
  if (left === null || left === undefined || right === null || right === undefined) return true;

  const bothNum = typeof left === 'number' && typeof right === 'number';
  const a = bothNum ? left : String(left);
  const b = bothNum ? right : String(right);

  switch (rule.operator) {
    case 'gte':
      return a >= b;
    case 'gt':
      return a > b;
    case 'lte':
      return a <= b;
    case 'lt':
      return a < b;
    case 'eq':
      return a === b;
    case 'neq':
      return a !== b;
  }
}

export class ContractSchemaManager {
  public ensureDefaultSchemasSeeded(tenantId: string): void {
    const db = getConsoleDb();
    const now = new Date().toISOString();
    const ins = db.prepare(
      `INSERT OR IGNORE INTO dataset_schemas
        (tenant_id, id, name, description, version, primary_key_json, fields_json, cross_field_rules_json, drift_policy, quality_gate_json, is_system, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, 1, ?, ?)`,
    );

    const realEstateFields: SchemaFieldDef[] = [
      { name: 'asset_code', label: 'Codice Immobile', type: 'string', required: true, minLength: 2, maxLength: 64 },
      { name: 'municipality_code', label: 'Codice Comune', type: 'string', required: true, minLength: 2, maxLength: 16 },
      { name: 'zone_code', label: 'Zona OMI', type: 'string', required: true, minLength: 1, maxLength: 16 },
      { name: 'property_type', label: 'Tipologia', type: 'string', required: true },
      { name: 'area_sqm', label: 'Superficie (mq)', type: 'decimal', required: true, min: 0.01, max: 1000000 },
      { name: 'price_eur', label: 'Prezzo (EUR)', type: 'decimal', required: true, min: 0.01, max: 1000000000 },
      { name: 'quote_date', label: 'Data Rilevazione', type: 'date', required: true },
    ];

    const infraFields: SchemaFieldDef[] = [
      { name: 'work_code', label: 'Codice Cantiere', type: 'string', required: true, minLength: 2, maxLength: 64 },
      { name: 'contractor_name', label: 'Impresa', type: 'string', required: true, minLength: 2, maxLength: 160 },
      { name: 'category', label: 'Categoria', type: 'string', required: true },
      { name: 'progress_pct', label: 'Avanzamento %', type: 'decimal', required: true, min: 0, max: 100 },
      { name: 'budget_eur', label: 'Budget (EUR)', type: 'decimal', required: true, min: 0, max: 10000000000 },
      { name: 'reported_at', label: 'Data Report', type: 'timestamp', required: true },
    ];

    const defaultGate: QualityGateConfig = {
      maxQuarantinePct: 100,
      minRows: 0,
      duplicateStrategy: 'last_wins',
    };

    ins.run(
      tenantId,
      'real_estate_assets',
      'Quotazioni Immobiliari (OMI)',
      'Dataset strutturato predefinito per quotazioni immobiliari con validazione superficie, prezzo e data rilevazione.',
      JSON.stringify(['asset_code']),
      JSON.stringify(realEstateFields),
      JSON.stringify([]),
      'IGNORE_EXTRA',
      JSON.stringify(defaultGate),
      now,
      now,
    );

    ins.run(
      tenantId,
      'infrastructure_works',
      'Cantieri & Opere Infrastrutturali',
      'Dataset strutturato predefinito per avanzamento opere pubbliche, imprese appaltatrici e budget cantieri.',
      JSON.stringify(['work_code']),
      JSON.stringify(infraFields),
      JSON.stringify([]),
      'IGNORE_EXTRA',
      JSON.stringify(defaultGate),
      now,
      now,
    );
  }

  private mapSchemaRow(r: Record<string, unknown>, recordCount?: number): DatasetSchemaRecord {
    const rawPolicy = String(r.drift_policy ?? 'IGNORE_EXTRA').toUpperCase();
    const driftPolicy: DriftPolicy =
      rawPolicy === 'STRICT' || rawPolicy === 'FLEX' ? rawPolicy : 'IGNORE_EXTRA';
    let parsedGate: Partial<QualityGateConfig> = {};
    try {
      parsedGate = JSON.parse(String(r.quality_gate_json ?? '{}')) as Partial<QualityGateConfig>;
    } catch {
      parsedGate = {};
    }
    const rawDup = String(parsedGate.duplicateStrategy ?? 'last_wins');
    const duplicateStrategy: DuplicateStrategy =
      rawDup === 'first_wins' || rawDup === 'quarantine' ? rawDup : 'last_wins';

    return {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      name: String(r.name),
      description: String(r.description ?? ''),
      version: Number(r.version ?? 1),
      primaryKey: JSON.parse(String(r.primary_key_json ?? '["id"]')) as string[],
      fields: JSON.parse(String(r.fields_json ?? '[]')) as SchemaFieldDef[],
      crossFieldRules: JSON.parse(String(r.cross_field_rules_json ?? '[]')) as CrossFieldRule[],
      driftPolicy,
      qualityGate: {
        maxQuarantinePct:
          typeof parsedGate.maxQuarantinePct === 'number'
            ? Math.max(0, Math.min(100, parsedGate.maxQuarantinePct))
            : 100,
        minRows: typeof parsedGate.minRows === 'number' ? Math.max(0, Math.floor(parsedGate.minRows)) : 0,
        duplicateStrategy,
      },
      isSystem: Number(r.is_system) === 1,
      recordCount,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  private getDatasetRecordCounts(tenantId: string): Map<string, number> {
    const db = getConsoleDb();
    const map = new Map<string, number>();
    const dynRows = db
      .prepare('SELECT dataset_id, COUNT(*) AS cnt FROM dataset_records WHERE tenant_id = ? GROUP BY dataset_id')
      .all(tenantId) as Array<{ dataset_id: string; cnt: number }>;
    for (const r of dynRows) {
      map.set(r.dataset_id, Number(r.cnt));
    }
    return map;
  }

  public listSchemas(tenantId: string): DatasetSchemaRecord[] {
    this.ensureDefaultSchemasSeeded(tenantId);
    const db = getConsoleDb();
    const counts = this.getDatasetRecordCounts(tenantId);
    const rows = db
      .prepare('SELECT * FROM dataset_schemas WHERE tenant_id = ? ORDER BY is_system DESC, created_at ASC')
      .all(tenantId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapSchemaRow(r, counts.get(String(r.id)) ?? 0));
  }

  public getSchema(tenantId: string, schemaId: string): DatasetSchemaRecord | null {
    this.ensureDefaultSchemasSeeded(tenantId);
    const db = getConsoleDb();
    const row = db
      .prepare('SELECT * FROM dataset_schemas WHERE tenant_id = ? AND id = ?')
      .get(tenantId, schemaId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const counts = this.getDatasetRecordCounts(tenantId);
    return this.mapSchemaRow(row, counts.get(schemaId) ?? 0);
  }

  private validateSchemaPayload(input: {
    id: string;
    name: string;
    primaryKey: string[];
    fields: SchemaFieldDef[];
    crossFieldRules?: CrossFieldRule[];
  }): string | null {
    if (!DATASET_ID_RE.test(input.id)) {
      return 'ID schema non valido: usa 2-63 caratteri snake_case minuscoli (es. supplier_invoices).';
    }
    if (!input.name || input.name.trim().length < 2) {
      return 'Nome descrittivo dello schema obbligatorio (min 2 caratteri).';
    }
    if (!Array.isArray(input.fields) || input.fields.length === 0) {
      return 'Lo schema deve definire almeno un campo.';
    }
    const fieldNames = new Set<string>();
    for (const f of input.fields) {
      if (!SAFE_FIELD_NAME_RE.test(f.name)) {
        return `Nome campo non valido '${f.name}': usa solo snake_case minuscolo.`;
      }
      if (fieldNames.has(f.name)) {
        return `Campo duplicato '${f.name}'.`;
      }
      fieldNames.add(f.name);
      if (f.regex && f.regex.trim() && !isRegexSafe(f.regex.trim())) {
        return `Pattern regex non valido o non sicuro (ReDoS) sul campo '${f.name}'.`;
      }
    }
    if (!Array.isArray(input.primaryKey) || input.primaryKey.length === 0) {
      return 'Seleziona almeno un campo come Primary Key per idempotenza e upsert.';
    }
    for (const pk of input.primaryKey) {
      if (!fieldNames.has(pk)) {
        return `Campo Primary Key '${pk}' non presente nei campi dello schema.`;
      }
    }
    for (const r of input.crossFieldRules ?? []) {
      if (!fieldNames.has(r.leftField) || !fieldNames.has(r.rightField)) {
        return `Regola cross-field non valida: '${r.leftField}' o '${r.rightField}' non esiste nello schema.`;
      }
    }
    return null;
  }

  public createSchema(
    tenantId: string,
    input: {
      id: string;
      name: string;
      description?: string;
      primaryKey: string[];
      fields: SchemaFieldDef[];
      crossFieldRules?: CrossFieldRule[];
      driftPolicy?: DriftPolicy;
      qualityGate?: Partial<QualityGateConfig>;
    },
  ): { ok: true; schema: DatasetSchemaRecord } | { ok: false; error: string } {
    this.ensureDefaultSchemasSeeded(tenantId);
    const id = input.id.trim().toLowerCase();
    const err = this.validateSchemaPayload({ ...input, id });
    if (err) return { ok: false, error: err };

    if (this.getSchema(tenantId, id)) {
      return { ok: false, error: `Esiste già uno schema con ID '${id}'.` };
    }

    const db = getConsoleDb();
    const now = new Date().toISOString();
    const driftPolicy: DriftPolicy =
      input.driftPolicy === 'STRICT' || input.driftPolicy === 'FLEX' ? input.driftPolicy : 'IGNORE_EXTRA';
    const qualityGate: QualityGateConfig = {
      maxQuarantinePct:
        typeof input.qualityGate?.maxQuarantinePct === 'number'
          ? Math.max(0, Math.min(100, input.qualityGate.maxQuarantinePct))
          : 100,
      minRows:
        typeof input.qualityGate?.minRows === 'number' ? Math.max(0, Math.floor(input.qualityGate.minRows)) : 0,
      duplicateStrategy:
        input.qualityGate?.duplicateStrategy === 'first_wins' || input.qualityGate?.duplicateStrategy === 'quarantine'
          ? input.qualityGate.duplicateStrategy
          : 'last_wins',
    };

    db.prepare(
      `INSERT INTO dataset_schemas
        (tenant_id, id, name, description, version, primary_key_json, fields_json, cross_field_rules_json, drift_policy, quality_gate_json, is_system, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, 0, ?, ?)`,
    ).run(
      tenantId,
      id,
      input.name.trim(),
      (input.description ?? '').trim(),
      JSON.stringify(input.primaryKey),
      JSON.stringify(input.fields),
      JSON.stringify(input.crossFieldRules ?? []),
      driftPolicy,
      JSON.stringify(qualityGate),
      now,
      now,
    );

    const created = this.getSchema(tenantId, id)!;
    this.saveSchemaVersionSnapshot(tenantId, created, 'Initial contract version', 'system');
    return { ok: true, schema: created };
  }

  public updateSchema(
    tenantId: string,
    schemaId: string,
    updates: {
      name?: string;
      description?: string;
      primaryKey?: string[];
      fields?: SchemaFieldDef[];
      crossFieldRules?: CrossFieldRule[];
      driftPolicy?: DriftPolicy;
      qualityGate?: Partial<QualityGateConfig>;
    },
  ): { ok: true; schema: DatasetSchemaRecord } | { ok: false; error: string } {
    const existing = this.getSchema(tenantId, schemaId);
    if (!existing) return { ok: false, error: `Schema '${schemaId}' non trovato.` };

    const nextName = updates.name?.trim() || existing.name;
    const nextDescription = updates.description !== undefined ? updates.description.trim() : existing.description;
    const nextFields = updates.fields ?? existing.fields;
    const nextPk = updates.primaryKey ?? existing.primaryKey;
    const nextCross = updates.crossFieldRules ?? existing.crossFieldRules;
    const nextDrift: DriftPolicy =
      updates.driftPolicy === 'STRICT' || updates.driftPolicy === 'FLEX' || updates.driftPolicy === 'IGNORE_EXTRA'
        ? updates.driftPolicy
        : existing.driftPolicy;
    const nextGate: QualityGateConfig = {
      maxQuarantinePct:
        typeof updates.qualityGate?.maxQuarantinePct === 'number'
          ? Math.max(0, Math.min(100, updates.qualityGate.maxQuarantinePct))
          : existing.qualityGate.maxQuarantinePct,
      minRows:
        typeof updates.qualityGate?.minRows === 'number'
          ? Math.max(0, Math.floor(updates.qualityGate.minRows))
          : existing.qualityGate.minRows,
      duplicateStrategy:
        updates.qualityGate?.duplicateStrategy === 'first_wins' ||
        updates.qualityGate?.duplicateStrategy === 'quarantine' ||
        updates.qualityGate?.duplicateStrategy === 'last_wins'
          ? updates.qualityGate.duplicateStrategy
          : existing.qualityGate.duplicateStrategy,
    };

    const err = this.validateSchemaPayload({
      id: schemaId,
      name: nextName,
      primaryKey: nextPk,
      fields: nextFields,
      crossFieldRules: nextCross,
    });
    if (err) return { ok: false, error: err };

    const db = getConsoleDb();
    const now = new Date().toISOString();
    const nextVersion = existing.version + 1;

    db.prepare(
      `UPDATE dataset_schemas
       SET name = ?, description = ?, version = ?, primary_key_json = ?, fields_json = ?,
           cross_field_rules_json = ?, drift_policy = ?, quality_gate_json = ?, updated_at = ?
       WHERE tenant_id = ? AND id = ?`,
    ).run(
      nextName,
      nextDescription,
      nextVersion,
      JSON.stringify(nextPk),
      JSON.stringify(nextFields),
      JSON.stringify(nextCross),
      nextDrift,
      JSON.stringify(nextGate),
      now,
      tenantId,
      schemaId,
    );

    const updated = this.getSchema(tenantId, schemaId)!;
    const diff = this.computeSchemaDiff(existing, updated);
    this.saveSchemaVersionSnapshot(tenantId, updated, diff.summary, 'console');
    return { ok: true, schema: updated };
  }

  public deleteSchema(tenantId: string, schemaId: string): { ok: true } | { ok: false; error: string } {
    const existing = this.getSchema(tenantId, schemaId);
    if (!existing) return { ok: false, error: `Schema '${schemaId}' non trovato.` };
    if (existing.isSystem) {
      return { ok: false, error: 'Gli schemi di sistema predefiniti possono essere modificati ma non eliminati.' };
    }
    const db = getConsoleDb();
    const usedBy = db
      .prepare('SELECT COUNT(*) AS cnt FROM collector_sources WHERE tenant_id = ? AND target_table = ?')
      .get(tenantId, schemaId) as { cnt: number };
    if (Number(usedBy.cnt) > 0) {
      return {
        ok: false,
        error: `Impossibile eliminare: ${usedBy.cnt} sorgente/i puntano ancora al dataset '${schemaId}'.`,
      };
    }
    db.prepare('DELETE FROM dataset_records WHERE tenant_id = ? AND dataset_id = ?').run(tenantId, schemaId);
    db.prepare('DELETE FROM dataset_schemas WHERE tenant_id = ? AND id = ?').run(tenantId, schemaId);
    return { ok: true };
  }

  // ---------------------------------------------------------------------------
  // Declarative Column Mapping CRUD
  // ---------------------------------------------------------------------------
  public getSourceMapping(tenantId: string, sourceId: string): ColumnMappingRule[] {
    const db = getConsoleDb();
    const row = db
      .prepare('SELECT mappings_json FROM source_mappings WHERE tenant_id = ? AND source_id = ?')
      .get(tenantId, sourceId) as { mappings_json: string } | undefined;
    if (!row) return [];
    try {
      const parsed = JSON.parse(row.mappings_json);
      return Array.isArray(parsed) ? (parsed as ColumnMappingRule[]) : [];
    } catch {
      return [];
    }
  }

  public saveSourceMapping(tenantId: string, sourceId: string, mappings: ColumnMappingRule[]): ColumnMappingRule[] {
    const db = getConsoleDb();
    const validOps = new Set<TransformOp>([
      'none',
      'trim',
      'uppercase',
      'lowercase',
      'eu_date',
      'eu_decimal',
      'default',
    ]);
    const sanitized: ColumnMappingRule[] = mappings
      .filter((m) => m && typeof m.targetField === 'string' && m.targetField.trim().length > 0)
      .map((m) => ({
        sourceColumn: String(m.sourceColumn ?? '').trim(),
        targetField: String(m.targetField).trim(),
        transform: validOps.has(m.transform) ? m.transform : 'none',
        defaultValue: m.defaultValue !== undefined ? String(m.defaultValue) : undefined,
      }));
    const now = new Date().toISOString();
    db.prepare(
      `INSERT OR REPLACE INTO source_mappings (tenant_id, source_id, mappings_json, updated_at)
       VALUES (?, ?, ?, ?)`,
    ).run(tenantId, sourceId, JSON.stringify(sanitized), now);
    return sanitized;
  }

  // ---------------------------------------------------------------------------
  // Schema Auto-Discovery from any of the 8 supported formats
  // ---------------------------------------------------------------------------
  public inferSchemaFromSample(options: {
    content: string;
    format: UniversalFormat;
    filename: string;
    parserOptions?: ParserOptions;
  }): InferredSchemaResult {
    const parsed = parseUniversalPayload(options.content, options.format, options.filename, options.parserOptions ?? {});
    const analyzed = parsed.records.slice(0, 200);
    const headerOrder: string[] = [];
    const headerSet = new Set<string>();

    for (const rec of analyzed) {
      for (const k of Object.keys(rec.fields)) {
        if (!headerSet.has(k)) {
          headerSet.add(k);
          headerOrder.push(k);
        }
      }
    }

    const usedNames = new Set<string>();
    const fields: SchemaFieldDef[] = [];
    const suggestedMappings: ColumnMappingRule[] = [];
    const uniqueCandidates: Array<{ name: string; score: number }> = [];

    for (const rawHeader of headerOrder) {
      let norm = normalizeIdentifier(rawHeader, 'col');
      let suffix = 2;
      while (usedNames.has(norm)) {
        norm = `${norm.slice(0, 58)}_${suffix++}`;
      }
      usedNames.add(norm);

      const nonEmptyValues: string[] = [];
      let emptyCount = 0;
      let sawEuDate = false;
      let sawEuDecimal = false;

      for (const rec of analyzed) {
        const val = rec.fields[rawHeader];
        if (val === undefined || val === null || String(val).trim() === '') {
          emptyCount++;
        } else {
          const s = String(val).trim();
          nonEmptyValues.push(s);
          if (EU_DATE_RE.test(s)) sawEuDate = true;
          if (EU_DECIMAL_RE.test(s)) sawEuDecimal = true;
        }
      }

      let inferredType: SchemaFieldType = 'string';
      if (nonEmptyValues.length > 0) {
        const allBool = nonEmptyValues.every((v) =>
          ['true', 'false', '0', '1', 'yes', 'no', 'si', 'sì'].includes(v.toLowerCase()),
        );
        const allIsoOrEuDate = nonEmptyValues.every((v) => ISO_DATE_RE.test(v) || EU_DATE_RE.test(v));
        const allTimestamp =
          !allIsoOrEuDate &&
          nonEmptyValues.every((v) => /^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(v) && !Number.isNaN(Date.parse(v)));
        const allInt = nonEmptyValues.every((v) => /^[+-]?\d+$/.test(v));
        const allDec = nonEmptyValues.every((v) => {
          const clean = v.replace(/[€$£\s]/g, '');
          if (EU_DECIMAL_RE.test(v)) return true;
          return /^[+-]?\d+(?:\.\d+)?$/.test(clean);
        });

        if (allIsoOrEuDate) inferredType = 'date';
        else if (allTimestamp) inferredType = 'timestamp';
        else if (allInt && !nonEmptyValues.every((v) => v === '0' || v === '1')) inferredType = 'integer';
        else if (allBool) inferredType = 'boolean';
        else if (allDec) inferredType = 'decimal';
        else inferredType = 'string';
      }

      const distinct = new Set(nonEmptyValues);
      const isRequired = emptyCount === 0 && nonEmptyValues.length > 0;
      const enumValues =
        inferredType === 'string' &&
        analyzed.length >= 4 &&
        distinct.size >= 2 &&
        distinct.size <= 6 &&
        distinct.size < nonEmptyValues.length * 0.6
          ? Array.from(distinct)
          : null;

      fields.push({
        name: norm,
        label: rawHeader,
        type: inferredType,
        required: isRequired,
        enumValues,
      });

      const suggestedTransform: TransformOp = sawEuDate
        ? 'eu_date'
        : sawEuDecimal
          ? 'eu_decimal'
          : 'trim';

      if (rawHeader !== norm || suggestedTransform !== 'trim') {
        suggestedMappings.push({
          sourceColumn: rawHeader,
          targetField: norm,
          transform: suggestedTransform,
        });
      }

      if (isRequired && distinct.size === nonEmptyValues.length) {
        let score = 1;
        if (/(^id$|_id$|_code$|codice|^sku$|^key$)/i.test(norm)) score = 10;
        else if (inferredType === 'string') score = 5;
        uniqueCandidates.push({ name: norm, score });
      }
    }

    uniqueCandidates.sort((a, b) => b.score - a.score);
    const primaryKey =
      uniqueCandidates.length > 0
        ? [uniqueCandidates[0].name]
        : fields.length > 0
          ? [fields[0].name]
          : ['id'];

    const baseName = options.filename.replace(/\.[^.]+$/, '');
    const suggestedId = normalizeIdentifier(baseName, 'custom_dataset');
    const suggestedName = baseName
      .replace(/[_-]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .trim() || 'Custom Dataset';

    return {
      suggestedId,
      suggestedName,
      primaryKey,
      fields,
      suggestedMappings,
      sampleRows: analyzed.slice(0, 5).map((r) => r.fields),
      rowsAnalyzed: analyzed.length,
      detectedHeaders: headerOrder,
    };
  }

  // ---------------------------------------------------------------------------
  // 3-Level Universal Data Contract Validation Engine
  // ---------------------------------------------------------------------------
  public validateBatchAgainstContract(
    schema: DatasetSchemaRecord,
    parsedRecords: Array<{ rowIndex: number; fields: Record<string, unknown> }>,
    mappings: ColumnMappingRule[],
  ): BatchContractResult {
    const validByKey = new Map<string, ValidatedDynamicRecord>();
    const quarantineErrors: ContractQuarantineError[] = [];
    const driftSet = new Set<string>();
    let duplicateCount = 0;

    for (const rec of parsedRecords) {
      const { mapped, unmapped } = applyColumnMapping(rec.fields, schema, mappings);
      const unmappedKeys = Object.keys(unmapped);
      for (const k of unmappedKeys) driftSet.add(k);

      // Drift Policy STRICT -> Quarantine immediately
      if (schema.driftPolicy === 'STRICT' && unmappedKeys.length > 0) {
        quarantineErrors.push({
          rowIndex: rec.rowIndex,
          errorCode: 'SCHEMA_DRIFT_EXTRA_COLUMN',
          errorDetail: `Drift Policy STRICT: colonne non dichiarate nello schema (${unmappedKeys.join(', ')}).`,
          rawRecord: rec.fields,
        });
        continue;
      }

      // Level 1: Field-level type & constraint validation
      const validatedData: Record<string, unknown> = {};
      let rowError: { code: string; detail: string } | null = null;

      for (const field of schema.fields) {
        const res = coerceAndValidateField(field, mapped[field.name]);
        if (!res.ok) {
          rowError = { code: res.code, detail: res.detail };
          break;
        }
        validatedData[field.name] = res.value;
      }

      if (rowError) {
        quarantineErrors.push({
          rowIndex: rec.rowIndex,
          errorCode: rowError.code,
          errorDetail: rowError.detail,
          rawRecord: rec.fields,
        });
        continue;
      }

      // Level 2: Cross-field rules
      let crossError: { code: string; detail: string } | null = null;
      for (const rule of schema.crossFieldRules) {
        if (!evaluateCrossFieldRule(rule, validatedData)) {
          crossError = {
            code: 'CROSS_FIELD_RULE_FAILED',
            detail:
              rule.message?.trim() ||
              `Violazione regola cross-field: ${rule.leftField} ${rule.operator} ${rule.rightField}.`,
          };
          break;
        }
      }

      if (crossError) {
        quarantineErrors.push({
          rowIndex: rec.rowIndex,
          errorCode: crossError.code,
          errorDetail: crossError.detail,
          rawRecord: rec.fields,
        });
        continue;
      }

      // Composite deterministic Primary Key
      const pkParts = schema.primaryKey.map((k) => {
        const val = validatedData[k];
        return val === null || val === undefined ? '' : String(val).trim();
      });
      if (pkParts.some((p) => !p)) {
        quarantineErrors.push({
          rowIndex: rec.rowIndex,
          errorCode: 'MISSING_PRIMARY_KEY',
          errorDetail: `Chiave primaria composita incompleta (${schema.primaryKey.join(', ')}).`,
          rawRecord: rec.fields,
        });
        continue;
      }
      const recordKey = pkParts.join('::');

      const extraPayload = schema.driftPolicy === 'FLEX' ? unmapped : {};
      const candidate: ValidatedDynamicRecord = {
        rowIndex: rec.rowIndex,
        recordKey,
        data: validatedData,
        extra: extraPayload,
      };

      // Intra-batch duplicate resolution
      if (validByKey.has(recordKey)) {
        duplicateCount++;
        const strat = schema.qualityGate.duplicateStrategy;
        if (strat === 'quarantine') {
          quarantineErrors.push({
            rowIndex: rec.rowIndex,
            errorCode: 'DUPLICATE_KEY_IN_BATCH',
            errorDetail: `Chiave primaria duplicata nel batch: '${recordKey}'.`,
            rawRecord: rec.fields,
          });
          continue;
        }
        if (strat === 'first_wins') {
          continue;
        }
        // last_wins overwrites
      }
      validByKey.set(recordKey, candidate);
    }

    const validRecords = Array.from(validByKey.values());
    const rowsRead = parsedRecords.length;
    const quarantinePct = rowsRead > 0 ? (quarantineErrors.length / rowsRead) * 100 : 0;
    const qualityScorePct = rowsRead > 0 ? Math.round((validRecords.length / rowsRead) * 1000) / 10 : 100;

    // Level 3: Batch Quality Gates
    let gatePassed = true;
    let gateFailureReason: string | null = null;
    if (schema.qualityGate.minRows > 0 && validRecords.length < schema.qualityGate.minRows) {
      gatePassed = false;
      gateFailureReason = `Quality Gate fallito: righe valide (${validRecords.length}) inferiori alla soglia minima (${schema.qualityGate.minRows}).`;
    } else if (rowsRead > 0 && quarantinePct > schema.qualityGate.maxQuarantinePct) {
      gatePassed = false;
      gateFailureReason = `Quality Gate fallito: quarantena ${quarantinePct.toFixed(1)}% supera la soglia massima consentita (${schema.qualityGate.maxQuarantinePct}%).`;
    }

    return {
      rowsRead,
      validRecords,
      quarantineErrors,
      driftColumns: Array.from(driftSet),
      duplicateCount,
      gatePassed,
      gateFailureReason,
      qualityScorePct,
    };
  }

  public revalidateSingleRecord(
    schema: DatasetSchemaRecord,
    rawRecord: Record<string, unknown>,
    mappings: ColumnMappingRule[],
  ): { ok: true; record: ValidatedDynamicRecord } | { ok: false; code: string; detail: string } {
    const res = this.validateBatchAgainstContract(schema, [{ rowIndex: 1, fields: rawRecord }], mappings);
    if (res.validRecords.length === 1) {
      return { ok: true, record: res.validRecords[0] };
    }
    const err = res.quarantineErrors[0];
    return {
      ok: false,
      code: err?.errorCode ?? 'VALIDATION_FAILED',
      detail: err?.errorDetail ?? 'Record non conforme allo schema.',
    };
  }

  // ---------------------------------------------------------------------------
  // Universal Dynamic Storage Upsert & Queries
  // ---------------------------------------------------------------------------
  public upsertDatasetRecords(
    tenantId: string,
    datasetId: string,
    schemaVersion: number,
    sourceId: string,
    runId: string,
    records: ValidatedDynamicRecord[],
  ): number {
    if (records.length === 0) return 0;
    const db = getConsoleDb();
    const now = new Date().toISOString();

    const dynUpsert = db.prepare(
      `INSERT INTO dataset_records
        (tenant_id, dataset_id, record_key, schema_version, data_json, extra_json, source_id, source_run_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (tenant_id, dataset_id, record_key) DO UPDATE SET
        schema_version = excluded.schema_version,
        data_json = excluded.data_json,
        extra_json = excluded.extra_json,
        source_id = excluded.source_id,
        source_run_id = excluded.source_run_id,
        updated_at = excluded.updated_at`,
    );

    db.exec('BEGIN');
    try {
      for (const rec of records) {
        dynUpsert.run(
          tenantId,
          datasetId,
          rec.recordKey,
          schemaVersion,
          JSON.stringify(rec.data),
          JSON.stringify(rec.extra),
          sourceId,
          runId,
          now,
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    return records.length;
  }

  public getDatasetRecord(
    tenantId: string,
    datasetId: string,
    recordKey: string,
  ): DynamicDatasetRecord | null {
    const db = getConsoleDb();
    const row = db
      .prepare(
        `SELECT * FROM dataset_records
         WHERE tenant_id = ? AND dataset_id = ? AND LOWER(record_key) = LOWER(?)
         LIMIT 1`,
      )
      .get(tenantId, datasetId, recordKey) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      datasetId: String(row.dataset_id),
      recordKey: String(row.record_key),
      schemaVersion: Number(row.schema_version ?? 1),
      data: JSON.parse(String(row.data_json ?? '{}')) as Record<string, unknown>,
      extra: JSON.parse(String(row.extra_json ?? '{}')) as Record<string, unknown>,
      sourceId: String(row.source_id),
      sourceRunId: String(row.source_run_id),
      updatedAt: String(row.updated_at),
    };
  }

  public queryDatasetRecords(
    tenantId: string,
    datasetId: string,
    opts: {
      page?: number;
      pageSize?: number;
      search?: string;
      sortBy?: string;
      sortDir?: string;
      exportAll?: boolean;
    } = {},
  ): {
    schema: DatasetSchemaRecord | null;
    items: DynamicDatasetRecord[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  } {
    const schema = this.getSchema(tenantId, datasetId);
    const db = getConsoleDb();

    const whereParts: string[] = ['tenant_id = ?', 'dataset_id = ?'];
    const params: Array<string | number> = [tenantId, datasetId];

    const search = (opts.search ?? '').trim().toLowerCase();
    if (search) {
      const like = `%${search}%`;
      whereParts.push('(LOWER(record_key) LIKE ? OR LOWER(data_json) LIKE ? OR LOWER(extra_json) LIKE ?)');
      params.push(like, like, like);
    }

    const whereSql = whereParts.join(' AND ');
    const total = Number(
      (db.prepare(`SELECT COUNT(*) AS cnt FROM dataset_records WHERE ${whereSql}`).get(...params) as { cnt: number }).cnt,
    );

    const sortDir = String(opts.sortDir ?? 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const allowedFieldNames = new Set((schema?.fields ?? []).map((f) => f.name));
    let orderSql = `updated_at ${sortDir}, record_key ASC`;
    if (opts.sortBy === 'record_key') {
      orderSql = `record_key ${sortDir}`;
    } else if (opts.sortBy && allowedFieldNames.has(opts.sortBy) && SAFE_FIELD_NAME_RE.test(opts.sortBy)) {
      orderSql = `json_extract(data_json, '$.${opts.sortBy}') ${sortDir}`;
    }

    const safePageSize = opts.exportAll
      ? Math.max(1, Math.min(20000, total || 1))
      : Math.max(1, Math.min(200, Number.isInteger(Number(opts.pageSize)) ? Number(opts.pageSize) : 10));
    const totalPages = Math.max(1, Math.ceil(total / safePageSize));
    const reqPage = Number.isInteger(Number(opts.page)) && Number(opts.page) >= 1 ? Number(opts.page) : 1;
    const safePage = opts.exportAll ? 1 : Math.min(reqPage, totalPages);
    const offset = (safePage - 1) * safePageSize;

    const rows = db
      .prepare(
        `SELECT * FROM dataset_records
         WHERE ${whereSql}
         ORDER BY ${orderSql}
         LIMIT ? OFFSET ?`,
      )
      .all(...params, safePageSize, offset) as Array<Record<string, unknown>>;

    const items: DynamicDatasetRecord[] = rows.map((r) => ({
      datasetId: String(r.dataset_id),
      recordKey: String(r.record_key),
      schemaVersion: Number(r.schema_version ?? 1),
      data: JSON.parse(String(r.data_json ?? '{}')) as Record<string, unknown>,
      extra: JSON.parse(String(r.extra_json ?? '{}')) as Record<string, unknown>,
      sourceId: String(r.source_id),
      sourceRunId: String(r.source_run_id),
      updatedAt: String(r.updated_at),
    }));

    return {
      schema,
      items,
      total,
      page: safePage,
      pageSize: safePageSize,
      totalPages,
    };
  }

  // ---------------------------------------------------------------------------
  // Milestone 1: Live Row-by-Row Mapping Preview
  // ---------------------------------------------------------------------------
  public previewColumnMapping(
    schema: DatasetSchemaRecord,
    rawRecords: Array<{ rowIndex: number; fields: Record<string, unknown> }>,
    mappings: ColumnMappingRule[],
    limit = 25,
  ): MappingPreviewResult {
    const slice = rawRecords.slice(0, Math.max(1, Math.min(100, limit)));
    const driftSet = new Set<string>();
    const headerSet = new Set<string>();
    const rows: MappingPreviewRow[] = [];
    let validCount = 0;
    let quarantinedCount = 0;

    for (const rec of slice) {
      for (const k of Object.keys(rec.fields)) headerSet.add(k);
      const { mapped, unmapped } = applyColumnMapping(rec.fields, schema, mappings);
      const unmappedKeys = Object.keys(unmapped);
      for (const k of unmappedKeys) driftSet.add(k);

      if (schema.driftPolicy === 'STRICT' && unmappedKeys.length > 0) {
        quarantinedCount++;
        rows.push({
          rowIndex: rec.rowIndex,
          raw: rec.fields,
          mapped,
          validated: {},
          extra: unmapped,
          status: 'quarantine',
          errorCode: 'SCHEMA_DRIFT_EXTRA_COLUMN',
          errorDetail: `Drift Policy STRICT: colonne non dichiarate (${unmappedKeys.join(', ')}).`,
          recordKey: null,
        });
        continue;
      }

      const validated: Record<string, unknown> = {};
      let err: { code: string; detail: string } | null = null;
      for (const field of schema.fields) {
        const res = coerceAndValidateField(field, mapped[field.name]);
        if (!res.ok) {
          err = { code: res.code, detail: res.detail };
          break;
        }
        validated[field.name] = res.value;
      }

      if (!err) {
        for (const rule of schema.crossFieldRules) {
          if (!evaluateCrossFieldRule(rule, validated)) {
            err = {
              code: 'CROSS_FIELD_RULE_FAILED',
              detail:
                rule.message?.trim() ||
                `Violazione regola cross-field: ${rule.leftField} ${rule.operator} ${rule.rightField}.`,
            };
            break;
          }
        }
      }

      const pkParts = schema.primaryKey.map((k) => {
        const val = validated[k];
        return val === null || val === undefined ? '' : String(val).trim();
      });
      if (!err && pkParts.some((p) => !p)) {
        err = {
          code: 'MISSING_PRIMARY_KEY',
          detail: `Chiave primaria composita incompleta (${schema.primaryKey.join(', ')}).`,
        };
      }

      if (err) {
        quarantinedCount++;
        rows.push({
          rowIndex: rec.rowIndex,
          raw: rec.fields,
          mapped,
          validated,
          extra: schema.driftPolicy === 'FLEX' ? unmapped : {},
          status: 'quarantine',
          errorCode: err.code,
          errorDetail: err.detail,
          recordKey: null,
        });
      } else {
        validCount++;
        rows.push({
          rowIndex: rec.rowIndex,
          raw: rec.fields,
          mapped,
          validated,
          extra: schema.driftPolicy === 'FLEX' ? unmapped : {},
          status: 'valid',
          errorCode: null,
          errorDetail: null,
          recordKey: pkParts.join('::'),
        });
      }
    }

    return {
      totalSampleRows: slice.length,
      validCount,
      quarantinedCount,
      driftColumns: Array.from(driftSet),
      detectedHeaders: Array.from(headerSet),
      rows,
    };
  }

  // ---------------------------------------------------------------------------
  // Milestone 2: Immutable Schema Versioning, Structural Diff & Backfill
  // ---------------------------------------------------------------------------
  public saveSchemaVersionSnapshot(
    tenantId: string,
    schema: DatasetSchemaRecord,
    changeSummary: string,
    createdBy = 'system',
  ): void {
    const db = getConsoleDb();
    db.prepare(
      `INSERT OR IGNORE INTO dataset_schema_versions
        (tenant_id, schema_id, version, primary_key_json, fields_json, cross_field_rules_json, drift_policy, quality_gate_json, change_summary, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      tenantId,
      schema.id,
      schema.version,
      JSON.stringify(schema.primaryKey),
      JSON.stringify(schema.fields),
      JSON.stringify(schema.crossFieldRules),
      schema.driftPolicy,
      JSON.stringify(schema.qualityGate),
      changeSummary,
      createdBy,
      schema.updatedAt || new Date().toISOString(),
    );
  }

  public listSchemaVersions(tenantId: string, schemaId: string): SchemaVersionSnapshot[] {
    const current = this.getSchema(tenantId, schemaId);
    if (current) {
      this.saveSchemaVersionSnapshot(tenantId, current, 'Baseline snapshot', 'system');
    }
    const db = getConsoleDb();
    const rows = db
      .prepare(
        `SELECT * FROM dataset_schema_versions
         WHERE tenant_id = ? AND schema_id = ?
         ORDER BY version DESC`,
      )
      .all(tenantId, schemaId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      schemaId: String(r.schema_id),
      version: Number(r.version),
      primaryKey: JSON.parse(String(r.primary_key_json ?? '["id"]')) as string[],
      fields: JSON.parse(String(r.fields_json ?? '[]')) as SchemaFieldDef[],
      crossFieldRules: JSON.parse(String(r.cross_field_rules_json ?? '[]')) as CrossFieldRule[],
      driftPolicy: (String(r.drift_policy || 'IGNORE_EXTRA') as DriftPolicy),
      qualityGate: JSON.parse(String(r.quality_gate_json ?? '{}')) as QualityGateConfig,
      changeSummary: String(r.change_summary ?? ''),
      createdBy: String(r.created_by ?? 'system'),
      createdAt: String(r.created_at ?? ''),
    }));
  }

  public computeSchemaDiff(
    fromSchema: Pick<DatasetSchemaRecord, 'id' | 'version' | 'primaryKey' | 'fields' | 'crossFieldRules' | 'driftPolicy'>,
    toSchema: Pick<DatasetSchemaRecord, 'id' | 'version' | 'primaryKey' | 'fields' | 'crossFieldRules' | 'driftPolicy'>,
  ): SchemaDiffResult {
    const fromMap = new Map(fromSchema.fields.map((f) => [f.name, f]));
    const toMap = new Map(toSchema.fields.map((f) => [f.name, f]));
    const fieldDiffs: SchemaFieldDiff[] = [];

    for (const [name, toF] of toMap.entries()) {
      const fromF = fromMap.get(name);
      if (!fromF) {
        fieldDiffs.push({
          field: name,
          change: 'added',
          breaking: Boolean(toF.required),
          details: [
            `Aggiunto campo '${name}' (${toF.type}${toF.required ? ', obbligatorio — BREAKING su record esistenti senza default' : ', opzionale'})`,
          ],
        });
      } else {
        const details: string[] = [];
        let breaking = false;
        if (fromF.type !== toF.type) {
          details.push(`Tipo cambiato: ${fromF.type} -> ${toF.type}`);
          breaking = true;
        }
        if (!fromF.required && toF.required) {
          details.push('Diventato obbligatorio (required: true)');
          breaking = true;
        } else if (fromF.required && !toF.required) {
          details.push('Reso opzionale (required: false)');
        }
        if ((fromF.min ?? null) !== (toF.min ?? null)) {
          details.push(`Min: ${fromF.min ?? 'nessuno'} -> ${toF.min ?? 'nessuno'}`);
          if (toF.min !== null && toF.min !== undefined && (fromF.min === null || fromF.min === undefined || toF.min > fromF.min)) {
            breaking = true;
          }
        }
        if ((fromF.max ?? null) !== (toF.max ?? null)) {
          details.push(`Max: ${fromF.max ?? 'nessuno'} -> ${toF.max ?? 'nessuno'}`);
          if (toF.max !== null && toF.max !== undefined && (fromF.max === null || fromF.max === undefined || toF.max < fromF.max)) {
            breaking = true;
          }
        }
        if ((fromF.regex ?? null) !== (toF.regex ?? null)) {
          details.push(`Regex: ${fromF.regex ?? 'nessuna'} -> ${toF.regex ?? 'nessuna'}`);
          if (toF.regex) breaking = true;
        }
        const fromEnum = JSON.stringify(fromF.enumValues ?? null);
        const toEnum = JSON.stringify(toF.enumValues ?? null);
        if (fromEnum !== toEnum) {
          details.push(`Valori ammessi modificati`);
          if (toF.enumValues && toF.enumValues.length > 0) breaking = true;
        }
        if (details.length > 0) {
          fieldDiffs.push({ field: name, change: 'modified', breaking, details });
        }
      }
    }

    for (const [name] of fromMap.entries()) {
      if (!toMap.has(name)) {
        fieldDiffs.push({
          field: name,
          change: 'removed',
          breaking: true,
          details: [`Rimosso campo '${name}'`],
        });
      }
    }

    const primaryKeyChanged = JSON.stringify(fromSchema.primaryKey) !== JSON.stringify(toSchema.primaryKey);
    const driftPolicyChanged =
      fromSchema.driftPolicy !== toSchema.driftPolicy
        ? { from: fromSchema.driftPolicy, to: toSchema.driftPolicy }
        : null;
    const crossFieldRulesChanged =
      JSON.stringify(fromSchema.crossFieldRules) !== JSON.stringify(toSchema.crossFieldRules);

    const breaking =
      primaryKeyChanged ||
      (driftPolicyChanged !== null && driftPolicyChanged.to === 'STRICT') ||
      crossFieldRulesChanged ||
      fieldDiffs.some((d) => d.breaking);

    const parts: string[] = [];
    const added = fieldDiffs.filter((d) => d.change === 'added').length;
    const removed = fieldDiffs.filter((d) => d.change === 'removed').length;
    const modified = fieldDiffs.filter((d) => d.change === 'modified').length;
    if (added > 0) parts.push(`+${added} campi`);
    if (removed > 0) parts.push(`-${removed} campi`);
    if (modified > 0) parts.push(`~${modified} modificati`);
    if (primaryKeyChanged) parts.push('PK cambiata');
    if (driftPolicyChanged) parts.push(`Drift ${driftPolicyChanged.from}->${driftPolicyChanged.to}`);
    if (crossFieldRulesChanged) parts.push('Cross-field aggiornate');
    const summary = parts.length > 0 ? `${parts.join(', ')}${breaking ? ' [BREAKING]' : ' [COMPATIBLE]'}` : 'Metadati aggiornati';

    return {
      schemaId: toSchema.id,
      fromVersion: fromSchema.version,
      toVersion: toSchema.version,
      breaking,
      primaryKeyChanged,
      driftPolicyChanged,
      fieldDiffs,
      crossFieldRulesChanged,
      summary,
    };
  }

  public diffSchemaVersions(
    tenantId: string,
    schemaId: string,
    fromVersion: number,
    toVersion: number,
  ): { ok: true; diff: SchemaDiffResult } | { ok: false; error: string } {
    const versions = this.listSchemaVersions(tenantId, schemaId);
    const vFrom = versions.find((v) => v.version === fromVersion);
    const vTo = versions.find((v) => v.version === toVersion);
    if (!vFrom || !vTo) {
      return { ok: false, error: `Versioni richieste non trovate (from=v${fromVersion}, to=v${toVersion}).` };
    }
    return {
      ok: true,
      diff: this.computeSchemaDiff(
        { id: schemaId, ...vFrom },
        { id: schemaId, ...vTo },
      ),
    };
  }

  public backfillSchemaVersion(
    tenantId: string,
    schemaId: string,
    opts: {
      dryRun?: boolean;
      defaultValues?: Record<string, unknown>;
      quarantineIncompatible?: boolean;
    } = {},
  ): { ok: true; result: SchemaBackfillResult } | { ok: false; error: string } {
    const schema = this.getSchema(tenantId, schemaId);
    if (!schema) return { ok: false, error: `Schema '${schemaId}' non trovato.` };

    const dryRun = opts.dryRun !== false;
    const defaults = opts.defaultValues ?? {};
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT * FROM dataset_records WHERE tenant_id = ? AND dataset_id = ? ORDER BY updated_at DESC')
      .all(tenantId, schemaId) as Array<Record<string, unknown>>;

    let compatibleCount = 0;
    let incompatibleCount = 0;
    let updatedCount = 0;
    let quarantinedCount = 0;
    const samples: SchemaBackfillSample[] = [];
    const now = new Date().toISOString();

    const updateStmt = db.prepare(
      `UPDATE dataset_records
       SET schema_version = ?, data_json = ?, extra_json = ?, updated_at = ?
       WHERE tenant_id = ? AND dataset_id = ? AND record_key = ?`,
    );

    if (!dryRun) db.exec('BEGIN');
    try {
      for (const r of rows) {
        const recordKey = String(r.record_key);
        const fromVersion = Number(r.schema_version ?? 1);
        const currentData = JSON.parse(String(r.data_json ?? '{}')) as Record<string, unknown>;
        const currentExtra = JSON.parse(String(r.extra_json ?? '{}')) as Record<string, unknown>;

        // Merge current data + extra (in case a FLEX extra field was promoted to first-class schema field!) + defaults
        const candidateInput: Record<string, unknown> = { ...currentExtra, ...currentData };
        for (const [k, v] of Object.entries(defaults)) {
          if (candidateInput[k] === undefined || candidateInput[k] === null || String(candidateInput[k]).trim() === '') {
            candidateInput[k] = v;
          }
        }

        const check = this.revalidateSingleRecord(schema, candidateInput, []);
        if (check.ok) {
          compatibleCount++;
          if (samples.length < 15) {
            samples.push({
              recordKey,
              fromVersion,
              compatible: true,
              errorCode: null,
              errorDetail: null,
              before: currentData,
              after: check.record.data,
            });
          }
          if (!dryRun) {
            updateStmt.run(
              schema.version,
              JSON.stringify(check.record.data),
              JSON.stringify(check.record.extra),
              now,
              tenantId,
              schemaId,
              recordKey,
            );
            updatedCount++;
          }
        } else {
          incompatibleCount++;
          if (samples.length < 15) {
            samples.push({
              recordKey,
              fromVersion,
              compatible: false,
              errorCode: check.code,
              errorDetail: check.detail,
              before: currentData,
              after: candidateInput,
            });
          }
          if (!dryRun && opts.quarantineIncompatible) {
            const runId = String(r.source_run_id || 'schema_backfill');
            // Ensure a run record exists for FK integrity if needed
            const existingRun = db
              .prepare('SELECT run_id FROM collector_runs WHERE run_id = ?')
              .get(runId);
            if (existingRun) {
              db.prepare(
                `INSERT INTO quarantine_rows
                  (tenant_id, run_id, source_id, row_index, error_code, error_detail, raw_record_json, created_at, resolution_status)
                 VALUES (?, ?, ?, 0, ?, ?, ?, ?, 'OPEN')`,
              ).run(
                tenantId,
                runId,
                String(r.source_id || schemaId),
                `BACKFILL_V${schema.version}_${check.code}`,
                check.detail,
                JSON.stringify(candidateInput),
                now,
              );
              quarantinedCount++;
            }
          }
        }
      }
      if (!dryRun) db.exec('COMMIT');
    } catch (err) {
      if (!dryRun) db.exec('ROLLBACK');
      throw err;
    }

    return {
      ok: true,
      result: {
        schemaId,
        targetVersion: schema.version,
        dryRun,
        totalRecords: rows.length,
        compatibleCount,
        incompatibleCount,
        updatedCount,
        quarantinedCount,
        samples,
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Milestone 2: Column-Level Data Lineage
  // ---------------------------------------------------------------------------
  public recordColumnLineage(
    tenantId: string,
    params: {
      sourceId: string;
      runId: string;
      sourceFile: string;
      schema: DatasetSchemaRecord;
      mappings: ColumnMappingRule[];
      sampleCount: number;
      detectedHeaders: string[];
    },
  ): number {
    const db = getConsoleDb();
    const now = new Date().toISOString();
    const stmt = db.prepare(
      `INSERT INTO column_lineage_edges
        (tenant_id, source_id, run_id, source_file, source_column, transform, target_dataset_id, schema_version, target_field, sample_count, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const mappedTargets = new Set<string>();
    const headersLower = new Map((params.detectedHeaders ?? []).map((h) => [h.toLowerCase(), h]));
    const aliasesForSchema = BUILTIN_ALIASES[params.schema.id] ?? {};
    let count = 0;

    db.exec('BEGIN');
    try {
      for (const rule of params.mappings) {
        if (!rule.targetField) continue;
        mappedTargets.add(rule.targetField);
        stmt.run(
          tenantId,
          params.sourceId,
          params.runId,
          params.sourceFile,
          rule.sourceColumn || '(default)',
          rule.transform || 'none',
          params.schema.id,
          params.schema.version,
          rule.targetField,
          params.sampleCount,
          now,
        );
        count++;
      }

      for (const field of params.schema.fields) {
        if (mappedTargets.has(field.name)) continue;
        let matchedSrc = headersLower.get(field.name.toLowerCase());
        if (!matchedSrc) {
          for (const alias of aliasesForSchema[field.name] ?? []) {
            const hit = headersLower.get(alias.toLowerCase());
            if (hit) {
              matchedSrc = hit;
              break;
            }
          }
        }
        if (matchedSrc) {
          stmt.run(
            tenantId,
            params.sourceId,
            params.runId,
            params.sourceFile,
            matchedSrc,
            'auto_match',
            params.schema.id,
            params.schema.version,
            field.name,
            params.sampleCount,
            now,
          );
          count++;
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    return count;
  }

  public queryColumnLineage(
    tenantId: string,
    opts: { datasetId?: string; fieldName?: string; sourceId?: string; limit?: number } = {},
  ): ColumnLineageEdge[] {
    const db = getConsoleDb();
    const where: string[] = ['tenant_id = ?'];
    const params: Array<string | number> = [tenantId];

    if (opts.datasetId) {
      where.push('target_dataset_id = ?');
      params.push(opts.datasetId);
    }
    if (opts.fieldName) {
      where.push('target_field = ?');
      params.push(opts.fieldName);
    }
    if (opts.sourceId) {
      where.push('source_id = ?');
      params.push(opts.sourceId);
    }
    const limit = Math.max(1, Math.min(200, opts.limit ?? 100));
    const rows = db
      .prepare(
        `SELECT * FROM column_lineage_edges
         WHERE ${where.join(' AND ')}
         ORDER BY id DESC
         LIMIT ?`,
      )
      .all(...params, limit) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: Number(r.id),
      sourceId: String(r.source_id),
      runId: String(r.run_id),
      sourceFile: String(r.source_file),
      sourceColumn: String(r.source_column),
      transform: String(r.transform),
      targetDatasetId: String(r.target_dataset_id),
      schemaVersion: Number(r.schema_version),
      targetField: String(r.target_field),
      sampleCount: Number(r.sample_count ?? 0),
      recordedAt: String(r.recorded_at),
    }));
  }
}

export const contractManager = new ContractSchemaManager();
