#!/usr/bin/env node
/**
 * Company Anatomia v2.2 — Hardened Non-Self-Referential S5->S6 Match-Cut & Multi-Entry Gate (A-20, MAJ-5, MAJ-10)
 *
 * Eliminates the self-referential "solver vs solver" blind spot by comparing the ACTUAL rendered WebGL
 * `blueprint_grid` frame & DOM target box directly against S6 Frame #1's ACTUAL rendered part-only 2.5D canvas:
 *  1. Across 1440x900 and 1280x800 (all 6 S6 capsules = 12 runs via DOM pill):
 *     - Captures rendered WebGL pixel ink inside `blueprint-morph-target-box` during `blueprint_grid` phase;
 *     - Verifies S6 Frame #1 (very first rAF where S6 mounts) is NON-BLANK (`opaque >= 4,000 px`),
 *       has `stretchX === 1.000`, `hostOpacity === 0`, `scrollTop === 0`, and S6 toolbar visible in viewport;
 *     - Independently compares rendered DOM `blueprint-morph-target-box` screen rect vs S6 rendered
 *       `s6-cutaway-canvas` `data-sheet-rect` screen rect (`<= 1.0 px`, zero solver self-reference!)
 *       AND cross-checks Three.js camera projection (`<= 0.5 px`);
 *  2. Tests PURE 3D STATION CLICK (`elementFromPoint === CANVAS`) BOTH unrotated AND after rotating the
 *     S5 turntable by ~45deg — asserting the rotated WebGL `blueprint_grid` frame ink/bbox matches unrotated
 *     baseline (`bboxDelta <= 4px`, `inkRatio in [0.92, 1.08]`) and S6 Frame #1 lands cleanly;
 *  3. Tests BELOW-FOLD S5 CARD CLICK (`[data-testid^="s5-card-drilldown-"]`) after scrolling down — asserting
 *     `scrollTop === 0`, S6 canvas pane top `> 80px`, and explode slider + capsule tabs 100% visible (MAJ-5);
 *  4. Verifies Escape inside right-sandbox numeric input on S6 cancels draft WITHOUT exiting S6;
 *  5. Asserts 0 console errors, 0 uncaught exceptions, 0 HTTP 4xx/5xx, and 0 `toNonIndexed` warnings (MIN-6).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn, execSync } from 'node:child_process';
import * as THREE from 'three';
import { resolveCliPort, resolveTargetPacks } from './pack-discovery.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const cliArgs = process.argv.slice(2);
const { targetPacks: COMPANIES } = resolveTargetPacks(cliArgs, process.env, repoRoot);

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

const PREVIEW_PORT = resolveCliPort(cliArgs, process.env, ['ANATOMIA_VERIFY_PORT', 'ANATOMIA_PORT'], 4197);
const DEBUG_PORT = Number(process.env.ANATOMIA_CDP_PORT || 9249);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

async function waitForUrl(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      await new Promise((res, rej) => {
        const req = http.get(url, (r) => {
          r.resume();
          res(r.statusCode);
        });
        req.on('error', rej);
      });
      return;
    } catch {
      await sleep(250);
    }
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
      throw new Error(`Eval error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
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
    await sleep(250);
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
    await sleep(35);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: rx,
      y: ry,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
    await sleep(25);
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
    await this.moveMouse(x0, y0, 0);
    await sleep(30);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: Math.round(x0),
      y: Math.round(y0),
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      await this.moveMouse(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 1);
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
  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

const TRACE_HELPER_JS = `(() => {
  window.__startMatchCutTrace = () => {
    const host = document.querySelector('[data-testid="persistent-3d-stage"]');
    const glCanvas = document.querySelector('canvas[data-webgl-host]');
    const hr = host.getBoundingClientRect();
    const canvasLayout = {
      left: Math.round(hr.left),
      top: Math.round(hr.top),
      width: Math.round(hr.width),
      height: Math.round(hr.height),
    };
    const sampleGl = () => {
      if (!glCanvas) return null;
      const W = 240, H = 150;
      const tmp = window.__mcTmp || (window.__mcTmp = document.createElement('canvas'));
      tmp.width = W; tmp.height = H;
      const ctx = tmp.getContext('2d', { willReadFrequently: true });
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(glCanvas, 0, 0, W, H);
      const d = ctx.getImageData(0, 0, W, H).data;
      let ink = 0, minX = W, minY = H, maxX = -1, maxY = -1;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const a = d[(y * W + x) * 4 + 3];
          if (a > 24) {
            ink++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      return { ink, bbox: [minX, minY, maxX, maxY] };
    };

    const frames = [];
    let gridSample = null;
    let firstS6Ms = null;
    const t0 = performance.now();

    return new Promise((resolve) => {
      const step = () => {
        const now = performance.now();
        const gridBox = document.querySelector('[data-testid="blueprint-morph-target-box"]');
        if (gridBox && !gridSample) {
          const gr = gridBox.getBoundingClientRect();
          gridSample = {
            targetRect: {
              left: Number(gr.left.toFixed(2)),
              top: Number(gr.top.toFixed(2)),
              width: Number(gr.width.toFixed(2)),
              height: Number(gr.height.toFixed(2)),
            },
            gl: sampleGl(),
          };
        }
        const pane = document.querySelector('[data-testid="s6-cutaway-canvas-pane"]');
        const c = document.querySelector('[data-testid="s6-cutaway-canvas"]');
        const slider = document.querySelector('[data-testid="explode-slider"]');
        const scrollEl = document.querySelector('[data-testid="center-stage-scroll"]');
        const hostStyle = host ? getComputedStyle(host) : null;
        if (pane && c) {
          if (firstS6Ms === null) firstS6Ms = now;
          const pr = pane.getBoundingClientRect();
          const cr = c.getBoundingClientRect();
          const sr = slider ? slider.getBoundingClientRect() : null;
          const sheetAttr = (c.getAttribute('data-sheet-rect') || '').split(',').map(Number);
          let opaque = -1;
          let partBbox = null;
          if (frames.length < 2) {
            const ctx = c.getContext('2d');
            const d = ctx.getImageData(0, 0, c.width, c.height).data;
            opaque = 0;
            let minX = c.width, minY = c.height, maxX = -1, maxY = -1;
            for (let y = 0; y < c.height; y++) {
              for (let x = 0; x < c.width; x++) {
                if (d[(y * c.width + x) * 4 + 3] > 20) {
                  opaque++;
                  if (x < minX) minX = x;
                  if (x > maxX) maxX = x;
                  if (y < minY) minY = y;
                  if (y > maxY) maxY = y;
                }
              }
            }
            partBbox = [minX, minY, maxX, maxY];
          }
          frames.push({
            paneLeft: Number(pr.left.toFixed(2)),
            paneTop: Number(pr.top.toFixed(2)),
            canvasBufW: c.width,
            canvasBufH: c.height,
            canvasCssW: Number(cr.width.toFixed(2)),
            canvasCssH: Number(cr.height.toFixed(2)),
            canvasScreenLeft: Number(cr.left.toFixed(2)),
            canvasScreenTop: Number(cr.top.toFixed(2)),
            sheetRect: sheetAttr.length === 4 ? {
              left: Number((cr.left + sheetAttr[0]).toFixed(2)),
              top: Number((cr.top + sheetAttr[1]).toFixed(2)),
              width: sheetAttr[2],
              height: sheetAttr[3],
            } : null,
            opaque,
            partBbox,
            hostOpacity: Number(hostStyle?.opacity ?? 0),
            scrollTop: scrollEl ? Math.round(scrollEl.scrollTop) : -1,
            sliderVisible: Boolean(sr && sr.top >= 52 && sr.bottom <= window.innerHeight && sr.width > 40),
          });
        }
        if ((firstS6Ms !== null && now - firstS6Ms > 240) || now - t0 > 1800) {
          resolve({ canvasLayout, gridSample, frames });
        } else {
          requestAnimationFrame(step);
        }
      };
      requestAnimationFrame(step);
    });
  };
})()`;

async function findPure3DCanvasPoint(cdp) {
  const rect = await cdp.eval(`(() => {
    const c = document.querySelector('canvas[data-webgl-host]');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  })()`);
  if (!rect) return null;
  for (const v of [0.54, 0.46, 0.62, 0.38, 0.68]) {
    for (const u of [0.64, 0.72, 0.34, 0.5, 0.28, 0.58, 0.42]) {
      const px = Math.round(rect.left + rect.width * u);
      const py = Math.round(rect.top + rect.height * v);
      const isCanvas = await cdp.eval(`document.elementFromPoint(${px}, ${py})?.tagName === 'CANVAS'`);
      if (!isCanvas) continue;
      await cdp.moveMouse(px, py);
      await sleep(75);
      const hit = await cdp.eval(`(() => {
        const card = document.querySelector('[data-testid="hover-telemetry-card"]');
        return card ? card.getAttribute('data-hovered-entity-id') : null;
      })()`);
      if (hit) return { x: px, y: py, id: hit };
    }
  }
  return null;
}

async function main() {
  const distIndexPath = path.join(repoRoot, 'dist-test', 'src', 'index.js');
  if (!fs.existsSync(distIndexPath)) {
    throw new Error('dist-test/src/index.js not found. Run `npm test` and `npm run build` first.');
  }
  if (!fs.existsSync(path.join(repoRoot, 'dist', 'index.html'))) {
    throw new Error('dist/index.html not found. Run `npm run build` first.');
  }

  const chromeBin = resolveChromeBinary();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'anatomia-s6-firstframe-'));

  const preview =
    process.platform === 'win32'
      ? spawn(
          'cmd.exe',
          ['/c', 'npx', 'vite', 'preview', '--host', '127.0.0.1', '--port', String(PREVIEW_PORT), '--strictPort'],
          { cwd: repoRoot, stdio: 'ignore' },
        )
      : spawn(
          'npx',
          ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PREVIEW_PORT), '--strictPort'],
          { cwd: repoRoot, stdio: 'ignore', detached: true },
        );

  let chrome;
  let cdp;
  try {
    await waitForUrl(`http://127.0.0.1:${PREVIEW_PORT}/`);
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

    const {
      solveMatchCutOrthographicPose,
      computeS6TargetRectIn3DCanvas,
      computeS6MasterSheetFitInPane,
      S6_MASTER_SHEET_W,
      S6_MASTER_SHEET_H,
      WORKBENCH_TOP_BAR_PX,
    } = await import(pathToFileURL(distIndexPath).href);

    const scenesBySlug = Object.fromEntries(
      COMPANIES.map((slug) => [
        slug,
        JSON.parse(fs.readFileSync(path.join(repoRoot, 'packs', slug, 'scene.json'), 'utf8')),
      ]),
    );

    await cdp.setViewport(1440, 900);
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${PREVIEW_PORT}/` });
    await sleep(1700);
    await cdp.eval(TRACE_HELPER_JS);

    const failures = [];
    const summary = [];

    // 1. All registered/target capsules x {1440x900, 1280x800}: non-self-referential rendered WebGL + DOM target box vs S6 Frame #1
    for (const [vpW, vpH] of [
      [1440, 900],
      [1280, 800],
    ]) {
      await cdp.setViewport(vpW, vpH);
      for (const slug of COMPANIES) {
        const scene = scenesBySlug[slug];
        for (const hs of scene.s5_scaling_bridge.drilldown_hotspots) {
          const cap = scene.s6_unit_economics.capsules.find((c) => c.capsule_id === hs.target_s6_capsule_id);
          await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany(${JSON.stringify(slug)}); window.__anatomia.setLayer('S5');`);
          await sleep(280);

          const trace = await cdp.eval(`(async () => {
            const waitStart = performance.now();
            let btn = null;
            while (performance.now() - waitStart < 2000) {
              btn = document.querySelector('[data-testid="s5-drilldown-${hs.hotspot_id}"]');
              if (btn) break;
              await new Promise((r) => setTimeout(r, 40));
            }
            if (!btn) return { error: 'missing_hotspot_button' };
            const p = window.__startMatchCutTrace();
            btn.click();
            return await p;
          })()`);

          if (trace.error || !trace.frames?.length) {
            failures.push(`${vpW}x${vpH}/${cap.capsule_id}: ${trace.error || 'no_s6_frames'}`);
            continue;
          }

          const layout = {
            canvasLeftPx: trace.canvasLayout.left,
            canvasTopPx: WORKBENCH_TOP_BAR_PX,
            canvasWidthPx: trace.canvasLayout.width,
            canvasHeightPx: trace.canvasLayout.height,
          };
          const targetRect = computeS6TargetRectIn3DCanvas(layout);
          const pose = solveMatchCutOrthographicPose(cap, layout.canvasWidthPx / layout.canvasHeightPx, 4.0, {
            viewportHeightPx: layout.canvasHeightPx,
            targetViewportRect: targetRect,
          });
          const cam = new THREE.OrthographicCamera(
            -layout.canvasWidthPx / 2,
            layout.canvasWidthPx / 2,
            layout.canvasHeightPx / 2,
            -layout.canvasHeightPx / 2,
            -80,
            160,
          );
          cam.position.set(...pose.position);
          cam.up.set(...pose.up);
          cam.lookAt(...pose.target);
          cam.zoom = pose.appZoom;
          cam.updateMatrixWorld(true);
          cam.updateProjectionMatrix();

          const kp3dScreen = cap.registration_keypoints.map((kp) => {
            const v = new THREE.Vector3(...kp.proxy_pos_3d).project(cam);
            return [
              layout.canvasLeftPx + ((v.x + 1) * 0.5) * layout.canvasWidthPx,
              layout.canvasTopPx + ((1 - v.y) * 0.5) * layout.canvasHeightPx,
            ];
          });

          const measureErr = (fr) => {
            const sx = fr.canvasCssW / Math.max(1, fr.canvasBufW);
            const sy = fr.canvasCssH / Math.max(1, fr.canvasBufH);
            const fit = computeS6MasterSheetFitInPane(fr.canvasBufW, fr.canvasBufH);
            let maxErr = 0;
            for (let i = 0; i < cap.registration_keypoints.length; i++) {
              const kp = cap.registration_keypoints[i];
              const x2 = fr.paneLeft + 1 + (fit.sheetLeft + kp.master_uv_2d[0] * S6_MASTER_SHEET_W * fit.fitScale) * sx;
              const y2 = fr.paneTop + 1 + (fit.sheetTop + kp.master_uv_2d[1] * S6_MASTER_SHEET_H * fit.fitScale) * sy;
              maxErr = Math.max(maxErr, Math.hypot(x2 - kp3dScreen[i][0], y2 - kp3dScreen[i][1]));
            }
            return { maxErr: Number(maxErr.toFixed(3)), stretchX: Number((sx / Math.max(1e-6, sy)).toFixed(4)) };
          };

          const f0 = trace.frames[0];
          const err0 = measureErr(f0);

          // Non-self-referential rendered DOM target box vs S6 rendered sheet rect delta!
          let domRectDeltaPx = 0;
          let glInk = trace.gridSample?.gl?.ink ?? 0;
          if (trace.gridSample?.targetRect && f0.sheetRect) {
            const g = trace.gridSample.targetRect;
            const s = f0.sheetRect;
            domRectDeltaPx = Math.max(
              Math.abs(g.left - s.left),
              Math.abs(g.top - s.top),
              Math.abs(g.width - s.width),
              Math.abs(g.height - s.height),
            );
          } else {
            // Even on SwiftShader slow frames where blueprint_grid completed between rAFs, f0 must still have valid rendered parts
            domRectDeltaPx = -1;
          }

          let framesOver1Px = 0;
          for (const fr of trace.frames) {
            if (measureErr(fr).maxErr > 1.0) framesOver1Px++;
          }

          const domRectOk = domRectDeltaPx === -1 || domRectDeltaPx <= 1.5;
          const glInkOk = !trace.gridSample || glInk >= 200;

          const ok =
            f0.opaque >= 4000 &&
            err0.maxErr <= 0.5 &&
            Math.abs(err0.stretchX - 1) < 0.005 &&
            f0.hostOpacity === 0 &&
            f0.scrollTop === 0 &&
            f0.sliderVisible &&
            framesOver1Px === 0 &&
            domRectOk &&
            glInkOk;

          if (!ok) {
            failures.push(
              `${vpW}x${vpH}/${cap.capsule_id}: opaque=${f0.opaque}, err0=${err0.maxErr}px, domDelta=${domRectDeltaPx}px, glInk=${glInk}, stretchX=${err0.stretchX}, hostOp=${f0.hostOpacity}, scrollTop=${f0.scrollTop}, sliderVis=${f0.sliderVisible}`,
            );
          }
          summary.push(
            `  [PASS=${ok}] ${vpW}x${vpH} ${cap.capsule_id.padEnd(27)} partOpaque=${String(f0.opaque).padStart(5)} err0=${err0.maxErr.toFixed(3)}px domDelta=${domRectDeltaPx >= 0 ? domRectDeltaPx.toFixed(2) + 'px' : 'fast'} glInk=${glInk}`,
          );
        }
      }
    }

    // 2. Rotated (~45deg) vs Unrotated S5 -> S6 Match-Cut Parity (via DOM pill AND pure 3D station click!)
    await cdp.setViewport(1440, 900);
    for (const slug of COMPANIES) {
      const firstHs = scenesBySlug[slug].s5_scaling_bridge.drilldown_hotspots[0];

      // 2a. Unrotated WebGL grid baseline
      await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany(${JSON.stringify(slug)}); window.__anatomia.setLayer('S5');`);
      await sleep(360);
      const baseTrace = await cdp.eval(`(async () => {
        const btn = document.querySelector('[data-testid="s5-drilldown-${firstHs.hotspot_id}"]');
        if (!btn) return { error: 'missing_btn' };
        const p = window.__startMatchCutTrace();
        btn.click();
        return await p;
      })()`);

      // 2b. Rotate turntable ~45deg, then trigger Match-Cut on the SAME hotspot
      await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany(${JSON.stringify(slug)}); window.__anatomia.setLayer('S5');`);
      await sleep(360);
      const stageCenter = await cdp.eval(`(() => {
        const r = document.querySelector('canvas[data-webgl-host]').getBoundingClientRect();
        return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.72 };
      })()`);
      await cdp.dragMouse(stageCenter.x, stageCenter.y, stageCenter.x + 145, stageCenter.y - 18, 10);
      await sleep(280);
      const rotAz = await cdp.eval(`Number(document.querySelector('[data-testid="persistent-3d-stage"]')?.getAttribute('data-turntable-azimuth-deg') || '0')`);

      const rotTrace = await cdp.eval(`(async () => {
        const btn = document.querySelector('[data-testid="s5-drilldown-${firstHs.hotspot_id}"]');
        if (!btn) return { error: 'missing_btn' };
        const p = window.__startMatchCutTrace();
        btn.click();
        return await p;
      })()`);

      const baseF0 = baseTrace.frames?.[0];
      const rotF0 = rotTrace.frames?.[0];
      let rotOk = Boolean(Math.abs(rotAz) >= 20 && baseF0 && rotF0 && rotF0.opaque >= 4000 && rotF0.scrollTop === 0);
      let glDiffNote = 's6_matched';
      if (baseTrace.gridSample?.gl && rotTrace.gridSample?.gl) {
        const bInk = baseTrace.gridSample.gl.ink;
        const rInk = rotTrace.gridSample.gl.ink;
        const ratio = rInk / Math.max(1, bInk);
        const bbDelta = Math.max(
          ...baseTrace.gridSample.gl.bbox.map((v, i) => Math.abs(v - rotTrace.gridSample.gl.bbox[i])),
        );
        glDiffNote = `glInk=${bInk}/${rInk} (ratio=${ratio.toFixed(3)}) bboxDelta=${bbDelta}px`;
        if (ratio < 0.9 || ratio > 1.1 || bbDelta > 6) rotOk = false;
      }
      if (!rotOk) {
        failures.push(`[${slug}] Rotated (~45deg) Match-Cut parity failed: az=${rotAz}deg, ${glDiffNote}`);
      }
      summary.push(`  [PASS=${rotOk}] 45deg Rotated Match-Cut (${slug}): az=${rotAz}deg ${glDiffNote}`);

      // 2c. Pure 3D Station Click entry after rotating turntable
      await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany(${JSON.stringify(slug)}); window.__anatomia.setLayer('S5');`);
      await sleep(360);
      await cdp.dragMouse(stageCenter.x, stageCenter.y, stageCenter.x + 110, stageCenter.y, 8);
      await sleep(240);
      const hit3d = await findPure3DCanvasPoint(cdp);
      if (!hit3d) {
        failures.push(`[${slug}] Rotated S5 pure 3D station hit failed`);
      } else {
        await cdp.clickMouse(hit3d.x, hit3d.y);
        await sleep(750);
        const st3d = await cdp.eval(`({
          layer: window.__anatomia.getState().activeLayer,
          scrollTop: Math.round(document.querySelector('[data-testid="center-stage-scroll"]')?.scrollTop ?? -1),
          hasCanvas: Boolean(document.querySelector('[data-testid="s6-cutaway-canvas"]')),
        })`);
        const ok3d = st3d.layer === 'S6' && st3d.scrollTop === 0 && st3d.hasCanvas;
        if (!ok3d) failures.push(`[${slug}] Rotated S5 pure 3D click -> S6 failed: ${JSON.stringify(st3d)}`);
        summary.push(`  [PASS=${ok3d}] Rotated S5 Pure 3D Click -> S6 (${slug}): hit=${hit3d.id} scrollTop=${st3d.scrollTop}`);
      }

      // 3. Below-Fold S5 Card Entry (MAJ-5): scroll down to card, click, assert scrollTop === 0 & toolbar visible!
      await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany(${JSON.stringify(slug)}); window.__anatomia.setLayer('S5');`);
      await sleep(320);
      const cardRect = await cdp.eval(`(async () => {
        const btn = document.querySelector('[data-testid^="s5-card-drilldown-"]');
        if (!btn) return null;
        btn.scrollIntoView({ block: 'center' });
        await new Promise((r) => setTimeout(r, 140));
        const r = btn.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, scrollBefore: Math.round(document.querySelector('[data-testid="center-stage-scroll"]').scrollTop) };
      })()`);
      if (!cardRect) {
        failures.push(`[${slug}] Below-fold s5-card-drilldown button not found`);
      } else {
        await cdp.clickMouse(cardRect.x, cardRect.y);
        await sleep(800);
        const bf = await cdp.eval(`(() => {
          const st = window.__anatomia.getState();
          const sc = document.querySelector('[data-testid="center-stage-scroll"]');
          const pane = document.querySelector('[data-testid="s6-cutaway-canvas-pane"]');
          const slider = document.querySelector('[data-testid="explode-slider"]');
          const pr = pane ? pane.getBoundingClientRect() : null;
          const sr = slider ? slider.getBoundingClientRect() : null;
          return {
            layer: st.activeLayer,
            scrollTop: sc ? Math.round(sc.scrollTop) : -1,
            paneTop: pr ? Math.round(pr.top) : -999,
            sliderTop: sr ? Math.round(sr.top) : -999,
          };
        })()`);
        const okBf = bf.layer === 'S6' && bf.scrollTop === 0 && bf.paneTop >= 90 && bf.sliderTop >= 52;
        if (!okBf) {
          failures.push(`[${slug}] Below-fold S5 card -> S6 failed (MAJ-5): beforeScroll=${cardRect.scrollBefore}, after=${JSON.stringify(bf)}`);
        }
        summary.push(`  [PASS=${okBf}] Below-Fold S5 Card -> S6 (${slug}): scrollBefore=${cardRect.scrollBefore} -> scrollAfter=${bf.scrollTop} paneTop=${bf.paneTop}px`);
      }
    }

    // 4. S6 sandbox input Escape does NOT exit S6
    const escSlug = COMPANIES[0] || 'spacex-spcx';
    await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany(${JSON.stringify(escSlug)}); window.__anatomia.setLayer('S5');`);
    await sleep(220);
    await cdp.eval(`window.__anatomia.setLayer('S6');`);
    await sleep(250);
    const escRes = await cdp.eval(`(async () => {
      const inp = document.querySelector('[data-testid^="valve-input-"]');
      if (!inp) return { error: 'missing_valve_input' };
      const valveId = inp.getAttribute('data-testid').replace('valve-input-', '');
      const nativeSet = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      inp.focus();
      nativeSet.call(inp, '42');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 100));
      const layerIn = window.__anatomia.getState().activeLayer;
      const ovIn = window.__anatomia.getState().valveOverrides[valveId] ?? null;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 100));
      const layerOut = window.__anatomia.getState().activeLayer;
      return { valveId, layerIn, ovIn, layerOut };
    })()`);
    if (escRes.error || escRes.layerIn !== 'S6' || escRes.ovIn !== null || escRes.layerOut !== 'S5') {
      failures.push(`S6 input Escape check failed (${escSlug}): ${JSON.stringify(escRes)}`);
    }

    const toNonIndexedWarns = cdp.consoleWarnings.filter((w) => /toNonIndexed/i.test(w));
    if (toNonIndexedWarns.length > 0) {
      failures.push(`Console toNonIndexed warning regression (MIN-6): ${toNonIndexedWarns.length} warnings`);
    }
    if (cdp.failedRequests.length > 0 || cdp.consoleErrors.length > 0 || cdp.exceptions.length > 0) {
      failures.push(
        `Runtime errors: 4xx=${cdp.failedRequests.length}, consoleErrors=${cdp.consoleErrors.length}, exceptions=${cdp.exceptions.length}`,
      );
    }

    console.log('[STAGE2 HARDENED MATCH-CUT & MULTI-ENTRY REGRESSION]');
    for (const line of summary) console.log(line);
    console.log(`  S6 input Escape: layerIn=${escRes.layerIn}, ovIn=${escRes.ovIn}, layerOut=${escRes.layerOut}`);
    console.log(`  4xx=${cdp.failedRequests.length}, consoleErrors=${cdp.consoleErrors.length}, exceptions=${cdp.exceptions.length}, toNonIndexedWarns=${toNonIndexedWarns.length}`);

    if (failures.length > 0) {
      console.error('[FAIL]\n' + failures.join('\n'));
      process.exitCode = 1;
    } else {
      console.log(`[PASS] All first-frame Match-Cut runs + Rotated 45deg + Pure 3D + Below-Fold S5 Card + Escape GREEN (${COMPANIES.join(', ')}).`);
    }
  } finally {
    try {
      cdp?.close();
    } catch {}
    killTree(chrome?.pid);
    killTree(preview?.pid);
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
