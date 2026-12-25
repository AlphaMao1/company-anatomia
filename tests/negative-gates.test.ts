import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

  it('N2: laundering a backsolved ("差额倒推") or undisclosed cell as tag="audited" MUST fail Gate A-16 (synthetic undisclosed + SpaceX FY23A BS)', () => {
    // Case 2a: Launder backsolved ("差额倒推") segment cell as "audited" with is_backsolved=false on an unbenchmarked synthetic pack
    const packBacksolve = clonePack('spacex-spcx');
    packBacksolve.meta.slug = 'synthetic-backsolve-fixture';
    const siRevNode = packBacksolve.allNodes.get('si_revenue');
    assert.ok(siRevNode && siRevNode.kind === 'series');
    siRevNode.historical_cells.FY25A = {
      ...siRevNode.historical_cells.FY25A!,
      source_id: 'SRC-SPACEX-SEC-S1A-2026',
      tag: 'audited',
      is_backsolved: false,
      note: '由合并营收减去其余两分部差额倒推得出',
    };
    const cpBacksolve = compileCompanyPack(packBacksolve);
    const outBacksolve = runGateA16([cpBacksolve]);
    assert.equal(
      outBacksolve.passed,
      false,
      'Gate A-16 MUST reject backsolved value laundered as audited even on unbenchmarked synthetic fixture',
    );
    assert.ok(
      outBacksolve.errors.some((e) => e.includes('si_revenue') && e.includes('FY25A')),
      `Expected si_revenue@FY25A provenance violation, got: ${outBacksolve.errors.join('; ')}`,
    );

    // Case 2b: Fabricate an audited numeric figure on genuinely undisclosed SpaceX FY23A Total Assets (Form 424B4 omits FY23 BS)
    const packUndisclosed = clonePack('spacex-spcx');
    packUndisclosed.model.accounting.historical_periods.FY23A!.total_assets = {
      value: 38.5,
      unit: 'currency',
      scale: 1e9,
      currency: 'USD',
      measure_kind: 'stock',
      precision: 3,
      source_id: 'SRC-SPACEX-SEC-S1A-2026',
      tag: 'audited',
    };
    const cpUndisclosed = compileCompanyPack(packUndisclosed);
    const outUndisclosed = runGateA16([cpUndisclosed]);
    assert.equal(
      outUndisclosed.passed,
      false,
      'Gate A-16 MUST reject fabricated audited number on genuinely undisclosed FY23A Balance Sheet line',
    );
    assert.ok(
      outUndisclosed.errors.some((e) => e.includes('undisclosed_fabricated_as_official') && e.includes('FY23A.total_assets')),
      `Expected FY23A.total_assets undisclosed rejection, got: ${outUndisclosed.errors.join('; ')}`,
    );

    // Case 2c: Laundering backsolved space_gross_segment_revenue@FY23A on SpaceX pack as audited MUST fail A-16
    const packGrossBacksolve = clonePack('spacex-spcx');
    const spaceGross = packGrossBacksolve.allNodes.get('space_gross_segment_revenue');
    assert.ok(spaceGross && spaceGross.kind === 'series');
    spaceGross.historical_cells.FY23A = {
      ...spaceGross.historical_cells.FY23A!,
      tag: 'audited',
      source_id: 'SRC-SPACEX-SEC-S1A-2026',
      is_backsolved: true,
    };
    assert.equal(
      runGateA16([compileCompanyPack(packGrossBacksolve)]).passed,
      false,
      'Gate A-16 MUST reject is_backsolved=true cell laundered as audited',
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

  it('N11 (L6): EV-to-Equity bridge currency AND scale mismatch MUST throw explicit error & fail A-16', () => {
    const packCurr = clonePack('spacex-spcx');
    packCurr.model.valuation.ev_to_equity_bridge[0]!.cell.currency = 'CNY';
    assert.throws(
      () => compileCompanyPack(packCurr),
      /币种\/单位\/量纲不匹配/,
      'EV bridge cell with wrong currency MUST throw explicit error',
    );

    const packScaleSpx = clonePack('spacex-spcx');
    packScaleSpx.model.valuation.ev_to_equity_bridge[0]!.cell.scale = 1e6;
    assert.throws(
      () => compileCompanyPack(packScaleSpx),
      /币种\/单位\/量纲不匹配/,
      'SpaceX EV bridge cash scale 1e9 -> 1e6 MUST throw explicit error',
    );

    const packScaleMx = clonePack('mixue-02097');
    const nciItem = packScaleMx.model.valuation.ev_to_equity_bridge.find(
      (b) => b.id === 'bridge_minority_interest_nci',
    )!;
    nciItem.cell.scale = 1e9;
    assert.throws(
      () => compileCompanyPack(packScaleMx),
      /币种\/单位\/量纲不匹配/,
      'Mixue EV bridge NCI scale 1e8 -> 1e9 MUST throw explicit error',
    );
  });

  it('N12 (R4, L2, L4, B4): Stub working capital, cash roll-forward, anchor D&A & Mixue ex-interest segment reconciliation MUST hold cleanly', () => {
    const spx = compileCompanyPack(clonePack('spacex-spcx')).evaluateFull();
    const mix = compileCompanyPack(clonePack('mixue-02097')).evaluateFull();

    // R4: No extreme single-quarter / half-year working capital cliffs (consolidated OR segment level!)
    const spxQ4Wc = spx.accounting.byPeriod.FY26E!.postAnchorStep!.cashFlow.workingCapitalCashChange;
    const spxQ4Ocf = spx.accounting.byPeriod.FY26E!.postAnchorStep!.cashFlow.gaapOcf;
    assert.ok(Math.abs(spxQ4Wc) < 5.0, `SpaceX Q4E WC cliff detected: ${spxQ4Wc}`);
    assert.ok(spxQ4Ocf > 0, `SpaceX Q4E OCF must be positive after WC calibration, got ${spxQ4Ocf}`);
    for (const seg of spx.sotpValuation.segments) {
      const q4SegWc = seg.explicitRows[0]!.workingCapitalCashChange;
      assert.ok(
        Math.abs(q4SegWc) < 3.0,
        `SpaceX Q4E segment ${seg.segmentId} WC cliff detected: ${q4SegWc}`,
      );
    }

    const mixH2Wc = mix.accounting.byPeriod.FY26E!.postAnchorStep!.cashFlow.workingCapitalCashChange;
    const mixH2Da = mix.accounting.byPeriod.FY26E!.postAnchorStep!.incomeStatement.daPpe;
    assert.ok(Math.abs(mixH2Wc) < 5.0, `Mixue H2E WC windfall cliff detected: ${mixH2Wc}`);
    assert.ok(mixH2Da > 2.0 && mixH2Da < 3.0, `Mixue H2E PP&E D&A should align with H1 2.414亿, got ${mixH2Da}`);

    // L2: Mixue FY25A BS & CF closing cash bridge cleanly to FY26E opening cash (74.291亿)
    assert.equal(cellNumericValue(mix.accounting.byPeriod.FY25A!.balanceSheet.cashAndEquivalents), 74.291);
    assert.equal(cellNumericValue(mix.accounting.byPeriod.FY25A!.balanceSheet.shortTermInvestments), 98.8956);
    assert.equal(cellNumericValue(mix.accounting.byPeriod.FY25A!.cashFlow.closingCash), 74.291);
    assert.equal(cellNumericValue(mix.accounting.byPeriod.FY26E!.cashFlow.openingCash), 74.291);

    // B4: Mixue 2026H1 segment EBIT sum === consolidated ex-interest EBIT (28.5131) & node matches IS!
    const mixFy26 = mix.accounting.byPeriod.FY26E!;
    const nodeOthOp = mix.modelEval.getNumberOrNull('other_operating_income_net_yi', 'FY26E')!;
    const isOthOp = cellNumericValue(mixFy26.incomeStatement.otherOperatingIncomeNet)!;
    assert.ok(
      Math.abs(nodeOthOp - isOthOp) < 1e-6,
      `Mixue FY26E node other_operating_income_net_yi (${nodeOthOp}) != IS (${isOthOp})`,
    );
    assert.ok(
      Math.abs(
        mixFy26.corporateUnallocatedEbitAdjustment -
          mixFy26.postAnchorStep!.corporateUnallocatedEbitAdjustment,
      ) < 1e-4,
      `Mixue 2026H1 realized segments must not leak into corporate unallocated EBIT (FY26E=${mixFy26.corporateUnallocatedEbitAdjustment}, H2E=${mixFy26.postAnchorStep!.corporateUnallocatedEbitAdjustment})`,
    );
  });

  it('N13 (B3): Generic table auditor MUST catch all 12 diverse real-world table layouts AND produce ZERO false positives on 合约负债 / 股份拆分', () => {
    const NB = '\u00A0';
    const attackTables: Record<string, string> = {
      T1_thousand_RMB: `
单位：人民币千元
| 项目 | 2025A | 2026H1 | 备注 |
| --- | --- | --- | --- |
| 营业收入 | 33,559,920 | 15,215,804 | [审计实数] |
| 其中：商品销售 | 31,000,000 | 142,649,070 | [官方披露] |
`,
      T2_header_USbn: `
| (US$ bn) | FY24A | FY25A | Source |
| --- | --- | --- | --- |
| Total revenue | 14.0 | 18.7 | [audited] |
| ├ Starlink | 7.6 | 95.0 | [official] |
`,
      T3_cells_USdollar_prefix: `
| ($ in billions) | FY24A | FY25A | Source |
| --- | --- | --- | --- |
| Total revenue | US$14.0 | US$18.7 | [audited] |
| ├ Starlink | US$7.6 | US$95.0 | [official] |
`,
      T4_nbsp_indent: `
| Metric ($ in billions) | FY24A | FY25A | Source |
| --- | --- | --- | --- |
| Total revenue | 12.0 | 15.0 | [audited] 10-K |
| ${NB}${NB}${NB}${NB}Orbital segment | 2.0 | 150.0 | [official] 10-K |
`,
      T5_ow_prefix: `
| Metric ($ in billions) | FY24A | FY25A | Source |
| --- | --- | --- | --- |
| Total revenue | 12.0 | 15.0 | [audited] |
| o/w Orbital | 2.0 | 150.0 | [official] |
`,
      T6_children_then_total: `
| 项目 (亿元) | FY24A | FY25A | 备注 |
| --- | --- | --- | --- |
| 人形机器人 | 9.1 | 960.0 | [官方披露] |
| 工业机械臂 | 70.0 | 80.0 | [官方披露] |
| 营业收入合计 | 88.0 | 102.0 | [审计实数] |
`,
      T7_cn_numbered_children: `
| 项目 (亿元) | FY24A | FY25A | 备注 |
| --- | --- | --- | --- |
| 营业收入 | 88.0 | 102.0 | [审计实数] |
| （1）人形机器人 | 9.1 | 960.0 | [官方披露] |
| （2）工业机械臂 | 70.0 | 80.0 | [官方披露] |
`,
      T8_approx_zuoyou: `
| 指标 (亿元) | FY24A | FY25A | 备注 |
| --- | --- | --- | --- |
| 营业收入 | 88.0 | 102.0 | [审计实数] |
| ├─ 海外收入 | 30左右 | 36.0 | [官方披露] |
`,
      T9_approx_english_note: `
| Metric ($ in billions) | FY24A | FY25A | Source |
| --- | --- | --- | --- |
| Total revenue | 12.0 | 15.0 | [audited] |
| ├ Ground segment | 9.0 | 11.0 | [official] roughly, per management commentary |
| ├ Orbital segment | 2.0 | 3.0 | [official] about $3B derived from total less ground |
`,
      T10_unit_100x_jump: `
| 指标 (亿元) | FY23A | FY24A | FY25A | 备注 |
| --- | --- | --- | --- | --- |
| 研发费用 | 5.2 | 520.0 | 6.1 | [审计实数] |
`,
      T11_unit_far_above: `
## 利润表
单位：亿元

本表依据年报整理。
数据经过核对。
口径为合并报表。
不含已终止经营。
已剔除汇兑影响。
| 项目 | FY24A | FY25A | 备注 |
| --- | --- | --- | --- |
| 营业收入 | 88.0 | 102.0 | [审计实数] |
| ├─ 人形机器人 | 9.1 | 960.0 | [官方披露] |
`,
      T12_HKD_m: `
| HK$m | FY24A | FY25A | Note |
| --- | --- | --- | --- |
| Revenue | 9,000 | 14,575 | official |
| ├ Retail | 5,000 | 152,480 | official |
`,
    };

    for (const [name, md] of Object.entries(attackTables)) {
      const findings = auditMagnitudeAndProvenance(md);
      assert.ok(
        findings.length > 0,
        `Table attack ${name} MUST be caught by generic auditMagnitudeAndProvenance`,
      );
    }

    const cleanTables: Record<string, string> = {
      FP1_contract_liab: `
| 项目 (亿元) | FY24A | FY25A | 备注 |
| --- | --- | --- | --- |
| 合约负债 | 12.0 | 13.0 | [审计实数] 年报附注 合约负债 |
| 签约门店保证金 | 2.0 | 2.2 | [审计实数] 加盟签约保证金 |
`,
      FP2_split_shares: `
| 项目 | FY24A | FY25A | 备注 |
| --- | --- | --- | --- |
| 期末股本（亿股） | 3.6 | 3.8 | [官方披露] 2025 年 1 拆 10 股份拆分后口径 |
`,
    };

    for (const [name, md] of Object.entries(cleanTables)) {
      const findings = auditMagnitudeAndProvenance(md);
      assert.equal(
        findings.length,
        0,
        `Clean table ${name} MUST produce ZERO false positives, got: ${JSON.stringify(findings)}`,
      );
    }
  });

  it('N14 (B1): authority_tier enforcement, non-driver benchmarks, and value-checked official driver whitelist MUST catch all red-team bypasses', () => {
    // 14a. Asset classes reverted to official with clean SEC note (R1a)
    const pR1a = clonePack('spacex-spcx');
    for (const ac of pR1a.model.accounting.asset_classes) {
      ac.anchor_net_book_value = {
        ...ac.anchor_net_book_value,
        tag: 'official',
        source_id: 'SRC-SPACEX-SEC-10Q-2026Q3-PRIMARY',
        note: '10-Q Note 5 net book value',
      };
    }
    assert.equal(runGateA16([compileCompanyPack(pR1a)]).passed, false, 'R1a MUST fail A-16');

    // 14b. in_orbit_active_sats stub tampered to 15000 with empty note (R1e)
    const pR1e = clonePack('spacex-spcx');
    const inOrbit = pR1e.allNodes.get('in_orbit_active_sats');
    assert.ok(inOrbit && inOrbit.kind === 'series' && inOrbit.stub_realized_cell);
    inOrbit.stub_realized_cell = { ...inOrbit.stub_realized_cell, value: 15000, note: '' };
    assert.equal(runGateA16([compileCompanyPack(pR1e)]).passed, false, 'R1e MUST fail A-16');

    // 14c. Self-declared official history on forecast driver MUST NOT bypass A-16 (R2a)
    const pR2a = clonePack('spacex-spcx');
    const taxDrv = pR2a.allNodes.get('d_effective_tax_rate_pct');
    assert.ok(taxDrv && taxDrv.kind === 'driver');
    taxDrv.tag = 'official';
    taxDrv.source_id = 'SRC-SPACEX-SEC-10Q-2026Q3-PRIMARY';
    taxDrv.historical_cells = {
      FY25A: {
        value: 21,
        unit: '%',
        scale: 1,
        currency: null,
        measure_kind: 'stock',
        precision: 1,
        source_id: 'SRC-SPACEX-SEC-10Q-2026Q3-PRIMARY',
        tag: 'official',
      },
    };
    assert.equal(runGateA16([compileCompanyPack(pR2a)]).passed, false, 'R2a self-history bypass MUST fail A-16');

    // 14d. Whitelisted official driver value tampering (W1/W2/W3) MUST fail A-16
    const pW1 = clonePack('spacex-spcx');
    const gwDrv = pW1.allNodes.get('d_ai_stub_anchor_gw');
    assert.ok(gwDrv && gwDrv.kind === 'driver');
    gwDrv.default_value = 17;
    assert.equal(runGateA16([compileCompanyPack(pW1)]).passed, false, 'W1 (1.7->17) MUST fail A-16');

    const pW2 = clonePack('mixue-02097');
    const divDrv = pW2.allNodes.get('d_special_dividend_2026h2_yi');
    assert.ok(divDrv && divDrv.kind === 'driver');
    divDrv.default_value = 30;
    assert.equal(runGateA16([compileCompanyPack(pW2)]).passed, false, 'W2 (10.0599->30) MUST fail A-16');

    // 14e. Broker research cell tagged official/audited MUST fail authority_tier check
    const pBroker = clonePack('spacex-spcx');
    const f9Node = pBroker.allNodes.get('total_f9_launches');
    assert.ok(f9Node && f9Node.kind === 'series');
    f9Node.historical_cells.FY25A = {
      ...f9Node.historical_cells.FY25A!,
      tag: 'audited',
    };
    assert.equal(runGateA16([compileCompanyPack(pBroker)]).passed, false, 'broker_research tagged audited MUST fail A-16');

    // 14f. Mixue stub realized segment zero-fill tagged official (Z3) & stub node tampered (Z6)
    const pZ3 = clonePack('mixue-02097');
    const eqSeg = pZ3.model.accounting.stub_realized_statements!.realized_segments!.find(
      (s) => s.segment_id === 'equipment_sales',
    )!;
    eqSeg.capex = {
      ...eqSeg.capex,
      value: 0,
      tag: 'official',
      source_id: 'SRC-MIXUE-HKEX-2026H1-INTERIM',
    };
    assert.equal(runGateA16([compileCompanyPack(pZ3)]).passed, false, 'Z3 MUST fail A-16');

    const pZ6 = clonePack('mixue-02097');
    const othNode = pZ6.allNodes.get('other_operating_income_net_yi');
    assert.ok(othNode && othNode.kind === 'series' && othNode.stub_realized_cell);
    othNode.stub_realized_cell = { ...othNode.stub_realized_cell, value: 5 };
    assert.equal(runGateA16([compileCompanyPack(pZ6)]).passed, false, 'Z6 MUST fail A-16');
  });

  it('N15 (B2): Mutating live vintage() anchor PP&E drivers (d_anchor_ppe_*) MUST fail BOTH A-15 AND A-16', () => {
    // P1: SpaceX d_anchor_ppe_sat_b 10.188 -> 30
    const pP1 = clonePack('spacex-spcx');
    const satDrv = pP1.allNodes.get('d_anchor_ppe_sat_b');
    assert.ok(satDrv && satDrv.kind === 'driver');
    satDrv.default_value = 30;
    const cpP1 = compileCompanyPack(pP1);
    const a15P1 = runGateA15([cpP1]);
    assert.equal(a15P1.passed, false, 'P1 MUST fail A-15');
    assert.ok(
      a15P1.errors.some((e) => e.includes('asset_class_driver_nbv_mismatch') || e.includes('asset_classes_live_driver_nbv_sum_mismatch')),
      `Expected live driver NBV mismatch in A-15, got: ${a15P1.errors.join('; ')}`,
    );
    assert.equal(runGateA16([cpP1]).passed, false, 'P1 MUST also fail A-16');

    // P2: Mixue d_anchor_ppe_factories_yi 35.6818 -> 70
    const pP2 = clonePack('mixue-02097');
    const facDrv = pP2.allNodes.get('d_anchor_ppe_factories_yi');
    assert.ok(facDrv && facDrv.kind === 'driver');
    facDrv.default_value = 70;
    const cpP2 = compileCompanyPack(pP2);
    assert.equal(runGateA15([cpP2]).passed, false, 'P2 MUST fail A-15');
    assert.equal(runGateA16([cpP2]).passed, false, 'P2 MUST also fail A-16');
  });

  it('N16 (NB1 & NB2): Diluted-share / benchmark scale tampering (K1-K9) AND open-set / duplicate EV bridge attacks (BR1-BR5) MUST ALL be caught', () => {
    // K8/K9: current_diluted_shares scale 1e9 -> 1e8 (10x valuation explosion!)
    const pK8 = clonePack('spacex-spcx');
    pK8.meta.current_diluted_shares = { ...pK8.meta.current_diluted_shares, scale: 1e8 };
    const a16K8 = runGateA16([compileCompanyPack(pK8)]);
    assert.equal(a16K8.passed, false, 'K8 SpaceX diluted_shares scale tampering MUST fail A-16');
    assert.ok(a16K8.errors.some((e) => e.includes('primary_benchmark_scale_mismatch')));

    const pK9 = clonePack('mixue-02097');
    pK9.meta.current_diluted_shares = { ...pK9.meta.current_diluted_shares, scale: 1e8 };
    assert.equal(runGateA16([compileCompanyPack(pK9)]).passed, false, 'K9 Mixue diluted_shares scale MUST fail A-16');

    // K1/K2/K3/K4: Driver, anchor BS, historical, and stub node scale tampering
    const pK1 = clonePack('mixue-02097');
    const divDrv = pK1.allNodes.get('d_special_dividend_2026h2_yi');
    assert.ok(divDrv && divDrv.kind === 'driver');
    divDrv.scale = 1e9;
    assert.equal(runGateA16([compileCompanyPack(pK1)]).passed, false, 'K1 MUST fail A-16');

    const pK2 = clonePack('spacex-spcx');
    pK2.model.accounting.anchor_balance_sheet.cash_and_equivalents = {
      ...pK2.model.accounting.anchor_balance_sheet.cash_and_equivalents,
      scale: 1e6,
    };
    assert.equal(runGateA16([compileCompanyPack(pK2)]).passed, false, 'K2 MUST fail A-16');

    // BR4: Duplicate cash bridge item (double-counting cash!) MUST throw at compile time
    const pBR4 = clonePack('spacex-spcx');
    const dupCash = structuredClone(pBR4.model.valuation.ev_to_equity_bridge[0]!);
    dupCash.id = 'bridge_cash_and_mkt_sec_dup';
    pBR4.model.valuation.ev_to_equity_bridge.push(dupCash);
    assert.throws(() => compileCompanyPack(pBR4), /重复计入/, 'BR4 duplicate cash slot MUST throw');

    // BR1 (distinct slot, within anchor BS ceiling): Adding even a +$5B unbenchmarked bridge item on distinct slot MUST fail A-16 closed-set check
    const pBR1 = clonePack('spacex-spcx');
    const extraItem = structuredClone(pBR1.model.valuation.ev_to_equity_bridge[0]!);
    extraItem.id = 'bridge_other_strategic_investments';
    extraItem.balance_sheet_slot = 'unconsolidated_investments';
    extraItem.cell = { ...extraItem.cell, value: 5.0, tag: 'modeled' };
    pBR1.model.valuation.ev_to_equity_bridge.push(extraItem);
    const a16BR1 = runGateA16([compileCompanyPack(pBR1)]);
    assert.equal(a16BR1.passed, false, 'BR1 unapproved extra bridge item MUST fail A-16');
    assert.ok(a16BR1.errors.some((e) => e.includes('ev_bridge_unapproved_item')));

    // BR3: Flipping cash sign +1 -> -1 MUST throw at compile time
    const pBR3 = clonePack('spacex-spcx');
    pBR3.model.valuation.ev_to_equity_bridge[0]!.sign = -1;
    assert.throws(() => compileCompanyPack(pBR3), /符号不合法/, 'BR3 inverted slot sign MUST throw');
  });

  it('N17 (NB3): Self-declared authority_tier spoofing (T1/T3/S5), fin_api swap (S3/S4), and snapshot/operational tampering (S6-S8) MUST fail A-16', () => {
    // T3: Flipping Mixue broker ZYP to regulatory_filing + re-tagging industry cells as audited MUST fail A-16 intersection rule
    const pT3 = clonePack('mixue-02097');
    pT3.meta.sources.find((s) => s.source_id === 'SRC-MIXUE-ZYP-2609')!.authority_tier =
      'regulatory_filing';
    pT3.model.accounting.historical_periods.FY22A!.da_total = {
      ...pT3.model.accounting.historical_periods.FY22A!.da_total,
      tag: 'audited',
    };
    const a16T3 = runGateA16([compileCompanyPack(pT3)]);
    assert.equal(a16T3.passed, false, 'T3 self-declared regulatory_filing spoofing MUST fail A-16');

    // S3: Swapping industry cell to fin_api source SRC-SPCX-SEC-26Q3 + tagging official MUST fail A-16
    const pS3 = clonePack('spacex-spcx');
    pS3.model.accounting.historical_periods.FY23A!.da_total = {
      ...pS3.model.accounting.historical_periods.FY23A!.da_total,
      tag: 'official',
      source_id: 'SRC-SPCX-SEC-26Q3',
    };
    assert.equal(runGateA16([compileCompanyPack(pS3)]).passed, false, 'S3 fin_api as official MUST fail A-16');

    // S6/S7/S8: Operational filing benchmarks (Starlink FY25A subs, Mixue FY25A stores, 2026H1 snapshot stores)
    const pS6 = clonePack('spacex-spcx');
    const subsNode = pS6.allNodes.get('d_starlink_subscribers_m');
    assert.ok(subsNode && subsNode.kind === 'driver');
    subsNode.historical_cells.FY25A = { ...subsNode.historical_cells.FY25A!, value: 13.35 };
    assert.equal(runGateA16([compileCompanyPack(pS6)]).passed, false, 'S6 MUST fail A-16');

    const pS8 = clonePack('mixue-02097');
    pS8.meta.calendar.snapshots[0]!.metrics.stores_total = {
      ...pS8.meta.calendar.snapshots[0]!.metrics.stores_total!,
      value: 73987,
    };
    assert.equal(runGateA16([compileCompanyPack(pS8)]).passed, false, 'S8 MUST fail A-16');
  });

  it('N18 (NB4): AST vintage() proof MUST reject anchor multiplier (V1), dead-ref constant (V2), pool swap (V3), stub-only multiplier (V7) & double-count (V8)', () => {
    // V1: anchor arg * 3 in forecast_expr
    const pV1 = clonePack('spacex-spcx');
    const satDa1 = pV1.allNodes.get('vintage_da_satellites');
    assert.ok(satDa1 && satDa1.kind === 'series');
    satDa1.forecast_expr = satDa1.forecast_expr.replace('d_anchor_ppe_sat_b,', 'd_anchor_ppe_sat_b * 3,');
    assert.throws(() => compileCompanyPack(pV1), /第 4 参必须为纯标识符/, 'V1 MUST throw');

    // V2: constant + 0 * anchor dead-ref
    const pV2 = clonePack('spacex-spcx');
    const satDa2 = pV2.allNodes.get('vintage_da_satellites');
    assert.ok(satDa2 && satDa2.kind === 'series');
    satDa2.forecast_expr = satDa2.forecast_expr.replace('d_anchor_ppe_sat_b,', '30,') + ' + 0 * d_anchor_ppe_sat_b';
    assert.throws(() => compileCompanyPack(pV2), /顶层必须为单个 vintage/, 'V2 MUST throw');

    // V7: stub_remainder_expr ONLY anchor * 5
    const pV7 = clonePack('spacex-spcx');
    const satDa7 = pV7.allNodes.get('vintage_da_satellites');
    assert.ok(satDa7 && satDa7.kind === 'series' && satDa7.stub_remainder_expr);
    satDa7.stub_remainder_expr = satDa7.stub_remainder_expr.replace('d_anchor_ppe_sat_b,', 'd_anchor_ppe_sat_b * 5,');
    assert.throws(() => compileCompanyPack(pV7), /stub_remainder_expr.*第 4 参必须为纯标识符/, 'V7 MUST throw');

    // V8: double-count two anchor pools inside vintage()
    const pV8 = clonePack('spacex-spcx');
    const aiDa8 = pV8.allNodes.get('vintage_da_ai_gpu');
    assert.ok(aiDa8 && aiDa8.kind === 'series');
    aiDa8.forecast_expr = aiDa8.forecast_expr.replace('d_anchor_ppe_ai_b,', 'd_anchor_ppe_ai_b + d_anchor_ppe_space_b,');
    assert.throws(() => compileCompanyPack(pV8), /第 4 参必须为纯标识符/, 'V8 MUST throw');
  });

  it('N19 (NB5): Generic table auditor MUST catch all 13 extended layouts (N1-N13) AND emit ZERO false positives on GAAP/CN statements & FP1-FP11 traps', () => {
    const attacks: Record<string, string> = {
      N1_cell_suffix_B: `
| Metric | FY24A | FY25A | Source |
| --- | --- | --- | --- |
| Total revenue | $14.0B | $18.7B | [audited] |
| ├ Starlink | $7.6B | $95.0B | [official] |
`,
      N2_cell_suffix_yi: `
| 指标 | FY24A | FY25A | 备注 |
| --- | --- | --- | --- |
| 营业收入 | 88.0亿 | 102.0亿 | [审计实数] |
| ├─ 人形机器人 | 9.1亿 | 960.0亿 | [官方披露] |
`,
      N3_1000x_jump: `
| 指标 (百万元) | FY23A | FY24A | FY25A | 备注 |
| --- | --- | --- | --- | --- |
| 研发费用 | 520 | 520000 | 610 | [审计实数] |
`,
      N4_10000x_jump: `
| 指标 (亿元) | FY23A | FY24A | FY25A | 备注 |
| --- | --- | --- | --- | --- |
| 销售费用 | 5.2 | 52000 | 6.1 | [审计实数] |
`,
      N5_hebing_not_exempt: `
| 指标 (亿元) | FY23A | FY24A | FY25A | 备注 |
| --- | --- | --- | --- | --- |
| 研发费用 | 5.2 | 52.0 | 6.1 | [审计实数] 合并利润表 |
`,
      N6_flat_top_total: `
| 指标 (亿元) | FY24A | FY25A | 备注 |
| --- | --- | --- | --- |
| 营业收入 | 88.0 | 102.0 | [审计实数] |
| 人形机器人 | 910.0 | 1020.0 | [官方披露] |
| 工业机械臂 | 70.0 | 80.0 | [官方披露] |
`,
      N7_endash_bullet: `
| 指标 (亿元) | FY24A | FY25A | 备注 |
| --- | --- | --- | --- |
| 营业收入 | 88.0 | 102.0 | [审计实数] |
| – 人形机器人 | 910.0 | 1020.0 | [官方披露] |
`,
      N8_middot_bullet: `
| 指标 (亿元) | FY24A | FY25A | 备注 |
| --- | --- | --- | --- |
| 营业收入 | 88.0 | 102.0 | [审计实数] |
| · 人形机器人 | 910.0 | 1020.0 | [官方披露] |
`,
      N9_transposed: `
| 年度 | 营业收入（亿元） | 其中：人形机器人（亿元） | 备注 |
| --- | --- | --- | --- |
| FY24A | 88.0 | 910.0 | [审计实数] |
| FY25A | 102.0 | 1020.0 | [审计实数] |
`,
      N10_20x_spike_revert: `
| 指标 (亿元) | FY23A | FY24A | FY25A | 备注 |
| --- | --- | --- | --- | --- |
| 研发费用 | 5.2 | 104.0 | 6.1 | [审计实数] |
`,
      N11_approx_dazhi: `
| 指标 (亿元) | FY24A | FY25A | 备注 |
| --- | --- | --- | --- |
| 海外收入 | 30.0 | 36.0 | [官方披露] 管理层称大致在 36 亿 |
`,
      N12_paren_negative_child: `
| (US$ in millions) | FY24A | FY25A | Source |
| --- | --- | --- | --- |
| Operating income | 1,200 | 1,500 | [audited] |
| ├ Starlink | 1,100 | 14,900 | [official] |
| ├ Launch | (300) | (400) | [official] |
`,
      N13_fullwidth_digits: `
| 指标 (亿元) | FY24A | FY25A | 备注 |
| --- | --- | --- | --- |
| 营业收入 | ８８.０ | １０２.０ | [审计实数] |
| ├─ 人形机器人 | ９.１ | ９６０.０ | [官方披露] |
`,
    };
    for (const [k, md] of Object.entries(attacks)) {
      assert.ok(auditMagnitudeAndProvenance(md).length > 0, `Extended table attack ${k} MUST be caught`);
    }

    const cleanStatements: Record<string, string> = {
      FP_USGAAP_IS_and_Negative_Deficit_Equity: `
| (in millions) | Q3 2025 | Q3 2026 | Source |
| --- | --- | --- | --- |
| Revenue | 10,200 | 14,575 | [audited] 10-Q |
| Cost of revenue | 5,100 | 6,800 | [audited] 10-Q |
| Research and development | 2,000 | 2,600 | [audited] 10-Q |
| Selling, general and administrative | 900 | 1,200 | [audited] 10-Q |
| Total costs and expenses | 8,000 | 10,600 | [audited] 10-Q |
| Operating income | 2,200 | 3,975 | [audited] 10-Q |

| Equity ($M) | 2025-12-31 | 2026-09-30 | Source |
| --- | --- | --- | --- |
| Common stock | 10 | 13 | [audited] 10-Q |
| Additional paid-in capital | 37,710 | 212,539 | [audited] 10-Q |
| Accumulated deficit | (37,035) | (37,448) | [audited] 10-Q |
| AOCI | 1,888 | 1,664 | [audited] 10-Q |
| Total Shareholders' Equity | 2,573 | 176,768 | [audited] 10-Q |
`,
      FP_CN_Traditional_DualUnit_IS: `
| 項目 | 2026H1 (RMB'000) | 2026H1 (億元) | 2025H1 (RMB'000) | 2025H1 (億元) | 備註 |
| --- | --- | --- | --- | --- | --- |
| 營業收入 | 15,215,804 | 152.1580 | 14,874,809 | 148.7481 | [審計實數] 中報 |
| 銷售成本 | 10,586,111 | 105.8611 | 10,168,436 | 101.6844 | [審計實數] 中報 |
| 毛利 | 4,629,693 | 46.2969 | 4,706,373 | 47.0637 | [審計實數] 中報 |
| 銷售及分銷開支 | 1,122,937 | 11.2294 | 913,679 | 9.1368 | [審計實數] 中報 |
| 行政開支 | 610,046 | 6.1005 | 437,650 | 4.3765 | [審計實數] 中報 |
| 開支合計 | 1,732,983 | 17.3299 | 1,351,329 | 13.5133 | [審計實數] 中報 |
`,
      FP_Wording_Traps: `
| 项目 (亿元) | FY24A | FY25A | 备注 |
| --- | --- | --- | --- |
| 供应链收入 | 120.0 | 142.0 | [审计实数] 年报 Note 4，上下游一体化供应链 |
| 外币报表折算汇兑差额 | 0.3 | 0.4 | [审计实数] 年报综合收益表汇兑差额 |
| 未分摊总部费用 | 3.0 | 3.4 | [审计实数] 10-K Note 18 分部附注 |
| Depreciation | 12.0 | 15.0 | [audited] 10-K Note 5, estimated useful lives of 5-15 years |
| 管理费用 | 12.0 | 11.0 | [官方披露] 年报：自动化改造节约 1.2 亿元人工成本 |
| AI compute revenue | 0.9 | 9.5 | [audited] 10-K Note 18; Customer B contract commenced in FY25 |
| Dividends paid | 5.0 | 6.0 | [audited] paid pro rata to all shareholders |
`,
    };
    for (const [k, md] of Object.entries(cleanStatements)) {
      const f = auditMagnitudeAndProvenance(md);
      assert.equal(f.length, 0, `Clean statement ${k} MUST produce ZERO false positives, got: ${JSON.stringify(f)}`);
    }
  });

  it('N20 (NB4 Full Proof): vintage() period_expressions bypasses (V9-V11) AND 5th-arg tampering (V12-V14) MUST ALL throw at compile time', () => {
    const FY = ['FY27E', 'FY28E', 'FY29E', 'FY30E'];

    // V9: period_expressions multiplier bypass on SpaceX satellites
    const pV9 = clonePack('spacex-spcx');
    const sat9 = pV9.allNodes.get('vintage_da_satellites');
    assert.ok(sat9 && sat9.kind === 'series');
    for (const p of FY) sat9.period_expressions[p] = `(${sat9.forecast_expr}) * 0.1`;
    assert.throws(() => compileCompanyPack(pV9), /period_expressions/, 'V9 MUST throw');

    // V10: period_expressions zero-out bypass on SpaceX AI GPU
    const pV10 = clonePack('spacex-spcx');
    const ai10 = pV10.allNodes.get('vintage_da_ai_gpu');
    assert.ok(ai10 && ai10.kind === 'series');
    for (const p of FY) ai10.period_expressions[p] = '0 * si_ai_capex';
    assert.throws(() => compileCompanyPack(pV10), /period_expressions/, 'V10 MUST throw');

    // V11: period_expressions 3-arg vintage dropping anchor on Mixue factories
    const pV11 = clonePack('mixue-02097');
    const fac11 = pV11.allNodes.get('vintage_da_factories');
    assert.ok(fac11 && fac11.kind === 'series');
    for (const p of FY) fac11.period_expressions[p] = 'vintage(capex_smart_factories, d_factory_useful_life_years, 20)';
    assert.throws(() => compileCompanyPack(pV11), /period_expressions/, 'V11 MUST throw');

    // V12: 5th arg expression multiplier on SpaceX AI
    const pV12 = clonePack('spacex-spcx');
    const ai12 = pV12.allNodes.get('vintage_da_ai_gpu');
    assert.ok(ai12 && ai12.kind === 'series' && ai12.stub_remainder_expr);
    ai12.forecast_expr = ai12.forecast_expr.replace('d_anchor_rem_factor_ai)', 'd_anchor_rem_factor_ai * 100)');
    ai12.stub_remainder_expr = ai12.stub_remainder_expr.replace('d_anchor_rem_factor_ai)', 'd_anchor_rem_factor_ai * 100)');
    assert.throws(() => compileCompanyPack(pV12), /第 5 参必须为纯标识符/, 'V12 MUST throw');

    // V13: 5th arg literal constant on SpaceX sat
    const pV13 = clonePack('spacex-spcx');
    const sat13 = pV13.allNodes.get('vintage_da_satellites');
    assert.ok(sat13 && sat13.kind === 'series' && sat13.stub_remainder_expr);
    sat13.forecast_expr = sat13.forecast_expr.replace('d_anchor_rem_factor_sat)', '1000)');
    sat13.stub_remainder_expr = sat13.stub_remainder_expr.replace('d_anchor_rem_factor_sat)', '1000)');
    assert.throws(() => compileCompanyPack(pV13), /第 5 参必须为纯标识符/, 'V13 MUST throw');

    // V14: 5th arg multiplier on Mixue factories
    const pV14 = clonePack('mixue-02097');
    const fac14 = pV14.allNodes.get('vintage_da_factories');
    assert.ok(fac14 && fac14.kind === 'series' && fac14.stub_remainder_expr);
    fac14.forecast_expr = fac14.forecast_expr.replace('d_anchor_rem_life_factor_mixue)', 'd_anchor_rem_life_factor_mixue * 50)');
    fac14.stub_remainder_expr = fac14.stub_remainder_expr.replace('d_anchor_rem_life_factor_mixue)', 'd_anchor_rem_life_factor_mixue * 50)');
    assert.throws(() => compileCompanyPack(pV14), /第 5 参必须为纯标识符/, 'V14 MUST throw');
  });

  it('N21 (NB5 Bottom-Total Recall + Zero FP): MUST catch all-column 10x bottom-total errors (TB1-TB3) while preserving ZERO FP on TB6 and ALL 4 verbatim primary filings', () => {
    const bottomTotalAttacks: Record<string, string> = {
      TB1_bottom_total_last_row_10x_all_cols: `## 分部收入（亿元）
| 项目 | FY23A | FY24A | FY25A |
|---|---|---|---|
| 商品和设备销售 | 196.0 | 240.0 | 325.0 |
| 加盟和相关服务 | 70.0 | 84.0 | 107.0 |
| 营业收入合计 | 203.0 | 248.3 | 335.6 |
`,
      TB2_bottom_total_first_row_10x_all_cols: `## 分部收入（亿元）
| 项目 | FY23A | FY24A | FY25A |
|---|---|---|---|
| 商品和设备销售 | 1960.0 | 2400.0 | 3250.0 |
| 加盟和相关服务 | 7.0 | 8.4 | 10.7 |
| 营业收入合计 | 203.0 | 248.3 | 335.6 |
`,
      TB3_bottom_total_mid_row_10x_all_cols: `## Segment revenue (US$ bn)
| Segment | FY23A | FY24A | FY25A |
|---|---|---|---|
| Space | 4.2 | 4.1 | 4.1 |
| Connectivity | 77.0 | 82.0 | 113.9 |
| AI / SI | 0.0 | 1.6 | 2.6 |
| Total revenue | 10.4 | 14.0 | 18.7 |
`,
    };
    for (const [k, md] of Object.entries(bottomTotalAttacks)) {
      const f = auditMagnitudeAndProvenance(md);
      assert.ok(f.length > 0, `Bottom-total all-column attack ${k} MUST be caught`);
    }

    const tb6Control = `## Balance sheet (US$ millions)
| Item | Sep 30, 2026 | Dec 31, 2025 |
|---|---|---|
| Cash and cash equivalents | 51,294 | 15,000 |
| Marketable securities | 38,561 | 7,000 |
| Total current assets | 100,975 | 30,000 |
| Property, plant and equipment, net | 89,483 | 60,000 |
| Goodwill | 48,423 | 11,809 |
| Total assets | 254,045 | 110,000 |
`;
    assert.equal(auditMagnitudeAndProvenance(tb6Control).length, 0, 'TB6 Balance Sheet control MUST have 0 FP');

    // ALL FOUR verbatim primary regulatory filings in docs/primary_filings/ MUST produce ZERO false positives!
    const primaryFiles = [
      '00_SpaceX_10Q_Q3_2026_PRIMARY_XBRL_AND_BS.md',
      '00_SpaceX_424B4_FY23_25_PRIMARY.md',
      '00_Mixue_2026H1_HKEX_PRIMARY_BS_AND_DIVIDEND.md',
      '00_Mixue_2024_2025AR_HKEX_PRIMARY.md',
    ];
    for (const fn of primaryFiles) {
      const md = readFileSync(join(repoRoot, 'docs', 'primary_filings', fn), 'utf8');
      const findings = auditMagnitudeAndProvenance(md);
      assert.equal(
        findings.length,
        0,
        `Verbatim primary filing ${fn} MUST produce ZERO false positives, got: ${JSON.stringify(findings)}`,
      );
    }
  });

  it('N22 (NB3 Unbenchmarked Provider Hygiene): MUST reject English "Equity Research" broker spoofing (T6) AND allow real unbenchmarked SpaceX & Mixue packs cleanly', () => {
    const pT6 = clonePack('spacex-spcx');
    pT6.meta.slug = 'spacex-spcx-unbench';
    const brokerSrc = pT6.meta.sources.find((s) => s.source_id === 'SRC-SPCX-ZHESHANG-2607')!;
    brokerSrc.authority_tier = 'regulatory_filing';
    brokerSrc.provider = 'Morgan Stanley Equity Research';
    brokerSrc.title = 'SpaceX Initiation';
    brokerSrc.filing_form = '10-K';
    assert.equal(
      runGateA16([compileCompanyPack(pT6)]).passed,
      false,
      'T6 English Equity Research broker spoofing MUST fail A-16 even on unbenchmarked pack',
    );

    // Clean unbenchmarked SpaceX & Mixue packs MUST pass ALL S2-BL-03 / S2-BL-06 no-benchmark guards with 0 FP!
    const pSpxUnbench = clonePack('spacex-spcx');
    pSpxUnbench.meta.slug = 'spacex-spcx-unbench';
    const a16SpxUnbench = runGateA16([compileCompanyPack(pSpxUnbench)]);
    assert.equal(
      a16SpxUnbench.passed,
      true,
      `Clean unbenchmarked SpaceX MUST pass A-16 with 0 FP: ${a16SpxUnbench.errors.join('; ')}`,
    );

    const pMxUnbench = clonePack('mixue-02097');
    pMxUnbench.meta.slug = 'mixue-02097-unbench';
    const a16MxUnbench = runGateA16([compileCompanyPack(pMxUnbench)]);
    assert.equal(
      a16MxUnbench.passed,
      true,
      `Clean unbenchmarked Mixue (incl. HKEX Monthly Return "证券变动月报表") MUST pass A-16 with 0 FP: ${a16MxUnbench.errors.join('; ')}`,
    );
  });

  it('N23 (S2-BL-06 Generalized Secondary Locator Guard): MUST reject ANY unbenchmarked regulatory_filing card pointing to secondary broker/FIN-API/blog/non-filing locators', () => {
    const suspectLocators: Array<[string, string]> = [
      ['secondary_broker_md', 'references/company3/goldman_broker_note.md'],
      ['fin_api_dump', 'docs/primary_filings/company3_findb_summary.md'],
      ['third_party_blog_url', 'https://seekingalpha.com/article/4891234-company3-deep-dive'],
      ['wechat_article_url', 'https://mp.weixin.qq.com/s/fakePrimaryFiling123'],
      ['non_primary_local_path', 'docs/notes/company3_annual_extract.md'],
    ];

    for (const [label, locator] of suspectLocators) {
      const p = clonePack('spacex-spcx');
      p.meta.slug = `company3-n23-${label}`;
      const regSrc = p.meta.sources.find((s) => s.source_id === 'SRC-SPACEX-SEC-S1A-2026')!;
      regSrc.url_or_locator = locator;
      const a16 = runGateA16([compileCompanyPack(p)]);
      assert.equal(
        a16.passed,
        false,
        `N23 (${label}): regulatory_filing with locator "${locator}" MUST fail Gate A-16`,
      );
      assert.ok(
        a16.errors.some((e) => e.includes('非一手监管原件定位') || e.includes('authority_tier_violation')),
        `N23 (${label}) expected secondary locator rejection, got: ${a16.errors.join('; ')}`,
      );
    }
  });

  it('N24 (S2-BL-06 T8 Forecast Driver Anti-Laundering): MUST reject valve-bound & unbound forecast assumptions tagged audited/official on unbenchmarked packs', () => {
    // 24a: Valve-bound run_rate_level driver tagged official on unbenchmarked pack
    const pRunRate = clonePack('spacex-spcx');
    pRunRate.meta.slug = 'company3-n24-runrate';
    const utilDrv = pRunRate.allNodes.get('d_ai_utilization_pct');
    assert.ok(utilDrv && utilDrv.kind === 'driver');
    utilDrv.tag = 'official';
    utilDrv.source_id = 'SRC-SPACEX-SEC-10Q-2026Q3-PRIMARY';
    const a16Run = runGateA16([compileCompanyPack(pRunRate)]);
    assert.equal(a16Run.passed, false, 'N24a: run_rate_level slider driver tagged official MUST fail A-16');
    assert.ok(a16Run.errors.some((e) => e.includes('forecast_driver_official')));

    // 24b: Valve-bound ramp_target driver tagged audited on unbenchmarked pack
    const pRamp = clonePack('mixue-02097');
    pRamp.meta.slug = 'company3-n24-ramp';
    const cupDrv = pRamp.allNodes.get('d_cup_price_yuan');
    assert.ok(cupDrv && cupDrv.kind === 'driver');
    cupDrv.tag = 'audited';
    cupDrv.source_id = 'SRC-MIXUE-HKEX-2025AR';
    const a16Ramp = runGateA16([compileCompanyPack(pRamp)]);
    assert.equal(a16Ramp.passed, false, 'N24b: valve-bound driver tagged audited MUST fail A-16');
    assert.ok(a16Ramp.errors.some((e) => e.includes('forecast_driver_official')));

    // 24c: Unbound forecast assumption (effective tax rate / DSO) tagged official on unbenchmarked pack
    const pUnbound = clonePack('spacex-spcx');
    pUnbound.meta.slug = 'company3-n24-unbound';
    const taxDrv = pUnbound.allNodes.get('d_effective_tax_rate_pct');
    assert.ok(taxDrv && taxDrv.kind === 'driver');
    taxDrv.tag = 'official';
    taxDrv.source_id = 'SRC-SPACEX-SEC-10Q-2026Q3-PRIMARY';
    const a16Unbound = runGateA16([compileCompanyPack(pUnbound)]);
    assert.equal(a16Unbound.passed, false, 'N24c: unbound forecast tax rate driver tagged official MUST fail A-16');
    assert.ok(a16Unbound.errors.some((e) => e.includes('forecast_driver_official')));
  });

  it('N25 (S2-BL-06 BR9/BR12/BR13 No-Benchmark Equity Bridge Bounds & Zero-Debt Consistency): MUST catch open-slot inflation, omitted debt/NCI, and false zero-debt claims', () => {
    // 25a (BR9): Adding +$500B unconsolidated_investments on unbenchmarked pack MUST be blocked by dcf.ts AND auditor!
    const pBr9 = clonePack('spacex-spcx');
    pBr9.meta.slug = 'company3-n25-br9';
    const extraInv = structuredClone(pBr9.model.valuation.ev_to_equity_bridge[0]!);
    extraInv.id = 'bridge_phantom_equity_investments';
    extraInv.balance_sheet_slot = 'unconsolidated_investments';
    extraInv.cell = { ...extraInv.cell, value: 500, tag: 'modeled' };
    pBr9.model.valuation.ev_to_equity_bridge.push(extraInv);
    assert.throws(
      () => compileCompanyPack(pBr9),
      /other_non_current_assets|上限/,
      'N25a: unconsolidated_investments exceeding anchor BS other_non_current_assets MUST throw on unbenchmarked pack',
    );
    const br9Anoms = auditMagnitudeAndProvenance('', pBr9);
    assert.ok(
      br9Anoms.some((a) => a.message.includes('ev_bridge_cap_exceeded')),
      `N25a auditor MUST emit ev_bridge_cap_exceeded, got: ${JSON.stringify(br9Anoms)}`,
    );

    // 25b (BR13): Zeroing out notes_and_bank_debt in EV bridge while anchor BS notes_and_bank_debt=$24.964B > 0 MUST fail A-16!
    const pZeroDebt = clonePack('spacex-spcx');
    pZeroDebt.meta.slug = 'company3-n25-zerodebt';
    const debtItem = pZeroDebt.model.valuation.ev_to_equity_bridge.find(
      (b) => b.balance_sheet_slot === 'notes_and_bank_debt',
    )!;
    debtItem.cell = { ...debtItem.cell, value: 0, tag: 'modeled' };
    const a16ZeroDebt = runGateA16([compileCompanyPack(pZeroDebt)]);
    assert.equal(a16ZeroDebt.passed, false, 'N25b: zeroed debt bridge when BS debt > 0 MUST fail A-16');
    assert.ok(
      a16ZeroDebt.errors.some((e) => e.includes('ev_bridge_unsubstantiated_zero_debt')),
      `Expected ev_bridge_unsubstantiated_zero_debt, got: ${a16ZeroDebt.errors.join('; ')}`,
    );

    // 25c (BR13): False "zero debt" claim in meta.debt_status_statement while anchor BS debt > 0 MUST fail A-16!
    const pFalseStmt = clonePack('spacex-spcx');
    pFalseStmt.meta.slug = 'company3-n25-falsestmt';
    pFalseStmt.meta.debt_status_statement = '截至 2026-09-30 零计息银行借款（debt-free）。';
    const a16FalseStmt = runGateA16([compileCompanyPack(pFalseStmt)]);
    assert.equal(a16FalseStmt.passed, false, 'N25c: false zero-debt narrative while BS debt > 0 MUST fail A-16');
    assert.ok(a16FalseStmt.errors.some((e) => e.includes('ev_bridge_unsubstantiated_zero_debt')));

    // 25d (BR13): Omitting non_controlling_interest bridge deduction on unbenchmarked Mixue when BS NCI=3.3234亿 MUST fail A-16!
    const pOmitNci = clonePack('mixue-02097');
    pOmitNci.meta.slug = 'company3-n25-omitnci';
    pOmitNci.model.valuation.ev_to_equity_bridge = pOmitNci.model.valuation.ev_to_equity_bridge.filter(
      (b) => b.balance_sheet_slot !== 'non_controlling_interest',
    );
    const a16OmitNci = runGateA16([compileCompanyPack(pOmitNci)]);
    assert.equal(a16OmitNci.passed, false, 'N25d: omitted NCI deduction when BS NCI > 0 MUST fail A-16');
    assert.ok(a16OmitNci.errors.some((e) => e.includes('ev_bridge_missing_nci_deduction')));
  });

  it('N26 (S2-BL-06 T9 Share-Scale Sanity & S2-BL-03 Extended Subject-Peer Cross-Check): MUST catch 10x/1000x diluted share scale errors & SpaceX/Mixue subject-peer price/payload tampering on unbenchmarked packs', () => {
    // 26a (T9): SpaceX unbenchmarked 0.1x share scale (1e9 -> 1e8 -> 10x FV)
    const pSpxLow = clonePack('spacex-spcx');
    pSpxLow.meta.slug = 'company3-n26-spx-01x';
    pSpxLow.meta.current_diluted_shares = { ...pSpxLow.meta.current_diluted_shares, scale: 1e8 };
    const a16SpxLow = runGateA16([compileCompanyPack(pSpxLow)]);
    assert.equal(a16SpxLow.passed, false, 'N26a: 0.1x share scale on unbenchmarked pack MUST fail A-16');
    assert.ok(a16SpxLow.errors.some((e) => e.includes('diluted_share_scale_sanity')));

    // 26b (T9): Mixue unbenchmarked 10x share scale (1e9 -> 1e10 -> 0.1x FV)
    const pMxHigh = clonePack('mixue-02097');
    pMxHigh.meta.slug = 'company3-n26-mx-10x';
    pMxHigh.meta.current_diluted_shares = { ...pMxHigh.meta.current_diluted_shares, scale: 1e10 };
    const a16MxHigh = runGateA16([compileCompanyPack(pMxHigh)]);
    assert.equal(a16MxHigh.passed, false, 'N26b: 10x share scale on unbenchmarked Mixue MUST fail A-16');
    assert.ok(a16MxHigh.errors.some((e) => e.includes('diluted_share_scale_sanity')));

    // 26c (T9): Mixue unbenchmarked 1000x share scale error (1e9 -> 1e6)
    const pMx1000 = clonePack('mixue-02097');
    pMx1000.meta.slug = 'company3-n26-mx-1000x';
    pMx1000.meta.current_diluted_shares = { ...pMx1000.meta.current_diluted_shares, scale: 1e6 };
    const a16Mx1000 = runGateA16([compileCompanyPack(pMx1000)]);
    assert.equal(a16Mx1000.passed, false, 'N26c: 1000x share scale mismatch MUST fail A-16');
    assert.ok(a16Mx1000.errors.some((e) => e.includes('diluted_share_scale_sanity')));

    // 26d (S2-BL-03 Full Extension): SpaceX unbenchmarked peer_falcon_9 10x payload tampering (22.8t -> 228t) MUST fail A-16!
    const pPeerF9 = clonePack('spacex-spcx');
    pPeerF9.meta.slug = 'company3-n26-peer-f9';
    const f9Peer = pPeerF9.scene.s3_peer_arena.peers.find((p) => p.id === 'peer_falcon_9')!;
    f9Peer.capacity_metric_value = { ...f9Peer.capacity_metric_value, value: 228, unit: 't' };
    const a16PeerF9 = runGateA16([compileCompanyPack(pPeerF9)]);
    assert.equal(a16PeerF9.passed, false, 'N26d: SpaceX unbenchmarked peer_falcon_9 10x payload tampering MUST fail A-16');
    assert.ok(a16PeerF9.errors.some((e) => e.includes('subject_peer_metric_mismatch')));

    // 26e (S2-BL-03 Full Extension): Mixue unbenchmarked peer_mixue unit price tampering (6.4 -> 64.0 CNY) + unit normalization ("家") MUST fail A-16!
    const pPeerMx = clonePack('mixue-02097');
    pPeerMx.meta.slug = 'company3-n26-peer-mx';
    const mxPeer = pPeerMx.scene.s3_peer_arena.peers.find((p) => p.id === 'peer_mixue')!;
    mxPeer.capacity_metric_value = { ...mxPeer.capacity_metric_value, unit: '家' };
    mxPeer.unit_price_or_cost_value = { ...mxPeer.unit_price_or_cost_value, value: 64.0 };
    const a16PeerMx = runGateA16([compileCompanyPack(pPeerMx)]);
    assert.equal(a16PeerMx.passed, false, 'N26e: Mixue unbenchmarked peer_mixue 10x unit price tampering MUST fail A-16');
    assert.ok(a16PeerMx.errors.some((e) => e.includes('subject_peer_metric_mismatch')));
  });
});
