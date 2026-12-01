/**
 * SiftLake Automated Visual Showcase & Live Job Demo Capture
 *
 * Uses the environment's Chromium headless shell over Chrome DevTools Protocol
 * (Node 22 native WebSocket + fetch — zero extra npm packages) and FFmpeg to:
 *   1. Ensure realistic seeded operational runs exist on http://127.0.0.1:3000
 *   2. Capture 13 crisp Retina Dark-Mode (EN) screenshots into docs/assets/screenshots/
 *   3. Record a live end-to-end Job Execution simulation into:
 *        - docs/assets/demo/siftlake-job-demo.mp4 (HD 1440x900 H.264 for Zensical)
 *        - docs/assets/demo/siftlake-job-demo.gif (2-pass palette GIF for README autoplay)
 *
 * Usage:
 *   npm run docs:media
 */

import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const BASE_URL = process.env.SHOWCASE_BASE_URL || 'http://127.0.0.1:3000';
const CHROME_BIN =
  process.env.CHROME_BIN || '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';
const FFMPEG_BIN = process.env.FFMPEG_BIN || 'ffmpeg';

const SHOTS_DIR = path.join(ROOT, 'docs', 'assets', 'screenshots');
const DEMO_DIR = path.join(ROOT, 'docs', 'assets', 'demo');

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

  // Ensure realistic runs exist across seeded sources
  const summary = await apiFetch('/api/dashboard/summary', { token });
  const totalRuns = summary.data?.kpis?.totalRuns ?? 0;
  if (totalRuns < 3) {
    await apiFetch('/api/sources/run-all', { method: 'POST', token });
  }

  // Ensure realistic scoped API keys exist so API Management looks populated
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

  // Ensure at least one Extraction Job exists for the live job video demo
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
      } catch {
        // ignore
      }
      try {
        proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    },
  };
}

async function clickSidebarNav(cdp, label) {
  const ok = await cdp.eval(`(() => {
    const btns = Array.from(document.querySelectorAll('aside nav button[aria-label]'));
    const target = btns.find((b) => b.getAttribute('aria-label') === ${JSON.stringify(label)});
    if (!target) return false;
    target.click();
    window.scrollTo({ top: 0, behavior: 'instant' });
    return true;
  })()`);
  if (!ok) {
    throw new Error(`Sidebar nav item not found: "${label}"`);
  }
  await sleep(650);
}

async function waitForConsoleReady(cdp) {
  for (let i = 0; i < 40; i++) {
    const ready = await cdp.eval(`Boolean(document.querySelector('aside nav button[aria-label="Dashboard"]'))`);
    if (ready) {
      await sleep(500);
      // Verify English locale; if Italian is shown, switch via Settings drawer cleanly
      const hasEnglishSources = await cdp.eval(
        `Boolean(document.querySelector('aside nav button[aria-label="Sources"]'))`,
      );
      if (!hasEnglishSources) {
        await cdp.eval(`(() => {
          const gear = document.querySelector('header button[aria-label="Apri impostazioni"], header button[aria-label="Open settings"]');
          if (gear) gear.click();
        })()`);
        await sleep(350);
        await cdp.eval(`(() => {
          const btns = Array.from(document.querySelectorAll('button'));
          const enBtn = btns.find((b) => /^\\s*English\\s*$/i.test(b.textContent || ''));
          if (enBtn) enBtn.click();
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
  throw new Error('Timed out waiting for authenticated SiftLake Console in English.');
}

async function main() {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  fs.mkdirSync(DEMO_DIR, { recursive: true });

  console.log('[showcase] Seeding realistic operational state...');
  await seedRealisticState();
  // Pre-warm Vite HTML response before launching browser
  await fetch(BASE_URL).catch(() => {});

  console.log('[showcase] Launching Chromium headless shell via CDP...');
  const browser = await launchBrowser(9224);
  const { cdp } = browser;

  try {
    // High-DPI 1440x900 for crisp Retina documentation screenshots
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

    // Configure Dark Mode + English locale + Pinned sidebar, then sign in via live HttpOnly cookie
    await cdp.eval(`(async () => {
      localStorage.setItem('udc_theme', 'dark');
      localStorage.setItem('udc_locale', 'en');
      localStorage.setItem('udc_sidebar_pinned', '1');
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
    await waitForConsoleReady(cdp);

    // Wait for fonts to finish loading
    await cdp.eval('document.fonts ? document.fonts.ready.then(() => true) : true');
    await sleep(400);

    const sections = [
      { nav: 'Dashboard', file: '00-dashboard-hero.png' },
      { nav: 'Sources', file: '01-sources.png' },
      { nav: 'Jobs', file: '02-jobs.png' },
      { nav: 'Scheduler', file: '03-scheduler.png' },
      { nav: 'Executions', file: '04-executions.png' },
      { nav: 'Schemas', file: '05-schemas.png' },
      { nav: 'Datasets', file: '06-datasets.png' },
      { nav: 'Quarantine', file: '07-quarantine.png' },
      { nav: 'Connections', file: '08-connections.png' },
      { nav: 'API', file: '09-api-management.png' },
      { nav: 'Roles', file: '10-rbac-matrix.png' },
      { nav: 'Security', file: '11-enterprise-security.png' },
      { nav: 'Audit Log', file: '12-audit-log.png' },
    ];

    for (const s of sections) {
      await clickSidebarNav(cdp, s.nav);
      if (s.nav === 'Security') {
        // Show Keys & KMS tab (clean AES-256-GCM & KMS rotation panel without temp preview callback URL)
        await cdp.eval(`(() => {
          const btn = Array.from(document.querySelectorAll('main button')).find((b) => /Keys\\s*&\\s*KMS/i.test(b.textContent || ''));
          if (btn) btn.click();
        })()`);
        await sleep(350);
      }
      if (s.nav === 'Audit Log') {
        // Trigger live cryptographic hash-chain verification badge before capturing
        await cdp.eval(`(() => {
          const btn = Array.from(document.querySelectorAll('main button')).find((b) => /Verify Hash Chain/i.test(b.textContent || ''));
          if (btn) btn.click();
        })()`);
        await sleep(500);
      }
      await sleep(450);
      await cdp.screenshotPng(path.join(SHOTS_DIR, s.file));
      console.log(`[showcase] Captured ${s.file}`);
    }

    // -----------------------------------------------------------------------
    // Part 2: Record Live Job Execution Simulation (HD MP4 + Autoplay GIF)
    // -----------------------------------------------------------------------
    console.log('[showcase] Recording live job execution demo...');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const frameDir = fs.mkdtempSync(path.join(os.tmpdir(), 'siftlake-frames-'));
    let frameIdx = 0;

    // Inject subtle visual demo banner + animated pointer ring so viewers can follow clicks clearly
    await cdp.eval(`(() => {
      if (!document.getElementById('sl-demo-hud')) {
        const hud = document.createElement('div');
        hud.id = 'sl-demo-hud';
        hud.style.cssText = 'position:fixed;bottom:18px;right:22px;z-index:9999;background:rgba(15,20,26,0.92);border:1px solid #3b82f6;color:#f1f5f9;font-family:"Plus Jakarta Sans",sans-serif;font-size:12px;font-weight:600;padding:7px 13px;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,0.45);display:flex;align-items:center;gap:8px;pointer-events:none;';
        hud.innerHTML = '<span style="width:8px;height:8px;border-radius:99px;background:#3b82f6;display:inline-block;"></span><span id="sl-demo-hud-text">SiftLake Live Simulation</span>';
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

    // Scene 1: Jobs view -> locate & trigger an extraction job live
    await clickSidebarNav(cdp, 'Jobs');
    await setHud('1/5 · Extraction Jobs — Triggering live ingestion job');
    await captureFrames(8, 130);

    // Highlight & click the first job's Run button (or Source Run Now if needed)
    const triggered = await cdp.eval(`(() => {
      const buttons = Array.from(document.querySelectorAll('main button'));
      const runBtn = buttons.find((b) => /run/i.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '')) && !b.disabled);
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
        const buttons = Array.from(document.querySelectorAll('main button'));
        const runBtn = buttons.find((b) => /run/i.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '')) && !b.disabled);
        if (runBtn) runBtn.click();
      })()`);
      await setHud('1/5 · Executing Job — Parsing, SHA-256 Gate & Contract Validation');
      await captureFrames(10, 140);
    } else {
      // Fallback: trigger via API and refresh view
      await cdp.eval(`fetch('/api/sources/run-all', { method: 'POST', credentials: 'include', headers: { 'X-Requested-With': 'UDC-Console' } })`);
      await captureFrames(8, 140);
    }
    await hideRing();

    // Scene 2: Executions Ledger
    await pulseElement(`document.querySelector('aside nav button[aria-label="Executions"]')`);
    await captureFrames(3, 120);
    await clickSidebarNav(cdp, 'Executions');
    await hideRing();
    await setHud('2/5 · Executions Ledger — Immutable run history & RustFS raw archive');
    await captureFrames(12, 140);

    // Scene 3: Validated Datasets
    await pulseElement(`document.querySelector('aside nav button[aria-label="Datasets"]')`);
    await captureFrames(3, 120);
    await clickSidebarNav(cdp, 'Datasets');
    await hideRing();
    await setHud('3/5 · Validated Datasets — Contract-compliant Silver records');
    await captureFrames(12, 140);

    // Scene 4: Quarantine Remediation
    await pulseElement(`document.querySelector('aside nav button[aria-label="Quarantine"]')`);
    await captureFrames(3, 120);
    await clickSidebarNav(cdp, 'Quarantine');
    await hideRing();
    await setHud('4/5 · Quarantine Queue — Isolated anomalies ready for inline replay');
    await captureFrames(12, 140);

    // Scene 5: Operations Dashboard
    await pulseElement(`document.querySelector('aside nav button[aria-label="Dashboard"]')`);
    await captureFrames(3, 120);
    await clickSidebarNav(cdp, 'Dashboard');
    await hideRing();
    await setHud('5/5 · Operations Dashboard — Live KPIs, execution chart & audit stream');
    await captureFrames(14, 140);

    // Encode HD MP4 (1440x900) and lightweight 2-pass palette GIF (1080px wide)
    const mp4Path = path.join(DEMO_DIR, 'siftlake-job-demo.mp4');
    const gifPath = path.join(DEMO_DIR, 'siftlake-job-demo.gif');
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
    console.log(`[showcase] Done! Recorded ${frameIdx} frames -> MP4 (${mp4Kb} KB) + GIF (${gifKb} KB).`);
  } finally {
    browser.cleanup();
  }
}

main().catch((err) => {
  console.error('[showcase] Capture failed:', err);
  process.exit(1);
});
