import type { Response } from 'express';
import type { contractManager } from '../contracts.js';
import { escapeCsvCell, sanitizeDownloadSlug } from './envelope.js';

/**
 * Dataset export shared by the console route and the public /api/v1 route.
 * Each route keeps its own authentication and error envelope; the file they
 * send (columns, CSV escaping, file name) is defined once here, so the two
 * downloads cannot drift apart.
 */

export type DatasetExportFormat = 'csv' | 'json';

type DatasetQueryResult = Awaited<ReturnType<typeof contractManager.queryDatasetRecords>>;
type FoundDataset = DatasetQueryResult & { schema: NonNullable<DatasetQueryResult['schema']> };

export function parseExportFormat(raw: unknown): DatasetExportFormat {
  return String(raw ?? 'csv').toLowerCase() === 'json' ? 'json' : 'csv';
}

/** Search text and full-export flag, read the same way by both routes. */
export function exportQueryOptions(query: Record<string, unknown>) {
  return { search: typeof query.search === 'string' ? query.search : '', exportAll: true };
}

export function sendDatasetExport(
  res: Response,
  datasetId: string,
  format: DatasetExportFormat,
  result: FoundDataset,
): void {
  const safeSlug = sanitizeDownloadSlug(datasetId);
  const stamp = new Date().toISOString().slice(0, 10);
  if (format === 'json') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}_${stamp}.json"`);
    res.json({
      datasetId,
      schemaVersion: result.schema.version,
      total: result.total,
      records: result.items,
    });
    return;
  }
  const fieldNames = result.schema.fields.map((f) => f.name);
  const headers = [...fieldNames, '_extra', '_source_id', '_updated_at'];
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...result.items.map((item) =>
      [
        ...fieldNames.map((fn) => item.data[fn] ?? ''),
        Object.keys(item.extra).length > 0 ? JSON.stringify(item.extra) : '',
        item.sourceId,
        item.updatedAt,
      ]
        .map(escapeCsvCell)
        .join(','),
    ),
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}_${stamp}.csv"`);
  res.send(lines.join('\n'));
}
