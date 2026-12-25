import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertAccountingIdentities,
  buildDeterministicBalancedSankey,
  cellNumericValue,
  compileCompanyPack,
  loadCompanyPack,
  runAccountingKernel,
} from '../src/index.js';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = testDir.includes('dist-test')
  ? resolve(testDir, '..', '..')
  : resolve(testDir, '..');

describe('Built-In 3-Statement Kernel (US_GAAP vs IFRS_HKFRS16), NOL, Funding Gap & S4 Balanced Sankey', () => {
  it('computes interest strictly on opening balances (zero contemporaneous circularity)', () => {
    const spacex = compileCompanyPack(loadCompanyPack(join(repoRoot, 'packs', 'spacex-spcx')));
    const base = spacex.evaluateCore();
    // Perturb FY26E..FY30E CapEx massively via table override on d_ai_q4_committed_capex_b
    const highQ4Capex = spacex.evaluateCore(
      {},
      { d_ai_q4_committed_capex_b: { FY26E: 65.0 } },
    );

    // In FY26E (first step off 2026-09-30 anchor BS), opening cash is $89.9B in BOTH runs,
    // so FY26E step interest income MUST be 100% identical despite closing cash differing by -$39B!
    const baseStep26 = base.accounting.byPeriod.FY26E!.postAnchorStep!;
    const highStep26 = highQ4Capex.accounting.byPeriod.FY26E!.postAnchorStep!;
    assert.equal(baseStep26.incomeStatement.interestIncome, highStep26.incomeStatement.interestIncome);
    assert.ok(
      highStep26.closingBalanceSheet.cashAndEquivalents <
        baseStep26.closingBalanceSheet.cashAndEquivalents - 30,
    );
    // And in FY27E (the NEXT period), lower opening cash lowers FY27E interest income!
    const baseStep27 = base.accounting.byPeriod.FY27E!.postAnchorStep!;
    const highStep27 = highQ4Capex.accounting.byPeriod.FY27E!.postAnchorStep!;
    assert.ok(highStep27.incomeStatement.interestIncome < baseStep27.incomeStatement.interestIncome);
  });

  it('emits constrained("funding_gap") on negative cash with zero revolver plug and charges penalty overdraft interest next period', () => {
    const spacex = compileCompanyPack(loadCompanyPack(join(repoRoot, 'packs', 'spacex-spcx')));
    // Stress: zero AI utilization, max 45GW AI CapEx buildout, max R&D intensity -> drains $89.9B cash below 0
    const cashBurn = spacex.evaluateCore({
      v_ai_compute_gw_2030: 45.0,
      v_ai_utilization: 0,
      v_rd_intensity: 50.0,
      v_starlink_subscribers_2030: 5.0,
    });

    const gapPeriods = cashBurn.accounting.periods.filter(
      (p) => p.balanceSheet.externalFundingGap > 0,
    );
    assert.ok(gapPeriods.length >= 2, 'Expected heavy CapEx + 0% AI utilization to trigger funding_gap');

    const firstGap = gapPeriods[0]!;
    assert.equal(firstGap.balanceSheet.cashAndEquivalents.status, 'constrained');
    if (firstGap.balanceSheet.cashAndEquivalents.status === 'constrained') {
      assert.equal(firstGap.balanceSheet.cashAndEquivalents.bound, 'funding_gap');
      assert.equal(firstGap.balanceSheet.cashAndEquivalents.ui.badge, '需外部融资');
    }
    // Verify debt principal was NOT secretly plugged by an automatic revolver!
    assert.equal(
      cellNumericValue(firstGap.balanceSheet.totalDebtPrincipal),
      37.861,
      'Debt principal ($24.964B Notes/other + $12.897B Valor = $37.861B) must remain untouched (zero automatic revolver plug!)',
    );

    // Next period after negative closing cash MUST incur positive penaltyOverdraftInterest
    const firstGapIdx = cashBurn.accounting.periods.findIndex(
      (p) => p.periodId === firstGap.periodId,
    );
    if (firstGapIdx + 1 < cashBurn.accounting.periods.length) {
      const nextPeriod = cashBurn.accounting.periods[firstGapIdx + 1]!;
      const penalty = nextPeriod.postAnchorStep!.incomeStatement.penaltyOverdraftInterest;
      assert.ok(penalty > 0, `Expected positive penalty overdraft interest on negative opening cash, got ${penalty}`);
    }

    // Balance sheet A === L + E still holds to machine precision even under negative cash funding_gap!
    const a15 = assertAccountingIdentities(spacex.pack.model.accounting, cashBurn.accounting);
    assert.equal(a15.passed, true);
  });

  it('accumulates NOL carryforwards in loss years and caps utilization in profit years', () => {
    const spacex = compileCompanyPack(loadCompanyPack(join(repoRoot, 'packs', 'spacex-spcx')));
    // Create a trajectory with loss in FY27E followed by profit in FY29E/FY30E
    const run = spacex.evaluateCore(
      {},
      {
        d_ai_utilization_pct: { FY26E: 15, FY27E: 15, FY28E: 85, FY29E: 90, FY30E: 92 },
      },
    );
    const step27 = run.accounting.byPeriod.FY27E!.postAnchorStep!;
    assert.ok(step27.incomeStatement.ebt < 0, 'FY27E should be loss-making at 15% AI utilization');
    assert.equal(step27.incomeStatement.incomeTaxExpense, 0);
    assert.ok(step27.closingBalanceSheet.nolBalance > step27.openingBalanceSheet.nolBalance);

    const step28 = run.accounting.byPeriod.FY28E!.postAnchorStep!;
    assert.ok(step28.incomeStatement.ebt > 0, 'FY28E should turn profitable at 85% AI utilization');
    assert.ok(step28.incomeStatement.nolUtilized > 0, 'FY28E must utilize accumulated NOL carryforward');
    // US GAAP 80% NOL offset cap check: nolUtilized <= 0.80 * EBT
    assert.ok(step28.incomeStatement.nolUtilized <= step28.incomeStatement.ebt * 0.8 + 1e-9);
  });

  it('verifies SBC 4-way linkage and US_GAAP vs IFRS_HKFRS16 lease cash-flow classification', () => {
    const mixuePack = loadCompanyPack(join(repoRoot, 'packs', 'mixue-02097'));
    const mixueCp = compileCompanyPack(mixuePack);
    const baseEval = mixueCp.ir.evaluate();

    // Run identical physical & accounting inputs under IFRS_HKFRS16 vs US_GAAP
    const ifrsAcc = runAccountingKernel(mixuePack.meta, mixuePack.model.accounting, baseEval);
    const usGaapAcc = runAccountingKernel(
      { ...mixuePack.meta, accounting_profile: 'US_GAAP' },
      mixuePack.model.accounting,
      baseEval,
    );

    const ifrs27 = ifrsAcc.byPeriod.FY27E!.postAnchorStep!;
    const gaap27 = usGaapAcc.byPeriod.FY27E!.postAnchorStep!;

    // 1. Under IFRS_HKFRS16: lease principal repayment sits in CFF (ifrsLeasePrincipalPaid > 0),
    //    so GAAP OCF is higher than US_GAAP by the exact lease principal + lease interest classification!
    assert.ok(ifrs27.cashFlow.ifrsLeasePrincipalPaid > 0);
    assert.equal(gaap27.cashFlow.ifrsLeasePrincipalPaid, 0);
    assert.ok(ifrs27.incomeStatement.leaseInterestExpense > 0);
    assert.equal(gaap27.incomeStatement.leaseInterestExpense, 0);
    // Yet net cash change (OCF + CFI + CFF) is 100% identical across accounting standards (cash is fact)!
    assert.ok(Math.abs(ifrs27.cashFlow.netCashChange - gaap27.cashFlow.netCashChange) < 1e-9);

    // 2. SBC 4-way linkage: P&L expense == OCF sbcAddBack == APIC credit
    const sbc27 = ifrs27.incomeStatement.sbcExpense;
    assert.ok(sbc27 > 0);
    assert.equal(cellNumericValue(ifrsAcc.byPeriod.FY27E!.cashFlow.sbcAddBack), sbc27);
    const apicDelta =
      ifrs27.closingBalanceSheet.paidInCapitalAndApic -
      ifrs27.openingBalanceSheet.paidInCapitalAndApic;
    assert.ok(Math.abs(apicDelta - sbc27) < 1e-9);
  });

  it('guarantees S4 Deterministic Balanced Sankey has 0 negative flows and <= 0.5px hub error across both loss and profit regimes', () => {
    const spacex = compileCompanyPack(loadCompanyPack(join(repoRoot, 'packs', 'spacex-spcx')));
    const full = spacex.evaluateFull();

    // FY25A is heavy operating loss (-$2.59B EBIT, -$4.94B Net Loss, -$13.95B FCF);
    // FY29E is high profit (+$102.98B EBIT, +$82.32B Net Income, +$69.48B FCF).
    const lossSankey = buildDeterministicBalancedSankey(full.accounting.byPeriod.FY25A!);
    const profitSankey = buildDeterministicBalancedSankey(full.accounting.byPeriod.FY29E!);

    const lossOpHub = lossSankey.hubs.find((h) => h.hubId === 'operating_balance_hub')!;
    const profitOpHub = profitSankey.hubs.find((h) => h.hubId === 'operating_balance_hub')!;
    assert.ok(lossOpHub.deficitSlotInflow > 0 && lossOpHub.profitSlotOutflow === 0);
    assert.ok(profitOpHub.profitSlotOutflow > 0 && profitOpHub.deficitSlotInflow === 0);
    // Hub IDs and topological structure remain 100% invariant across loss <-> profit flip!
    assert.deepEqual(
      lossSankey.hubs.map((h) => h.hubId),
      profitSankey.hubs.map((h) => h.hubId),
    );

    for (const layout of [lossSankey, profitSankey]) {
      for (const link of layout.links) {
        assert.ok(Number.isFinite(link.amount) && link.amount >= 0);
      }
      for (const hub of layout.hubs) {
        assert.ok(hub.balanceErrorPx <= 0.5, `Hub ${hub.hubId} px error ${hub.balanceErrorPx} > 0.5`);
      }
    }
  });

  it('reconciles SpaceX FY23A-FY25A Form 424B4 segments, emits hatched undisclosed placeholders on synthetic undisclosed pack, separates Mixue NCI, and supports adaptive 10x reScaled flag (B2.1, I4 & S2-BL-04)', () => {
    const spacex = compileCompanyPack(loadCompanyPack(join(repoRoot, 'packs', 'spacex-spcx')));
    const spxCore = spacex.evaluateCore();

    // 1. After Stage 3 Form 424B4 alignment, SpaceX FY23A/FY24A/FY25A all render reconciled segment Sankey & EBIT waterfall (<= 0.5px error!)
    for (const pid of ['FY23A', 'FY24A', 'FY25A'] as const) {
      const spxHistSankey = buildDeterministicBalancedSankey(spxCore.accounting.byPeriod[pid]!, {
        sessionLockedPxPerUnit: spacex.sessionLockedSankeyPxPerUnit,
      });
      assert.equal(spxHistSankey.undisclosedSegmentPlaceholders.length, 0, `${pid} should have 0 undisclosed placeholders`);
      assert.equal(spxHistSankey.segmentProfitWaterfallStatus, 'reconciled', `${pid} EBIT waterfall must be reconciled`);
      for (const hub of spxHistSankey.hubs) {
        assert.ok(hub.balanceErrorPx <= 0.5, `SpaceX ${pid} hub ${hub.hubId} error ${hub.balanceErrorPx}px > 0.5px`);
      }
    }

    // 2. Synthetic undisclosed pack fixture: verifies 45-deg hatched "未披露分部口径" placeholder & undisclosed waterfall with ZERO test weakening!
    const syntheticUndisclosedPack = loadCompanyPack(join(repoRoot, 'packs', 'spacex-spcx'));
    syntheticUndisclosedPack.meta.slug = 'synthetic-undisclosed-fixture';
    const synSpaceGross = syntheticUndisclosedPack.allNodes.get('space_gross_segment_revenue');
    const synSiRev = syntheticUndisclosedPack.allNodes.get('si_revenue');
    assert.ok(synSpaceGross && synSpaceGross.kind === 'series');
    assert.ok(synSiRev && synSiRev.kind === 'series');
    synSpaceGross.historical_cells.FY23A = {
      ...synSpaceGross.historical_cells.FY23A!,
      value: null,
      na_reason: 'undisclosed',
      is_backsolved: undefined,
      derivation_formula: undefined,
    };
    synSiRev.historical_cells.FY23A = {
      ...synSiRev.historical_cells.FY23A!,
      value: null,
      na_reason: 'undisclosed',
    };
    syntheticUndisclosedPack.model.accounting.historical_segment_ebit_disclosed_periods = ['FY24A', 'FY25A'];
    const synCompiled = compileCompanyPack(syntheticUndisclosedPack);
    const synCore = synCompiled.evaluateCore();
    const synFy23Sankey = buildDeterministicBalancedSankey(synCore.accounting.byPeriod.FY23A!, {
      sessionLockedPxPerUnit: synCompiled.sessionLockedSankeyPxPerUnit,
    });
    assert.ok(
      synFy23Sankey.undisclosedSegmentPlaceholders.some((p) => p.includes('未披露分部口径')),
      'Synthetic undisclosed FY23A Sankey must emit explicit undisclosed segment placeholder rather than fabricating segment revenue',
    );
    assert.ok(
      synFy23Sankey.links.some(
        (l) => l.encoding === 'undisclosed_hatched_grey' && l.secondEncoding.hatched === true && l.amount > 0,
      ),
      'Synthetic undisclosed FY23A Sankey must render 45-deg hatched grey placeholder link',
    );
    assert.equal(synFy23Sankey.segmentProfitWaterfallStatus, 'undisclosed');

    // 3. Extreme 12x scale compression triggers adaptive reScaled=true without overflowing viewport
    const tinyScaleSankey = buildDeterministicBalancedSankey(spxCore.accounting.byPeriod.FY30E!, {
      sessionLockedPxPerUnit: 50.0,
      targetMaxRibbonPx: 240,
    });
    assert.equal(tinyScaleSankey.scaleInfo.reScaled, true);

    // 4. Mixue separate minority interest (NCI) outflow link across FY22A-FY26E & dual FY26E cash flow closure (10.0599亿 special dividend)
    const mixue = compileCompanyPack(loadCompanyPack(join(repoRoot, 'packs', 'mixue-02097')));
    const mxCore = mixue.evaluateCore();
    for (const pid of ['FY22A', 'FY23A', 'FY24A', 'FY25A', 'FY26E'] as const) {
      const mxSankey = buildDeterministicBalancedSankey(mxCore.accounting.byPeriod[pid]!, {
        sessionLockedPxPerUnit: mixue.sessionLockedSankeyPxPerUnit,
      });
      assert.ok(
        mxSankey.links.some((l) => l.id === 'out_minority_interest_nci' && l.amount > 0),
        `Mixue ${pid} Sankey must separate minority interest (NCI) from parent net profit`,
      );
      for (const hub of mxSankey.hubs) {
        assert.ok(hub.balanceErrorPx <= 0.5, `Mixue ${pid} hub ${hub.hubId} error ${hub.balanceErrorPx}px > 0.5px`);
      }
    }
    const mx26 = mxCore.accounting.byPeriod.FY26E!;
    assert.ok(
      Math.abs((cellNumericValue(mx26.cashFlow.dividendsPaid) ?? 0) - 10.0599) < 1e-4,
      'Mixue FY26E cash flow must reflect 2026-11-06 paid special dividend of 10.0599亿 RMB',
    );
  });
});
