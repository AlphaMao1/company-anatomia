import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildCausalDag,
  CalendarSpec,
  compileCompanyPack,
  compileModelIR,
  FormulaCompileError,
  loadCompanyPack,
  parseExpression,
  sliderTrackToValue,
  valueToSliderTrack,
} from '../src/index.js';
import type { AnyModelNode } from '../src/index.js';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = testDir.includes('dist-test')
  ? resolve(testDir, '..', '..')
  : resolve(testDir, '..');

const MINI_CALENDAR: CalendarSpec = {
  fiscal_years: ['FY24A', 'FY25A', 'FY26E', 'FY27E', 'FY28E', 'FY29E'],
  fiscal_year_numbers: [2024, 2025, 2026, 2027, 2028, 2029],
  actual_through: 'FY25A',
  fiscal_year_end_mmdd: '12-31',
  snapshots: [],
};

function makeDriver(
  id: string,
  val: number,
  opts: { unit?: string; scale?: number; currency?: string | null } = {},
): AnyModelNode {
  return {
    id,
    kind: 'driver',
    label: id,
    layer: 'S6',
    unit: opts.unit ?? '1',
    scale: opts.scale ?? 1,
    currency: opts.currency ?? null,
    measure_kind: 'flow',
    default_value: val,
    historical_cells: {},
    mechanism: 'test driver',
    source_id: 'SRC-TEST',
    tag: 'modeled',
  };
}

function makeSeries(
  id: string,
  forecast_expr: string,
  opts: {
    unit?: string;
    scale?: number;
    currency?: string | null;
    historical_cells?: Record<string, ReturnType<typeof histCell>>;
  } = {},
): AnyModelNode {
  return {
    id,
    kind: 'series',
    label: id,
    layer: 'S5',
    unit: opts.unit ?? '1',
    scale: opts.scale ?? 1,
    currency: opts.currency ?? null,
    measure_kind: 'flow',
    historical_cells: opts.historical_cells ?? {},
    period_expressions: {},
    forecast_expr,
    mechanism: 'test series',
    source_id: 'SRC-TEST',
  };
}

function histCell(value: number | null, unit = '1', scale = 1, currency: string | null = null) {
  return {
    value,
    unit,
    scale,
    currency,
    measure_kind: 'flow' as const,
    precision: 2,
    source_id: 'SRC-TEST',
    tag: 'audited' as const,
    ...(value === null ? { na_reason: 'undisclosed' as const } : {}),
  };
}

describe('Whitelisted AST Parser, Quantity Dimensions, vintage() & Sensitivity Engine', () => {
  it('blocks forbidden syntax: eval, property access, indexing, unknown calls, and dynamic lag steps', () => {
    assert.throws(() => parseExpression('eval("1+1")'), FormulaCompileError);
    assert.throws(() => parseExpression('globalThis.process'), FormulaCompileError);
    assert.throws(() => parseExpression('arr[0]'), FormulaCompileError);
    assert.throws(() => parseExpression('Math.sin(x)'), FormulaCompileError);
    assert.throws(() => parseExpression('lag(rev, step_var)'), FormulaCompileError);
    assert.throws(() => parseExpression('vintage(capex, life, dynamic_span)'), FormulaCompileError);
    assert.throws(() => parseExpression('where(x > 0, "bad_string", 0)'), FormulaCompileError);
  });

  it('enforces Research Studio Quantity dimensions, currencies, fx(), and bare-zero identity', () => {
    // 1. Adding USD + CNY without fx() MUST fail at compile time with currency_mismatch
    assert.throws(
      () =>
        compileModelIR(
          MINI_CALENDAR,
          [
            makeDriver('usd_val', 10, { unit: 'currency', scale: 1e6, currency: 'USD' }),
            makeDriver('cny_val', 70, { unit: 'currency', scale: 1e6, currency: 'CNY' }),
            makeSeries('bad_sum', 'usd_val + cny_val', { unit: 'currency', scale: 1e6, currency: 'USD' }),
          ],
          [],
        ),
      (err: unknown) => err instanceof FormulaCompileError && err.code === 'currency_mismatch',
    );

    // 2. Adding GW + USD MUST fail with unit_mismatch
    assert.throws(
      () =>
        compileModelIR(
          MINI_CALENDAR,
          [
            makeDriver('gw_val', 2, { unit: 'GW' }),
            makeDriver('usd_val', 10, { unit: 'currency', scale: 1e9, currency: 'USD' }),
            makeSeries('bad_add', 'gw_val + usd_val', { unit: 'currency', scale: 1e9, currency: 'USD' }),
          ],
          [],
        ),
      (err: unknown) => err instanceof FormulaCompileError && err.code === 'unit_mismatch',
    );

    // 3. Fractional power on dimensional quantity MUST fail with dimensional_fractional_power
    assert.throws(
      () =>
        compileModelIR(
          MINI_CALENDAR,
          [
            makeDriver('usd_val', 9, { unit: 'currency', scale: 1, currency: 'USD' }),
            makeSeries('bad_sqrt', 'usd_val ** 0.5'),
          ],
          [],
        ),
      (err: unknown) =>
        err instanceof FormulaCompileError && err.code === 'dimensional_fractional_power',
    );

    // 4. Bare zero additive/comparison identity + fx() cross-currency + scale (% and 1e6 -> 1e8)
    const ir = compileModelIR(
      MINI_CALENDAR,
      [
        makeDriver('cny_rev_m', 250, { unit: 'currency', scale: 1e6, currency: 'CNY' }),
        makeDriver('margin_pct', 20, { unit: '%', scale: 1 }),
        makeDriver('fx_cny_hkd', 1.08, { unit: 'HKD/CNY', scale: 1 }),
        makeSeries('cny_profit_yi', 'max(0, cny_rev_m * margin_pct)', {
          unit: 'currency',
          scale: 1e8,
          currency: 'CNY',
        }),
        makeSeries('hkd_profit_yi', 'fx(cny_profit_yi, fx_cny_hkd, "HKD")', {
          unit: 'currency',
          scale: 1e8,
          currency: 'HKD',
        }),
      ],
      [],
    );
    const ev = ir.evaluate();
    // 250M CNY * 20% = 50M CNY = 0.50 亿 CNY -> * 1.08 = 0.54 亿 HKD
    assert.ok(Math.abs((ev.getNumberOrNull('cny_profit_yi', 'FY26E') ?? 0) - 0.5) < 1e-12);
    assert.ok(Math.abs((ev.getNumberOrNull('hkd_profit_yi', 'FY26E') ?? 0) - 0.54) < 1e-12);
  });

  it('propagates tagged cell states (zero_denominator, never_payback, na) with zero silent NaN/Infinity', () => {
    const ir = compileModelIR(
      MINI_CALENDAR,
      [
        makeDriver('num', 100),
        makeDriver('denom', 0),
        makeDriver('neg_val', -9),
        makeSeries('div_zero', 'num / denom'),
        makeSeries('downstream_of_div_zero', 'div_zero + 50'),
        makeSeries('payback_guard', 'where(denom > 0, num / denom, fail("never_payback"))'),
        makeSeries('neg_sqrt', 'neg_val ** 0.5'),
        makeSeries('bad_clamp', 'clamp(5, 10, 2)'),
        makeSeries('hist_na_source', '10', {
          historical_cells: {
            FY24A: histCell(null),
            FY25A: histCell(20),
          },
        }),
        makeSeries('downstream_of_na', 'hist_na_source * 2'),
      ],
      [],
    );
    const ev = ir.evaluate();
    const dz = ev.getCell('div_zero', 'FY26E');
    assert.equal(dz.status, 'undefined');
    if (dz.status === 'undefined') {
      assert.equal(dz.reason, 'zero_denominator');
    }
    assert.equal(ev.getCell('downstream_of_div_zero', 'FY26E').status, 'undefined');

    const pb = ev.getCell('payback_guard', 'FY26E');
    assert.equal(pb.status, 'undefined');
    if (pb.status === 'undefined') {
      assert.equal(pb.reason, 'never_payback');
      assert.equal(pb.ui.badge, '永不回本');
    }

    const ns = ev.getCell('neg_sqrt', 'FY26E');
    assert.equal(ns.status, 'undefined');
    if (ns.status === 'undefined') assert.equal(ns.reason, 'negative_fractional_power');

    const bc = ev.getCell('bad_clamp', 'FY26E');
    assert.equal(bc.status, 'undefined');
    if (bc.status === 'undefined') assert.equal(bc.reason, 'invalid_clamp_bounds');

    // Undisclosed historical cell must stay NA and propagate NA (never silently 0!)
    const naCell = ev.getCell('downstream_of_na', 'FY24A');
    assert.equal(naCell.status, 'na');
    assert.equal(ev.getNumberOrNull('downstream_of_na', 'FY25A'), 40);

    // Underlying Float64Arrays must contain 0 NaN/Infinity
    for (const v of ev.workspace.displayValues) assert.ok(Number.isFinite(v));
    for (const v of ev.workspace.baseAmounts) assert.ok(Number.isFinite(v));
  });

  it('convolves single-impulse CapEx via vintage() so cumulative depreciation equals 100% of CapEx even for fractional life', () => {
    const tenYrCal: CalendarSpec = {
      fiscal_years: ['FY23A', 'FY24E', 'FY25E', 'FY26E', 'FY27E', 'FY28E', 'FY29E', 'FY30E'],
      fiscal_year_numbers: [2023, 2024, 2025, 2026, 2027, 2028, 2029, 2030],
      actual_through: 'FY23A',
      fiscal_year_end_mmdd: '12-31',
      snapshots: [],
    };
    const ir = compileModelIR(
      tenYrCal,
      [
        makeDriver('life_yr', 3.5, { unit: 'year' }),
        makeSeries('impulse_capex', 'where(period_year == 2024, d_capex_amt, 0)', {
          unit: 'currency',
          scale: 1e9,
          currency: 'USD',
          historical_cells: { FY23A: histCell(0, 'currency', 1e9, 'USD') },
        }),
        makeDriver('d_capex_amt', 140, { unit: 'currency', scale: 1e9, currency: 'USD' }),
        makeSeries('da_stream', 'vintage(impulse_capex, life_yr, 10)', {
          unit: 'currency',
          scale: 1e9,
          currency: 'USD',
          historical_cells: { FY23A: histCell(0, 'currency', 1e9, 'USD') },
        }),
      ],
      [],
    );
    const dagBefore = buildCausalDag(ir);
    const ev35 = ir.evaluate();
    const da35 = tenYrCal.fiscal_years.map((p) => ev35.getNumberOrNull('da_stream', p) ?? 0);
    // 140 / 3.5 = 40 in 2024, 40 in 2025, 40 in 2026, 20 in 2027, 0 thereafter -> sum = 140.0 exact!
    assert.deepEqual(
      da35.map((x) => Number(x.toFixed(6))),
      [0, 40, 40, 40, 20, 0, 0, 0],
    );
    assert.ok(Math.abs(da35.reduce((a, b) => a + b, 0) - 140) < 1e-9);
    assert.ok(dagBefore.edges.length > 0);
  });

  it('verifies piecewise-linear slider mapping, table year-override > slider priority, Causal DAG Top-N paths, Tornado & 5x5 matrix', () => {
    const cp = compileCompanyPack(loadCompanyPack(join(repoRoot, 'packs', 'spacex-spcx')));
    const v = cp.pack.model.drivers.valves.find((x) => x.id === 'v_ai_compute_gw_2030')!;

    // Piecewise-linear track boundaries: 0 -> min, 0.2 -> hist_min, 0.8 -> hist_max, 1.0 -> max
    assert.ok(Math.abs(sliderTrackToValue(v, 0) - v.min) < 1e-9);
    assert.ok(Math.abs(sliderTrackToValue(v, 0.2) - v.piecewise_domain.hist_min) < 1e-9);
    assert.ok(Math.abs(sliderTrackToValue(v, 0.8) - v.piecewise_domain.hist_max) < 1e-9);
    assert.ok(Math.abs(sliderTrackToValue(v, 1.0) - v.max) < 1e-9);
    for (const sampleU of [0.05, 0.2, 0.47, 0.8, 0.93]) {
      const val = sliderTrackToValue(v, sampleU);
      const backU = valueToSliderTrack(v, val);
      assert.ok(Math.abs(backU - sampleU) < 1e-9);
    }

    // Table per-year override takes strict priority over slider & emits "2 年被覆写"
    const ovEval = cp.evaluateCore(
      { v_ai_compute_gw_2030: 20.0 },
      { d_ai_compute_gw: { FY28E: 11.5, FY29E: 14.25 } },
    );
    assert.equal(ovEval.modelEval.getNumberOrNull('d_ai_compute_gw', 'FY28E'), 11.5);
    assert.equal(ovEval.modelEval.getNumberOrNull('d_ai_compute_gw', 'FY29E'), 14.25);
    const report = ovEval.modelEval.driverInputs.valveReports.find(
      (r) => r.valveId === 'v_ai_compute_gw_2030',
    )!;
    assert.equal(report.overriddenYearCount, 2);
    assert.equal(report.overrideBadgeText, '2 年被覆写');

    // Causal DAG Top-3 Impact Paths & Row Dependency Inspector
    const topPaths = cp.getTopCausalPaths('v_ai_compute_gw_2030', 'consolidated_revenue_model', 3);
    assert.ok(topPaths.paths.length >= 1);
    assert.equal(topPaths.paths[0]!.nodeIds[0], 'd_ai_compute_gw');
    assert.equal(
      topPaths.paths[0]!.nodeIds[topPaths.paths[0]!.nodeIds.length - 1],
      'consolidated_revenue_model',
    );
    const rowDeps = cp.inspectNodeDependencies('si_revenue');
    assert.ok(rowDeps.directUpstream.includes('si_compute_cloud_revenue'));
    assert.ok(rowDeps.qualitativeUpstream.includes('q_customer_b_concentration_risk'));

    // Reasonable-band Absolute-Delta Tornado & 5x5 Sensitivity Matrix (< 200ms budget)
    const t0 = performance.now();
    const tornado = cp.runTornadoOnFairValue();
    const matrix5x5 = cp.run5x5OnFairValue('v_wacc', 'v_ai_compute_gw_2030');
    const elapsed = performance.now() - t0;
    assert.ok(elapsed < 200, `Tornado + 5x5 sensitivity took ${elapsed.toFixed(1)}ms (> 200ms)`);
    assert.equal(tornado.items.length, cp.pack.model.drivers.valves.length);
    assert.ok(tornado.items[0]!.swingAbs >= tornado.items[1]!.swingAbs);
    assert.equal(matrix5x5.grid.length, 5);
    assert.equal(matrix5x5.grid[0]!.length, 5);
  });

  it('enforces historical_cells lock priority strictly over period_expressions when t <= actualIndex (I3) and 5-arg unified vintage() (B5)', () => {
    const lockedSeries: AnyModelNode = {
      id: 'locked_hist_node',
      kind: 'series',
      label: 'Locked Hist Node',
      layer: 'S4',
      unit: 'currency',
      scale: 1e9,
      currency: 'USD',
      measure_kind: 'flow',
      historical_cells: {
        FY24A: histCell(42.5, 'currency', 1e9, 'USD'),
        FY25A: histCell(58.0, 'currency', 1e9, 'USD'),
      },
      period_expressions: {
        FY24A: 'd_override_attempt * 10',
        FY25A: 'd_override_attempt * 10',
        FY26E: 'd_override_attempt * 2',
      },
      forecast_expr: 'd_override_attempt',
      mechanism: 'I3 historical lock priority test',
      source_id: 'SRC-TEST',
    };
    const ir = compileModelIR(
      MINI_CALENDAR,
      [
        makeDriver('d_override_attempt', 99, { unit: 'currency', scale: 1e9, currency: 'USD' }),
        makeDriver('d_anchor_pool', 100, { unit: 'currency', scale: 1e9, currency: 'USD' }),
        makeDriver('d_rem_factor', 0.5, { unit: '1' }),
        makeDriver('d_pool_life', 4, { unit: 'year' }),
        makeSeries('s_zero_capex', '0', {
          unit: 'currency',
          scale: 1e9,
          currency: 'USD',
          historical_cells: {
            FY24A: histCell(0, 'currency', 1e9, 'USD'),
            FY25A: histCell(0, 'currency', 1e9, 'USD'),
          },
        }),
        makeSeries(
          's_stock_da',
          'vintage(s_zero_capex, d_pool_life, 10, d_anchor_pool, d_rem_factor)',
          {
            unit: 'currency',
            scale: 1e9,
            currency: 'USD',
            historical_cells: {
              FY24A: histCell(0, 'currency', 1e9, 'USD'),
              FY25A: histCell(0, 'currency', 1e9, 'USD'),
            },
          },
        ),
        lockedSeries,
      ],
      [],
    );
    const ev = ir.evaluate();
    // FY24A and FY25A (t <= actualIndex) MUST stay locked to historical_cells (42.5, 58.0), ignoring period_expressions!
    assert.equal(ev.getNumberOrNull('locked_hist_node', 'FY24A'), 42.5);
    assert.equal(ev.getNumberOrNull('locked_hist_node', 'FY25A'), 58.0);
    // FY26E (t > actualIndex) uses period_expressions['FY26E'] = 99 * 2 = 198
    assert.equal(ev.getNumberOrNull('locked_hist_node', 'FY26E'), 198);

    // 5-arg vintage: anchor_nbv = 100, life = 4, rem_factor = 0.5 -> remaining life = 2.0 yrs -> 50/yr in FY26E & FY27E, 0 thereafter
    const stockDa = ['FY26E', 'FY27E', 'FY28E', 'FY29E'].map(
      (p) => ev.getNumberOrNull('s_stock_da', p) ?? 0,
    );
    assert.deepEqual(
      stockDa.map((x) => Number(x.toFixed(6))),
      [50, 50, 0, 0],
    );
  });

  it('connects end-to-end Causal DAG from leaf sliders all the way to 3-statement & Fair Value per share nodes (I7)', () => {
    const cp = compileCompanyPack(loadCompanyPack(join(repoRoot, 'packs', 'spacex-spcx')));
    const pathToFv = cp.getTopCausalPaths('v_ai_compute_gw_2030', 'val_fair_value_per_share', 3);
    assert.ok(pathToFv.paths.length >= 1, 'Expected causal path from v_ai_compute_gw_2030 to val_fair_value_per_share');
    assert.equal(
      pathToFv.paths[0]!.nodeIds[pathToFv.paths[0]!.nodeIds.length - 1],
      'val_fair_value_per_share',
    );

    const pathProbToJoint = cp.getTopCausalPaths('v_prob_ai_hypergrowth', 'val_expected_fair_value_per_share', 3);
    assert.ok(pathProbToJoint.paths.length >= 1, 'Expected causal path from probability slider to val_joint_expected_per_share');

    const fvDeps = cp.inspectNodeDependencies('val_fair_value_per_share');
    assert.ok(fvDeps.directUpstream.includes('val_equity_value'));
    const segEvDeps = cp.inspectNodeDependencies('val_segment_ev_si');
    assert.ok(segEvDeps.directUpstream.includes('d_wacc_pct'));
    const ebitDeps = cp.inspectNodeDependencies('acct_consolidated_ebit');
    assert.ok(ebitDeps.directUpstream.includes('acct_consolidated_revenue'));
    assert.ok(ebitDeps.directUpstream.includes('acct_da_total'));
  });
});
