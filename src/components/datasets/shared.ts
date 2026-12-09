import type { SchemaFieldDef } from '../../types/collector';

export function formatFieldValue(value: unknown, field: SchemaFieldDef, numFmt: string, isIt: boolean): string {
  if (value === null || value === undefined || value === '') return '—';
  if (field.type === 'integer') {
    const n = Number(value);
    return Number.isFinite(n) ? n.toLocaleString(numFmt, { maximumFractionDigits: 0 }) : String(value);
  }
  if (field.type === 'decimal') {
    const n = Number(value);
    return Number.isFinite(n) ? n.toLocaleString(numFmt, { maximumFractionDigits: 2 }) : String(value);
  }
  if (field.type === 'boolean') {
    const truthy = value === true || value === 'true';
    return isIt ? (truthy ? 'Sì' : 'No') : truthy ? 'Yes' : 'No';
  }
  if (field.type === 'timestamp') {
    const d = new Date(String(value));
    return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString(numFmt);
  }
  return String(value);
}
