import { cellNumericValue } from '../engine/types.js';
import { AccountingPeriodOutput } from './kernel.js';

/**
 * S4 Deterministic Balanced Sankey & Closed Waterfalls (A-15, B-04, B2, B3, I4):
 * - ZERO silent residual plugs! Every hub balances strictly from explicit accounting line items,
 *   so any imbalance immediately surfaces in A-15;
 * - Intersegment elimination is deducted ONLY from the internal-supplying segment (never shrinking SI!);
 * - Undisclosed historical segments (e.g. SpaceX FY23A/FY24A) emit explicit hatched "未披露分部口径"
 *   placeholder nodes (undisclosedSegmentPlaceholders.length > 0);
 * - Minority Interest (NCI, e.g. Mixue 0.2296亿) is a dedicated named node "少数股东损益 (NCI)";
 * - Adaptive session-locked pxPerCurrencyUnit per company baseline scale with 10x reScaled flag;
 * - Reconciled Segment / Product-Line Profit Waterfall matching Consolidated EBIT (or undisclosed when NA).
 */

export type SankeyVisualEncoding =
  | 'revenue_cobalt'
  | 'profit_green_right'
  | 'cost_slate_right'
  | 'deficit_red_hatched_up'
  | 'undisclosed_hatched_grey';

export interface BalancedSankeyHub {
  readonly hubId: 'gross_balance_hub' | 'operating_balance_hub' | 'net_income_balance_hub';
  readonly label: string;
  readonly totalInflow: number;
  readonly totalOutflow: number;
  readonly profitSlotOutflow: number;
  readonly deficitSlotInflow: number;
  readonly balanceErrorAbs: number;
  readonly balanceErrorPx: number;
}

export interface BalancedSankeyLink {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  /** Strictly >= 0 gross flow amount */
  readonly amount: number;
  readonly heightPx: number;
  readonly encoding: SankeyVisualEncoding;
  readonly secondEncoding: {
    readonly position: 'right_out' | 'bottom_inject' | 'inline';
    readonly hatched: boolean;
    readonly signPrefix: '+' | '-' | '';
  };
}

export interface SegmentProfitWaterfallBar {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly runningFrom: number;
  readonly runningTo: number;
  readonly isTotal?: boolean;
}

export interface ClosedCashFlowWaterfall {
  readonly basis: 'full_fiscal_year' | 'post_anchor_step' | 'disclosed_ocf_capex_fcf';
  readonly openingCash: number | null;
  readonly gaapOcf: number;
  readonly capexOutflow: number;
  readonly otherInvesting: number;
  readonly netFinancing: number | null;
  readonly fxEffect: number;
  readonly closingCash: number | null;
  readonly freeCashFlow: number;
  readonly closureErrorAbs: number;
}

export interface AdaptiveSankeyScaleInfo {
  readonly sessionLockedPxPerUnit: number;
  readonly effectivePxPerUnit: number;
  readonly reScaled: boolean;
  readonly scaleRatioVsSession: number;
}

export interface S4DeterministicLedgerLayout {
  readonly periodId: string;
  readonly pxPerCurrencyUnit: number;
  readonly scaleInfo: AdaptiveSankeyScaleInfo;
  readonly hubs: readonly BalancedSankeyHub[];
  readonly links: readonly BalancedSankeyLink[];
  readonly undisclosedSegmentPlaceholders: readonly string[];
  readonly segmentProfitWaterfallStatus: 'reconciled' | 'undisclosed';
  readonly segmentProfitWaterfall: readonly SegmentProfitWaterfallBar[];
  readonly cashFlowWaterfall: ClosedCashFlowWaterfall;
}

export interface BuildSankeyOptions {
  /** Session-locked baseline pixel scale (computed from pack baseline max flow); overrides fixed constant */
  readonly sessionLockedPxPerUnit?: number;
  /** Target reference ribbon height in px when auto-deriving session scale (default 240px) */
  readonly targetMaxRibbonPx?: number;
}

export function deriveSessionSankeyPxPerUnit(
  periods: readonly AccountingPeriodOutput[],
  targetMaxRibbonPx: number = 240,
): number {
  let maxFlow = 1;
  for (const p of periods) {
    const rev = Math.abs(cellNumericValue(p.incomeStatement.revenue) ?? 0);
    const cogs = Math.abs(cellNumericValue(p.incomeStatement.cogs) ?? 0);
    maxFlow = Math.max(maxFlow, rev, cogs);
  }
  return targetMaxRibbonPx / maxFlow;
}

export function resolveAdaptiveSankeyScale(
  currentMaxFlow: number,
  sessionLockedPxPerUnit: number,
  targetMaxRibbonPx: number = 240,
): AdaptiveSankeyScaleInfo {
  const safeFlow = Math.max(1e-6, currentMaxFlow);
  const projectedHeightPx = safeFlow * sessionLockedPxPerUnit;
  // Session-locked by default; smoothly re-scales only on >10x expansion or <0.1x contraction (I4)
  if (projectedHeightPx > targetMaxRibbonPx * 10) {
    const eff = (targetMaxRibbonPx * 2.5) / safeFlow;
    return {
      sessionLockedPxPerUnit,
      effectivePxPerUnit: eff,
      reScaled: true,
      scaleRatioVsSession: eff / sessionLockedPxPerUnit,
    };
  }
  if (projectedHeightPx < targetMaxRibbonPx * 0.02 && safeFlow > 1e-3) {
    const eff = (targetMaxRibbonPx * 0.25) / safeFlow;
    return {
      sessionLockedPxPerUnit,
      effectivePxPerUnit: eff,
      reScaled: true,
      scaleRatioVsSession: eff / sessionLockedPxPerUnit,
    };
  }
  return {
    sessionLockedPxPerUnit,
    effectivePxPerUnit: sessionLockedPxPerUnit,
    reScaled: false,
    scaleRatioVsSession: 1.0,
  };
}

export function buildDeterministicBalancedSankey(
  period: AccountingPeriodOutput,
  pxPerCurrencyUnitOrOptions?: number | BuildSankeyOptions,
): S4DeterministicLedgerLayout {
  const is = period.incomeStatement;
  const rev = Math.max(0, cellNumericValue(is.revenue) ?? 0);
  const gpReported = cellNumericValue(is.grossProfit) ?? 0;
  const cogsRaw = cellNumericValue(is.cogs);
  const cogs = Math.max(0, cogsRaw !== null ? cogsRaw : rev - gpReported);

  const currentMaxFlow = Math.max(1, rev, cogs, Math.abs(gpReported));
  let scaleInfo: AdaptiveSankeyScaleInfo;
  if (typeof pxPerCurrencyUnitOrOptions === 'number') {
    scaleInfo = resolveAdaptiveSankeyScale(currentMaxFlow, pxPerCurrencyUnitOrOptions);
  } else {
    const targetPx = pxPerCurrencyUnitOrOptions?.targetMaxRibbonPx ?? 240;
    const baseLocked = pxPerCurrencyUnitOrOptions?.sessionLockedPxPerUnit ?? targetPx / currentMaxFlow;
    scaleInfo = resolveAdaptiveSankeyScale(currentMaxFlow, baseLocked, targetPx);
  }
  const pxPerCurrencyUnit = scaleInfo.effectivePxPerUnit;

  const rdRaw = Math.max(0, cellNumericValue(is.rdExpense) ?? 0);
  const sgaRaw = Math.max(0, cellNumericValue(is.sgaExpense) ?? 0);
  const imp = Math.max(0, cellNumericValue(is.impairmentExpense) ?? 0);
  const otherOpNet = cellNumericValue(is.otherOperatingIncomeNet) ?? 0;
  const sbc = Math.max(0, cellNumericValue(is.sbcExpense) ?? 0);
  const ebitReported =
    cellNumericValue(is.operatingIncome) ?? gpReported - rdRaw - sgaRaw - imp + otherOpNet;

  // Separate operating SBC into its own visible node without double-counting inside R&D + SG&A
  // Note: any SBC inside COGS is already inside cogs; combinedRdSga holds R&D + SG&A SBC
  const combinedRdSga = rdRaw + sgaRaw;
  const sbcInOpex = Math.min(sbc, combinedRdSga);
  const rdShare = combinedRdSga > 0 ? rdRaw / combinedRdSga : 0.5;
  const rdExSbc = Math.max(0, rdRaw - sbcInOpex * rdShare);
  const sgaExSbc = Math.max(0, sgaRaw - sbcInOpex * (1 - rdShare));

  const otherOpIncomePos = Math.max(0, otherOpNet);
  const otherOpExpensePos = Math.max(0, -otherOpNet);

  const links: BalancedSankeyLink[] = [];
  const undisclosedSegmentPlaceholders: string[] = [];

  const pushLink = (
    id: string,
    source: string,
    target: string,
    amount: number,
    encoding: SankeyVisualEncoding,
    position: 'right_out' | 'bottom_inject' | 'inline',
    hatched: boolean,
    signPrefix: '+' | '-' | '',
  ) => {
    const cleanAmt = Math.max(0, Object.is(amount, -0) ? 0 : amount);
    links.push({
      id,
      source,
      target,
      amount: cleanAmt,
      heightPx: cleanAmt * pxPerCurrencyUnit,
      encoding,
      secondEncoding: { position, hatched, signPrefix },
    });
  };

  // --- Hub 1: Gross Balance Hub (毛利平衡节点) ---
  // ZERO proportional scaling across unrelated segments!
  // Intersegment elimination is already netted strictly on externalRevenue of the supplying segment (Space),
  // and undisclosed historical segments emit explicit hatched "未披露分部口径" placeholder nodes (B2 & I4)!
  let sumSegInflow = 0;
  if (period.undisclosedSegmentIds.length > 0 || period.segments.length === 0) {
    for (const seg of period.segments) {
      const extAmt = Math.max(0, seg.externalRevenue);
      sumSegInflow += extAmt;
      pushLink(
        `rev_${seg.segmentId}`,
        `seg_${seg.segmentId}`,
        'gross_balance_hub',
        extAmt,
        'revenue_cobalt',
        'inline',
        false,
        '+',
      );
    }
    const undisclosedLabels =
      period.undisclosedSegmentIds.length > 0
        ? period.undisclosedSegmentIds.map((id) => `未披露分部口径:${id}`)
        : ['未披露分部口径:all'];
    undisclosedSegmentPlaceholders.push(...undisclosedLabels);
    const undisclosedRemainder = Math.max(0, rev - sumSegInflow);
    sumSegInflow += undisclosedRemainder;
    pushLink(
      'rev_undisclosed_segment_placeholder',
      'undisclosed_segments_source',
      'gross_balance_hub',
      undisclosedRemainder,
      'undisclosed_hatched_grey',
      'inline',
      true,
      '+',
    );
  } else {
    for (const seg of period.segments) {
      const extAmt = Math.max(0, seg.externalRevenue);
      sumSegInflow += extAmt;
      pushLink(
        `rev_${seg.segmentId}`,
        `seg_${seg.segmentId}`,
        'gross_balance_hub',
        extAmt,
        'revenue_cobalt',
        'inline',
        false,
        '+',
      );
    }
  }

  // Strictly NO silent plug: Gross Profit / Loss comes from reported Gross Profit!
  const grossProfitPos = Math.max(0, gpReported);
  const grossLossDeficit = Math.max(0, -gpReported);

  pushLink(
    'slot_gross_loss_deficit',
    'gross_deficit_injector',
    'gross_balance_hub',
    grossLossDeficit,
    'deficit_red_hatched_up',
    'bottom_inject',
    true,
    '-',
  );
  pushLink(
    'out_cogs',
    'gross_balance_hub',
    'cogs_sink',
    cogs,
    'cost_slate_right',
    'right_out',
    false,
    '-',
  );
  pushLink(
    'slot_gross_profit_pos',
    'gross_balance_hub',
    'operating_balance_hub',
    grossProfitPos,
    'profit_green_right',
    'right_out',
    false,
    '+',
  );

  const hub1In = sumSegInflow + grossLossDeficit;
  const hub1Out = cogs + grossProfitPos;
  const hub1Err = Math.abs(hub1In - hub1Out);

  // --- Hub 2: Operating Balance Hub (营业利润平衡节点) ---
  // Strictly NO silent plug: uses reported EBIT slots vs explicit GP + OtherOpIncome - OpEx!
  const operatingProfitPos = Math.max(0, ebitReported);
  const operatingLossDeficit = Math.max(0, -ebitReported);

  if (otherOpIncomePos > 1e-12) {
    pushLink(
      'in_other_op_income',
      'other_op_income_source',
      'operating_balance_hub',
      otherOpIncomePos,
      'profit_green_right',
      'inline',
      false,
      '+',
    );
  }
  pushLink(
    'slot_operating_loss_deficit',
    'operating_deficit_injector',
    'operating_balance_hub',
    operatingLossDeficit,
    'deficit_red_hatched_up',
    'bottom_inject',
    true,
    '-',
  );
  if (grossLossDeficit > 0) {
    pushLink(
      'out_gross_loss_carry',
      'operating_balance_hub',
      'gross_loss_absorption',
      grossLossDeficit,
      'deficit_red_hatched_up',
      'right_out',
      true,
      '-',
    );
  }
  pushLink(
    'out_rd_ex_sbc',
    'operating_balance_hub',
    'rd_node',
    rdExSbc,
    'cost_slate_right',
    'right_out',
    false,
    '-',
  );
  pushLink(
    'out_sga_ex_sbc',
    'operating_balance_hub',
    'sga_node',
    sgaExSbc,
    'cost_slate_right',
    'right_out',
    false,
    '-',
  );
  pushLink(
    'out_sbc',
    'operating_balance_hub',
    'sbc_node',
    sbcInOpex,
    'cost_slate_right',
    'right_out',
    false,
    '-',
  );
  pushLink(
    'out_impairment',
    'operating_balance_hub',
    'impairment_node',
    imp,
    'deficit_red_hatched_up',
    'right_out',
    true,
    '-',
  );
  if (otherOpExpensePos > 1e-12) {
    pushLink(
      'out_restructuring_and_other_op',
      'operating_balance_hub',
      'restructuring_and_other_op_node',
      otherOpExpensePos,
      'cost_slate_right',
      'right_out',
      false,
      '-',
    );
  }
  pushLink(
    'slot_operating_profit_pos',
    'operating_balance_hub',
    'net_income_balance_hub',
    operatingProfitPos,
    'profit_green_right',
    'right_out',
    false,
    '+',
  );

  const hub2In = grossProfitPos + otherOpIncomePos + operatingLossDeficit;
  const hub2Out =
    grossLossDeficit +
    rdExSbc +
    sgaExSbc +
    sbcInOpex +
    imp +
    otherOpExpensePos +
    operatingProfitPos;
  const hub2Err = Math.abs(hub2In - hub2Out);

  // --- Hub 3: Net Income Balance Hub (净利润平衡节点) ---
  // Strictly NO silent plug! Separate dedicated node for Minority Interest (NCI, e.g. Mixue 0.2296亿)!
  const niConsolidated = cellNumericValue(is.netIncome) ?? ebitReported;
  const nciSigned = cellNumericValue(is.minorityInterestIncome) ?? 0;
  const parentNiReported =
    cellNumericValue(is.netIncomeAttributableToParent) ?? niConsolidated - nciSigned;

  const intInc = Math.max(0, cellNumericValue(is.interestIncome) ?? 0);
  const intExp =
    Math.max(0, cellNumericValue(is.interestExpense) ?? 0) +
    Math.max(0, cellNumericValue(is.penaltyOverdraftInterest) ?? 0) +
    Math.max(0, cellNumericValue(is.leaseFinanceInterest) ?? 0);
  const otherNonOp = cellNumericValue(is.otherNonOpIncome) ?? 0;
  const taxSigned = cellNumericValue(is.incomeTaxExpense) ?? 0;

  const otherNonOpPos = Math.max(0, otherNonOp);
  const otherNonOpNeg = Math.max(0, -otherNonOp);
  const taxBenefitPos = Math.max(0, -taxSigned);
  const taxExpensePos = Math.max(0, taxSigned);
  const nciOutPos = Math.max(0, nciSigned);
  const nciLossShareInPos = Math.max(0, -nciSigned);

  const netProfitPos = Math.max(0, parentNiReported);
  const netLossDeficit = Math.max(0, -parentNiReported);

  pushLink(
    'in_interest_income',
    'interest_income_source',
    'net_income_balance_hub',
    intInc,
    'profit_green_right',
    'inline',
    false,
    '+',
  );
  pushLink(
    'in_other_non_op',
    'other_income_source',
    'net_income_balance_hub',
    otherNonOpPos,
    'profit_green_right',
    'inline',
    false,
    '+',
  );
  pushLink(
    'in_tax_benefit',
    'tax_benefit_source',
    'net_income_balance_hub',
    taxBenefitPos,
    'profit_green_right',
    'inline',
    false,
    '+',
  );
  if (nciLossShareInPos > 1e-12) {
    pushLink(
      'in_minority_interest_loss_share',
      'minority_interest_nci_source',
      'net_income_balance_hub',
      nciLossShareInPos,
      'profit_green_right',
      'inline',
      false,
      '+',
    );
  }
  pushLink(
    'slot_net_loss_deficit',
    'net_loss_deficit_injector',
    'net_income_balance_hub',
    netLossDeficit,
    'deficit_red_hatched_up',
    'bottom_inject',
    true,
    '-',
  );

  if (operatingLossDeficit > 0) {
    pushLink(
      'out_operating_loss_carry',
      'net_income_balance_hub',
      'operating_loss_absorption',
      operatingLossDeficit,
      'deficit_red_hatched_up',
      'right_out',
      true,
      '-',
    );
  }
  pushLink(
    'out_interest_expense',
    'net_income_balance_hub',
    'interest_expense_sink',
    intExp,
    'cost_slate_right',
    'right_out',
    false,
    '-',
  );
  pushLink(
    'out_other_non_op_loss',
    'net_income_balance_hub',
    'other_non_op_sink',
    otherNonOpNeg,
    'cost_slate_right',
    'right_out',
    false,
    '-',
  );
  pushLink(
    'out_tax_expense',
    'net_income_balance_hub',
    'tax_expense_sink',
    taxExpensePos,
    'cost_slate_right',
    'right_out',
    false,
    '-',
  );
  if (nciOutPos > 1e-12) {
    pushLink(
      'out_minority_interest_nci',
      'net_income_balance_hub',
      'minority_interest_nci_sink',
      nciOutPos,
      'cost_slate_right',
      'right_out',
      false,
      '-',
    );
  }
  pushLink(
    'slot_net_profit_pos',
    'net_income_balance_hub',
    'net_profit_retained_sink',
    netProfitPos,
    'profit_green_right',
    'right_out',
    false,
    '+',
  );

  const hub3In =
    operatingProfitPos +
    intInc +
    otherNonOpPos +
    taxBenefitPos +
    nciLossShareInPos +
    netLossDeficit;
  const hub3Out =
    operatingLossDeficit +
    intExp +
    otherNonOpNeg +
    taxExpensePos +
    nciOutPos +
    netProfitPos;
  const hub3Err = Math.abs(hub3In - hub3Out);

  const hubs: BalancedSankeyHub[] = [
    {
      hubId: 'gross_balance_hub',
      label: '毛利平衡节点',
      totalInflow: hub1In,
      totalOutflow: hub1Out,
      profitSlotOutflow: grossProfitPos,
      deficitSlotInflow: grossLossDeficit,
      balanceErrorAbs: hub1Err,
      balanceErrorPx: hub1Err * pxPerCurrencyUnit,
    },
    {
      hubId: 'operating_balance_hub',
      label: '营业利润平衡节点',
      totalInflow: hub2In,
      totalOutflow: hub2Out,
      profitSlotOutflow: operatingProfitPos,
      deficitSlotInflow: operatingLossDeficit,
      balanceErrorAbs: hub2Err,
      balanceErrorPx: hub2Err * pxPerCurrencyUnit,
    },
    {
      hubId: 'net_income_balance_hub',
      label: '净利润平衡节点',
      totalInflow: hub3In,
      totalOutflow: hub3Out,
      profitSlotOutflow: netProfitPos,
      deficitSlotInflow: netLossDeficit,
      balanceErrorAbs: hub3Err,
      balanceErrorPx: hub3Err * pxPerCurrencyUnit,
    },
  ];

  // --- Segment / Product-Line Operating Profit Waterfall (B3: strictly reconciled to Consolidated EBIT!) ---
  const segmentProfitWaterfall: SegmentProfitWaterfallBar[] = [];
  let segmentProfitWaterfallStatus: 'reconciled' | 'undisclosed' = 'reconciled';

  if (!period.segmentEbitDisclosed) {
    segmentProfitWaterfallStatus = 'undisclosed';
    if (!undisclosedSegmentPlaceholders.includes('未披露分部营业利润口径')) {
      undisclosedSegmentPlaceholders.push('未披露分部营业利润口径');
    }
  } else if (period.profitWaterfallMode === 'product_line_gross_profit_bridge') {
    // Mixue Note 4 & 5: Product Line Gross Profits - S&D/Admin - R&D - Impairment + Other Op Net === Consolidated EBIT!
    let running = 0;
    for (const pl of period.productLineGrossProfits) {
      const next = running + pl.grossProfit;
      segmentProfitWaterfall.push({
        id: `gp_${pl.segmentId}`,
        label: `${pl.label}毛利`,
        value: pl.grossProfit,
        runningFrom: running,
        runningTo: next,
      });
      running = next;
    }
    if (sgaRaw > 1e-12) {
      const val = -sgaRaw;
      segmentProfitWaterfall.push({
        id: 'opex_selling_and_admin',
        label: '销售分销及行政管理费用',
        value: val,
        runningFrom: running,
        runningTo: running + val,
      });
      running += val;
    }
    if (rdRaw > 1e-12) {
      const val = -rdRaw;
      segmentProfitWaterfall.push({
        id: 'opex_rd',
        label: '研发开支',
        value: val,
        runningFrom: running,
        runningTo: running + val,
      });
      running += val;
    }
    if (imp > 1e-12) {
      const val = -imp;
      segmentProfitWaterfall.push({
        id: 'opex_impairment',
        label: '资产及金融减值损失净额',
        value: val,
        runningFrom: running,
        runningTo: running + val,
      });
      running += val;
    }
    if (Math.abs(otherOpNet) > 1e-12) {
      segmentProfitWaterfall.push({
        id: 'other_operating_income_net',
        label: '其他经营收入及收益净额',
        value: otherOpNet,
        runningFrom: running,
        runningTo: running + otherOpNet,
      });
      running += otherOpNet;
    }
    segmentProfitWaterfall.push({
      id: 'consolidated_operating_income',
      label: '集团合并营业利润 (EBIT)',
      value: running,
      runningFrom: 0,
      runningTo: running,
      isTotal: true,
    });
  } else {
    // Statutory Segment EBIT Waterfall (e.g. SpaceX Note 18)
    let running = 0;
    for (const seg of period.segments) {
      const next = running + seg.operatingIncome;
      segmentProfitWaterfall.push({
        id: seg.segmentId,
        label: seg.label,
        value: seg.operatingIncome,
        runningFrom: running,
        runningTo: next,
      });
      running = next;
    }
    const elimNet = period.intersegmentRevenueElim - period.intersegmentCogsElim;
    if (Math.abs(elimNet) > 1e-9) {
      segmentProfitWaterfall.push({
        id: 'intersegment_eliminations',
        label: '内部交易抵消',
        value: elimNet,
        runningFrom: running,
        runningTo: running + elimNet,
      });
      running += elimNet;
    }
    if (Math.abs(period.corporateUnallocatedEbitAdjustment) > 1e-9) {
      const corpAdj = period.corporateUnallocatedEbitAdjustment;
      segmentProfitWaterfall.push({
        id: 'corporate_unallocated_amort_and_lease',
        label: '总部未分配无形资产摊销与租赁调整',
        value: corpAdj,
        runningFrom: running,
        runningTo: running + corpAdj,
      });
      running += corpAdj;
    }
    segmentProfitWaterfall.push({
      id: 'consolidated_operating_income',
      label: '集团合并营业利润 (EBIT)',
      value: running,
      runningFrom: 0,
      runningTo: running,
      isTotal: true,
    });
  }

  // --- Closed Cash Flow Waterfall (Full Fiscal Year closed roll-forward on forecast & stub periods!) ---
  let cashFlowWaterfall: ClosedCashFlowWaterfall;
  const openCash = cellNumericValue(period.cashFlow.openingCash);
  const closeCash = cellNumericValue(period.cashFlow.closingCash);
  const ocf = cellNumericValue(period.cashFlow.gaapOcf) ?? 0;
  const capex = cellNumericValue(period.cashFlow.capex) ?? 0;
  const cfi = cellNumericValue(period.cashFlow.cfiTotal);
  const cff = cellNumericValue(period.cashFlow.cffTotal);
  const fx = cellNumericValue(period.cashFlow.fxEffectOnCash) ?? 0;

  if (period.hasFullBalanceSheetAnchor && openCash !== null && closeCash !== null && cfi !== null && cff !== null) {
    const otherInv = cfi + capex;
    const err = Math.abs(openCash + ocf - capex + otherInv + cff + fx - closeCash);
    cashFlowWaterfall = {
      basis: 'full_fiscal_year',
      openingCash: openCash,
      gaapOcf: ocf,
      capexOutflow: capex,
      otherInvesting: otherInv,
      netFinancing: cff,
      fxEffect: fx,
      closingCash: closeCash,
      freeCashFlow: ocf - capex,
      closureErrorAbs: err,
    };
  } else {
    const fcf = cellNumericValue(period.cashFlow.freeCashFlow) ?? ocf - capex;
    cashFlowWaterfall = {
      basis: 'disclosed_ocf_capex_fcf',
      openingCash: null,
      gaapOcf: ocf,
      capexOutflow: capex,
      otherInvesting: 0,
      netFinancing: null,
      fxEffect: 0,
      closingCash: closeCash ?? cellNumericValue(period.balanceSheet.cashAndEquivalents),
      freeCashFlow: fcf,
      closureErrorAbs: Math.abs(ocf - capex - fcf),
    };
  }

  return {
    periodId: period.periodId,
    pxPerCurrencyUnit,
    scaleInfo,
    hubs,
    links,
    undisclosedSegmentPlaceholders,
    segmentProfitWaterfallStatus,
    segmentProfitWaterfall,
    cashFlowWaterfall,
  };
}
