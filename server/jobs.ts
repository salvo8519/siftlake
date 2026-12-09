import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  CollectorJobRecord,
  JobExtractionMode,
  JobMatchCandidate,
  JobMatchPreviewResult,
} from '../shared/types/jobs.js';
import type { RemoteFileDescriptor, RemoteFileOrigin } from './adapters/types.js';
import {
  calendarManager,
  cronToVisualConfig,
  evaluateSchedule,
  type JobScheduleConfig,
  type ScheduleCalendarRecord,
  sanitizeScheduleConfig,
} from './calendars.js';
import { type CollectorJobDbRow, jobsRepo } from './db/repositories/jobsRepo.js';
import { toIso, toIsoOrNull } from './db/repositories/utils.js';
import {
  ALL_UNIVERSAL_FORMATS,
  compileSafeRegex,
  decodePayloadToBuffer,
  inferFormatFromFilename,
  listZipArchiveEntries,
  type ParserOptions,
  type UniversalFormat,
} from './parsers.js';
import { parseCronExpression } from './scheduler.js';
import type { VirtualFile } from './tenantStore.js';

export type { CollectorJobRecord, JobExtractionMode, JobMatchCandidate, JobMatchPreviewResult };

function mapJobRow(row: CollectorJobDbRow, calendarMap?: Map<string, ScheduleCalendarRecord>): CollectorJobRecord {
  const cronExpression = row.cronExpression ?? '0 */6 * * *';
  const enabled = Boolean(row.enabled);
  const rawFormats = Array.isArray(row.fileFormats) ? row.fileFormats : ['csv'];
  const fileFormats = rawFormats.filter((f): f is UniversalFormat =>
    ALL_UNIVERSAL_FORMATS.includes(f as UniversalFormat),
  );
  const safeFormats: UniversalFormat[] = fileFormats.length > 0 ? fileFormats : ['csv'];
  const parserOptions: ParserOptions =
    row.parserOptions && typeof row.parserOptions === 'object' ? (row.parserOptions as ParserOptions) : {};

  let scheduleConfig: JobScheduleConfig;
  if (row.scheduleConfig && typeof row.scheduleConfig === 'object') {
    scheduleConfig = sanitizeScheduleConfig(
      row.scheduleConfig as Partial<JobScheduleConfig>,
      cronExpression,
    ).scheduleConfig;
  } else {
    scheduleConfig = cronToVisualConfig(cronExpression).config;
  }

  const linkedCalendars: ScheduleCalendarRecord[] = [];
  if (calendarMap) {
    for (const cid of scheduleConfig.calendarIds) {
      const cal = calendarMap.get(cid);
      if (cal) linkedCalendars.push(cal);
    }
  }

  const evaluation = evaluateSchedule(cronExpression, scheduleConfig, linkedCalendars, { count: 5 });

  return {
    id: row.id,
    tenantId: row.tenantId,
    name: row.name,
    description: row.description ?? '',
    sourceId: row.sourceId,
    cronExpression,
    scheduleConfig,
    scheduleSummaryIt: evaluation.summaryIt,
    scheduleSummaryEn: evaluation.summaryEn,
    mode: (['latest', 'incremental', 'aggregate'].includes(row.mode) ? row.mode : 'latest') as JobExtractionMode,
    basePath: row.basePath ?? '/',
    recursive: Boolean(row.recursive),
    includeRegex: row.includeRegex ?? '',
    excludeRegex: row.excludeRegex ?? '',
    fileFormats: safeFormats,
    parserOptions,
    retryMax: Number(row.retryMax ?? 3),
    timeoutSeconds: Number(row.timeoutSeconds ?? 60),
    enabled,
    lastRunAt: toIsoOrNull(row.lastRunAt),
    lastStatus: row.lastStatus ?? null,
    lastMatchedCount: Number(row.lastMatchedCount ?? 0),
    nextRunAt: enabled ? evaluation.nextRunAt : null,
    upcomingRuns: enabled ? evaluation.upcomingRuns : [],
    skippedRunsCount: enabled ? evaluation.skippedRuns.length : 0,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

function scanLocalDirectory(
  rootDir: string,
  basePath: string,
  recursive: boolean,
): Array<{ fullPath: string; relPath: string; filename: string; sizeBytes: number; updatedAt: string }> {
  const results: Array<{ fullPath: string; relPath: string; filename: string; sizeBytes: number; updatedAt: string }> =
    [];
  const cleaned = basePath.trim().replace(/^\/+/, '');
  if (!cleaned) return results;

  const candidateDir = path.resolve(rootDir, cleaned);
  // Keep scans safely inside workspace root
  if (!candidateDir.startsWith(rootDir)) return results;
  if (!fs.existsSync(candidateDir)) return results;

  const stat = fs.statSync(candidateDir);
  if (stat.isFile()) {
    return [
      {
        fullPath: candidateDir,
        relPath: path.relative(rootDir, candidateDir).replace(/\\/g, '/'),
        filename: path.basename(candidateDir),
        sizeBytes: stat.size,
        updatedAt: stat.mtime.toISOString(),
      },
    ];
  }

  const walk = (dir: string, depth: number) => {
    if (depth > 4 || results.length >= 120) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= 120) break;
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'dist') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (recursive) walk(full, depth + 1);
      } else if (entry.isFile()) {
        try {
          const st = fs.statSync(full);
          results.push({
            fullPath: full,
            relPath: path.relative(rootDir, full).replace(/\\/g, '/'),
            filename: entry.name,
            sizeBytes: st.size,
            updatedAt: st.mtime.toISOString(),
          });
        } catch {
          // Skip unreadable entry
        }
      }
    }
  };

  walk(candidateDir, 0);
  return results;
}

class CollectorJobManager {
  public async ensureDefaultJobs(tenantId: string): Promise<void> {
    const existingCount = await jobsRepo.countByTenant(tenantId);
    if (existingCount > 0) return;

    const now = new Date();
    const defaults = [
      {
        id: 'job_omi_sftp_sync',
        name: 'OMI SFTP Listings Sync',
        description:
          'Estrae i file CSV/XLSX OMI caricati su SFTP filtrati per prefisso listings e scompatta eventuali ZIP.',
        sourceId: 're_sftp_listings',
        cronExpression: '0 */6 * * *',
        mode: 'latest',
        basePath: '/upload',
        recursive: true,
        includeRegex: '^listings_.*\\.(csv|xlsx|zip)$',
        excludeRegex: '.*(_tmp|\\.bak)$',
        fileFormats: ['csv', 'xlsx', 'zip'],
        parserOptions: { delimiter: 'auto', unpackArchives: true },
        now,
      },
      {
        id: 'job_mit_http_poll',
        name: 'MIT Infrastructure API Poll',
        description: 'Polling incrementale JSON/JSONL/XML dell endpoint MIT con deduplica SHA-256.',
        sourceId: 'infra_http_works',
        cronExpression: '*/30 * * * *',
        mode: 'incremental',
        basePath: '/api/v1/works',
        recursive: false,
        includeRegex: '.*\\.(json|jsonl|xml)$',
        excludeRegex: '',
        fileFormats: ['json', 'jsonl', 'xml'],
        parserOptions: { unpackArchives: false },
        now,
      },
      {
        id: 'job_catasto_local_aggregate',
        name: 'Real Estate Multi-File Aggregation',
        description:
          'Scansiona tests/fixtures e aggrega tutti i file CSV/TXT/XLSX/PDF corrispondenti in un unico batch.',
        sourceId: 'public_csv_feed',
        cronExpression: '15 2 * * *',
        mode: 'aggregate',
        basePath: 'tests/fixtures',
        recursive: true,
        includeRegex: '^sample_real_estate.*\\.(csv|txt|xlsx|pdf|zip)$',
        excludeRegex: '^~\\$|.*\\.tmp$',
        fileFormats: ['csv', 'txt', 'xlsx', 'pdf', 'zip'],
        parserOptions: { delimiter: 'auto', unpackArchives: true },
        now,
      },
    ];

    await jobsRepo.insertDefaultsIfMissing(tenantId, defaults);
  }

  private async buildCalendarMap(tenantId: string): Promise<Map<string, ScheduleCalendarRecord>> {
    const map = new Map<string, ScheduleCalendarRecord>();
    for (const cal of await calendarManager.listCalendars(tenantId)) {
      map.set(cal.id, cal);
    }
    return map;
  }

  public async listJobs(tenantId: string): Promise<CollectorJobRecord[]> {
    await this.ensureDefaultJobs(tenantId);
    const [calMap, rows] = await Promise.all([this.buildCalendarMap(tenantId), jobsRepo.list(tenantId)]);
    return rows.map((r) => mapJobRow(r, calMap));
  }

  public async getJob(tenantId: string, id: string): Promise<CollectorJobRecord | null> {
    await this.ensureDefaultJobs(tenantId);
    const row = await jobsRepo.getById(tenantId, id);
    if (!row) return null;
    return mapJobRow(row, await this.buildCalendarMap(tenantId));
  }

  public async createJob(
    tenantId: string,
    input: {
      name: string;
      description?: string;
      sourceId: string;
      cronExpression: string;
      scheduleConfig?: Partial<JobScheduleConfig>;
      mode: JobExtractionMode;
      basePath?: string;
      recursive?: boolean;
      includeRegex?: string;
      excludeRegex?: string;
      fileFormats?: UniversalFormat[];
      parserOptions?: ParserOptions;
      retryMax?: number;
      timeoutSeconds?: number;
      enabled?: boolean;
    },
  ): Promise<CollectorJobRecord> {
    const name = input.name.trim();
    if (!name) throw new Error('Job name is required.');
    if (!input.sourceId.trim()) throw new Error('Target source is required.');

    const { cronExpression: resolvedCron, scheduleConfig } = sanitizeScheduleConfig(
      input.scheduleConfig,
      input.cronExpression,
    );
    if (!parseCronExpression(resolvedCron)) {
      throw new Error(`Invalid 5-field cron expression: '${resolvedCron}'`);
    }
    const incCheck = compileSafeRegex(input.includeRegex);
    if (!incCheck.ok) throw new Error(`Include regex invalid: ${incCheck.error}`);
    const excCheck = compileSafeRegex(input.excludeRegex);
    if (!excCheck.ok) throw new Error(`Exclude regex invalid: ${excCheck.error}`);

    const formats = (input.fileFormats ?? ['csv']).filter((f) => ALL_UNIVERSAL_FORMATS.includes(f));
    if (formats.length === 0) throw new Error('Select at least one file format.');

    const id = `job_${crypto.randomBytes(5).toString('hex')}`;
    const inserted = await jobsRepo.insert(tenantId, {
      id,
      name,
      description: (input.description ?? '').trim(),
      sourceId: input.sourceId.trim(),
      cronExpression: resolvedCron,
      scheduleConfig: scheduleConfig as unknown as Record<string, unknown>,
      mode: input.mode ?? 'incremental',
      basePath: (input.basePath ?? '/').trim() || '/',
      recursive: input.recursive !== false,
      includeRegex: (input.includeRegex ?? '').trim(),
      excludeRegex: (input.excludeRegex ?? '').trim(),
      fileFormats: formats,
      parserOptions: (input.parserOptions ?? {}) as Record<string, unknown>,
      retryMax: Math.max(1, Math.min(10, Number(input.retryMax ?? 3))),
      timeoutSeconds: Math.max(5, Math.min(600, Number(input.timeoutSeconds ?? 60))),
      enabled: input.enabled !== false,
      now: new Date(),
    });

    return mapJobRow(inserted, await this.buildCalendarMap(tenantId));
  }

  public async updateJob(
    tenantId: string,
    id: string,
    patch: Partial<{
      name: string;
      description: string;
      sourceId: string;
      cronExpression: string;
      scheduleConfig: Partial<JobScheduleConfig>;
      mode: JobExtractionMode;
      basePath: string;
      recursive: boolean;
      includeRegex: string;
      excludeRegex: string;
      fileFormats: UniversalFormat[];
      parserOptions: ParserOptions;
      retryMax: number;
      timeoutSeconds: number;
      enabled: boolean;
    }>,
  ): Promise<CollectorJobRecord | null> {
    const current = await this.getJob(tenantId, id);
    if (!current) return null;

    const rawCron = patch.cronExpression !== undefined ? patch.cronExpression.trim() : current.cronExpression;
    let nextCron = rawCron;
    let nextScheduleConfig = current.scheduleConfig;

    if (patch.scheduleConfig !== undefined) {
      const sanitized = sanitizeScheduleConfig({ ...current.scheduleConfig, ...patch.scheduleConfig }, rawCron);
      nextCron = sanitized.cronExpression;
      nextScheduleConfig = sanitized.scheduleConfig;
    } else if (patch.cronExpression !== undefined) {
      const reparsed = cronToVisualConfig(rawCron, current.scheduleConfig);
      nextScheduleConfig = reparsed.config;
    }

    if (!parseCronExpression(nextCron)) {
      throw new Error(`Invalid 5-field cron expression: '${nextCron}'`);
    }
    const nextInc = patch.includeRegex !== undefined ? patch.includeRegex.trim() : current.includeRegex;
    const nextExc = patch.excludeRegex !== undefined ? patch.excludeRegex.trim() : current.excludeRegex;
    const incCheck = compileSafeRegex(nextInc);
    if (!incCheck.ok) throw new Error(`Include regex invalid: ${incCheck.error}`);
    const excCheck = compileSafeRegex(nextExc);
    if (!excCheck.ok) throw new Error(`Exclude regex invalid: ${excCheck.error}`);

    const nextFormats =
      patch.fileFormats !== undefined
        ? patch.fileFormats.filter((f) => ALL_UNIVERSAL_FORMATS.includes(f))
        : current.fileFormats;
    if (nextFormats.length === 0) throw new Error('Select at least one file format.');

    const updated = await jobsRepo.update(tenantId, id, {
      name: patch.name !== undefined ? patch.name.trim() : current.name,
      description: patch.description !== undefined ? patch.description.trim() : current.description,
      sourceId: patch.sourceId !== undefined ? patch.sourceId.trim() : current.sourceId,
      cronExpression: nextCron,
      scheduleConfig: nextScheduleConfig as unknown as Record<string, unknown>,
      mode: patch.mode ?? current.mode,
      basePath: patch.basePath !== undefined ? patch.basePath.trim() || '/' : current.basePath,
      recursive: patch.recursive ?? current.recursive,
      includeRegex: nextInc,
      excludeRegex: nextExc,
      fileFormats: nextFormats,
      parserOptions: (patch.parserOptions ?? current.parserOptions) as Record<string, unknown>,
      retryMax: Math.max(1, Math.min(10, Number(patch.retryMax ?? current.retryMax))),
      timeoutSeconds: Math.max(5, Math.min(600, Number(patch.timeoutSeconds ?? current.timeoutSeconds))),
      enabled: patch.enabled ?? current.enabled,
      now: new Date(),
    });

    return updated ? mapJobRow(updated, await this.buildCalendarMap(tenantId)) : null;
  }

  public async deleteJob(tenantId: string, id: string): Promise<boolean> {
    return jobsRepo.delete(tenantId, id);
  }

  public async recordJobRunOutcome(tenantId: string, id: string, status: string, matchedCount: number): Promise<void> {
    await jobsRepo.recordRunOutcome(tenantId, id, status, matchedCount, new Date());
  }

  public evaluateMatches(options: {
    rootDir: string;
    stagedFiles: VirtualFile[];
    remoteFiles?: RemoteFileDescriptor[];
    basePath: string;
    recursive: boolean;
    includeRegex: string;
    excludeRegex: string;
    fileFormats: UniversalFormat[];
    unpackArchives?: boolean;
  }): JobMatchPreviewResult {
    const incCheck = compileSafeRegex(options.includeRegex);
    if (!incCheck.ok) {
      return {
        ok: false,
        regexError: `Include regex: ${incCheck.error}`,
        summary: { totalScanned: 0, matchedCount: 0, excludedCount: 0, ignoredCount: 0 },
        matches: [],
      };
    }
    const excCheck = compileSafeRegex(options.excludeRegex);
    if (!excCheck.ok) {
      return {
        ok: false,
        regexError: `Exclude regex: ${excCheck.error}`,
        summary: { totalScanned: 0, matchedCount: 0, excludedCount: 0, ignoredCount: 0 },
        matches: [],
      };
    }

    const allowedSet = new Set<UniversalFormat>(
      options.fileFormats.length > 0 ? options.fileFormats : ALL_UNIVERSAL_FORMATS,
    );
    const normalizedBase = options.basePath.trim().replace(/\\/g, '/').replace(/\/+$/, '');

    const rawCandidates: Array<{
      path: string;
      filename: string;
      format: UniversalFormat;
      sizeBytes: number;
      updatedAt: string;
      origin: RemoteFileOrigin;
      fileId?: string;
    }> = [];

    const seenKeys = new Set<string>();

    // 1. Staged virtual files for this source
    for (const vf of options.stagedFiles) {
      const fullPath = vf.remotePath || vf.filename;
      const key = `staged:${vf.id}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        rawCandidates.push({
          path: fullPath,
          filename: vf.filename,
          format: (vf.format as UniversalFormat) || inferFormatFromFilename(vf.filename),
          sizeBytes: vf.sizeBytes,
          updatedAt: vf.updatedAt,
          origin: 'staged',
          fileId: vf.id,
        });
      }

      if (options.unpackArchives && vf.format === 'zip') {
        try {
          const buf = decodePayloadToBuffer(vf.content);
          for (const member of listZipArchiveEntries(buf)) {
            rawCandidates.push({
              path: `${fullPath}::${member.entryName}`,
              filename: member.filename,
              format: member.format,
              sizeBytes: member.sizeBytes,
              updatedAt: vf.updatedAt,
              origin: 'archive_member',
              fileId: vf.id,
            });
          }
        } catch {
          // Non-binary zip preview skipped
        }
      }
    }

    // 2. Real remote files listed via SFTP/FTP/S3/Local adapters
    for (const rf of options.remoteFiles ?? []) {
      const dedupKey = `${rf.origin}:${rf.path}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);
      rawCandidates.push({
        path: rf.path,
        filename: rf.filename,
        format: rf.format,
        sizeBytes: rf.sizeBytes,
        updatedAt: rf.updatedAt,
        origin: rf.origin,
      });
    }

    // 3. Real workspace local files matching basePath (when basePath points to a directory like 'fixtures' or './data')
    for (const disk of scanLocalDirectory(options.rootDir, options.basePath, options.recursive)) {
      const dedupKey = `disk:${disk.relPath}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);
      rawCandidates.push({
        path: disk.relPath,
        filename: disk.filename,
        format: inferFormatFromFilename(disk.filename, 'txt'),
        sizeBytes: disk.sizeBytes,
        updatedAt: disk.updatedAt,
        origin: 'disk',
      });
    }

    const matches: JobMatchCandidate[] = [];
    let matchedCount = 0;
    let excludedCount = 0;
    let ignoredCount = 0;

    for (const cand of rawCandidates) {
      const pathToTest = cand.path.replace(/\\/g, '/');
      const nameToTest = cand.filename;

      // Path prefix check (skip strict check for root '/' or archive members)
      if (
        normalizedBase &&
        normalizedBase !== '/' &&
        cand.origin === 'staged' &&
        pathToTest.startsWith('/') &&
        normalizedBase.startsWith('/') &&
        !pathToTest.startsWith(normalizedBase)
      ) {
        ignoredCount++;
        matches.push({
          ...cand,
          status: 'PATH_MISMATCH',
          reason: `Outside base path '${normalizedBase}'`,
        });
        continue;
      }

      if (!allowedSet.has(cand.format)) {
        ignoredCount++;
        matches.push({
          ...cand,
          status: 'FORMAT_MISMATCH',
          reason: `Format .${cand.format} not selected`,
        });
        continue;
      }

      if (excCheck.regex && (excCheck.regex.test(nameToTest) || excCheck.regex.test(pathToTest))) {
        excludedCount++;
        matches.push({
          ...cand,
          status: 'EXCLUDED',
          reason: `Matched exclude regex /${options.excludeRegex}/i`,
        });
        continue;
      }

      if (incCheck.regex && !incCheck.regex.test(nameToTest) && !incCheck.regex.test(pathToTest)) {
        ignoredCount++;
        matches.push({
          ...cand,
          status: 'EXCLUDED',
          reason: `Did not match include regex /${options.includeRegex}/i`,
        });
        continue;
      }

      matchedCount++;
      matches.push({
        ...cand,
        status: 'MATCHED',
        reason: incCheck.regex ? `Matched /${options.includeRegex}/i` : 'Matched format & path rule',
      });
    }

    return {
      ok: true,
      summary: {
        totalScanned: rawCandidates.length,
        matchedCount,
        excludedCount,
        ignoredCount,
      },
      matches,
    };
  }
}

export const jobManager = new CollectorJobManager();
