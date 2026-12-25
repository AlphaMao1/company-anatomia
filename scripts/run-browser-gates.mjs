#!/usr/bin/env node
/**
 * scripts/run-browser-gates.mjs — Unified Headless Chrome Browser Contract, Visual Craft & Company #3 Generalization Gate (`npm run gate:browser`)
 *
 * Supports isolated port override via `--port <N>` / `--port=<N>` or `ANATOMIA_PORT=<N>` (default: `4173`),
 * so parallel worktrees never collide with an active preview/recording port.
 *
 * Executes sequentially (all 4 suites must exit 0 — closes MAJ-10 zero false-green blind spots):
 *  1. `scripts/verify-s6-firstframe.mjs`          (Non-self-referential S5->S6 Match-Cut across pill/3D/below-fold + 45deg rotated turntable + S6 input Escape)
 *  2. `scripts/verify-spatial-drilldown.mjs`      (Real pixel-motion push-in, hover specificity grid, 4-layer x 3-width reset pill, window-wide ctrl+wheel, Esc stack)
 *  3. `scripts/verify-visual-craft.mjs`           (1280/1440/1920 x studio/codex zero-truncation, rotated collisions, S4 Sankey font & FY23A-FY25A historical scan, S6 part-only fill & real 8-BFS, S2 determinism)
 *  4. `scripts/verify-company3-generalization.mjs` (Full ID-rename Company #3 mutation build & live browser proof: 0 degraded S6, S3 silhouette variance, S5 alignment, S1 live ceiling)
 */
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveCliPort, resolveTargetPacks } from './pack-discovery.mjs';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const root = resolve(scriptDir, '..');
const cliArgs = process.argv.slice(2);

let targetPort;
let packResolution;
try {
  targetPort = resolveCliPort(cliArgs, process.env, ['ANATOMIA_PORT'], 4173);
  packResolution = resolveTargetPacks(cliArgs, process.env, root);
} catch (err) {
  console.error(`[GATE:BROWSER] ${err.message}`);
  process.exit(1);
}

const portStr = String(targetPort);
const targetPackList = packResolution.targetPacks;
const packBanner = packResolution.explicitPack
  ? `Target Pack: ${packResolution.explicitPack}`
  : `All Registered Packs (${targetPackList.length}): ${targetPackList.join(', ')}`;

const suites = [
  ['S6 Frame-0 Match-Cut & Multi-Entry Gate', 'scripts/verify-s6-firstframe.mjs'],
  ['3D Spatial Drilldown, Motion, Hover Specificity & Reset Pill Gate', 'scripts/verify-spatial-drilldown.mjs'],
  ['Visual Craft, Truncation, Rotated Collisions, S4 Historical Scan, S6 Part-Only Fill/BFS & Determinism Gate', 'scripts/verify-visual-craft.mjs'],
  ['Company #3 Full ID-Rename Generalization Mutation Gate (BLK-1)', 'scripts/verify-company3-generalization.mjs'],
];

const sleepSync = (ms) => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

console.log('================================================================================');
console.log(`  Company Anatomia v2.2 · Unified Hardened Browser Gate Suite (4 Suites · Port ${portStr})`);
console.log(`  ${packBanner}`);
console.log('================================================================================');

for (let idx = 0; idx < suites.length; idx++) {
  const [label, relScript] = suites[idx];
  console.log(`\n>>> Running ${label} (${relScript}) on isolated port ${portStr}...`);
  const childArgs = [join(root, relScript)];
  if (packResolution.explicitPack) {
    childArgs.push('--pack', packResolution.explicitPack);
  }
  const childEnv = {
    ...process.env,
    ANATOMIA_PORT: portStr,
    ANATOMIA_VERIFY_PORT: portStr,
    ANATOMIA_DRILL_PORT: portStr,
    ANATOMIA_VISUAL_PORT: portStr,
    ANATOMIA_C3_PORT: portStr,
  };
  if (packResolution.explicitPack) {
    childEnv.ANATOMIA_TARGET_PACK = packResolution.explicitPack;
  } else {
    delete childEnv.ANATOMIA_TARGET_PACK;
  }
  const res = spawnSync(process.execPath, childArgs, {
    cwd: root,
    stdio: 'inherit',
    env: childEnv,
  });
  if (res.status !== 0) {
    console.error(`\n[GATE:BROWSER FAILED] ${label} exited with code ${res.status ?? 1}`);
    process.exit(res.status ?? 1);
  }
  if (idx < suites.length - 1) {
    // Allow OS socket release on Windows before the next sequential vite preview binds the same isolated port
    sleepSync(600);
  }
}

console.log('\n================================================================================');
console.log(`  BROWSER GATE VERDICT : ALL 4 HEADLESS CHROME SUITES GREEN ON PORT ${portStr} (${targetPackList.join(', ')}) (PASS)`);
console.log('================================================================================');
