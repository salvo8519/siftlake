import mysql from 'mysql2/promise';
import { Client as PgClient } from 'pg';
import type { MtlsRuntimeTlsOptions } from '../mtls.js';
import type { ConnectionsConfigState } from '../tenantStore.js';
import type { AdapterTestResult, FetchedSourcePayload } from './types.js';

const FORBIDDEN_SQL_RE =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COPY|EXEC|EXECUTE|CALL|MERGE|REPLACE|LOCK|VACUUM|ATTACH|DETACH|PRAGMA|INTO|LOAD_FILE|PG_SLEEP|PG_TERMINATE_BACKEND|PG_CANCEL_BACKEND|PG_READ_FILE|PG_READ_BINARY_FILE|PG_LS_DIR|LO_IMPORT|LO_EXPORT|DBLINK|SLEEP|BENCHMARK)\b/i;

export function validateReadOnlySqlQuery(
  query: string,
): { ok: true; normalized: string } | { ok: false; reason: string } {
  const cleaned = (query ?? '')
    .replace(/--[^\r\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .trim()
    .replace(/;+\s*$/, '');

  if (!cleaned) {
    return { ok: false, reason: 'Query SQL vuota.' };
  }
  if (cleaned.includes(';')) {
    return { ok: false, reason: 'Sicurezza: query multi-statement vietate.' };
  }
  if (!/^(SELECT|WITH)\b/i.test(cleaned)) {
    return { ok: false, reason: 'Sicurezza: consentite solo query SELECT read-only.' };
  }
  if (FORBIDDEN_SQL_RE.test(cleaned)) {
    return { ok: false, reason: 'Sicurezza: rilevata istruzione di scrittura/DDL vietata in modalità read-only.' };
  }
  return { ok: true, normalized: cleaned };
}

export async function testTargetPostgresConnector(
  cfg: ConnectionsConfigState['postgres'],
  mtls?: MtlsRuntimeTlsOptions | null,
): Promise<AdapterTestResult> {
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  const endpoint = `${cfg.host}:${cfg.port}/${cfg.database}`;

  if (!cfg.host || !cfg.database) {
    return {
      service: 'postgres',
      ok: false,
      reachable: false,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint,
      summary: 'Configurazione PostgreSQL 16 incompleta (host e database obbligatori).',
      checkedAt,
    };
  }

  const sslOpt = mtls
    ? { cert: mtls.cert, key: mtls.key, ca: mtls.ca, rejectUnauthorized: mtls.rejectUnauthorized }
    : cfg.sslMode === 'disable'
      ? false
      : { rejectUnauthorized: cfg.sslMode === 'verify-full' };

  const client = new PgClient({
    host: cfg.host,
    port: cfg.port || 5432,
    database: cfg.database,
    user: cfg.username,
    password: cfg.password,
    ssl: sslOpt,
    connectionTimeoutMillis: 3000,
    query_timeout: 3000,
  });

  try {
    await client.connect();
    const res = await client.query('SELECT current_database() AS db, version() AS ver');
    const row = res.rows[0] as { db?: string; ver?: string } | undefined;
    const pgVer = row?.ver ? String(row.ver).split(' ').slice(0, 2).join(' ') : 'PostgreSQL';
    return {
      service: 'postgres',
      ok: true,
      reachable: true,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint,
      summary: `${pgVer} connesso su '${row?.db ?? cfg.database}' (SELECT 1 verificato, lock TTL ${cfg.lockTtlSeconds}s).`,
      checkedAt,
    };
  } catch (err) {
    return {
      service: 'postgres',
      ok: false,
      reachable: false,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint,
      summary: `PostgreSQL target non raggiungibile (${endpoint}): ${err instanceof Error ? err.message : 'errore connessione'}.`,
      checkedAt,
    };
  } finally {
    await client.end().catch(() => {});
  }
}

export async function testExternalSqlConnector(
  cfg: ConnectionsConfigState['sqlQuery'],
  mtls?: MtlsRuntimeTlsOptions | null,
): Promise<AdapterTestResult> {
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  const endpoint = `${cfg.dialect}://${cfg.host}:${cfg.port}/${cfg.database}`;

  const qCheck = validateReadOnlySqlQuery(cfg.query);
  if (!qCheck.ok) {
    return {
      service: 'sql_query',
      ok: false,
      reachable: false,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint,
      summary: qCheck.reason,
      checkedAt,
    };
  }

  if (!cfg.host || !cfg.database) {
    return {
      service: 'sql_query',
      ok: false,
      reachable: false,
      latencyMs: Math.max(1, Date.now() - started),
      endpoint,
      summary: 'Configurazione SQL Esterno incompleta (host e database obbligatori).',
      checkedAt,
    };
  }

  if (cfg.dialect === 'postgresql' || (cfg.dialect as string) === 'postgres') {
    const client = new PgClient({
      host: cfg.host,
      port: cfg.port || 5432,
      database: cfg.database,
      user: cfg.username,
      password: cfg.password,
      ssl: mtls
        ? { cert: mtls.cert, key: mtls.key, ca: mtls.ca, rejectUnauthorized: mtls.rejectUnauthorized }
        : cfg.sslMode === 'require'
          ? { rejectUnauthorized: false }
          : false,
      connectionTimeoutMillis: 3000,
      query_timeout: 4000,
    });
    try {
      await client.connect();
      await client.query('BEGIN TRANSACTION READ ONLY');
      await client.query('SELECT 1');
      await client.query('ROLLBACK');
      return {
        service: 'sql_query',
        ok: true,
        reachable: true,
        latencyMs: Math.max(1, Date.now() - started),
        endpoint,
        summary: `PostgreSQL sorgente connesso in transazione READ ONLY; query SELECT validata.`,
        checkedAt,
      };
    } catch (err) {
      return {
        service: 'sql_query',
        ok: false,
        reachable: false,
        latencyMs: Math.max(1, Date.now() - started),
        endpoint,
        summary: `Database SQL sorgente non raggiungibile (${endpoint}): ${err instanceof Error ? err.message : 'errore PG'}.`,
        checkedAt,
      };
    } finally {
      await client.end().catch(() => {});
    }
  }

  if (cfg.dialect === 'mysql') {
    let conn: mysql.Connection | null = null;
    try {
      conn = await mysql.createConnection({
        host: cfg.host,
        port: cfg.port || 3306,
        database: cfg.database,
        user: cfg.username,
        password: cfg.password,
        connectTimeout: 3000,
        ssl: cfg.sslMode === 'require' ? { rejectUnauthorized: false } : undefined,
      });
      await conn.query('SELECT 1');
      return {
        service: 'sql_query',
        ok: true,
        reachable: true,
        latencyMs: Math.max(1, Date.now() - started),
        endpoint,
        summary: `MySQL/MariaDB sorgente connesso in modalità read-only; query SELECT validata.`,
        checkedAt,
      };
    } catch (err) {
      return {
        service: 'sql_query',
        ok: false,
        reachable: false,
        latencyMs: Math.max(1, Date.now() - started),
        endpoint,
        summary: `Database MySQL non raggiungibile (${endpoint}): ${err instanceof Error ? err.message : 'errore MySQL'}.`,
        checkedAt,
      };
    } finally {
      if (conn) await conn.end().catch(() => {});
    }
  }

  return {
    service: 'sql_query',
    ok: false,
    reachable: false,
    latencyMs: Math.max(1, Date.now() - started),
    endpoint,
    summary: `Dialetto '${cfg.dialect}' richiede driver MSSQL dedicato; usa PostgreSQL o MySQL/MariaDB per connessione diretta.`,
    checkedAt,
  };
}

export async function fetchExternalSqlRows(
  cfg: ConnectionsConfigState['sqlQuery'],
  overrideQuery?: string,
  mtls?: MtlsRuntimeTlsOptions | null,
): Promise<FetchedSourcePayload> {
  const started = Date.now();
  const rawQuery = overrideQuery && /^(SELECT|WITH)\b/i.test(overrideQuery.trim()) ? overrideQuery.trim() : cfg.query;
  const qCheck = validateReadOnlySqlQuery(rawQuery);
  if (!qCheck.ok) {
    return {
      ok: false,
      mode: 'error',
      durationMs: Math.max(1, Date.now() - started),
      detail: qCheck.reason,
    };
  }

  const MAX_ROWS = 10000;
  const timeoutMs = Math.max(2000, Math.min(30000, (cfg.timeoutSeconds ?? 15) * 1000));

  if (cfg.dialect === 'postgresql' || (cfg.dialect as string) === 'postgres') {
    const client = new PgClient({
      host: cfg.host,
      port: cfg.port || 5432,
      database: cfg.database,
      user: cfg.username,
      password: cfg.password,
      ssl: mtls
        ? { cert: mtls.cert, key: mtls.key, ca: mtls.ca, rejectUnauthorized: mtls.rejectUnauthorized }
        : cfg.sslMode === 'require'
          ? { rejectUnauthorized: false }
          : false,
      connectionTimeoutMillis: Math.min(5000, timeoutMs),
      query_timeout: timeoutMs,
    });
    try {
      await client.connect();
      await client.query('BEGIN TRANSACTION READ ONLY');
      const res = await client.query(qCheck.normalized);
      await client.query('ROLLBACK');
      const rows = (res.rows ?? []).slice(0, MAX_ROWS);
      const jsonStr = JSON.stringify(rows);
      const buffer = Buffer.from(jsonStr, 'utf8');
      return {
        ok: true,
        mode: 'live_sql',
        buffer,
        content: jsonStr,
        filename: `sql_extract_${cfg.database || 'pg'}.json`,
        format: 'json',
        sizeBytes: buffer.byteLength,
        durationMs: Math.max(1, Date.now() - started),
        detail: `Estratte ${rows.length} righe reali da PostgreSQL (${cfg.host}:${cfg.port}/${cfg.database}) in transazione READ ONLY.`,
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'unavailable',
        durationMs: Math.max(1, Date.now() - started),
        detail: `Estrazione SQL PostgreSQL fallita: ${err instanceof Error ? err.message : 'errore SQL'}.`,
      };
    } finally {
      await client.end().catch(() => {});
    }
  }

  if (cfg.dialect === 'mysql') {
    let conn: mysql.Connection | null = null;
    try {
      conn = await mysql.createConnection({
        host: cfg.host,
        port: cfg.port || 3306,
        database: cfg.database,
        user: cfg.username,
        password: cfg.password,
        connectTimeout: Math.min(5000, timeoutMs),
        ssl: mtls
          ? { cert: mtls.cert, key: mtls.key, ca: mtls.ca, rejectUnauthorized: mtls.rejectUnauthorized }
          : cfg.sslMode === 'require'
            ? { rejectUnauthorized: false }
            : undefined,
      });
      await conn.query('START TRANSACTION READ ONLY');
      const [rows] = await conn.query(qCheck.normalized);
      await conn.query('ROLLBACK');
      const arr = Array.isArray(rows) ? rows.slice(0, MAX_ROWS) : [];
      const jsonStr = JSON.stringify(arr);
      const buffer = Buffer.from(jsonStr, 'utf8');
      return {
        ok: true,
        mode: 'live_sql',
        buffer,
        content: jsonStr,
        filename: `sql_extract_${cfg.database || 'mysql'}.json`,
        format: 'json',
        sizeBytes: buffer.byteLength,
        durationMs: Math.max(1, Date.now() - started),
        detail: `Estratte ${arr.length} righe reali da MySQL (${cfg.host}:${cfg.port}/${cfg.database}) in transazione READ ONLY.`,
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'unavailable',
        durationMs: Math.max(1, Date.now() - started),
        detail: `Estrazione SQL MySQL fallita: ${err instanceof Error ? err.message : 'errore SQL'}.`,
      };
    } finally {
      if (conn) await conn.end().catch(() => {});
    }
  }

  return {
    ok: false,
    mode: 'unavailable',
    durationMs: Math.max(1, Date.now() - started),
    detail: `Dialetto '${cfg.dialect}' non supportato per query diretta.`,
  };
}
