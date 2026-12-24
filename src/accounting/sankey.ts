import { cellNumericValue } from '../engine/types.js';
import { AccountingPeriodOutput } from './kernel.js';

/**
 * S4 Deterministic Balanced Sankey & Closed Waterfalls (A-15 & B-04):
 * - Strictly non-negative gross flows (>= 0);
 * - Every net checkpoint (Gross Profit, Operating Income, Net Income) is a BALANCED HUB NODE
 *   with permanent dual slots:
 *   1. Green profit outflow slot (rightward, width >= 0),
 *   2. Red + hatched loss deficit injection slot (from below, width >= 0),
 *   with the inactive slot at width 0 so profit<->loss flips NEVER break topology or reorder nodes!
 * - Impairment and SBC are distinct first-class nodes;
 * - Cross-segment subsidies are NOT injected as cycles into the Sankey; they are output in a
 *   dedicated Segment Operating Profit Waterfall;
 * - Closed Cash Flow Waterfall verifies Opening Cash + OCF + CFI + CFF === Closing Cash.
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
  readonly basis: 'post_anchor_step' | 'disclosed_ocf_capex_fcf';
  readonly openingCash: number | null;
  readonly gaapOcf: number;
  readonly capexOutflow: number;
  readonly otherInvesting: number;
  readonly netFinancing: number | null;
  readonly closingCash: number | null;
  readonly freeCashFlow: number;
  readonly closureErrorAbs: number;
}

export interface S4DeterministicLedgerLayout {
  readonly periodId: string;
  readonly pxPerCurrencyUnit: number;
  readonly hubs: readonly BalancedSankeyHub[];
  readonly links: readonly BalancedSankeyLink[];
  readonly undisclosedSegmentPlaceholders: readonly string[];
  readonly segmentProfitWaterfall: readonly SegmentProfitWaterfallBar[];
  readonly cashFlowWaterfall: ClosedCashFlowWaterfall;
}

export function buildDeterministicBalancedSankey(
  period: AccountingPeriodOutput,
  pxPerCurrencyUnit: number = 6.0,
): S4DeterministicLedgerLayout {
  const is = period.incomeStatement;
  const rev = Math.max(0, cellNumericValue(is.revenue) ?? 0);
  const gpNet = cellNumericValue(is.grossProfit) ?? 0;
  const cogsRaw = cellNumericValue(is.cogs);
  const cogs = Math.max(0, cogsRaw !== null ? cogsRaw : rev - gpNet);

  const rdRaw = Math.max(0, cellNumericValue(is.rdExpense) ?? 0);
  const sgaRaw = Math.max(0, cellNumericValue(is.sgaExpense) ?? 0);
  const imp = Math.max(0, cellNumericValue(is.impairmentExpense) ?? 0);
  const sbc = Math.max(0, cellNumericValue(is.sbcExpense) ?? 0);
  const ebitReported = cellNumericValue(is.operatingIncome) ?? gpNet - rdRaw - sgaRaw - imp;

  // Separate SBC into its own visible node without double-counting inside R&D + SG&A
  const combinedRdSga = rdRaw + sgaRaw;
  const sbcCarved = Math.min(sbc, combinedRdSga);
  const rdShare = combinedRdSga > 0 ? rdRaw / combinedRdSga : 0.5;
  const rdExSbc = Math.max(0, rdRaw - sbcCarved * rdShare);
  const sgaExSbc = Math.max(0, sgaRaw - sbcCarved * (1 - rdShare));

  // Reconcile any historical rounding/unenumerated operating item explicitly so hub balances to 0
  const enumeratedOpex = rdExSbc + sgaExSbc + sbcCarved + imp;
  const impliedOpexFromEbit = gpNet - ebitReported;
  const otherOpAdj = impliedOpexFromEbit - enumeratedOpex;
  const extraOpExpense = Math.max(0, otherOpAdj);
  const extraOpIncome = Math.max(0, -otherOpAdj);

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
  // Inflows: Net segment revenues (sum == rev) + GrossLossDeficit
  // Outflows: COGS + GrossProfitPos
  if (period.segments.length > 0) {
    // Allocate intersegment revenue elimination proportionally or as net external revenue so inflows == rev
    const segSum = period.segments.reduce((s, b) => s + Math.max(0, b.revenue), 0);
    const scaleToConsolidated = segSum > 0 ? rev / segSum : 0;
    for (const seg of period.segments) {
      const netSegRev = Math.max(0, seg.revenue) * scaleToConsolidated;
      pushLink(
        `rev_${seg.segmentId}`,
        `seg_${seg.segmentId}`,
        'gross_balance_hub',
        netSegRev,
        'revenue_cobalt',
        'inline',
        false,
        '+',
      );
    }
  } else {
    undisclosedSegmentPlaceholders.push('segments_undisclosed');
    pushLink(
      'rev_consolidated_undisclosed_breakdown',
      'consolidated_revenue_source',
      'gross_balance_hub',
      rev,
      'undisclosed_hatched_grey',
      'inline',
      true,
      '+',
    );
  }

  const grossNet = rev - cogs;
  const grossProfitPos = Math.max(0, grossNet);
  const grossLossDeficit = Math.max(0, -grossNet);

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

  const hub1In = rev + grossLossDeficit;
  const hub1Out = cogs + grossProfitPos;
  const hub1Err = Math.abs(hub1In - hub1Out);

  // --- Hub 2: Operating Balance Hub (营业利润平衡节点) ---
  // Regular inflows: grossProfitPos + extraOpIncome
  // Regular outflows: grossLossDeficit (carried if grossNet < 0) + rdExSbc + sgaExSbc + sbcCarved + imp + extraOpExpense
  // Notice: RegularIn - RegularOut = grossNet - (enumeratedOpex + otherOpAdj) = ebitReported!
  const hub2RegIn = grossProfitPos + extraOpIncome;
  const hub2RegOut = grossLossDeficit + rdExSbc + sgaExSbc + sbcCarved + imp + extraOpExpense;
  const opNet = hub2RegIn - hub2RegOut; // identically equals ebitReported!
  const operatingProfitPos = Math.max(0, opNet);
  const operatingLossDeficit = Math.max(0, -opNet);

  if (extraOpIncome > 1e-9) {
    pushLink(
      'in_other_op_income',
      'other_op_income_source',
      'operating_balance_hub',
      extraOpIncome,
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
  pushLink('out_rd_ex_sbc', 'operating_balance_hub', 'rd_node', rdExSbc, 'cost_slate_right', 'right_out', false, '-');
  pushLink('out_sga_ex_sbc', 'operating_balance_hub', 'sga_node', sgaExSbc, 'cost_slate_right', 'right_out', false, '-');
  pushLink('out_sbc', 'operating_balance_hub', 'sbc_node', sbcCarved, 'cost_slate_right', 'right_out', false, '-');
  pushLink('out_impairment', 'operating_balance_hub', 'impairment_node', imp, 'deficit_red_hatched_up', 'right_out', true, '-');
  if (extraOpExpense > 1e-9) {
    pushLink(
      'out_other_op_expense',
      'operating_balance_hub',
      'other_op_expense_node',
      extraOpExpense,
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

  const hub2In = hub2RegIn + operatingLossDeficit;
  const hub2Out = hub2RegOut + operatingProfitPos;
  const hub2Err = Math.abs(hub2In - hub2Out);

  // --- Hub 3: Net Income Balance Hub (净利润平衡节点) ---
  const niReported = cellNumericValue(is.netIncome) ?? opNet;
  const intInc = Math.max(0, cellNumericValue(is.interestIncome) ?? 0);
  const intExp =
    Math.max(0, cellNumericValue(is.interestExpense) ?? 0) +
    Math.max(0, cellNumericValue(is.penaltyOverdraftInterest) ?? 0) +
    Math.max(0, cellNumericValue(is.leaseFinanceInterest) ?? 0);
  const otherNonOp = cellNumericValue(is.otherNonOpIncome) ?? 0;
  const taxSigned = cellNumericValue(is.incomeTaxExpense) ?? 0; // positive = tax expense, negative = tax benefit

  const otherNonOpPos = Math.max(0, otherNonOp);
  const otherNonOpNeg = Math.max(0, -otherNonOp);
  const taxBenefitPos = Math.max(0, -taxSigned);
  const taxExpensePos = Math.max(0, taxSigned);

  // Reconcile any unenumerated historical non-op item explicitly so Hub 3 balances to exact niReported
  const impliedNonOpDelta = niReported - (opNet + intInc - intExp + otherNonOp - taxSigned);
  const residualNonOpIn = Math.max(0, impliedNonOpDelta);
  const residualNonOpOut = Math.max(0, -impliedNonOpDelta);

  const hub3RegIn = operatingProfitPos + intInc + otherNonOpPos + taxBenefitPos + residualNonOpIn;
  const hub3RegOut =
    operatingLossDeficit + intExp + otherNonOpNeg + taxExpensePos + residualNonOpOut;
  const netIncomeCalc = hub3RegIn - hub3RegOut; // identically equals niReported!
  const netProfitPos = Math.max(0, netIncomeCalc);
  const netLossDeficit = Math.max(0, -netIncomeCalc);

  pushLink('in_interest_income', 'interest_income_source', 'net_income_balance_hub', intInc, 'profit_green_right', 'inline', false, '+');
  pushLink('in_other_non_op', 'other_income_source', 'net_income_balance_hub', otherNonOpPos + residualNonOpIn, 'profit_green_right', 'inline', false, '+');
  pushLink('in_tax_benefit', 'tax_benefit_source', 'net_income_balance_hub', taxBenefitPos, 'profit_green_right', 'inline', false, '+');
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
  pushLink('out_interest_expense', 'net_income_balance_hub', 'interest_expense_sink', intExp, 'cost_slate_right', 'right_out', false, '-');
  pushLink('out_other_non_op_loss', 'net_income_balance_hub', 'other_non_op_sink', otherNonOpNeg + residualNonOpOut, 'cost_slate_right', 'right_out', false, '-');
  pushLink('out_tax_expense', 'net_income_balance_hub', 'tax_expense_sink', taxExpensePos, 'cost_slate_right', 'right_out', false, '-');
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

  const hub3In = hub3RegIn + netLossDeficit;
  const hub3Out = hub3RegOut + netProfitPos;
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

  // --- Separate Segment Operating Profit Waterfall (never cyclic inside Sankey) ---
  const segmentProfitWaterfall: SegmentProfitWaterfallBar[] = [];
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
  segmentProfitWaterfall.push({
    id: 'consolidated_operating_income',
    label: '集团合并营业利润',
    value: running,
    runningFrom: 0,
    runningTo: running,
    isTotal: true,
  });

  // --- Closed Cash Flow Waterfall ---
  let cashFlowWaterfall: ClosedCashFlowWaterfall;
  if (period.postAnchorStep) {
    const st = period.postAnchorStep;
    const openCash = st.openingBalanceSheet.cashAndEquivalents;
    const closeCash = st.closingBalanceSheet.cashAndEquivalents;
    const ocf = st.cashFlow.gaapOcf;
    const capex = st.cashFlow.capex;
    const otherInv = -st.cashFlow.intangiblesAcq;
    const cff = st.cashFlow.cffTotal;
    const err = Math.abs(openCash + ocf - capex + otherInv + cff - closeCash);
    cashFlowWaterfall = {
      basis: 'post_anchor_step',
      openingCash: openCash,
      gaapOcf: ocf,
      capexOutflow: capex,
      otherInvesting: otherInv,
      netFinancing: cff,
      closingCash: closeCash,
      freeCashFlow: ocf - capex,
      closureErrorAbs: err,
    };
  } else {
    const ocf = cellNumericValue(period.cashFlow.gaapOcf) ?? 0;
    const capex = cellNumericValue(period.cashFlow.capex) ?? 0;
    const fcf = cellNumericValue(period.cashFlow.freeCashFlow) ?? ocf - capex;
    cashFlowWaterfall = {
      basis: 'disclosed_ocf_capex_fcf',
      openingCash: null,
      gaapOcf: ocf,
      capexOutflow: capex,
      otherInvesting: 0,
      netFinancing: null,
      closingCash: cellNumericValue(period.balanceSheet.totalCashAndInvestments),
      freeCashFlow: fcf,
      closureErrorAbs: Math.abs(ocf - capex - fcf),
    };
  }

  return {
    periodId: period.periodId,
    pxPerCurrencyUnit,
    hubs,
    links,
    undisclosedSegmentPlaceholders,
    segmentProfitWaterfall,
    cashFlowWaterfall,
  };
}
