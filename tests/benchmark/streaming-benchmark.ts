/**
 * Reproducible Streaming Performance Benchmark (Milestone 6)
 * Generates synthetic 100k - 1M rows in constant-RAM streaming chunks and measures:
 * - Total rows processed (valid + quarantined)
 * - Throughput (rows/sec)
 * - Peak RSS (MB) and Heap Used (MB)
 * - Batch validation p50 & p95 latency (ms)
 *
 * Usage:
 *   npx tsx tests/benchmark/streaming-benchmark.ts --rows 100000 --chunk 2000
 *   npx tsx tests/benchmark/streaming-benchmark.ts --rows 1000000 --chunk 5000
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { ContractSchemaManager, DatasetSchemaRecord, ColumnMappingRule } from '../../server/contracts.js';

function parseArg(flag: string, fallback: number): number {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) {
    const n = Number(process.argv[idx + 1]);
    if (Number.isFinite(n) && n > 0) return Math.floor(n);
  }
  return fallback;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function main() {
  const totalRows = parseArg('--rows', 100_000);
  const chunkSize = parseArg('--chunk', 2_000);

  // Isolate temp SQLite DB so benchmark never pollutes workspace DB
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'udc-bench-'));
  process.env.CONSOLE_SQLITE_PATH = path.join(tmpDir, 'bench.db');

  try {
    const mgr = new ContractSchemaManager();
    const schema: DatasetSchemaRecord = {
      id: 'bench_orders',
      tenantId: 'default',
      name: 'Benchmark Orders',
      description: 'Streaming benchmark contract',
      version: 1,
      primaryKey: ['order_id'],
      driftPolicy: 'IGNORE_EXTRA',
      qualityGate: { maxQuarantinePct: 50, minRows: 1, duplicateStrategy: 'last_wins' },
      isSystem: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      fields: [
        { name: 'order_id', type: 'string', required: true },
        { name: 'customer_code', type: 'string', required: true },
        { name: 'amount_eur', type: 'decimal', required: true, min: 0 },
        { name: 'order_date', type: 'date', required: true },
        { name: 'status', type: 'string', required: true, enumValues: ['NEW', 'PAID', 'SHIPPED'] },
      ],
      crossFieldRules: [],
    };

    const mappings: ColumnMappingRule[] = [
      { sourceColumn: 'Codice Ordine', targetField: 'order_id', transform: 'trim' },
      { sourceColumn: 'Cliente', targetField: 'customer_code', transform: 'uppercase' },
      { sourceColumn: 'Importo', targetField: 'amount_eur', transform: 'eu_decimal' },
      { sourceColumn: 'Data', targetField: 'order_date', transform: 'eu_date' },
      { sourceColumn: 'Stato', targetField: 'status', transform: 'uppercase' },
    ];

    const chunkLatenciesMs: number[] = [];
    let validTotal = 0;
    let quarantinedTotal = 0;
    let peakRssBytes = process.memoryUsage().rss;
    let peakHeapBytes = process.memoryUsage().heapUsed;

    const startAll = performance.now();
    const statuses = ['NEW', 'PAID', 'SHIPPED'];

    for (let offset = 0; offset < totalRows; offset += chunkSize) {
      const size = Math.min(chunkSize, totalRows - offset);
      const batch: Array<{ rowIndex: number; fields: Record<string, unknown> }> = new Array(size);

      for (let i = 0; i < size; i++) {
        const rowNum = offset + i + 1;
        // Inject 1% intentional invalid rows to exercise quarantine path too
        const isBad = rowNum % 100 === 0;
        batch[i] = {
          rowIndex: rowNum,
          fields: {
            'Codice Ordine': `ORD-${rowNum}`,
            Cliente: `cust_${rowNum % 5000}`,
            Importo: isBad ? '-15,00' : `${(rowNum % 900) + 10},50`,
            Data: '15/06/2026',
            Stato: statuses[rowNum % 3],
          },
        };
      }

      const t0 = performance.now();
      const result = mgr.validateBatchAgainstContract(schema, batch, mappings);
      chunkLatenciesMs.push(performance.now() - t0);

      validTotal += result.validRecords.length;
      quarantinedTotal += result.quarantineErrors.length;

      const mem = process.memoryUsage();
      if (mem.rss > peakRssBytes) peakRssBytes = mem.rss;
      if (mem.heapUsed > peakHeapBytes) peakHeapBytes = mem.heapUsed;
    }

    const totalMs = performance.now() - startAll;
    chunkLatenciesMs.sort((a, b) => a - b);

    const report = {
      benchmark: 'universal-data-collector-v3-streaming',
      totalRows,
      chunkSize,
      chunksProcessed: chunkLatenciesMs.length,
      validRows: validTotal,
      quarantinedRows: quarantinedTotal,
      durationMs: Number(totalMs.toFixed(2)),
      throughputRowsPerSec: Math.round((totalRows / totalMs) * 1000),
      chunkLatencyP50Ms: Number(percentile(chunkLatenciesMs, 50).toFixed(2)),
      chunkLatencyP95Ms: Number(percentile(chunkLatenciesMs, 95).toFixed(2)),
      peakRssMb: Number((peakRssBytes / (1024 * 1024)).toFixed(1)),
      peakHeapUsedMb: Number((peakHeapBytes / (1024 * 1024)).toFixed(1)),
    };

    console.log(JSON.stringify(report, null, 2));

    if (validTotal + quarantinedTotal !== totalRows) {
      throw new Error(`Row count mismatch: ${validTotal + quarantinedTotal} != ${totalRows}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
