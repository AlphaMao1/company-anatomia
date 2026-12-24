import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertAccountingIdentities,
  auditMagnitudeAndProvenance,
  cellNumericValue,
  compileCompanyPack,
  loadCompanyPack,
  cellOk,
  FormulaCompileError,
  runGateA15,
  runGateA16,
  validateAccountingNodeBindings,
} from '../src/index.js';
import type { LoadedCompanyPack } from '../src/index.js';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = testDir.includes('dist-test')
  ? resolve(testDir, '..', '..')
  : resolve(testDir, '..');

function clonePack(slug: string): LoadedCompanyPack {
  return loadCompanyPack(join(repoRoot, 'packs', slug));
}

describe('Mandatory Negative Mutation Gates (N1–N7: Zero Rubber-Stamping Proof)', () => {
  it('N1: mutating anchor BS total_assets by +1.0 MUST fail Gate A-15 with anchor_balance_sheet_imbalance', () => {
    const pack = clonePack('spacex-spcx');
    const origTotalAssets = pack.model.accounting.anchor_balance_sheet.total_assets.value!;
    pack.model.accounting.anchor_balance_sheet.total_assets = {
      ...pack.model.accounting.anchor_balance_sheet.total_assets,
      value: origTotalAssets + 1.0,
    };

    const mutatedCp = compileCompanyPack(pack);
    const a15Gate = runGateA15([mutatedCp]);
    assert.equal(a15Gate.passed, false, 'Gate A-15 MUST reject imbalanced anchor balance sheet');
    assert.ok(
      a15Gate.errors.some(
        (e) =>
          e.includes('anchor_balance_sheet_imbalance') ||
          e.includes('anchor_bs_assets_sum_mismatch'),
      ),
      `Expected anchor BS imbalance error, got: ${a15Gate.errors.join('; ')}`,
    );
  });

  it('N2: laundering a backsolved ("差额倒推") or undisclosed cell as tag="audited" MUST fail Gate A-16', () => {
    // Case 2a: Launder backsolved SI FY25A ($3.201B) as "audited" with is_backsolved=false
    const packBacksolve = clonePack('spacex-spcx');
    const siRevNode = packBacksolve.allNodes.get('si_revenue');
    assert.ok(siRevNode && siRevNode.kind === 'series');
    siRevNode.historical_cells.FY25A = {
      ...siRevNode.historical_cells.FY25A!,
      tag: 'audited',
      is_backsolved: false,
      note: '由合并营收减去其余两分部差额倒推得出',
    };
    const cpBacksolve = compileCompanyPack(packBacksolve);
    const outBacksolve = runGateA16([cpBacksolve]);
    assert.equal(
      outBacksolve.passed,
      false,
      'Gate A-16 MUST reject backsolved value laundered as audited',
    );
    assert.ok(
      outBacksolve.errors.some((e) => e.includes('si_revenue') && e.includes('FY25A')),
      `Expected si_revenue@FY25A provenance violation, got: ${outBacksolve.errors.join('; ')}`,
    );

    // Case 2b: Fabricate an audited numeric figure on undisclosed FY23A Space external revenue
    const packUndisclosed = clonePack('spacex-spcx');
    const spaceExtNode = packUndisclosed.allNodes.get('space_external_revenue');
    assert.ok(spaceExtNode && spaceExtNode.kind === 'series');
    spaceExtNode.historical_cells.FY23A = {
      value: 3.15,
      unit: 'currency',
      scale: 1e9,
      currency: 'USD',
      measure_kind: 'flow',
      precision: 3,
      source_id: 'SRC-SPACEX-SEC-10Q-2026Q3-PRIMARY',
      tag: 'audited',
    };
    const cpUndisclosed = compileCompanyPack(packUndisclosed);
    const outUndisclosed = runGateA16([cpUndisclosed]);
    assert.equal(
      outUndisclosed.passed,
      false,
      'Gate A-16 MUST reject fabricated audited number on undisclosed FY23A Space segment',
    );
    assert.ok(
      outUndisclosed.errors.some((e) => e.includes('space_external_revenue')),
      `Expected space_external_revenue benchmark rejection, got: ${outUndisclosed.errors.join('; ')}`,
    );
  });

  it('N3: generic zero-hardcoding table auditor MUST catch 10x child>parent, 10x column jump & backsolve laundering on an unseen company', () => {
    const unseenCompanyMarkdown = `
# 星河量子光刻股份有限公司 (XHQL) 财务底稿摘要

| 指标 (亿元) | FY23A | FY24A | FY25A | 备注与口径溯源 |
| --- | --- | --- | --- | --- |
| **集团合并总营业收入** | 120.0 | 145.0 | 168.0 | [审计实数] 年报合并口径 |
| ├─ 光刻胶耗材分部收入 | 18.0 | 22.0 | 26.5 | [官方披露] 由总营收减去机台与维保业务差额倒推 |
| **集团总资本开支** | 24.0 | 28.0 | 32.0 | [审计实数] 现金流量表购建固定资产 |
| └─ 极紫外光源模块资本开支 | 9.5 | 11.2 | 185.0 | [官方披露] 子分部小数点错位超过母项 |
| **晶圆检测服务收入** | 4.2 | 50.4 | 4.6 | [行业估算] 相邻年度无说明异常跳变 |
`;

    const findings = auditMagnitudeAndProvenance(unseenCompanyMarkdown);
    assert.ok(
      findings.some((f) => f.code === 'child_exceeds_parent_10x'),
      `Expected generic child_exceeds_parent_10x finding on unseen company, got: ${JSON.stringify(findings)}`,
    );
    assert.ok(
      findings.some((f) => f.code === 'unexplained_10x_column_jump'),
      `Expected generic unexplained_10x_column_jump finding on unseen company, got: ${JSON.stringify(findings)}`,
    );
    assert.ok(
      findings.some((f) => f.code === 'backsolved_laundered_as_official'),
      `Expected generic backsolved_laundered_as_official finding on unseen company, got: ${JSON.stringify(findings)}`,
    );
  });

  it('N4: omitting 9M26 realized CFF from SpaceX FY26E full-year cash flow statement MUST fail Gate A-15', () => {
    const spacex = compileCompanyPack(clonePack('spacex-spcx'));
    const core = spacex.evaluateCore();
    const fy26 = core.accounting.byPeriod.FY26E!;

    // Simulate the run_001 defect where FY26E CFF omitted 9M26 realized +$99.819B IPO/financing cash flow
    const brokenPeriods = core.accounting.periods.map((p) => {
      if (p.periodId !== 'FY26E') return p;
      const onlyStubRemCff = p.postAnchorStep!.cashFlow.cffTotal;
      return {
        ...p,
        cashFlow: {
          ...p.cashFlow,
          cffTotal: cellOk(onlyStubRemCff),
        },
      };
    });

    const brokenAccounting = {
      ...core.accounting,
      periods: brokenPeriods,
      byPeriod: {
        ...core.accounting.byPeriod,
        FY26E: brokenPeriods.find((p) => p.periodId === 'FY26E')!,
      },
    };

    assert.ok(
      Math.abs((cellNumericValue(fy26.cashFlow.cffTotal) ?? 0) - 99.819) < 1.0,
      'Baseline FY26E CFF must include 9M26 realized +$99.819B financing inflow',
    );

    const report = assertAccountingIdentities(spacex.pack.model.accounting, brokenAccounting, {
      modelEval: core.modelEval,
    });
    assert.equal(report.passed, false, 'A-15 MUST fail when 9M26 realized CFF is omitted from FY26E');
    assert.ok(
      report.violations.some((v) => v.code === 'full_year_cashflow_imbalance'),
      `Expected full_year_cashflow_imbalance, got: ${report.violations.map((v) => v.code).join(', ')}`,
    );
    assert.ok(
      report.violations.some((v) => v.code === 'full_year_cash_rollforward_mismatch'),
      `Expected full_year_cash_rollforward_mismatch, got: ${report.violations.map((v) => v.code).join(', ')}`,
    );
  });

  it('N5: breaking segment waterfall sum vs consolidated EBIT MUST fail Gate A-15 with segment_ebit_reconciliation', () => {
    const spacex = compileCompanyPack(clonePack('spacex-spcx'));
    const core = spacex.evaluateCore();

    // Perturb Connectivity FY27E segment operatingIncome by +$0.05B without changing consolidated EBIT
    const brokenPeriods = core.accounting.periods.map((p) => {
      if (p.periodId !== 'FY27E') return p;
      return {
        ...p,
        segments: p.segments.map((seg) =>
          seg.segmentId === 'connectivity'
            ? { ...seg, operatingIncome: seg.operatingIncome + 0.05 }
            : seg,
        ),
      };
    });

    const reportFull = assertAccountingIdentities(
      spacex.pack.model.accounting,
      { ...core.accounting, periods: brokenPeriods },
      { modelEval: core.modelEval, skipSankeyLayout: false },
    );
    assert.equal(reportFull.passed, false);
    assert.ok(
      reportFull.violations.some(
        (v) => v.code === 'segment_ebit_reconciliation' && v.periodId === 'FY27E',
      ),
      `Expected segment_ebit_reconciliation@FY27E, got: ${reportFull.violations.map((v) => v.code).join(', ')}`,
    );

    // Also verify fast-path (skipSankeyLayout: true) catches the exact same violation
    const reportFast = assertAccountingIdentities(
      spacex.pack.model.accounting,
      { ...core.accounting, periods: brokenPeriods },
      { modelEval: core.modelEval, skipSankeyLayout: true },
    );
    assert.equal(reportFast.passed, false);
    assert.ok(
      reportFast.violations.some(
        (v) => v.code === 'segment_ebit_reconciliation' && v.periodId === 'FY27E',
      ),
    );
  });

  it('N6: binding a $M (scale=1e6) node into a $B (scale=1e9) accounting statement MUST fail at compile time', () => {
    const pack = clonePack('spacex-spcx');
    // d_f9_commercial_price_m is USD with scale = 1e6 ($M), whereas SpaceX accounting is USD scale = 1e9 ($B)
    pack.model.accounting.segments[0] = {
      ...pack.model.accounting.segments[0]!,
      revenue_node_id: 'd_f9_commercial_price_m',
    };

    assert.throws(
      () =>
        validateAccountingNodeBindings(pack.model.accounting, (id) => {
          const n = pack.allNodes.get(id);
          return n && n.kind !== 'qualitative' ? n : undefined;
        }),
      (err: unknown) =>
        err instanceof FormulaCompileError && err.code === 'accounting_unit_scale_mismatch',
      'Binding a 1e6 ($M) node into 1e9 ($B) accounting shard MUST throw FormulaCompileError(accounting_unit_scale_mismatch)',
    );

    assert.throws(
      () => compileCompanyPack(pack),
      (err: unknown) =>
        err instanceof FormulaCompileError && err.code === 'accounting_unit_scale_mismatch',
    );
  });

  it('N7: setting probability slider v_prob_ai_hypergrowth = 1 (1%) MUST shift E[V] by < 5% vs 0% (zero 100% cliff)', () => {
    const spacex = compileCompanyPack(clonePack('spacex-spcx'));
    const evAt0Pct = spacex.evaluateFull({
      valveOverrides: { v_prob_ai_hypergrowth: 0 },
    }).jointValuation.expectedFairValuePerShare;
    const evAt1Pct = spacex.evaluateFull({
      valveOverrides: { v_prob_ai_hypergrowth: 1 },
    }).jointValuation.expectedFairValuePerShare;
    const evAt100Pct = spacex.evaluateFull({
      valveOverrides: { v_prob_ai_hypergrowth: 100, v_prob_ai_churn_shock: 0 },
    }).jointValuation.expectedFairValuePerShare;

    const relDelta1Pct = Math.abs(evAt1Pct - evAt0Pct) / evAt0Pct;
    assert.ok(
      relDelta1Pct < 0.05,
      `1% probability shift caused ${(relDelta1Pct * 100).toFixed(2)}% E[V] jump (>= 5% cliff!): 0%=${evAt0Pct}, 1%=${evAt1Pct}`,
    );
    assert.ok(
      evAt1Pct > evAt0Pct && evAt1Pct < evAt100Pct,
      `Expected smooth interpolation between 0% (${evAt0Pct}) and 100% (${evAt100Pct}), got 1%=${evAt1Pct}`,
    );
  });

  it('N8 (R3): format-agnostic table auditor MUST catch all 5 real-world layouts ("其中：", out-of-table unit, column-header unit, approx+official, English indent)', () => {
    // 1. Chinese "其中：" child row + out-of-table unit line ("单位：亿元")
    const mdQiZhong = `
单位：亿元
| 项目 | FY24A | FY25A | 来源 |
| --- | ---: | ---: | --- |
| 营业总收入 | 200.0 | 240.0 | [审计实数] 年报 |
| 其中：核心产品线 | 120.0 | 1500.0 | [官方披露] 小数点错位 |
`;
    assert.ok(
      auditMagnitudeAndProvenance(mdQiZhong).some((f) => f.code === 'child_exceeds_parent_10x'),
      'MUST catch "其中：" child row exceeding parent with out-of-table unit line',
    );

    // 2. Unit written inside column header ("FY25A（亿元）")
    const mdColUnit = `
| 财务科目 | FY24A（亿元） | FY25A（亿元） | 备注 |
| --- | ---: | ---: | --- |
| 总资本开支 | 30.0 | 35.0 | [审计实数] |
| 其中: 算力集群资本开支 | 18.0 | 210.0 | [官方披露] |
`;
    assert.ok(
      auditMagnitudeAndProvenance(mdColUnit).some((f) => f.code === 'child_exceeds_parent_10x'),
      'MUST catch column-header unit declaration + "其中:" child row',
    );

    // 3. Approximate / tilde / 差额 / estimated conflicting with [官方披露]
    const mdApproxOfficial = `
| 指标 ($B) | FY24A | FY25A | 来源与标签 |
| --- | ---: | ---: | --- |
| 业务板块 A 收入 | ~12.5 | 15.0 | [官方披露] 约 12.5B (estimated) |
| 业务板块 B 收入 | 3.0 | 4.2 | [审计实数] 由总收入扣减其余业务差额得出 |
`;
    const approxFindings = auditMagnitudeAndProvenance(mdApproxOfficial).filter(
      (f) => f.code === 'backsolved_laundered_as_official',
    );
    assert.ok(
      approxFindings.length >= 2,
      `MUST flag both approx/estimated and 差额 rows tagged official/audited, got: ${JSON.stringify(approxFindings)}`,
    );

    // 4. English leading-whitespace indented child row + "(in $ millions)" context line
    const mdEnglishIndent = `
Consolidated Capital Expenditures (in $ millions)

| Line Item | FY24A | FY25A | Source |
| --- | ---: | ---: | --- |
| Total Capital Expenditures | 500 | 600 | Official 10-K |
|   GPU Cluster CapEx | 200 | 4200 | Official 10-K |
`;
    assert.ok(
      auditMagnitudeAndProvenance(mdEnglishIndent).some(
        (f) => f.code === 'child_exceeds_parent_10x',
      ),
      'MUST catch English leading-whitespace indented child row with out-of-table "(in $ millions)" unit',
    );
  });

  it('N9 (R2): Pack auditor MUST catch mechanism backsolve, asset_classes note/sum tampering, stub_realized estimate, Mixue FY23A OCF tampering, and arbitrary forecast driver official laundering', () => {
    // 9a. Driver mechanism says "倒推" while tagged official
    const pMech = clonePack('spacex-spcx');
    const drv0 = pMech.model.drivers.drivers.find((d) => d.id === 'd_ai_stub_anchor_gw')!;
    drv0.mechanism = '按行业口径倒推估算的 1.7 GW';
    assert.equal(runGateA16([compileCompanyPack(pMech)]).passed, false, 'MUST catch mechanism backsolve');

    // 9b. asset_classes anchor_net_book_value note says "倒推" while tagged official
    const pAcNote = clonePack('spacex-spcx');
    pAcNote.model.accounting.asset_classes[0]!.anchor_net_book_value.tag = 'official';
    pAcNote.model.accounting.asset_classes[0]!.anchor_net_book_value.note = '由总净值差额倒推';
    assert.equal(runGateA16([compileCompanyPack(pAcNote)]).passed, false, 'MUST catch asset_classes note laundering');

    // 9c. Mutating satellite pool NBV so sum != anchor_balance_sheet.ppe_net MUST fail BOTH A-15 and A-16
    const pAcSum = clonePack('spacex-spcx');
    pAcSum.model.accounting.asset_classes[1]!.anchor_net_book_value.value = 12.0;
    const cpAcSum = compileCompanyPack(pAcSum);
    const a15Ac = runGateA15([cpAcSum]);
    assert.equal(a15Ac.passed, false, 'A-15 MUST reject asset_classes NBV sum != anchor BS ppe_net');
    assert.ok(
      a15Ac.errors.some((e) => e.includes('asset_classes_nbv_sum_mismatch')),
      `Expected asset_classes_nbv_sum_mismatch, got: ${a15Ac.errors.join('; ')}`,
    );
    assert.equal(runGateA16([cpAcSum]).passed, false, 'A-16 MUST also reject asset_classes NBV sum mismatch');

    // 9d. Mutating stub_realized note to "估算" while tagged official MUST fail A-16
    const pStubNote = clonePack('spacex-spcx');
    pStubNote.model.accounting.stub_realized_statements!.revenue.note = '按季度拆分估算';
    assert.equal(runGateA16([compileCompanyPack(pStubNote)]).passed, false, 'MUST catch stub_realized estimate note');

    // 9e. Mutating Mixue FY23A OCF by +10亿 MUST fail A-16 independent benchmark
    const pMix23 = clonePack('mixue-02097');
    pMix23.model.accounting.historical_periods.FY23A!.gaap_ocf.value =
      pMix23.model.accounting.historical_periods.FY23A!.gaap_ocf.value! + 10.0;
    assert.equal(runGateA16([compileCompanyPack(pMix23)]).passed, false, 'MUST catch Mixue FY23A OCF tampering');

    // 9f. Laundering an arbitrary forecast driver (d_anchor_rem_factor_ai) as official MUST fail A-16 semantically
    const pForecastDrv = clonePack('spacex-spcx');
    const remDrv = pForecastDrv.model.drivers.drivers.find((d) => d.id === 'd_anchor_rem_factor_ai')!;
    remDrv.tag = 'official';
    remDrv.source_id = 'SRC-SPACEX-SEC-10Q-2026Q3-PRIMARY';
    assert.equal(
      runGateA16([compileCompanyPack(pForecastDrv)]).passed,
      false,
      'MUST reject non-whitelisted forecast driver tagged official regardless of ID name',
    );
  });

  it('N10 (L1): Joint-Scenario MUST consume clamped valve bounds (150% === 80%) and emit constrained("probability_sum_cap") when Σp > 100%', () => {
    const spx = compileCompanyPack(clonePack('spacex-spcx'));
    const at80 = spx.evaluateFull({ valveOverrides: { v_prob_ai_hypergrowth: 80 } });
    const at150 = spx.evaluateFull({ valveOverrides: { v_prob_ai_hypergrowth: 150 } });
    assert.ok(
      Math.abs(
        at150.jointValuation.expectedFairValuePerShare -
          at80.jointValuation.expectedFairValuePerShare,
      ) < 1e-9,
      `150% override MUST clamp to valve max 80%: 80%=${at80.jointValuation.expectedFairValuePerShare}, 150%=${at150.jointValuation.expectedFairValuePerShare}`,
    );

    const overSum = spx.evaluateFull({
      valveOverrides: { v_prob_ai_hypergrowth: 80, v_prob_ai_churn_shock: 80 },
    });
    const aiFactor = overSum.jointValuation.resolvedFactors.find(
      (f) => f.factorId === 'factor_ai_orbital_cloud',
    )!;
    assert.equal(aiFactor.probabilityConstraintCell.status, 'constrained');
    assert.equal(aiFactor.probabilityConstraintCell.bound, 'probability_sum_cap');
    assert.ok(overSum.jointValuation.constrainedProbabilityFactors.includes('factor_ai_orbital_cloud'));
  });

  it('N11 (L6): EV-to-Equity bridge currency mismatch MUST throw explicit error', () => {
    const pack = clonePack('spacex-spcx');
    pack.model.valuation.ev_to_equity_bridge[0]!.cell.currency = 'CNY';
    assert.throws(
      () => compileCompanyPack(pack),
      /币种\/单位不匹配/,
      'EV bridge cell with wrong currency MUST throw explicit error',
    );
  });

  it('N12 (R4, L2, L4): Stub working capital, cash roll-forward & anchor D&A MUST transition smoothly without cliff distortion', () => {
    const spx = compileCompanyPack(clonePack('spacex-spcx')).evaluateFull();
    const mix = compileCompanyPack(clonePack('mixue-02097')).evaluateFull();

    // R4: No extreme single-quarter / half-year working capital cliffs
    const spxQ4Wc = spx.accounting.byPeriod.FY26E!.postAnchorStep!.cashFlow.workingCapitalCashChange;
    const spxQ4Ocf = spx.accounting.byPeriod.FY26E!.postAnchorStep!.cashFlow.gaapOcf;
    assert.ok(Math.abs(spxQ4Wc) < 5.0, `SpaceX Q4E WC cliff detected: ${spxQ4Wc}`);
    assert.ok(spxQ4Ocf > 0, `SpaceX Q4E OCF must be positive after WC calibration, got ${spxQ4Ocf}`);

    const mixH2Wc = mix.accounting.byPeriod.FY26E!.postAnchorStep!.cashFlow.workingCapitalCashChange;
    const mixH2Da = mix.accounting.byPeriod.FY26E!.postAnchorStep!.incomeStatement.daPpe;
    assert.ok(Math.abs(mixH2Wc) < 5.0, `Mixue H2E WC windfall cliff detected: ${mixH2Wc}`);
    assert.ok(mixH2Da > 2.0 && mixH2Da < 3.0, `Mixue H2E PP&E D&A should align with H1 2.414亿, got ${mixH2Da}`);

    // L2: Mixue FY25A Cash & Cash Equivalents bridges cleanly to FY26E opening cash (74.291亿)
    assert.equal(cellNumericValue(mix.accounting.byPeriod.FY25A!.balanceSheet.cashAndEquivalents), 74.291);
    assert.equal(cellNumericValue(mix.accounting.byPeriod.FY25A!.balanceSheet.shortTermInvestments), 98.8956);
    assert.equal(cellNumericValue(mix.accounting.byPeriod.FY26E!.cashFlow.openingCash), 74.291);
  });
});
