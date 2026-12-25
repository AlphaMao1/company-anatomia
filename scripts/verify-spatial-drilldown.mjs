#!/usr/bin/env node
/**
 * Company Anatomia v2.2 — Real Headless Chrome 3D Spatial Drilldown, Esc Stack & Turntable Contract Gate
 * (`scripts/verify-spatial-drilldown.mjs` — Final Stage Browser Contract Defense #2.1)
 *
 * Verifies via real Chrome CDP hardware mouse/wheel/keyboard events on `vite preview` (default port 4181)
 * across BOTH benchmark packs (`spacex-spcx` & `mixue-02097`) at 1440x900:
 *  1. Hovering 3D models on S1 / S2 / S3 / S5 sets `cursor: pointer`, highlights the assembly, and mounts
 *     both `[data-testid="hover-aiming-reticle"]` and `[data-testid="hover-telemetry-card"]`;
 *  2. Dragging (`pointer travel > 5px`) right across a clickable 3D model smoothly rotates the orthographic
 *     turntable and reveals `"视角复位"` WITHOUT misfiring a click drilldown; clicking `"视角复位"` resets to 0°;
 *  3. Regular vertical mouse wheel over the 3D `<canvas>` scrolls `.center-stage-scroll` down to 2D plates
 *     without hijacking (`A-05`);
 *  4. Real `<canvas>` mouse clicks (`travel <= 5px`) drill sequentially through EVERY spatial layer:
 *     `S1 -> S2 -> S3 -> S4` (with frozen S3 nameplate bitmap strip!) `-> S5` (via 2D Sankey node click)
 *     `-> S6` (clicking a pure 3D S5 assembly where `elementFromPoint === CANVAS`, triggering 450ms Blueprint Morph!);
 *  5. Pressing `Escape` repeatedly walks step-by-step all the way back `S6 -> S5 -> S4 -> S3 -> S2 -> S1`
 *     (and `VALUATION -> lastSpatialLayer`), with `webglContextCount === 1`, 0 console errors, 0 4xx, 0 NaN.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { spawn, execSync } from 'node:child_process';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');

const PREVIEW_PORT = Number(process.env.ANATOMIA_DRILL_PORT || 4181);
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
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        this.consoleErrors.push(msg.params.args?.map((a) => a.value ?? a.description).join(' '));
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
  async moveMouse(x, y, buttons = 0) {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: Math.round(x),
      y: Math.round(y),
      button: buttons ? 'left' : 'none',
      buttons,
    });
  }
  async clickMouse(x, y) {
    const rx = Math.round(x);
    const ry = Math.round(y);
    await this.moveMouse(rx, ry, 0);
    await sleep(45);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: rx,
      y: ry,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
    await sleep(30);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: rx,
      y: ry,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });
  }
  async dragMouse(x0, y0, x1, y1, steps = 10) {
    const sx = Math.round(x0);
    const sy = Math.round(y0);
    await this.moveMouse(sx, sy, 0);
    await sleep(35);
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
      await sleep(18);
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
    await sleep(30);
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

/**
 * Scans candidate screen coordinates on the 3D `<canvas>` until a real `mouseMoved` event
 * raycast-hits an interactive 3D mesh (`elementFromPoint(x,y).tagName === 'CANVAS'` AND
 * `[data-testid="hover-telemetry-card"]` mounts with `cursor: pointer`).
 */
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

  for (const v of vSamples) {
    for (const u of uSamples) {
      const px = Math.round(rect.left + rect.width * u);
      const py = Math.round(rect.top + rect.height * v);

      const isPureCanvas = await cdp.eval(`(() => {
        const el = document.elementFromPoint(${px}, ${py});
        return Boolean(el && el.tagName === 'CANVAS');
      })()`);
      if (!isPureCanvas) continue;

      await cdp.moveMouse(px, py);
      await sleep(95);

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

async function waitForActiveLayer(cdp, expectedLayer, timeoutMs = 1500) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const cur = await cdp.eval(`window.__anatomia?.getState()?.activeLayer ?? ''`);
    if (cur === expectedLayer) return cur;
    await sleep(45);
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
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
    });

    await cdp.send('Page.navigate', { url: targetUrl });
    await sleep(1600);

    const failures = [];
    const logs = [];
    let screenshotSaved = false;

    for (const slug of ['spacex-spcx', 'mixue-02097']) {
      await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany(${JSON.stringify(slug)}); window.__anatomia.setLayer('S1');`);
      await sleep(320);

      // 1. S1 Hover + Drag-Turntable Non-Interference + Wheel Non-Interference
      const s1Hit = await findLive3DCanvasHitPoint(cdp);
      if (!s1Hit) {
        failures.push(`[${slug}] S1: failed to raycast-hit any 3D model on <canvas>`);
        continue;
      }
      logs.push(`  [${slug}] S1 3D Hover OK @(${s1Hit.x},${s1Hit.y}) id=${s1Hit.hoveredId} -> "${s1Hit.hintText}"`);

      let s1PlaqueLeftBefore = null;
      if (slug === 'mixue-02097') {
        for (let attempt = 0; attempt < 15; attempt++) {
          s1PlaqueLeftBefore = await cdp.eval(
            `document.querySelector('[data-testid="mixue-s1-plaque-tier3_township"]')?.getBoundingClientRect()?.left ?? null`,
          );
          if (s1PlaqueLeftBefore !== null) break;
          await sleep(60);
        }
      }

      // Drag 102px (> 5px threshold) starting right on the hovered 3D model: must orbit turntable & NOT drill down!
      await cdp.dragMouse(s1Hit.x, s1Hit.y, s1Hit.x + 96, s1Hit.y - 34, 10);
      await sleep(220);
      const afterDrag = await cdp.eval(`(() => {
        const st = window.__anatomia.getState();
        const host = document.querySelector('[data-testid="persistent-3d-stage"]');
        const resetBtn = document.querySelector('[data-testid="turntable-reset-btn"]');
        const r = resetBtn ? resetBtn.getBoundingClientRect() : null;
        const pLeft = document.querySelector('[data-testid="mixue-s1-plaque-tier3_township"]')?.getBoundingClientRect()?.left ?? null;
        return {
          layer: st.activeLayer,
          azDeg: Number(host?.getAttribute('data-turntable-azimuth-deg') || '0'),
          hasResetBtn: Boolean(resetBtn),
          resetCenter: r ? [r.left + r.width / 2, r.top + r.height / 2] : null,
          plaqueLeft: pLeft,
        };
      })()`);
      if (afterDrag.layer !== 'S1' || Math.abs(afterDrag.azDeg) < 15 || !afterDrag.hasResetBtn) {
        failures.push(`[${slug}] S1 drag-turntable check failed: ${JSON.stringify(afterDrag)}`);
      } else {
        logs.push(`  [${slug}] S1 Turntable Drag OK: az=${afterDrag.azDeg}deg, layer stayed S1, reset pill visible`);
      }
      if (
        slug === 'mixue-02097' &&
        (s1PlaqueLeftBefore === null ||
          afterDrag.plaqueLeft === null ||
          Math.abs(afterDrag.plaqueLeft - s1PlaqueLeftBefore) < 4)
      ) {
        failures.push(
          `[mixue-02097] Mixue S1 DOM plaque failed to track turntable drag (before=${s1PlaqueLeftBefore}, after=${afterDrag.plaqueLeft})`,
        );
      } else if (slug === 'mixue-02097') {
        logs.push(
          `  [mixue-02097] Mixue S1 DOM Plaque Turntable Tracking PASS (${Math.round(s1PlaqueLeftBefore)}px -> ${Math.round(afterDrag.plaqueLeft)}px)`,
        );
      }

      if (afterDrag.resetCenter) {
        await cdp.clickMouse(afterDrag.resetCenter[0], afterDrag.resetCenter[1]);
        await sleep(220);
        const afterResetAz = await cdp.eval(
          `Number(document.querySelector('[data-testid="persistent-3d-stage"]')?.getAttribute('data-turntable-azimuth-deg') || '999')`,
        );
        if (afterResetAz !== 0) {
          failures.push(`[${slug}] S1 turntable reset failed: azDeg=${afterResetAz}`);
        }
      }

      // Regular vertical wheel scroll over 3D canvas must scroll center-stage-scroll down to 2D plates!
      await cdp.wheelScroll(s1Hit.x, s1Hit.y, 340);
      await sleep(260);
      const scrollDownPx = await cdp.eval(
        `document.querySelector('[data-testid="center-stage-scroll"]')?.scrollTop ?? 0`,
      );
      if (scrollDownPx < 80) {
        failures.push(`[${slug}] S1 vertical wheel hijacked! scrollTop=${scrollDownPx}px (expected >= 80px)`);
      } else {
        logs.push(`  [${slug}] S1 Vertical Wheel Scroll OK: scrollTop=${Math.round(scrollDownPx)}px`);
      }
      await cdp.eval(`document.querySelector('[data-testid="center-stage-scroll"]').scrollTop = 0;`);
      await sleep(140);

      // 2. Click S1 3D model -> Optical Push-In -> S2
      const s1ClickTarget = (await findLive3DCanvasHitPoint(cdp)) || s1Hit;
      await cdp.clickMouse(s1ClickTarget.x, s1ClickTarget.y);
      await sleep(90);
      const sawOpticalOverlayS1 = await cdp.eval(
        `Boolean(document.querySelector('[data-testid="optical-drilldown-overlay"]')) || window.__anatomia.getState().activeLayer === 'S2'`,
      );
      const layerAfterS1 = await waitForActiveLayer(cdp, 'S2');
      if (layerAfterS1 !== 'S2' || !sawOpticalOverlayS1) {
        failures.push(`[${slug}] S1 -> S2 3D click drilldown failed (layer=${layerAfterS1}, overlay=${sawOpticalOverlayS1})`);
        continue;
      }
      logs.push(`  [${slug}] S1 -> S2 3D Click Drilldown PASS`);
      await sleep(160);

      // 3. Verify S2 4-side LeaderLineOverlay card hover+click -> S3, Escape back -> S2, then 3D complex click -> S3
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
        failures.push(`[${slug}] S2: no 4-side LeaderLineOverlay callout card mounted`);
        continue;
      }
      await cdp.moveMouse(s2CardTarget.x, s2CardTarget.y);
      await sleep(80);
      await cdp.clickMouse(s2CardTarget.x, s2CardTarget.y);
      const layerAfterS2Card = await waitForActiveLayer(cdp, 'S3');
      if (layerAfterS2Card !== 'S3') {
        failures.push(`[${slug}] S2 LeaderLineOverlay card click -> S3 failed (layer=${layerAfterS2Card})`);
        continue;
      }
      logs.push(`  [${slug}] S2 4-Side LeaderLineOverlay Card Click -> S3 PASS (${s2CardTarget.id})`);
      await cdp.pressEscape();
      const backToS2 = await waitForActiveLayer(cdp, 'S2');
      if (backToS2 !== 'S2') {
        failures.push(`[${slug}] Escape S3 -> S2 before 3D complex click failed (layer=${backToS2})`);
        continue;
      }
      await sleep(160);

      const s2Hit = await findLive3DCanvasHitPoint(cdp);
      if (!s2Hit) {
        failures.push(`[${slug}] S2: failed to raycast-hit any 3D entity on <canvas>`);
        continue;
      }
      logs.push(`  [${slug}] S2 3D Hover OK @(${s2Hit.x},${s2Hit.y}) id=${s2Hit.hoveredId}`);
      await cdp.clickMouse(s2Hit.x, s2Hit.y);
      const layerAfterS2 = await waitForActiveLayer(cdp, 'S3');
      if (layerAfterS2 !== 'S3') {
        failures.push(`[${slug}] S2 -> S3 3D click drilldown failed (layer=${layerAfterS2})`);
        continue;
      }
      logs.push(`  [${slug}] S2 -> S3 3D Cutaway Complex Click Drilldown PASS`);
      await sleep(180);

      // 4. Hover S3 3D Rocket / Store (verify SpaceX S3 hover updates 2.6x Loupe + capture 1440x900 screenshot!) -> Click -> S4 (with frozen strip!)
      if (slug === 'spacex-spcx') {
        const vulcanPad = await cdp.eval(`(() => {
          const btn = document.querySelector('[data-testid="s3-pad-card-peer_vulcan"]');
          if (!btn) return null;
          const r = btn.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        })()`);
        if (vulcanPad) {
          await cdp.moveMouse(vulcanPad.x, vulcanPad.y);
          await sleep(110);
          const loupeSwitched = await cdp.eval(`(() => {
            const portal = document.querySelector('div[data-scene3d-portal-root="true"]');
            const txt = portal ? portal.innerText : '';
            const card = document.querySelector('[data-testid="hover-telemetry-card"]');
            return {
              hasVulcanLoupe: /VULCAN|BE-4|GEM-63/i.test(txt),
              hoveredId: card?.getAttribute('data-hovered-entity-id') || '',
              layer: window.__anatomia.getState().activeLayer,
            };
          })()`);
          if (!loupeSwitched.hasVulcanLoupe || loupeSwitched.hoveredId !== 'peer_vulcan' || loupeSwitched.layer !== 'S3') {
            failures.push(`[spacex-spcx] S3 hover loupe switch failed: ${JSON.stringify(loupeSwitched)}`);
          } else {
            logs.push(`  [spacex-spcx] S3 Hover Switches 2.6x Propulsion Loupe + Telemetry Card PASS (peer_vulcan)`);
          }
        }
      }

      if (slug === 'mixue-02097') {
        const mixuePlaque = await cdp.eval(`(() => {
          const el = document.querySelector('[data-testid="mixue-s3-plaque-peer_mixue"]');
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        })()`);
        if (!mixuePlaque) {
          failures.push('[mixue-02097] Mixue S3 DOM plaque peer_mixue not found');
        } else {
          await cdp.clickMouse(mixuePlaque.x, mixuePlaque.y);
          const lAfterPlaque = await waitForActiveLayer(cdp, 'S4');
          if (lAfterPlaque !== 'S4') {
            failures.push(`[mixue-02097] Mixue S3 DOM plaque click -> S4 failed (layer=${lAfterPlaque})`);
          } else {
            logs.push('  [mixue-02097] Mixue S3 DOM Plaque Click -> S4 PASS (mixue-s3-plaque-peer_mixue)');
            await cdp.pressEscape();
            await waitForActiveLayer(cdp, 'S3');
            await sleep(160);
          }
        }
      }

      const s3Hit = await findLive3DCanvasHitPoint(cdp);
      if (!s3Hit) {
        failures.push(`[${slug}] S3: failed to raycast-hit any 3D rocket/store on <canvas>`);
        continue;
      }
      logs.push(`  [${slug}] S3 3D Hover OK @(${s3Hit.x},${s3Hit.y}) id=${s3Hit.hoveredId} -> "${s3Hit.hintText}"`);

      if (SCREENSHOT_OUT && !screenshotSaved && slug === 'spacex-spcx') {
        await sleep(120);
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        fs.mkdirSync(path.dirname(SCREENSHOT_OUT), { recursive: true });
        fs.writeFileSync(SCREENSHOT_OUT, Buffer.from(shot.data, 'base64'));
        screenshotSaved = true;
        logs.push(`  [${slug}] Saved 1440x900 hover reticle + telemetry screenshot -> ${SCREENSHOT_OUT}`);
      }

      await cdp.clickMouse(s3Hit.x, s3Hit.y);
      const layerAfterS3 = await waitForActiveLayer(cdp, 'S4');
      await sleep(120);
      const s4StripCheck = await cdp.eval(`(() => {
        const strip = document.querySelector('[data-testid="s3-frozen-bitmap-strip"]');
        const img = strip ? strip.querySelector('img') : null;
        const src = img ? img.getAttribute('src') || '' : '';
        return {
          hasStrip: Boolean(strip),
          isPngDataUrl: src.startsWith('data:image/png;base64,') && src.length > 1000,
        };
      })()`);
      if (layerAfterS3 !== 'S4' || !s4StripCheck.hasStrip || !s4StripCheck.isPngDataUrl) {
        failures.push(
          `[${slug}] S3 -> S4 drilldown or frozen bitmap strip failed (layer=${layerAfterS3}, strip=${JSON.stringify(s4StripCheck)})`,
        );
        continue;
      }
      logs.push(`  [${slug}] S3 -> S4 3D Click Drilldown + Frozen S3 Nameplate Strip PASS`);

      // 5. Click S4 2D Sankey Node -> S5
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
        failures.push(`[${slug}] S4 -> S5 Sankey click drilldown failed (layer=${layerAfterS4})`);
        continue;
      }
      logs.push(`  [${slug}] S4 -> S5 2D Sankey Node Click Drilldown PASS`);
      await sleep(220);

      // 6. Click S5 PURE 3D Assembly (`elementFromPoint === CANVAS`, NOT DOM button!) -> 450ms Blueprint Morph -> S6
      const s5Hit = await findLive3DCanvasHitPoint(cdp, true);
      if (!s5Hit) {
        failures.push(`[${slug}] S5: failed to raycast-hit pure 3D assembly on <canvas>`);
        continue;
      }
      logs.push(`  [${slug}] S5 Pure 3D Hover OK @(${s5Hit.x},${s5Hit.y}) id=${s5Hit.hoveredId}`);
      await cdp.clickMouse(s5Hit.x, s5Hit.y);
      const layerAfterS5 = await waitForActiveLayer(cdp, 'S6', 1800);
      await sleep(200);
      const s6Verify = await cdp.eval(`(() => {
        const c = document.querySelector('[data-testid="s6-cutaway-canvas"]');
        const diag = window.__anatomia.getDiagnostics();
        return {
          hasCutawayCanvas: Boolean(c && c.width > 300),
          webglContextCount: diag.webglContextCount,
          passedA20: diag.matchCutMetrics?.passedA20 ?? false,
          hasNaN: diag.hasNaNInDom,
        };
      })()`);
      if (
        layerAfterS5 !== 'S6' ||
        !s6Verify.hasCutawayCanvas ||
        s6Verify.webglContextCount !== 1 ||
        !s6Verify.passedA20 ||
        s6Verify.hasNaN
      ) {
        failures.push(
          `[${slug}] S5 -> S6 pure 3D Blueprint Morph failed (layer=${layerAfterS5}, s6=${JSON.stringify(s6Verify)})`,
        );
        continue;
      }
      logs.push(`  [${slug}] S5 -> S6 Pure 3D Click -> 450ms Blueprint Morph PASS (webgl=1, A-20=true)`);

      // 7. Repeated real Escape key walk-back: S6 -> S5 -> S4 -> S3 -> S2 -> S1 (and stays S1!)
      const expectedWalkBack = ['S5', 'S4', 'S3', 'S2', 'S1', 'S1'];
      const actualWalkBack = [];
      for (const exp of expectedWalkBack) {
        await cdp.pressEscape();
        await sleep(110);
        const curL = await cdp.eval(`window.__anatomia.getState().activeLayer`);
        actualWalkBack.push(curL);
      }
      if (actualWalkBack.join('->') !== expectedWalkBack.join('->')) {
        failures.push(
          `[${slug}] Escape walk-back mismatch: got ${actualWalkBack.join('->')}, expected ${expectedWalkBack.join('->')}`,
        );
      } else {
        logs.push(`  [${slug}] Escape Full Reverse Walk-Back PASS: S6 -> ${actualWalkBack.slice(0, 5).join(' -> ')}`);
      }

      // 8. Jump S3 -> VALUATION -> Escape returns to S3
      await cdp.eval(`window.__anatomia.setLayer('S3'); window.__anatomia.setLayer('VALUATION');`);
      await sleep(100);
      await cdp.pressEscape();
      await sleep(100);
      const valReturnLayer = await cdp.eval(`window.__anatomia.getState().activeLayer`);
      if (valReturnLayer !== 'S3') {
        failures.push(`[${slug}] VALUATION Escape return failed: got ${valReturnLayer}, expected S3`);
      }
    }

    if (cdp.failedRequests.length > 0 || cdp.consoleErrors.length > 0 || cdp.exceptions.length > 0) {
      failures.push(
        `Runtime errors: 4xx=${cdp.failedRequests.length}, consoleErrors=${cdp.consoleErrors.length} (${cdp.consoleErrors.join('; ')}), exceptions=${cdp.exceptions.length}`,
      );
    }

    console.log('[SPATIAL DRILLDOWN, TURNTABLE & ESC STACK BROWSER CONTRACT]');
    for (const line of logs) console.log(line);
    console.log(
      `  4xx=${cdp.failedRequests.length}, consoleErrors=${cdp.consoleErrors.length}, exceptions=${cdp.exceptions.length}`,
    );

    if (failures.length > 0) {
      console.error('[FAIL]\n' + failures.join('\n'));
      process.exitCode = 1;
    } else {
      console.log(
        '[PASS] SpaceX & Mixue S1->S2->S3->S4->S5->S6 3D drilldown + Esc walk-back + Turntable/Wheel non-interference GREEN.',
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
}

main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((err) => {
    console.error('[FATAL]', err);
    process.exit(1);
  });
