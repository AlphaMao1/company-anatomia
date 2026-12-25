#!/usr/bin/env node
/**
 * scripts/run-browser-gates.mjs — Unified Headless Chrome Browser Contract & Visual Craft Gate (`npm run gate:browser`)
 *
 * Executes sequentially:
 *  1. `scripts/verify-s6-firstframe.mjs`   (12-run S5->S6 <=0.5px Frame-0 Match-Cut & S6 input Escape check)
 *  2. `scripts/verify-spatial-drilldown.mjs` (Real mouse S1->S2->S3->S4->S5->S6 drilldown + Esc stack + Turntable/Wheel)
 *  3. `scripts/verify-visual-craft.mjs`    (42-shot 1440/1280 studio/codex visual, AABB anti-collision, S6 >=6.5% fill)
 */
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const root = resolve(scriptDir, '..');

const suites = [
  ['S6 Frame-0 Match-Cut Gate', 'scripts/verify-s6-firstframe.mjs'],
  ['3D Spatial Drilldown, Turntable & Esc Stack Gate', 'scripts/verify-spatial-drilldown.mjs'],
  ['Visual Craft, Anti-Collision & S6 Fill Gate', 'scripts/verify-visual-craft.mjs'],
];

console.log('================================================================================');
console.log('  Company Anatomia v2.2 · Unified Browser Contract & Visual Craft Gate');
console.log('================================================================================');

for (const [label, relScript] of suites) {
  console.log(`\n>>> Running ${label} (${relScript})...`);
  const res = spawnSync(process.execPath, [join(root, relScript)], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env },
  });
  if (res.status !== 0) {
    console.error(`\n[GATE:BROWSER FAILED] ${label} exited with code ${res.status ?? 1}`);
    process.exit(res.status ?? 1);
  }
}

console.log('\n================================================================================');
console.log('  BROWSER GATE VERDICT : ALL 3 HEADLESS CHROME SUITES GREEN (PASS)');
console.log('================================================================================');
