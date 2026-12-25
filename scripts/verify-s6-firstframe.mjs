#!/usr/bin/env node
/**
 * Company Anatomia v2.2 — Real Headless Chrome First-Frame Match-Cut Regression Test (A-20, N1)
 *
 * Verifies on real `vite preview` + Chrome CDP across BOTH 1440x900 and 1280x800 (all 6 S6 capsules = 12 runs):
 *  1. S6 Frame #1 (the VERY FIRST rAF frame where S6 mounts after S5 drilldown) is NON-BLANK (opaque >= 4,000 px);
 *  2. Canvas backing buffer matches CSS box 1:1 on Frame #1 (`stretchX === 1.0000`, zero 300x150 default);
 *  3. 3D end-frame (`THREE.OrthographicCamera`) vs S6 Frame #1 keypoint screen error <= 0.5 px (0 frames > 1 px);
 *  4. 3D canvas host drops immediately to opacity 0 on cutaway_settle (zero 168px shifted ghosting);
 *  5. Pressing Escape inside a right-sandbox numeric input on S6 cancels the draft WITHOUT exiting S6.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn, execSync } from 'node:child_process';
import * as THREE from 'three';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');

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

const PREVIEW_PORT = Number(process.env.ANATOMIA_VERIFY_PORT || 4197);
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
          } catch (e) {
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
  close() {
    try {
      this.ws.close();
    } catch {}
  }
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

    const scenesBySlug = {
      'spacex-spcx': JSON.parse(fs.readFileSync(path.join(repoRoot, 'packs/spacex-spcx/scene.json'), 'utf8')),
      'mixue-02097': JSON.parse(fs.readFileSync(path.join(repoRoot, 'packs/mixue-02097/scene.json'), 'utf8')),
    };

    await cdp.setViewport(1440, 900);
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${PREVIEW_PORT}/` });
    await sleep(1800);

    const failures = [];
    const summary = [];

    for (const [vpW, vpH] of [
      [1440, 900],
      [1280, 800],
    ]) {
      await cdp.setViewport(vpW, vpH);
      for (const slug of ['spacex-spcx', 'mixue-02097']) {
        const scene = scenesBySlug[slug];
        for (const hs of scene.s5_scaling_bridge.drilldown_hotspots) {
          const cap = scene.s6_unit_economics.capsules.find((c) => c.capsule_id === hs.target_s6_capsule_id);
          await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany(${JSON.stringify(slug)}); window.__anatomia.setLayer('S5');`);
          await sleep(250);

          const trace = await cdp.eval(`(async () => {
            const waitStart = performance.now();
            let btn = null;
            while (performance.now() - waitStart < 2000) {
              btn = document.querySelector('[data-testid="s5-drilldown-${hs.hotspot_id}"]');
              if (btn) break;
              await new Promise((r) => setTimeout(r, 40));
            }
            const host = document.querySelector('[data-testid="persistent-3d-stage"]');
            const hr = host.getBoundingClientRect();
            const canvasLayout = {
              left: Math.round(hr.left),
              top: Math.round(hr.top),
              width: Math.round(hr.width),
              height: Math.round(hr.height),
            };
            if (!btn) return { error: 'missing_hotspot_button' };
            const frames = [];
            let firstS6Ms = null;
            const t0 = performance.now();
            btn.click();

            return await new Promise((resolve) => {
              const step = () => {
                const now = performance.now();
                const pane = document.querySelector('[data-testid="s6-cutaway-canvas-pane"]');
                const c = document.querySelector('[data-testid="s6-cutaway-canvas"]');
                const hostStyle = host ? getComputedStyle(host) : null;
                if (pane && c) {
                  if (firstS6Ms === null) firstS6Ms = now;
                  const pr = pane.getBoundingClientRect();
                  const cr = c.getBoundingClientRect();
                  let opaque = -1;
                  if (frames.length < 2) {
                    const ctx = c.getContext('2d');
                    const d = ctx.getImageData(0, 0, c.width, c.height).data;
                    opaque = 0;
                    for (let i = 3; i < d.length; i += 4) if (d[i] > 20) opaque++;
                  }
                  frames.push({
                    paneLeft: Number(pr.left.toFixed(2)),
                    paneTop: Number(pr.top.toFixed(2)),
                    canvasBufW: c.width,
                    canvasBufH: c.height,
                    canvasCssW: Number(cr.width.toFixed(2)),
                    canvasCssH: Number(cr.height.toFixed(2)),
                    opaque,
                    hostOpacity: Number(hostStyle?.opacity ?? 0),
                  });
                }
                if ((firstS6Ms !== null && now - firstS6Ms > 240) || now - t0 > 1200) {
                  resolve({ canvasLayout, frames });
                } else {
                  requestAnimationFrame(step);
                }
              };
              requestAnimationFrame(step);
            });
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
          let framesOver1Px = 0;
          for (const fr of trace.frames) {
            if (measureErr(fr).maxErr > 1.0) framesOver1Px++;
          }

          const ok =
            f0.opaque >= 4000 &&
            err0.maxErr <= 0.5 &&
            Math.abs(err0.stretchX - 1) < 0.005 &&
            f0.hostOpacity === 0 &&
            framesOver1Px === 0;
          if (!ok) {
            failures.push(
              `${vpW}x${vpH}/${cap.capsule_id}: opaque=${f0.opaque}, err0=${err0.maxErr}px, stretchX=${err0.stretchX}, hostOp=${f0.hostOpacity}, over1px=${framesOver1Px}`,
            );
          }
          summary.push(
            `  [PASS=${ok}] ${vpW}x${vpH} ${cap.capsule_id.padEnd(27)} frame0Opaque=${String(f0.opaque).padStart(5)} err0=${err0.maxErr.toFixed(3)}px stretchX=${err0.stretchX} over1px=${framesOver1Px}`,
          );
        }
      }
    }

    // Verify S6 sandbox input Escape does NOT exit S6
    await cdp.setViewport(1440, 900);
    await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany('spacex-spcx'); window.__anatomia.setLayer('S5');`);
    await sleep(220);
    await cdp.eval(`window.__anatomia.setLayer('S6');`);
    await sleep(250);
    const escRes = await cdp.eval(`(async () => {
      const inp = document.querySelector('[data-testid="valve-input-v_booster_max_reuses"]');
      const nativeSet = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      inp.focus();
      nativeSet.call(inp, '42');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 100));
      const layerIn = window.__anatomia.getState().activeLayer;
      const ovIn = window.__anatomia.getState().valveOverrides['v_booster_max_reuses'] ?? null;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 100));
      const layerOut = window.__anatomia.getState().activeLayer;
      return { layerIn, ovIn, layerOut };
    })()`);
    if (escRes.layerIn !== 'S6' || escRes.ovIn !== null || escRes.layerOut !== 'S5') {
      failures.push(`S6 input Escape check failed: ${JSON.stringify(escRes)}`);
    }
    if (cdp.failedRequests.length > 0 || cdp.consoleErrors.length > 0 || cdp.exceptions.length > 0) {
      failures.push(
        `Runtime errors: 4xx=${cdp.failedRequests.length}, consoleErrors=${cdp.consoleErrors.length}, exceptions=${cdp.exceptions.length}`,
      );
    }

    console.log('[STAGE2 FIRST-FRAME REGRESSION]');
    for (const line of summary) console.log(line);
    console.log(`  S6 input Escape: layerIn=${escRes.layerIn}, ovIn=${escRes.ovIn}, layerOut=${escRes.layerOut}`);
    console.log(`  4xx=${cdp.failedRequests.length}, consoleErrors=${cdp.consoleErrors.length}, exceptions=${cdp.exceptions.length}`);

    if (failures.length > 0) {
      console.error('[FAIL]\n' + failures.join('\n'));
      process.exitCode = 1;
    } else {
      console.log('[PASS] All 12 first-frame Match-Cut runs (1440x900 & 1280x800) + S6 Escape check GREEN.');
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
