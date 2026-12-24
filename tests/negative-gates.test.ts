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
});
