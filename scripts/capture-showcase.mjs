/**
 * SiftLake Automated Visual Showcase & Live Job Demo Capture (Bilingual EN + IT)
 *
 * Uses Chromium headless shell over Chrome DevTools Protocol (Node 22 native
 * WebSocket + fetch — zero extra npm packages) and FFmpeg to capture:
 *   - 13 Retina Dark-Mode screenshots in English (docs/assets/screenshots/)
 *   - 13 Retina Dark-Mode screenshots in Italian (docs/assets/screenshots/it/)
 *   - Live end-to-end Job Execution simulation in EN and IT:
 *       docs/assets/demo/siftlake-job-demo.{mp4,gif}
 *       docs/assets/demo/siftlake-job-demo-it.{mp4,gif}
 *
 * Usage:
 *   npm run docs:media                  # captures both EN and IT
 *   node scripts/capture-showcase.mjs --lang=it
 *   node scripts/capture-showcase.mjs --lang=en
 */

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const BASE_URL = process.env.SHOWCASE_BASE_URL || 'http://127.0.0.1:3000';
const CHROME_BIN = process.env.CHROME_BIN || '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';
const FFMPEG_BIN = process.env.FFMPEG_BIN || 'ffmpeg';

const DEMO_DIR = path.join(ROOT, 'docs', 'assets', 'demo');

const langArg = process.argv.find((a) => a.startsWith('--lang='))?.split('=')[1] || 'all';
const TARGET_LOCALES = langArg === 'en' ? ['en'] : langArg === 'it' ? ['it'] : ['en', 'it'];

const LOCALE_CONFIG = {
  en: {
    shotsDir: path.join(ROOT, 'docs', 'assets', 'screenshots'),
    mp4Name: 'siftlake-job-demo.mp4',
    gifName: 'siftlake-job-demo.gif',
    verifySourceLabel: 'Sources',
    switchBtnRegex: '^\\s*English\\s*$',
    kmsTabRegex: 'Keys\\s*&\\s*KMS',
    verifyChainRegex: 'Verify Hash Chain',
    runBtnRegex: 'run',
    sections: [
      { nav: 'Dashboard', testId: 'nav-item-dashboard', file: '00-dashboard-hero.png' },
      { nav: 'Sources', testId: 'nav-item-sources', file: '01-sources.png' },
      { nav: 'Jobs', testId: 'nav-item-jobs', file: '02-jobs.png' },
      { nav: 'Scheduler', testId: 'nav-item-scheduler', file: '03-scheduler.png' },
      { nav: 'Executions', testId: 'nav-item-executions', file: '04-executions.png' },
      { nav: 'Schemas', testId: 'nav-item-schemas', file: '05-schemas.png' },
      { nav: 'Datasets', testId: 'nav-item-datasets', file: '06-datasets.png' },
      { nav: 'Quarantine', testId: 'nav-item-quarantine', file: '07-quarantine.png' },
      { nav: 'Connections', testId: 'nav-item-connections', file: '08-connections.png' },
      { nav: 'API', testId: 'nav-item-api', file: '09-api-management.png' },
      { nav: 'Roles', testId: 'nav-item-roles', file: '10-rbac-matrix.png' },
      { nav: 'Keys & KMS', testId: 'nav-item-security_kms', file: '11-enterprise-security.png' },
      { nav: 'Audit Log', testId: 'nav-item-audit', file: '12-audit-log.png' },
    ],
    demoNav: {
      jobs: 'Jobs',
      executions: 'Executions',
      datasets: 'Datasets',
      quarantine: 'Quarantine',
      dashboard: 'Dashboard',
    },
    hud: {
      init: 'SiftLake Live Simulation',
      s1Start: '1/5 · Extraction Jobs — Triggering live ingestion job',
      s1Run: '1/5 · Executing Job — Parsing, SHA-256 Gate & Contract Validation',
      s2: '2/5 · Executions Ledger — Immutable run history & RustFS raw archive',
      s3: '3/5 · Validated Datasets — Contract-compliant Silver records',
      s4: '4/5 · Quarantine Queue — Isolated anomalies ready for inline replay',
      s5: '5/5 · Operations Dashboard — Live KPIs, execution chart & audit stream',
    },
  },
  it: {
    shotsDir: path.join(ROOT, 'docs', 'assets', 'screenshots', 'it'),
    mp4Name: 'siftlake-job-demo-it.mp4',
    gifName: 'siftlake-job-demo-it.gif',
    verifySourceLabel: 'Sorgenti',
    switchBtnRegex: '^\\s*Italiano\\s*$',
    kmsTabRegex: 'Chiavi\\s*&\\s*KMS',
    verifyChainRegex: 'Verifica Catena Hash',
    runBtnRegex: 'esegui|run',
    sections: [
      { nav: 'Dashboard', testId: 'nav-item-dashboard', file: '00-dashboard-hero.png' },
      { nav: 'Sorgenti', testId: 'nav-item-sources', file: '01-sources.png' },
      { nav: 'Job', testId: 'nav-item-jobs', file: '02-jobs.png' },
      { nav: 'Scheduler', testId: 'nav-item-scheduler', file: '03-scheduler.png' },
      { nav: 'Esecuzioni', testId: 'nav-item-executions', file: '04-executions.png' },
      { nav: 'Schemi', testId: 'nav-item-schemas', file: '05-schemas.png' },
      { nav: 'Dataset', testId: 'nav-item-datasets', file: '06-datasets.png' },
      { nav: 'Quarantena', testId: 'nav-item-quarantine', file: '07-quarantine.png' },
      { nav: 'Connessioni', testId: 'nav-item-connections', file: '08-connections.png' },
      { nav: 'API', testId: 'nav-item-api', file: '09-api-management.png' },
      { nav: 'Ruoli', testId: 'nav-item-roles', file: '10-rbac-matrix.png' },
      { nav: 'Chiavi & KMS', testId: 'nav-item-security_kms', file: '11-enterprise-security.png' },
      { nav: 'Audit Log', testId: 'nav-item-audit', file: '12-audit-log.png' },
    ],
    demoNav: {
      jobs: 'Job',
      executions: 'Esecuzioni',
      datasets: 'Dataset',
      quarantine: 'Quarantena',
      dashboard: 'Dashboard',
    },
    hud: {
      init: 'SiftLake Simulazione Live',
      s1Start: '1/5 · Job di Estrazione — Avvio esecuzione pipeline in diretta',
      s1Run: '1/5 · Esecuzione Job — Parsing, Gate SHA-256 & Validazione Contratti',
      s2: '2/5 · Monitor Esecuzioni — Registro immutabile & archivio raw RustFS',
      s3: '3/5 · Dataset Validati — Record Silver conformi al contratto di schema',
      s4: '4/5 · Coda Quarantena — Anomalie isolate pronte per il replay inline',
      s5: '5/5 · Dashboard Operativa — KPI live, andamento esecuzioni & audit',
    },
  },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function apiFetch(route, { method = 'GET', token = '', body } = {}) {
  const headers = { 'X-Requested-With': 'UDC-Console' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE_URL}${route}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { ok: res.ok, status: res.status, data: json };
}

async function seedRealisticState() {
  const login = await apiFetch('/api/auth/demo-login', {
    method: 'POST',
    body: { persona: 'platform_admin' },
  });
  if (!login.ok || !login.data?.token) {
    throw new Error(`Failed to authenticate for capture: ${JSON.stringify(login.data)}`);
  }
  const token = login.data.token;

  const summary = await apiFetch('/api/dashboard/summary', { token });
  const totalRuns = summary.data?.kpis?.totalRuns ?? 0;
  if (totalRuns < 3) {
    await apiFetch('/api/sources/run-all', { method: 'POST', token });
  }

  const keys = await apiFetch('/api/admin/api-keys', { token });
  const activeKeys = (keys.data?.keys ?? keys.data?.apiKeys ?? []).filter((k) => !k.revoked);
  if (activeKeys.length === 0) {
    await apiFetch('/api/admin/api-keys', {
      method: 'POST',
      token,
      body: {
        name: 'Analytics Warehouse Consumer',
        scopes: ['results:read', 'runs:read', 'quarantine:read'],
        rateLimitTier: 'pro',
      },
    });
    await apiFetch('/api/admin/api-keys', {
      method: 'POST',
      token,
      body: {
        name: 'ERP Webhook Ingestion',
        scopes: ['pipeline:trigger', 'runs:read'],
        rateLimitTier: 'enterprise',
      },
    });
  }

  const jobsRes = await apiFetch('/api/jobs', { token });
  const existingJobs = jobsRes.data?.jobs ?? [];
  if (existingJobs.length === 0) {
    await apiFetch('/api/jobs', {
      method: 'POST',
      token,
      body: {
        name: 'Real Estate OMI Sync',
        description: 'Scheduled CSV ingestion with contract validation and quarantine isolation',
        sourceId: 'public_csv_feed',
        targetSchemaId: 'real_estate_assets',
        schedule: '0 */6 * * *',
        enabled: true,
      },
    });
  }

  return token;
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.seq = 1;
    this.pending = new Map();
    this.eventListeners = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      } else if (msg.method && this.eventListeners.has(msg.method)) {
        for (const fn of this.eventListeners.get(msg.method)) fn(msg.params);
      }
    });
  }

  once(method, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.eventListeners.get(method)?.delete(handler);
        reject(new Error(`Timed out waiting for CDP event ${method}`));
      }, timeoutMs);
      const handler = (params) => {
        clearTimeout(timer);
        this.eventListeners.get(method)?.delete(handler);
        resolve(params);
      };
      if (!this.eventListeners.has(method)) this.eventListeners.set(method, new Set());
      this.eventListeners.get(method).add(handler);
    });
  }

  send(method, params = {}) {
    const id = this.seq++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const res = await this.send('Runtime.evaluate', {
          expression,
          awaitPromise: true,
          returnByValue: true,
        });
        if (res.exceptionDetails) {
          throw new Error(`Eval error: ${JSON.stringify(res.exceptionDetails)}`);
        }
        return res.result?.value;
      } catch (err) {
        if (String(err?.message || '').includes('-32000') && attempt < 4) {
          await sleep(400);
          continue;
        }
        throw err;
      }
    }
    return undefined;
  }

  async screenshotPng(filePath) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(filePath, Buffer.from(data, 'base64'));
  }

  close() {
    this.ws.close();
  }
}

async function launchBrowser(port = 9224) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'siftlake-cdp-'));
  const proc = spawn(
    CHROME_BIN,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  let wsUrl = null;
  for (let i = 0; i < 40; i++) {
    await sleep(150);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // keep polling
    }
  }
  if (!wsUrl) {
    proc.kill('SIGKILL');
    throw new Error('Could not connect to Chromium CDP debugging port.');
  }

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  const cdp = new CdpClient(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');

  return {
    cdp,
    cleanup: () => {
      try {
        cdp.close();
      } catch {}
      try {
        proc.kill('SIGTERM');
      } catch {}
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      } catch {}
    },
  };
}

async function clickSidebarNav(cdp, label, testId = '') {
  const ok = await cdp.eval(`(() => {
    // Expand any collapsed desktop sidebar group before locating items
    for (const grp of document.querySelectorAll('aside nav button[data-testid^="sidebar-section-"][aria-expanded="false"]')) {
      grp.click();
    }
    let target = ${JSON.stringify(testId)} ? document.querySelector('aside nav button[data-testid=' + ${JSON.stringify(testId ? `"${testId}"` : '""')} + ']') : null;
    if (!target) {
      const btns = Array.from(document.querySelectorAll('aside nav button[aria-label]'));
      target = btns.find((b) => b.getAttribute('aria-label') === ${JSON.stringify(label)});
    }
    if (!target) return false;
    target.scrollIntoView({ block: 'nearest' });
    target.click();
    window.scrollTo({ top: 0, behavior: 'instant' });
    return true;
  })()`);
  if (!ok) {
    throw new Error(`Sidebar nav item not found: "${label}" (testId="${testId}")`);
  }
  await sleep(650);
}

async function waitForConsoleReady(cdp, cfg) {
  for (let i = 0; i < 40; i++) {
    const ready = await cdp.eval(`Boolean(document.querySelector('aside nav button[aria-label="Dashboard"]'))`);
    if (ready) {
      await sleep(500);
      const hasTargetLocale = await cdp.eval(
        `Boolean(document.querySelector('aside nav button[aria-label=${JSON.stringify(cfg.verifySourceLabel)}]'))`,
      );
      if (!hasTargetLocale) {
        await cdp.eval(`(() => {
          const gear = document.querySelector('header button[aria-label="Apri impostazioni"], header button[aria-label="Open settings"]');
          if (gear) gear.click();
        })()`);
        await sleep(350);
        await cdp.eval(`(() => {
          const re = new RegExp(${JSON.stringify(cfg.switchBtnRegex)}, 'i');
          const btns = Array.from(document.querySelectorAll('button'));
          const langBtn = btns.find((b) => re.test(b.textContent || ''));
          if (langBtn) langBtn.click();
        })()`);
        await sleep(300);
        await cdp.eval(`(() => {
          const closeBtn = document.querySelector('[role="dialog"] button[aria-label*="Chiudi"], [role="dialog"] button[aria-label*="Close"]');
          if (closeBtn) closeBtn.click();
          else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        })()`);
        await sleep(400);
      }
      return;
    }
    await sleep(200);
  }
  throw new Error('Timed out waiting for authenticated SiftLake Console.');
}

async function captureLocale(locale, port) {
  const cfg = LOCALE_CONFIG[locale];
  fs.mkdirSync(cfg.shotsDir, { recursive: true });
  fs.mkdirSync(DEMO_DIR, { recursive: true });

  console.log(`[showcase:${locale}] Launching Chromium headless shell via CDP...`);
  const browser = await launchBrowser(port);
  const { cdp } = browser;

  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 2,
      mobile: false,
    });

    const firstLoad = cdp.once('Page.loadEventFired', 20000);
    await cdp.send('Page.navigate', { url: BASE_URL });
    await firstLoad;
    await sleep(600);

    await cdp.eval(`(async () => {
      localStorage.setItem('udc_theme', 'dark');
      localStorage.setItem('udc_locale', ${JSON.stringify(locale)});
      localStorage.setItem('udc_sidebar_pinned', '1');
      localStorage.setItem('udc_sidebar_collapsed_sections', '{}');
      document.documentElement.classList.add('dark');
      document.documentElement.style.colorScheme = 'dark';
      await fetch('/api/auth/demo-login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'UDC-Console' },
        body: JSON.stringify({ persona: 'platform_admin' }),
      });
    })()`);

    const secondLoad = cdp.once('Page.loadEventFired', 20000);
    await cdp.send('Page.reload', { ignoreCache: true });
    await secondLoad;
    await waitForConsoleReady(cdp, cfg);

    await cdp.eval('document.fonts ? document.fonts.ready.then(() => true) : true');
    await sleep(400);

    for (const s of cfg.sections) {
      await clickSidebarNav(cdp, s.nav, s.testId);
      if (s.file === '12-audit-log.png') {
        await cdp.eval(`(() => {
          const re = new RegExp(${JSON.stringify(cfg.verifyChainRegex)}, 'i');
          const btn = Array.from(document.querySelectorAll('main button')).find((b) => re.test(b.textContent || ''));
          if (btn) btn.click();
        })()`);
        await sleep(500);
      }
      await sleep(450);
      await cdp.screenshotPng(path.join(cfg.shotsDir, s.file));
      console.log(`[showcase:${locale}] Captured ${s.file}`);
    }

    // Part 2: Live Job Execution Simulation (HD MP4 + Autoplay GIF)
    console.log(`[showcase:${locale}] Recording live job execution demo...`);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const frameDir = fs.mkdtempSync(path.join(os.tmpdir(), `siftlake-frames-${locale}-`));
    let frameIdx = 0;

    await cdp.eval(`(() => {
      if (!document.getElementById('sl-demo-hud')) {
        const hud = document.createElement('div');
        hud.id = 'sl-demo-hud';
        hud.style.cssText = 'position:fixed;bottom:18px;right:22px;z-index:9999;background:rgba(15,20,26,0.92);border:1px solid #3b82f6;color:#f1f5f9;font-family:"Plus Jakarta Sans",sans-serif;font-size:12px;font-weight:600;padding:7px 13px;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,0.45);display:flex;align-items:center;gap:8px;pointer-events:none;';
        hud.innerHTML = '<span style="width:8px;height:8px;border-radius:99px;background:#3b82f6;display:inline-block;"></span><span id="sl-demo-hud-text">${cfg.hud.init}</span>';
        document.body.appendChild(hud);
      }
      if (!document.getElementById('sl-demo-ring')) {
        const ring = document.createElement('div');
        ring.id = 'sl-demo-ring';
        ring.style.cssText = 'position:fixed;z-index:9998;width:28px;height:28px;border-radius:999px;border:2.5px solid #3b82f6;background:rgba(59,130,246,0.18);pointer-events:none;opacity:0;transform:translate(-50%,-50%);transition:all 180ms ease;';
        document.body.appendChild(ring);
      }
    })()`);

    const setHud = async (text) => {
      await cdp.eval(`(() => {
        const el = document.getElementById('sl-demo-hud-text');
        if (el) el.textContent = ${JSON.stringify(text)};
      })()`);
    };

    const pulseElement = async (selectorJs) => {
      await cdp.eval(`(() => {
        const el = ${selectorJs};
        const ring = document.getElementById('sl-demo-ring');
        if (el && ring) {
          const r = el.getBoundingClientRect();
          ring.style.left = (r.left + r.width / 2) + 'px';
          ring.style.top = (r.top + r.height / 2) + 'px';
          ring.style.opacity = '1';
        }
      })()`);
    };

    const hideRing = async () => {
      await cdp.eval(`(() => {
        const ring = document.getElementById('sl-demo-ring');
        if (ring) ring.style.opacity = '0';
      })()`);
    };

    const captureFrames = async (count, delayMs = 150) => {
      for (let i = 0; i < count; i++) {
        const out = path.join(frameDir, `frame_${String(frameIdx++).padStart(4, '0')}.png`);
        await cdp.screenshotPng(out);
        if (delayMs > 0) await sleep(delayMs);
      }
    };

    await clickSidebarNav(cdp, cfg.demoNav.jobs);
    await setHud(cfg.hud.s1Start);
    await captureFrames(8, 130);

    const triggered = await cdp.eval(`(() => {
      const re = new RegExp(${JSON.stringify(cfg.runBtnRegex)}, 'i');
      const buttons = Array.from(document.querySelectorAll('main button'));
      const runBtn = buttons.find((b) => re.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '')) && !b.disabled);
      if (runBtn) {
        const r = runBtn.getBoundingClientRect();
        const ring = document.getElementById('sl-demo-ring');
        if (ring) {
          ring.style.left = (r.left + r.width / 2) + 'px';
          ring.style.top = (r.top + r.height / 2) + 'px';
          ring.style.opacity = '1';
        }
        return true;
      }
      return false;
    })()`);

    await captureFrames(5, 130);

    if (triggered) {
      await cdp.eval(`(() => {
        const re = new RegExp(${JSON.stringify(cfg.runBtnRegex)}, 'i');
        const buttons = Array.from(document.querySelectorAll('main button'));
        const runBtn = buttons.find((b) => re.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '')) && !b.disabled);
        if (runBtn) runBtn.click();
      })()`);
      await setHud(cfg.hud.s1Run);
      await captureFrames(10, 140);
    } else {
      await cdp.eval(
        `fetch('/api/sources/run-all', { method: 'POST', credentials: 'include', headers: { 'X-Requested-With': 'UDC-Console' } })`,
      );
      await captureFrames(8, 140);
    }
    await hideRing();

    await pulseElement(
      `document.querySelector('aside nav button[aria-label=${JSON.stringify(cfg.demoNav.executions)}]')`,
    );
    await captureFrames(3, 120);
    await clickSidebarNav(cdp, cfg.demoNav.executions);
    await hideRing();
    await setHud(cfg.hud.s2);
    await captureFrames(12, 140);

    await pulseElement(
      `document.querySelector('aside nav button[aria-label=${JSON.stringify(cfg.demoNav.datasets)}]')`,
    );
    await captureFrames(3, 120);
    await clickSidebarNav(cdp, cfg.demoNav.datasets);
    await hideRing();
    await setHud(cfg.hud.s3);
    await captureFrames(12, 140);

    await pulseElement(
      `document.querySelector('aside nav button[aria-label=${JSON.stringify(cfg.demoNav.quarantine)}]')`,
    );
    await captureFrames(3, 120);
    await clickSidebarNav(cdp, cfg.demoNav.quarantine);
    await hideRing();
    await setHud(cfg.hud.s4);
    await captureFrames(12, 140);

    await pulseElement(
      `document.querySelector('aside nav button[aria-label=${JSON.stringify(cfg.demoNav.dashboard)}]')`,
    );
    await captureFrames(3, 120);
    await clickSidebarNav(cdp, cfg.demoNav.dashboard);
    await hideRing();
    await setHud(cfg.hud.s5);
    await captureFrames(14, 140);

    const mp4Path = path.join(DEMO_DIR, cfg.mp4Name);
    const gifPath = path.join(DEMO_DIR, cfg.gifName);
    const palettePath = path.join(frameDir, 'palette.png');

    execFileSync(
      FFMPEG_BIN,
      [
        '-y',
        '-framerate',
        '6',
        '-i',
        path.join(frameDir, 'frame_%04d.png'),
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        '21',
        '-movflags',
        '+faststart',
        mp4Path,
      ],
      { stdio: 'pipe' },
    );

    execFileSync(
      FFMPEG_BIN,
      [
        '-y',
        '-framerate',
        '6',
        '-i',
        path.join(frameDir, 'frame_%04d.png'),
        '-vf',
        'scale=1080:-1:flags=lanczos,palettegen=stats_mode=diff:max_colors=192',
        palettePath,
      ],
      { stdio: 'pipe' },
    );

    execFileSync(
      FFMPEG_BIN,
      [
        '-y',
        '-framerate',
        '6',
        '-i',
        path.join(frameDir, 'frame_%04d.png'),
        '-i',
        palettePath,
        '-lavfi',
        'scale=1080:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle',
        gifPath,
      ],
      { stdio: 'pipe' },
    );

    fs.rmSync(frameDir, { recursive: true, force: true });

    const mp4Kb = Math.round(fs.statSync(mp4Path).size / 1024);
    const gifKb = Math.round(fs.statSync(gifPath).size / 1024);
    console.log(
      `[showcase:${locale}] Done! Recorded ${frameIdx} frames -> ${cfg.mp4Name} (${mp4Kb} KB) + ${cfg.gifName} (${gifKb} KB).`,
    );
  } finally {
    browser.cleanup();
  }
}

async function main() {
  console.log('[showcase] Seeding realistic operational state...');
  await seedRealisticState();
  await fetch(BASE_URL).catch(() => {});

  let port = 9224;
  for (const locale of TARGET_LOCALES) {
    await captureLocale(locale, port++);
  }
}

main().catch((err) => {
  console.error('[showcase] Capture failed:', err);
  process.exit(1);
});
