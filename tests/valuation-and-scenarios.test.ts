import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  compileCompanyPack,
  computeFirstPeriodRemainingYears,
  loadCompanyPack,
  runUnifiedJointScenarioValuation,
  StrategicFactor,
  validateValuationFxSpec,
} from '../src/index.js';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = testDir.includes('dist-test')
  ? resolve(testDir, '..', '..')
  : resolve(testDir, '..');

describe('Segment SOTP, Expandable Fade Period, Single-SBC Deduction & Unified Joint-Scenario Engine', () => {
  it('anchors fractional-year discounting strictly to as_of_price_date and expands Fade Period rows', () => {
    // SpaceX as_of_price_date = 2026-10-23 -> remaining days to 2026-12-31 = 69 days
    const remSpacex = computeFirstPeriodRemainingYears('2026-10-23', 2026, '12-31');
    assert.ok(Math.abs(remSpacex - 69 / 365) < 1e-12);

    // Mixue as_of_price_date = 2026-12-23 -> remaining days to 2026-12-31 = 8 days
    const remMixue = computeFirstPeriodRemainingYears('2026-12-23', 2026, '12-31');
    assert.ok(Math.abs(remMixue - 8 / 365) < 1e-12);

    const spacex = compileCompanyPack(loadCompanyPack(join(repoRoot, 'packs', 'spacex-spcx')));
    const sotp = spacex.evaluateCore().sotpValuation;
    assert.equal(sotp.fadeYears, 10);
    for (const seg of sotp.segments) {
      assert.equal(seg.fadeSchedule.length, 10);
      assert.ok(
        Math.abs(seg.pvExplicit + seg.pvFade + seg.pvTerminal - seg.segmentEnterpriseValue) < 1e-9,
      );
    }
    assert.ok(sotp.evDecompositionErrorAbs < 1e-10);
  });

  it('deducts SBC strictly ONCE (UFCF does not add back SBC; higher SBC directly reduces DCF fair value)', () => {
    const spacex = compileCompanyPack(loadCompanyPack(join(repoRoot, 'packs', 'spacex-spcx')));
    const base = spacex.evaluateCore().sotpValuation;
    const higherSbc = spacex.evaluateCore(
      {},
      { d_space_min_sbc_b: { FY26E: 5.5, FY27E: 5.5, FY28E: 5.5, FY29E: 5.5, FY30E: 5.5 } },
    ).sotpValuation;

    assert.equal(base.sbcDeductedOnceAudit.addedBackInDcfUfcf, false);
    assert.equal(base.sbcDeductedOnceAudit.futureShareDilutionApplied, false);
    assert.ok(
      higherSbc.fairValuePerShareTrading < base.fairValuePerShareTrading,
      'Higher SBC expense must reduce UFCF and DCF fair value per share when SBC is NOT added back',
    );
  });

  it('enforces coupled g <= WACC - 1pp guardrail, disables Gordon growth on non-positive terminal UFCF, and requires fx() across currencies', () => {
    const mixuePack = loadCompanyPack(join(repoRoot, 'packs', 'mixue-02097'));
    const mixue = compileCompanyPack(mixuePack);

    // 1. Missing fx_conversion on CNY -> HKD pack MUST throw
    assert.throws(() =>
      validateValuationFxSpec(mixuePack.meta, {
        ...mixuePack.model.valuation,
        fx_conversion: undefined,
      }),
    );

    // 2. Coupled g <= WACC - 1.0pp clamp (WACC = 7.0%, requested g = 7.2% -> clamped to <= 6.0% +/- segment delta)
    const clampedRun = mixue.evaluateCore({ v_wacc: 7.0, v_terminal_growth: 7.2 }).sotpValuation;
    for (const seg of clampedRun.segments) {
      assert.equal(seg.effectiveTerminalGrowthCell.status, 'constrained');
      if (seg.effectiveTerminalGrowthCell.status === 'constrained') {
        assert.equal(seg.effectiveTerminalGrowthCell.bound, 'wacc_spread');
        assert.ok(seg.effectiveTerminalGrowthCell.value <= seg.segmentWaccPct - 1.0 + 1e-9);
      }
    }

    // 3. Non-positive final UFCF disables perpetual Gordon growth
    const spacex = compileCompanyPack(loadCompanyPack(join(repoRoot, 'packs', 'spacex-spcx')));
    const negTerminal = spacex.evaluateCore(
      { v_ai_compute_gw_2030: 25.0, v_ai_utilization: 0 },
      {
        d_si_steady_margin_pct: { FY30E: 2.0 },
        d_si_steady_capex_pct: { FY30E: 35.0 },
      },
    ).sotpValuation;
    const siSeg = negTerminal.segments.find((s) => s.segmentId === 'si')!;
    assert.ok(siSeg.fadeSchedule[siSeg.fadeSchedule.length - 1]!.ufcf <= 0);
    assert.equal(siSeg.terminalMethodStatus.status, 'undefined');
    if (siSeg.terminalMethodStatus.status === 'undefined') {
      assert.equal(siSeg.terminalMethodStatus.reason, 'terminal_fcf_non_positive');
    }
    assert.equal(siSeg.pvTerminal, 0);
  });

  it('passes Joint-Scenario Iron-Law Identities ① & ②, preserves negative downside ΔV, and captures physical coupling interaction', () => {
    const factors: StrategicFactor[] = [
      {
        id: 'starship',
        label: '星舰降本',
        mechanism: 'test',
        outcomes: [
          { id: 'base', label: '基准', description: 'b', is_baseline: true, default_probability: 0.6, valve_overrides: { s: 0 } },
          { id: 'fast', label: '突破', description: 'u', is_baseline: false, default_probability: 0.4, valve_overrides: { s: 1 } },
        ],
      },
      {
        id: 'orbital_ai',
        label: '轨道算力',
        mechanism: 'test',
        outcomes: [
          { id: 'base', label: '基准', description: 'b', is_baseline: true, default_probability: 0.5, valve_overrides: { a: 0 } },
          { id: 'boom', label: '爆发', description: 'u', is_baseline: false, default_probability: 0.3, valve_overrides: { a: 1 } },
          { id: 'churn', label: '退租风险', description: 'd', is_baseline: false, default_probability: 0.2, valve_overrides: { a: -1 } },
        ],
      },
    ];

    // Supermodular coupled value function: V(s, a) = 100 + 30*s + 40*a + 25*(s == 1 && a == 1 ? 1 : 0)
    const evalCoupled = (ov: Readonly<Record<string, number>>) => {
      const s = ov.s ?? 0;
      const a = ov.a ?? 0;
      const synergy = s === 1 && a === 1 ? 25 : 0;
      const v = 100 + 30 * s + 40 * a + synergy;
      return { perShareTrading: v, equityValueReporting: v, enterpriseValueReporting: v };
    };

    const res = runUnifiedJointScenarioValuation(factors, evalCoupled);
    assert.equal(res.totalCartesianStates, 6);
    // Baseline = 100
    // Marginal(starship) = 0.4 * 30 = +12.0
    // Marginal(orbital_ai) = 0.3 * (+40) + 0.2 * (-40) = 12 - 8 = +4.0 (downside outcome has negative delta -40!)
    // Coupling interaction = P(s=1, a=1) * 25 = (0.4 * 0.3) * 25 = +3.0!
    // Exact E[V] = 100 + 12 + 4 + 3 = 119.0
    assert.ok(Math.abs(res.baselinePerShare - 100) < 1e-12);
    assert.ok(Math.abs(res.factorMarginalContributions[0]!.marginalContributionPerShare - 12) < 1e-12);
    assert.ok(Math.abs(res.factorMarginalContributions[1]!.marginalContributionPerShare - 4) < 1e-12);
    assert.ok(Math.abs(res.couplingInteractionPerShare - 3.0) < 1e-12);
    assert.ok(Math.abs(res.expectedFairValuePerShare - 119.0) < 1e-12);

    // Verify negative ΔV is explicitly preserved on downside outcome 'churn'
    const churnOutcome = res.resolvedFactors[1]!.outcomes.find((o) => o.outcomeId === 'churn')!;
    assert.equal(churnOutcome.singleFactorDeltaPerShare, -40);

    // Identity ①: Setting joint state (s=fast, a=boom) to 100% probability equals exact V(1, 1) = 195
    const state100 = runUnifiedJointScenarioValuation(factors, evalCoupled, {
      explicitFactorOutcomeProbs: {
        starship: { base: 0, fast: 1 },
        orbital_ai: { base: 0, boom: 1, churn: 0 },
      },
    });
    assert.ok(Math.abs(state100.expectedFairValuePerShare - 195) < 1e-12);

    // Identity ②: Removing synergy term makes function additive -> Coupling Interaction === 0
    const resAdditive = runUnifiedJointScenarioValuation(factors, (ov) => {
      const v = 100 + 30 * (ov.s ?? 0) + 40 * (ov.a ?? 0);
      return { perShareTrading: v, equityValueReporting: v, enterpriseValueReporting: v };
    });
    assert.ok(Math.abs(resAdditive.couplingInteractionPerShare) < 1e-12);
  });

  it('guarantees smooth linear probability slider continuity across 0 -> 0.5 -> 1 -> 1.5 -> 5% with zero cliff around 1% (B1.2)', () => {
    const spacex = compileCompanyPack(loadCompanyPack(join(repoRoot, 'packs', 'spacex-spcx')));
    const grid = [0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 5.0];
    const evCurve = grid.map(
      (pct) =>
        spacex.evaluateFull({ valveOverrides: { v_prob_ai_hypergrowth: pct } }).jointValuation
          .expectedFairValuePerShare,
    );

    for (let i = 1; i < grid.length; i++) {
      assert.ok(
        evCurve[i]! > evCurve[i - 1]!,
        `Expected strictly increasing E[V] from ${grid[i - 1]}% (${evCurve[i - 1]}) to ${grid[i]}% (${evCurve[i]})`,
      );
    }
    // Check uniform derivative dE[V]/dp across 0.5% -> 1.0% -> 1.5% (must be linear to machine precision!)
    const slopeBelow1 = (evCurve[4]! - evCurve[2]!) / (1.0 - 0.5);
    const slopeAbove1 = (evCurve[6]! - evCurve[4]!) / (1.5 - 1.0);
    assert.ok(
      Math.abs(slopeBelow1 - slopeAbove1) < 1e-6,
      `Discontinuous slope across 1% boundary: below=${slopeBelow1}, above=${slopeAbove1}`,
    );
  });

  it('eliminates AI R&D cross-talk across Space & Connectivity segments (B8.1) and drops Connectivity EV when booster reuses = 1 (B8.2)', () => {
    const spacex = compileCompanyPack(loadCompanyPack(join(repoRoot, 'packs', 'spacex-spcx')));
    const base = spacex.evaluateCore();
    const baseSpaceEv = base.sotpValuation.segments.find((s) => s.segmentId === 'space')!.segmentEnterpriseValue;
    const baseConnEv = base.sotpValuation.segments.find((s) => s.segmentId === 'connectivity')!.segmentEnterpriseValue;
    const baseSiEv = base.sotpValuation.segments.find((s) => s.segmentId === 'si')!.segmentEnterpriseValue;

    // B8.1: Activate AI Hypergrowth (30GW, 90% util, $24.5B/GW) alone -> Space EV & Connectivity EV must have ZERO cross-talk!
    const aiBoom = spacex.evaluateCore({
      v_ai_compute_gw_2030: 30,
      v_ai_utilization: 90,
      v_ai_rev_per_gw: 24.5,
    });
    const boomSpaceEv = aiBoom.sotpValuation.segments.find((s) => s.segmentId === 'space')!.segmentEnterpriseValue;
    const boomConnEv = aiBoom.sotpValuation.segments.find((s) => s.segmentId === 'connectivity')!.segmentEnterpriseValue;
    const boomSiEv = aiBoom.sotpValuation.segments.find((s) => s.segmentId === 'si')!.segmentEnterpriseValue;

    assert.ok(
      Math.abs(boomSpaceEv - baseSpaceEv) < 1e-9,
      `AI Hypergrowth must not pollute Space EV (base=${baseSpaceEv}, boom=${boomSpaceEv})`,
    );
    assert.ok(
      Math.abs(boomConnEv - baseConnEv) < 1e-9,
      `AI Hypergrowth must not pollute Connectivity EV (base=${baseConnEv}, boom=${boomConnEv})`,
    );
    assert.ok(boomSiEv > baseSiEv + 1500, 'AI Hypergrowth must expand SI EV substantially');

    // B8.2: Set booster max reuses = 1 (expendable rocket) -> internal Starlink replenishment halts,
    // constellation decays and hits constellation_capacity_cap, dropping Connectivity EV significantly below baseline!
    const expendable = spacex.evaluateCore({ v_booster_max_reuses: 1 });
    const expConnEv = expendable.sotpValuation.segments.find((s) => s.segmentId === 'connectivity')!.segmentEnterpriseValue;
    const subsCell30 = expendable.modelEval.getCell('c_effective_starlink_subscribers', 'FY30E');
    assert.equal(subsCell30.status, 'constrained');
    if (subsCell30.status === 'constrained') {
      assert.equal(subsCell30.bound, 'constellation_capacity_cap');
      assert.equal(subsCell30.ui.badge, '星座容量受限');
    }
    assert.ok(
      expConnEv < baseConnEv * 0.65,
      `Expected Connectivity EV to drop substantially when booster reuses = 1 (base=$${baseConnEv.toFixed(1)}B, expendable=$${expConnEv.toFixed(1)}B)`,
    );
  });
});
