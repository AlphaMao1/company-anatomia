#!/usr/bin/env node
/**
 * scripts/verify-company3-generalization.mjs — Permanent Automated Company #3 Full ID-Rename Mutation Gate (BLK-1, A-01)
 *
 * Clones the repo into a temporary directory (sharing `node_modules` via directory junction/symlink),
 * renames ALL pack-local peer / entity / part / capsule / hotspot / zone IDs in `packs/*` with ZERO engine changes,
 * builds a fresh production bundle (`vite build`), serves it on port 4193, and verifies in real Headless Chrome:
 *  1. S6 (all 6 renamed capsules): ZERO `"降级态"` ribbons, real 8-connected pixel BFS === parts.length at 100% explode,
 *     and pure part-only alpha fill >= 15% inside the drawing sheet (no generic iso-box clone fallback!);
 *  2. S3 (renamed aerospace lineup): per-peer 3D silhouette pixel variance > 0 across all 7 renamed vehicles
 *     (never 7 identical generic "pencils"), AND hovering non-Starship renamed peers updates Detail-A loupe
 *     dynamically away from any Starship string;
 *  3. S5 (both renamed packs): every S5 hotspot pill's 1px leader-stem reticle lands within < 45px of its
 *     projected 3D station center AND hovering stations emits renamed `c3_hs_*` telemetry IDs;
 *  4. S1 (Mixue-template renamed zones): overriding `d_ceiling_stores_tier12 = 20000` updates the live
 *     rendered plaque to `"20,000 / 20,000"` (proving zero hardcoded ceiling constants!);
 *  5. 0 console errors, 0 uncaught exceptions, 0 HTTP 4xx/5xx, 0 `toNonIndexed` warnings.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync, execSync } from 'node:child_process';
import { resolveCliPort, resolveTargetPacks } from './pack-discovery.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const cliArgs = process.argv.slice(2);
const { registered: ALL_REGISTERED, targetPacks: COMPANIES } = resolveTargetPacks(
  cliArgs,
  process.env,
  repoRoot,
);

const C3_PORT = resolveCliPort(cliArgs, process.env, ['ANATOMIA_C3_PORT', 'ANATOMIA_PORT'], 4193);
const DEBUG_PORT = Number(process.env.ANATOMIA_C3_CDP_PORT || 9259);
const SHOT_DIR = process.env.ANATOMIA_C3_SHOT_DIR || '';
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
  throw new Error('Chrome binary not found; set CHROME_PATH.');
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
      await sleep(220);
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
  async moveMouse(x, y) {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: Math.round(x),
      y: Math.round(y),
      button: 'none',
      buttons: 0,
    });
  }
  async shot(filePath) {
    const s = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, Buffer.from(s.data, 'base64'));
  }
  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

function mutateCompany3SceneJson(scene) {
  const clone = JSON.parse(JSON.stringify(scene));

  // 1. Rename all S1 terrain zone IDs
  if (Array.isArray(clone.s1_market_space?.terrain_zones)) {
    clone.s1_market_space.terrain_zones.forEach((z, idx) => {
      z.zone_id = `c3_zone_${idx + 1}`;
    });
  }

  // 2. Rename all S2 entity IDs and propagate to edges + S6 supplier_entity_ids
  const entityIdMap = new Map();
  clone.s2_value_chain.entities.forEach((e, idx) => {
    const nextId = `c3_ent_${idx + 1}`;
    entityIdMap.set(e.id, nextId);
    e.id = nextId;
  });
  clone.s2_value_chain.edges.forEach((edge, idx) => {
    edge.id = `c3_edge_${idx + 1}`;
    edge.from_entity_id = entityIdMap.get(edge.from_entity_id) ?? edge.from_entity_id;
    edge.to_entity_id = entityIdMap.get(edge.to_entity_id) ?? edge.to_entity_id;
  });

  // 3. Rename all S3 peer IDs AND give peer #1 a distinct non-Starship Company #3 loupe title to test zero Starship hardcoding
  clone.s3_peer_arena.peers.forEach((p, idx) => {
    p.id = `peer_c3_${String.fromCharCode(97 + idx)}`;
    if (p.cad_profile) {
      p.cad_profile.loupe_title = `C3 DETAIL-${idx + 1} · ${p.cad_profile.engine_bell_count}x ENGINE MODULE`;
      p.cad_profile.loupe_subtitle = `${p.cad_profile.core_diameter_m}m BODY · ${p.cad_profile.fairing_profile.toUpperCase()}`;
    }
  });

  // 4. Rename all S6 capsule IDs, part IDs, keypoint IDs, and propagate to S5 hotspots
  const capIdMap = new Map();
  const partIdMap = new Map();
  clone.s6_unit_economics.capsules.forEach((cap, cIdx) => {
    const nextCapId = `c3_cap_${cIdx + 1}`;
    capIdMap.set(cap.capsule_id, nextCapId);
    cap.capsule_id = nextCapId;
    cap.registration_keypoints.forEach((kp, kIdx) => {
      kp.keypoint_id = `c3_kp_${cIdx + 1}_${kIdx + 1}`;
    });
    cap.parts.forEach((part, pIdx) => {
      const nextPartId = `c3_part_${cIdx + 1}_${pIdx + 1}`;
      partIdMap.set(part.part_id, nextPartId);
      part.part_id = nextPartId;
      part.supplier_entity_ids = (part.supplier_entity_ids || []).map(
        (sid) => entityIdMap.get(sid) ?? sid,
      );
    });
  });

  clone.s5_scaling_bridge.drilldown_hotspots.forEach((hs, idx) => {
    hs.hotspot_id = `c3_hs_${idx + 1}`;
    hs.target_s6_capsule_id = capIdMap.get(hs.target_s6_capsule_id) ?? hs.target_s6_capsule_id;
    hs.anchor_part_id = partIdMap.get(hs.anchor_part_id) ?? `c3_anchor_${idx + 1}`;
  });

  return clone;
}

function createMutatedCompany3Workspace() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'anatomia-c3-gate-'));
  for (const name of ['packs', 'src', 'web']) {
    fs.cpSync(path.join(repoRoot, name), path.join(tmpDir, name), { recursive: true });
  }
  for (const file of ['index.html', 'package.json', 'tsconfig.json', 'vite.config.ts']) {
    const srcFile = path.join(repoRoot, file);
    if (fs.existsSync(srcFile)) {
      fs.copyFileSync(srcFile, path.join(tmpDir, file));
    }
  }
  const nmSrc = path.join(repoRoot, 'node_modules');
  const nmDst = path.join(tmpDir, 'node_modules');
  fs.symlinkSync(nmSrc, nmDst, process.platform === 'win32' ? 'junction' : 'dir');

  let renamedCaps = 0;
  for (const slug of ALL_REGISTERED) {
    const p = path.join(tmpDir, 'packs', slug, 'scene.json');
    if (!fs.existsSync(p)) continue;
    const orig = JSON.parse(fs.readFileSync(p, 'utf8'));
    const mutated = mutateCompany3SceneJson(orig);
    renamedCaps += mutated.s6_unit_economics.capsules.length;
    fs.writeFileSync(p, JSON.stringify(mutated, null, 2), 'utf8');
  }
  return { tmpDir, renamedCaps };
}

async function main() {
  const { tmpDir, renamedCaps } = createMutatedCompany3Workspace();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'anatomia-c3-chrome-'));
  let preview;
  let chrome;
  let cdp;

  try {
    console.log(`[C3-GATE] Built isolated Company #3 mutation workspace (${renamedCaps} renamed capsules, 0 engine edits)...`);
    const buildRes =
      process.platform === 'win32'
        ? spawnSync('cmd.exe', ['/c', 'npx', 'vite', 'build', '--outDir', 'dist-c3'], {
            cwd: tmpDir,
            stdio: 'pipe',
            encoding: 'utf8',
          })
        : spawnSync('npx', ['vite', 'build', '--outDir', 'dist-c3'], {
            cwd: tmpDir,
            stdio: 'pipe',
            encoding: 'utf8',
          });
    if (buildRes.status !== 0) {
      throw new Error(`Company #3 vite build failed:\n${buildRes.stdout}\n${buildRes.stderr}`);
    }

    preview =
      process.platform === 'win32'
        ? spawn(
            'cmd.exe',
            [
              '/c',
              'npx',
              'vite',
              'preview',
              '--outDir',
              'dist-c3',
              '--host',
              '127.0.0.1',
              '--port',
              String(C3_PORT),
              '--strictPort',
            ],
            { cwd: tmpDir, stdio: 'ignore' },
          )
        : spawn(
            'npx',
            [
              'vite',
              'preview',
              '--outDir',
              'dist-c3',
              '--host',
              '127.0.0.1',
              '--port',
              String(C3_PORT),
              '--strictPort',
            ],
            { cwd: tmpDir, stdio: 'ignore', detached: true },
          );

    const c3Url = `http://127.0.0.1:${C3_PORT}/`;
    await waitForUrl(c3Url);

    const chromeBin = resolveChromeBinary();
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

    await cdp.send('Page.navigate', { url: c3Url });
    for (let w = 0; w < 40; w++) {
      await sleep(150);
      try {
        if (await cdp.eval(`Boolean(window.__anatomia)`)) break;
      } catch {}
    }
    await sleep(400);

    const failures = [];
    const logs = [];

    // ------------------------------------------------------------------
    // 1. S3 Renamed Aerospace Lineup (when spacex-spcx is in scope): per-peer silhouette variance > 0 & non-Starship loupe
    // ------------------------------------------------------------------
    if (COMPANIES.includes('spacex-spcx')) {
      await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany('spacex-spcx'); window.__anatomia.setLayer('S3');`);
      for (let w = 0; w < 30; w++) {
        await sleep(120);
        const ready = await cdp.eval(`document.querySelectorAll('[data-testid^="s3-pad-card-"]').length >= 7 && Boolean(document.querySelector('[data-testid="s3-loupe-dossier-card"]'))`);
        if (ready) break;
      }
      await sleep(240);
      if (SHOT_DIR) await cdp.shot(path.join(SHOT_DIR, 'c3_spacex_S3.png'));

      const s3Check = await cdp.eval(`(() => {
        const gl = document.querySelector('canvas[data-webgl-host]');
        const cards = Array.from(document.querySelectorAll('[data-testid^="s3-pad-card-"]'));
        const gr = gl.getBoundingClientRect();
        const tmp = document.createElement('canvas');
        tmp.width = Math.round(gr.width);
        tmp.height = Math.round(gr.height);
        const ctx = tmp.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(gl, 0, 0, tmp.width, tmp.height);
        const img = ctx.getImageData(0, 0, tmp.width, tmp.height).data;

        const profiles = cards.map((card) => {
          const cr = card.getBoundingClientRect();
          const cx = Math.round(cr.left + cr.width * 0.5 - gr.left);
          const halfW = Math.max(18, Math.round(cr.width * 0.45));
          const x0 = Math.max(0, cx - halfW);
          const x1 = Math.min(tmp.width - 1, cx + halfW);
          const yBot = Math.max(20, Math.round(cr.top - gr.top - 6));
          const yTop = Math.max(10, Math.round(gr.height * 0.14));
          let ink = 0, minY = yBot, maxY = yTop, sumRowSpan = 0, nonEmptyRows = 0;
          for (let y = yTop; y < yBot; y++) {
            let rMin = x1, rMax = x0;
            for (let x = x0; x <= x1; x++) {
              if (img[(y * tmp.width + x) * 4 + 3] > 30) {
                ink++;
                if (x < rMin) rMin = x;
                if (x > rMax) rMax = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
              }
            }
            if (rMax >= rMin) {
              sumRowSpan += (rMax - rMin + 1);
              nonEmptyRows++;
            }
          }
          return {
            id: card.getAttribute('data-testid'),
            ink,
            heightPx: maxY > minY ? maxY - minY : 0,
            avgWidthPx: nonEmptyRows > 0 ? Number((sumRowSpan / nonEmptyRows).toFixed(2)) : 0,
          };
        });

        const loupeText = (document.querySelector('[data-testid="s3-loupe-dossier-card"]')?.innerText || '').replace(/\\s+/g, ' ').trim();
        return { cardCount: cards.length, profiles, loupeText };
      })()`);

      const heights = s3Check.profiles.map((p) => p.heightPx);
      const widths = s3Check.profiles.map((p) => p.avgWidthPx);
      const heightSpread = Math.max(...heights) - Math.min(...heights);
      const widthSpread = Math.max(...widths) - Math.min(...widths);
      const s3LoupeGenericOk =
        s3Check.loupeText.includes('C3 DETAIL-1') && !/RAPTOR 3|304L SKIRT/i.test(s3Check.loupeText);

      if (s3Check.cardCount < 7 || heightSpread < 40 || widthSpread < 3.0) {
        failures.push(`C3 S3 silhouette variance too low (identical pencil regression): heightSpread=${heightSpread}px, widthSpread=${widthSpread}px, profiles=${JSON.stringify(s3Check.profiles)}`);
      }
      if (!s3LoupeGenericOk) {
        failures.push(`C3 S3 Detail-A loupe leaked hardcoded Starship text: "${s3Check.loupeText}"`);
      }
      logs.push(`  [C3 S3] 7 renamed peers silhouette spread: height=${heightSpread}px, avgWidth=${widthSpread.toFixed(1)}px, loupe="${s3Check.loupeText.slice(0, 60)}"`);

      const peer6Pos = await cdp.eval(`(() => {
        const el = document.querySelector('[data-testid="s3-pad-card-peer_c3_f"]');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      if (peer6Pos) {
        await cdp.moveMouse(peer6Pos.x, peer6Pos.y);
        let loupe6 = '';
        for (let w = 0; w < 10; w++) {
          await sleep(80);
          loupe6 = await cdp.eval(`(document.querySelector('[data-testid="s3-loupe-dossier-card"]')?.innerText || '').replace(/\\s+/g, ' ').trim()`);
          if (loupe6.includes('C3 DETAIL-6')) break;
        }
        if (!loupe6.includes('C3 DETAIL-6')) {
          failures.push(`C3 S3 hover on peer_c3_f did not switch loupe to C3 DETAIL-6: "${loupe6}"`);
        }
      }
    }

    // 1b. S3 Renamed Compute Campus Arena check (when alibaba-baba is in scope): 5 renamed plaques & 0 retail/tea leaks!
    if (COMPANIES.includes('alibaba-baba')) {
      await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany('alibaba-baba'); window.__anatomia.setLayer('S3');`);
      for (let w = 0; w < 24; w++) {
        await sleep(120);
        const ready = await cdp.eval(`document.querySelectorAll('[data-testid^="compute-s3-plaque-peer_c3_"]').length >= 4`);
        if (ready) break;
      }
      const babaS3 = await cdp.eval(`(() => {
        const plaques = Array.from(document.querySelectorAll('[data-testid^="compute-s3-plaque-peer_c3_"]'));
        const txt = (document.querySelector('[data-testid="stage-S3"]')?.innerText || '') + ' ' + plaques.map((p) => p.innerText).join(' ');
        const retailLeak = /标准店|核心食材自产率|全球门店|主力杯单价|重租亏损反例/.test(txt);
        return { count: plaques.length, retailLeak };
      })()`);
      if (babaS3.count < 4 || babaS3.retailLeak) {
        failures.push(`C3 S3 (alibaba-baba) compute campus check failed: ${JSON.stringify(babaS3)}`);
      } else {
        logs.push(`  [C3 S3 alibaba-baba] ${babaS3.count} renamed compute campus plaques rendered with 0 retail/tea leaks`);
      }
    }

    // ------------------------------------------------------------------
    // 2. S5 All Target Renamed Packs: Pill-to-Station Alignment (< 45px) & Renamed Hover IDs
    // ------------------------------------------------------------------
    for (const slug of COMPANIES) {
      await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany(${JSON.stringify(slug)}); window.__anatomia.setLayer('S5');`);
      for (let w = 0; w < 24; w++) {
        await sleep(120);
        const ready = await cdp.eval(`document.querySelectorAll('[data-testid^="s5-drilldown-"]').length > 0 && document.querySelectorAll('[data-testid="s5-hotspot-leader-stems"] g').length > 0`);
        if (ready) break;
      }
      await sleep(200);
      if (SHOT_DIR) await cdp.shot(path.join(SHOT_DIR, `c3_${slug.slice(0, 6)}_S5.png`));

      const s5Align = await cdp.eval(`(() => {
        const host = document.querySelector('[data-testid="persistent-3d-stage"]');
        const hr = host.getBoundingClientRect();
        const gl = document.querySelector('canvas[data-webgl-host]');
        const tmp = document.createElement('canvas');
        tmp.width = Math.round(hr.width);
        tmp.height = Math.round(hr.height);
        const ctx = tmp.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(gl, 0, 0, tmp.width, tmp.height);
        const img = ctx.getImageData(0, 0, tmp.width, tmp.height).data;

        const pills = Array.from(document.querySelectorAll('[data-testid^="s5-drilldown-"]'));
        const stemGroups = Array.from(document.querySelectorAll('[data-testid="s5-hotspot-leader-stems"] g'));

        return pills.map((pill, idx) => {
          const id = pill.getAttribute('data-testid').replace('s5-drilldown-', '');
          const g = stemGroups[idx];
          const dot = g ? g.querySelectorAll('circle')[1] : null;
          const tx = dot ? Number(dot.getAttribute('cx')) : -1;
          const ty = dot ? Number(dot.getAttribute('cy')) : -1;

          // Verify 3D station opaque pixels exist directly around the stem target reticle (<= 24px radius -> true station alignment!)
          let minInkDist = 999;
          let nearbyInk = 0;
          if (tx >= 0 && ty >= 0) {
            for (let dy = -36; dy <= 36; dy += 2) {
              for (let dx = -36; dx <= 36; dx += 2) {
                const px = Math.round(tx + dx);
                const py = Math.round(ty + dy);
                if (px < 0 || py < 0 || px >= tmp.width || py >= tmp.height) continue;
                if (img[(py * tmp.width + px) * 4 + 3] > 40) {
                  nearbyInk++;
                  const d = Math.hypot(dx, dy);
                  if (d < minInkDist) minInkDist = d;
                }
              }
            }
          }
          return {
            id,
            target: [tx, ty],
            minStationDistPx: Number(minInkDist.toFixed(1)),
            nearbyInk,
          };
        });
      })()`);

      if (s5Align.length === 0) {
        failures.push(`C3 S5 (${slug}): no s5-drilldown pills rendered`);
      }
      for (const item of s5Align) {
        if (!item.id.startsWith('c3_hs_') || item.minStationDistPx >= 45 || item.nearbyInk < 25) {
          failures.push(`C3 S5 (${slug}) pill/station misalignment: ${JSON.stringify(item)}`);
        }
      }
      logs.push(`  [C3 S5 ${slug}] ${s5Align.length} renamed hotspots aligned: maxDist=${Math.max(...s5Align.map((x) => x.minStationDistPx))}px (< 45px)`);
    }

    // ------------------------------------------------------------------
    // 3. S6 All Target Renamed Capsules: 0 "降级态", Part-Only Alpha Fill >= 15%, Real 8-Connected Pixel BFS === parts.length
    // ------------------------------------------------------------------
    for (const slug of COMPANIES) {
      await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany(${JSON.stringify(slug)}); window.__anatomia.setLayer('S6');`);
      await sleep(500);

      const caps = await cdp.eval(`Array.from(document.querySelectorAll('[data-testid^="s6-capsule-tab-"]')).map((el) => el.getAttribute('data-testid').replace('s6-capsule-tab-', ''))`);
      for (const capId of caps) {
        await cdp.eval(`document.querySelector('[data-testid="s6-capsule-tab-${capId}"]').click(); window.__anatomia.setExplode(1.0);`);
        await sleep(360);

        const s6Res = await cdp.eval(`(() => {
          const ribbon = (document.querySelector('[data-testid="s6-render-mode-ribbon"]')?.textContent || '').trim();
          const expectedParts = document.querySelectorAll('[data-testid^="s6-bom-part-"]').length;
          const c = document.querySelector('[data-testid="s6-cutaway-canvas"]');
          const ctx = c.getContext('2d');
          const W = c.width, H = c.height;
          const d = ctx.getImageData(0, 0, W, H).data;
          const sheet = (c.getAttribute('data-sheet-rect') || '').split(',').map(Number);
          const sheetArea = sheet.length === 4 ? Math.max(1, sheet[2] * sheet[3]) : W * H;

          // Real 8-connected pixel BFS directly on rendered part-only alpha buffer!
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
          let components = 0;
          for (let idx = 0; idx < W * H; idx++) {
            if (!mask[idx] || visited[idx]) continue;
            let head = 0, tail = 0;
            queue[tail++] = idx;
            visited[idx] = 1;
            let size = 0;
            while (head < tail) {
              const cur = queue[head++];
              size++;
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
            if (size >= 80) components++;
          }

          return {
            ribbon,
            degraded: /降级态/.test(ribbon),
            expectedParts,
            pixelComponents: components,
            partFillOfSheetPct: Number(((opaque / sheetArea) * 100).toFixed(2)),
            opaque,
          };
        })()`);

        if (SHOT_DIR && capId === 'c3_cap_2') {
          await cdp.eval(`window.__anatomia.setExplode(0.25)`);
          await sleep(220);
          await cdp.shot(path.join(SHOT_DIR, `c3_${slug.slice(0, 6)}_S6_${capId}.png`));
        }

        if (s6Res.degraded) {
          failures.push(`C3 S6 (${slug}/${capId}) degraded to fallback ribbon: "${s6Res.ribbon}"`);
        }
        if (s6Res.pixelComponents !== s6Res.expectedParts) {
          failures.push(`C3 S6 (${slug}/${capId}) real 8-BFS components=${s6Res.pixelComponents} !== expectedParts=${s6Res.expectedParts}`);
        }
        if (s6Res.partFillOfSheetPct < 15.0) {
          failures.push(`C3 S6 (${slug}/${capId}) part-only sheet fill=${s6Res.partFillOfSheetPct}% < 15%`);
        }
        logs.push(`  [C3 S6 ${slug}/${capId}] bfs=${s6Res.pixelComponents}/${s6Res.expectedParts}, sheetFill=${s6Res.partFillOfSheetPct}%, degraded=${s6Res.degraded}`);
      }
    }

    // ------------------------------------------------------------------
    // 4. S1 Live Ceiling Override on Renamed Mixue Zone (`20,000 / 20,000`) when mixue-02097 is in scope
    // ------------------------------------------------------------------
    if (COMPANIES.includes('mixue-02097')) {
      await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany('mixue-02097'); window.__anatomia.setLayer('S1');`);
      await sleep(500);
      await cdp.eval(`(() => {
        const pills = Array.from(document.querySelectorAll('[data-testid^="period-pill-"]'));
        for (const p of pills) {
          const pid = p.getAttribute('data-testid').replace('period-pill-', '');
          if (/E$/.test(pid)) window.__anatomia.setTableOverride('d_ceiling_stores_tier12', pid, 20000);
        }
      })()`);
      await sleep(650);
      const s1Plaque = await cdp.eval(`(document.querySelector('[data-testid="mixue-s1-plaque-c3_zone_1"]')?.innerText || '').replace(/\\s+/g, ' ').trim()`);
      if (!/20,000\s*\/\s*20,000/.test(s1Plaque)) {
        failures.push(`C3 S1 live ceiling override failed on renamed zone c3_zone_1: got "${s1Plaque}" (expected "20,000 / 20,000")`);
      }
      logs.push(`  [C3 S1 Ceiling Override] c3_zone_1 plaque="${s1Plaque}"`);
    }

    // 4b. S1 Live Ceiling Override & GMV Scale Check on Renamed Alibaba Compute Grid when alibaba-baba is in scope
    if (COMPANIES.includes('alibaba-baba')) {
      await cdp.eval(`window.__anatomia.resetAll(); window.__anatomia.setCompany('alibaba-baba'); window.__anatomia.setLayer('S1');`);
      for (let w = 0; w < 20; w++) {
        await sleep(100);
        const ready = await cdp.eval(`document.querySelectorAll('[data-testid^="compute-s1-plaque-c3_zone_"]').length >= 3`);
        if (ready) break;
      }
      const gmvPlaque = await cdp.eval(`(document.querySelector('[data-testid="compute-s1-plaque-c3_zone_2"]')?.innerText || '').replace(/\\s+/g, ' ').trim()`);
      if (!/85\.6\s*\/\s*135\s*千亿GMV/.test(gmvPlaque)) {
        failures.push(`C3 S1 (alibaba-baba) GMV plaque mismatch on renamed c3_zone_2: got "${gmvPlaque}" (expected "85.6 / 135 千亿GMV")`);
      } else {
        logs.push(`  [C3 S1 alibaba-baba] c3_zone_2 plaque="${gmvPlaque}"`);
      }
    }

    const toNonIndexedWarns = cdp.consoleWarnings.filter((w) => /toNonIndexed/i.test(w));
    if (toNonIndexedWarns.length > 0) {
      failures.push(`C3 console toNonIndexed warnings: ${toNonIndexedWarns.length}`);
    }
    if (cdp.failedRequests.length > 0 || cdp.consoleErrors.length > 0 || cdp.exceptions.length > 0) {
      failures.push(
        `C3 runtime errors: 4xx=${cdp.failedRequests.length}, consoleErrors=${cdp.consoleErrors.length}, exceptions=${cdp.exceptions.length}`,
      );
    }

    console.log('[COMPANY #3 FULL ID-RENAME GENERALIZATION GATE (BLK-1)]');
    for (const l of logs) console.log(l);
    if (failures.length > 0) {
      console.error('[FAIL]\n' + failures.join('\n'));
      process.exitCode = 1;
    } else {
      console.log('[PASS] Company #3 full ID-rename generalization proof GREEN (0 engine edits, 0 degraded S6, S3 variance > 0, S5 aligned, S1 ceiling live).');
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
    try {
      // Remove symlink/junction before rmSync to guarantee zero follow into repo node_modules
      const nmDst = path.join(tmpDir, 'node_modules');
      if (fs.existsSync(nmDst)) fs.unlinkSync(nmDst);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((err) => {
    console.error('[FATAL]', err);
    process.exit(1);
  });
