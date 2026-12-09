/**
 * SiftLake C4 Precision Architecture Diagram Generator (Bilingual EN + IT)
 *
 * Produces the flagship SiftLake System Architecture diagram following international
 * C4 & data platform visual standards (strict Data Plane vs Control & Governance Plane,
 * semantic shapes for External Actors / Object Storage / Relational Cylinders / Decision
 * Diamond, zero edge crossings, protocol-labeled connectors) in both English and Italian:
 *   - EN: siftlake-architecture-{dark,light}.svg + siftlake-architecture.excalidraw
 *   - IT: siftlake-architecture-it-{dark,light}.svg + siftlake-architecture-it.excalidraw
 *
 * Usage:
 *   npm run docs:diagrams
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs', 'assets', 'diagrams');

const PALETTES = {
  dark: {
    canvas: '#0b1016',
    dot: '#1c2736',
    planeBg: '#101720',
    planeBorder: '#243244',
    card: '#151e29',
    actorBg: '#111822',
    border: '#2c3c50',
    ink: '#f1f5f9',
    muted: '#94a3b8',
    dim: '#64748b',
    blue: '#3b82f6',
    blueFill: '#152548',
    blueStroke: '#3b82f6',
    cyan: '#38bdf8',
    cyanFill: '#0d2636',
    cyanStroke: '#0284c7',
    emerald: '#10b981',
    emeraldFill: '#0b2920',
    emeraldStroke: '#10b981',
    amber: '#f59e0b',
    amberFill: '#2a1d0a',
    amberStroke: '#f59e0b',
    violet: '#a78bfa',
    violetFill: '#1e1836',
    violetStroke: '#8b5cf6',
    rose: '#fb7185',
    arrow: '#64748b',
    arrowBlue: '#3b82f6',
    arrowEmerald: '#10b981',
    arrowAmber: '#f59e0b',
    arrowRose: '#f43f5e',
    labelBg: '#0b1016',
  },
  light: {
    canvas: '#f8fafc',
    dot: '#dbe3ee',
    planeBg: '#f1f5f9',
    planeBorder: '#cbd5e1',
    card: '#ffffff',
    actorBg: '#ffffff',
    border: '#cbd5e1',
    ink: '#0f172a',
    muted: '#475569',
    dim: '#64748b',
    blue: '#1d4ed8',
    blueFill: '#eff6ff',
    blueStroke: '#2563eb',
    cyan: '#0284c7',
    cyanFill: '#f0f9ff',
    cyanStroke: '#0284c7',
    emerald: '#059669',
    emeraldFill: '#ecfdf5',
    emeraldStroke: '#059669',
    amber: '#d97706',
    amberFill: '#fffbeb',
    amberStroke: '#d97706',
    violet: '#6d28d9',
    violetFill: '#f5f3ff',
    violetStroke: '#7c3aed',
    rose: '#e11d48',
    arrow: '#64748b',
    arrowBlue: '#1d4ed8',
    arrowEmerald: '#059669',
    arrowAmber: '#d97706',
    arrowRose: '#e11d48',
    labelBg: '#f8fafc',
  },
};

const COPY = {
  en: {
    aria: 'SiftLake System Architecture — C4 Data Plane and Control Plane',
    title: 'SiftLake — System Architecture (C4 Container & Data Flow)',
    subtitle: 'Strict separation of High-Throughput Data Plane vs Control, Governance & Observability Plane',
    legend: {
      actor: 'External Actor',
      compute: 'Compute',
      store: 'Data Store',
      gate: 'Gate',
      control: 'Control / Async',
    },
    planes: {
      data: 'DATA PLANE — INGESTION, IMMUTABLE BRONZE, CONTRACT ENGINE & REMEDIATION',
      control: 'CONTROL, GOVERNANCE & OBSERVABILITY PLANE',
    },
    nodes: {
      extSrc: {
        tag: 'EXTERNAL FEEDS',
        title: 'Upstream Sources',
        lines: ['SFTP · FTP/FTPS · S3', 'HTTP (ETag · mTLS)', 'PostgreSQL / MySQL', 'Webhook Push (HMAC)'],
      },
      extUsr: {
        tag: 'ACTORS & CLIENTS',
        title: 'Users & Consumers',
        lines: ['Data Stewards & Admins', 'OIDC SSO (PKCE/JWKS)', 'BI & Downstream Apps', 'Scoped X-API-Key'],
      },
      gate: {
        title: 'Lock & SHA-256 Gate',
        lines: ['Atomic source lease lock', 'Single-pass SHA-256 dedup', 'Duplicate -> SKIPPED'],
      },
      bronze: {
        tag: 'OBJECT STORE',
        title: 'Bronze Raw Archive',
        lines: ['RustFS / S3 immutable', 'raw/<src>/<date>/<run>', 'Bit-exact audit lineage'],
      },
      engine: {
        title: '3-Level Contract Engine',
        badge: 'CORE',
        lines: [
          '8 formats: CSV · XLSX · JSON/L',
          'XML · TXT · ZIP · PDF streaming',
          'L1 Field · L2 Drift · L3 Cross',
          '108k rows/sec · 43.9 MB heap',
        ],
      },
      qgate: { line1: 'Quality', line2: 'Gate' },
      silver: {
        tag: 'RELATIONAL DB',
        title: 'Silver Datasets',
        lines: ['PGlite PG 18.7 (dev)', 'PG 18 + RLS (prod)', 'Composite PK upsert'],
      },
      workers: {
        title: 'Polyglot Workers',
        badge: 'OPT',
        lines: ['go-collector + rust-engine', 'JSON Contract v1.1', 'NATS JetStream queue'],
      },
      audit: {
        tag: 'AUDIT DB',
        title: 'Runs & Audit Ledger',
        lines: ['collector_runs metrics', 'SHA-256 hash-chained', 'Tamper-evident trail'],
      },
      quarantine: {
        title: 'Quarantine & Replay',
        lines: ['Row-level isolation (PARTIAL)', 'Exact field & rule error codes', 'Inline JSON repair -> RESOLVED'],
      },
      kms: {
        title: 'Security, KMS & SSO',
        lines: [
          'AES-256-GCM key rotation',
          'Vault · AWS / GCP KMS',
          'X.509 mTLS · OIDC PKCE',
          'Encrypted backups UDCBK2',
        ],
      },
      obs: {
        title: 'Observability Stack',
        lines: ['Grafana Alloy & Loki', 'Prometheus /metrics', 'SHA-256 chain verifier', 'Docker · Helm · Zensical'],
      },
      console: {
        title: 'Operational Console',
        lines: [
          'React 19 + TypeScript (IT/EN)',
          '16-perm RBAC (DB triggers)',
          'Cron Scheduler & Job triggers',
          'Dynamic Schema Registry UI',
        ],
      },
      api: {
        title: 'REST API v1 & Alerts',
        lines: [
          'GET /api/v1/datasets/:id/records',
          'OpenAPI 3.1 + Scalar (/api/docs)',
          'Tiered API keys & CSV/JSON export',
          'HMAC-SHA256 webhooks + SSE',
        ],
      },
    },
    arrows: {
      ingest: { text: 'ingest', w: 46 },
      raw: { text: 'raw', w: 34 },
      stream: { text: 'stream', w: 44 },
      pass: { text: 'pass', w: 34 },
      invalid: { text: 'invalid', w: 58 },
      replay: { text: 'replay', w: 52 },
      offload: { text: 'offload', w: 56 },
      lineage: { text: 'lineage', w: 58 },
      failAlert: { text: 'fail -> alert', w: 78 },
      queryExport: { text: 'query / export', w: 86 },
      kms: { text: 'KMS / mTLS', w: 74 },
      verify: { text: 'verify / logs', w: 76 },
      govern: { text: 'repair / govern', w: 94 },
    },
  },
  it: {
    aria: 'SiftLake Architettura di Sistema — C4 Data Plane e Control Plane',
    title: 'SiftLake — Architettura di Sistema (C4 Container & Data Flow)',
    subtitle: 'Separazione netta tra Data Plane ad alto throughput e Control, Governance & Observability Plane',
    legend: {
      actor: 'Attore Esterno',
      compute: 'Compute',
      store: 'Data Store',
      gate: 'Gate',
      control: 'Controllo / Async',
    },
    planes: {
      data: 'DATA PLANE — INGESTION, BRONZE IMMUTABILE, MOTORE CONTRATTI & RIMEDIO',
      control: 'CONTROL, GOVERNANCE & OBSERVABILITY PLANE',
    },
    nodes: {
      extSrc: {
        tag: 'FEED ESTERNI',
        title: 'Sorgenti Upstream',
        lines: ['SFTP · FTP/FTPS · S3', 'HTTP (ETag · mTLS)', 'PostgreSQL / MySQL', 'Webhook Push (HMAC)'],
      },
      extUsr: {
        tag: 'ATTORI & CLIENT',
        title: 'Utenti & Consumer',
        lines: ['Data Steward & Admin', 'SSO OIDC (PKCE/JWKS)', 'BI & App Downstream', 'X-API-Key con scope'],
      },
      gate: {
        title: 'Gate Lock & SHA-256',
        lines: ['Lock atomico per sorgente', 'Dedup SHA-256 in streaming', 'Duplicato -> SKIPPED'],
      },
      bronze: {
        tag: 'OBJECT STORE',
        title: 'Archivio Raw Bronze',
        lines: ['RustFS / S3 immutabile', 'raw/<src>/<date>/<run>', 'Lineage audit bit-esatto'],
      },
      engine: {
        title: 'Motore Contratti 3-Livelli',
        badge: 'CORE',
        lines: [
          '8 formati: CSV · XLSX · JSON/L',
          'XML · TXT · ZIP · PDF streaming',
          'L1 Campi · L2 Drift · L3 Cross',
          '108k righe/sec · 43.9 MB heap',
        ],
      },
      qgate: { line1: 'Quality', line2: 'Gate' },
      silver: {
        tag: 'DB RELAZIONALE',
        title: 'Dataset Silver',
        lines: ['PGlite PG 18.7 (dev)', 'PG 18 + RLS (prod)', 'Upsert PK idempotente'],
      },
      workers: {
        title: 'Worker Poliglotti',
        badge: 'OPT',
        lines: ['go-collector + rust-engine', 'Contratto JSON v1.1', 'Coda NATS JetStream'],
      },
      audit: {
        tag: 'AUDIT DB',
        title: 'Registro Run & Audit',
        lines: ['Metriche collector_runs', 'Catena hash SHA-256', 'Traccia anti-manomissione'],
      },
      quarantine: {
        title: 'Quarantena & Replay',
        lines: ['Isolamento righe (PARTIAL)', 'Codici errore esatti per campo', 'Fix JSON inline -> RESOLVED'],
      },
      kms: {
        title: 'Sicurezza, KMS & SSO',
        lines: ['Rotazione chiavi AES-256', 'Vault · AWS / GCP KMS', 'X.509 mTLS · OIDC PKCE', 'Backup cifrati UDCBK2'],
      },
      obs: {
        title: 'Stack Osservabilità',
        lines: ['Grafana Alloy & Loki', 'Prometheus /metrics', 'Verifica catena SHA-256', 'Docker · Helm · Zensical'],
      },
      console: {
        title: 'Console Operativa',
        lines: [
          'React 19 + TypeScript (IT/EN)',
          'RBAC 16 permessi (trigger DB)',
          'Scheduler Cron & Trigger Job',
          'UI Schema Registry Dinamico',
        ],
      },
      api: {
        title: 'REST API v1 & Alerting',
        lines: [
          'GET /api/v1/datasets/:id/records',
          'OpenAPI 3.1 + Scalar (/api/docs)',
          'API Key a tier & export CSV/JSON',
          'Webhook HMAC-SHA256 + SSE',
        ],
      },
    },
    arrows: {
      ingest: { text: 'ingest', w: 46 },
      raw: { text: 'raw', w: 34 },
      stream: { text: 'stream', w: 44 },
      pass: { text: 'pass', w: 34 },
      invalid: { text: 'invalide', w: 58 },
      replay: { text: 'replay', w: 52 },
      offload: { text: 'offload', w: 56 },
      lineage: { text: 'lineage', w: 58 },
      failAlert: { text: 'fail -> alert', w: 78 },
      queryExport: { text: 'query / export', w: 86 },
      kms: { text: 'KMS / mTLS', w: 74 },
      verify: { text: 'verifica / log', w: 82 },
      govern: { text: 'rimedio / RBAC', w: 94 },
    },
  },
};

function esc(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const FONT_SANS = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const FONT_MONO = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

function toneColors(tone, p) {
  const map = {
    blue: { fill: p.blueFill, stroke: p.blueStroke, accent: p.blue },
    cyan: { fill: p.cyanFill, stroke: p.cyanStroke, accent: p.cyan },
    emerald: { fill: p.emeraldFill, stroke: p.emeraldStroke, accent: p.emerald },
    amber: { fill: p.amberFill, stroke: p.amberStroke, accent: p.amber },
    violet: { fill: p.violetFill, stroke: p.violetStroke, accent: p.violet },
    neutral: { fill: p.card, stroke: p.border, accent: p.muted },
  };
  return map[tone] ?? map.neutral;
}

function iconGlyph(type, x, y, color) {
  const paths = {
    globe: `<circle cx="8" cy="8" r="6.2" stroke="${color}" stroke-width="1.4"/><path d="M2.2 8h11.6M8 1.8c2 1.8 2 10.6 0 12.4M8 1.8c-2 1.8-2 10.6 0 12.4" stroke="${color}" stroke-width="1.2"/>`,
    users: `<circle cx="6.2" cy="5.5" r="2.4" stroke="${color}" stroke-width="1.4"/><path d="M1.8 13.5c.6-2.4 2.3-3.5 4.4-3.5s3.8 1.1 4.4 3.5" stroke="${color}" stroke-width="1.4" stroke-linecap="round"/><circle cx="11.5" cy="6.2" r="1.8" stroke="${color}" stroke-width="1.2"/><path d="M11.6 10.2c1.4.2 2.4 1.1 2.8 2.8" stroke="${color}" stroke-width="1.2" stroke-linecap="round"/>`,
    lock: `<rect x="3" y="7" width="10" height="7" rx="1.6" stroke="${color}" stroke-width="1.4"/><path d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7" stroke="${color}" stroke-width="1.4"/>`,
    engine: `<path d="M8 2.2L13.5 5.2L8 8.2L2.5 5.2Z" stroke="${color}" stroke-width="1.4" stroke-linejoin="round"/><path d="M2.5 8.5L8 11.5L13.5 8.5" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.5 11.4L8 14.2L13.5 11.4" stroke="${color}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" opacity="0.75"/>`,
    quarantine: `<path d="M8 2.2L14 13.2H2Z" stroke="${color}" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 6.4v3.2" stroke="${color}" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.4" r="0.8" fill="${color}"/>`,
    bolt: `<path d="M9.2 1.8L3.4 9h4.1l-.7 5.2L12.6 7H8.5z" stroke="${color}" stroke-width="1.4" stroke-linejoin="round"/>`,
    shield: `<path d="M8 1.8l5.2 2v4.1c0 3.3-2.2 5.5-5.2 6.5-3-1-5.2-3.2-5.2-6.5V3.8z" stroke="${color}" stroke-width="1.4" stroke-linejoin="round"/><path d="M5.6 8.2l1.6 1.6 3.2-3.4" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`,
    console: `<rect x="2" y="2.8" width="12" height="10.4" rx="1.8" stroke="${color}" stroke-width="1.4"/><path d="M2 5.6h12" stroke="${color}" stroke-width="1.2"/><path d="M5 8.4l1.6 1.4L5 11.2M8.2 11.2h2.8" stroke="${color}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`,
    api: `<path d="M5.2 5L2.2 8l3 3M10.8 5l3 3-3 3M8.9 3.6l-1.8 8.8" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`,
    pulse: `<path d="M1.8 8.5h3l1.7-4.5 2.4 7.6 1.8-4.2 1.2 1.1h2.3" stroke="${color}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  };
  return `<g transform="translate(${x}, ${y})">${paths[type] ?? ''}</g>`;
}

function planeBox(x, y, w, h, label, accent, p) {
  const badgeW = Math.max(120, label.length * 6.9 + 24);
  return `  <g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${p.planeBg}" stroke="${p.planeBorder}" stroke-width="1.25" stroke-dasharray="6 4" />
    <rect x="${x + 14}" y="${y - 10}" width="${badgeW}" height="20" rx="5" fill="${p.canvas}" stroke="${accent}" stroke-width="1.1" />
    <text x="${x + 26}" y="${y + 3.5}" font-family="${FONT_MONO}" font-size="10" font-weight="700" fill="${accent}" letter-spacing="0.05em">${esc(label)}</text>
  </g>`;
}

function actorCard(x, y, w, h, tag, title, lines, icon, p) {
  const textLines = lines
    .map(
      (ln, idx) =>
        `    <text x="${x + 14}" y="${y + 54 + idx * 16}" font-family="${FONT_MONO}" font-size="10.2" fill="${p.muted}">${esc(ln)}</text>`,
    )
    .join('\n');
  return `  <g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${p.actorBg}" stroke="${p.cyanStroke}" stroke-width="1.35" stroke-dasharray="5 3" />
    ${iconGlyph(icon, x + 13, y + 12, p.cyan)}
    <text x="${x + 34}" y="${y + 23}" font-family="${FONT_MONO}" font-size="9.2" font-weight="700" fill="${p.cyan}" letter-spacing="0.06em">${esc(tag)}</text>
    <text x="${x + 14}" y="${y + 38}" font-family="${FONT_SANS}" font-size="12.5" font-weight="700" fill="${p.ink}">${esc(title)}</text>
${textLines}
  </g>`;
}

function serviceCard(x, y, w, h, title, lines, tone, icon, p, opts = {}) {
  const c = toneColors(tone, p);
  const strokeW = opts.hero ? '2.1' : '1.4';
  const dash = opts.dashed ? ' stroke-dasharray="5 3"' : '';
  const heroOutline = opts.hero
    ? `    <rect x="${x - 4}" y="${y - 4}" width="${w + 8}" height="${h + 8}" rx="13" stroke="${c.accent}" stroke-width="1" opacity="0.32" />`
    : '';
  const tagBadge = opts.badge
    ? `    <rect x="${x + w - opts.badge.length * 6.2 - 18}" y="${y + 9}" width="${opts.badge.length * 6.2 + 10}" height="16" rx="4" fill="${p.canvas}" stroke="${c.stroke}" stroke-width="0.9" />
    <text x="${x + w - 13}" y="${y + 20}" text-anchor="end" font-family="${FONT_MONO}" font-size="8.8" font-weight="700" fill="${c.accent}">${esc(opts.badge)}</text>`
    : '';
  const textLines = lines
    .map(
      (ln, idx) =>
        `    <text x="${x + 15}" y="${y + 46 + idx * 17}" font-family="${FONT_MONO}" font-size="10.2" fill="${p.muted}">${esc(ln)}</text>`,
    )
    .join('\n');

  return `  <g>
${heroOutline}
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${c.fill}" stroke="${c.stroke}" stroke-width="${strokeW}"${dash} />
    <rect x="${x + 1}" y="${y + 1}" width="4" height="${h - 2}" rx="2" fill="${c.accent}" />
    ${iconGlyph(icon, x + 14, y + 11, c.accent)}
    <text x="${x + 35}" y="${y + 23.5}" font-family="${FONT_SANS}" font-size="12.2" font-weight="700" fill="${p.ink}">${esc(title)}</text>
${tagBadge}
${textLines}
  </g>`;
}

function cylinderNode(x, y, w, h, title, lines, tone, p, subTag = '') {
  const c = toneColors(tone, p);
  const ry = 11;
  const cx = x + w / 2;
  const topY = y + ry;
  const botY = y + h - ry;
  const textLines = lines
    .map(
      (ln, idx) =>
        `    <text x="${cx}" y="${y + 52 + idx * 16}" text-anchor="middle" font-family="${FONT_MONO}" font-size="10" fill="${p.muted}">${esc(ln)}</text>`,
    )
    .join('\n');
  const tagEl = subTag
    ? `    <text x="${cx}" y="${y + ry + 3}" text-anchor="middle" font-family="${FONT_MONO}" font-size="8.5" font-weight="700" fill="${c.accent}" letter-spacing="0.06em">${esc(subTag)}</text>`
    : '';

  return `  <g>
    <path d="M ${x} ${topY} L ${x} ${botY} A ${w / 2} ${ry} 0 0 0 ${x + w} ${botY} L ${x + w} ${topY} Z" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.5" />
    <ellipse cx="${cx}" cy="${topY}" rx="${w / 2}" ry="${ry}" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.5" />
${tagEl}
    <text x="${cx}" y="${y + 35}" text-anchor="middle" font-family="${FONT_SANS}" font-size="12" font-weight="700" fill="${p.ink}">${esc(title)}</text>
${textLines}
  </g>`;
}

function diamondNode(cx, cy, rx, ry, line1, line2, tone, p) {
  const c = toneColors(tone, p);
  const pts = `${cx},${cy - ry} ${cx + rx},${cy} ${cx},${cy + ry} ${cx - rx},${cy}`;
  return `  <g>
    <polygon points="${pts}" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.6" stroke-linejoin="round" />
    <text x="${cx}" y="${cy - 3}" text-anchor="middle" font-family="${FONT_SANS}" font-size="11.5" font-weight="700" fill="${p.ink}">${esc(line1)}</text>
    <text x="${cx}" y="${cy + 12}" text-anchor="middle" font-family="${FONT_MONO}" font-size="9.5" fill="${c.accent}">${esc(line2)}</text>
  </g>`;
}

function arrow(d, color, markerId, opts = {}) {
  const dash = opts.dashed ? ' stroke-dasharray="4.5 3.5"' : '';
  const lbl = opts.label
    ? `    <rect x="${opts.label.x - opts.label.w / 2}" y="${opts.label.y - 8.5}" width="${opts.label.w}" height="17" rx="4" fill="${opts.label.bg}" stroke="${color}" stroke-width="0.85" />
    <text x="${opts.label.x}" y="${opts.label.y + 3.2}" text-anchor="middle" font-family="${FONT_MONO}" font-size="9" font-weight="600" fill="${color}">${esc(opts.label.text)}</text>`
    : '';
  return `  <g>
    <path d="${d}" stroke="${color}" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"${dash} marker-end="url(#${markerId})" />
${lbl}
  </g>`;
}

function legendItem(x, y, shapeSvg, label, p) {
  return `  <g transform="translate(${x}, ${y})">
    ${shapeSvg}
    <text x="22" y="11" font-family="${FONT_MONO}" font-size="9.5" fill="${p.muted}">${esc(label)}</text>
  </g>`;
}

function renderArchitectureSvg(theme, locale) {
  const p = PALETTES[theme];
  const t = COPY[locale];
  const W = 1360;
  const H = 688;

  const legend = [
    legendItem(
      820,
      26,
      `<rect x="0" y="1" width="16" height="12" rx="3" fill="${p.actorBg}" stroke="${p.cyanStroke}" stroke-width="1.2" stroke-dasharray="3 2" />`,
      t.legend.actor,
      p,
    ),
    legendItem(
      948,
      26,
      `<rect x="0" y="1" width="16" height="12" rx="3" fill="${p.blueFill}" stroke="${p.blueStroke}" stroke-width="1.4" />`,
      t.legend.compute,
      p,
    ),
    legendItem(
      1034,
      26,
      `<path d="M1 4v7c0 1.4 3.1 2.4 7 2.4s7-1 7-2.4V4" fill="${p.emeraldFill}" stroke="${p.emeraldStroke}" stroke-width="1.2"/><ellipse cx="8" cy="4" rx="7" ry="2.2" fill="${p.emeraldFill}" stroke="${p.emeraldStroke}" stroke-width="1.2"/>`,
      t.legend.store,
      p,
    ),
    legendItem(
      1132,
      26,
      `<polygon points="8,0 16,7 8,14 0,7" fill="${p.emeraldFill}" stroke="${p.emeraldStroke}" stroke-width="1.2" />`,
      t.legend.gate,
      p,
    ),
    legendItem(
      1198,
      26,
      `<line x1="0" y1="7" x2="16" y2="7" stroke="${p.arrow}" stroke-width="1.4" stroke-dasharray="3 2" />`,
      t.legend.control,
      p,
    ),
  ].join('\n');

  const n = t.nodes;
  const a = t.arrows;

  const body = [
    planeBox(248, 92, 1084, 344, t.planes.data, p.blue, p),
    planeBox(248, 474, 1084, 184, t.planes.control, p.violet, p),

    actorCard(28, 124, 188, 122, n.extSrc.tag, n.extSrc.title, n.extSrc.lines, 'globe', p),
    actorCard(28, 504, 188, 124, n.extUsr.tag, n.extUsr.title, n.extUsr.lines, 'users', p),

    serviceCard(272, 132, 212, 100, n.gate.title, n.gate.lines, 'cyan', 'lock', p),
    cylinderNode(522, 128, 194, 108, n.bronze.title, n.bronze.lines, 'cyan', p, n.bronze.tag),
    serviceCard(758, 122, 258, 120, n.engine.title, n.engine.lines, 'blue', 'engine', p, {
      hero: true,
      badge: n.engine.badge,
    }),
    diamondNode(1092, 182, 50, 46, n.qgate.line1, n.qgate.line2, 'emerald', p),
    cylinderNode(1178, 128, 138, 108, n.silver.title, n.silver.lines, 'emerald', p, n.silver.tag),

    serviceCard(272, 316, 212, 98, n.workers.title, n.workers.lines, 'neutral', 'bolt', p, {
      dashed: true,
      badge: n.workers.badge,
    }),
    cylinderNode(522, 312, 194, 104, n.audit.title, n.audit.lines, 'neutral', p, n.audit.tag),
    serviceCard(758, 316, 258, 98, n.quarantine.title, n.quarantine.lines, 'amber', 'quarantine', p),

    serviceCard(272, 506, 212, 120, n.kms.title, n.kms.lines, 'neutral', 'shield', p),
    serviceCard(522, 506, 194, 120, n.obs.title, n.obs.lines, 'neutral', 'pulse', p),
    serviceCard(758, 506, 258, 120, n.console.title, n.console.lines, 'blue', 'console', p),
    serviceCard(1040, 506, 276, 120, n.api.title, n.api.lines, 'violet', 'api', p),

    arrow('M 216 182 L 270 182', p.arrowBlue, 'arr-blue', {
      label: { x: 243, y: 166, w: a.ingest.w, text: a.ingest.text, bg: p.labelBg },
    }),
    arrow('M 484 182 L 520 182', p.arrowBlue, 'arr-blue', {
      label: { x: 502, y: 166, w: a.raw.w, text: a.raw.text, bg: p.labelBg },
    }),
    arrow('M 716 182 L 756 182', p.arrowBlue, 'arr-blue', {
      label: { x: 736, y: 166, w: a.stream.w, text: a.stream.text, bg: p.labelBg },
    }),
    arrow('M 1016 182 L 1040 182', p.arrowEmerald, 'arr-emerald'),
    arrow('M 1142 182 L 1176 182', p.arrowEmerald, 'arr-emerald', {
      label: { x: 1159, y: 166, w: a.pass.w, text: a.pass.text, bg: p.labelBg },
    }),

    arrow('M 946 242 L 946 314', p.arrowAmber, 'arr-amber', {
      label: { x: 946, y: 278, w: a.invalid.w, text: a.invalid.text, bg: p.labelBg },
    }),
    arrow('M 828 316 L 828 244', p.arrowAmber, 'arr-amber', {
      dashed: true,
      label: { x: 828, y: 278, w: a.replay.w, text: a.replay.text, bg: p.labelBg },
    }),

    arrow('M 378 316 L 378 234', p.arrow, 'arr-default', {
      dashed: true,
      label: { x: 378, y: 278, w: a.offload.w, text: a.offload.text, bg: p.labelBg },
    }),
    arrow('M 619 236 L 619 310', p.arrow, 'arr-default', {
      label: { x: 619, y: 278, w: a.lineage.w, text: a.lineage.text, bg: p.labelBg },
    }),
    arrow('M 758 214 L 736 214 L 736 364 L 718 364', p.arrow, 'arr-default'),

    arrow('M 1092 228 L 1092 504', p.arrowRose, 'arr-rose', {
      dashed: true,
      label: { x: 1092, y: 364, w: a.failAlert.w, text: a.failAlert.text, bg: p.labelBg },
    }),
    arrow('M 1247 236 L 1247 504', p.arrowEmerald, 'arr-emerald', {
      label: { x: 1247, y: 364, w: a.queryExport.w, text: a.queryExport.text, bg: p.labelBg },
    }),

    arrow('M 378 506 L 378 416', p.arrow, 'arr-default', {
      dashed: true,
      label: { x: 378, y: 455, w: a.kms.w, text: a.kms.text, bg: p.labelBg },
    }),
    arrow('M 619 506 L 619 418', p.arrow, 'arr-default', {
      dashed: true,
      label: { x: 619, y: 455, w: a.verify.w, text: a.verify.text, bg: p.labelBg },
    }),
    arrow('M 887 506 L 887 416', p.arrowBlue, 'arr-blue', {
      dashed: true,
      label: { x: 887, y: 455, w: a.govern.w, text: a.govern.text, bg: p.labelBg },
    }),

    arrow('M 216 566 L 246 566', p.arrowBlue, 'arr-blue'),
  ].join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" fill="none" role="img" aria-label="${esc(t.aria)}">
  <defs>
    <pattern id="grid-dots" width="24" height="24" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1" fill="${p.dot}" />
    </pattern>
    <marker id="arr-default" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="${p.arrow}" />
    </marker>
    <marker id="arr-blue" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="${p.arrowBlue}" />
    </marker>
    <marker id="arr-emerald" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="${p.arrowEmerald}" />
    </marker>
    <marker id="arr-amber" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="${p.arrowAmber}" />
    </marker>
    <marker id="arr-rose" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
      <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="${p.arrowRose}" />
    </marker>
  </defs>

  <rect width="${W}" height="${H}" rx="14" fill="${p.canvas}" />
  <rect width="${W}" height="${H}" rx="14" fill="url(#grid-dots)" opacity="0.65" />
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="13.25" stroke="${p.border}" stroke-width="1.25" />

  <!-- Diagram Header -->
  <g transform="translate(28, 20)">
    <rect x="0" y="2" width="4" height="30" rx="2" fill="${p.blue}" />
    <text x="14" y="16" font-family="${FONT_SANS}" font-size="16" font-weight="700" fill="${p.ink}" letter-spacing="-0.02em">${esc(t.title)}</text>
    <text x="14" y="34" font-family="${FONT_MONO}" font-size="10.5" fill="${p.muted}">${esc(t.subtitle)}</text>
  </g>

  <!-- Semantic Legend -->
${legend}

${body}
</svg>
`;
}

function makeExcalidrawArchitecture(locale) {
  const n = COPY[locale].nodes;
  let seed = locale === 'en' ? 2001 : 5001;
  const elements = [];
  const nextSeed = () => (seed += 137);

  const boxes = [
    {
      id: 'ext_src',
      x: 28,
      y: 124,
      w: 188,
      h: 122,
      stroke: '#0284c7',
      fill: '#f0f9ff',
      dashed: true,
      text: `${n.extSrc.tag}\n${n.extSrc.title}\n${n.extSrc.lines.slice(0, 2).join('\n')}`,
    },
    {
      id: 'ext_usr',
      x: 28,
      y: 504,
      w: 188,
      h: 124,
      stroke: '#0284c7',
      fill: '#f0f9ff',
      dashed: true,
      text: `${n.extUsr.tag}\n${n.extUsr.title}\n${n.extUsr.lines.slice(0, 2).join('\n')}`,
    },
    {
      id: 'gate',
      x: 272,
      y: 132,
      w: 212,
      h: 100,
      stroke: '#0284c7',
      fill: '#f0f9ff',
      text: `${n.gate.title}\n${n.gate.lines.slice(0, 2).join('\n')}`,
    },
    {
      id: 'bronze',
      x: 522,
      y: 128,
      w: 194,
      h: 108,
      stroke: '#0284c7',
      fill: '#f0f9ff',
      text: `${n.bronze.title}\n${n.bronze.lines.slice(0, 2).join('\n')}`,
    },
    {
      id: 'engine',
      x: 758,
      y: 122,
      w: 258,
      h: 120,
      stroke: '#1d4ed8',
      fill: '#eff6ff',
      text: `${n.engine.title}\n${n.engine.lines[2]}\n${n.engine.lines[3]}`,
    },
    {
      id: 'qgate',
      x: 1044,
      y: 140,
      w: 96,
      h: 84,
      stroke: '#059669',
      fill: '#ecfdf5',
      text: `${n.qgate.line1} ${n.qgate.line2}\nmaxQ% · minRows`,
    },
    {
      id: 'silver',
      x: 1178,
      y: 128,
      w: 138,
      h: 108,
      stroke: '#059669',
      fill: '#ecfdf5',
      text: `${n.silver.title}\n${n.silver.lines.join('\n')}`,
    },
    {
      id: 'workers',
      x: 272,
      y: 316,
      w: 212,
      h: 98,
      stroke: '#64748b',
      fill: '#f8fafc',
      dashed: true,
      text: `${n.workers.title}\n${n.workers.lines.slice(0, 2).join('\n')}`,
    },
    {
      id: 'audit',
      x: 522,
      y: 312,
      w: 194,
      h: 104,
      stroke: '#64748b',
      fill: '#f8fafc',
      text: `${n.audit.title}\n${n.audit.lines.slice(0, 2).join('\n')}`,
    },
    {
      id: 'quarantine',
      x: 758,
      y: 316,
      w: 258,
      h: 98,
      stroke: '#d97706',
      fill: '#fffbeb',
      text: `${n.quarantine.title}\n${n.quarantine.lines[0]}\n${n.quarantine.lines[2]}`,
    },
    {
      id: 'kms',
      x: 272,
      y: 506,
      w: 212,
      h: 120,
      stroke: '#64748b',
      fill: '#f8fafc',
      text: `${n.kms.title}\n${n.kms.lines.slice(0, 2).join('\n')}`,
    },
    {
      id: 'obs',
      x: 522,
      y: 506,
      w: 194,
      h: 120,
      stroke: '#64748b',
      fill: '#f8fafc',
      text: `${n.obs.title}\n${n.obs.lines.slice(0, 2).join('\n')}`,
    },
    {
      id: 'console',
      x: 758,
      y: 506,
      w: 258,
      h: 120,
      stroke: '#1d4ed8',
      fill: '#eff6ff',
      text: `${n.console.title}\n${n.console.lines.slice(0, 2).join('\n')}`,
    },
    {
      id: 'api',
      x: 1040,
      y: 506,
      w: 276,
      h: 120,
      stroke: '#7c3aed',
      fill: '#f5f3ff',
      text: `${n.api.title}\n${n.api.lines.slice(0, 2).join('\n')}`,
    },
  ];

  const arrows = [
    { id: '1', x: 216, y: 182, dx: 54, dy: 0, color: '#1d4ed8' },
    { id: '2', x: 484, y: 182, dx: 36, dy: 0, color: '#1d4ed8' },
    { id: '3', x: 716, y: 182, dx: 40, dy: 0, color: '#1d4ed8' },
    { id: '4', x: 1016, y: 182, dx: 26, dy: 0, color: '#059669' },
    { id: '5', x: 1140, y: 182, dx: 36, dy: 0, color: '#059669' },
    { id: '6', x: 946, y: 242, dx: 0, dy: 72, color: '#d97706' },
    { id: '7', x: 828, y: 316, dx: 0, dy: -72, color: '#d97706', dashed: true },
    { id: '8', x: 378, y: 316, dx: 0, dy: -82, color: '#64748b', dashed: true },
    { id: '9', x: 619, y: 236, dx: 0, dy: 74, color: '#64748b' },
    { id: '10', x: 1092, y: 224, dx: 0, dy: 280, color: '#e11d48', dashed: true },
    { id: '11', x: 1247, y: 236, dx: 0, dy: 268, color: '#059669' },
    { id: '12', x: 378, y: 506, dx: 0, dy: -90, color: '#64748b', dashed: true },
    { id: '13', x: 619, y: 506, dx: 0, dy: -88, color: '#64748b', dashed: true },
    { id: '14', x: 887, y: 506, dx: 0, dy: -90, color: '#1d4ed8', dashed: true },
  ];

  for (const b of boxes) {
    const id = `rect_${b.id}`;
    const textId = `text_${b.id}`;
    elements.push({
      id,
      type: 'rectangle',
      x: b.x,
      y: b.y,
      width: b.w,
      height: b.h,
      angle: 0,
      strokeColor: b.stroke,
      backgroundColor: b.fill,
      fillStyle: 'solid',
      strokeWidth: 1.5,
      strokeStyle: b.dashed ? 'dashed' : 'solid',
      roughness: 0,
      opacity: 100,
      groupIds: [],
      frameId: null,
      roundness: { type: 3 },
      seed: nextSeed(),
      version: 1,
      versionNonce: nextSeed(),
      isDeleted: false,
      boundElements: [{ type: 'text', id: textId }],
      updated: 1733090000000,
      link: null,
      locked: false,
    });
    elements.push({
      id: textId,
      type: 'text',
      x: b.x + 12,
      y: b.y + 10,
      width: b.w - 24,
      height: b.h - 20,
      angle: 0,
      strokeColor: '#0f172a',
      backgroundColor: 'transparent',
      fillStyle: 'solid',
      strokeWidth: 1,
      strokeStyle: 'solid',
      roughness: 0,
      opacity: 100,
      groupIds: [],
      frameId: null,
      roundness: null,
      seed: nextSeed(),
      version: 1,
      versionNonce: nextSeed(),
      isDeleted: false,
      boundElements: null,
      updated: 1733090000000,
      link: null,
      locked: false,
      text: b.text,
      fontSize: 12,
      fontFamily: 2,
      textAlign: 'left',
      verticalAlign: 'top',
      containerId: id,
      originalText: b.text,
      lineHeight: 1.3,
    });
  }

  for (const a of arrows) {
    elements.push({
      id: `arrow_${a.id}`,
      type: 'arrow',
      x: a.x,
      y: a.y,
      width: Math.abs(a.dx),
      height: Math.abs(a.dy),
      angle: 0,
      strokeColor: a.color,
      backgroundColor: 'transparent',
      fillStyle: 'solid',
      strokeWidth: 1.8,
      strokeStyle: a.dashed ? 'dashed' : 'solid',
      roughness: 0,
      opacity: 100,
      groupIds: [],
      frameId: null,
      roundness: { type: 2 },
      seed: nextSeed(),
      version: 1,
      versionNonce: nextSeed(),
      isDeleted: false,
      boundElements: null,
      updated: 1733090000000,
      link: null,
      locked: false,
      points: [
        [0, 0],
        [a.dx, a.dy],
      ],
      lastCommittedPoint: null,
      startBinding: null,
      endBinding: null,
      startArrowhead: null,
      endArrowhead: 'arrow',
    });
  }

  return JSON.stringify(
    {
      type: 'excalidraw',
      version: 2,
      source: 'https://github.com/salvo8519/siftlake',
      elements,
      appState: { gridSize: 20, viewBackgroundColor: '#ffffff' },
      files: {},
    },
    null,
    2,
  );
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const locale of ['en', 'it']) {
  const suffix = locale === 'en' ? '' : '-it';
  fs.writeFileSync(
    path.join(OUT_DIR, `siftlake-architecture${suffix}-dark.svg`),
    renderArchitectureSvg('dark', locale),
    'utf8',
  );
  fs.writeFileSync(
    path.join(OUT_DIR, `siftlake-architecture${suffix}-light.svg`),
    renderArchitectureSvg('light', locale),
    'utf8',
  );
  fs.writeFileSync(
    path.join(OUT_DIR, `siftlake-architecture${suffix}.excalidraw`),
    makeExcalidrawArchitecture(locale) + '\n',
    'utf8',
  );
}

console.log(
  '[diagrams] Generated bilingual EN + IT C4 SiftLake Architecture SVGs (dark/light) + Excalidraw in docs/assets/diagrams/',
);
