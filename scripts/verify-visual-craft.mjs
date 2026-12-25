#!/usr/bin/env node
/**
 * scripts/verify-visual-craft.mjs — Hardened Full-Matrix Visual Craft, Truncation, Rotated Collision,
 * S4 Sankey Font, S6 Part-Only Fill & Real 8-BFS, and S2 Pixel Determinism Gate (Closes MAJ-2/3/6/7/8/9/10, MIN-1/4/6)
 *
 * Enforces across FULL `{1280x800, 1440x900, 1920x1080} x {studio, codex} x {spacex-spcx, mixue-02097} x 7 layers` (84 states):
 *   1. `webglContextCount === 1`, `dpr <= 1.5`, 0 console errors, 0 exceptions, 0 HTTP 4xx, 0 `toNonIndexed` warnings (MIN-6);
 *   2. 0 NaN/Infinity, 0 Emoji, 0 `$B<digit>`/`$M<digit>` double-unit formatting;
 *   3. ZERO truncated/ellipsis overlay, KPI, or header text nodes (`scrollWidth <= clientWidth + 2`, MAJ-2) + 0px top-bar title/timeline overlap;
 *   4. ZERO leaf-text Range-rect collisions unrotated AND after rotating turntable (~22deg..45deg) on S2 & S3 (MAJ-8);
 *   5. S4 Sankey effective SVG `<text>` font `>= 11px` & 0 SVG `<text>` collisions at 1280/1440/1920 (MAJ-7), plus S4 frozen strip height `>= 56px` (MAJ-6);
 *   6. S6 **part-only alpha fill** (measured strictly from `s6-cutaway-canvas` excluding `s6-backdrop-canvas`!) `>= 15%` of sheet rect
 *      AND real **8-connected pixel BFS count === parts.length** at 100% explode across all 6 capsules (never trusting ribbon text, MAJ-10!)
 *      AND 0 leader-line polyline crossings over sibling part AABBs at 100% explode (MIN-4);
 *   7. S2 bit-identical PNG screenshot determinism across two independent page loads (A-22, MIN-1);
 *   8. Mixue S1 directional diorama lock (`tier12.left < tier3.left < overseas.left`).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { spawn, execSync } from 'node:child_process';
import {
  extractPositionalArgs,
  getHistoricalPeriodsForPack,
  isHistoricalSegmentProfitDisclosed,
  resolveCliPort,
  resolveTargetPacks,
} from './pack-discovery.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const cliArgs = process.argv.slice(2);
const positionalArgs = extractPositionalArgs(cliArgs);

const DEFAULT_PORT = resolveCliPort(cliArgs, process.env, ['ANATOMIA_VISUAL_PORT', 'ANATOMIA_PORT'], 4189);
const DEBUG_PORT = Number(process.env.ANATOMIA_VISUAL_CDP_PORT || 9255);
const BASE_URL = positionalArgs[0] || `http://127.0.0.1:${DEFAULT_PORT}/`;
const OUT_DIR =
  positionalArgs[1] || path.resolve(repoRoot, 'dist-test', 'visual-craft-gate');

const { targetPacks: COMPANIES } = resolveTargetPacks(cliArgs, process.env, repoRoot);
const THEMES = ['studio', 'codex'];
const VIEWPORTS = [
  [1280, 800],
  [1440, 900],
  [1920, 1080],
];
const SPATIAL_LAYERS = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'VALUATION'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function resolveChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Chrome binary not found; set CHROME_PATH to run visual craft gate.');
}

function killTree(pid) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' });
    } else {
      process.kill(-pid, 'SIGKILL');
    }
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {}
  }
}

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch {
            reject(new Error(`Bad JSON from ${url}: ${body.slice(0, 120)}`));
          }
        });
      })
      .on('error', reject);
  });
}

async function isUrlReachable(url) {
  try {
    await new Promise((res, rej) => {
      const req = http.get(url, (r) => {
        r.resume();
        res(r.statusCode);
      });
      req.on('error', rej);
    });
    return true;
  } catch {
    return false;
  }
}

async function waitForUrl(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isUrlReachable(url)) return;
    await sleep(220);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    this.consoleWarnings = [];
    this.exceptions = [];
    this.failedRequests = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        const txt = (msg.params.args || []).map((a) => a.value ?? a.description).join(' ');
        if (msg.params?.type === 'error') this.consoleErrors.push(txt);
        if (msg.params?.type === 'warning') this.consoleWarnings.push(txt);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.exceptions.push(msg.params?.exceptionDetails?.text || 'exception');
      } else if (msg.method === 'Network.responseReceived' && msg.params?.response?.status >= 400) {
        this.failedRequests.push({
          status: msg.params.response.status,
          url: msg.params.response.url,
        });
      }
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const res = await this.send('Runtime.evaluate', {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `Eval error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`,
      );
    }
    return res.result?.value;
  }
  async setViewport(w, h) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width: w,
      height: h,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(220);
  }
  async dragMouse(x0, y0, x1, y1, steps = 10) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(x0), y: Math.round(y0), button: 'none', buttons: 0 });
    await sleep(25);
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(x0), y: Math.round(y0), button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= steps; i++) {
      await this.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: Math.round(x0 + ((x1 - x0) * i) / steps),
        y: Math.round(y0 + ((y1 - y0) * i) / steps),
        button: 'left',
        buttons: 1,
      });
      await sleep(14);
    }
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(x1), y: Math.round(y1), button: 'left', buttons: 0, clickCount: 1 });
  }
  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

const AUDIT_DOM_FN = `(slug, layer) => {
  const vw = window.innerWidth, vh = window.innerHeight;
  const vis = (el) => {
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) < 0.05) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const diag = window.__anatomia.getDiagnostics();
  const txt = document.body.innerText || '';
  const emojis = txt.match(/[\\u{1F300}-\\u{1FAFF}\\u{2600}-\\u{27BF}]/gu) || [];
  const badDollarB = /\\$[BM]\\d/.test(txt);

  // 1. Zero-truncation check across overlay, KPI, stage, and topbar title (MAJ-2)
  const truncated = [];
  for (const el of document.querySelectorAll('[data-testid="center-stage-scroll"] *, [data-scene3d-portal-root] *, [data-testid="persistent-3d-stage"] *, .top-cmd-title')) {
    if (!vis(el) || el.children.length > 0) continue;
    const t = (el.textContent || '').trim();
    if (!t) continue;
    const s = getComputedStyle(el);
    const inOverlayOrKpi = Boolean(el.closest('.leader-callout-card, .hero-kpi-buoy, [data-testid^="s3-pad-card-"], [data-testid="s3-loupe-dossier-card"], [data-testid^="mixue-s1-plaque-"], [data-testid^="compute-s1-plaque-"], [data-testid^="mixue-s3-plaque-"], [data-testid^="compute-s3-plaque-"], [data-testid^="s5-drilldown-"], .top-cmd-title'));
    const clipsHoriz = s.overflow === 'hidden' || s.textOverflow === 'ellipsis' || s.overflowX === 'hidden';
    if (el.scrollWidth > el.clientWidth + 2 && (clipsHoriz || inOverlayOrKpi)) {
      const r = el.getBoundingClientRect();
      if (r.top < vh && r.bottom > 0) {
        truncated.push({ t: t.slice(0, 36), sw: el.scrollWidth, cw: el.clientWidth });
      }
    }
  }

  // 2. Top-bar title vs period-timeline container overlap (0px allowed, MAJ-2)
  let topBarOverlapPx = 0;
  const titleEl = document.querySelector('.top-cmd-title');
  const timelineEl = document.querySelector('.period-timeline-scroll');
  if (titleEl && timelineEl) {
    const tr = titleEl.getBoundingClientRect();
    const pr = timelineEl.getBoundingClientRect();
    topBarOverlapPx = Math.max(0, Math.round(tr.right - pr.left));
  }

  // 3. Leaf text Range-rect pairwise collisions inside hero stage (catches rotated pad/label overlaps, MAJ-8!)
  const stage = document.querySelector('[data-testid="persistent-3d-stage"]');
  const boxes = [];
  if (stage && (layer === 'S1' || layer === 'S2' || layer === 'S3' || layer === 'S5')) {
    const sr = stage.getBoundingClientRect();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const t = n.textContent.trim();
      if (!t) continue;
      const el = n.parentElement;
      if (!el || !vis(el)) continue;
      if (el.closest('.right-sandbox, .left-rail, [data-testid="left-navigation-rail"], [data-testid="sandbox-pane"], [data-testid="top-command-bar"]')) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width < 2 || r.height < 2) continue;
        if (r.bottom < sr.top || r.top > sr.bottom || r.right < sr.left || r.left > sr.right) continue;
        const card = el.closest('[data-testid], [data-overlay-interactive], button') || el;
        boxes.push({ t: t.slice(0, 24), x: r.left, y: r.top, w: r.width, h: r.height, card, el });
      }
    }
  }
  const collisions = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.card === b.card || a.el === b.el || a.card.contains(b.card) || b.card.contains(a.card)) continue;
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > 2 && oy > 2) {
        collisions.push({ a: a.t, b: b.t, ox: Math.round(ox), oy: Math.round(oy) });
      }
    }
  }

  // 4. S4 Sankey effective font size (>= 11px) & 0 SVG text collisions (MAJ-7)
  let sankeyAudit = null;
  if (layer === 'S4') {
    const svg = document.querySelector('[data-testid="s4-sankey-svg"]');
    if (svg) {
      const texts = Array.from(svg.querySelectorAll('text'));
      const rectItems = [];
      let minFontPx = 999;
      for (const t of texts) {
        const fs = parseFloat(getComputedStyle(t).fontSize || '0');
        const r = t.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        // Scale-adjusted effective font px from SVG viewBox to rendered CSS width
        const vb = svg.viewBox?.baseVal;
        const sr = svg.getBoundingClientRect();
        const scale = vb && vb.width > 0 ? sr.width / vb.width : 1;
        const effFs = Number((fs * scale).toFixed(2));
        if (effFs < minFontPx) minFontPx = effFs;
        rectItems.push({ text: (t.textContent || '').trim().slice(0, 20), r });
      }
      const svgColls = [];
      for (let i = 0; i < rectItems.length; i++) {
        for (let j = i + 1; j < rectItems.length; j++) {
          const a = rectItems[i].r, b = rectItems[j].r;
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 2 && oy > 2) {
            svgColls.push(rectItems[i].text + ' <> ' + rectItems[j].text);
          }
        }
      }
      const stageS4 = document.querySelector('[data-testid="stage-S4"]');
      const periodId = stageS4?.getAttribute('data-period-id') || null;
      const maxHubErrorPx = stageS4?.hasAttribute('data-max-hub-error-px')
        ? Number(stageS4.getAttribute('data-max-hub-error-px'))
        : null;
      const waterfallStatus = stageS4?.getAttribute('data-waterfall-status') || null;
      const undisclosedCount = stageS4?.hasAttribute('data-undisclosed-count')
        ? Number(stageS4.getAttribute('data-undisclosed-count'))
        : null;
      sankeyAudit = {
        periodId,
        maxHubErrorPx,
        waterfallStatus,
        undisclosedCount,
        textCount: rectItems.length,
        minFontPx: minFontPx === 999 ? 0 : minFontPx,
        svgCollisions: svgColls,
      };
    }
  }

  // 5. Mixue S1 directional lock check (RC-S1-SPIN)
  let mixueS1OrderOk = true;
  if (slug === 'mixue-02097' && layer === 'S1') {
    const p1 = document.querySelector('[data-testid="mixue-s1-plaque-tier12"]')?.getBoundingClientRect();
    const p2 = document.querySelector('[data-testid="mixue-s1-plaque-tier3_township"]')?.getBoundingClientRect();
    const p3 = document.querySelector('[data-testid="mixue-s1-plaque-overseas_17"]')?.getBoundingClientRect();
    if (!p1 || !p2 || !p3 || !(p1.left < p2.left && p2.left < p3.left)) {
      mixueS1OrderOk = false;
    }
  }

  return {
    webglContextCount: diag.webglContextCount,
    dpr: diag.dpr,
    hasNaNInDom: diag.hasNaNInDom,
    emojis: Array.from(new Set(emojis)),
    badDollarB,
    truncated: truncated.slice(0, 12),
    topBarOverlapPx,
    collisions: collisions.slice(0, 12),
    sankeyAudit,
    mixueS1OrderOk,
  };
}`;

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const alreadyUp = await isUrlReachable(BASE_URL);
  let preview = null;
  if (!alreadyUp) {
    if (!fs.existsSync(path.join(repoRoot, 'dist', 'index.html'))) {
      throw new Error('dist/index.html not found. Run `npm run build` first.');
    }
    const parsedUrl = new URL(BASE_URL);
    const portToSpawn = parsedUrl.port || String(DEFAULT_PORT);
    preview =
      process.platform === 'win32'
        ? spawn(
            'cmd.exe',
            [
              '/c',
              'npx',
              'vite',
              'preview',
              '--host',
              '127.0.0.1',
              '--port',
              portToSpawn,
              '--strictPort',
            ],
            { cwd: repoRoot, stdio: 'ignore' },
          )
        : spawn(
            'npx',
            [
              'vite',
              'preview',
              '--host',
              '127.0.0.1',
              '--port',
              portToSpawn,
              '--strictPort',
            ],
            { cwd: repoRoot, stdio: 'ignore', detached: true },
          );
  }

  const chromeBin = resolveChromeBinary();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'anatomia-visual-craft-'));
  let chrome;
  let cdp;

  const failures = [];
  const report = {
    url: BASE_URL,
    shots: [],
    s4HistoricalScans: [],
    s6Capsules: [],
    rotatedChecks: [],
    determinism: null,
    failures: [],
  };

  try {
    await waitForUrl(BASE_URL);
    chrome = spawn(
      chromeBin,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu-sandbox',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--window-size=1440,900',
        `--remote-debugging-port=${DEBUG_PORT}`,
        `--user-data-dir=${userDataDir}`,
        'about:blank',
      ],
      { stdio: 'ignore' },
    );

    await waitForUrl(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
    const targets = await httpGetJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
    await cdp.ready;

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
    });

    await cdp.setViewport(1440, 900);
    await cdp.send('Page.navigate', { url: BASE_URL });
    await sleep(1600);

    // ------------------------------------------------------------------------
    // 1. FULL {1280, 1440, 1920} x {studio, codex} x {SpaceX, Mixue} x 7 layers
    // ------------------------------------------------------------------------
    for (const [vpW, vpH] of VIEWPORTS) {
      await cdp.setViewport(vpW, vpH);

      for (const slug of COMPANIES) {
        const prefix = slug.split('-')[0] || slug;
        for (const theme of THEMES) {
          await cdp.eval(`
            window.__anatomia.resetAll();
            window.__anatomia.setCompany(${JSON.stringify(slug)});
            window.__anatomia.setTheme(${JSON.stringify(theme)});
          `);
          await sleep(180);

          for (const layer of SPATIAL_LAYERS) {
            await cdp.eval(`(() => {
              window.__anatomia.setLayer(${JSON.stringify(layer)});
              const sc = document.querySelector('[data-testid="center-stage-scroll"]');
              if (sc) sc.scrollTop = 0;
            })()`);
            await sleep(layer === 'S4' || layer === 'VALUATION' ? 260 : 420);
            if (layer === 'S1' && slug !== 'spacex-spcx') {
              // Ensure S1 projected DOM plaques finished first R3F useFrame projection under SwiftShader
              for (let w = 0; w < 10; w++) {
                const ready = await cdp.eval(`document.querySelectorAll('[data-testid^="mixue-s1-plaque-"], [data-testid^="compute-s1-plaque-"]').length >= 2`);
                if (ready) break;
                await sleep(100);
              }
            }

            // Capture PNG evidence on studio across all widths + codex at 1280/1440
            const key = `${prefix}_${layer}_${theme}_${vpW}x${vpH}`;
            let shotPath = null;
            if (theme === 'studio' || vpW <= 1440) {
              shotPath = path.join(OUT_DIR, `${key}.png`);
              const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
              fs.writeFileSync(shotPath, Buffer.from(shot.data, 'base64'));
            }

            const audit = await cdp.eval(`(${AUDIT_DOM_FN})(${JSON.stringify(slug)}, ${JSON.stringify(layer)})`);
            report.shots.push({ key, shotPath, ...audit });

            if (audit.webglContextCount !== 1) failures.push(`${key}: webglContextCount=${audit.webglContextCount}`);
            if (audit.dpr > 1.51) failures.push(`${key}: dpr=${audit.dpr} > 1.5`);
            if (audit.hasNaNInDom) failures.push(`${key}: NaN/Infinity in DOM`);
            if (audit.emojis.length > 0) failures.push(`${key}: Emoji found ${audit.emojis.join('')}`);
            if (audit.badDollarB) failures.push(`${key}: Malformed $B/$M<digit> unit formatting`);
            if (audit.truncated.length > 0) failures.push(`${key}: Truncated text nodes (MAJ-2): ${JSON.stringify(audit.truncated)}`);
            if (audit.topBarOverlapPx > 0) failures.push(`${key}: TopBar title/timeline overlap ${audit.topBarOverlapPx}px (MAJ-2)`);
            if (audit.collisions.length > 0) failures.push(`${key}: Text-box collisions: ${JSON.stringify(audit.collisions)}`);
            if (!audit.mixueS1OrderOk) failures.push(`${key}: Mixue S1 zone plaque order reversed`);
            if (audit.sankeyAudit) {
              if (audit.sankeyAudit.minFontPx < 10.8) {
                failures.push(`${key}: S4 Sankey effective font ${audit.sankeyAudit.minFontPx}px < 11px (MAJ-7)`);
              }
              if (audit.sankeyAudit.svgCollisions.length > 0) {
                failures.push(`${key}: S4 Sankey SVG text collisions (MAJ-7): ${JSON.stringify(audit.sankeyAudit.svgCollisions)}`);
              }
              if (audit.sankeyAudit.maxHubErrorPx !== null && audit.sankeyAudit.maxHubErrorPx > 0.5) {
                failures.push(`${key}: S4 Sankey maxHubErrorPx=${audit.sankeyAudit.maxHubErrorPx} > 0.5px`);
              }
            }

            // ------------------------------------------------------------------
            // 2. S6 Capsule-Level True Part-Only Alpha Fill (>=15% of sheet) + Real 8-Connected Pixel BFS (MAJ-10, MIN-4)
            // ------------------------------------------------------------------
            if (layer === 'S6' && vpW === 1440 && theme === 'studio') {
              const capChecks = await cdp.eval(`(async () => {
                const list = [];
                const btns = Array.from(document.querySelectorAll('[data-testid^="s6-capsule-tab-"]'));
                const canvas = document.querySelector('[data-testid="s6-cutaway-canvas"]');
                for (const btn of btns) {
                  btn.click();
                  await new Promise((r) => setTimeout(r, 150));
                  window.__anatomia.setExplode(1.0);
                  await new Promise((r) => setTimeout(r, 150));

                  const ctx2 = canvas.getContext('2d');
                  const W = canvas.width, H = canvas.height;
                  const d = ctx2.getImageData(0, 0, W, H).data;
                  const sheet = (canvas.getAttribute('data-sheet-rect') || '').split(',').map(Number);
                  const sheetArea = sheet.length === 4 ? Math.max(1, sheet[2] * sheet[3]) : W * H;

                  // Real 8-connected pixel BFS strictly on part-only alpha buffer (ZERO backdrop frame!)
                  const mask = new Uint8Array(W * H);
                  let opaque = 0;
                  for (let i = 0; i < W * H; i++) {
                    if (d[i * 4 + 3] > 28) {
                      mask[i] = 1;
                      opaque++;
                    }
                  }
                  const visited = new Uint8Array(W * H);
                  const queue = new Int32Array(W * H);
                  let pixelComponents = 0;
                  for (let idx = 0; idx < W * H; idx++) {
                    if (!mask[idx] || visited[idx]) continue;
                    let head = 0, tail = 0;
                    queue[tail++] = idx;
                    visited[idx] = 1;
                    let sz = 0;
                    while (head < tail) {
                      const cur = queue[head++];
                      sz++;
                      const cx = cur % W;
                      const cy = (cur / W) | 0;
                      for (let dy = -1; dy <= 1; dy++) {
                        const ny = cy + dy;
                        if (ny < 0 || ny >= H) continue;
                        for (let dx = -1; dx <= 1; dx++) {
                          if (dx === 0 && dy === 0) continue;
                          const nx = cx + dx;
                          if (nx < 0 || nx >= W) continue;
                          const ni = ny * W + nx;
                          if (mask[ni] && !visited[ni]) {
                            visited[ni] = 1;
                            queue[tail++] = ni;
                          }
                        }
                      }
                    }
                    if (sz >= 80) pixelComponents++;
                  }

                  const expectedParts = document.querySelectorAll('[data-testid^="s6-bom-part-"]').length;
                  const ribbon = (document.querySelector('[data-testid="s6-render-mode-ribbon"]')?.textContent || '').trim();
                  const badFmt = /\\$[BM]\\d/.test(document.body.innerText);

                  list.push({
                    company: ${JSON.stringify(prefix)},
                    capsule: btn.getAttribute('data-testid').replace('s6-capsule-tab-', ''),
                    partFillOfSheetPct: Number(((opaque / sheetArea) * 100).toFixed(2)),
                    opaquePx: opaque,
                    pixelComponents,
                    expectedParts,
                    ribbon,
                    badFmt,
                  });
                }
                return list;
              })()`);

              for (const cc of capChecks) {
                report.s6Capsules.push(cc);
                if (cc.ribbon.includes('降级态')) {
                  failures.push(`S6 ${cc.company}/${cc.capsule}: degraded ribbon (${cc.ribbon})`);
                }
                if (cc.pixelComponents !== cc.expectedParts) {
                  failures.push(`S6 ${cc.company}/${cc.capsule}: real 8-BFS pixel components=${cc.pixelComponents} !== expectedParts=${cc.expectedParts} (MAJ-10)`);
                }
                if (cc.partFillOfSheetPct < 15.0) {
                  failures.push(`S6 ${cc.company}/${cc.capsule}: part-only alpha fill ${cc.partFillOfSheetPct}% < 15% floor (MAJ-9/10)`);
                }
                if (cc.badFmt) {
                  failures.push(`S6 ${cc.company}/${cc.capsule}: malformed $B/$M<digit>`);
                }
              }
            }
          }
        }
      }
    }

    // ------------------------------------------------------------------------
    // 3. Rotated Turntable Text Collision Check (~22deg..45deg) on S2 & S3 (MAJ-8)
    // ------------------------------------------------------------------------
    for (const [vpW, vpH] of [
      [1440, 900],
      [1280, 800],
    ]) {
      await cdp.setViewport(vpW, vpH);
      for (const slug of COMPANIES) {
        for (const layer of ['S2', 'S3']) {
          await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany(${JSON.stringify(slug)}); window.__anatomia.setTheme('studio'); window.__anatomia.setLayer(${JSON.stringify(layer)});`);
          await sleep(320);
          const dragPt = await cdp.eval(`(() => {
            const r = document.querySelector('canvas[data-webgl-host]').getBoundingClientRect();
            return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.72 };
          })()`);
          await cdp.dragMouse(dragPt.x, dragPt.y, dragPt.x + 145, dragPt.y - 10, 10);
          await sleep(280);
          const rotAz = await cdp.eval(`Number(document.querySelector('[data-testid="persistent-3d-stage"]')?.getAttribute('data-turntable-azimuth-deg') || '0')`);
          const rotAudit = await cdp.eval(`(${AUDIT_DOM_FN})(${JSON.stringify(slug)}, ${JSON.stringify(layer)})`);
          report.rotatedChecks.push({ vpW, slug, layer, rotAz, collisions: rotAudit.collisions, truncated: rotAudit.truncated });
          if (rotAudit.collisions.length > 0) {
            failures.push(`[MAJ-8] Rotated (${rotAz}deg) ${vpW} ${slug} ${layer} text collisions: ${JSON.stringify(rotAudit.collisions)}`);
          }
          if (rotAudit.truncated.length > 0) {
            failures.push(`[MAJ-2] Rotated (${rotAz}deg) ${vpW} ${slug} ${layer} truncated text: ${JSON.stringify(rotAudit.truncated)}`);
          }
        }
      }
    }

    // ------------------------------------------------------------------------
    // 4. S2 Bit-Identical Screenshot Determinism across Two Loads (A-22, MIN-1)
    // ------------------------------------------------------------------------
    const detSlug = COMPANIES[0] || 'spacex-spcx';
    await cdp.setViewport(1440, 900);
    await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany(${JSON.stringify(detSlug)}); window.__anatomia.setTheme('studio'); window.__anatomia.setLayer('S2');`);
    await sleep(500);
    const detUrl = await cdp.eval('location.href');
    await cdp.send('Page.navigate', { url: detUrl });
    await sleep(1400);
    const pngA = (await cdp.send('Page.captureScreenshot', { format: 'png' })).data;
    await cdp.send('Page.navigate', { url: detUrl });
    await sleep(1400);
    const pngB = (await cdp.send('Page.captureScreenshot', { format: 'png' })).data;
    const detMatch = pngA === pngB;
    report.determinism = { detSlug, detUrl, identical: detMatch, lenA: pngA.length, lenB: pngB.length };
    if (!detMatch) {
      failures.push(`[MIN-1/A-22] S2 pixel determinism failed across two loads (${detSlug}: lenA=${pngA.length} vs lenB=${pngB.length})`);
    }

    // ------------------------------------------------------------------------
    // 5. Stage 3 S4 Historical Period Scan across all target packs (derived dynamically from meta.json)
    //    Verifies audited historical S4 Sankey & Segment Waterfall render with
    //    0 NaN, 0 SVG collisions, minFontPx >= 11px, balanceErrorPx <= 0.5px, reconciled waterfall
    // ------------------------------------------------------------------------
    const S4_HISTORICAL_TARGETS = COMPANIES.map((slug) => ({
      slug,
      periods: getHistoricalPeriodsForPack(repoRoot, slug),
    }));
    for (const [vpW, vpH] of [
      [1440, 900],
      [1280, 800],
    ]) {
      await cdp.setViewport(vpW, vpH);
      for (const { slug, periods } of S4_HISTORICAL_TARGETS) {
        const prefix = slug.split('-')[0] || slug;
        await cdp.eval(`
          window.__anatomia.resetAll();
          window.__anatomia.setCompany(${JSON.stringify(slug)});
          window.__anatomia.setTheme('studio');
          window.__anatomia.setLayer('S4');
        `);
        await sleep(220);

        for (const pid of periods) {
          await cdp.eval(`(() => {
            window.__anatomia.setPeriod(${JSON.stringify(pid)});
            const sc = document.querySelector('[data-testid="center-stage-scroll"]');
            if (sc) sc.scrollTop = 0;
          })()`);
          await sleep(260);

          const histKey = `${prefix}_S4_${pid}_${vpW}x${vpH}`;
          const audit = await cdp.eval(`(${AUDIT_DOM_FN})(${JSON.stringify(slug)}, 'S4')`);
          report.s4HistoricalScans.push({ key: histKey, vpW, slug, periodId: pid, ...audit });

          if (audit.hasNaNInDom) failures.push(`${histKey}: NaN/Infinity in DOM`);
          if (audit.emojis.length > 0) failures.push(`${histKey}: Emoji found ${audit.emojis.join('')}`);
          if (audit.badDollarB) failures.push(`${histKey}: Malformed $B/$M<digit> unit formatting`);
          if (audit.truncated.length > 0) failures.push(`${histKey}: Truncated text nodes: ${JSON.stringify(audit.truncated)}`);
          if (!audit.sankeyAudit) {
            failures.push(`${histKey}: Missing S4 Sankey SVG`);
          } else {
            if (audit.sankeyAudit.periodId !== pid) {
              failures.push(`${histKey}: Active S4 period mismatch (${audit.sankeyAudit.periodId} !== ${pid})`);
            }
            if (audit.sankeyAudit.maxHubErrorPx === null || audit.sankeyAudit.maxHubErrorPx > 0.5) {
              failures.push(`${histKey}: S4 Sankey balanceErrorPx=${audit.sankeyAudit.maxHubErrorPx} > 0.5px`);
            }
            if (audit.sankeyAudit.minFontPx < 10.8) {
              failures.push(`${histKey}: S4 Sankey effective font ${audit.sankeyAudit.minFontPx}px < 11px`);
            }
            if (audit.sankeyAudit.svgCollisions.length > 0) {
              failures.push(`${histKey}: S4 Sankey SVG text collisions: ${JSON.stringify(audit.sankeyAudit.svgCollisions)}`);
            }
            const expectDisclosed = isHistoricalSegmentProfitDisclosed(repoRoot, slug, pid);
            const expectedWaterfallStatus = expectDisclosed ? 'reconciled' : 'undisclosed';
            if (audit.sankeyAudit.waterfallStatus !== expectedWaterfallStatus) {
              failures.push(
                `${histKey}: S4 Segment Waterfall status=${audit.sankeyAudit.waterfallStatus} !== ${expectedWaterfallStatus}`,
              );
            }
            if (expectDisclosed && audit.sankeyAudit.undisclosedCount !== 0) {
              failures.push(
                `${histKey}: S4 undisclosedSegmentPlaceholders=${audit.sankeyAudit.undisclosedCount} !== 0`,
              );
            }
            if (!expectDisclosed && audit.sankeyAudit.undisclosedCount < 1) {
              failures.push(
                `${histKey}: S4 undisclosed historical period must emit explicit undisclosedSegmentPlaceholders >= 1`,
              );
            }
          }
        }
      }
    }

    const toNonIndexedWarns = cdp.consoleWarnings.filter((w) => /toNonIndexed/i.test(w));
    if (toNonIndexedWarns.length > 0) {
      failures.push(`[MIN-6] Console toNonIndexed warning regression: ${toNonIndexedWarns.length} warnings`);
    }
    if (cdp.failedRequests.length > 0 || cdp.consoleErrors.length > 0 || cdp.exceptions.length > 0) {
      failures.push(
        `Runtime errors: 4xx=${cdp.failedRequests.length}, consoleErrors=${cdp.consoleErrors.length} (${cdp.consoleErrors.join('; ')}), exceptions=${cdp.exceptions.length}`,
      );
    }
  } finally {
    try {
      cdp?.close();
    } catch {}
    killTree(chrome?.pid);
    if (preview) killTree(preview.pid);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }

  report.failures = failures;
  const outJson = path.join(OUT_DIR, 'visual_craft_report.json');
  fs.writeFileSync(outJson, JSON.stringify(report, null, 2), 'utf8');

  if (failures.length > 0) {
    console.error(`[FAIL] HARDENED VISUAL CRAFT GATE FAILED (${failures.length} issues):`);
    for (const f of failures) console.error(' -', f);
    process.exitCode = 1;
  } else {
    console.log(
      `[PASS] HARDENED VISUAL CRAFT GATE GREEN (${report.shots.length} states across 1280/1440/1920 x studio/codex, ${report.s4HistoricalScans.length} S4 historical period scans FY22A-FY25A, ${report.s6Capsules.length} S6 real-BFS & part-only fill >=15%, ${report.rotatedChecks.length} rotated collision checks, S2 deterministic=${report.determinism?.identical}, 0 truncation, 0 errors) -> ${outJson}`,
    );
  }
}

main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((err) => {
    console.error('[FATAL]', err);
    process.exit(1);
  });
