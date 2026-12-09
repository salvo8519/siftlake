import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const versionPath = path.join(rootDir, 'version.json');
const pkgPath = path.join(rootDir, 'package.json');

const arg = process.argv[2]?.trim();
if (!arg) {
  console.error('Usage: npm run version:bump -- <patch|minor|major|x.y.z>');
  process.exit(1);
}

const versionData = JSON.parse(fs.readFileSync(versionPath, 'utf8'));
const pkgData = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const current = String(versionData.version || '0.0.0');
const match = current.match(/^(\d+)\.(\d+)\.(\d+)$/);

if (!match) {
  console.error(`Invalid current version in version.json: "${current}"`);
  process.exit(1);
}

const [, major, minor, patch] = match.map(Number);
let nextVersion;

if (arg === 'patch') {
  nextVersion = `${major}.${minor}.${patch + 1}`;
} else if (arg === 'minor') {
  nextVersion = `${major}.${minor + 1}.0`;
} else if (arg === 'major') {
  nextVersion = `${major + 1}.0.0`;
} else if (/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(arg)) {
  nextVersion = arg;
} else {
  console.error(`Invalid bump argument "${arg}". Expected patch, minor, major, or semver (e.g. 4.1.0).`);
  process.exit(1);
}

versionData.version = nextVersion;
pkgData.version = nextVersion;

fs.writeFileSync(versionPath, `${JSON.stringify(versionData, null, 2)}\n`, 'utf8');
fs.writeFileSync(pkgPath, `${JSON.stringify(pkgData, null, 2)}\n`, 'utf8');

console.log(`Version bumped: v${current} -> v${nextVersion} (synced version.json & package.json)`);
