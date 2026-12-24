import { ModelEvaluationResult } from '../engine/compiler.js';
import { cellNumericValue } from '../engine/types.js';
import { AccountingShard } from '../schema/model.js';
import { AccountingKernelResult } from './kernel.js';
import { buildDeterministicBalancedSankey, deriveSessionSankeyPxPerUnit } from './sankey.js';

/**
 * A-15 Accounting Identities Hard Assertion Engine (Upgraded for B3, B4, B5, B7, I4):
 * - Zero self-comparison formulas! Checks cross-statement identities independently:
 *   1. Anchor BS & Forecast BS independent line-item sum === totalAssets / totalLiabilities / totalEquity AND A === L + E;
 *   2. Dual Cash Flow Closure (< 1e-4):
 *      (a) Displayed Full-Year period.cashFlow (including Stub FY26E!):
 *          OCF + CFI + CFF + FX === netCashChange, OpeningCash + netCashChange === ClosingCash,
 *          ClosingCash - RestrictedOffset === BS.cashAndEquivalents, and internal OCF/CFI/CFF sub-line sums!
 *      (b) Post-Anchor Step stubStep.cashFlow:
 *          Anchor_or_Opening_Cash + Step_OCF + Step_CFI + Step_CFF === Closing_BS_Cash!
 *   3. Unified S5 vintage() Pool D&A === Income Statement PP&E Depreciation (|S5_pool_da - IS_da_ppe| <= 1e-5)
 *      AND independent cross-period BS ΔPP&E === Step_CapEx - Step_DA_ppe;
 *   4. Segment / Product-Line Profit Waterfall === Consolidated Operating Income (EBIT) (<= 1e-4)
 *      via segment_ebit_reconciliation;
 *   5. S4 Balanced Sankey (with ZERO silent plugs!) hub Inflow === Outflow (<= 0.5px and <= tol).
 */

export interface IdentityViolation {
  readonly code: string;
  readonly periodId: string;
  readonly message: string;
  readonly observedDiff: number;
  readonly tolerance: number;
}

export interface A15AssertionReport {
  readonly passed: boolean;
  readonly totalChecks: number;
  readonly violations: readonly IdentityViolation[];
}

export function assertAccountingIdentities(
  accountingShard: AccountingShard,
  result: AccountingKernelResult,
  options: {
    pxPerCurrencyUnit?: number;
    historicalDisclosureTol?: number;
    modelEval?: ModelEvaluationResult;
    skipInvariantHistoricalPeriods?: boolean;
    skipSankeyLayout?: boolean;
  } = {},
): A15AssertionReport {
  const sessionPxScale =
    options.pxPerCurrencyUnit ?? deriveSessionSankeyPxPerUnit(result.periods, 240);
  const histTol = options.historicalDisclosureTol ?? 0.15;
  const violations: IdentityViolation[] = [];
  let totalChecks = 0;

  // 0. Independent Anchor Balance Sheet verification (catches N1 even if result was mutated or bypassed!)
  const ab = accountingShard.anchor_balance_sheet;
  const abSumA =
    (ab.cash_and_equivalents.value ?? 0) +
    (ab.short_term_investments.value ?? 0) +
    (ab.accounts_receivable.value ?? 0) +
    (ab.inventory.value ?? 0) +
    (ab.other_current_assets.value ?? 0) +
    (ab.ppe_net.value ?? 0) +
    (ab.lease_rou_assets.value ?? 0) +
    (ab.intangibles_and_goodwill.value ?? 0) +
    (ab.other_non_current_assets.value ?? 0);
  const abSumL =
    (ab.accounts_payable.value ?? 0) +
    (ab.deferred_revenue.value ?? 0) +
    (ab.other_current_liabilities.value ?? 0) +
    (ab.notes_and_bank_debt.value ?? 0) +
    (ab.sale_leaseback_debt.value ?? 0) +
    (ab.lease_liabilities.value ?? 0) +
    (ab.other_non_current_liabilities.value ?? 0);
  const abSumE =
    (ab.paid_in_capital_and_apic.value ?? 0) +
    (ab.retained_earnings.value ?? 0) +
    (ab.other_equity_and_oci.value ?? 0) +
    (ab.non_controlling_interest?.value ?? 0);
  const abTotA = ab.total_assets.value ?? NaN;
  const abTotL = ab.total_liabilities.value ?? NaN;
  const abTotE = ab.total_equity.value ?? NaN;
  const abTol = 1e-4;

  totalChecks += 4;
  if (!Number.isFinite(abTotA) || Math.abs(abSumA - abTotA) > abTol) {
    violations.push({
      code: 'anchor_bs_assets_sum_mismatch',
      periodId: ab.anchor_date,
      message: `锚点 BS 资产明细之和 (${abSumA}) != total_assets (${abTotA})`,
      observedDiff: Math.abs(abSumA - abTotA),
      tolerance: abTol,
    });
  }
  if (!Number.isFinite(abTotL) || Math.abs(abSumL - abTotL) > abTol) {
    violations.push({
      code: 'anchor_bs_liabilities_sum_mismatch',
      periodId: ab.anchor_date,
      message: `锚点 BS 负债明细之和 (${abSumL}) != total_liabilities (${abTotL})`,
      observedDiff: Math.abs(abSumL - abTotL),
      tolerance: abTol,
    });
  }
  if (!Number.isFinite(abTotE) || Math.abs(abSumE - abTotE) > abTol) {
    violations.push({
      code: 'anchor_bs_equity_sum_mismatch',
      periodId: ab.anchor_date,
      message: `锚点 BS 权益明细之和 (${abSumE}) != total_equity (${abTotE})`,
      observedDiff: Math.abs(abSumE - abTotE),
      tolerance: abTol,
    });
  }
  if (
    !Number.isFinite(abTotA) ||
    !Number.isFinite(abTotL) ||
    !Number.isFinite(abTotE) ||
    Math.abs(abTotA - (abTotL + abTotE)) > abTol
  ) {
    violations.push({
      code: 'anchor_balance_sheet_imbalance',
      periodId: ab.anchor_date,
      message: `锚点 BS 恒等式失败: Total Assets (${abTotA}) != Total Liabilities (${abTotL}) + Total Equity (${abTotE})`,
      observedDiff: Math.abs(abTotA - (abTotL + abTotE)),
      tolerance: abTol,
    });
  }

  // R2 & B2: Verify BOTH declared asset_classes.anchor_net_book_value AND live vintage() anchor_nbv_driver_id
  // values match each other and sum exactly to anchor_balance_sheet.ppe_net!
  const abPpeNet = ab.ppe_net.value ?? NaN;
  const assetClassNbvSum = accountingShard.asset_classes.reduce(
    (sum, ac) => sum + (ac.anchor_net_book_value.value ?? 0),
    0,
  );
  totalChecks++;
  if (!Number.isFinite(abPpeNet) || Math.abs(assetClassNbvSum - abPpeNet) > abTol) {
    violations.push({
      code: 'asset_classes_nbv_sum_mismatch',
      periodId: ab.anchor_date,
      message: `资产折旧池锚点净值之和 (${assetClassNbvSum}) != 锚点资产负债表 PP&E 净值 (${abPpeNet})`,
      observedDiff: Math.abs(assetClassNbvSum - abPpeNet),
      tolerance: abTol,
    });
  }

  if (options.modelEval) {
    const firstForecastPeriod = result.periods.find((p) => p.hasFullBalanceSheetAnchor)?.periodId;
    let liveDriverNbvSum = 0;
    let allLiveFound = true;
    for (const ac of accountingShard.asset_classes) {
      totalChecks++;
      const drvNode = options.modelEval.nodeMetaById.get(ac.anchor_nbv_driver_id)?.node;
      const liveVal =
        firstForecastPeriod !== undefined
          ? options.modelEval.getNumberOrNull(ac.anchor_nbv_driver_id, firstForecastPeriod)
          : drvNode && drvNode.kind === 'driver'
            ? drvNode.default_value
            : null;
      const declaredVal = ac.anchor_net_book_value.value ?? NaN;
      if (liveVal === null || !Number.isFinite(liveVal)) {
        allLiveFound = false;
        violations.push({
          code: 'asset_class_driver_nbv_mismatch',
          periodId: ab.anchor_date,
          message: `资产池 "${ac.id}" 实跑驱动 "${ac.anchor_nbv_driver_id}" 缺失有效数值`,
          observedDiff: NaN,
          tolerance: abTol,
        });
      } else {
        liveDriverNbvSum += liveVal;
        if (Math.abs(liveVal - declaredVal) > abTol) {
          violations.push({
            code: 'asset_class_driver_nbv_mismatch',
            periodId: ab.anchor_date,
            message: `资产池 "${ac.id}" vintage() 实跑驱动 ${ac.anchor_nbv_driver_id} (${liveVal}) != 声明净值 anchor_net_book_value (${declaredVal})`,
            observedDiff: Math.abs(liveVal - declaredVal),
            tolerance: abTol,
          });
        }
      }
    }
    totalChecks++;
    if (allLiveFound && (!Number.isFinite(abPpeNet) || Math.abs(liveDriverNbvSum - abPpeNet) > abTol)) {
      violations.push({
        code: 'asset_classes_live_driver_nbv_sum_mismatch',
        periodId: ab.anchor_date,
        message: `vintage() 实跑资产池驱动之和 (${liveDriverNbvSum}) != 锚点资产负债表 PP&E 净值 (${abPpeNet})`,
        observedDiff: Math.abs(liveDriverNbvSum - abPpeNet),
        tolerance: abTol,
      });
    }
  }

  // Verify bridge item 3-statement mapping declarations are complete
  for (const [bridgeName, bridgeObj] of Object.entries(accountingShard.bridge_items)) {
    totalChecks++;
    const links = bridgeObj.links;
    const linkCount =
      links.income_statement.length + links.balance_sheet.length + links.cash_flow_statement.length;
    if (linkCount < 2) {
      violations.push({
        code: 'incomplete_bridge_linkage',
        periodId: 'COMPILE',
        message: `桥接科目 "${bridgeName}" 未完整声明三表对应勾稽项`,
        observedDiff: linkCount,
        tolerance: 2,
      });
    }
  }

  let prevForecastBs: {
    cash: number;
    ppe: number;
    apic: number;
    re: number;
    nci: number;
  } = {
    cash: result.anchorBalanceSheetState.cashAndEquivalents,
    ppe: result.anchorBalanceSheetState.ppeNet,
    apic: result.anchorBalanceSheetState.paidInCapitalAndApic,
    re: result.anchorBalanceSheetState.retainedEarnings,
    nci: result.anchorBalanceSheetState.nonControllingInterest,
  };

  for (const p of result.periods) {
    if (options.skipInvariantHistoricalPeriods && !p.hasFullBalanceSheetAnchor) {
      continue;
    }
    const revAbs = Math.max(1, Math.abs(cellNumericValue(p.incomeStatement.revenue) ?? 1));
    const postAnchorTol = 1e-6 * revAbs;
    const strictCfEbitTol = 1e-4;

    const consEbit = cellNumericValue(p.incomeStatement.operatingIncome);
    if (!options.skipSankeyLayout) {
      // 1. S4 Deterministic Balanced Sankey check across ALL periods (zero plug!)
      const sankey = buildDeterministicBalancedSankey(p, {
        sessionLockedPxPerUnit: sessionPxScale,
      });
      for (const link of sankey.links) {
        totalChecks++;
        if (!Number.isFinite(link.amount) || link.amount < -1e-12) {
          violations.push({
            code: 'sankey_negative_or_nan_flow',
            periodId: p.periodId,
            message: `S4 桑基流边 "${link.id}" 出现负值或非有限数: ${link.amount}`,
            observedDiff: Math.abs(link.amount),
            tolerance: 0,
          });
        }
      }
      const sankeyAbsTol = p.hasFullBalanceSheetAnchor ? Math.max(postAnchorTol, 1e-4) : histTol;
      for (const hub of sankey.hubs) {
        totalChecks++;
        if (
          (p.hasFullBalanceSheetAnchor && hub.balanceErrorPx > 0.5) ||
          hub.balanceErrorAbs > sankeyAbsTol
        ) {
          violations.push({
            code: 'sankey_hub_imbalance',
            periodId: p.periodId,
            message: `S4 桑基平衡节点 "${hub.hubId}" 流入(${hub.totalInflow}) != 流出(${hub.totalOutflow}), abs误差=${hub.balanceErrorAbs}, px误差=${hub.balanceErrorPx}`,
            observedDiff: hub.balanceErrorAbs,
            tolerance: sankeyAbsTol,
          });
        }
      }

      // 2. Hard Segment / Product-Line Profit Waterfall -> Consolidated EBIT assertion (B3 & N5)
      if (sankey.segmentProfitWaterfallStatus === 'reconciled' && consEbit !== null) {
        totalChecks++;
        const nonTotalSum = sankey.segmentProfitWaterfall
          .filter((bar) => !bar.isTotal)
          .reduce((acc, bar) => acc + bar.value, 0);
        const totalBar = sankey.segmentProfitWaterfall.find((bar) => bar.isTotal);
        const waterfallTotal = totalBar ? totalBar.value : nonTotalSum;
        const diffBarsVsTotal = Math.abs(nonTotalSum - waterfallTotal);
        const diffVsConsolidated = Math.abs(nonTotalSum - consEbit);
        const obsDiff = Math.max(diffBarsVsTotal, diffVsConsolidated);
        if (!Number.isFinite(obsDiff) || obsDiff > strictCfEbitTol) {
          violations.push({
            code: 'segment_ebit_reconciliation',
            periodId: p.periodId,
            message: `分部/产品线利润瀑布合计 (${nonTotalSum}) != 合并营业利润 EBIT (${consEbit})`,
            observedDiff: obsDiff,
            tolerance: strictCfEbitTol,
          });
        }
      }
    } else if (p.segmentEbitDisclosed && consEbit !== null) {
      totalChecks++;
      const directSum =
        p.profitWaterfallMode === 'product_line_gross_profit_bridge'
          ? p.productLineGrossProfits.reduce((s, pl) => s + pl.grossProfit, 0) -
            (cellNumericValue(p.incomeStatement.sgaExpense) ?? 0) -
            (cellNumericValue(p.incomeStatement.rdExpense) ?? 0) -
            (cellNumericValue(p.incomeStatement.impairmentExpense) ?? 0) +
            (cellNumericValue(p.incomeStatement.otherOperatingIncomeNet) ?? 0)
          : p.segments.reduce((s, seg) => s + seg.operatingIncome, 0) +
            (p.intersegmentRevenueElim - p.intersegmentCogsElim) +
            p.corporateUnallocatedEbitAdjustment;
      const obsDiff = Math.abs(directSum - consEbit);
      if (!Number.isFinite(obsDiff) || obsDiff > strictCfEbitTol) {
        violations.push({
          code: 'segment_ebit_reconciliation',
          periodId: p.periodId,
          message: `分部/产品线利润直接合计 (${directSum}) != 合并营业利润 EBIT (${consEbit})`,
          observedDiff: obsDiff,
          tolerance: strictCfEbitTol,
        });
      }
    }

    if (!p.hasFullBalanceSheetAnchor) {
      // Pre-anchor historical period: assert identities where all participating cells are disclosed
      const ocf = cellNumericValue(p.cashFlow.gaapOcf);
      const capex = cellNumericValue(p.cashFlow.capex);
      const fcf = cellNumericValue(p.cashFlow.freeCashFlow);
      if (ocf !== null && capex !== null && fcf !== null) {
        totalChecks++;
        const diff = Math.abs(ocf - capex - fcf);
        if (diff > histTol) {
          violations.push({
            code: 'historical_fcf_identity_failed',
            periodId: p.periodId,
            message: `历史期 ${p.periodId} OCF(${ocf}) - CapEx(${capex}) != FCF(${fcf})`,
            observedDiff: diff,
            tolerance: histTol,
          });
        }
      }

      const rev = cellNumericValue(p.incomeStatement.revenue);
      const cogs = cellNumericValue(p.incomeStatement.cogs);
      const gp = cellNumericValue(p.incomeStatement.grossProfit);
      if (rev !== null && cogs !== null && gp !== null) {
        totalChecks++;
        const diff = Math.abs(rev - cogs - gp);
        if (diff > histTol) {
          violations.push({
            code: 'historical_gross_profit_identity_failed',
            periodId: p.periodId,
            message: `历史期 ${p.periodId} Revenue(${rev}) - COGS(${cogs}) != GrossProfit(${gp})`,
            observedDiff: diff,
            tolerance: histTol,
          });
        }
      }

      const a = cellNumericValue(p.balanceSheet.totalAssets);
      const l = cellNumericValue(p.balanceSheet.totalLiabilities);
      const e = cellNumericValue(p.balanceSheet.totalEquity);
      if (a !== null && l !== null && e !== null) {
        totalChecks++;
        const diff = Math.abs(a - (l + e));
        if (diff > histTol) {
          violations.push({
            code: 'historical_bs_identity_failed',
            periodId: p.periodId,
            message: `历史期 ${p.periodId} Assets(${a}) != Liabilities(${l}) + Equity(${e})`,
            observedDiff: diff,
            tolerance: histTol,
          });
        }
      }

      if (p.undisclosedSegmentIds.length === 0 && p.segments.length === accountingShard.segments.length && rev !== null) {
        totalChecks++;
        const segSum = p.segments.reduce((s, seg) => s + seg.revenue, 0) + p.intersegmentRevenueElim;
        const diff = Math.abs(segSum - rev);
        if (diff > histTol) {
          violations.push({
            code: 'historical_segment_sum_mismatch',
            periodId: p.periodId,
            message: `历史期 ${p.periodId} 分部营收和+抵消 (${segSum}) != 合并营收 (${rev})`,
            observedDiff: diff,
            tolerance: histTol,
          });
        }
      }
      continue;
    }

    // ========================================================================
    // Post-Anchor Full 3-Statement Independent Cross-Statement Assertions
    // ========================================================================
    const step = p.postAnchorStep!;
    const bs = p.balanceSheet;
    const cf = p.cashFlow;
    const is = p.incomeStatement;

    // 1. Independent BS line-item sum & A === L + E
    totalChecks += 2;
    const indAssets =
      (cellNumericValue(bs.cashAndEquivalents) ?? 0) +
      (cellNumericValue(bs.shortTermInvestments) ?? 0) +
      (cellNumericValue(bs.accountsReceivable) ?? 0) +
      (cellNumericValue(bs.inventory) ?? 0) +
      (cellNumericValue(bs.otherCurrentAssets) ?? 0) +
      (cellNumericValue(bs.ppeNet) ?? 0) +
      (cellNumericValue(bs.leaseRouAssets) ?? 0) +
      (cellNumericValue(bs.intangiblesAndGoodwill) ?? 0) +
      (cellNumericValue(bs.otherNonCurrentAssets) ?? 0);
    const indLiab =
      (cellNumericValue(bs.accountsPayable) ?? 0) +
      (cellNumericValue(bs.deferredRevenue) ?? 0) +
      (cellNumericValue(bs.otherCurrentLiabilities) ?? 0) +
      (cellNumericValue(bs.notesAndBankDebt) ?? 0) +
      (cellNumericValue(bs.saleLeasebackDebt) ?? 0) +
      (cellNumericValue(bs.leaseLiabilities) ?? 0) +
      (cellNumericValue(bs.otherNonCurrentLiabilities) ?? 0);
    const indEq =
      (cellNumericValue(bs.paidInCapitalAndApic) ?? 0) +
      (cellNumericValue(bs.retainedEarnings) ?? 0) +
      (cellNumericValue(bs.otherEquityAndOci) ?? 0) +
      (cellNumericValue(bs.nonControllingInterest) ?? 0);

    const aVal = cellNumericValue(bs.totalAssets)!;
    const lVal = cellNumericValue(bs.totalLiabilities)!;
    const eVal = cellNumericValue(bs.totalEquity)!;
    const lineVsTotalDiff = Math.max(
      Math.abs(indAssets - aVal),
      Math.abs(indLiab - lVal),
      Math.abs(indEq - eVal),
    );
    if (!Number.isFinite(lineVsTotalDiff) || lineVsTotalDiff > postAnchorTol) {
      violations.push({
        code: 'balance_sheet_line_sum_mismatch',
        periodId: p.periodId,
        message: `BS 分项独立加总 (A=${indAssets}, L=${indLiab}, E=${indEq}) 与总额列不一致`,
        observedDiff: lineVsTotalDiff,
        tolerance: postAnchorTol,
      });
    }
    const aleDiff = Math.abs(aVal - (lVal + eVal));
    if (!Number.isFinite(aleDiff) || aleDiff > postAnchorTol) {
      violations.push({
        code: 'balance_sheet_imbalance',
        periodId: p.periodId,
        message: `Assets (${aVal}) != Liabilities (${lVal}) + Equity (${eVal})`,
        observedDiff: aleDiff,
        tolerance: postAnchorTol,
      });
    }

    // 2. DUAL Cash Flow Closure (B4 & N4):
    // 2a. Displayed Full-Year period.cashFlow (including FY26E Stub Full-Year column!)
    totalChecks += 4;
    const fyOcf = cellNumericValue(cf.gaapOcf)!;
    const fyCfi = cellNumericValue(cf.cfiTotal)!;
    const fyCff = cellNumericValue(cf.cffTotal)!;
    const fyFx = cellNumericValue(cf.fxEffectOnCash)!;
    const fyNetCash = cellNumericValue(cf.netCashChange)!;
    const fyOpenCash = cellNumericValue(cf.openingCash)!;
    const fyCloseCash = cellNumericValue(cf.closingCash)!;
    const bsCash = cellNumericValue(bs.cashAndEquivalents)!;

    const fyCfSumDiff = Math.abs(fyOcf + fyCfi + fyCff + fyFx - fyNetCash);
    if (!Number.isFinite(fyCfSumDiff) || fyCfSumDiff > strictCfEbitTol) {
      violations.push({
        code: 'full_year_cashflow_imbalance',
        periodId: p.periodId,
        message: `全年现金流量表不闭合: OCF(${fyOcf}) + CFI(${fyCfi}) + CFF(${fyCff}) + FX(${fyFx}) != netCashChange(${fyNetCash})`,
        observedDiff: fyCfSumDiff,
        tolerance: strictCfEbitTol,
      });
    }

    const fyOpenToCloseDiff = Math.abs(fyOpenCash + (fyOcf + fyCfi + fyCff + fyFx) - fyCloseCash);
    if (!Number.isFinite(fyOpenToCloseDiff) || fyOpenToCloseDiff > strictCfEbitTol) {
      violations.push({
        code: 'full_year_cash_rollforward_mismatch',
        periodId: p.periodId,
        message: `全年期初现金(${fyOpenCash}) + OCF + CFI + CFF + FX != 期末现金(${fyCloseCash})`,
        observedDiff: fyOpenToCloseDiff,
        tolerance: strictCfEbitTol,
      });
    }

    const cfToBsCashDiff = Math.abs(fyCloseCash - cf.cashFlowBasisRestrictedOffset - bsCash);
    if (!Number.isFinite(cfToBsCashDiff) || cfToBsCashDiff > strictCfEbitTol) {
      violations.push({
        code: 'cashflow_to_bs_cash_mismatch',
        periodId: p.periodId,
        message: `现金流量表期末现金净额 (${fyCloseCash - cf.cashFlowBasisRestrictedOffset}) != 资产负债表货币资金 (${bsCash})`,
        observedDiff: cfToBsCashDiff,
        tolerance: strictCfEbitTol,
      });
    }

    // Internal OCF / CFI / CFF sub-line closure on displayed period.cashFlow
    const ocfSubSum =
      (cellNumericValue(cf.netIncome) ?? 0) +
      (cellNumericValue(cf.daAddBack) ?? 0) +
      (cellNumericValue(cf.impairmentAddBack) ?? 0) +
      (cellNumericValue(cf.sbcAddBack) ?? 0) +
      (cellNumericValue(cf.workingCapitalCashChange) ?? 0) +
      (cellNumericValue(cf.usGaapLeasePrincipalAdjustment) ?? 0);
    const cfiSubSum =
      -(cellNumericValue(cf.capex) ?? 0) -
      (cellNumericValue(cf.intangiblesAcquisitions) ?? 0) +
      (cellNumericValue(cf.otherInvestingCashFlow) ?? 0);
    const cffSubSum =
      (cellNumericValue(cf.debtIssued) ?? 0) -
      (cellNumericValue(cf.debtRepaid) ?? 0) +
      (cellNumericValue(cf.equityIssued) ?? 0) -
      (cellNumericValue(cf.dividendsPaid) ?? 0) -
      (cellNumericValue(cf.ifrsLeasePrincipalPaid) ?? 0) +
      (cellNumericValue(cf.otherFinancingCashFlow) ?? 0);
    const subLineMaxDiff = Math.max(
      Math.abs(ocfSubSum - fyOcf),
      Math.abs(cfiSubSum - fyCfi),
      Math.abs(cffSubSum - fyCff),
    );
    if (!Number.isFinite(subLineMaxDiff) || subLineMaxDiff > strictCfEbitTol) {
      violations.push({
        code: 'cashflow_subline_sum_mismatch',
        periodId: p.periodId,
        message: `现金流量表内部明细行与小计不闭合 (maxDiff=${subLineMaxDiff}: OCF ${ocfSubSum} vs ${fyOcf}, CFI ${cfiSubSum} vs ${fyCfi}, CFF ${cffSubSum} vs ${fyCff})`,
        observedDiff: subLineMaxDiff,
        tolerance: strictCfEbitTol,
      });
    }

    // 2b. Post-Anchor Step (Q4E / 2026H2E / Forecast year) Cash Roll-Forward vs independent prevForecastBs.cash
    totalChecks++;
    const stepExpectedCash =
      prevForecastBs.cash + step.cashFlow.gaapOcf + step.cashFlow.cfiTotal + step.cashFlow.cffTotal;
    const stepCashDiff = Math.abs(bsCash - stepExpectedCash);
    if (!Number.isFinite(stepCashDiff) || stepCashDiff > Math.min(strictCfEbitTol, postAnchorTol)) {
      violations.push({
        code: 'cash_rollforward_mismatch',
        periodId: p.periodId,
        message: `锚点后步进期末现金 (${bsCash}) != 上期末现金 (${prevForecastBs.cash}) + step(OCF + CFI + CFF) (${stepExpectedCash})`,
        observedDiff: stepCashDiff,
        tolerance: Math.min(strictCfEbitTol, postAnchorTol),
      });
    }

    // 3. Cash sole balancing item: when closing cash < 0, cell MUST be constrained('funding_gap')
    totalChecks++;
    if (bsCash < -1e-9) {
      if (
        bs.cashAndEquivalents.status !== 'constrained' ||
        bs.cashAndEquivalents.bound !== 'funding_gap'
      ) {
        violations.push({
          code: 'missing_funding_gap_constraint',
          periodId: p.periodId,
          message: `期末现金为负 (${bsCash}) 时必须标记为 constrained("funding_gap") 且禁止 revolver plug`,
          observedDiff: Math.abs(bsCash),
          tolerance: 0,
        });
      }
    }

    // 4. Independent PP&E Roll-Forward & Unified S5 vintage() Pool D&A === IS.daPpe (B5)
    totalChecks++;
    const actualPpe = cellNumericValue(bs.ppeNet)!;
    const expectedPpe = prevForecastBs.ppe + step.cashFlow.capex - step.incomeStatement.daPpe;
    const ppeDiff = Math.abs(actualPpe - expectedPpe);
    if (!Number.isFinite(ppeDiff) || ppeDiff > postAnchorTol) {
      violations.push({
        code: 'ppe_rollforward_mismatch',
        periodId: p.periodId,
        message: `期末 PP&E (${actualPpe}) != 上期末 PP&E (${prevForecastBs.ppe}) + CapEx - DA_ppe (${expectedPpe})`,
        observedDiff: ppeDiff,
        tolerance: postAnchorTol,
      });
    }

    if (options.modelEval) {
      totalChecks++;
      let s5TotalPoolDa = 0;
      for (const ac of accountingShard.asset_classes) {
        s5TotalPoolDa += options.modelEval.getNumberOrNull(ac.da_node_id, p.periodId) ?? 0;
      }
      const isDaPpe = cellNumericValue(is.daPpe)!;
      const s5VsIsDiff = Math.abs(s5TotalPoolDa - isDaPpe);
      if (!Number.isFinite(s5VsIsDiff) || s5VsIsDiff > 1e-5) {
        violations.push({
          code: 's5_vintage_da_mismatch',
          periodId: p.periodId,
          message: `S5 折旧池总额 (${s5TotalPoolDa}) != 利润表 PP&E 折旧 (${isDaPpe})`,
          observedDiff: s5VsIsDiff,
          tolerance: 1e-5,
        });
      }
    }

    // 5. Independent Equity Roll-Forward (APIC, Retained Earnings, NCI — zero Equity = A - L plug!)
    totalChecks++;
    const actualApic = cellNumericValue(bs.paidInCapitalAndApic)!;
    const actualRe = cellNumericValue(bs.retainedEarnings)!;
    const actualNci = cellNumericValue(bs.nonControllingInterest)!;
    const eqRollDiff = Math.max(
      Math.abs(
        actualApic -
          (prevForecastBs.apic + step.cashFlow.equityIssued + step.incomeStatement.sbcExpense),
      ),
      Math.abs(
        actualRe -
          (prevForecastBs.re +
            step.incomeStatement.netIncomeAttributableToParent -
            step.cashFlow.dividendsPaid),
      ),
      Math.abs(actualNci - (prevForecastBs.nci + step.incomeStatement.minorityInterestIncome)),
    );
    if (!Number.isFinite(eqRollDiff) || eqRollDiff > postAnchorTol) {
      violations.push({
        code: 'equity_rollforward_mismatch',
        periodId: p.periodId,
        message: `股东权益子项独立结转存在偏差 (maxDiff=${eqRollDiff})`,
        observedDiff: eqRollDiff,
        tolerance: postAnchorTol,
      });
    }

    // 6. Segment Revenues + Eliminations === Consolidated Revenue
    totalChecks++;
    const segRevSum =
      p.segments.reduce((s, seg) => s + seg.revenue, 0) + p.intersegmentRevenueElim;
    const consRev = cellNumericValue(is.revenue)!;
    const segTol = p.isStubPeriod ? Math.max(postAnchorTol, 1e-4) : postAnchorTol;
    const segDiff = Math.abs(segRevSum - consRev);
    if (!Number.isFinite(segDiff) || segDiff > segTol) {
      violations.push({
        code: 'segment_consolidation_mismatch',
        periodId: p.periodId,
        message: `分部营收之和 + 内部抵消 (${segRevSum}) != 合并总营收 (${consRev})`,
        observedDiff: segDiff,
        tolerance: segTol,
      });
    }

    // 7. Full-year FCF === GAAP OCF - CapEx
    totalChecks++;
    const fyCapex = cellNumericValue(cf.capex)!;
    const fyFcf = cellNumericValue(cf.freeCashFlow)!;
    const fcfDiff = Math.abs(fyOcf - fyCapex - fyFcf);
    if (!Number.isFinite(fcfDiff) || fcfDiff > postAnchorTol) {
      violations.push({
        code: 'fcf_identity_mismatch',
        periodId: p.periodId,
        message: `GAAP OCF (${fyOcf}) - CapEx (${fyCapex}) != FCF (${fyFcf})`,
        observedDiff: fcfDiff,
        tolerance: postAnchorTol,
      });
    }

    prevForecastBs = {
      cash: bsCash,
      ppe: actualPpe,
      apic: actualApic,
      re: actualRe,
      nci: actualNci,
    };
  }

  return {
    passed: violations.length === 0,
    totalChecks,
    violations,
  };
}
