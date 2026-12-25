import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { discoverRegisteredPackSlugs } from './pack-discovery.mjs';

const scriptDir = import.meta.dirname ?? dirname(fileURLToPath(import.meta.url));
const root = resolve(scriptDir, '..');
const distIndex = join(root, 'dist-test', 'src', 'index.js');

function newestMtimeMs(dir) {
  let maxMs = 0;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      maxMs = Math.max(maxMs, newestMtimeMs(full));
    } else if (entry.endsWith('.ts')) {
      maxMs = Math.max(maxMs, st.mtimeMs);
    }
  }
  return maxMs;
}

// Ensure compiled JS artifacts exist and are up-to-date before executing the Stage 1 Gate benchmark
const needBuild =
  !existsSync(distIndex) || statSync(distIndex).mtimeMs < newestMtimeMs(join(root, 'src'));

if (needBuild) {
  const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
  const res = spawnSync(process.execPath, [tscBin, '-p', 'tsconfig.test.json'], {
    cwd: root,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

const engine = await import(pathToFileURL(distIndex).href);
const {
  loadCompanyPack,
  compileCompanyPack,
  runGateA13,
  runGateA14,
  runGateA15,
  runGateA16,
  runGateA17,
  runGateA18,
} = engine;

// Static A-01 & Zero-Eval Source Audit across src/
function scanCoreSourcesForViolations(dir, registeredSlugs, relPrefix = '') {
  const issues = [];
  const slugPattern = new RegExp(
    registeredSlugs.map((s) => `\\b${s.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}\\b`).join('|'),
    'i',
  );
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const rel = relPrefix ? `${relPrefix}/${entry}` : entry;
    const st = statSync(full);
    if (st.isDirectory()) {
      issues.push(...scanCoreSourcesForViolations(full, registeredSlugs, rel));
    } else if (entry.endsWith('.ts')) {
      const code = readFileSync(full, 'utf8');
      const stripped = code
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      if (/\beval\s*\(/.test(stripped) || /\bnew\s+Function\s*\(/.test(stripped)) {
        issues.push(`[SECURITY] ${rel} 检测到禁用的 eval / new Function 动态执行调用`);
      }
      // Core engine modules outside audit/packAuditor.ts must have ZERO company-specific slug branches (A-01)
      if (!rel.startsWith('audit/')) {
        if (slugPattern.test(stripped)) {
          issues.push(`[A-01] 核心模块 ${rel} 含有公司特定 slug 硬编码分支`);
        }
      }
    }
  }
  return issues;
}

console.log('================================================================================');
console.log('  Company Anatomia v2.2 · Stage 1 Automated Gate Suite (A-01 & A-13 .. A-18)');
console.log('================================================================================');

const tGateStart = performance.now();

const registeredSlugs = discoverRegisteredPackSlugs(root);
const staticIssues = scanCoreSourcesForViolations(join(root, 'src'), registeredSlugs);
const loadedPacks = registeredSlugs.map((slug) => loadCompanyPack(join(root, 'packs', slug)));

for (const lp of loadedPacks) {
  if (lp.customTsLines > 0) {
    staticIssues.push(
      `[A-01] 标杆包 ${lp.meta.slug} custom/ 代码行数必须为 0 (actual=${lp.customTsLines})`,
    );
  }
}

const compiledPacks = loadedPacks.map((lp) => compileCompanyPack(lp));

const faultyFixturePath = join(
  root,
  'tests',
  'fixtures',
  'spacex_fin_data_with_known_3x10_bugs.md',
);
const faultyMarkdown = readFileSync(faultyFixturePath, 'utf8');

const outcomes = [
  runGateA13(compiledPacks),
  runGateA14(compiledPacks, 2000),
  runGateA15(compiledPacks),
  runGateA16(compiledPacks, faultyMarkdown),
  runGateA17(compiledPacks),
  runGateA18(compiledPacks),
];

const totalElapsedMs = performance.now() - tGateStart;
const budgetMs = compiledPacks.length >= 3 ? compiledPacks.length * 1200 : 2000;
const budgetPassed = totalElapsedMs < budgetMs;

let totalAssertions = 0;
let allPassed = staticIssues.length === 0 && budgetPassed;

console.log(
  `[A-01] 单核泛化与零 eval 静态扫描: ${staticIssues.length === 0 ? 'PASS' : 'FAIL'} (核心模块 0 公司硬编码, customTsLines = ${loadedPacks.map((p) => p.customTsLines).join('/')})`,
);
for (const issue of staticIssues) {
  console.error(`  ✗ ${issue}`);
}

for (const out of outcomes) {
  totalAssertions += out.totalAssertions;
  if (!out.passed) allPassed = false;
  const badge = out.passed ? 'PASS' : 'FAIL';
  console.log(
    `[${out.gateId}] ${badge} | assertions=${String(out.totalAssertions).padStart(4, ' ')} | time=${out.elapsedMs.toFixed(1).padStart(6, ' ')}ms`,
  );
  for (const d of out.details) {
    console.log(`       • ${d}`);
  }
  for (const err of out.errors) {
    console.error(`       ✗ ${err}`);
  }
}

const packLabelSummary = loadedPacks
  .map((p) => `${p.meta.company_name} (${p.meta.exchange}: ${p.meta.ticker})`)
  .join(' & ');

console.log('--------------------------------------------------------------------------------');
console.log(
  `TOTAL ASSERTIONS : ${totalAssertions} across ${packLabelSummary}`,
);
console.log(
  `TOTAL GATE TIME  : ${totalElapsedMs.toFixed(1)} ms (Hard Budget < ${budgetMs.toFixed(1)} ms -> ${budgetPassed ? 'PASS' : 'FAIL'})`,
);
console.log(`STAGE 1 VERDICT  : ${allPassed ? 'ALL GATES GREEN (PASS)' : 'GATE FAILURE (FAIL)'}`);
console.log('================================================================================');

process.exit(allPassed ? 0 : 1);
