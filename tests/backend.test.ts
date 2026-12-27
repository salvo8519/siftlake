import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fetchHttpLivePayload } from '../server/adapters/httpAdapter.js';
import { fetchLocalDiskFile } from '../server/adapters/localDirAdapter.js';
import { adapterRegistry } from '../server/adapters/registry.js';
import { validateReadOnlySqlQuery } from '../server/adapters/sqlAdapter.js';
import { validateOutboundHttpUrl } from '../server/connectors.js';
import {
  computeAuditChainHash,
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
  MASKED_SECRET_SENTINEL,
  resolveSecretUpdate,
  signWebhookPayload,
  verifyWebhookSignature,
} from '../server/crypto.js';
import {
  buildSimplePdfBuffer,
  buildXlsxBuffer,
  buildZipBuffer,
  compileSafeRegex,
  parseUniversalPayload,
} from '../server/parsers.js';
import { computeNextRunAt, matchesCron, parseCronExpression } from '../server/scheduler.js';
import { SlidingWindowRateLimiter } from '../server/security.js';
import { withFreshPg18 } from './helpers/freshPg18.js';

describe('AES-256-GCM Secret Encryption & Masking', () => {
  it('encrypts and decrypts secrets round-trip without leaking plaintext', () => {
    const plain = 's3cr3t-pg-password-2026!';
    const enc = encryptSecret(plain);
    assert.ok(isEncryptedSecret(enc));
    assert.ok(!enc.includes(plain));
    assert.equal(decryptSecret(enc), plain);
  });

  it('rejects tampered ciphertext via GCM auth tag verification', () => {
    const enc = encryptSecret('top-secret-token');
    const parts = enc.split(':');
    const last = parts[parts.length - 1];
    parts[parts.length - 1] = last.slice(0, -2) + (last.endsWith('AA') ? 'BB' : 'AA');
    assert.throws(() => decryptSecret(parts.join(':')));
  });

  it('preserves existing encrypted secret when masked sentinel is submitted', () => {
    const existing = encryptSecret('original-token');
    assert.equal(resolveSecretUpdate(MASKED_SECRET_SENTINEL, existing), existing);
    const updated = resolveSecretUpdate('new-rotated-token', existing);
    assert.equal(decryptSecret(updated), 'new-rotated-token');
  });

  it('fails closed in production when no root encryption secret is configured', () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevEnc = process.env.COLLECTOR_ENCRYPTION_KEY;
    const prevMaster = process.env.COLLECTOR_MASTER_KEY;
    const prevSess = process.env.COLLECTOR_SESSION_SECRET;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.COLLECTOR_ENCRYPTION_KEY;
      delete process.env.COLLECTOR_MASTER_KEY;
      delete process.env.COLLECTOR_SESSION_SECRET;
      assert.throws(() => encryptSecret('prod-secret'), /Missing encryption root key in production/);
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevEnc === undefined) delete process.env.COLLECTOR_ENCRYPTION_KEY;
      else process.env.COLLECTOR_ENCRYPTION_KEY = prevEnc;
      if (prevMaster === undefined) delete process.env.COLLECTOR_MASTER_KEY;
      else process.env.COLLECTOR_MASTER_KEY = prevMaster;
      if (prevSess === undefined) delete process.env.COLLECTOR_SESSION_SECRET;
      else process.env.COLLECTOR_SESSION_SECRET = prevSess;
    }
  });
});

describe('Webhook HMAC-SHA256 Signing', () => {
  it('produces valid timing-safe signatures and rejects altered payloads', () => {
    const secret = 'whsec_test_12345';
    const ts = '2026-11-28T12:00:00.000Z';
    const body = JSON.stringify({ event: 'pipeline.failed', sourceId: 're_sftp_listings' });
    const sig = signWebhookPayload(secret, ts, body);

    assert.equal(verifyWebhookSignature(secret, ts, body, `sha256=${sig}`), true);
    assert.equal(verifyWebhookSignature(secret, ts, body + ' ', `sha256=${sig}`), false);
    assert.equal(verifyWebhookSignature('wrong-secret', ts, body, `sha256=${sig}`), false);
  });
});

describe('SSRF Outbound URL Guard', () => {
  it('blocks cloud metadata, link-local, and non-HTTP schemes', () => {
    assert.equal(validateOutboundHttpUrl('http://169.254.169.254/latest/meta-data/').ok, false);
    assert.equal(validateOutboundHttpUrl('http://metadata.google.internal/computeMetadata/v1/').ok, false);
    assert.equal(validateOutboundHttpUrl('file:///etc/passwd').ok, false);
    assert.equal(validateOutboundHttpUrl('ftp://example.com/data.csv').ok, false);
  });

  it('allows valid HTTPS and local mock HTTP endpoints', () => {
    assert.equal(validateOutboundHttpUrl('https://api.example.com/v1/feed.json').ok, true);
    assert.equal(validateOutboundHttpUrl('http://localhost:8088/api/v1/works').ok, true);
  });
});

describe('5-Field Cron Expression Parser', () => {
  it('parses step intervals and calculates deterministic next run', () => {
    const parsed = parseCronExpression('*/15 * * * *');
    assert.ok(parsed);
    const base = new Date('2026-11-28T10:07:00.000Z');
    const next = computeNextRunAt('*/15 * * * *', base);
    assert.equal(next, '2026-11-28T10:15:00.000Z');
    assert.equal(matchesCron('*/15 * * * *', new Date('2026-11-28T10:15:00.000Z')), true);
    assert.equal(matchesCron('*/15 * * * *', new Date('2026-11-28T10:16:00.000Z')), false);
  });

  it('rejects malformed cron strings', () => {
    assert.equal(parseCronExpression('invalid cron'), null);
    assert.equal(computeNextRunAt('99 99 * * *'), null);
  });
});

describe('Sliding-Window Rate Limiter', () => {
  it('enforces maxRequests per window and recovers after window expiry', () => {
    const limiter = new SlidingWindowRateLimiter(1000, 3);
    assert.equal(limiter.check('ip:1', 1000).allowed, true);
    assert.equal(limiter.check('ip:1', 1100).allowed, true);
    assert.equal(limiter.check('ip:1', 1200).allowed, true);
    const blocked = limiter.check('ip:1', 1300);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);
    assert.ok(blocked.retryAfterSec >= 1);

    // After window passes, requests are allowed again
    assert.equal(limiter.check('ip:1', 2100).allowed, true);
  });
});

describe('Audit Chain Cryptographic Integrity', () => {
  it('produces deterministic hash chain sensitive to single-bit edits', () => {
    const h1 = computeAuditChainHash(
      'GENESIS',
      'default|u1|admin|platform_admin|auth.login|session|u1|{}|2026-11-28T00:00:00Z',
    );
    const h2 = computeAuditChainHash(
      h1,
      'default|u1|admin|platform_admin|source.created|source|s1|{}|2026-11-28T00:01:00Z',
    );
    const h2Tampered = computeAuditChainHash(
      h1,
      'default|u1|admin|platform_admin|source.deleted|source|s1|{}|2026-11-28T00:01:00Z',
    );
    assert.equal(h1.length, 64);
    assert.equal(h2.length, 64);
    assert.notEqual(h2, h2Tampered);
  });

  it('verifies end-to-end PostgreSQL 18 audit chain via PlatformAuthStore', async () => {
    await withFreshPg18(async () => {
      const { PlatformAuthStore } = await import('../server/platform.js');
      const store = new PlatformAuthStore();
      await store.recordAuditLog({
        tenantId: 'default',
        actorId: 'usr-test',
        actorUsername: 'tester',
        actorRole: 'platform_admin',
        action: 'test.event_1',
        resourceType: 'test',
        resourceId: '1',
      });
      await store.recordAuditLog({
        tenantId: 'default',
        actorId: 'usr-test',
        actorUsername: 'tester',
        actorRole: 'platform_admin',
        action: 'test.event_2',
        resourceType: 'test',
        resourceId: '2',
      });
      const check = await store.verifyAuditLogChain('default');
      assert.equal(check.valid, true);
      assert.ok(check.checkedCount >= 2);
      assert.equal(check.brokenAtId, null);
    });
  });
});

describe('Universal Multi-Format Parser Engine (CSV, XLSX, ZIP, PDF, TXT, XML, JSONL)', () => {
  it('parses UTF-8 BOM semicolon CSV with RFC-4180 quotes', () => {
    const csv =
      '\uFEFFasset_code;municipality_code;zone_code;property_type;area_sqm;price_eur;quote_date\n' +
      'MI-100;F205;B1;"RESIDENTIAL, LUXURY";120;540000;2026-11-20\n';
    const res = parseUniversalPayload(csv, 'csv', 'omi_milano.csv');
    assert.equal(res.errors.length, 0);
    assert.equal(res.records.length, 1);
    assert.equal(res.records[0].fields.asset_code, 'MI-100');
    assert.equal(res.records[0].fields.property_type, 'RESIDENTIAL, LUXURY');
  });

  it('parses real Excel (.xlsx) workbook buffers via native OOXML parser', () => {
    const buf = buildXlsxBuffer(
      [
        {
          asset_code: 'RM-900',
          municipality_code: 'H501',
          zone_code: 'C1',
          property_type: 'OFFICE',
          area_sqm: 210,
          price_eur: 890000,
          quote_date: '2026-11-22',
        },
      ],
      'Valutazioni',
    );
    const res = parseUniversalPayload(buf, 'xlsx', 'valutazioni_2026.xlsx', { sheetName: 'Valutazioni' });
    assert.equal(res.errors.length, 0);
    assert.equal(res.records.length, 1);
    assert.equal(res.records[0].fields.asset_code, 'RM-900');
    assert.equal(Number(res.records[0].fields.price_eur), 890000);
  });

  it('unpacks real ZIP archives with inner regex filtering and blocks Zip-Slip traversal', () => {
    const xlsxBuf = buildXlsxBuffer([
      {
        asset_code: 'TO-201',
        municipality_code: 'L219',
        zone_code: 'B2',
        property_type: 'RESIDENTIAL',
        area_sqm: 95,
        price_eur: 295000,
        quote_date: '2026-11-21',
      },
    ]);
    const zipBuf = buildZipBuffer([
      {
        name: 'batch_nov/omi_2026_11.csv',
        content:
          'asset_code,municipality_code,zone_code,property_type,area_sqm,price_eur,quote_date\n' +
          'MI-201,F205,B1,RESIDENTIAL,80,310000,2026-11-21\n',
      },
      { name: 'batch_nov/omi_2026_11.xlsx', content: xlsxBuf },
      { name: 'batch_nov/tmp_ignore.csv', content: 'asset_code\nSHOULD_SKIP\n' },
      { name: 'safe_slip_marker.csv', content: 'asset_code\nEVIL\n' },
    ]);
    // Patch entry filename bytes in-place (exact same 20-byte length) to craft a real Zip-Slip archive
    const rawZip = Buffer.from(
      zipBuf.toString('latin1').split('safe_slip_marker.csv').join('../../evil_entry.csv'),
      'latin1',
    );

    const res = parseUniversalPayload(rawZip, 'zip', 'monthly_bundle.zip', {
      includeRegex: 'omi_2026_11\\.(csv|xlsx)$',
      excludeRegex: 'tmp_',
      allowedFormats: ['csv', 'xlsx'],
    });
    assert.equal(res.records.length, 2);
    assert.ok(res.records.some((r) => r.fields.asset_code === 'MI-201'));
    assert.ok(res.records.some((r) => r.fields.asset_code === 'TO-201'));
    assert.ok(res.errors.some((e) => e.errorCode === 'ZIP_SLIP_BLOCKED'));
  });

  it('extracts tabular records from PDF, pipe-delimited TXT, XML, and JSONL', () => {
    const pdfBuf = buildSimplePdfBuffer([
      'asset_code | municipality_code | zone_code | property_type | area_sqm | price_eur | quote_date',
      'NA-501 | F839 | B1 | RETAIL | 140 | 420000 | 2026-11-25',
    ]);
    const pdfRes = parseUniversalPayload(pdfBuf, 'pdf', 'report_omi.pdf');
    assert.equal(pdfRes.records.length, 1);
    assert.equal(pdfRes.records[0].fields.asset_code, 'NA-501');

    const txtRes = parseUniversalPayload(
      'asset_code=FI-301; municipality_code=D612; zone_code=A1; property_type=OFFICE; area_sqm=110; price_eur=460000; quote_date=2026-11-24\n',
      'txt',
      'feed.txt',
    );
    assert.equal(txtRes.records.length, 1);
    assert.equal(txtRes.records[0].fields.asset_code, 'FI-301');

    const xmlRes = parseUniversalPayload(
      '<records><record><asset_code>BO-401</asset_code><municipality_code>A944</municipality_code><zone_code>B1</zone_code><property_type>RESIDENTIAL</property_type><area_sqm>88</area_sqm><price_eur>330000</price_eur><quote_date>2026-11-23</quote_date></record></records>',
      'xml',
      'feed.xml',
    );
    assert.equal(xmlRes.records.length, 1);
    assert.equal(xmlRes.records[0].fields.asset_code, 'BO-401');

    const jsonlRes = parseUniversalPayload(
      '{"work_code":"INF-10","contractor_name":"Webuild","category":"RAIL","progress_pct":65,"budget_eur":1200000,"reported_at":"2026-11-20"}\n',
      'jsonl',
      'works.jsonl',
    );
    assert.equal(jsonlRes.records.length, 1);
    assert.equal(jsonlRes.records[0].fields.work_code, 'INF-10');
  });

  it('blocks ReDoS nested quantifier regex patterns', () => {
    assert.equal(compileSafeRegex('(a+)+$').ok, false);
    assert.equal(compileSafeRegex('^omi_[0-9]{4}\\.(csv|xlsx)$').ok, true);
  });
});

describe('Real Protocol Connector Adapters (Zero Mocks)', () => {
  it('downloads real binary .xlsx over live HTTP with ETag conditional 304 without UTF-8 corruption', async () => {
    const xlsxBuf = buildXlsxBuffer(
      [
        {
          invoice_no: 'INV-2026-01',
          supplier: 'Acme Srl',
          net_amount: 1250.5,
          issue_date: '2026-11-15',
        },
      ],
      'Invoices',
    );
    const etag = '"xlsx-v1-test"';

    const server = http.createServer((req, res) => {
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="invoices_nov.xlsx"',
        ETag: etag,
      });
      res.end(xlsxBuf);
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const url = `http://127.0.0.1:${addr.port}/invoices_nov.xlsx`;

    try {
      const first = await fetchHttpLivePayload({
        url,
        useConditionalHeaders: true,
        timeoutSeconds: 5,
        fallbackFormat: 'xlsx',
      });
      assert.equal(first.ok, true);
      assert.equal(first.mode, 'live_http');
      assert.equal(first.etag, etag);
      assert.equal(first.filename, 'invoices_nov.xlsx');
      assert.ok(first.content && first.content.startsWith('base64:'));
      const parsed = parseUniversalPayload(first.content, 'xlsx', first.filename ?? 'invoices_nov.xlsx');
      assert.equal(parsed.records.length, 1);
      assert.equal(parsed.records[0].fields.invoice_no, 'INV-2026-01');
      assert.equal(Number(parsed.records[0].fields.net_amount), 1250.5);

      const second = await fetchHttpLivePayload({
        url,
        useConditionalHeaders: true,
        etag,
        timeoutSeconds: 5,
        fallbackFormat: 'xlsx',
      });
      assert.equal(second.ok, true);
      assert.equal(second.mode, 'not_modified');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('reads real binary .xlsx from local filesystem via fetchLocalDiskFile without corruption', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'udc-disk-bin-'));
    try {
      const xlsxBuf = buildXlsxBuffer([{ sku: 'SKU-42', qty: 18, price: 99.95 }]);
      const fullPath = path.join(tmpDir, 'stock_snapshot.xlsx');
      fs.writeFileSync(fullPath, xlsxBuf);

      const loaded = fetchLocalDiskFile(tmpDir, 'stock_snapshot.xlsx', 'xlsx');
      assert.equal(loaded.ok, true);
      assert.equal(loaded.mode, 'live_disk');
      assert.ok(loaded.content && loaded.content.startsWith('base64:'));
      assert.equal(loaded.sizeBytes, xlsxBuf.length);
      const parsed = parseUniversalPayload(loaded.content, 'xlsx', loaded.filename ?? 'stock_snapshot.xlsx');
      assert.equal(parsed.records.length, 1);
      assert.equal(parsed.records[0].fields.sku, 'SKU-42');
      assert.equal(Number(parsed.records[0].fields.qty), 18);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('enforces read-only SQL guard blocking DML/DDL/multi-statement queries', () => {
    assert.equal(validateReadOnlySqlQuery('SELECT id, total FROM invoices LIMIT 100').ok, true);
    assert.equal(validateReadOnlySqlQuery('WITH cte AS (SELECT 1 AS a) SELECT * FROM cte').ok, true);
    assert.equal(validateReadOnlySqlQuery('DROP TABLE users').ok, false);
    assert.equal(validateReadOnlySqlQuery('DELETE FROM invoices WHERE id = 1').ok, false);
    assert.equal(validateReadOnlySqlQuery('INSERT INTO invoices VALUES (1)').ok, false);
    assert.equal(validateReadOnlySqlQuery('SELECT 1; DROP TABLE users').ok, false);
    assert.equal(validateReadOnlySqlQuery('SELECT * FROM users WHERE name = (DELETE FROM x)').ok, false);
  });

  it('verifies inbound webhook HMAC-SHA256 using timing-safe comparison', () => {
    const secret = 'inbound_hmac_secret_2026';
    const rawBody = JSON.stringify({ rows: [{ id: 'A1' }] });
    const validHex = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');

    assert.equal(adapterRegistry.verifyInboundWebhookHmac(secret, rawBody, `sha256=${validHex}`), true);
    assert.equal(adapterRegistry.verifyInboundWebhookHmac(secret, rawBody, validHex), true);
    assert.equal(adapterRegistry.verifyInboundWebhookHmac(secret, rawBody, undefined), false);
    assert.equal(adapterRegistry.verifyInboundWebhookHmac(secret, '{"tampered":true}', `sha256=${validHex}`), false);
  });
});

describe('Universal Schema Registry, Auto-Discovery, Mapping & 3-Level Data Contracts', () => {
  it('infers schema, maps Italian EU dates/decimals, enforces FLEX/STRICT drift, cross-field rules & Quality Gate', async () => {
    await withFreshPg18(async () => {
      const { ContractSchemaManager } = await import('../server/contracts.js');
      const mgr = new ContractSchemaManager();

      // 1. Auto-Discovery from sample CSV
      const sampleCsv =
        'Numero Fattura;Data Emissione;Data Scadenza;Importo Netto;Valuta;Note Extra\n' +
        'FT-001;10/11/2026;30/11/2026;1.250,50;EUR;Urgente\n' +
        'FT-002;12/11/2026;25/11/2026;850,00;USD;Standard\n';
      const inferred = mgr.inferSchemaFromSample({
        content: sampleCsv,
        format: 'csv',
        filename: 'fatture_fornitori.csv',
      });
      assert.equal(inferred.rowsAnalyzed, 2);
      assert.ok(inferred.fields.length >= 5);
      assert.equal(inferred.suggestedId, 'fatture_fornitori');

      // 2. Create universal custom contract with cross-field rule + FLEX drift + Quality Gate
      const created = await mgr.createSchema('default', {
        id: 'supplier_invoices_test',
        name: 'Supplier Invoices Test',
        primaryKey: ['invoice_no'],
        driftPolicy: 'FLEX',
        qualityGate: { maxQuarantinePct: 50, minRows: 1, duplicateStrategy: 'last_wins' },
        fields: [
          { name: 'invoice_no', type: 'string', required: true },
          { name: 'issue_date', type: 'date', required: true },
          { name: 'due_date', type: 'date', required: true },
          { name: 'net_amount', type: 'decimal', required: true, min: 0 },
          { name: 'currency', type: 'string', required: true, enumValues: ['EUR', 'USD'] },
        ],
        crossFieldRules: [
          {
            id: 'due_after_issue',
            leftField: 'due_date',
            operator: 'gte',
            rightField: 'issue_date',
            message: 'due_date must be >= issue_date',
          },
        ],
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;

      // 3. Declarative Column Mapping with eu_date & eu_decimal
      const mappings = await mgr.saveSourceMapping('default', 'src_invoices_test', [
        { sourceColumn: 'Numero Fattura', targetField: 'invoice_no', transform: 'trim' },
        { sourceColumn: 'Data Emissione', targetField: 'issue_date', transform: 'eu_date' },
        { sourceColumn: 'Data Scadenza', targetField: 'due_date', transform: 'eu_date' },
        { sourceColumn: 'Importo Netto', targetField: 'net_amount', transform: 'eu_decimal' },
        { sourceColumn: 'Valuta', targetField: 'currency', transform: 'uppercase' },
      ]);
      assert.equal(mappings.length, 5);

      const parsed = parseUniversalPayload(sampleCsv, 'csv', 'fatture_fornitori.csv');
      const batch = mgr.validateBatchAgainstContract(created.schema, parsed.records, mappings);
      assert.equal(batch.gatePassed, true);
      assert.equal(batch.validRecords.length, 2);
      assert.equal(batch.quarantineErrors.length, 0);
      assert.equal(batch.validRecords[0].data.issue_date, '2026-11-10');
      assert.equal(batch.validRecords[0].data.net_amount, 1250.5);
      // FLEX drift captures unmapped column into extra
      assert.equal(batch.validRecords[0].extra.note_extra, 'Urgente');
      assert.ok(batch.driftColumns.includes('note_extra'));

      // 4. Cross-field failure + Batch Quality Gate rejection (>50% quarantine)
      const badCsv =
        'Numero Fattura;Data Emissione;Data Scadenza;Importo Netto;Valuta\n' +
        'FT-BAD1;20/11/2026;10/11/2026;500,00;EUR\n' +
        'FT-BAD2;20/11/2026;25/11/2026;-10,00;EUR\n' +
        'FT-OK;10/11/2026;20/11/2026;100,00;EUR\n';
      const badParsed = parseUniversalPayload(badCsv, 'csv', 'bad.csv');
      const badBatch = mgr.validateBatchAgainstContract(created.schema, badParsed.records, mappings);
      assert.equal(badBatch.validRecords.length, 1);
      assert.equal(badBatch.quarantineErrors.length, 2);
      assert.equal(badBatch.quarantineErrors[0].errorCode, 'CROSS_FIELD_RULE_FAILED');
      assert.equal(badBatch.gatePassed, false);
      assert.ok(badBatch.gateFailureReason?.includes('Quality Gate'));
    });
  });
});

describe('Piano V3 Enterprise Suite (M1-M5: Mapping Preview, Schema Evolution, Lineage, Tabular PDF, OIDC JWKS, KMS Rotation, mTLS, NATS DLQ, Verified Backups)', () => {
  it('M1+M2: live mapping preview, v1->v2 structural diff & controlled backfill, column lineage, and tabular PDF parser', async () => {
    await withFreshPg18(async () => {
      const { ContractSchemaManager } = await import('../server/contracts.js');
      const { getDocumentOcrPort, registerDocumentOcrPort } = await import('../server/parsers.js');

      const mgr = new ContractSchemaManager();

      // Create v1 schema
      const created = await mgr.createSchema('default', {
        id: 'orders_v3_test',
        name: 'Orders V3',
        primaryKey: ['order_id'],
        driftPolicy: 'IGNORE_EXTRA',
        qualityGate: { maxQuarantinePct: 100, minRows: 0, duplicateStrategy: 'last_wins' },
        fields: [
          { name: 'order_id', type: 'string', required: true },
          { name: 'amount_eur', type: 'decimal', required: true, min: 0 },
          { name: 'order_date', type: 'date', required: true },
        ],
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;

      // M1: Live mapping preview with EU decimal + EU date + 1 invalid row
      const mappings = [
        { sourceColumn: 'ID', targetField: 'order_id', transform: 'trim' as const },
        { sourceColumn: 'Importo', targetField: 'amount_eur', transform: 'eu_decimal' as const },
        { sourceColumn: 'Data', targetField: 'order_date', transform: 'eu_date' as const },
      ];
      const preview = mgr.previewColumnMapping(
        created.schema,
        [
          { rowIndex: 1, fields: { ID: 'ORD-1', Importo: '1.200,50', Data: '10/04/2026', ExtraCol: 'x' } },
          { rowIndex: 2, fields: { ID: 'ORD-2', Importo: '-50,00', Data: '11/04/2026' } },
        ],
        mappings,
      );
      assert.equal(preview.totalSampleRows, 2);
      assert.equal(preview.validCount, 1);
      assert.equal(preview.quarantinedCount, 1);
      assert.equal(preview.rows[0].validated.amount_eur, 1200.5);
      assert.equal(preview.rows[0].validated.order_date, '2026-04-10');
      assert.ok(preview.driftColumns.some((c) => c.toLowerCase() === 'extracol'));

      // Persist v1 record & record Column Lineage
      const validBatch = mgr.validateBatchAgainstContract(
        created.schema,
        [{ rowIndex: 1, fields: { ID: 'ORD-1', Importo: '1.200,50', Data: '10/04/2026' } }],
        mappings,
      );
      const runId = crypto.randomUUID();
      await mgr.upsertDatasetRecords('default', 'orders_v3_test', 1, 'src_ord', runId, validBatch.validRecords);
      await mgr.recordColumnLineage('default', {
        sourceId: 'src_ord',
        runId,
        sourceFile: 'ordini.csv',
        schema: created.schema,
        mappings,
        sampleCount: 1,
        detectedHeaders: ['ID', 'Importo', 'Data'],
      });
      const edges = await mgr.queryColumnLineage('default', { datasetId: 'orders_v3_test', fieldName: 'amount_eur' });
      assert.equal(edges.length, 1);
      assert.equal(edges[0].sourceColumn, 'Importo');
      assert.equal(edges[0].transform, 'eu_decimal');

      // M2: Evolve schema v1 -> v2 (add required currency field) & compute diff
      const updated = await mgr.updateSchema('default', 'orders_v3_test', {
        fields: [
          { name: 'order_id', type: 'string', required: true },
          { name: 'amount_eur', type: 'decimal', required: true, min: 0 },
          { name: 'order_date', type: 'date', required: true },
          { name: 'currency', type: 'string', required: true, enumValues: ['EUR', 'USD'] },
        ],
      });
      assert.equal(updated.ok, true);
      if (!updated.ok) return;
      assert.equal(updated.schema.version, 2);

      const versions = await mgr.listSchemaVersions('default', 'orders_v3_test');
      assert.ok(versions.length >= 2);
      const diff = await mgr.diffSchemaVersions('default', 'orders_v3_test', 1, 2);
      assert.equal(diff.ok, true);
      if (!diff.ok) return;
      assert.equal(diff.diff.breaking, true);
      assert.ok(diff.diff.fieldDiffs.some((f) => f.field === 'currency' && f.change === 'added'));

      // M2: Dry-run backfill without default -> incompatible; execute backfill with default -> updated to v2
      const dryNoDefault = await mgr.backfillSchemaVersion('default', 'orders_v3_test', { dryRun: true });
      assert.equal(dryNoDefault.ok, true);
      if (dryNoDefault.ok) {
        assert.equal(dryNoDefault.result.incompatibleCount, 1);
      }
      const liveBackfill = await mgr.backfillSchemaVersion('default', 'orders_v3_test', {
        dryRun: false,
        defaultValues: { currency: 'EUR' },
      });
      assert.equal(liveBackfill.ok, true);
      if (liveBackfill.ok) {
        assert.equal(liveBackfill.result.updatedCount, 1);
        assert.equal(liveBackfill.result.incompatibleCount, 0);
      }

      // M2: Tabular PDF parser with Tm/Td X/Y coordinates + DocumentOcrPort hook (V4 extension)
      const syntheticPdf = Buffer.from(
        '%PDF-1.4\n1 0 obj << /Length 160 >> stream\nBT\n' +
          '1 0 0 1 50 700 Tm (order_id) Tj\n' +
          '1 0 0 1 180 700 Tm (amount) Tj\n' +
          '1 0 0 1 50 680 Tm (PDF-101) Tj\n' +
          '1 0 0 1 180 680 Tm (450.00) Tj\n' +
          '1 0 0 1 50 660 Tm (PDF-102) Tj\n' +
          '1 0 0 1 180 660 Tm (920.50) Tj\n' +
          'ET\nendstream\nendobj\n%%EOF',
        'latin1',
      );
      const parsedPdf = parseUniversalPayload(`base64:${syntheticPdf.toString('base64')}`, 'pdf', 'tabular_report.pdf');
      assert.equal(parsedPdf.records.length, 2);
      assert.equal(parsedPdf.records[0].fields.order_id, 'PDF-101');
      assert.equal(parsedPdf.records[1].fields.amount, '920.50');

      assert.equal(getDocumentOcrPort(), null);
      registerDocumentOcrPort({
        engineName: 'v4-future-ocr',
        extractScannedPdf: async () => ({ text: '', confidence: 1, engine: 'v4-future-ocr', pagesProcessed: 0 }),
      });
      assert.equal(getDocumentOcrPort()?.engineName, 'v4-future-ocr');
      registerDocumentOcrPort(null);
    });
  });

  it('M3+M4+M5: OIDC PKCE + real local mock IdP JWKS + fail-closed RBAC, KMS zero-downtime rotation, mTLS X.509 validation, NATS DLQ, encrypted backup & restore verify', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'udc-v3-sec-'));
    const prevBackupDir = process.env.COLLECTOR_BACKUP_DIR;
    process.env.COLLECTOR_BACKUP_DIR = path.join(tmpDir, 'backups');

    // Spin up a real local HTTP OIDC IdP with RSA-2048 JWKS for cryptographic verification
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const publicJwk = { ...publicKey.export({ format: 'jwk' }), kid: 'udc-test-kid-1', alg: 'RS256', use: 'sig' };
    let expectedNonce = '';
    let idpGroups: string[] = ['udc-admins'];

    const signIdToken = (issuer: string, clientId: string, nonce: string, groups: string[]) => {
      const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'udc-test-kid-1' })).toString(
        'base64url',
      );
      const nowSec = Math.floor(Date.now() / 1000);
      const payload = Buffer.from(
        JSON.stringify({
          iss: issuer,
          sub: 'oidc-sub-001',
          aud: clientId,
          exp: nowSec + 300,
          iat: nowSec,
          nonce,
          email: 'alice.sso@company.it',
          preferred_username: 'alice_sso',
          name: 'Alice SSO',
          groups,
        }),
      ).toString('base64url');
      const sig = crypto.sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey).toString('base64url');
      return `${header}.${payload}.${sig}`;
    };

    let issuerBase = '';
    const idpServer = http.createServer((req, res) => {
      if (req.url === '/.well-known/openid-configuration') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            issuer: issuerBase,
            authorization_endpoint: `${issuerBase}/authorize`,
            token_endpoint: `${issuerBase}/token`,
            jwks_uri: `${issuerBase}/jwks`,
          }),
        );
        return;
      }
      if (req.url === '/jwks') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ keys: [publicJwk] }));
        return;
      }
      if (req.url === '/token' && req.method === 'POST') {
        const chunks: Buffer[] = [];
        req.on('data', (c) => chunks.push(Buffer.from(c)));
        req.on('end', () => {
          const idToken = signIdToken(issuerBase, 'udc-client-v3', expectedNonce, idpGroups);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ access_token: 'mock-at', id_token: idToken, token_type: 'Bearer' }));
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => idpServer.listen(0, '127.0.0.1', resolve));
    const idpAddr = idpServer.address() as { port: number };
    issuerBase = `http://127.0.0.1:${idpAddr.port}`;

    try {
      await withFreshPg18(async () => {
        const { oidcBroker } = await import('../server/oidc.js');
        const { enterpriseKms } = await import('../server/kms.js');
        const { mtlsManager } = await import('../server/mtls.js');
        const { natsQueue } = await import('../server/natsQueue.js');
        const { backupManager } = await import('../server/backups.js');
        const { TenantDataStore } = await import('../server/tenantStore.js');
        const tenantStore = new TenantDataStore(process.cwd());

        // 1. OIDC PKCE + Discovery + Cryptographic RS256 JWKS verification + Role Mapping
        await oidcBroker.saveConfig('default', {
          enabled: true,
          providerPreset: 'keycloak',
          issuerUrl: issuerBase,
          clientId: 'udc-client-v3',
          clientSecret: 'super-secret-oidc',
          groupClaim: 'groups',
          roleMapping: { 'udc-admins': 'platform_admin' },
        });
        const authz = await oidcBroker.buildAuthorizationUrl(
          'default',
          'http://127.0.0.1:3000/api/auth/oidc/callback',
          true,
        );
        assert.equal(authz.ok, true);
        if (authz.ok) {
          const u = new URL(authz.url);
          expectedNonce = u.searchParams.get('nonce') || '';
          assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
          const verified = await oidcBroker.exchangeCodeAndVerify(authz.state, 'auth-code-123');
          assert.equal(verified.ok, true);
          if (verified.ok) {
            assert.equal(verified.email, 'alice.sso@company.it');
            assert.equal(verified.roleCode, 'platform_admin');
          }
        }

        // 2. OIDC Fail-Closed RBAC when user has no authorized group
        idpGroups = ['unmapped-external-group'];
        const authzFail = await oidcBroker.buildAuthorizationUrl(
          'default',
          'http://127.0.0.1:3000/api/auth/oidc/callback',
          true,
        );
        assert.equal(authzFail.ok, true);
        if (authzFail.ok) {
          expectedNonce = new URL(authzFail.url).searchParams.get('nonce') || '';
          const denied = await oidcBroker.exchangeCodeAndVerify(authzFail.state, 'auth-code-456');
          assert.equal(denied.ok, false);
          if (!denied.ok) {
            assert.match(denied.error, /fail-closed/i);
          }
        }

        // 3. KMS Zero-Downtime Master Key Rotation across encrypted connections & security secrets
        const { config: connCfg } = await tenantStore.getConnections('default');
        connCfg.postgres.password = 'pg-secret-before-rotation';
        await tenantStore.saveConnections('default', connCfg);

        const rot = await enterpriseKms.rotateMasterKey('default', 'test_admin');
        assert.equal(rot.newVersion, rot.previousVersion + 1);
        assert.ok(rot.reencryptedEntities.totalSecretsReencrypted >= 1);
        // Verify secrets still decrypt transparently after rotation
        const afterConn = await tenantStore.getConnections('default');
        assert.equal(afterConn.config.postgres.password, 'pg-secret-before-rotation');

        // 4. mTLS X.509 PEM validation rejects malformed certificates honestly
        const badMtls = await mtlsManager.upsertCertificate('default', {
          serviceKey: 'http_get',
          certPem: 'not-a-cert',
          keyPem: 'not-a-key',
        });
        assert.equal(badMtls.ok, false);

        // 5. NATS JetStream honest offline check + DLQ recording & replay attempt
        await natsQueue.saveConfig('default', {
          enabled: true,
          natsUrl: 'nats://127.0.0.1:1',
          offloadThresholdMb: 50,
        });
        const natsTest = await natsQueue.testConnection('default');
        assert.equal(natsTest.ok, false);
        assert.equal(natsTest.reachable, false);

        const dispatched = await natsQueue.dispatchJob('default', {
          sourceId: 'big_source_50mb',
          payloadBytes: 60 * 1024 * 1024,
          payloadMeta: { filename: 'huge.csv' },
          actor: 'test_admin',
        });
        assert.equal(dispatched.dispatchedViaJetStream, false);
        assert.equal(dispatched.job.status, 'DLQ');

        const replayed = await natsQueue.replayDlqJob('default', dispatched.job.jobId, 'test_admin');
        assert.equal(replayed.ok, true);

        // 6. Encrypted Backup Snapshot + Real Automated PostgreSQL 18 Restore Verification
        const snap = await backupManager.createEncryptedBackup('default', 'full', 'test_admin');
        assert.equal(snap.encrypted, true);
        assert.equal(snap.status, 'COMPLETED');
        assert.ok(snap.sizeBytes > 0);
        assert.equal(snap.restoreVerified, false);

        const verifiedRestore = await backupManager.verifyBackupRestore('default', snap.id);
        assert.equal(verifiedRestore.ok, true);
        if (verifiedRestore.ok) {
          assert.equal(verifiedRestore.snapshot.restoreVerified, true);
          assert.match(verifiedRestore.detail, /PostgreSQL 18 .*restore OK/i);
        }
      });
    } finally {
      idpServer.close();
      if (prevBackupDir === undefined) delete process.env.COLLECTOR_BACKUP_DIR;
      else process.env.COLLECTOR_BACKUP_DIR = prevBackupDir;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('Visual Schedule Builder codec, Reusable Operational Calendars CRUD, and blackout/exception evaluation', async () => {
    await withFreshPg18(async () => {
      const { DEFAULT_WORKSPACE_ID } = await import('../server/db/migrate.js');
      const { calendarManager, cronToVisualConfig, evaluateSchedule, matchesJobScheduleAt, visualConfigToCron } =
        await import('../server/calendars.js');
      const { jobManager } = await import('../server/jobs.js');
      const { TenantDataStore } = await import('../server/tenantStore.js');

      const tenantId = DEFAULT_WORKSPACE_ID;
      const store = new TenantDataStore(process.cwd());
      await store.ensureTenantSeeded(tenantId);

      // 1. Visual <-> Cron round-trip across frequencies
      const weeklyParsed = cronToVisualConfig('30 8 * * 1-5');
      assert.equal(weeklyParsed.compatible, true);
      assert.equal(weeklyParsed.config.mode, 'visual');
      assert.equal(weeklyParsed.config.frequency, 'weekly');
      assert.equal(weeklyParsed.config.hour, 8);
      assert.equal(weeklyParsed.config.minute, 30);
      assert.deepEqual(weeklyParsed.config.daysOfWeek, [1, 2, 3, 4, 5]);
      assert.equal(visualConfigToCron(weeklyParsed.config), '30 8 * * 1-5');

      const minParsed = cronToVisualConfig('*/15 * * * *');
      assert.equal(minParsed.compatible, true);
      assert.equal(minParsed.config.frequency, 'minutes');
      assert.equal(minParsed.config.interval, 15);
      assert.equal(visualConfigToCron(minParsed.config), '*/15 * * * *');

      const monthlyParsed = cronToVisualConfig('0 6 15 * *');
      assert.equal(monthlyParsed.compatible, true);
      assert.equal(monthlyParsed.config.frequency, 'monthly');
      assert.equal(monthlyParsed.config.dayOfMonth, 15);
      assert.equal(visualConfigToCron(monthlyParsed.config), '0 6 15 * *');

      // 2. Seeded calendars exist (Italy holidays + Sunday maintenance)
      const initialCals = await calendarManager.listCalendars(tenantId);
      assert.ok(initialCals.some((c) => c.id === 'cal_italy_holidays'));
      assert.ok(initialCals.some((c) => c.id === 'cal_sunday_maintenance'));

      // 3. Create custom calendar with Christmas blackout and evaluate schedule skipping it + honoring include_date
      const customCal = await calendarManager.createCalendar(tenantId, {
        name: 'Chiusura Dicembre Test',
        kind: 'holidays',
        timezone: 'Europe/Rome',
        rules: [
          { id: 'r_xmas', type: 'date', date: '2026-12-25', label: 'Natale' },
          {
            id: 'r_blackout',
            type: 'time_window',
            startTime: '08:00',
            endTime: '10:00',
            daysOfWeek: [6],
            label: 'Manutenzione Sabato',
          },
        ],
      });

      const evalResult = evaluateSchedule(
        '0 9 * * *',
        {
          mode: 'visual',
          timezone: 'Europe/Rome',
          frequency: 'daily',
          interval: 1,
          hour: 9,
          minute: 0,
          daysOfWeek: [1, 2, 3, 4, 5],
          dayOfMonth: 1,
          calendarIds: [customCal.id],
          exceptions: [
            {
              id: 'ex_extra',
              type: 'include_date',
              date: '2026-12-25',
              time: '14:30',
              reason: 'Chiusura fiscale extra',
            },
          ],
        },
        [customCal],
        { fromDate: new Date('2026-12-24T12:00:00Z'), count: 4 },
      );

      assert.equal(evalResult.valid, true);
      // 2026-12-25 09:00 skipped due to Natale; 2026-12-26 09:00 (Saturday) skipped due to Manutenzione Sabato
      assert.ok(evalResult.skippedRuns.some((s) => s.localLabel.includes('2026-12-25') && s.reason.includes('Natale')));
      assert.ok(
        evalResult.skippedRuns.some(
          (s) => s.localLabel.includes('2026-12-26') && s.reason.includes('Manutenzione Sabato'),
        ),
      );
      // Extra forced run on 2026-12-25 14:30 is present
      assert.ok(
        evalResult.upcomingRuns.some(
          (r) =>
            r.localLabel.includes('2026-12-25') && r.localLabel.includes('14:30') && r.source === 'extra_exception',
        ),
      );
      // Regular valid run on Sunday 2026-12-27 09:00 is present
      assert.ok(
        evalResult.upcomingRuns.some(
          (r) => r.localLabel.includes('2026-12-27') && r.localLabel.includes('09:00') && r.source === 'cron',
        ),
      );

      // 4. matchesJobScheduleAt reports skipped on Christmas 09:00 Europe/Rome (08:00 UTC)
      const blockedMatch = matchesJobScheduleAt(
        '0 9 * * *',
        {
          mode: 'visual',
          timezone: 'Europe/Rome',
          frequency: 'daily',
          interval: 1,
          hour: 9,
          minute: 0,
          daysOfWeek: [1, 2, 3, 4, 5],
          dayOfMonth: 1,
          calendarIds: [customCal.id],
          exceptions: [],
        },
        [customCal],
        new Date('2026-12-25T08:00:00Z'),
      );
      assert.equal(blockedMatch.shouldRun, false);
      assert.equal(blockedMatch.blocked, true);
      assert.ok(blockedMatch.blockReason && blockedMatch.blockReason.includes('Natale'));

      // 5. Link calendar to a created job and verify deleteCalendar auto-unlinks it cleanly
      const sources = await store.listSources(tenantId);
      const job = await jobManager.createJob(tenantId, {
        name: 'Job Visual Calendar Test',
        sourceId: sources[0].id,
        mode: 'incremental',
        cronExpression: '0 9 * * *',
        scheduleConfig: {
          mode: 'visual',
          timezone: 'Europe/Rome',
          frequency: 'daily',
          hour: 9,
          minute: 0,
          calendarIds: [customCal.id],
          exceptions: [],
        },
      });
      assert.deepEqual(job.scheduleConfig.calendarIds, [customCal.id]);

      const delRes = await calendarManager.deleteCalendar(tenantId, customCal.id);
      assert.equal(delRes.deleted, true);
      assert.equal(delRes.unlinkedJobs, 1);

      const reloadedJob = await jobManager.getJob(tenantId, job.id);
      assert.ok(reloadedJob);
      assert.deepEqual(reloadedJob.scheduleConfig.calendarIds, []);
    });
  });

  it('UTC cron determinism, EU date/timestamp validation (no Feb-31 rollover), CSV escaping, and Italian UTC UI formatting', async () => {
    const { matchesCron, computeNextRunAt } = await import('../server/cron.js');
    const { contractManager } = await import('../server/contracts.js');
    const { escapeCsvCell } = await import('../server/http/envelope.js');
    const { formatDateOnly, formatDateTime } = await import('../src/utils/dateFormat.js');

    // 1. Cron strictly evaluated in UTC regardless of host OS timezone
    const utcMoment = new Date('2026-12-18T09:30:00.000Z');
    assert.equal(matchesCron('30 9 * * *', utcMoment), true);
    assert.equal(matchesCron('30 1 * * *', utcMoment), false);
    const nextRun = computeNextRunAt('0 12 * * *', new Date('2026-12-18T11:15:00.000Z'));
    assert.equal(nextRun, '2026-12-18T12:00:00.000Z');

    // 2. Dynamic schema validation: EU dates, EU timestamps, cross-field rule & Feb-31 rejection
    const schema = {
      id: 'utc_audit_test',
      tenantId: 'default',
      name: 'UTC Audit Test',
      description: '',
      version: 1,
      isSystem: false,
      primaryKey: ['code'],
      driftPolicy: 'STRICT' as const,
      fields: [
        { name: 'code', label: 'Code', type: 'string' as const, required: true },
        { name: 'order_date', label: 'Order Date', type: 'date' as const, required: true },
        { name: 'event_ts', label: 'Event TS', type: 'timestamp' as const, required: true },
        { name: 'amount', label: 'Amount', type: 'decimal' as const, required: true },
        { name: 'tax', label: 'Tax', type: 'decimal' as const, required: true },
      ],
      crossFieldRules: [
        {
          id: 'r1',
          leftField: 'amount',
          operator: 'gte' as const,
          rightField: 'tax',
          message: 'amount must be >= tax',
        },
      ],
      qualityGate: { maxQuarantinePct: 100, minRows: 0, duplicateStrategy: 'last_wins' as const },
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    };

    const batch = contractManager.validateBatchAgainstContract(
      schema,
      [
        {
          rowIndex: 1,
          fields: {
            code: 'ORD-1',
            order_date: '18/12/2026',
            event_ts: '18/12/2026 14:30:00',
            amount: '-42,50',
            tax: '-50,00',
          },
        },
        {
          rowIndex: 2,
          fields: {
            code: 'ORD-2',
            order_date: '2026-12-18',
            event_ts: '2026-12-18 09:15:00',
            amount: '1.250,75',
            tax: '250,00',
          },
        },
        // Impossible calendar dates MUST NOT silently roll over to March
        {
          rowIndex: 3,
          fields: {
            code: 'ORD-BAD-1',
            order_date: '31/02/2026',
            event_ts: '2026-12-18T00:00:00Z',
            amount: '10',
            tax: '0',
          },
        },
        {
          rowIndex: 4,
          fields: {
            code: 'ORD-BAD-2',
            order_date: '2026-02-31',
            event_ts: '2026-12-18T00:00:00Z',
            amount: '10',
            tax: '0',
          },
        },
      ],
      [],
    );

    assert.equal(batch.validRecords.length, 2);
    assert.equal(batch.quarantineErrors.length, 2);
    assert.equal(batch.validRecords[0].data.order_date, '2026-12-18');
    assert.equal(batch.validRecords[0].data.event_ts, '2026-12-18T14:30:00.000Z');
    assert.equal(batch.validRecords[0].data.amount, -42.5);
    assert.equal(batch.validRecords[1].data.event_ts, '2026-12-18T09:15:00.000Z');
    assert.equal(batch.validRecords[1].data.amount, 1250.75);
    assert.deepEqual(
      batch.quarantineErrors.map((e) => e.rowIndex),
      [3, 4],
    );

    // 3. CSV escaping preserves negative numbers and neutralizes formula payloads (RFC-4180 quoted)
    assert.equal(escapeCsvCell(-42.5), '"-42.5"');
    assert.equal(escapeCsvCell('-1200.75'), '"-1200.75"');
    assert.equal(escapeCsvCell('=HYPERLINK("http://evil")'), '"\'=HYPERLINK(""http://evil"")"');
    assert.equal(escapeCsvCell('-SUM(A1:A2)'), '"\'-SUM(A1:A2)"');
    assert.equal(escapeCsvCell('+1+1'), '"\'+1+1"');
    assert.equal(escapeCsvCell('@SUM(1)'), '"\'@SUM(1)"');

    // 4. Italian UTC display + display-only timezone conversion + midnight-safe calendar dates
    assert.equal(formatDateTime('2026-12-18T14:30:00.000Z', 'it', 'UTC'), '18/12/2026, 14:30:00 UTC');
    const romeFormatted = formatDateTime('2026-12-18T14:30:00.000Z', 'it', 'Europe/Rome');
    assert.match(romeFormatted, /^18\/12\/2026, 15:30:00 /);
    // Pure calendar date stays 18/12/2026 even if display timezone is America/New_York
    assert.equal(formatDateOnly('2026-12-18', 'it', 'America/New_York'), '18/12/2026');

    // 5. RFC-4180 multiline quoted CSV records & legacy Windows-1252 Italian ERP encoding fallback
    const { parseCsvText, parseUniversalPayload } = await import('../server/parsers.js');
    const multilineCsv = [
      'codice;citta;note;importo',
      '"DIR-01";"Forlì";"Via Roma 10\n20121 Milano\nScala ""B""";"1.250,50"',
      '"DIR-02";"Città di Castello";"Consegna lunedì; ore 9-12";"89,90"',
    ].join('\r\n');
    const multiParsed = parseCsvText(multilineCsv, 'multiline.csv');
    assert.equal(multiParsed.errors.length, 0);
    assert.equal(multiParsed.records.length, 2);
    assert.equal(multiParsed.records[0].fields.citta, 'Forlì');
    assert.equal(multiParsed.records[0].fields.note, 'Via Roma 10\n20121 Milano\nScala "B"');

    const win1252Bytes = Buffer.from([
      ...Buffer.from('codice;citta;note\r\n', 'ascii'),
      ...Buffer.from('WIN-01;Forl', 'ascii'),
      0xec,
      ...Buffer.from(';Citt', 'ascii'),
      0xe0,
      ...Buffer.from(' perch', 'ascii'),
      0xe9,
      ...Buffer.from(' ', 'ascii'),
      0x80,
      ...Buffer.from(' ok\r\n', 'ascii'),
    ]);
    const winParsed = parseUniversalPayload(win1252Bytes, 'csv', 'legacy_win1252.csv');
    assert.equal(winParsed.errors.length, 0);
    assert.equal(winParsed.records.length, 1);
    assert.equal(winParsed.records[0].fields.citta, 'Forlì');
    assert.equal(winParsed.records[0].fields.note, 'Città perché € ok');

    // 6. Severe security & data-integrity hardening: IPv6-mapped SSRF, Zip-Bomb, Excel serials, EU thousands, SQL guard
    const { validateOutboundHttpUrl } = await import('../server/connectors.js');
    assert.equal(validateOutboundHttpUrl('http://[::ffff:169.254.169.254]/latest/meta-data/').ok, false);
    assert.equal(validateOutboundHttpUrl('http://[fe80::1]/').ok, false);
    assert.equal(validateOutboundHttpUrl('http://[fd00::1]/').ok, false);

    const { buildZipBuffer } = await import('../server/parsers.js');
    const bombBuf = buildZipBuffer([{ name: 'bomb.csv', content: Buffer.alloc(12 * 1024 * 1024, 'A') }]);
    const bombParsed = parseUniversalPayload(bombBuf, 'zip', 'bomb.zip');
    assert.equal(bombParsed.records.length, 0);
    assert.ok(bombParsed.errors.some((e) => e.errorCode === 'ZIP_BOMB_BLOCKED'));

    const excelBatch = contractManager.validateBatchAgainstContract(
      schema,
      [
        {
          rowIndex: 1,
          fields: {
            code: 'XLS-1',
            order_date: 46374,
            event_ts: 46374 + 14.5 / 24,
            amount: '€ 1.250',
            tax: '250',
          },
        },
        {
          rowIndex: 2,
          fields: {
            code: 'XLS-2',
            order_date: '18/12/2026',
            event_ts: '2026-12-18T14:30:00Z',
            amount: '1.250.000',
            tax: '100',
          },
        },
      ],
      [],
    );
    assert.equal(excelBatch.validRecords.length, 2);
    assert.equal(excelBatch.validRecords[0].data.order_date, '2026-12-18');
    assert.equal(excelBatch.validRecords[0].data.event_ts, '2026-12-18T14:30:00.000Z');
    assert.equal(excelBatch.validRecords[0].data.amount, 1250);
    assert.equal(excelBatch.validRecords[1].data.amount, 1250000);

    const { validateReadOnlySqlQuery } = await import('../server/adapters/sqlAdapter.js');
    assert.equal(validateReadOnlySqlQuery('SELECT * INTO stolen FROM users').ok, false);
    assert.equal(validateReadOnlySqlQuery('SELECT pg_sleep(10)').ok, false);
    assert.equal(validateReadOnlySqlQuery("SELECT pg_read_file('/etc/passwd')").ok, false);

    // 7. Mixed IT/EU vs US/UK vs Swiss numeric formats + trailing currency + quoted/space CSV delimiters
    const { applyTransform } = await import('../server/contracts.js');
    assert.equal(applyTransform('1,250.50', 'eu_decimal'), '1250.50');
    assert.equal(applyTransform('1.250,50 €', 'eu_decimal'), '1250.50');
    assert.equal(applyTransform('1.250,50 EUR', 'eu_decimal'), '1250.50');
    assert.equal(applyTransform('$1,250,000.75', 'eu_decimal'), '1250000.75');
    assert.equal(applyTransform("CHF 1'250'000.50", 'eu_decimal'), '1250000.50');
    assert.equal(applyTransform('1\u00a0250,50', 'eu_decimal'), '1250.50');

    const mixedNumSchema = {
      ...schema,
      fields: [
        { name: 'code', label: 'Code', type: 'string' as const, required: true },
        { name: 'amount', label: 'Amount', type: 'decimal' as const, required: true },
        { name: 'qty', label: 'Qty', type: 'integer' as const, required: true },
      ],
      crossFieldRules: [],
    };
    const mixedBatch = contractManager.validateBatchAgainstContract(
      mixedNumSchema,
      [
        { rowIndex: 1, fields: { code: 'IT1', amount: '1.250.000,75', qty: '1.250' } },
        { rowIndex: 2, fields: { code: 'IT2', amount: '1.250,50 €', qty: '1.250.000' } },
        { rowIndex: 3, fields: { code: 'IT3', amount: '1.250,50 EUR', qty: '10' } },
        { rowIndex: 4, fields: { code: 'US1', amount: '1,250,000.75', qty: '1,250' } },
        { rowIndex: 5, fields: { code: 'US2', amount: '$1,250.50', qty: '1,250,000' } },
        { rowIndex: 6, fields: { code: 'US3', amount: '1,250.50 USD', qty: '10' } },
        { rowIndex: 7, fields: { code: 'US4', amount: '-1,250.50', qty: '10' } },
        { rowIndex: 8, fields: { code: 'CH1', amount: "1'250.50", qty: '5' } },
        { rowIndex: 9, fields: { code: 'FR1', amount: '1 250,50', qty: '5' } },
      ],
      [],
    );
    assert.equal(mixedBatch.quarantineErrors.length, 0);
    assert.equal(mixedBatch.validRecords.length, 9);
    assert.equal(mixedBatch.validRecords[0].data.amount, 1250000.75);
    assert.equal(mixedBatch.validRecords[0].data.qty, 1250);
    assert.equal(mixedBatch.validRecords[1].data.amount, 1250.5);
    assert.equal(mixedBatch.validRecords[1].data.qty, 1250000);
    assert.equal(mixedBatch.validRecords[3].data.amount, 1250000.75);
    assert.equal(mixedBatch.validRecords[3].data.qty, 1250);
    assert.equal(mixedBatch.validRecords[4].data.amount, 1250.5);
    assert.equal(mixedBatch.validRecords[4].data.qty, 1250000);
    assert.equal(mixedBatch.validRecords[6].data.amount, -1250.5);
    assert.equal(mixedBatch.validRecords[7].data.amount, 1250.5);
    assert.equal(mixedBatch.validRecords[8].data.amount, 1250.5);

    // Space-delimited & quoted-header CSV auto-detection
    const spaceParsed = parseCsvText('id   amount     qty\nA1   1250.50    10\nA2   89.90      5\n', 'space.csv');
    assert.equal(spaceParsed.errors.length, 0);
    assert.equal(spaceParsed.records.length, 2);
    assert.equal(spaceParsed.records[0].fields.id, 'A1');
    assert.equal(spaceParsed.records[0].fields.amount, '1250.50');
    assert.equal(spaceParsed.records[0].fields.qty, '10');

    const quotedSemiParsed = parseCsvText(
      '"Nome, Cognome, Titolo";Importo;Data\n"Rossi, Mario";1.250,50;18/12/2026\n',
      'quoted.csv',
    );
    assert.equal(quotedSemiParsed.errors.length, 0);
    assert.equal(quotedSemiParsed.records.length, 1);
    assert.equal(quotedSemiParsed.records[0].fields.importo, '1.250,50');
    // Unstructured 1-column text with inconsistent word counts MUST NOT falsely split on space
    const singleColParsed = parseCsvText(
      'note\nciao mondo come va\nquesto e un testo molto lungo di prova\n',
      'one.csv',
    );
    assert.equal(singleColParsed.errors.length, 0);
    assert.equal(singleColParsed.records.length, 2);
    assert.equal(singleColParsed.records[0].fields.note, 'ciao mondo come va');
  });
});
