import type { JobScheduleConfig, SchedulePreviewRun } from './schedules.js';
import type { RemoteFileOrigin, SourceFormat } from './sources.js';

export type JobExtractionMode = 'latest' | 'incremental' | 'aggregate';

export interface JobParserOptions {
  delimiter?: string;
  sheetName?: string;
  skipRows?: number;
  unpackArchives?: boolean;
  includeRegex?: string;
  excludeRegex?: string;
  allowedFormats?: SourceFormat[];
}

export interface CollectorJobRecord {
  id: string;
  tenantId: string;
  name: string;
  description: string;
  sourceId: string;
  cronExpression: string;
  scheduleConfig: JobScheduleConfig;
  scheduleSummaryIt: string;
  scheduleSummaryEn: string;
  upcomingRuns: SchedulePreviewRun[];
  skippedRunsCount: number;
  mode: JobExtractionMode;
  basePath: string;
  recursive: boolean;
  includeRegex: string;
  excludeRegex: string;
  fileFormats: SourceFormat[];
  parserOptions: JobParserOptions;
  retryMax: number;
  timeoutSeconds: number;
  enabled: boolean;
  lastRunAt: string | null;
  lastStatus: string | null;
  lastMatchedCount: number;
  nextRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface JobMatchCandidate {
  path: string;
  filename: string;
  origin: RemoteFileOrigin;
  format: SourceFormat;
  sizeBytes: number;
  updatedAt: string;
  status: 'MATCHED' | 'EXCLUDED' | 'FORMAT_MISMATCH' | 'PATH_MISMATCH';
  reason: string;
  fileId?: string;
}

export interface JobMatchPreviewResult {
  ok: boolean;
  regexError?: string;
  summary: {
    totalScanned: number;
    matchedCount: number;
    excludedCount: number;
    ignoredCount: number;
  };
  matches: JobMatchCandidate[];
}
