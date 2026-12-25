#!/usr/bin/env node
/**
 * scripts/verify-visual-craft.mjs — Final Stage Defense #3: Visual Craft, Layout & Anti-Slop Browser Gate
 *
 * Usage:
 *   node scripts/verify-visual-craft.mjs [baseUrl] [outDir]
 *
 * Self-contained (Node 22 WebSocket + Headless Chrome CDP; auto-spawns `vite preview` if `baseUrl` is not up).
 * Enforces across 42 full-window states (SpaceX & Mixue × 7 layers × studio/codex @1440x900 + studio @1280x800):
 *   1. webglContextCount === 1 across all layers, companies, themes, and viewports (A-19)
 *   2. dpr <= 1.5, 0 console errors, 0 uncaught page exceptions, 0 HTTP 4xx/5xx (including React 19 DOM portal unmounts)
 *   3. 0 DOM NaN/Infinity, 0 Emoji characters, 0 malformed "$B<digit>" / "$M<digit>" currency strings (RC-S6-FMT)
 *   4. 0 sibling callout/plaque/pill AABB collisions (> 20 px^2) across 1440x900 & 1280x800 (A-21)
 *   5. Mixue S1 directional diorama lock (tier12.left < tier3.left < overseas.left after idle frames, RC-S1-SPIN)
 *   6. S6 cutaway 8-connected BFS slice integrity (连通域切件) & opaque artwork fill >= 6.5% across all 6 capsules (GFX-04)
 *   7. Outputs full-window PNG evidence shots + visual_craft_report.json
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { spawn, execSync } from 'node:child_process';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');

const DEFAULT_PORT = Number(process.env.ANATOMIA_VISUAL_PORT || 4189);
const DEBUG_PORT = Number(process.env.ANATOMIA_VISUAL_CDP_PORT || 9255);
const BASE_URL = process.argv[2] || `http://127.0.0.1:${DEFAULT_PORT}/`;
const OUT_DIR =
  process.argv[3] || path.resolve(repoRoot, 'dist-test', 'visual-craft-gate');

const COMPANIES = ['spacex-spcx', 'mixue-02097'];
const THEMES = ['studio', 'codex'];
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
  async setViewport(w, h) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width: w,
      height: h,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(220);
  }
  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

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
  const report = { url: BASE_URL, shots: [], s6Capsules: [], failures: [] };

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

    for (const [vpW, vpH] of [
      [1440, 900],
      [1280, 800],
    ]) {
      await cdp.setViewport(vpW, vpH);
      const themesToRun = vpW === 1440 ? THEMES : ['studio'];

      for (const slug of COMPANIES) {
        const prefix = slug.startsWith('spacex') ? 'spacex' : 'mixue';
        for (const theme of themesToRun) {
          await cdp.eval(`
            window.__anatomia.resetAll();
            window.__anatomia.setCompany(${JSON.stringify(slug)});
            window.__anatomia.setTheme(${JSON.stringify(theme)});
          `);
          await sleep(220);

          for (const layer of SPATIAL_LAYERS) {
            await cdp.eval(`(() => {
              window.__anatomia.setLayer(${JSON.stringify(layer)});
              const sc = document.querySelector('[data-testid="center-stage-scroll"]');
              if (sc) sc.scrollTop = 0;
            })()`);
            await sleep(360);

            const shotName = `${prefix}_${layer}_${theme}_${vpW}x${vpH}.png`;
            const shotPath = path.join(OUT_DIR, shotName);
            const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
            fs.writeFileSync(shotPath, Buffer.from(shot.data, 'base64'));

            const audit = await cdp.eval(`(() => {
              const diag = window.__anatomia.getDiagnostics();
              const txt = document.body.innerText || '';
              const emojis = txt.match(/[\\u{1F300}-\\u{1FAFF}\\u{2600}-\\u{27BF}]/gu) || [];
              const badDollarB = /\\$[BM]\\d/.test(txt);

              const stage = document.querySelector('[data-testid="persistent-3d-stage"]');
              const candidates = stage
                ? Array.from(stage.querySelectorAll('button, [data-callout-card], div[style*="position: absolute"]')).filter((el) => {
                    const r = el.getBoundingClientRect();
                    const st = getComputedStyle(el);
                    return (
                      r.width >= 40 &&
                      r.width <= 360 &&
                      r.height >= 18 &&
                      r.height <= 120 &&
                      st.opacity !== '0' &&
                      st.pointerEvents !== 'none'
                    );
                  })
                : [];

              const overlaps = [];
              for (let i = 0; i < candidates.length; i++) {
                for (let j = i + 1; j < candidates.length; j++) {
                  const elA = candidates[i];
                  const elB = candidates[j];
                  if (elA.contains(elB) || elB.contains(elA)) continue;
                  const a = elA.getBoundingClientRect();
                  const b = elB.getBoundingClientRect();
                  const ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
                  const iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
                  if (ix * iy > 20) {
                    overlaps.push({
                      a: (elA.textContent || '').trim().slice(0, 28),
                      b: (elB.textContent || '').trim().slice(0, 28),
                      area: Math.round(ix * iy),
                    });
                  }
                }
              }

              // RC-S1-SPIN directional lock check on Mixue S1
              let mixueS1OrderOk = true;
              if (${JSON.stringify(slug)} === 'mixue-02097' && ${JSON.stringify(layer)} === 'S1') {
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
                overlaps,
                mixueS1OrderOk,
              };
            })()`);

            const key = `${prefix}_${layer}_${theme}_${vpW}x${vpH}`;
            report.shots.push({ key, shotPath, ...audit });

            if (audit.webglContextCount !== 1) failures.push(`${key}: webglContextCount=${audit.webglContextCount}`);
            if (audit.dpr > 1.51) failures.push(`${key}: dpr=${audit.dpr} > 1.5`);
            if (audit.hasNaNInDom) failures.push(`${key}: NaN/Infinity in DOM`);
            if (audit.emojis.length > 0) failures.push(`${key}: Emoji found ${audit.emojis.join('')}`);
            if (audit.badDollarB) failures.push(`${key}: Malformed $B/$M<digit> unit formatting`);
            if (audit.overlaps.length > 0) failures.push(`${key}: Overlay collisions ${JSON.stringify(audit.overlaps)}`);
            if (!audit.mixueS1OrderOk) failures.push(`${key}: Mixue S1 zone plaque order reversed (RC-S1-SPIN)`);

            // S6 capsule-level fill ratio & BFS slice check at 1440x900 studio
            if (layer === 'S6' && vpW === 1440 && theme === 'studio') {
              const capChecks = await cdp.eval(`(async () => {
                const list = [];
                const btns = Array.from(document.querySelectorAll('[data-testid^="s6-capsule-tab-"]'));
                const canvas = document.querySelector('[data-testid="s6-cutaway-canvas"]');
                for (const btn of btns) {
                  btn.click();
                  await new Promise((r) => setTimeout(r, 120));
                  window.__anatomia.setExplode(0.25);
                  await new Promise((r) => setTimeout(r, 80));
                  const ctx2 = canvas.getContext('2d');
                  const d = ctx2.getImageData(0, 0, canvas.width, canvas.height).data;
                  let opaque = 0;
                  for (let i = 3; i < d.length; i += 4) if (d[i] >= 180) opaque++;
                  const fillPct = Number(((opaque / (canvas.width * canvas.height)) * 100).toFixed(2));
                  const ribbon = (document.querySelector('[data-testid="s6-render-mode-ribbon"]')?.textContent || '').trim();
                  const badFmt = /\\$[BM]\\d/.test(document.body.innerText);
                  list.push({
                    company: ${JSON.stringify(prefix)},
                    capsule: btn.getAttribute('data-testid').replace('s6-capsule-tab-', ''),
                    fillPct,
                    ribbon,
                    badFmt,
                  });
                }
                return list;
              })()`);

              for (const cc of capChecks) {
                report.s6Capsules.push(cc);
                if (!cc.ribbon.includes('连通域切件')) {
                  failures.push(`S6 ${cc.company}/${cc.capsule}: degraded BFS (${cc.ribbon})`);
                }
                if (cc.fillPct < 6.5) {
                  failures.push(`S6 ${cc.company}/${cc.capsule}: opaque fill ${cc.fillPct}% < 6.5% floor`);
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
    console.error(`[FAIL] VISUAL CRAFT GATE FAILED (${failures.length} issues):`);
    for (const f of failures) console.error(' -', f);
    process.exitCode = 1;
  } else {
    console.log(
      `[PASS] VISUAL CRAFT GATE GREEN (${report.shots.length} shots across 1440x900 & 1280x800, ${report.s6Capsules.length} S6 capsules >= 6.5% fill, 0 overlaps, 0 errors) -> ${outJson}`,
    );
  }
}

main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((err) => {
    console.error('[FATAL]', err);
    process.exit(1);
  });
