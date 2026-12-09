#!/usr/bin/env node
/**
 * Keeps the AGENTS.md rule true: React views, sub-components and their hooks
 * under src/components stay at or below MAX_LINES. Fails with the list of
 * offending files, so the rule cannot drift from the code again.
 *
 * Usage: node scripts/check-component-size.mjs [--max=500]
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SCAN_DIR = path.join(ROOT, 'src', 'components');
const maxArg = process.argv.find((a) => a.startsWith('--max='));
const MAX_LINES = maxArg ? Number(maxArg.slice('--max='.length)) : 500;

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return /\.(tsx|ts)$/.test(entry.name) ? [full] : [];
  });
}

const offenders = walk(SCAN_DIR)
  .map((file) => ({ file: path.relative(ROOT, file), lines: fs.readFileSync(file, 'utf8').split('\n').length }))
  .filter((f) => f.lines > MAX_LINES)
  .sort((a, b) => b.lines - a.lines);

if (offenders.length > 0) {
  console.error(`[check:size] ${offenders.length} file(s) in src/components exceed ${MAX_LINES} lines:`);
  for (const o of offenders) console.error(`  ${o.lines}  ${o.file}`);
  console.error('Split them into a hook and sub-components (see AGENTS.md, Modularity & Maintainability Limits).');
  process.exit(1);
}
console.log(`[check:size] All files in src/components are within ${MAX_LINES} lines.`);
