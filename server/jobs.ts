import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getConsoleDb } from './db.js';
import {
  ALL_UNIVERSAL_FORMATS,
  compileSafeRegex,
  decodePayloadToBuffer,
  inferFormatFromFilename,
  listZipArchiveEntries,
  ParserOptions,
  UniversalFormat,
} from './parsers.js';
import {
  calendarManager,
  cronToVisualConfig,
  evaluateSchedule,
  type JobScheduleConfig,
  sanitizeScheduleConfig,
  type ScheduleCalendarRecord,
  type SchedulePreviewRun,
} from './calendars.js';
import { parseCronExpression } from './scheduler.js';
import type { VirtualFile } from './tenantStore.js';
import type { RemoteFileDescriptor, RemoteFileOrigin } from './adapters/types.js';

export type JobExtractionMode = 'latest' | 'incremental' | 'aggregate';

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
  lastRunAt: string | null;
  lastStatus: string | null;
  lastMatchedCount: number;
  nextRunAt: string | null;
  upcomingRuns: SchedulePreviewRun[];
  skippedRunsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface JobMatchCandidate {
  path: string;
  filename: string;
  format: UniversalFormat;
  sizeBytes: number;
  updatedAt: string;
  origin: RemoteFileOrigin;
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

function mapJobRow(row: Record<string, unknown>, calendarMap?: Map<string, ScheduleCalendarRecord>): CollectorJobRecord {
  const cronExpression = String(row.cron_expression ?? '0 */6 * * *');
  const enabled = Number(row.enabled ?? 1) === 1;
  let fileFormats: UniversalFormat[] = ['csv'];
  let parserOptions: ParserOptions = {};
  try {
    const parsed = JSON.parse(String(row.file_formats_json ?? '["csv"]'));
    if (Array.isArray(parsed) && parsed.length > 0) {
      fileFormats = parsed.filter((f): f is UniversalFormat => ALL_UNIVERSAL_FORMATS.includes(f));
    }
  } catch {
    fileFormats = ['csv'];
  }
  try {
    const parsedOpts = JSON.parse(String(row.parser_options_json ?? '{}'));
    if (parsedOpts && typeof parsedOpts === 'object') parserOptions = parsedOpts as ParserOptions;
  } catch {
    parserOptions = {};
  }

  let scheduleConfig: JobScheduleConfig;
  if (row.schedule_config_json) {
    try {
      const parsedCfg = JSON.parse(String(row.schedule_config_json)) as Partial<JobScheduleConfig>;
      scheduleConfig = sanitizeScheduleConfig(parsedCfg, cronExpression).scheduleConfig;
    } catch {
      scheduleConfig = cronToVisualConfig(cronExpression).config;
    }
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
    id: String(row.id),
    tenantId: String(row.tenant_id),
    name: String(row.name),
    description: String(row.description ?? ''),
    sourceId: String(row.source_id),
    cronExpression,
    scheduleConfig,
    scheduleSummaryIt: evaluation.summaryIt,
    scheduleSummaryEn: evaluation.summaryEn,
    mode: (['latest', 'incremental', 'aggregate'].includes(String(row.mode))
      ? String(row.mode)
      : 'latest') as JobExtractionMode,
    basePath: String(row.base_path ?? '/'),
    recursive: Number(row.recursive ?? 1) === 1,
    includeRegex: String(row.include_regex ?? ''),
    excludeRegex: String(row.exclude_regex ?? ''),
    fileFormats,
    parserOptions,
    retryMax: Number(row.retry_max ?? 3),
    timeoutSeconds: Number(row.timeout_seconds ?? 60),
    enabled,
    lastRunAt: row.last_run_at ? String(row.last_run_at) : null,
    lastStatus: row.last_status ? String(row.last_status) : null,
    lastMatchedCount: Number(row.last_matched_count ?? 0),
    nextRunAt: enabled ? evaluation.nextRunAt : null,
    upcomingRuns: enabled ? evaluation.upcomingRuns : [],
    skippedRunsCount: enabled ? evaluation.skippedRuns.length : 0,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function scanLocalDirectory(
  rootDir: string,
  basePath: string,
  recursive: boolean,
): Array<{ fullPath: string; relPath: string; filename: string; sizeBytes: number; updatedAt: string }> {
  const results: Array<{ fullPath: string; relPath: string; filename: string; sizeBytes: number; updatedAt: string }> = [];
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
  public ensureDefaultJobs(tenantId: string): void {
    const db = getConsoleDb();
    const existing = db
      .prepare('SELECT COUNT(*) AS cnt FROM collector_jobs WHERE tenant_id = ?')
      .get(tenantId) as { cnt: number };
    if (Number(existing?.cnt ?? 0) > 0) return;

    const now = new Date().toISOString();
    const defaults = [
      {
        id: 'job_omi_sftp_sync',
        name: 'OMI SFTP Listings Sync',
        description: 'Estrae i file CSV/XLSX OMI caricati su SFTP filtrati per prefisso listings e scompatta eventuali ZIP.',
        sourceId: 're_sftp_listings',
        cronExpression: '0 */6 * * *',
        mode: 'latest',
        basePath: '/upload',
        recursive: 1,
        includeRegex: '^listings_.*\\.(csv|xlsx|zip)$',
        excludeRegex: '.*(_tmp|\\.bak)$',
        fileFormats: ['csv', 'xlsx', 'zip'],
        parserOptions: { delimiter: 'auto', unpackArchives: true },
      },
      {
        id: 'job_mit_http_poll',
        name: 'MIT Infrastructure API Poll',
        description: 'Polling incrementale JSON/JSONL/XML dell endpoint MIT con deduplica SHA-256.',
        sourceId: 'infra_http_works',
        cronExpression: '*/30 * * * *',
        mode: 'incremental',
        basePath: '/api/v1/works',
        recursive: 0,
        includeRegex: '.*\\.(json|jsonl|xml)$',
        excludeRegex: '',
        fileFormats: ['json', 'jsonl', 'xml'],
        parserOptions: { unpackArchives: false },
      },
      {
        id: 'job_catasto_local_aggregate',
        name: 'Real Estate Multi-File Aggregation',
        description: 'Scansiona tests/fixtures e aggrega tutti i file CSV/TXT/XLSX/PDF corrispondenti in un unico batch.',
        sourceId: 'public_csv_feed',
        cronExpression: '15 2 * * *',
        mode: 'aggregate',
        basePath: 'tests/fixtures',
        recursive: 1,
        includeRegex: '^sample_real_estate.*\\.(csv|txt|xlsx|pdf|zip)$',
        excludeRegex: '^~\\$|.*\\.tmp$',
        fileFormats: ['csv', 'txt', 'xlsx', 'pdf', 'zip'],
        parserOptions: { delimiter: 'auto', unpackArchives: true },
      },
    ];

    const stmt = db.prepare(
      `INSERT OR IGNORE INTO collector_jobs (
        id, tenant_id, name, description, source_id, cron_expression, mode, base_path,
        recursive, include_regex, exclude_regex, file_formats_json, parser_options_json,
        retry_max, timeout_seconds, enabled, last_run_at, last_status, last_matched_count,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 3, 60, 1, NULL, NULL, 0, ?, ?)`,
    );

    for (const d of defaults) {
      stmt.run(
        d.id,
        tenantId,
        d.name,
        d.description,
        d.sourceId,
        d.cronExpression,
        d.mode,
        d.basePath,
        d.recursive,
        d.includeRegex,
        d.excludeRegex,
        JSON.stringify(d.fileFormats),
        JSON.stringify(d.parserOptions),
        now,
        now,
      );
    }
  }

  private buildCalendarMap(tenantId: string): Map<string, ScheduleCalendarRecord> {
    const map = new Map<string, ScheduleCalendarRecord>();
    for (const cal of calendarManager.listCalendars(tenantId)) {
      map.set(cal.id, cal);
    }
    return map;
  }

  public listJobs(tenantId: string): CollectorJobRecord[] {
    this.ensureDefaultJobs(tenantId);
    const calMap = this.buildCalendarMap(tenantId);
    const db = getConsoleDb();
    const rows = db
      .prepare('SELECT * FROM collector_jobs WHERE tenant_id = ? ORDER BY created_at ASC')
      .all(tenantId) as Array<Record<string, unknown>>;
    return rows.map((r) => mapJobRow(r, calMap));
  }

  public getJob(tenantId: string, id: string): CollectorJobRecord | null {
    this.ensureDefaultJobs(tenantId);
    const db = getConsoleDb();
    const row = db
      .prepare('SELECT * FROM collector_jobs WHERE tenant_id = ? AND id = ?')
      .get(tenantId, id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return mapJobRow(row, this.buildCalendarMap(tenantId));
  }

  public createJob(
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
  ): CollectorJobRecord {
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
    const now = new Date().toISOString();
    const db = getConsoleDb();

    db.prepare(
      `INSERT INTO collector_jobs (
        id, tenant_id, name, description, source_id, cron_expression, schedule_config_json, mode, base_path,
        recursive, include_regex, exclude_regex, file_formats_json, parser_options_json,
        retry_max, timeout_seconds, enabled, last_run_at, last_status, last_matched_count,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 0, ?, ?)`,
    ).run(
      id,
      tenantId,
      name,
      (input.description ?? '').trim(),
      input.sourceId.trim(),
      resolvedCron,
      JSON.stringify(scheduleConfig),
      input.mode ?? 'incremental',
      (input.basePath ?? '/').trim() || '/',
      input.recursive === false ? 0 : 1,
      (input.includeRegex ?? '').trim(),
      (input.excludeRegex ?? '').trim(),
      JSON.stringify(formats),
      JSON.stringify(input.parserOptions ?? {}),
      Math.max(1, Math.min(10, Number(input.retryMax ?? 3))),
      Math.max(5, Math.min(600, Number(input.timeoutSeconds ?? 60))),
      input.enabled === false ? 0 : 1,
      now,
      now,
    );

    return this.getJob(tenantId, id)!;
  }

  public updateJob(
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
  ): CollectorJobRecord | null {
    const current = this.getJob(tenantId, id);
    if (!current) return null;

    const rawCron = patch.cronExpression !== undefined ? patch.cronExpression.trim() : current.cronExpression;
    let nextCron = rawCron;
    let nextScheduleConfig = current.scheduleConfig;

    if (patch.scheduleConfig !== undefined) {
      const sanitized = sanitizeScheduleConfig(
        { ...current.scheduleConfig, ...patch.scheduleConfig },
        rawCron,
      );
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

    const now = new Date().toISOString();
    const db = getConsoleDb();
    db.prepare(
      `UPDATE collector_jobs
       SET name = ?, description = ?, source_id = ?, cron_expression = ?, schedule_config_json = ?, mode = ?, base_path = ?,
           recursive = ?, include_regex = ?, exclude_regex = ?, file_formats_json = ?,
           parser_options_json = ?, retry_max = ?, timeout_seconds = ?, enabled = ?, updated_at = ?
       WHERE tenant_id = ? AND id = ?`,
    ).run(
      patch.name !== undefined ? patch.name.trim() : current.name,
      patch.description !== undefined ? patch.description.trim() : current.description,
      patch.sourceId !== undefined ? patch.sourceId.trim() : current.sourceId,
      nextCron,
      JSON.stringify(nextScheduleConfig),
      patch.mode ?? current.mode,
      patch.basePath !== undefined ? patch.basePath.trim() || '/' : current.basePath,
      (patch.recursive ?? current.recursive) ? 1 : 0,
      nextInc,
      nextExc,
      JSON.stringify(nextFormats),
      JSON.stringify(patch.parserOptions ?? current.parserOptions),
      Math.max(1, Math.min(10, Number(patch.retryMax ?? current.retryMax))),
      Math.max(5, Math.min(600, Number(patch.timeoutSeconds ?? current.timeoutSeconds))),
      (patch.enabled ?? current.enabled) ? 1 : 0,
      now,
      tenantId,
      id,
    );

    return this.getJob(tenantId, id);
  }

  public deleteJob(tenantId: string, id: string): boolean {
    const db = getConsoleDb();
    const res = db.prepare('DELETE FROM collector_jobs WHERE tenant_id = ? AND id = ?').run(tenantId, id);
    return Number(res.changes) > 0;
  }

  public recordJobRunOutcome(tenantId: string, id: string, status: string, matchedCount: number): void {
    const db = getConsoleDb();
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE collector_jobs
       SET last_run_at = ?, last_status = ?, last_matched_count = ?, updated_at = ?
       WHERE tenant_id = ? AND id = ?`,
    ).run(now, status, matchedCount, now, tenantId, id);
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
