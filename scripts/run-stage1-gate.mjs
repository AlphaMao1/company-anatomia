import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
function scanCoreSourcesForViolations(dir, relPrefix = '') {
  const issues = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const rel = relPrefix ? `${relPrefix}/${entry}` : entry;
    const st = statSync(full);
    if (st.isDirectory()) {
      issues.push(...scanCoreSourcesForViolations(full, rel));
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
        if (/\bspacex-spcx\b|\bmixue-02097\b/i.test(stripped)) {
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

const staticIssues = scanCoreSourcesForViolations(join(root, 'src'));
const spacexPack = loadCompanyPack(join(root, 'packs', 'spacex-spcx'));
const mixuePack = loadCompanyPack(join(root, 'packs', 'mixue-02097'));

if (spacexPack.customTsLines > 0 || mixuePack.customTsLines > 0) {
  staticIssues.push(
    `[A-01] Stage 1 标杆包 custom/ 代码行数必须为 0 (spacex=${spacexPack.customTsLines}, mixue=${mixuePack.customTsLines})`,
  );
}

const cpSpacex = compileCompanyPack(spacexPack);
const cpMixue = compileCompanyPack(mixuePack);
const compiledPacks = [cpSpacex, cpMixue];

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
const budgetPassed = totalElapsedMs < 2000;

let totalAssertions = 0;
let allPassed = staticIssues.length === 0 && budgetPassed;

console.log(
  `[A-01] 单核泛化与零 eval 静态扫描: ${staticIssues.length === 0 ? 'PASS' : 'FAIL'} (核心模块 0 公司硬编码, customTsLines = 0/0)`,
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

console.log('--------------------------------------------------------------------------------');
console.log(
  `TOTAL ASSERTIONS : ${totalAssertions} across SpaceX (NASDAQ: SPCX) & Mixue (02097.HK)`,
);
console.log(
  `TOTAL GATE TIME  : ${totalElapsedMs.toFixed(1)} ms (Hard Budget < 2000.0 ms -> ${budgetPassed ? 'PASS' : 'FAIL'})`,
);
console.log(`STAGE 1 VERDICT  : ${allPassed ? 'ALL GATES GREEN (PASS)' : 'GATE FAILURE (FAIL)'}`);
console.log('================================================================================');

process.exit(allPassed ? 0 : 1);
