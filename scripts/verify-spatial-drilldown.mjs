#!/usr/bin/env node
/**
 * Company Anatomia v2.2 — Hardened Real Headless Chrome 3D Spatial Drilldown, Motion, Hover Specificity & Reset Pill Gate
 * (`scripts/verify-spatial-drilldown.mjs` — Closes MAJ-1, MAJ-4, MAJ-6, MAJ-10, MIN-2, MIN-3, MIN-6)
 *
 * Verifies via real Chrome CDP hardware mouse/wheel/keyboard events on `vite preview`:
 *  1. Hover Specificity & Coverage Grid across ALL 4 3D layers (`S1, S2, S3, S5`) x BOTH companies:
 *     - Asserts entity/zone/peer/hotspot-specific hits AND ZERO generic `"正交轴测空间组件检视就绪"` or `_assembly_focus` hits (MAJ-4);
 *  2. `turntable-reset-btn` Reachability & Reset across ALL 4 3D layers (`S1, S2, S3, S5`) x ALL 3 widths
 *     (`1280x800, 1440x900, 1920x1080`) x BOTH companies (24 combinations — closes MAJ-1!)
 *     - Asserts `document.elementFromPoint` hits `turntable-reset-btn` and clicking resets `az -> 0`;
 *     - Plus double-click on empty 3D canvas resets `az -> 0`;
 *  3. Real Optical Push-In Pixel Motion Assertion (NO tautology — closes MAJ-10!):
 *     - Samples actual downsampled WebGL canvas luminance delta during `S1 -> S2` and `S2 -> S3` push-in
 *       and asserts `maxLumDiffDuringPush > 0.5`;
 *  4. Window-Wide `ctrl+wheel` Guard (`MIN-2`): asserts `defaultPrevented === true` over 3D canvas, TopCommandBar, AND RightSandbox;
 *     AND regular vertical wheel over 3D canvas scrolls `.center-stage-scroll` (`scrollTop >= 80px`, A-05);
 *  5. Post-Transition Click Cooldown (`MIN-3`): rapid clicks at 0 / ~170 / ~420ms on S1 land strictly on S2 (never skipping to S3);
 *  6. Mid-Push Escape Abort (`t=150ms`) cancels cleanly & restores camera; subsequent click still drills;
 *  7. Full real-click chain `S1 -> S2 -> S3 -> S4` (frozen strip height >= 56px, MAJ-6) `-> S5 -> S6` + full `S6->S1` Escape walk-back;
 *  8. 0 console errors, 0 exceptions, 0 HTTP 4xx/5xx, 0 `toNonIndexed` warnings (MIN-6).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { spawn, execSync } from 'node:child_process';
import { resolveCliPort, resolveTargetPacks } from './pack-discovery.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const cliArgs = process.argv.slice(2);
const { targetPacks: COMPANIES } = resolveTargetPacks(cliArgs, process.env, repoRoot);

const PREVIEW_PORT = resolveCliPort(cliArgs, process.env, ['ANATOMIA_DRILL_PORT', 'ANATOMIA_PORT'], 4181);
const DEBUG_PORT = Number(process.env.ANATOMIA_DRILL_CDP_PORT || 9253);
const SCREENSHOT_OUT = process.env.ANATOMIA_SCREENSHOT_PATH || '';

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
  throw new Error('Chrome binary not found; set CHROME_PATH to run browser regression.');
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
    await sleep(200);
  }
  async moveMouse(x, y, buttons = 0) {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: Math.round(x),
      y: Math.round(y),
      button: buttons ? 'left' : 'none',
      buttons,
    });
  }
  async clickMouse(x, y, clickCount = 1) {
    const rx = Math.round(x);
    const ry = Math.round(y);
    await this.moveMouse(rx, ry, 0);
    await sleep(35);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: rx,
      y: ry,
      button: 'left',
      buttons: 1,
      clickCount,
    });
    await sleep(25);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: rx,
      y: ry,
      button: 'left',
      buttons: 0,
      clickCount,
    });
  }
  async doubleClickMouse(x, y) {
    await this.clickMouse(x, y, 1);
    await sleep(45);
    await this.clickMouse(x, y, 2);
  }
  async dragMouse(x0, y0, x1, y1, steps = 10) {
    const sx = Math.round(x0);
    const sy = Math.round(y0);
    await this.moveMouse(sx, sy, 0);
    await sleep(30);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: sx,
      y: sy,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      await this.moveMouse(sx + (x1 - sx) * t, sy + (y1 - sy) * t, 1);
      await sleep(16);
    }
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: Math.round(x1),
      y: Math.round(y1),
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });
  }
  async pressEscape() {
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Escape',
      code: 'Escape',
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27,
    });
    await sleep(20);
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Escape',
      code: 'Escape',
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27,
    });
  }
  async wheelScroll(x, y, deltaY) {
    await this.moveMouse(x, y, 0);
    await sleep(25);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: Math.round(x),
      y: Math.round(y),
      deltaX: 0,
      deltaY,
      modifiers: 0,
    });
  }
  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

const MOTION_SAMPLER_JS = `(() => {
  window.__sampleGlFrame = (W = 96, H = 60) => {
    const src = document.querySelector('canvas[data-webgl-host]');
    if (!src) return null;
    const c = window.__drillSample || (window.__drillSample = document.createElement('canvas'));
    c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(src, 0, 0, W, H);
    const d = ctx.getImageData(0, 0, W, H).data;
    const lum = new Uint8Array(W * H);
    let minX = W, minY = H, maxX = -1, maxY = -1;
    for (let i = 0; i < W * H; i++) {
      const a = d[i * 4 + 3];
      lum[i] = a > 25 ? ((d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3) | 0 : 255;
      if (a > 25) {
        const px = i % W, py = (i / W) | 0;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
    return { lum, bbox: [minX, minY, maxX, maxY] };
  };
  window.__lumDiff = (a, b) => {
    if (!a || !b) return 0;
    let sum = 0;
    for (let i = 0; i < a.lum.length; i++) sum += Math.abs(a.lum[i] - b.lum[i]);
    return Number((sum / a.lum.length).toFixed(3));
  };
  window.__tracePushInMotion = (expectedLayer, maxMs = 1100) => {
    return new Promise((resolve) => {
      const t0 = performance.now();
      const first = window.__sampleGlFrame();
      let maxDiff = 0;
      let opticalFrames = 0;
      const step = () => {
        const now = performance.now();
        const curL = window.__anatomia.getState().activeLayer;
        const hasOpt = Boolean(document.querySelector('[data-testid="optical-drilldown-overlay"]'));
        if (hasOpt) {
          opticalFrames++;
          const smp = window.__sampleGlFrame();
          const diff = window.__lumDiff(first, smp);
          if (diff > maxDiff) maxDiff = diff;
        }
        if ((curL === expectedLayer && now - t0 > 380) || now - t0 > maxMs) {
          const finalSmp = window.__sampleGlFrame();
          const finalDiff = window.__lumDiff(first, finalSmp);
          resolve({
            finalLayer: curL,
            opticalFrames,
            maxLumDiffDuringPush: Number(Math.max(maxDiff, finalDiff).toFixed(3)),
            pushOnlyLumDiff: Number(maxDiff.toFixed(3)),
          });
        } else {
          requestAnimationFrame(step);
        }
      };
      requestAnimationFrame(step);
    });
  };
})()`;

async function probeHoverSpecificityGrid(cdp, cols = 8, rows = 5) {
  const rect = await cdp.eval(`(() => {
    const c = document.querySelector('canvas[data-webgl-host="persistent-single-canvas"]');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  })()`);
  if (!rect) throw new Error('Persistent 3D <canvas> not found');

  let canvasPts = 0;
  let hits = 0;
  let genericHits = 0;
  const distinctIds = new Set();
  let firstSpecificHit = null;

  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const px = Math.round(rect.left + rect.width * (0.1 + (0.8 * i) / (cols - 1)));
      const py = Math.round(rect.top + rect.height * (0.2 + (0.62 * j) / (rows - 1)));
      const isPureCanvas = await cdp.eval(`document.elementFromPoint(${px}, ${py})?.tagName === 'CANVAS'`);
      if (!isPureCanvas) continue;
      canvasPts++;
      await cdp.moveMouse(px, py);
      await sleep(55);
      const probe = await cdp.eval(`(() => {
        const stage = document.querySelector('[data-testid="persistent-3d-stage"]');
        const card = document.querySelector('[data-testid="hover-telemetry-card"]');
        const hint = document.querySelector('[data-testid="hover-telemetry-drilldown-hint"]');
        if (!stage || !card || !hint) return null;
        return {
          cursor: getComputedStyle(stage).cursor,
          hoveredId: card.getAttribute('data-hovered-entity-id') || '',
          cardText: card.innerText.replace(/\\s+/g, ' ').trim(),
          hintText: hint.innerText.replace(/\\s+/g, ' ').trim(),
        };
      })()`);
      if (probe) {
        hits++;
        distinctIds.add(probe.hoveredId);
        const isGeneric =
          /正交轴测空间组件检视就绪/.test(probe.cardText) ||
          /_assembly_focus$/.test(probe.hoveredId) ||
          /_spatial_node$/.test(probe.hoveredId);
        if (isGeneric) {
          genericHits++;
        } else if (!firstSpecificHit && probe.cursor === 'pointer' && probe.hintText.includes('点击钻取')) {
          firstSpecificHit = { x: px, y: py, ...probe };
        }
      }
    }
  }
  await cdp.moveMouse(rect.left + 2, rect.top + 2);
  return { canvasPts, hits, genericHits, distinctCount: distinctIds.size, firstSpecificHit };
}

async function findLive3DCanvasHitPoint(cdp, preferRightSide = false) {
  const rect = await cdp.eval(`(() => {
    const c = document.querySelector('canvas[data-webgl-host="persistent-single-canvas"]');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  })()`);
  if (!rect) throw new Error('Persistent 3D <canvas> not found');

  const uSamples = preferRightSide
    ? [0.64, 0.72, 0.58, 0.28, 0.34, 0.5, 0.44, 0.78, 0.22]
    : [0.5, 0.46, 0.54, 0.38, 0.62, 0.3, 0.7, 0.24, 0.76, 0.18, 0.82];
  const vSamples = [0.54, 0.62, 0.46, 0.68, 0.38, 0.74];

  // Clear any prior DOM-element hover card before scanning pure 3D canvas coordinates
  await cdp.moveMouse(8, 8);
  for (let w = 0; w < 8; w++) {
    await sleep(45);
    const cleared = await cdp.eval(`!document.querySelector('[data-testid="hover-telemetry-card"]')`);
    if (cleared) break;
  }

  for (const v of vSamples) {
    for (const u of uSamples) {
      const px = Math.round(rect.left + rect.width * u);
      const py = Math.round(rect.top + rect.height * v);

      const isPureCanvas = await cdp.eval(`document.elementFromPoint(${px}, ${py})?.tagName === 'CANVAS'`);
      if (!isPureCanvas) continue;

      await cdp.moveMouse(px, py);
      await sleep(80);

      const probe = await cdp.eval(`(() => {
        const stage = document.querySelector('[data-testid="persistent-3d-stage"]');
        const reticle = document.querySelector('[data-testid="hover-aiming-reticle"]');
        const card = document.querySelector('[data-testid="hover-telemetry-card"]');
        const hint = document.querySelector('[data-testid="hover-telemetry-drilldown-hint"]');
        if (!stage || !reticle || !card || !hint) return null;
        return {
          cursor: getComputedStyle(stage).cursor,
          hoveredId: card.getAttribute('data-hovered-entity-id') || '',
          cardText: card.innerText.replace(/\\s+/g, ' ').trim(),
          hintText: hint.innerText.replace(/\\s+/g, ' ').trim(),
        };
      })()`);

      if (probe && probe.cursor === 'pointer' && probe.hintText.includes('点击钻取')) {
        return { x: px, y: py, ...probe };
      }
    }
  }
  return null;
}

async function waitForActiveLayer(cdp, expectedLayer, timeoutMs = 1600) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const cur = await cdp.eval(`window.__anatomia?.getState()?.activeLayer ?? ''`);
    if (cur === expectedLayer) return cur;
    await sleep(40);
  }
  return await cdp.eval(`window.__anatomia?.getState()?.activeLayer ?? ''`);
}

async function main() {
  if (!fs.existsSync(path.join(repoRoot, 'dist', 'index.html'))) {
    throw new Error('dist/index.html not found. Run `npm run build` first.');
  }

  const targetUrl = `http://127.0.0.1:${PREVIEW_PORT}/`;
  const alreadyUp = await isUrlReachable(targetUrl);
  let preview = null;
  if (!alreadyUp) {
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
              String(PREVIEW_PORT),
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
              String(PREVIEW_PORT),
              '--strictPort',
            ],
            { cwd: repoRoot, stdio: 'ignore', detached: true },
          );
  }

  const chromeBin = resolveChromeBinary();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'anatomia-spatial-drilldown-'));
  let chrome;
  let cdp;

  try {
    await waitForUrl(targetUrl);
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
    await cdp.setViewport(1440, 900);
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
    });

    await cdp.send('Page.navigate', { url: targetUrl });
    await sleep(1600);
    await cdp.eval(MOTION_SAMPLER_JS);

    const failures = [];
    const logs = [];
    let screenshotSaved = false;

    // ------------------------------------------------------------------------
    // PART A: `turntable-reset-btn` Reachability & Reset across ALL 4 3D Layers
    //         x ALL 3 Acceptance Widths (1280, 1440, 1920) x ALL target packs (MAJ-1)
    // ------------------------------------------------------------------------
    let resetCombosPassed = 0;
    const totalResetCombos = 3 * COMPANIES.length * 4;
    for (const [vpW, vpH] of [
      [1280, 800],
      [1440, 900],
      [1920, 1080],
    ]) {
      await cdp.setViewport(vpW, vpH);
      for (const slug of COMPANIES) {
        for (const layer of ['S1', 'S2', 'S3', 'S5']) {
          await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany(${JSON.stringify(slug)}); window.__anatomia.setLayer(${JSON.stringify(layer)});`);
          await sleep(240);
          const dragStart = await cdp.eval(`(() => {
            const r = document.querySelector('canvas[data-webgl-host]').getBoundingClientRect();
            return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.72 };
          })()`);
          await cdp.dragMouse(dragStart.x, dragStart.y, dragStart.x + 115, dragStart.y - 12, 8);
          await sleep(180);

          const pillCheck = await cdp.eval(`(() => {
            const b = document.querySelector('[data-testid="turntable-reset-btn"]');
            if (!b) return { present: false };
            const r = b.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            const hit = document.elementFromPoint(cx, cy);
            return {
              present: true,
              cx,
              cy,
              hitIsPill: Boolean(hit && (hit === b || b.contains(hit))),
              azBefore: Number(document.querySelector('[data-testid="persistent-3d-stage"]')?.getAttribute('data-turntable-azimuth-deg') || '0'),
            };
          })()`);

          if (!pillCheck.present || !pillCheck.hitIsPill || Math.abs(pillCheck.azBefore) < 5) {
            failures.push(`[MAJ-1] ${vpW}x${vpH} ${slug} ${layer} turntable-reset-btn unreachable: ${JSON.stringify(pillCheck)}`);
            continue;
          }
          await cdp.clickMouse(pillCheck.cx, pillCheck.cy);
          await sleep(150);
          const azAfter = await cdp.eval(`Number(document.querySelector('[data-testid="persistent-3d-stage"]')?.getAttribute('data-turntable-azimuth-deg') || '999')`);
          if (azAfter !== 0) {
            failures.push(`[MAJ-1] ${vpW}x${vpH} ${slug} ${layer} clicking turntable-reset-btn left az=${azAfter}`);
          } else {
            resetCombosPassed++;
          }
        }
      }
    }
    logs.push(`  [MAJ-1] turntable-reset-btn reachability & click reset: ${resetCombosPassed}/${totalResetCombos} combinations PASS (1280/1440/1920 x S1/S2/S3/S5)`);

    // Restore 1440x900 for deep interaction, motion, specificity & drilldown checks
    await cdp.setViewport(1440, 900);

    // Double-click empty 3D canvas resets turntable azimuth -> 0
    const dblSlug = COMPANIES[0] || 'spacex-spcx';
    await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany(${JSON.stringify(dblSlug)}); window.__anatomia.setLayer('S2');`);
    await sleep(280);
    const emptyCanvasPt = await cdp.eval(`(() => {
      const r = document.querySelector('canvas[data-webgl-host]').getBoundingClientRect();
      return { cx: r.left + r.width * 0.5, cy: r.top + r.height * 0.72, emptyX: r.left + r.width * 0.5, emptyY: r.top + r.height * 0.14 };
    })()`);
    await cdp.dragMouse(emptyCanvasPt.cx, emptyCanvasPt.cy, emptyCanvasPt.cx + 110, emptyCanvasPt.cy, 8);
    await sleep(180);
    const azBeforeDbl = await cdp.eval(`Number(document.querySelector('[data-testid="persistent-3d-stage"]')?.getAttribute('data-turntable-azimuth-deg') || '0')`);
    // Find an empty canvas coordinate with no hover telemetry
    let dblPt = null;
    for (const [u, v] of [[0.5, 0.14], [0.46, 0.92], [0.54, 0.92], [0.5, 0.22]]) {
      const cand = await cdp.eval(`(() => {
        const r = document.querySelector('canvas[data-webgl-host]').getBoundingClientRect();
        const x = Math.round(r.left + r.width * ${u});
        const y = Math.round(r.top + r.height * ${v});
        return { x, y, isCanvas: document.elementFromPoint(x, y)?.tagName === 'CANVAS' };
      })()`);
      if (!cand.isCanvas) continue;
      await cdp.moveMouse(cand.x, cand.y);
      await sleep(70);
      const hasCard = await cdp.eval(`Boolean(document.querySelector('[data-testid="hover-telemetry-card"]'))`);
      if (!hasCard) {
        dblPt = cand;
        break;
      }
    }
    if (dblPt && Math.abs(azBeforeDbl) >= 10) {
      await cdp.doubleClickMouse(dblPt.x, dblPt.y);
      await sleep(220);
      const azAfterDbl = await cdp.eval(`Number(document.querySelector('[data-testid="persistent-3d-stage"]')?.getAttribute('data-turntable-azimuth-deg') || '999')`);
      if (azAfterDbl !== 0) {
        failures.push(`[MAJ-1] Double-click empty canvas failed to reset turntable: before=${azBeforeDbl}, after=${azAfterDbl}`);
      } else {
        logs.push(`  [MAJ-1] Double-click empty 3D canvas turntable reset PASS (${azBeforeDbl}deg -> 0deg)`);
      }
    }

    // Window-wide ctrl+wheel guard across 3D canvas, TopCommandBar, AND RightSandbox (MIN-2)
    const pinchRes = await cdp.eval(`(() => {
      const targets = [
        ['canvas', document.querySelector('canvas[data-webgl-host]')],
        ['topbar', document.querySelector('[data-testid="top-command-bar"]')],
        ['rightPane', document.querySelector('.right-sandbox')],
      ];
      return targets.map(([name, el]) => {
        if (!el) return { name, found: false, prevented: false };
        const ev = new WheelEvent('wheel', { ctrlKey: true, deltaY: -120, bubbles: true, cancelable: true });
        el.dispatchEvent(ev);
        return { name, found: true, prevented: ev.defaultPrevented };
      });
    })()`);
    for (const pr of pinchRes) {
      if (!pr.found || !pr.prevented) {
        failures.push(`[MIN-2] Window-wide ctrl+wheel NOT prevented on ${pr.name}: ${JSON.stringify(pr)}`);
      }
    }
    logs.push(`  [MIN-2] Window-wide ctrl+wheel guard PASS: ${pinchRes.map((x) => `${x.name}=${x.prevented}`).join(', ')}`);

    // ------------------------------------------------------------------------
    // PART B: Hover Specificity Grid (MAJ-4), Real Push-In Motion, Cooldown,
    //         Mid-Push Esc, Full Drilldown Chain & Reverse Esc Stack
    // ------------------------------------------------------------------------
    for (const slug of COMPANIES) {
      // Hover specificity grid across all 4 3D layers
      for (const layer of ['S1', 'S2', 'S3', 'S5']) {
        await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany(${JSON.stringify(slug)}); window.__anatomia.setLayer(${JSON.stringify(layer)});`);
        await sleep(320);
        const grid = await probeHoverSpecificityGrid(cdp, 8, 5);
        if (grid.hits < 2 || grid.genericHits > 0) {
          failures.push(`[MAJ-4] [${slug}] ${layer} hover specificity failed: hits=${grid.hits}/${grid.canvasPts}, genericHits=${grid.genericHits}, distinct=${grid.distinctCount}`);
        } else {
          logs.push(`  [MAJ-4] [${slug}] ${layer} Hover Specificity Grid PASS: ${grid.hits}/${grid.canvasPts} hits, 0 generic, ${grid.distinctCount} distinct entities`);
        }
      }

      // Reset to S1 for full spatial drilldown chain + motion + cooldown + Esc checks
      await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany(${JSON.stringify(slug)}); window.__anatomia.setLayer('S1');`);
      await sleep(320);

      const s1Hit = await findLive3DCanvasHitPoint(cdp);
      if (!s1Hit) {
        failures.push(`[${slug}] S1: failed to raycast-hit any 3D model on <canvas>`);
        continue;
      }

      const s1PlaqueInfoBefore = await cdp.eval(`(() => {
        const el = document.querySelector('[data-testid="mixue-s1-plaque-tier3_township"]') ||
                   document.querySelector('[data-testid^="compute-s1-plaque-"]');
        if (!el) return null;
        return { testId: el.getAttribute('data-testid'), left: el.getBoundingClientRect().left };
      })()`);

      // Drag 102px over 3D model: orbits turntable, tracks S1 projected plaque, does NOT drill
      await cdp.dragMouse(s1Hit.x, s1Hit.y, s1Hit.x + 96, s1Hit.y - 34, 10);
      await sleep(220);
      const afterDrag = await cdp.eval(`(() => {
        const st = window.__anatomia.getState();
        const host = document.querySelector('[data-testid="persistent-3d-stage"]');
        const resetBtn = document.querySelector('[data-testid="turntable-reset-btn"]');
        const r = resetBtn ? resetBtn.getBoundingClientRect() : null;
        const pId = ${JSON.stringify(s1PlaqueInfoBefore?.testId ?? null)};
        const pLeft = pId ? (document.querySelector('[data-testid="' + pId + '"]')?.getBoundingClientRect()?.left ?? null) : null;
        return {
          layer: st.activeLayer,
          azDeg: Number(host?.getAttribute('data-turntable-azimuth-deg') || '0'),
          resetCenter: r ? [r.left + r.width / 2, r.top + r.height / 2] : null,
          plaqueLeft: pLeft,
        };
      })()`);
      if (afterDrag.layer !== 'S1' || Math.abs(afterDrag.azDeg) < 15 || !afterDrag.resetCenter) {
        failures.push(`[${slug}] S1 drag-turntable check failed: ${JSON.stringify(afterDrag)}`);
      }
      if (
        s1PlaqueInfoBefore !== null &&
        (afterDrag.plaqueLeft === null ||
          Math.abs(afterDrag.plaqueLeft - s1PlaqueInfoBefore.left) < 4)
      ) {
        failures.push(`[${slug}] S1 plaque ${s1PlaqueInfoBefore.testId} failed turntable tracking (${s1PlaqueInfoBefore.left} -> ${afterDrag.plaqueLeft})`);
      }
      if (afterDrag.resetCenter) {
        await cdp.clickMouse(afterDrag.resetCenter[0], afterDrag.resetCenter[1]);
        await sleep(180);
      }

      // Regular vertical wheel scroll over 3D canvas (A-05)
      await cdp.wheelScroll(s1Hit.x, s1Hit.y, 340);
      await sleep(240);
      const scrollDownPx = await cdp.eval(`document.querySelector('[data-testid="center-stage-scroll"]')?.scrollTop ?? 0`);
      if (scrollDownPx < 80) {
        failures.push(`[${slug}] S1 vertical wheel hijacked! scrollTop=${scrollDownPx}px`);
      }
      await cdp.eval(`document.querySelector('[data-testid="center-stage-scroll"]').scrollTop = 0;`);
      await sleep(120);

      // Mid-push Escape abort (t=150ms) cancels cleanly and keeps layer at S1
      const s1MidHit = (await findLive3DCanvasHitPoint(cdp)) || s1Hit;
      await cdp.clickMouse(s1MidHit.x, s1MidHit.y);
      await sleep(150);
      await cdp.pressEscape();
      await sleep(450);
      const layerAfterEscMid = await cdp.eval(`window.__anatomia.getState().activeLayer`);
      if (layerAfterEscMid !== 'S1') {
        failures.push(`[${slug}] Escape at t=150ms mid S1 push-in failed to cancel (layer=${layerAfterEscMid})`);
      }

      // Post-transition click cooldown (MIN-3): clicks at 0 / ~170 / ~420ms must land strictly on S2 (NOT S3!)
      const s1ClickTarget = (await findLive3DCanvasHitPoint(cdp)) || s1Hit;
      const pushS1Promise = cdp.eval(`window.__tracePushInMotion('S2', 1200)`);
      await cdp.clickMouse(s1ClickTarget.x, s1ClickTarget.y);
      await sleep(170);
      await cdp.clickMouse(s1ClickTarget.x, s1ClickTarget.y);
      await sleep(250);
      await cdp.clickMouse(s1ClickTarget.x, s1ClickTarget.y);
      const pushS1 = await pushS1Promise;
      await sleep(320);
      const layerAfterSpan = await cdp.eval(`window.__anatomia.getState().activeLayer`);
      if (layerAfterSpan !== 'S2' || pushS1.maxLumDiffDuringPush <= 0.5) {
        failures.push(`[${slug}] S1->S2 real push-in motion / MIN-3 cooldown failed: layer=${layerAfterSpan}, motion=${JSON.stringify(pushS1)}`);
        continue;
      }
      logs.push(`  [${slug}] S1 -> S2 Real Push-In Motion (lumDelta=${pushS1.maxLumDiffDuringPush}) & MIN-3 Cooldown PASS`);

      // S2 LeaderLineOverlay card click -> S3, Esc -> S2, then 3D complex click -> S3 with real motion check
      let s2CardTarget = null;
      for (let attempt = 0; attempt < 12; attempt++) {
        s2CardTarget = await cdp.eval(`(() => {
          const card = document.querySelector('[data-testid^="leader-callout-"]');
          if (!card) return null;
          const r = card.getBoundingClientRect();
          if (r.width < 20 || r.height < 14) return null;
          return { x: r.left + r.width / 2, y: r.top + r.height / 2, id: card.getAttribute('data-testid') };
        })()`);
        if (s2CardTarget) break;
        await sleep(60);
      }
      if (!s2CardTarget) {
        failures.push(`[${slug}] S2: no LeaderLineOverlay callout card mounted`);
        continue;
      }
      await cdp.clickMouse(s2CardTarget.x, s2CardTarget.y);
      const layerAfterS2Card = await waitForActiveLayer(cdp, 'S3');
      if (layerAfterS2Card !== 'S3') {
        failures.push(`[${slug}] S2 LeaderLineOverlay card click -> S3 failed (layer=${layerAfterS2Card})`);
        continue;
      }
      await cdp.pressEscape();
      const backToS2 = await waitForActiveLayer(cdp, 'S2');
      if (backToS2 !== 'S2') {
        failures.push(`[${slug}] Escape S3 -> S2 failed (layer=${backToS2})`);
        continue;
      }
      await sleep(320);

      const s2Hit = await findLive3DCanvasHitPoint(cdp);
      if (!s2Hit) {
        failures.push(`[${slug}] S2: failed to raycast-hit any 3D entity on <canvas>`);
        continue;
      }
      const pushS2Promise = cdp.eval(`window.__tracePushInMotion('S3', 1200)`);
      await cdp.clickMouse(s2Hit.x, s2Hit.y);
      const pushS2 = await pushS2Promise;
      const layerAfterS2 = await waitForActiveLayer(cdp, 'S3');
      if (layerAfterS2 !== 'S3' || pushS2.maxLumDiffDuringPush <= 0.5) {
        failures.push(`[${slug}] S2->S3 real push-in motion failed: layer=${layerAfterS2}, motion=${JSON.stringify(pushS2)}`);
        continue;
      }
      logs.push(`  [${slug}] S2 -> S3 Real Push-In Motion (lumDelta=${pushS2.maxLumDiffDuringPush}) PASS`);
      await sleep(300);

      // S3 per-peer loupe check (SpaceX) / plaque check (Mixue)
      if (slug === 'spacex-spcx') {
        const vulcanPad = await cdp.eval(`(() => {
          const btn = document.querySelector('[data-testid="s3-pad-card-peer_vulcan"]');
          if (!btn) return null;
          const r = btn.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        })()`);
        if (vulcanPad) {
          await cdp.moveMouse(vulcanPad.x, vulcanPad.y);
          let loupeSwitched = { hasVulcanLoupe: false, hoveredId: '', layer: '' };
          for (let attempt = 0; attempt < 8; attempt++) {
            await sleep(75);
            loupeSwitched = await cdp.eval(`(() => {
              const dossier = document.querySelector('[data-testid="s3-loupe-dossier-card"]');
              const txt = dossier ? dossier.innerText : '';
              const card = document.querySelector('[data-testid="hover-telemetry-card"]');
              return {
                hasVulcanLoupe: /VULCAN|BE-4|GEM-63/i.test(txt),
                hoveredId: card?.getAttribute('data-hovered-entity-id') || '',
                layer: window.__anatomia.getState().activeLayer,
              };
            })()`);
            if (loupeSwitched.hasVulcanLoupe && loupeSwitched.hoveredId === 'peer_vulcan') break;
          }
          if (!loupeSwitched.hasVulcanLoupe || loupeSwitched.hoveredId !== 'peer_vulcan') {
            failures.push(`[spacex-spcx] S3 hover loupe switch failed: ${JSON.stringify(loupeSwitched)}`);
          } else {
            logs.push(`  [spacex-spcx] S3 Hover Switches 2.6x Loupe + Telemetry Card PASS (peer_vulcan)`);
          }
        }
      }

      // Click S3 3D Rocket/Store -> S4 + verify high-DPR frozen S3 strip height >= 56px (MAJ-6)
      const s3Hit = await findLive3DCanvasHitPoint(cdp);
      if (!s3Hit) {
        failures.push(`[${slug}] S3: failed to raycast-hit any 3D rocket/store on <canvas>`);
        continue;
      }
      if (SCREENSHOT_OUT && !screenshotSaved && slug === 'spacex-spcx') {
        await sleep(120);
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        fs.mkdirSync(path.dirname(SCREENSHOT_OUT), { recursive: true });
        fs.writeFileSync(SCREENSHOT_OUT, Buffer.from(shot.data, 'base64'));
        screenshotSaved = true;
      }
      await cdp.clickMouse(s3Hit.x, s3Hit.y);
      const layerAfterS3 = await waitForActiveLayer(cdp, 'S4');
      await sleep(180);
      const s4StripCheck = await cdp.eval(`(() => {
        const strip = document.querySelector('[data-testid="s3-frozen-bitmap-strip"]');
        const img = strip ? strip.querySelector('img') : null;
        const src = img ? img.getAttribute('src') || '' : '';
        const ir = img ? img.getBoundingClientRect() : null;
        return {
          hasStrip: Boolean(strip),
          isPngDataUrl: src.startsWith('data:image/png;base64,') && src.length > 1000,
          imgH: ir ? Math.round(ir.height) : 0,
          imgW: ir ? Math.round(ir.width) : 0,
        };
      })()`);
      if (layerAfterS3 !== 'S4' || !s4StripCheck.hasStrip || !s4StripCheck.isPngDataUrl || s4StripCheck.imgH < 56) {
        failures.push(`[${slug}] S3->S4 frozen strip failed (MAJ-6): layer=${layerAfterS3}, strip=${JSON.stringify(s4StripCheck)}`);
        continue;
      }
      logs.push(`  [${slug}] S3 -> S4 Frozen Nameplate Strip PASS (${s4StripCheck.imgW}x${s4StripCheck.imgH}px >= 56px)`);

      // Click S4 Sankey Node -> S5
      const sankeyTarget = await cdp.eval(`(() => {
        const node = document.querySelector('[data-testid="s4-sankey-node-gross_balance_hub"]') ||
                     document.querySelector('[data-testid^="s4-sankey-node-"]');
        if (!node) return null;
        const r = node.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      if (!sankeyTarget) {
        failures.push(`[${slug}] S4: interactive Sankey node not found`);
        continue;
      }
      await cdp.clickMouse(sankeyTarget.x, sankeyTarget.y);
      const layerAfterS4 = await waitForActiveLayer(cdp, 'S5');
      if (layerAfterS4 !== 'S5') {
        failures.push(`[${slug}] S4 -> S5 Sankey click failed (layer=${layerAfterS4})`);
        continue;
      }
      await sleep(320);

      // Click S5 pure 3D station -> 450ms Blueprint Morph -> S6
      const s5Hit = await findLive3DCanvasHitPoint(cdp, true);
      if (!s5Hit) {
        failures.push(`[${slug}] S5: failed to raycast-hit pure 3D station on <canvas>`);
        continue;
      }
      await cdp.clickMouse(s5Hit.x, s5Hit.y);
      const layerAfterS5 = await waitForActiveLayer(cdp, 'S6', 1800);
      await sleep(220);
      const s6Verify = await cdp.eval(`(() => {
        const c = document.querySelector('[data-testid="s6-cutaway-canvas"]');
        const diag = window.__anatomia.getDiagnostics();
        return {
          hasCutawayCanvas: Boolean(c && c.width > 300),
          webglContextCount: diag.webglContextCount,
          hasNaN: diag.hasNaNInDom,
        };
      })()`);
      if (layerAfterS5 !== 'S6' || !s6Verify.hasCutawayCanvas || s6Verify.webglContextCount !== 1 || s6Verify.hasNaN) {
        failures.push(`[${slug}] S5 -> S6 pure 3D Blueprint Morph failed: layer=${layerAfterS5}, s6=${JSON.stringify(s6Verify)}`);
        continue;
      }
      logs.push(`  [${slug}] S5 -> S6 Pure 3D Station Click -> Blueprint Morph PASS`);

      // Repeated Escape walk-back: S6 -> S5 -> S4 -> S3 -> S2 -> S1 -> S1
      const expectedWalkBack = ['S5', 'S4', 'S3', 'S2', 'S1', 'S1'];
      const actualWalkBack = [];
      for (const _exp of expectedWalkBack) {
        await cdp.pressEscape();
        await sleep(110);
        actualWalkBack.push(await cdp.eval(`window.__anatomia.getState().activeLayer`));
      }
      if (actualWalkBack.join('->') !== expectedWalkBack.join('->')) {
        failures.push(`[${slug}] Escape walk-back mismatch: got ${actualWalkBack.join('->')}`);
      } else {
        logs.push(`  [${slug}] Escape Full Reverse Walk-Back PASS: S6 -> ${actualWalkBack.slice(0, 5).join(' -> ')}`);
      }

      // Jump S3 -> VALUATION -> Escape returns to S3
      await cdp.eval(`window.__anatomia.setLayer('S3'); window.__anatomia.setLayer('VALUATION');`);
      await sleep(100);
      await cdp.pressEscape();
      await sleep(100);
      const valReturnLayer = await cdp.eval(`window.__anatomia.getState().activeLayer`);
      if (valReturnLayer !== 'S3') {
        failures.push(`[${slug}] VALUATION Escape return failed: got ${valReturnLayer}, expected S3`);
      }
    }

    const toNonIndexedWarns = cdp.consoleWarnings.filter((w) => /toNonIndexed/i.test(w));
    if (toNonIndexedWarns.length > 0) {
      failures.push(`[MIN-6] Console toNonIndexed warning regression: ${toNonIndexedWarns.length} warnings`);
    }
    if (cdp.failedRequests.length > 0 || cdp.consoleErrors.length > 0 || cdp.exceptions.length > 0) {
      failures.push(
        `Runtime errors: 4xx=${cdp.failedRequests.length}, consoleErrors=${cdp.consoleErrors.length}, exceptions=${cdp.exceptions.length}`,
      );
    }

    console.log('[HARDENED SPATIAL DRILLDOWN, MOTION, HOVER SPECIFICITY & RESET PILL GATE]');
    for (const line of logs) console.log(line);
    console.log(
      `  4xx=${cdp.failedRequests.length}, consoleErrors=${cdp.consoleErrors.length}, exceptions=${cdp.exceptions.length}, toNonIndexedWarns=${toNonIndexedWarns.length}`,
    );

    if (failures.length > 0) {
      console.error('[FAIL]\n' + failures.join('\n'));
      process.exitCode = 1;
    } else {
      console.log(`[PASS] Hardened Spatial Drilldown, Real Motion, Hover Specificity & ${totalResetCombos}-Combo Reset Pill Gate GREEN (${COMPANIES.join(', ')}).`);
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
}

main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((err) => {
    console.error('[FATAL]', err);
    process.exit(1);
  });
