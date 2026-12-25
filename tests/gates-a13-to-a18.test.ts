import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cellNumericValue,
  compileCompanyPack,
  loadCompanyPack,
  runGateA13,
  runGateA14,
  runGateA15,
  runGateA16,
  runGateA17,
  runGateA18,
} from '../src/index.js';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = testDir.includes('dist-test')
  ? resolve(testDir, '..', '..')
  : resolve(testDir, '..');

describe('Dual Benchmark Packs (SpaceX & Mixue) & Automated Gates A-13 through A-18', () => {
  const spacex = compileCompanyPack(loadCompanyPack(join(repoRoot, 'packs', 'spacex-spcx')));
  const mixue = compileCompanyPack(loadCompanyPack(join(repoRoot, 'packs', 'mixue-02097')));
  const bothPacks = [spacex, mixue];

  it('verifies A-01 zero custom TypeScript code and A-10 SpaceX & Mixue domain invariants', () => {
    assert.equal(spacex.pack.customTsLines, 0);
    assert.equal(mixue.pack.customTsLines, 0);

    // SpaceX A-10 checks:
    // 1. 2026Q3 snapshot matches SEC primary filing ($14.57B rev, $2.79B EBIT, $4.40B NI, $2.4B total SBC)
    const q3 = spacex.pack.meta.calendar.snapshots.find((s) => s.snapshot_id === '2026Q3')!;
    assert.equal(q3.metrics.revenue!.value, 14.575);
    assert.equal(q3.metrics.si_revenue!.value, 7.560);
    assert.equal(q3.metrics.connectivity_revenue!.value, 5.248);
    assert.equal(q3.metrics.space_revenue!.value, 1.767);
    assert.equal(q3.metrics.net_income!.value, 4.404);
    assert.equal(q3.metrics.sbc_total!.value, 2.363);

    // 2. $62.959B RPO/Backlog is strictly off-statement (on-BS deferred_revenue is exact 10-Q $17.520B = $10.784B + $6.736B, NOT $63B!)
    const rpo = spacex.pack.meta.off_statement_metrics.find((m) => m.id === 'rpo_backlog')!;
    assert.equal(rpo.values_by_period['2026Q3']!.value, 62.959);
    assert.equal(spacex.pack.model.accounting.anchor_balance_sheet.deferred_revenue.value, 17.520);
    assert.equal(spacex.pack.model.accounting.anchor_balance_sheet.sale_leaseback_debt.value, 12.897);
    assert.equal(spacex.pack.meta.current_diluted_shares.value, 14.114);

    // 3. Undisclosed FY23A BS lines remain na('undisclosed'), never 0; FY23A/FY24A/FY25A aligned to Form 424B4 (S2-BL-04)
    const spxFull = spacex.evaluateFull();
    assert.equal(spxFull.accounting.byPeriod.FY23A!.balanceSheet.totalAssets.status, 'na');
    assert.equal(cellNumericValue(spxFull.accounting.byPeriod.FY23A!.balanceSheet.totalEquity), 11.943);
    assert.equal(cellNumericValue(spxFull.accounting.byPeriod.FY24A!.balanceSheet.totalAssets), 57.062);
    assert.equal(cellNumericValue(spxFull.accounting.byPeriod.FY24A!.balanceSheet.totalLiabilities), 31.258);
    assert.equal(cellNumericValue(spxFull.accounting.byPeriod.FY24A!.balanceSheet.totalEquity), 25.804);
    assert.equal(cellNumericValue(spxFull.accounting.byPeriod.FY24A!.balanceSheet.ppeNet), 21.147);
    assert.equal(cellNumericValue(spxFull.accounting.byPeriod.FY24A!.balanceSheet.deferredRevenue), 10.179);
    assert.equal(cellNumericValue(spxFull.accounting.byPeriod.FY24A!.balanceSheet.cashAndEquivalents), 11.385);
    assert.equal(cellNumericValue(spxFull.accounting.byPeriod.FY24A!.balanceSheet.shortTermInvestments), 0.8);
    assert.equal(spxFull.accounting.byPeriod.FY23A!.segmentEbitDisclosed, true);
    assert.equal(spxFull.accounting.byPeriod.FY24A!.segmentEbitDisclosed, true);
    assert.equal(spxFull.accounting.byPeriod.FY25A!.segmentEbitDisclosed, true);

    // 4. Setting booster max reuses = 1 (expendable rocket) triggers manufacturing cap constraint c_booster_mfg_launch_cap = 28
    const expendableEval = spacex.evaluateCore({ v_booster_max_reuses: 1 });
    const launchCell = expendableEval.modelEval.getCell('c_booster_mfg_launch_cap', 'FY27E');
    assert.equal(launchCell.status, 'constrained');
    if (launchCell.status === 'constrained') {
      assert.equal(launchCell.value, 28);
      assert.equal(launchCell.bound, 'max');
    }

    // Mixue A-10 & S2-BL-05 checks:
    // 1. IFRS_HKFRS16, 216.3926亿 cash & wealth mgmt, 0 bank debt labeled 零计息银行借款, 785亿 GMV off-statement
    assert.equal(mixue.pack.meta.accounting_profile, 'IFRS_HKFRS16');
    assert.ok(mixue.pack.meta.debt_status_statement.includes('零计息银行借款'));
    assert.equal(mixue.pack.model.accounting.anchor_balance_sheet.notes_and_bank_debt.value, 0);
    const gmvOff = mixue.pack.meta.off_statement_metrics.find((m) => m.id === 'system_retail_gmv')!;
    assert.equal(gmvOff.values_by_period.FY25A!.value, 785.0);
    const mxFull = mixue.evaluateFull();
    assert.equal(cellNumericValue(mxFull.accounting.byPeriod.FY22A!.incomeStatement.rdExpense), 0.32304);
    assert.equal(cellNumericValue(mxFull.accounting.byPeriod.FY25A!.incomeStatement.incomeTaxExpense), 16.23087);
    assert.equal(cellNumericValue(mxFull.accounting.byPeriod.FY25A!.incomeStatement.netIncome), 59.27077);
    assert.ok(
      Math.abs((cellNumericValue(mxFull.accounting.byPeriod.FY25A!.incomeStatement.netIncomeAttributableToParent) ?? 0) - 58.86704) < 1e-6,
    );
    assert.equal(cellNumericValue(mxFull.accounting.byPeriod.FY22A!.balanceSheet.totalAssets), 99.45356);
    assert.equal(cellNumericValue(mxFull.accounting.byPeriod.FY24A!.balanceSheet.totalEquity), 150.6082);

    // 2. cupsDay = 0 returns undefined('never_payback') (NOT 99.9!) and shrinks stores via lagged ROI flywheel
    const zeroCups = mixue.evaluateCore({ v_cups_per_day: 0 });
    const pb27 = zeroCups.modelEval.getCell('store_payback_months', 'FY27E');
    assert.equal(pb27.status, 'undefined');
    if (pb27.status === 'undefined') assert.equal(pb27.reason, 'never_payback');
    const st26 = zeroCups.modelEval.getNumberOrNull('global_stores_total', 'FY26E')!;
    const st30 = zeroCups.modelEval.getNumberOrNull('global_stores_total', 'FY30E')!;
    assert.ok(st30 < st26 - 15000, `Expected store contraction when cupsDay=0 (${st26} -> ${st30})`);
  });

  it('passes Gate A-13 (Period & Stub Period Lock Semantics)', () => {
    const out = runGateA13(bothPacks);
    assert.equal(out.passed, true, out.errors.join('\n'));
  });

  it('passes Gate A-14 (Corners + Pairwise + 2,000 Fixed-Seed LHS per Pack in < 2s with 0 NaN/Infinity)', () => {
    const out = runGateA14(bothPacks, 2000);
    assert.equal(out.passed, true, out.errors.join('\n'));
    assert.ok(out.elapsedMs < 2000, `A-14 exceeded 2000ms budget: ${out.elapsedMs.toFixed(1)}ms`);
  });

  it('passes Gate A-15 (Full Post-Anchor 3-Statement + Balanced Sankey & Pre-Anchor Disclosed Identities)', () => {
    const out = runGateA15(bothPacks);
    assert.equal(out.passed, true, out.errors.join('\n'));
  });

  it('passes Gate A-16 (Historical Precision Reconciliation & SPACEX_FIN_DATA 3x10 Regression Interceptor)', () => {
    const faultyMd = readFileSync(
      join(repoRoot, 'tests', 'fixtures', 'spacex_fin_data_with_known_3x10_bugs.md'),
      'utf8',
    );
    const out = runGateA16(bothPacks, faultyMd);
    assert.equal(out.passed, true, out.errors.join('\n'));
  });

  it('passes Gate A-17 (SOTP, Fade Decomposition, Single-SBC Deduction, FX & Joint-Scenario Identities)', () => {
    const out = runGateA17(bothPacks);
    assert.equal(out.passed, true, out.errors.join('\n'));
  });

  it('passes Gate A-18 (Slider Range Envelope, Leaf-Driver-Only Binding & Constrained Badges)', () => {
    const out = runGateA18(bothPacks);
    assert.equal(out.passed, true, out.errors.join('\n'));
  });
});
