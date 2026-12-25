#!/usr/bin/env node
/**
 * scripts/run-browser-gates.mjs — Unified Headless Chrome Browser Contract, Visual Craft & Company #3 Generalization Gate (`npm run gate:browser`)
 *
 * Executes sequentially (all 4 suites must exit 0 — closes MAJ-10 zero false-green blind spots):
 *  1. `scripts/verify-s6-firstframe.mjs`          (Non-self-referential S5->S6 Match-Cut across pill/3D/below-fold + 45deg rotated turntable + S6 input Escape)
 *  2. `scripts/verify-spatial-drilldown.mjs`      (Real pixel-motion push-in, hover specificity grid, 4-layer x 3-width reset pill, window-wide ctrl+wheel, Esc stack)
 *  3. `scripts/verify-visual-craft.mjs`           (1280/1440/1920 x studio/codex zero-truncation, rotated collisions, S4 Sankey font, S6 part-only fill & real 8-BFS, S2 determinism)
 *  4. `scripts/verify-company3-generalization.mjs` (Full ID-rename Company #3 mutation build & live browser proof: 0 degraded S6, S3 silhouette variance, S5 alignment, S1 live ceiling)
 */
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const root = resolve(scriptDir, '..');

const suites = [
  ['S6 Frame-0 Match-Cut & Multi-Entry Gate', 'scripts/verify-s6-firstframe.mjs'],
  ['3D Spatial Drilldown, Motion, Hover Specificity & Reset Pill Gate', 'scripts/verify-spatial-drilldown.mjs'],
  ['Visual Craft, Truncation, Rotated Collisions, S6 Part-Only Fill/BFS & Determinism Gate', 'scripts/verify-visual-craft.mjs'],
  ['Company #3 Full ID-Rename Generalization Mutation Gate (BLK-1)', 'scripts/verify-company3-generalization.mjs'],
];

console.log('================================================================================');
console.log('  Company Anatomia v2.2 · Unified Hardened Browser Gate Suite (4 Suites)');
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
console.log('  BROWSER GATE VERDICT : ALL 4 HEADLESS CHROME SUITES GREEN (PASS)');
console.log('================================================================================');
