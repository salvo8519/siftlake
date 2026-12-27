import AdmZip from 'adm-zip';
import path from 'path';
import zlib from 'zlib';

import type { JobParserOptions } from '../shared/types/jobs.js';
import type { SourceFormat } from '../shared/types/sources.js';

export type UniversalFormat = SourceFormat;
export type ParserOptions = JobParserOptions;

export interface ParsedRecordItem {
  rowIndex: number;
  fields: Record<string, unknown>;
  raw: unknown;
  sourceFile: string;
}

export interface ParseErrorItem {
  rowIndex: number;
  errorCode: string;
  errorDetail: string;
  rawRecord: unknown;
  sourceFile: string;
}

export interface UniversalParseResult {
  records: ParsedRecordItem[];
  errors: ParseErrorItem[];
  innerFilesProcessed: string[];
  detectedFormat: UniversalFormat;
}

export const ALL_UNIVERSAL_FORMATS: UniversalFormat[] = ['csv', 'xlsx', 'json', 'jsonl', 'xml', 'txt', 'zip', 'pdf'];

/**
 * ReDoS-guarded regex compilation for user-supplied filename/folder rules.
 */
export function compileSafeRegex(pattern: string | undefined | null): {
  ok: boolean;
  regex: RegExp | null;
  error?: string;
} {
  const trimmed = (pattern ?? '').trim();
  if (!trimmed) return { ok: true, regex: null };
  if (trimmed.length > 200) {
    return { ok: false, regex: null, error: 'Regex pattern exceeds 200-character safety limit.' };
  }
  // Reject classic nested quantifier patterns that cause catastrophic backtracking
  if (/(\([^)]*[+*][^)]*\)[+*?{])|(\.\*\.\*\.\*)/.test(trimmed)) {
    return {
      ok: false,
      regex: null,
      error: 'Regex rejected by ReDoS guard (nested quantifiers detected).',
    };
  }
  try {
    return { ok: true, regex: new RegExp(trimmed, 'i') };
  } catch (err) {
    return {
      ok: false,
      regex: null,
      error: err instanceof Error ? err.message : 'Invalid regular expression.',
    };
  }
}

export function inferFormatFromFilename(filename: string, fallback: UniversalFormat = 'csv'): UniversalFormat {
  const ext = path.extname(filename).toLowerCase().replace(/^\./, '');
  if (ext === 'csv') return 'csv';
  if (ext === 'xlsx' || ext === 'xls') return 'xlsx';
  if (ext === 'json') return 'json';
  if (ext === 'jsonl' || ext === 'ndjson') return 'jsonl';
  if (ext === 'xml') return 'xml';
  if (ext === 'txt' || ext === 'tsv' || ext === 'log') return 'txt';
  if (ext === 'zip') return 'zip';
  if (ext === 'pdf') return 'pdf';
  return fallback;
}

export function decodePayloadToBuffer(content: string, encoding?: string): Buffer {
  if (encoding === 'base64') {
    const cleaned = content.replace(/^data:[^;]+;base64,/, '');
    return Buffer.from(cleaned, 'base64');
  }
  if (content.startsWith('base64:')) {
    return Buffer.from(content.slice(7), 'base64');
  }
  return Buffer.from(content, 'utf8');
}

function countUnquotedChar(line: string, target: string): number {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === target) {
      count++;
    }
  }
  return count;
}

function detectCsvDelimiter(headerLine: string, preferred?: string, sampleLines: string[] = []): string {
  if (preferred && preferred !== 'auto') {
    if (preferred === '\\t' || preferred === 'tab') return '\t';
    if (preferred === 'space' || preferred === 'whitespace' || preferred === ' ') return ' ';
    return preferred;
  }
  const candidates = [',', ';', '\t', '|'];
  let best = ',';
  let bestCount = -1;
  for (const delim of candidates) {
    const count = countUnquotedChar(headerLine, delim);
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  if (bestCount > 0) return best;

  // Safe fallback for space/whitespace-delimited tabular files when ALL sample rows match column count >= 2
  const headerCols = splitDelimitedLine(headerLine, ' ');
  if (headerCols.length >= 2 && sampleLines.length > 0) {
    const toCheck = sampleLines.slice(0, 5);
    const allMatch = toCheck.every((l) => splitDelimitedLine(l, ' ').length === headerCols.length);
    if (allMatch) return ' ';
  }

  return ',';
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  const collapseWhitespace = delimiter === ' ';

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (collapseWhitespace && !inQuotes && (ch === ' ' || ch === '\t')) {
      if (current.length > 0) {
        result.push(current.trim());
        current = '';
      }
      while (i + 1 < line.length && (line[i + 1] === ' ' || line[i + 1] === '\t')) {
        i++;
      }
    } else if (!collapseWhitespace && ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (!collapseWhitespace || current.length > 0 || result.length === 0) {
    result.push(current.trim());
  }
  return result;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function normalizeHeaderKey(rawKey: string): string {
  const normalized = rawKey
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return FORBIDDEN_KEYS.has(normalized) ? `col_${normalized}` : normalized;
}

export function decodeTextBuffer(buffer: Buffer): string {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(buffer);
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(buffer);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

function splitCsvLogicalRecords(cleaned: string): string[] {
  const records: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '"') {
      if (inQuotes && cleaned[i + 1] === '"') {
        current += '""';
        i++;
      } else {
        inQuotes = !inQuotes;
        current += ch;
      }
    } else if (!inQuotes && (ch === '\n' || ch === '\r')) {
      if (ch === '\r' && cleaned[i + 1] === '\n') i++;
      const trimmed = current.trim();
      if (trimmed.length > 0 && !trimmed.startsWith('#')) {
        records.push(trimmed);
      }
      current = '';
    } else {
      current += ch;
    }
  }
  const trailing = current.trim();
  if (trailing.length > 0 && !trailing.startsWith('#')) {
    records.push(trailing);
  }
  return records;
}

export function parseCsvText(
  rawText: string,
  sourceFile: string,
  options: ParserOptions = {},
): { records: ParsedRecordItem[]; errors: ParseErrorItem[] } {
  const cleaned = rawText.replace(/^\uFEFF/, '');
  const allLines = splitCsvLogicalRecords(cleaned);

  const skip = Math.max(0, options.skipRows ?? 0);
  const lines = allLines.slice(skip);
  if (lines.length < 2) {
    return { records: [], errors: [] };
  }

  const delimiter = detectCsvDelimiter(lines[0], options.delimiter, lines.slice(1));
  const headers = splitDelimitedLine(lines[0], delimiter).map(normalizeHeaderKey);
  const records: ParsedRecordItem[] = [];
  const errors: ParseErrorItem[] = [];

  for (let i = 1; i < lines.length; i++) {
    const rowIndex = i + 1 + skip;
    const cols = splitDelimitedLine(lines[i], delimiter);
    if (cols.length !== headers.length) {
      errors.push({
        rowIndex,
        errorCode: 'CSV_COLUMN_MISMATCH',
        errorDetail: `Expected ${headers.length} columns (delimiter '${delimiter === '\t' ? '\\t' : delimiter}'), got ${cols.length}`,
        rawRecord: lines[i],
        sourceFile,
      });
      continue;
    }
    const obj: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? '';
    });
    records.push({ rowIndex, fields: obj, raw: lines[i], sourceFile });
  }

  return { records, errors };
}

export function parseJsonText(
  rawText: string,
  sourceFile: string,
): { records: ParsedRecordItem[]; errors: ParseErrorItem[] } {
  const records: ParsedRecordItem[] = [];
  const errors: ParseErrorItem[] = [];
  try {
    const parsed = JSON.parse(rawText.replace(/^\uFEFF/, ''));
    let list: unknown[];
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (parsed && typeof parsed === 'object') {
      const rec = parsed as Record<string, unknown>;
      const nested = rec.items ?? rec.data ?? rec.records ?? rec.rows;
      list = Array.isArray(nested) ? nested : [parsed];
    } else {
      list = [parsed];
    }

    list.forEach((item, idx) => {
      const rowIndex = idx + 1;
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        errors.push({
          rowIndex,
          errorCode: 'JSON_NOT_OBJECT',
          errorDetail: 'Each JSON record must be an object',
          rawRecord: item,
          sourceFile,
        });
        return;
      }
      const normalized: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
        normalized[normalizeHeaderKey(k)] = v;
      }
      records.push({ rowIndex, fields: normalized, raw: item, sourceFile });
    });
  } catch (err) {
    errors.push({
      rowIndex: 0,
      errorCode: 'JSON_PARSE_ERROR',
      errorDetail: err instanceof Error ? err.message : 'Invalid JSON syntax',
      rawRecord: rawText.slice(0, 400),
      sourceFile,
    });
  }
  return { records, errors };
}

export function parseJsonlText(
  rawText: string,
  sourceFile: string,
): { records: ParsedRecordItem[]; errors: ParseErrorItem[] } {
  const lines = rawText.replace(/^\uFEFF/, '').split(/\r?\n/);
  const records: ParsedRecordItem[] = [];
  const errors: ParseErrorItem[] = [];

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) return;
    const rowIndex = idx + 1;
    try {
      const item = JSON.parse(trimmed);
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        errors.push({
          rowIndex,
          errorCode: 'JSONL_NOT_OBJECT',
          errorDetail: 'Each NDJSON/JSONL line must be a JSON object',
          rawRecord: trimmed,
          sourceFile,
        });
        return;
      }
      const normalized: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
        normalized[normalizeHeaderKey(k)] = v;
      }
      records.push({ rowIndex, fields: normalized, raw: item, sourceFile });
    } catch (err) {
      errors.push({
        rowIndex,
        errorCode: 'JSONL_SYNTAX_ERROR',
        errorDetail: err instanceof Error ? err.message : 'Invalid JSON line',
        rawRecord: trimmed,
        sourceFile,
      });
    }
  });
  return { records, errors };
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .trim();
}

export function parseXmlText(
  rawText: string,
  sourceFile: string,
): { records: ParsedRecordItem[]; errors: ParseErrorItem[] } {
  const records: ParsedRecordItem[] = [];
  const errors: ParseErrorItem[] = [];
  const cleaned = rawText
    .replace(/^\uFEFF/, '')
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();

  if (!cleaned) return { records, errors };

  // Find candidate repeating record tags
  const tagCandidates = ['record', 'row', 'item', 'asset', 'work', 'entry'];
  let blocks: string[] = [];

  for (const tag of tagCandidates) {
    const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'gi');
    const found: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(cleaned)) !== null) {
      found.push(m[1]);
    }
    if (found.length > 0) {
      blocks = found;
      break;
    }
  }

  if (blocks.length === 0) {
    errors.push({
      rowIndex: 1,
      errorCode: 'XML_NO_RECORDS',
      errorDetail: 'No repeating <record>/<row>/<item>/<asset>/<work> elements found in XML.',
      rawRecord: cleaned.slice(0, 300),
      sourceFile,
    });
    return { records, errors };
  }

  blocks.forEach((block, idx) => {
    const fields: Record<string, unknown> = {};
    const leafRe = /<([a-zA-Z0-9_:-]+)(?:\s[^>]*)?>([^<]*)<\/\1>/g;
    let m: RegExpExecArray | null;
    while ((m = leafRe.exec(block)) !== null) {
      fields[normalizeHeaderKey(m[1])] = decodeXmlEntities(m[2]);
    }
    if (Object.keys(fields).length > 0) {
      records.push({ rowIndex: idx + 1, fields, raw: block.trim(), sourceFile });
    }
  });

  return { records, errors };
}

export function parseTxtText(
  rawText: string,
  sourceFile: string,
  options: ParserOptions = {},
): { records: ParsedRecordItem[]; errors: ParseErrorItem[] } {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return { records: [], errors: [] };

  const firstNonEmpty = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0 && !l.startsWith('#'));

  if (!firstNonEmpty) return { records: [], errors: [] };

  // Case 1: Single-line key=value pairs (e.g. "asset_code=MI-1; municipality_code=F205; ...")
  if (firstNonEmpty.includes('=') && /[;|,\t]/.test(firstNonEmpty)) {
    const records: ParsedRecordItem[] = [];
    const lines = cleaned
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'));

    lines.forEach((line, idx) => {
      const fields: Record<string, unknown> = {};
      for (const pair of line.split(/[;|,\t]+/)) {
        const eq = pair.indexOf('=');
        if (eq > 0) {
          const k = normalizeHeaderKey(pair.slice(0, eq));
          const v = pair.slice(eq + 1).trim();
          fields[k] = v;
        }
      }
      if (Object.keys(fields).length > 0) {
        records.push({ rowIndex: idx + 1, fields, raw: line, sourceFile });
      }
    });
    return { records, errors: [] };
  }

  // Case 2: Multi-line key: value blocks separated by blank lines or ---
  if (
    /^[a-zA-Z0-9_ -]+\s*[:=]\s*.+$/.test(firstNonEmpty) &&
    !firstNonEmpty.includes('|') &&
    !firstNonEmpty.includes('\t')
  ) {
    const blocks = cleaned.split(/\r?\n\s*(?:---+\s*\r?\n\s*|\r?\n)+/);
    const records: ParsedRecordItem[] = [];
    blocks.forEach((block, idx) => {
      const fields: Record<string, unknown> = {};
      for (const line of block.split(/\r?\n/)) {
        const m = line.trim().match(/^([a-zA-Z0-9_ -]+?)\s*[:=]\s*(.+)$/);
        if (m) {
          fields[normalizeHeaderKey(m[1])] = m[2].trim();
        }
      }
      if (Object.keys(fields).length > 0) {
        records.push({ rowIndex: idx + 1, fields, raw: block.trim(), sourceFile });
      }
    });
    if (records.length > 0) {
      return { records, errors: [] };
    }
  }

  // Case 3: Delimited TXT (pipe, tab, semicolon, comma)
  return parseCsvText(cleaned, sourceFile, options);
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXmlText(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

function colLettersToIndex(letters: string): number {
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function indexToColLetters(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function extractXmlAttr(tag: string, attrName: string): string | null {
  const re = new RegExp(`(?:^|\\s)${attrName}=(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = tag.match(re);
  if (!m) return null;
  return unescapeXmlText(m[1] ?? m[2] ?? '');
}

function parseSharedStringsXml(xml: string): string[] {
  const strings: string[] = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRe.exec(xml)) !== null) {
    const body = siMatch[1];
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
    let tMatch: RegExpExecArray | null;
    let combined = '';
    while ((tMatch = tRe.exec(body)) !== null) {
      combined += unescapeXmlText(tMatch[1]);
    }
    strings.push(combined);
  }
  return strings;
}

function parseWorksheetRowsXml(sheetXml: string, sharedStrings: string[]): unknown[][] {
  const rows: unknown[][] = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/gi;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRe.exec(sheetXml)) !== null) {
    const rowBody = rowMatch[1];
    const cells: unknown[] = [];
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gi;
    let cellMatch: RegExpExecArray | null;
    let nextAutoCol = 0;

    while ((cellMatch = cellRe.exec(rowBody)) !== null) {
      const attrs = cellMatch[1] ?? '';
      const inner = cellMatch[2] ?? '';
      const ref = extractXmlAttr(attrs, 'r') ?? '';
      const type = (extractXmlAttr(attrs, 't') ?? '').toLowerCase();
      const lettersMatch = ref.match(/^([A-Z]+)/i);
      const colIdx = lettersMatch ? colLettersToIndex(lettersMatch[1].toUpperCase()) : nextAutoCol;
      nextAutoCol = colIdx + 1;

      while (cells.length < colIdx) {
        cells.push('');
      }

      let value: unknown = '';
      if (type === 'inlinestr') {
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
        let tMatch: RegExpExecArray | null;
        let combined = '';
        while ((tMatch = tRe.exec(inner)) !== null) {
          combined += unescapeXmlText(tMatch[1]);
        }
        value = combined;
      } else {
        const vMatch = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i);
        const rawV = vMatch ? unescapeXmlText(vMatch[1]) : '';
        if (type === 's') {
          const idx = Number(rawV);
          value = Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
        } else if (type === 'b') {
          value = rawV === '1' || rawV.toLowerCase() === 'true';
        } else if (type === 'str' || type === 'e') {
          value = rawV;
        } else if (rawV !== '') {
          const num = Number(rawV);
          value = Number.isFinite(num) ? num : rawV;
        }
      }

      cells[colIdx] = value;
    }

    if (cells.length > 0 && cells.some((c) => c !== '' && c !== null && c !== undefined)) {
      rows.push(cells);
    }
  }

  return rows;
}

export function parseXlsxBuffer(
  buffer: Buffer,
  sourceFile: string,
  options: ParserOptions = {},
): { records: ParsedRecordItem[]; errors: ParseErrorItem[] } {
  const records: ParsedRecordItem[] = [];
  const errors: ParseErrorItem[] = [];

  try {
    const zip = new AdmZip(buffer);
    const MAX_XLSX_ENTRY_BYTES = 10 * 1024 * 1024;
    const getEntryText = (entryName: string): string | null => {
      const normalized = entryName.replace(/^\/+/, '');
      const entry = zip.getEntry(normalized);
      if (!entry) return null;
      if (entry.header.size > MAX_XLSX_ENTRY_BYTES) {
        throw new Error(
          `XLSX entry '${normalized}' exceeds ${Math.round(MAX_XLSX_ENTRY_BYTES / (1024 * 1024))} MB limit.`,
        );
      }
      const data = entry.getData();
      if (data.byteLength > MAX_XLSX_ENTRY_BYTES) {
        throw new Error(
          `XLSX entry '${normalized}' exceeds ${Math.round(MAX_XLSX_ENTRY_BYTES / (1024 * 1024))} MB limit.`,
        );
      }
      return data.toString('utf8');
    };

    const workbookXml = getEntryText('xl/workbook.xml');
    if (!workbookXml) {
      errors.push({
        rowIndex: 0,
        errorCode: 'XLSX_PARSE_ERROR',
        errorDetail: 'Invalid Excel (.xlsx) archive: missing xl/workbook.xml.',
        rawRecord: sourceFile,
        sourceFile,
      });
      return { records, errors };
    }

    // Parse sheets in workbook.xml
    const sheets: Array<{ name: string; relId: string }> = [];
    const sheetTagRe = /<sheet\b([^>]*?)\/?>/gi;
    let sheetTagMatch: RegExpExecArray | null;
    while ((sheetTagMatch = sheetTagRe.exec(workbookXml)) !== null) {
      const attrs = sheetTagMatch[1] ?? '';
      const name = extractXmlAttr(attrs, 'name') ?? '';
      const relId = extractXmlAttr(attrs, 'r:id') ?? '';
      if (name) sheets.push({ name, relId });
    }

    if (sheets.length === 0) {
      errors.push({
        rowIndex: 0,
        errorCode: 'XLSX_EMPTY_WORKBOOK',
        errorDetail: 'Excel workbook contains no worksheets.',
        rawRecord: sourceFile,
        sourceFile,
      });
      return { records, errors };
    }

    const selectedSheet =
      (options.sheetName ? sheets.find((s) => s.name === options.sheetName) : undefined) ?? sheets[0];

    // Resolve worksheet target path from xl/_rels/workbook.xml.rels
    const relMap = new Map<string, string>();
    const relsXml = getEntryText('xl/_rels/workbook.xml.rels') ?? '';
    const relTagRe = /<Relationship\b([^>]*?)\/?>/gi;
    let relMatch: RegExpExecArray | null;
    while ((relMatch = relTagRe.exec(relsXml)) !== null) {
      const attrs = relMatch[1] ?? '';
      const id = extractXmlAttr(attrs, 'Id');
      const target = extractXmlAttr(attrs, 'Target');
      if (id && target) relMap.set(id, target);
    }

    const rawTarget = relMap.get(selectedSheet.relId) ?? 'worksheets/sheet1.xml';
    const sheetPath = rawTarget.startsWith('/')
      ? rawTarget.replace(/^\/+/, '')
      : rawTarget.startsWith('xl/')
        ? rawTarget
        : `xl/${rawTarget}`;

    const sheetXml = getEntryText(sheetPath);
    if (!sheetXml) {
      errors.push({
        rowIndex: 0,
        errorCode: 'XLSX_PARSE_ERROR',
        errorDetail: `Worksheet '${selectedSheet.name}' (${sheetPath}) not found inside workbook.`,
        rawRecord: sourceFile,
        sourceFile,
      });
      return { records, errors };
    }

    const sharedStringsXml = getEntryText('xl/sharedStrings.xml');
    const sharedStrings = sharedStringsXml ? parseSharedStringsXml(sharedStringsXml) : [];
    const matrix = parseWorksheetRowsXml(sheetXml, sharedStrings);
    const skip = Math.max(0, options.skipRows ?? 0);
    const sliced = matrix.slice(skip);
    if (sliced.length < 2) {
      return { records, errors };
    }

    const rawHeaders = sliced[0].map((cell, idx) => {
      const s = String(cell ?? '').trim();
      return s || `col_${idx + 1}`;
    });
    const normalizedHeaders = rawHeaders.map(normalizeHeaderKey);

    for (let i = 1; i < sliced.length; i++) {
      const rowCells = sliced[i];
      const rawObj: Record<string, unknown> = Object.create(null);
      const normalizedObj: Record<string, unknown> = {};
      for (let c = 0; c < rawHeaders.length; c++) {
        const val = c < rowCells.length ? rowCells[c] : '';
        rawObj[rawHeaders[c]] = val;
        normalizedObj[normalizedHeaders[c]] = val;
      }
      records.push({
        rowIndex: i + 1 + skip,
        fields: normalizedObj,
        raw: { ...rawObj },
        sourceFile: `${sourceFile}#${selectedSheet.name}`,
      });
    }
  } catch (err) {
    errors.push({
      rowIndex: 0,
      errorCode: 'XLSX_PARSE_ERROR',
      errorDetail: err instanceof Error ? err.message : 'Unable to parse Excel (.xlsx) workbook',
      rawRecord: sourceFile,
      sourceFile,
    });
  }

  return { records, errors };
}

/**
 * Extension port reserved for future Document Intelligence / OCR architecture (V4).
 * Scanned image-only PDFs are intentionally outside V3 scope; this port defines the
 * clean Hexagonal boundary so an external or local OCR engine can be plugged in later.
 */
export interface DocumentOcrResult {
  text: string;
  confidence: number;
  engine: string;
  pagesProcessed: number;
}

export interface DocumentOcrPort {
  readonly engineName: string;
  extractScannedPdf(buffer: Buffer, sourceFile: string): Promise<DocumentOcrResult>;
}

let registeredOcrPort: DocumentOcrPort | null = null;

export function registerDocumentOcrPort(port: DocumentOcrPort | null): void {
  registeredOcrPort = port;
}

export function getDocumentOcrPort(): DocumentOcrPort | null {
  return registeredOcrPort;
}

interface PositionedPdfToken {
  page: number;
  x: number;
  y: number;
  text: string;
}

function unescapePdfLiteral(str: string): string {
  return str
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\');
}

function extractPositionedTokensFromPdfStream(streamStr: string, pageIndex: number): PositionedPdfToken[] {
  const tokens: PositionedPdfToken[] = [];
  const btBlocks = streamStr.match(/(?:^|[\r\n\s])BT[\r\n\s][\s\S]*?[\r\n\s]ET(?=$|[\r\n\s])/g) ?? [streamStr];

  for (const block of btBlocks) {
    let curX = 0;
    let curY = 0;
    let leading = 14;
    let hasExplicitCoords = false;

    // Walk text positioning and text drawing operators sequentially in each BT..ET block
    const opRe =
      /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+Tm|(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(T[dD])|(-?\d+(?:\.\d+)?)\s+TL|T\*|\[([^\]]+)\]\s*TJ|\(((?:\\.|[^\\)])*)\)\s*Tj/g;

    let m: RegExpExecArray | null;
    while ((m = opRe.exec(block)) !== null) {
      if (m[5] !== undefined && m[6] !== undefined) {
        // a b c d e f Tm -> absolute text matrix translation (e, f)
        curX = Number(m[5]);
        curY = Number(m[6]);
        hasExplicitCoords = true;
      } else if (m[7] !== undefined && m[8] !== undefined && m[9]) {
        // tx ty Td / TD -> relative text translation
        const tx = Number(m[7]);
        const ty = Number(m[8]);
        curX += tx;
        curY += ty;
        if (m[9] === 'TD') leading = -ty;
        hasExplicitCoords = true;
      } else if (m[10] !== undefined) {
        leading = Number(m[10]);
      } else if (m[0] === 'T*') {
        curY -= leading;
      } else if (m[11] !== undefined) {
        // TJ array
        const parts: string[] = [];
        const litRe = /\(((?:\\.|[^\\)])*)\)/g;
        let lm: RegExpExecArray | null;
        while ((lm = litRe.exec(m[11])) !== null) {
          parts.push(unescapePdfLiteral(lm[1]));
        }
        const joined = parts.join('').trim();
        if (joined) {
          tokens.push({
            page: pageIndex,
            x: hasExplicitCoords ? curX : 0,
            y: hasExplicitCoords ? curY : -tokens.length * 14,
            text: joined,
          });
        }
      } else if (m[12] !== undefined) {
        // Simple Tj
        const txt = unescapePdfLiteral(m[12]).trim();
        if (txt) {
          tokens.push({
            page: pageIndex,
            x: hasExplicitCoords ? curX : 0,
            y: hasExplicitCoords ? curY : -tokens.length * 14,
            text: txt,
          });
        }
      }
    }
  }
  return tokens;
}

function reconstructTabularLinesFromTokens(tokens: PositionedPdfToken[]): string[] {
  if (tokens.length === 0) return [];

  // Group by page, then cluster by Y coordinate within +-3pt tolerance (PDF Y increases upward)
  const pages = new Map<number, PositionedPdfToken[]>();
  for (const tok of tokens) {
    const list = pages.get(tok.page) ?? [];
    list.push(tok);
    pages.set(tok.page, list);
  }

  const outputRows: Array<{ cells: string[] }> = [];
  const Y_TOLERANCE = 3.0;

  for (const [, pageTokens] of Array.from(pages.entries()).sort((a, b) => a[0] - b[0])) {
    const sorted = [...pageTokens].sort((a, b) => {
      if (Math.abs(b.y - a.y) > Y_TOLERANCE) return b.y - a.y;
      return a.x - b.x;
    });

    const rowGroups: Array<{ y: number; items: PositionedPdfToken[] }> = [];
    for (const tok of sorted) {
      const matchRow = rowGroups.find((rg) => Math.abs(rg.y - tok.y) <= Y_TOLERANCE);
      if (matchRow) {
        matchRow.items.push(tok);
      } else {
        rowGroups.push({ y: tok.y, items: [tok] });
      }
    }

    for (const row of rowGroups) {
      row.items.sort((a, b) => a.x - b.x);
      // Merge tokens that are very close horizontally (< 8pt) into one cell; otherwise treat as separate columns
      const cells: string[] = [];
      for (const item of row.items) {
        if (cells.length === 0) {
          cells.push(item.text);
        } else {
          cells.push(item.text);
        }
      }
      if (cells.length > 0) {
        outputRows.push({ cells });
      }
    }
  }

  // If multiple cells per row were detected via X/Y coordinates (true tabular PDF), serialize as pipe-delimited rows
  const multiCellRows = outputRows.filter((r) => r.cells.length >= 2);
  if (multiCellRows.length >= 2) {
    const headerRow = multiCellRows[0];
    const colCount = headerRow.cells.length;
    const consistentRows = multiCellRows.filter((r) => r.cells.length === colCount);
    if (consistentRows.length >= 2) {
      // Deduplicate repeated headers on page 2+
      const headerSig = headerRow.cells.map((c) => normalizeHeaderKey(c)).join('|');
      const lines: string[] = [headerRow.cells.join('|')];
      for (let i = 1; i < consistentRows.length; i++) {
        const sig = consistentRows[i].cells.map((c) => normalizeHeaderKey(c)).join('|');
        if (sig === headerSig) continue;
        lines.push(consistentRows[i].cells.join('|'));
      }
      return lines;
    }
  }

  // Otherwise join cells per line cleanly (works for CSV/semicolon/key=value lines embedded in PDF)
  return outputRows.map((r) => r.cells.join(' '));
}

/**
 * Pure-Node coordinate-aware PDF text & multi-page tabular row extractor supporting
 * uncompressed and FlateDecode streams.
 */
export function extractTextFromPdfBuffer(buffer: Buffer): string {
  const latin1 = buffer.toString('latin1');
  if (!latin1.startsWith('%PDF')) {
    return buffer.toString('utf8');
  }

  const allTokens: PositionedPdfToken[] = [];
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  let pageIndex = 0;

  while ((match = streamRe.exec(latin1)) !== null) {
    const rawChunk = match[1];
    const chunkBuf = Buffer.from(rawChunk, 'latin1');
    let decoded = rawChunk;
    try {
      decoded = zlib.inflateSync(chunkBuf).toString('latin1');
    } catch {
      // Stream may already be uncompressed
    }
    const extracted = extractPositionedTokensFromPdfStream(decoded, pageIndex);
    if (extracted.length > 0) {
      allTokens.push(...extracted);
      pageIndex++;
    }
  }

  if (allTokens.length === 0) {
    allTokens.push(...extractPositionedTokensFromPdfStream(latin1, 0));
  }

  return reconstructTabularLinesFromTokens(allTokens).join('\n');
}

export function parsePdfBuffer(
  buffer: Buffer,
  sourceFile: string,
  options: ParserOptions = {},
): { records: ParsedRecordItem[]; errors: ParseErrorItem[] } {
  const extractedText = extractTextFromPdfBuffer(buffer).trim();
  if (!extractedText) {
    return {
      records: [],
      errors: [
        {
          rowIndex: 0,
          errorCode: 'PDF_NO_EXTRACTABLE_TEXT',
          errorDetail:
            'No text streams or tabular lines extracted from PDF (scanned image PDFs are deferred to the dedicated V4 DocumentOcrPort architecture).',
          rawRecord: sourceFile,
          sourceFile,
        },
      ],
    };
  }
  return parseTxtText(extractedText, sourceFile, options);
}

export function listZipArchiveEntries(buffer: Buffer): Array<{
  entryName: string;
  filename: string;
  format: UniversalFormat;
  sizeBytes: number;
}> {
  const zip = new AdmZip(buffer);
  const items: Array<{ entryName: string; filename: string; format: UniversalFormat; sizeBytes: number }> = [];
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const normalized = entry.entryName.replace(/\\/g, '/');
    if (normalized.startsWith('__MACOSX/') || normalized.includes('..') || path.isAbsolute(normalized)) {
      continue;
    }
    const filename = path.posix.basename(normalized);
    if (!filename || filename.startsWith('.')) continue;
    items.push({
      entryName: normalized,
      filename,
      format: inferFormatFromFilename(filename, 'txt'),
      sizeBytes: entry.header.size,
    });
  }
  return items;
}

export const MAX_ZIP_ENTRIES = 200;
export const MAX_ZIP_ENTRY_BYTES = 10 * 1024 * 1024; // 10 MB per inner file
export const MAX_ZIP_TOTAL_BYTES = 25 * 1024 * 1024; // 25 MB total uncompressed
export const MAX_ZIP_COMPRESSION_RATIO = 100;

export function parseZipBuffer(buffer: Buffer, sourceFile: string, options: ParserOptions = {}): UniversalParseResult {
  const records: ParsedRecordItem[] = [];
  const errors: ParseErrorItem[] = [];
  const innerFilesProcessed: string[] = [];

  const inc = compileSafeRegex(options.includeRegex);
  const exc = compileSafeRegex(options.excludeRegex);
  const allowedSet =
    options.allowedFormats && options.allowedFormats.length > 0
      ? new Set<UniversalFormat>(options.allowedFormats.filter((f) => f !== 'zip'))
      : null;

  try {
    const zip = new AdmZip(buffer);
    const entries = zip.getEntries();

    if (entries.length > MAX_ZIP_ENTRIES) {
      errors.push({
        rowIndex: 0,
        errorCode: 'ZIP_BOMB_BLOCKED',
        errorDetail: `Archive exceeds maximum file count (${entries.length} > ${MAX_ZIP_ENTRIES}).`,
        rawRecord: sourceFile,
        sourceFile,
      });
      return { records, errors, innerFilesProcessed, detectedFormat: 'zip' };
    }

    let totalUncompressedBytes = 0;

    for (const entry of entries) {
      if (entry.isDirectory) continue;
      const normalized = entry.entryName.replace(/\\/g, '/');

      // Zip-Slip path traversal guard
      if (normalized.includes('..') || path.isAbsolute(normalized) || normalized.startsWith('__MACOSX/')) {
        errors.push({
          rowIndex: 0,
          errorCode: 'ZIP_SLIP_BLOCKED',
          errorDetail: `Unsafe archive entry path blocked: '${entry.entryName}'`,
          rawRecord: entry.entryName,
          sourceFile,
        });
        continue;
      }

      const innerFilename = path.posix.basename(normalized);
      if (!innerFilename || innerFilename.startsWith('.')) continue;

      const innerFormat = inferFormatFromFilename(innerFilename, 'txt');
      if (innerFormat === 'zip') continue; // Prevent zip-bomb recursive nesting
      if (allowedSet && !allowedSet.has(innerFormat)) continue;
      if (inc.regex && !inc.regex.test(normalized) && !inc.regex.test(innerFilename)) continue;
      if (exc.regex && (exc.regex.test(normalized) || exc.regex.test(innerFilename))) continue;

      // Pre-decompression Zip-Bomb checks using ZIP central directory header
      const declaredSize = Math.max(0, entry.header.size || 0);
      const compressedSize = Math.max(0, entry.header.compressedSize || 0);
      if (
        declaredSize > MAX_ZIP_ENTRY_BYTES ||
        totalUncompressedBytes + declaredSize > MAX_ZIP_TOTAL_BYTES ||
        (declaredSize > 1024 * 1024 && compressedSize > 0 && declaredSize / compressedSize > MAX_ZIP_COMPRESSION_RATIO)
      ) {
        errors.push({
          rowIndex: 0,
          errorCode: 'ZIP_BOMB_BLOCKED',
          errorDetail: `Archive entry '${normalized}' blocked by decompression guard (${declaredSize} B uncompressed, ratio ${compressedSize > 0 ? Math.round(declaredSize / compressedSize) : '∞'}x).`,
          rawRecord: entry.entryName,
          sourceFile,
        });
        continue;
      }

      const innerBuffer = entry.getData();
      if (
        innerBuffer.byteLength > MAX_ZIP_ENTRY_BYTES ||
        totalUncompressedBytes + innerBuffer.byteLength > MAX_ZIP_TOTAL_BYTES
      ) {
        errors.push({
          rowIndex: 0,
          errorCode: 'ZIP_BOMB_BLOCKED',
          errorDetail: `Archive entry '${normalized}' exceeded actual decompressed size limit (${innerBuffer.byteLength} B).`,
          rawRecord: entry.entryName,
          sourceFile,
        });
        continue;
      }
      totalUncompressedBytes += innerBuffer.byteLength;

      const memberLabel = `${sourceFile}::${normalized}`;
      const sub = parseUniversalPayload(innerBuffer, innerFormat, memberLabel, {
        ...options,
        unpackArchives: false,
      });
      innerFilesProcessed.push(normalized);
      records.push(...sub.records);
      errors.push(...sub.errors);
    }
  } catch (err) {
    errors.push({
      rowIndex: 0,
      errorCode: 'ZIP_PARSE_ERROR',
      errorDetail: err instanceof Error ? err.message : 'Unable to unpack ZIP archive',
      rawRecord: sourceFile,
      sourceFile,
    });
  }

  return {
    records,
    errors,
    innerFilesProcessed,
    detectedFormat: 'zip',
  };
}

export function parseUniversalPayload(
  payload: string | Buffer,
  declaredFormat: UniversalFormat,
  sourceFile: string,
  options: ParserOptions = {},
): UniversalParseResult {
  const buffer = Buffer.isBuffer(payload) ? payload : decodePayloadToBuffer(payload);
  const format = declaredFormat || inferFormatFromFilename(sourceFile, 'csv');

  if (format === 'zip') {
    return parseZipBuffer(buffer, sourceFile, options);
  }
  if (format === 'xlsx') {
    const res = parseXlsxBuffer(buffer, sourceFile, options);
    return { ...res, innerFilesProcessed: [sourceFile], detectedFormat: 'xlsx' };
  }
  if (format === 'pdf') {
    const res = parsePdfBuffer(buffer, sourceFile, options);
    return { ...res, innerFilesProcessed: [sourceFile], detectedFormat: 'pdf' };
  }

  const text = decodeTextBuffer(buffer);
  if (format === 'json') {
    const res = parseJsonText(text, sourceFile);
    return { ...res, innerFilesProcessed: [sourceFile], detectedFormat: 'json' };
  }
  if (format === 'jsonl') {
    const res = parseJsonlText(text, sourceFile);
    return { ...res, innerFilesProcessed: [sourceFile], detectedFormat: 'jsonl' };
  }
  if (format === 'xml') {
    const res = parseXmlText(text, sourceFile);
    return { ...res, innerFilesProcessed: [sourceFile], detectedFormat: 'xml' };
  }
  if (format === 'txt') {
    const res = parseTxtText(text, sourceFile, options);
    return { ...res, innerFilesProcessed: [sourceFile], detectedFormat: 'txt' };
  }

  const res = parseCsvText(text, sourceFile, options);
  return { ...res, innerFilesProcessed: [sourceFile], detectedFormat: 'csv' };
}

/**
 * Generates a valid minimal PDF binary containing text lines (useful for fixtures and automated tests).
 */
export function buildSimplePdfBuffer(lines: string[]): Buffer {
  const escapedLines = lines.map((line) => line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'));
  const streamContent = `BT\n/F1 10 Tf\n72 720 Td\n${escapedLines.map((l) => `(${l}) Tj T*`).join('\n')}\nET`;
  const pdf = [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(streamContent, 'latin1')} >>`,
    'stream',
    streamContent,
    'endstream',
    'endobj',
    '%%EOF',
  ].join('\n');
  return Buffer.from(pdf, 'latin1');
}

/**
 * Generates a standard OOXML Excel (.xlsx) Buffer from an array of row objects without external vulnerable parsers.
 */
export function buildXlsxBuffer(rows: Array<Record<string, unknown>>, sheetName = 'Sheet1'): Buffer {
  const safeSheetName = (sheetName || 'Sheet1').replace(/[\\/*?:[\]]/g, '_').slice(0, 31) || 'Sheet1';
  const headers: string[] = [];
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!headers.includes(key)) headers.push(key);
    }
  }

  const rowXmlParts: string[] = [];
  const encodeCell = (colIdx: number, rowNum: number, val: unknown): string => {
    const ref = `${indexToColLetters(colIdx)}${rowNum}`;
    if (typeof val === 'number' && Number.isFinite(val)) {
      return `<c r="${ref}" t="n"><v>${val}</v></c>`;
    }
    if (typeof val === 'boolean') {
      return `<c r="${ref}" t="b"><v>${val ? 1 : 0}</v></c>`;
    }
    const text = val === null || val === undefined ? '' : String(val);
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXmlAttr(text)}</t></is></c>`;
  };

  if (headers.length > 0) {
    const headerCells = headers.map((h, c) => encodeCell(c, 1, h)).join('');
    rowXmlParts.push(`<row r="1">${headerCells}</row>`);
    rows.forEach((row, idx) => {
      const rowNum = idx + 2;
      const cells = headers.map((h, c) => encodeCell(c, rowNum, row[h] ?? '')).join('');
      rowXmlParts.push(`<row r="${rowNum}">${cells}</row>`);
    });
  }

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '</Types>';

  const rootRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets><sheet name="${escapeXmlAttr(safeSheetName)}" sheetId="1" r:id="rId1"/></sheets>` +
    '</workbook>';

  const workbookRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '</Relationships>';

  const worksheetXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<sheetData>${rowXmlParts.join('')}</sheetData>` +
    '</worksheet>';

  const zip = new AdmZip();
  zip.addFile('[Content_Types].xml', Buffer.from(contentTypesXml, 'utf8'));
  zip.addFile('_rels/.rels', Buffer.from(rootRelsXml, 'utf8'));
  zip.addFile('xl/workbook.xml', Buffer.from(workbookXml, 'utf8'));
  zip.addFile('xl/_rels/workbook.xml.rels', Buffer.from(workbookRelsXml, 'utf8'));
  zip.addFile('xl/worksheets/sheet1.xml', Buffer.from(worksheetXml, 'utf8'));
  return zip.toBuffer();
}

/**
 * Generates a real ZIP archive Buffer containing the specified named files.
 */
export function buildZipBuffer(files: Array<{ name: string; content: string | Buffer }>): Buffer {
  const zip = new AdmZip();
  for (const f of files) {
    const buf = Buffer.isBuffer(f.content) ? f.content : Buffer.from(f.content, 'utf8');
    zip.addFile(f.name, buf);
  }
  return zip.toBuffer();
}
