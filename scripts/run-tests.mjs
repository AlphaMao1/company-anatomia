import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = import.meta.dirname ?? dirname(fileURLToPath(import.meta.url));
const root = resolve(scriptDir, '..');
const distTest = join(root, 'dist-test');
rmSync(distTest, { recursive: true, force: true });

const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const compile = spawnSync(process.execPath, [tscBin, '-p', 'tsconfig.test.json'], {
  cwd: root,
  stdio: 'inherit',
});
if (compile.status !== 0) {
  process.exit(compile.status ?? 1);
}

function collectTests(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) collectTests(full, acc);
    else if (name.endsWith('.test.js')) acc.push(full);
  }
  return acc;
}

const testFiles = collectTests(distTest).sort();
if (testFiles.length === 0) {
  console.error('[FAIL] No *.test.js files found under dist-test/');
  process.exit(1);
}

console.log(`[TEST] Running ${testFiles.length} compiled test suites via node --test...`);
const run = spawnSync(process.execPath, ['--test', ...testFiles], {
  cwd: root,
  stdio: 'inherit',
});
process.exit(run.status ?? 1);
