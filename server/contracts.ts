import type {
  ColumnLineageEdge,
  ColumnMappingRule,
  CrossFieldOp,
  CrossFieldRule,
  DatasetSchemaRecord,
  DriftPolicy,
  DuplicateStrategy,
  DynamicDatasetRecord,
  InferredSchemaResult,
  MappingPreviewResult,
  MappingPreviewRow,
  QualityGateConfig,
  SchemaBackfillResult,
  SchemaBackfillSample,
  SchemaDiffResult,
  SchemaFieldDef,
  SchemaFieldDiff,
  SchemaFieldType,
  SchemaVersionSnapshot,
  TransformOp,
} from '../shared/types/schemas.js';
import { contractsRepo, type DatasetSchemaDbRow } from './db/repositories/contractsRepo.js';
import { toDate, toIso } from './db/repositories/utils.js';
import { type ParserOptions, parseUniversalPayload, type UniversalFormat } from './parsers.js';
import { DATASET_ID_RE } from './tenantStore.js';

export type {
  ColumnLineageEdge,
  ColumnMappingRule,
  CrossFieldOp,
  CrossFieldRule,
  DatasetSchemaRecord,
  DriftPolicy,
  DuplicateStrategy,
  DynamicDatasetRecord,
  InferredSchemaResult,
  MappingPreviewResult,
  MappingPreviewRow,
  QualityGateConfig,
  SchemaBackfillResult,
  SchemaBackfillSample,
  SchemaDiffResult,
  SchemaFieldDef,
  SchemaFieldDiff,
  SchemaFieldType,
  SchemaVersionSnapshot,
  TransformOp,
};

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

export function normalizeNumericString(raw: string, fieldType: 'integer' | 'decimal' = 'decimal'): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;

  const hasEur = /€|\bEUR\b/i.test(trimmed);
  const hasUsdOrGbp = /[$£]|\b(?:USD|GBP)\b/i.test(trimmed);

  // Remove currency symbols/ISO codes and normalize spaces/non-breaking spaces inside numbers
  let s = trimmed
    .replace(/\b(?:EUR|USD|GBP|CHF)\b/gi, '')
    .replace(/[€$£]/g, '')
    .replace(/[\u00A0\u202F]/g, ' ')
    .trim();

  // Extract optional leading or trailing sign
  let sign = '';
  if (s.startsWith('+') || s.startsWith('-')) {
    sign = s[0] === '-' ? '-' : '';
    s = s.slice(1).trim();
  } else if (s.endsWith('+') || s.endsWith('-')) {
    sign = s[s.length - 1] === '-' ? '-' : '';
    s = s.slice(0, -1).trim();
  }

  // Strip Swiss/Italian apostrophe thousands separators (e.g. 1'250.50, 1'250,50, 1'250'000)
  if (/^\d{1,3}(?:['’]\d{3})+(?:[.,]\d+)?$/.test(s)) {
    s = s.replace(/['’]/g, '');
  }

  // Strip space thousands separators (e.g. "1 250,50", "1 250 000.75")
  if (/^\d{1,3}(?:\s+\d{3})+(?:[.,]\d+)?$/.test(s)) {
    s = s.replace(/\s+/g, '');
  } else {
    s = s.replace(/\s+/g, '');
  }

  const hasComma = s.includes(',');
  const hasDot = s.includes('.');

  if (hasComma && hasDot) {
    // Unambiguous: the LAST separator is the decimal mark (1.250,50 -> EU, 1,250.50 -> US)
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma > lastDot) {
      // EU/IT: dots are thousands, comma is decimal
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      // US/UK: commas are thousands, dot is decimal
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    const commaCount = (s.match(/,/g) || []).length;
    if (commaCount > 1 && /^\d{1,3}(?:,\d{3})+$/.test(s)) {
      // Unambiguous US thousands integer: 1,250,000
      s = s.replace(/,/g, '');
    } else if (commaCount === 1 && /^\d{1,3},\d{3}$/.test(s) && (fieldType === 'integer' || hasUsdOrGbp)) {
      // Integer or explicit USD/GBP currency with single comma thousands group: 1,250 / $1,250
      s = s.replace(/,/g, '');
    } else if (commaCount === 1) {
      // Single comma decimal: 89,90 -> 89.90
      s = s.replace(',', '.');
    }
  } else if (hasDot) {
    const dotCount = (s.match(/\./g) || []).length;
    if (dotCount > 1 && /^\d{1,3}(?:\.\d{3})+$/.test(s)) {
      // Unambiguous EU thousands integer: 1.250.000
      s = s.replace(/\./g, '');
    } else if (dotCount === 1 && /^\d{1,3}\.\d{3}$/.test(s) && (fieldType === 'integer' || hasEur)) {
      // Integer or explicit EUR currency with single dot thousands group: 1.250 / € 1.250
      s = s.replace(/\./g, '');
    }
  }

  return `${sign}${s}`;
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
      return normalizeNumericString(str, 'decimal');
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

    let rawVal: unknown;
    if (srcCol) {
      if (Object.hasOwn(rawFields, srcCol)) {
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
    if (Object.hasOwn(mapped, field.name)) continue;

    if (Object.hasOwn(rawFields, field.name)) {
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
    let normalizedNum: number;
    if (typeof rawVal === 'number') {
      normalizedNum = rawVal;
    } else {
      const cleanedNumStr = normalizeNumericString(strVal, field.type);
      normalizedNum = cleanedNumStr.length > 0 ? Number(cleanedNumStr) : Number.NaN;
    }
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
    // Support Excel 1900 numeric serial dates (e.g. 46374 -> 2026-12-18)
    if (typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal >= 1 && rawVal <= 2958465) {
      const excelEpochMs = Date.UTC(1899, 11, 30);
      const dt = new Date(excelEpochMs + Math.floor(rawVal) * 86_400_000);
      if (!Number.isNaN(dt.getTime())) {
        return { ok: true, value: dt.toISOString().slice(0, 10) };
      }
    }
    let isoDate = strVal;
    const euMatch = strVal.match(EU_DATE_RE);
    if (euMatch) {
      isoDate = `${euMatch[3]}-${euMatch[2].padStart(2, '0')}-${euMatch[1].padStart(2, '0')}`;
    } else if (isoDate.length > 10 && /^\d{4}-\d{2}-\d{2}[ T]/.test(isoDate)) {
      isoDate = isoDate.slice(0, 10);
    }
    if (!ISO_DATE_RE.test(isoDate)) {
      return {
        ok: false,
        code: `INVALID_${field.name.toUpperCase()}`,
        detail: `Campo data '${field.name}' non valido ('${strVal}', atteso YYYY-MM-DD o GG/MM/AAAA).`,
      };
    }
    const [y, m, d] = isoDate.split('-').map(Number);
    const utcCheck = new Date(Date.UTC(y, m - 1, d));
    if (
      Number.isNaN(utcCheck.getTime()) ||
      utcCheck.getUTCFullYear() !== y ||
      utcCheck.getUTCMonth() + 1 !== m ||
      utcCheck.getUTCDate() !== d
    ) {
      return {
        ok: false,
        code: `INVALID_${field.name.toUpperCase()}`,
        detail: `Campo data '${field.name}' non rappresenta una data di calendario valida ('${strVal}').`,
      };
    }
    return { ok: true, value: isoDate };
  }

  if (field.type === 'timestamp') {
    // Support Excel 1900 numeric serial timestamps (e.g. 46374.6041666667 -> 2026-12-18T14:30:00.000Z)
    if (typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal >= 1 && rawVal <= 2958465) {
      const excelEpochMs = Date.UTC(1899, 11, 30);
      const dt = new Date(excelEpochMs + Math.round(rawVal * 86_400_000));
      if (!Number.isNaN(dt.getTime())) {
        return { ok: true, value: dt.toISOString() };
      }
    }
    let normalizedTs = strVal;
    // Accept Italian/EU datetime format DD/MM/YYYY HH:mm[:ss] (treated deterministically as UTC)
    const euTsMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(
      strVal,
    );
    if (euTsMatch) {
      const dd = Number(euTsMatch[1]);
      const mm = Number(euTsMatch[2]);
      const yyyy = Number(euTsMatch[3]);
      const hh = Number(euTsMatch[4]);
      const mi = Number(euTsMatch[5]);
      const ss = euTsMatch[6] ? Number(euTsMatch[6]) : 0;
      const ms = euTsMatch[7] ? Number(euTsMatch[7].padEnd(3, '0')) : 0;
      const dt = new Date(Date.UTC(yyyy, mm - 1, dd, hh, mi, ss, ms));
      if (
        Number.isNaN(dt.getTime()) ||
        dt.getUTCFullYear() !== yyyy ||
        dt.getUTCMonth() + 1 !== mm ||
        dt.getUTCDate() !== dd ||
        dt.getUTCHours() !== hh ||
        dt.getUTCMinutes() !== mi ||
        dt.getUTCSeconds() !== ss
      ) {
        return {
          ok: false,
          code: `INVALID_${field.name.toUpperCase()}`,
          detail: `Campo timestamp '${field.name}' non valido ('${strVal}').`,
        };
      }
      return { ok: true, value: dt.toISOString() };
    }
    // Interpret naive ISO datetimes without offset deterministically as UTC (never host local timezone)
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(normalizedTs)) {
      normalizedTs = `${normalizedTs.replace(' ', 'T')}Z`;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(normalizedTs)) {
      normalizedTs = `${normalizedTs}T00:00:00.000Z`;
    }
    const parsed = Date.parse(normalizedTs);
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
    let re: RegExp;
    try {
      re = new RegExp(field.regex.trim());
    } catch {
      return {
        ok: false,
        code: `REGEX_INVALID_${field.name.toUpperCase()}`,
        detail: `Pattern regex non valido su '${field.name}'.`,
      };
    }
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

const CROSS_FIELD_OP_ALIASES: Record<string, CrossFieldRule['operator']> = {
  gte: 'gte',
  '>=': 'gte',
  gt: 'gt',
  '>': 'gt',
  lte: 'lte',
  '<=': 'lte',
  lt: 'lt',
  '<': 'lt',
  eq: 'eq',
  '=': 'eq',
  '==': 'eq',
  neq: 'neq',
  '!=': 'neq',
  '<>': 'neq',
};

function normalizeCrossFieldOperator(op: unknown): CrossFieldRule['operator'] | null {
  const key = String(op ?? '')
    .trim()
    .toLowerCase();
  return CROSS_FIELD_OP_ALIASES[key] ?? null;
}

function normalizeCrossFieldRules(rules: CrossFieldRule[] | undefined): CrossFieldRule[] {
  return (rules ?? []).map((r) => ({
    ...r,
    operator: normalizeCrossFieldOperator(r.operator) ?? r.operator,
  }));
}

function evaluateCrossFieldRule(rule: CrossFieldRule, data: Record<string, unknown>): boolean {
  const left = data[rule.leftField];
  const right = data[rule.rightField];
  if (left === null || left === undefined || right === null || right === undefined) return true;

  const bothNum = typeof left === 'number' && typeof right === 'number';
  const a = bothNum ? left : String(left);
  const b = bothNum ? right : String(right);
  const op = normalizeCrossFieldOperator(rule.operator);

  switch (op) {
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
    default:
      return false;
  }
}

export class ContractSchemaManager {
  public async ensureDefaultSchemasSeeded(tenantId: string): Promise<void> {
    const now = new Date();

    const realEstateFields: SchemaFieldDef[] = [
      { name: 'asset_code', label: 'Codice Immobile', type: 'string', required: true, minLength: 2, maxLength: 64 },
      {
        name: 'municipality_code',
        label: 'Codice Comune',
        type: 'string',
        required: true,
        minLength: 2,
        maxLength: 16,
      },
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

    await contractsRepo.seedDefaultSchemas(tenantId, [
      {
        id: 'real_estate_assets',
        name: 'Quotazioni Immobiliari (OMI)',
        description:
          'Dataset strutturato predefinito per quotazioni immobiliari con validazione superficie, prezzo e data rilevazione.',
        primaryKey: ['asset_code'],
        fields: realEstateFields,
        crossFieldRules: [],
        driftPolicy: 'IGNORE_EXTRA',
        qualityGate: defaultGate as unknown as Record<string, unknown>,
        now,
      },
      {
        id: 'infrastructure_works',
        name: 'Cantieri & Opere Infrastrutturali',
        description:
          'Dataset strutturato predefinito per avanzamento opere pubbliche, imprese appaltatrici e budget cantieri.',
        primaryKey: ['work_code'],
        fields: infraFields,
        crossFieldRules: [],
        driftPolicy: 'IGNORE_EXTRA',
        qualityGate: defaultGate as unknown as Record<string, unknown>,
        now,
      },
    ]);
  }

  private mapSchemaRow(r: DatasetSchemaDbRow, recordCount?: number): DatasetSchemaRecord {
    const rawPolicy = String(r.driftPolicy ?? 'IGNORE_EXTRA').toUpperCase();
    const driftPolicy: DriftPolicy = rawPolicy === 'STRICT' || rawPolicy === 'FLEX' ? rawPolicy : 'IGNORE_EXTRA';
    const parsedGate = (r.qualityGate ?? {}) as Partial<QualityGateConfig>;
    const rawDup = String(parsedGate.duplicateStrategy ?? 'last_wins');
    const duplicateStrategy: DuplicateStrategy =
      rawDup === 'first_wins' || rawDup === 'quarantine' ? rawDup : 'last_wins';

    return {
      id: r.id,
      tenantId: r.tenantId,
      name: r.name,
      description: r.description ?? '',
      version: Number(r.version ?? 1),
      primaryKey: Array.isArray(r.primaryKey) ? r.primaryKey : ['id'],
      fields: Array.isArray(r.fields) ? (r.fields as SchemaFieldDef[]) : [],
      crossFieldRules: Array.isArray(r.crossFieldRules) ? (r.crossFieldRules as CrossFieldRule[]) : [],
      driftPolicy,
      qualityGate: {
        maxQuarantinePct:
          typeof parsedGate.maxQuarantinePct === 'number'
            ? Math.max(0, Math.min(100, parsedGate.maxQuarantinePct))
            : 100,
        minRows: typeof parsedGate.minRows === 'number' ? Math.max(0, Math.floor(parsedGate.minRows)) : 0,
        duplicateStrategy,
      },
      isSystem: Boolean(r.isSystem),
      recordCount,
      createdAt: toIso(r.createdAt),
      updatedAt: toIso(r.updatedAt),
    };
  }

  public async listSchemas(tenantId: string): Promise<DatasetSchemaRecord[]> {
    await this.ensureDefaultSchemasSeeded(tenantId);
    const [counts, rows] = await Promise.all([
      contractsRepo.getDatasetRecordCounts(tenantId),
      contractsRepo.listSchemas(tenantId),
    ]);
    return rows.map((r) => this.mapSchemaRow(r, counts.get(r.id) ?? 0));
  }

  public async getSchema(tenantId: string, schemaId: string): Promise<DatasetSchemaRecord | null> {
    await this.ensureDefaultSchemasSeeded(tenantId);
    const row = await contractsRepo.getSchema(tenantId, schemaId);
    if (!row) return null;
    const counts = await contractsRepo.getDatasetRecordCounts(tenantId);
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
      if (!normalizeCrossFieldOperator(r.operator)) {
        return `Operatore cross-field non valido '${String(r.operator)}' (consentiti: gte, gt, lte, lt, eq, neq).`;
      }
    }
    return null;
  }

  public async createSchema(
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
  ): Promise<{ ok: true; schema: DatasetSchemaRecord } | { ok: false; error: string }> {
    await this.ensureDefaultSchemasSeeded(tenantId);
    const id = input.id.trim().toLowerCase();
    const err = this.validateSchemaPayload({ ...input, id });
    if (err) return { ok: false, error: err };

    if (await this.getSchema(tenantId, id)) {
      return { ok: false, error: `Esiste già uno schema con ID '${id}'.` };
    }

    const now = new Date();
    const driftPolicy: DriftPolicy =
      input.driftPolicy === 'STRICT' || input.driftPolicy === 'FLEX' ? input.driftPolicy : 'IGNORE_EXTRA';
    const qualityGate: QualityGateConfig = {
      maxQuarantinePct:
        typeof input.qualityGate?.maxQuarantinePct === 'number'
          ? Math.max(0, Math.min(100, input.qualityGate.maxQuarantinePct))
          : 100,
      minRows: typeof input.qualityGate?.minRows === 'number' ? Math.max(0, Math.floor(input.qualityGate.minRows)) : 0,
      duplicateStrategy:
        input.qualityGate?.duplicateStrategy === 'first_wins' || input.qualityGate?.duplicateStrategy === 'quarantine'
          ? input.qualityGate.duplicateStrategy
          : 'last_wins',
    };

    const row = await contractsRepo.createSchema(tenantId, {
      id,
      name: input.name.trim(),
      description: (input.description ?? '').trim(),
      primaryKey: input.primaryKey,
      fields: input.fields,
      crossFieldRules: normalizeCrossFieldRules(input.crossFieldRules),
      driftPolicy,
      qualityGate: qualityGate as unknown as Record<string, unknown>,
      now,
    });

    const created = this.mapSchemaRow(row, 0);
    await this.saveSchemaVersionSnapshot(tenantId, created, 'Initial contract version', 'system');
    return { ok: true, schema: created };
  }

  public async updateSchema(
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
  ): Promise<{ ok: true; schema: DatasetSchemaRecord } | { ok: false; error: string }> {
    const existing = await this.getSchema(tenantId, schemaId);
    if (!existing) return { ok: false, error: `Schema '${schemaId}' non trovato.` };

    const nextName = updates.name?.trim() || existing.name;
    const nextDescription = updates.description !== undefined ? updates.description.trim() : existing.description;
    const nextFields = updates.fields ?? existing.fields;
    const nextPk = updates.primaryKey ?? existing.primaryKey;
    const nextCross = updates.crossFieldRules
      ? normalizeCrossFieldRules(updates.crossFieldRules)
      : existing.crossFieldRules;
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

    const now = new Date();
    const nextVersion = existing.version + 1;

    await contractsRepo.updateSchema(tenantId, schemaId, {
      name: nextName,
      description: nextDescription,
      version: nextVersion,
      primaryKey: nextPk,
      fields: nextFields,
      crossFieldRules: nextCross,
      driftPolicy: nextDrift,
      qualityGate: nextGate as unknown as Record<string, unknown>,
      now,
    });

    const updated = (await this.getSchema(tenantId, schemaId))!;
    const diff = this.computeSchemaDiff(existing, updated);
    await this.saveSchemaVersionSnapshot(tenantId, updated, diff.summary, 'console');
    return { ok: true, schema: updated };
  }

  public async deleteSchema(tenantId: string, schemaId: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const existing = await this.getSchema(tenantId, schemaId);
    if (!existing) return { ok: false, error: `Schema '${schemaId}' non trovato.` };
    if (existing.isSystem) {
      return { ok: false, error: 'Gli schemi di sistema predefiniti possono essere modificati ma non eliminati.' };
    }
    const usedByCnt = await contractsRepo.countSourcesTargetingDataset(tenantId, schemaId);
    if (usedByCnt > 0) {
      return {
        ok: false,
        error: `Impossibile eliminare: ${usedByCnt} sorgente/i puntano ancora al dataset '${schemaId}'.`,
      };
    }
    await contractsRepo.deleteSchemaAndRecords(tenantId, schemaId);
    return { ok: true };
  }

  // ---------------------------------------------------------------------------
  // Declarative Column Mapping CRUD
  // ---------------------------------------------------------------------------
  public async getSourceMapping(tenantId: string, sourceId: string): Promise<ColumnMappingRule[]> {
    const raw = await contractsRepo.getSourceMapping(tenantId, sourceId);
    return Array.isArray(raw) ? (raw as ColumnMappingRule[]) : [];
  }

  public async saveSourceMapping(
    tenantId: string,
    sourceId: string,
    mappings: ColumnMappingRule[],
  ): Promise<ColumnMappingRule[]> {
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
    await contractsRepo.saveSourceMapping(tenantId, sourceId, sanitized, new Date());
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
    const parsed = parseUniversalPayload(
      options.content,
      options.format,
      options.filename,
      options.parserOptions ?? {},
    );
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
          if (EU_DECIMAL_RE.test(s) || /^[-+]?\d{1,3}(?:[.,'’\s]\d{3})+[.,]\d{1,6}/.test(s)) sawEuDecimal = true;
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
          const normalized = normalizeNumericString(v, 'decimal');
          return /^[+-]?\d+(?:\.\d+)?$/.test(normalized);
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

      const suggestedTransform: TransformOp = sawEuDate ? 'eu_date' : sawEuDecimal ? 'eu_decimal' : 'trim';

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
      uniqueCandidates.length > 0 ? [uniqueCandidates[0].name] : fields.length > 0 ? [fields[0].name] : ['id'];

    const baseName = options.filename.replace(/\.[^.]+$/, '');
    const suggestedId = normalizeIdentifier(baseName, 'custom_dataset');
    const suggestedName =
      baseName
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
  public async upsertDatasetRecords(
    tenantId: string,
    datasetId: string,
    schemaVersion: number,
    sourceId: string,
    runId: string,
    records: ValidatedDynamicRecord[],
  ): Promise<number> {
    if (records.length === 0) return 0;
    return contractsRepo.upsertDatasetRecords(
      tenantId,
      datasetId,
      schemaVersion,
      sourceId,
      runId,
      records.map((r) => ({ recordKey: r.recordKey, data: r.data, extra: r.extra })),
      new Date(),
    );
  }

  public async getDatasetRecord(
    tenantId: string,
    datasetId: string,
    recordKey: string,
  ): Promise<DynamicDatasetRecord | null> {
    const row = await contractsRepo.getDatasetRecord(tenantId, datasetId, recordKey);
    if (!row) return null;
    return {
      datasetId: row.datasetId,
      recordKey: row.recordKey,
      schemaVersion: Number(row.schemaVersion ?? 1),
      data: row.data ?? {},
      extra: row.extra ?? {},
      sourceId: row.sourceId,
      sourceRunId: row.sourceRunId,
      updatedAt: toIso(row.updatedAt),
    };
  }

  public async queryDatasetRecords(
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
  ): Promise<{
    schema: DatasetSchemaRecord | null;
    items: DynamicDatasetRecord[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    const schema = await this.getSchema(tenantId, datasetId);
    const search = (opts.search ?? '').trim();
    const sortAsc = String(opts.sortDir ?? 'desc').toLowerCase() === 'asc';
    const fieldByName = new Map((schema?.fields ?? []).map((f) => [f.name, f]));

    const sortByRecordKey = opts.sortBy === 'record_key';
    const matchedField =
      !sortByRecordKey && opts.sortBy && SAFE_FIELD_NAME_RE.test(opts.sortBy)
        ? fieldByName.get(opts.sortBy)
        : undefined;
    const sortField = matchedField ? matchedField.name : null;
    const sortFieldIsNumeric = matchedField?.type === 'integer' || matchedField?.type === 'decimal';

    const pageSize = Number.isInteger(Number(opts.pageSize)) ? Number(opts.pageSize) : 10;
    const page = Number.isInteger(Number(opts.page)) && Number(opts.page) >= 1 ? Number(opts.page) : 1;

    const result = await contractsRepo.queryDatasetRecords(tenantId, datasetId, {
      search,
      sortField,
      sortFieldIsNumeric,
      sortByRecordKey,
      sortAsc,
      page,
      pageSize,
      exportAll: Boolean(opts.exportAll),
    });

    const items: DynamicDatasetRecord[] = result.rows.map((r) => ({
      datasetId: r.datasetId,
      recordKey: r.recordKey,
      schemaVersion: Number(r.schemaVersion ?? 1),
      data: r.data ?? {},
      extra: r.extra ?? {},
      sourceId: r.sourceId,
      sourceRunId: r.sourceRunId,
      updatedAt: toIso(r.updatedAt),
    }));

    return {
      schema,
      items,
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      totalPages: result.totalPages,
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
  public async saveSchemaVersionSnapshot(
    tenantId: string,
    schema: DatasetSchemaRecord,
    changeSummary: string,
    createdBy = 'system',
  ): Promise<void> {
    await contractsRepo.saveSchemaVersionSnapshot(tenantId, {
      schemaId: schema.id,
      version: schema.version,
      primaryKey: schema.primaryKey,
      fields: schema.fields,
      crossFieldRules: schema.crossFieldRules,
      driftPolicy: schema.driftPolicy,
      qualityGate: schema.qualityGate as unknown as Record<string, unknown>,
      changeSummary,
      createdBy,
      createdAt: toDate(schema.updatedAt),
    });
  }

  public async listSchemaVersions(tenantId: string, schemaId: string): Promise<SchemaVersionSnapshot[]> {
    const current = await this.getSchema(tenantId, schemaId);
    if (current) {
      await this.saveSchemaVersionSnapshot(tenantId, current, 'Baseline snapshot', 'system');
    }
    const rows = await contractsRepo.listSchemaVersions(tenantId, schemaId);
    return rows.map((r) => ({
      schemaId: r.schemaId,
      version: Number(r.version),
      primaryKey: Array.isArray(r.primaryKey) ? r.primaryKey : ['id'],
      fields: Array.isArray(r.fields) ? (r.fields as SchemaFieldDef[]) : [],
      crossFieldRules: Array.isArray(r.crossFieldRules) ? (r.crossFieldRules as CrossFieldRule[]) : [],
      driftPolicy: (r.driftPolicy || 'IGNORE_EXTRA') as DriftPolicy,
      qualityGate: (r.qualityGate ?? {}) as unknown as QualityGateConfig,
      changeSummary: r.changeSummary ?? '',
      createdBy: r.createdBy ?? 'system',
      createdAt: toIso(r.createdAt),
    }));
  }

  public computeSchemaDiff(
    fromSchema: Pick<
      DatasetSchemaRecord,
      'id' | 'version' | 'primaryKey' | 'fields' | 'crossFieldRules' | 'driftPolicy'
    >,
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
          if (
            toF.min !== null &&
            toF.min !== undefined &&
            (fromF.min === null || fromF.min === undefined || toF.min > fromF.min)
          ) {
            breaking = true;
          }
        }
        if ((fromF.max ?? null) !== (toF.max ?? null)) {
          details.push(`Max: ${fromF.max ?? 'nessuno'} -> ${toF.max ?? 'nessuno'}`);
          if (
            toF.max !== null &&
            toF.max !== undefined &&
            (fromF.max === null || fromF.max === undefined || toF.max < fromF.max)
          ) {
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
    const summary =
      parts.length > 0 ? `${parts.join(', ')}${breaking ? ' [BREAKING]' : ' [COMPATIBLE]'}` : 'Metadati aggiornati';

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

  public async diffSchemaVersions(
    tenantId: string,
    schemaId: string,
    fromVersion: number,
    toVersion: number,
  ): Promise<{ ok: true; diff: SchemaDiffResult } | { ok: false; error: string }> {
    const versions = await this.listSchemaVersions(tenantId, schemaId);
    const vFrom = versions.find((v) => v.version === fromVersion);
    const vTo = versions.find((v) => v.version === toVersion);
    if (!vFrom || !vTo) {
      return { ok: false, error: `Versioni richieste non trovate (from=v${fromVersion}, to=v${toVersion}).` };
    }
    return {
      ok: true,
      diff: this.computeSchemaDiff({ id: schemaId, ...vFrom }, { id: schemaId, ...vTo }),
    };
  }

  public async backfillSchemaVersion(
    tenantId: string,
    schemaId: string,
    opts: {
      dryRun?: boolean;
      defaultValues?: Record<string, unknown>;
      quarantineIncompatible?: boolean;
    } = {},
  ): Promise<{ ok: true; result: SchemaBackfillResult } | { ok: false; error: string }> {
    const schema = await this.getSchema(tenantId, schemaId);
    if (!schema) return { ok: false, error: `Schema '${schemaId}' non trovato.` };

    const dryRun = opts.dryRun !== false;
    const defaults = opts.defaultValues ?? {};
    const rows = await contractsRepo.listAllDatasetRecords(tenantId, schemaId);

    let compatibleCount = 0;
    let incompatibleCount = 0;
    const samples: SchemaBackfillSample[] = [];
    const updatesToApply: Array<{ recordKey: string; data: Record<string, unknown>; extra: Record<string, unknown> }> =
      [];
    const quarantinesToInsert: Array<{
      runId: string;
      sourceId: string;
      errorCode: string;
      errorDetail: string;
      rawRecord: Record<string, unknown>;
    }> = [];

    for (const r of rows) {
      const recordKey = r.recordKey;
      const fromVersion = Number(r.schemaVersion ?? 1);
      const currentData = (r.data ?? {}) as Record<string, unknown>;
      const currentExtra = (r.extra ?? {}) as Record<string, unknown>;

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
          updatesToApply.push({
            recordKey,
            data: check.record.data,
            extra: check.record.extra,
          });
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
        if (!dryRun && opts.quarantineIncompatible && r.sourceRunId) {
          quarantinesToInsert.push({
            runId: r.sourceRunId,
            sourceId: r.sourceId || schemaId,
            errorCode: `BACKFILL_V${schema.version}_${check.code}`,
            errorDetail: check.detail,
            rawRecord: candidateInput,
          });
        }
      }
    }

    let updatedCount = 0;
    let quarantinedCount = 0;
    if (!dryRun) {
      const applied = await contractsRepo.applyBackfillMutations(
        tenantId,
        schemaId,
        schema.version,
        updatesToApply,
        quarantinesToInsert,
        new Date(),
      );
      updatedCount = applied.updatedCount;
      quarantinedCount = applied.quarantinedCount;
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
  public async recordColumnLineage(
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
  ): Promise<number> {
    const now = new Date();
    const mappedTargets = new Set<string>();
    const headersLower = new Map((params.detectedHeaders ?? []).map((h) => [h.toLowerCase(), h]));
    const aliasesForSchema = BUILTIN_ALIASES[params.schema.id] ?? {};
    const edges: Array<{
      sourceId: string;
      runId: string;
      sourceFile: string;
      sourceColumn: string;
      transform: string;
      targetDatasetId: string;
      schemaVersion: number;
      targetField: string;
      sampleCount: number;
      recordedAt: Date;
    }> = [];

    for (const rule of params.mappings) {
      if (!rule.targetField) continue;
      mappedTargets.add(rule.targetField);
      edges.push({
        sourceId: params.sourceId,
        runId: params.runId,
        sourceFile: params.sourceFile,
        sourceColumn: rule.sourceColumn || '(default)',
        transform: rule.transform || 'none',
        targetDatasetId: params.schema.id,
        schemaVersion: params.schema.version,
        targetField: rule.targetField,
        sampleCount: params.sampleCount,
        recordedAt: now,
      });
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
        edges.push({
          sourceId: params.sourceId,
          runId: params.runId,
          sourceFile: params.sourceFile,
          sourceColumn: matchedSrc,
          transform: 'auto_match',
          targetDatasetId: params.schema.id,
          schemaVersion: params.schema.version,
          targetField: field.name,
          sampleCount: params.sampleCount,
          recordedAt: now,
        });
      }
    }

    return contractsRepo.insertColumnLineageEdges(tenantId, edges);
  }

  public async queryColumnLineage(
    tenantId: string,
    opts: { datasetId?: string; fieldName?: string; sourceId?: string; limit?: number } = {},
  ): Promise<ColumnLineageEdge[]> {
    const rows = await contractsRepo.queryColumnLineage(tenantId, opts);
    return rows.map((r) => ({
      id: Number(r.id),
      sourceId: r.sourceId,
      runId: r.runId,
      sourceFile: r.sourceFile,
      sourceColumn: r.sourceColumn,
      transform: r.transform,
      targetDatasetId: r.targetDatasetId,
      schemaVersion: Number(r.schemaVersion),
      targetField: r.targetField,
      sampleCount: Number(r.sampleCount ?? 0),
      recordedAt: toIso(r.recordedAt),
    }));
  }
}

export const contractManager = new ContractSchemaManager();
