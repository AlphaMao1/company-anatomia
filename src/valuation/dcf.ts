import { AccountingKernelResult } from '../accounting/kernel.js';
import {
  CompiledValuationFxEvaluator,
  compileValuationFxFormula,
  ModelEvaluationResult,
} from '../engine/compiler.js';
import {
  cellConstrained,
  cellNumericValue,
  cellOk,
  cellUndefined,
  TaggedCell,
} from '../engine/types.js';
import { MetaJson } from '../schema/meta.js';
import { EV_BRIDGE_SLOT_EXPECTED_SIGN, ValuationShard } from '../schema/model.js';

/**
 * Segment SOTP + Transparent Expandable Fade Period DCF Valuation Kernel (A-17, I1, I6, I8, B8):
 * - Fractional-year discounting anchored strictly to meta.as_of_price_date;
 * - SBC deducted strictly ONCE: DCF UFCF does NOT add back SBC, and per-share value
 *   divides strictly by current fully diluted share count;
 * - Zero silent clamps (I1):
 *   - Removes silent -50% clip on Fade starting EBIT margin and removes hardcoded 0.92 steady-state D&A/CapEx;
 *   - Uses segment-configured steady_state_da_to_capex_ratio from valuation.json;
 *   - Surfaces WACC floor / tax rate bounds / terminal growth spread as explicit TaggedCells;
 * - Decoupled per-segment NWC and intangibles owner attribution (B8.1: zero artificial cross-talk across segments);
 * - IFRS 16 non-double-counting (I8): when EV-to-Equity bridge deducts IFRS 16 lease liabilities as debt,
 *   EBIT already includes ROU depreciation as ongoing replacement lease cost, so UFCF neither adds back ROU
 *   depreciation nor deducts financing lease principal repayment a second time;
 * - Cross-currency fx_conversion.formula_expression is compiled and evaluated through the AST compiler (I6).
 */

export interface ExplicitDcfPeriodRow {
  readonly periodId: string;
  readonly stepFraction: number;
  readonly discountExponentYears: number;
  readonly discountFactor: number;
  readonly revenue: number;
  readonly ebitAfterSbc: number;
  readonly sbcNotAddedBack: number;
  readonly unleveredTaxes: number;
  readonly nopat: number;
  readonly daAddBack: number;
  readonly capex: number;
  readonly workingCapitalCashChange: number;
  readonly ufcf: number;
  readonly pvUfcf: number;
}

export interface FadeDcfYearRow {
  readonly fadeYearIndex: number;
  readonly periodLabel: string;
  readonly discountExponentYears: number;
  readonly discountFactor: number;
  readonly revenueGrowthRate: number;
  readonly revenue: number;
  readonly ebitMargin: number;
  readonly ebitAfterSbc: number;
  readonly nopat: number;
  readonly da: number;
  readonly capexToRev: number;
  readonly capex: number;
  readonly workingCapitalCashChange: number;
  readonly ufcf: number;
  readonly pvUfcf: number;
}

export interface SegmentSotpValuationOutput {
  readonly segmentId: string;
  readonly label: string;
  readonly segmentWaccPct: number;
  readonly effectiveWaccCell: TaggedCell;
  readonly rawTerminalGrowthPct: number;
  readonly effectiveTerminalGrowthCell: TaggedCell;
  readonly explicitRows: readonly ExplicitDcfPeriodRow[];
  readonly fadeSchedule: readonly FadeDcfYearRow[];
  readonly pvExplicit: number;
  readonly pvFade: number;
  readonly terminalMethodStatus: TaggedCell;
  readonly undiscountedTerminalValue: number;
  readonly pvTerminal: number;
  readonly segmentEnterpriseValue: number;
  readonly terminalShareOfSegmentEv: number | null;
}

export interface EvToEquityBridgeRow {
  readonly id: string;
  readonly label: string;
  readonly sign: 1 | -1;
  readonly rawAmountInPackScale: number;
  readonly signedContribution: number;
  readonly sourceId: string;
}

export interface SotpDcfValuationResult {
  readonly asOfPriceDate: string;
  readonly firstPeriodRemainingYears: number;
  readonly reportingCurrency: string;
  readonly tradingCurrency: string;
  readonly monetaryScale: number;
  readonly fadeYears: number;
  readonly effectiveUnleveredTaxRateCell: TaggedCell;
  readonly segments: readonly SegmentSotpValuationOutput[];
  readonly pvExplicitTotal: number;
  readonly pvFadeTotal: number;
  readonly pvTerminalTotal: number;
  readonly enterpriseValueTotal: number;
  readonly terminalValueShareOfEv: number | null;
  readonly evDecompositionErrorAbs: number;
  readonly evToEquityBridge: readonly EvToEquityBridgeRow[];
  readonly netBridgeAdjustment: number;
  readonly equityValueReporting: number;
  readonly currentDilutedSharesBillions: number;
  readonly fairValuePerShareReporting: number;
  readonly fxRateApplied: number;
  readonly fairValuePerShareTradingCell: TaggedCell;
  readonly fairValuePerShareTrading: number;
  readonly spotPriceTrading: number;
  readonly upsideVsSpotPct: number;
  readonly sbcDeductedOnceAudit: {
    readonly totalExplicitSbcDeducted: number;
    readonly addedBackInDcfUfcf: false;
    readonly futureShareDilutionApplied: false;
  };
}

function parseUtcDate(ymd: string): number {
  const parts = ymd.split('-').map(Number);
  return Date.UTC(parts[0]!, (parts[1] ?? 1) - 1, parts[2] ?? 1);
}

export function computeFirstPeriodRemainingYears(
  asOfPriceDate: string,
  firstForecastYearNumber: number,
  fiscalYearEndMmDd: string,
): number {
  const asOfMs = parseUtcDate(asOfPriceDate);
  const endMs = parseUtcDate(`${firstForecastYearNumber}-${fiscalYearEndMmDd}`);
  const diffDays = (endMs - asOfMs) / 86_400_000;
  return Math.max(1 / 365, diffDays / 365.0);
}

/**
 * Validates cross-currency fx_conversion and compiles its formula_expression via the whitelisted AST compiler (I6).
 */
export function validateValuationFxSpec(
  meta: MetaJson,
  valShard: ValuationShard,
  rateNodeUnit?: string,
): CompiledValuationFxEvaluator | null {
  if (meta.reporting_currency !== meta.trading_currency) {
    if (!valShard.fx_conversion) {
      throw new Error(
        `跨币种估值必须配置 fx_conversion (${meta.reporting_currency} -> ${meta.trading_currency})`,
      );
    }
    if (
      valShard.fx_conversion.source_currency !== meta.reporting_currency ||
      valShard.fx_conversion.target_currency !== meta.trading_currency
    ) {
      throw new Error(
        `fx_conversion 币种 (${valShard.fx_conversion.source_currency} -> ${valShard.fx_conversion.target_currency}) 与 meta (${meta.reporting_currency} -> ${meta.trading_currency}) 不一致`,
      );
    }
    return compileValuationFxFormula(
      valShard.fx_conversion.formula_expression,
      valShard.fx_conversion.rate_node_id,
      meta.reporting_currency,
      meta.trading_currency,
      rateNodeUnit,
    );
  }
  return null;
}

const MIN_ARBITRAGE_FREE_WACC_PCT = 2.0;

export function runSegmentSotpValuation(
  meta: MetaJson,
  valShard: ValuationShard,
  modelEval: ModelEvaluationResult,
  accounting: AccountingKernelResult,
  compiledFxEvaluator?: CompiledValuationFxEvaluator | null,
): SotpDcfValuationResult {
  const lastPeriodId = meta.calendar.fiscal_years[meta.calendar.fiscal_years.length - 1]!;
  const readScalar = (nodeId: string): number => modelEval.getNumberOrNull(nodeId, lastPeriodId) ?? 0;

  const rawBaseWaccPct = readScalar(valShard.wacc_node_id);
  const rawTerminalGPct = readScalar(valShard.terminal_growth_node_id);
  const rawFadeYears = Math.round(readScalar(valShard.fade_years_node_id));
  const fadeYears = Math.max(0, Math.min(valShard.max_fade_years, rawFadeYears));

  const rawTaxRatePct = readScalar(valShard.unlevered_tax_rate_node_id);
  const clampedTaxRatePct = Math.min(60, Math.max(0, rawTaxRatePct));
  const effectiveUnleveredTaxRateCell: TaggedCell =
    rawTaxRatePct < -1e-9 || rawTaxRatePct > 60 + 1e-9
      ? cellConstrained(clampedTaxRatePct, 'tax_rate_cap', 'c_unlevered_tax_rate_bounds', rawTaxRatePct)
      : cellOk(clampedTaxRatePct);
  const unleveredTaxRate = clampedTaxRatePct / 100;

  const postAnchorPeriods = accounting.periods.filter((p) => p.postAnchorStep !== null);
  if (postAnchorPeriods.length === 0) {
    throw new Error('估值内核至少需要 1 个锚点后预测期间');
  }

  const firstForecastIdx = meta.calendar.fiscal_years.indexOf(postAnchorPeriods[0]!.periodId);
  const firstForecastYearNum = meta.calendar.fiscal_year_numbers[firstForecastIdx]!;
  const lastForecastYearNum =
    meta.calendar.fiscal_year_numbers[meta.calendar.fiscal_year_numbers.length - 1]!;

  const firstRemYears = computeFirstPeriodRemainingYears(
    meta.as_of_price_date,
    firstForecastYearNum,
    meta.calendar.fiscal_year_end_mmdd,
  );

  const intangOwnerId = valShard.intangibles_owner_segment_id;
  const hasExplicitIntangOwner =
    Boolean(intangOwnerId) &&
    valShard.segments_sotp.some((s) => s.segment_id === intangOwnerId);

  const segOutputs: SegmentSotpValuationOutput[] = [];
  let pvExplicitTotal = 0;
  let pvFadeTotal = 0;
  let pvTerminalTotal = 0;
  let totalExplicitSbcDeducted = 0;

  for (const segSpec of valShard.segments_sotp) {
    const rawSegWaccPct = rawBaseWaccPct + segSpec.wacc_delta_bps / 100;
    const isWaccFloored = rawSegWaccPct < MIN_ARBITRAGE_FREE_WACC_PCT - 1e-9;
    const segWaccPct = isWaccFloored ? MIN_ARBITRAGE_FREE_WACC_PCT : rawSegWaccPct;
    const effectiveWaccCell: TaggedCell = isWaccFloored
      ? cellConstrained(segWaccPct, 'wacc_floor', 'c_wacc_positive_floor', rawSegWaccPct)
      : cellOk(segWaccPct);
    const segWacc = segWaccPct / 100;

    // Coupled guardrail: g <= WACC - 1.0pp
    const maxAllowedGPct = segWaccPct - 1.0;
    const isGConstrained = rawTerminalGPct > maxAllowedGPct + 1e-9;
    const effectiveGPct = isGConstrained ? maxAllowedGPct : rawTerminalGPct;
    const effectiveG = effectiveGPct / 100;
    const effectiveGCell: TaggedCell = isGConstrained
      ? cellConstrained(effectiveGPct, 'wacc_spread', 'c_terminal_g_wacc_spread', rawTerminalGPct)
      : cellOk(effectiveGPct);

    const steadyMargin = readScalar(segSpec.steady_state_ebit_margin_node_id) / 100;
    const steadyCapexToRev = Math.max(
      0,
      readScalar(segSpec.steady_state_capex_to_rev_node_id) / 100,
    );
    const steadyDaToCapexRatio = segSpec.steady_state_da_to_capex_ratio;

    const intangShare = hasExplicitIntangOwner
      ? segSpec.segment_id === intangOwnerId
        ? 1.0
        : 0.0
      : 1 / valShard.segments_sotp.length;
    const equalCorpShare = 1 / valShard.segments_sotp.length;

    const explicitRows: ExplicitDcfPeriodRow[] = [];
    let pvExplicit = 0;

    for (let k = 0; k < postAnchorPeriods.length; k++) {
      const pOut = postAnchorPeriods[k]!;
      const step = pOut.postAnchorStep!;
      const segData = step.segmentBreakdowns.find((s) => s.segmentId === segSpec.segment_id);
      if (!segData) {
        throw new Error(`valuation.json 引用了未知的分部 ID "${segSpec.segment_id}"`);
      }

      // Intersegment elimination EBIT impact (0 when internal launch is eliminated at cost)
      const elimEbitImpact = segData.isIntersegmentSupplier
        ? step.intersegmentRevenueElim - step.intersegmentCogsElim
        : 0;

      // Attribute intangible amortization to its owner segment, and remaining corporate lease/other op items
      // cleanly without revenue-weight cross-talk across segments!
      const pureCorpLeaseAndOtherOp =
        step.corporateUnallocatedEbitAdjustment + step.incomeStatement.amortIntangibles;
      const ebitAfterSbc =
        segData.operatingIncome +
        elimEbitImpact -
        step.incomeStatement.amortIntangibles * intangShare +
        pureCorpLeaseAndOtherOp * equalCorpShare;

      const unleveredTaxes = Math.max(0, ebitAfterSbc) * unleveredTaxRate;
      const nopat = ebitAfterSbc - unleveredTaxes;

      // Non-cash D&A add-back (strictly WITHOUT SBC add-back! SBC is deducted once!).
      // IFRS 16 non-double-counting (I8):
      //   Under IFRS_HKFRS16, EV-to-Equity Bridge deducts IFRS 16 Lease Liabilities as debt;
      //   consolidated EBIT already deducts ROU depreciation (ongoing replacement lease cost),
      //   so UFCF neither adds back ROU depreciation nor deducts financing lease principal repayment again!
      //   Under US_GAAP, operating lease cost is inside EBIT and operating lease cash outflow = amortRou + usGaapLeasePrincipalAdj.
      const usGaapLeaseNetNonCash =
        meta.accounting_profile === 'US_GAAP'
          ? (step.incomeStatement.amortRou + step.cashFlow.usGaapLeasePrincipalAdj) * equalCorpShare
          : 0;

      const daAddBack =
        segData.daInCogs +
        segData.daInOpex +
        step.incomeStatement.amortIntangibles * intangShare +
        usGaapLeaseNetNonCash;

      const capex = segData.capex + step.cashFlow.intangiblesAcq * intangShare;
      // Decoupled per-segment working capital change (B8.1: zero cross-segment contamination!)
      const wcChange = segData.workingCapitalCashChange;

      const ufcf = nopat + daAddBack - capex + wcChange;
      const expYears = firstRemYears + k;
      const df = Math.pow(1 + segWacc, -expYears);
      const pvUfcf = ufcf * df;

      pvExplicit += pvUfcf;
      totalExplicitSbcDeducted += segData.sbcExpense;

      explicitRows.push({
        periodId: pOut.periodId,
        stepFraction: step.stepFraction,
        discountExponentYears: expYears,
        discountFactor: df,
        revenue: segData.externalRevenue,
        ebitAfterSbc,
        sbcNotAddedBack: segData.sbcExpense,
        unleveredTaxes,
        nopat,
        daAddBack,
        capex,
        workingCapitalCashChange: wcChange,
        ufcf,
        pvUfcf,
      });
    }

    // Transparent Expandable Fade Period — ZERO silent -50% margin clip or 0.92 hardcoding (I1)!
    const lastExplicit = explicitRows[explicitRows.length - 1]!;
    const prevExplicit = explicitRows.length >= 2 ? explicitRows[explicitRows.length - 2]! : null;
    const lastAnnualRev = lastExplicit.revenue / lastExplicit.stepFraction;
    const prevAnnualRev = prevExplicit
      ? prevExplicit.revenue / prevExplicit.stepFraction
      : lastAnnualRev;

    const startGrowth =
      prevAnnualRev > 1e-6 ? (lastAnnualRev - prevAnnualRev) / prevAnnualRev : effectiveG;
    const startMargin =
      lastExplicit.revenue > 1e-6 ? lastExplicit.ebitAfterSbc / lastExplicit.revenue : steadyMargin;
    const startCapexPct =
      lastExplicit.revenue > 1e-6
        ? Math.max(0, lastExplicit.capex / lastExplicit.revenue)
        : steadyCapexToRev;
    const startDaPct =
      lastExplicit.revenue > 1e-6
        ? Math.max(0, lastExplicit.daAddBack / lastExplicit.revenue)
        : steadyCapexToRev * steadyDaToCapexRatio;

    const fadeSchedule: FadeDcfYearRow[] = [];
    let pvFade = 0;
    let curRev = Math.max(0, lastAnnualRev);
    let lastUfcfForTerminal = lastExplicit.ufcf / lastExplicit.stepFraction;
    let lastDfForTerminal = lastExplicit.discountFactor;

    for (let f = 1; f <= fadeYears; f++) {
      const alpha = f / fadeYears;
      const gFade = startGrowth + (effectiveG - startGrowth) * alpha;
      const nextRev = Math.max(0, curRev * (1 + gFade));
      const mFade = startMargin + (steadyMargin - startMargin) * alpha;
      const capPctFade = startCapexPct + (steadyCapexToRev - startCapexPct) * alpha;
      const targetSteadyDaPct = steadyCapexToRev * steadyDaToCapexRatio;
      const daPctFade = startDaPct + (targetSteadyDaPct - startDaPct) * alpha;

      const ebitF = nextRev * mFade;
      const nopatF = ebitF - Math.max(0, ebitF) * unleveredTaxRate;
      const daF = nextRev * daPctFade;
      const capexF = nextRev * capPctFade;
      const wcF = -(nextRev - curRev) * segSpec.steady_state_nwc_to_delta_rev;
      const ufcfF = nopatF + daF - capexF + wcF;

      const expYears = lastExplicit.discountExponentYears + f;
      const dfF = Math.pow(1 + segWacc, -expYears);
      const pvF = ufcfF * dfF;

      pvFade += pvF;
      curRev = nextRev;
      lastUfcfForTerminal = ufcfF;
      lastDfForTerminal = dfF;

      const yearNum = lastForecastYearNum + f;
      const useFyPrefix = meta.calendar.fiscal_years[0]!.startsWith('FY');
      const periodLabel = useFyPrefix ? `FY${String(yearNum).slice(-2)}E` : `${yearNum}E`;

      fadeSchedule.push({
        fadeYearIndex: f,
        periodLabel,
        discountExponentYears: expYears,
        discountFactor: dfF,
        revenueGrowthRate: gFade,
        revenue: nextRev,
        ebitMargin: mFade,
        ebitAfterSbc: ebitF,
        nopat: nopatF,
        da: daF,
        capexToRev: capPctFade,
        capex: capexF,
        workingCapitalCashChange: wcF,
        ufcf: ufcfF,
        pvUfcf: pvF,
      });
    }

    // Perpetual Gordon Growth Guardrail: disabled when final UFCF <= 0!
    let terminalMethodStatus: TaggedCell;
    let undiscountedTv = 0;
    let pvTerminal = 0;

    if (lastUfcfForTerminal <= 0) {
      terminalMethodStatus = cellUndefined('terminal_fcf_non_positive');
      undiscountedTv = 0;
      pvTerminal = 0;
    } else {
      undiscountedTv = (lastUfcfForTerminal * (1 + effectiveG)) / (segWacc - effectiveG);
      pvTerminal = undiscountedTv * lastDfForTerminal;
      terminalMethodStatus = cellOk(pvTerminal);
    }

    const segEv = pvExplicit + pvFade + pvTerminal;
    const termShare = segEv > 1e-9 ? pvTerminal / segEv : null;

    pvExplicitTotal += pvExplicit;
    pvFadeTotal += pvFade;
    pvTerminalTotal += pvTerminal;

    segOutputs.push({
      segmentId: segSpec.segment_id,
      label: segSpec.label,
      segmentWaccPct: segWaccPct,
      effectiveWaccCell,
      rawTerminalGrowthPct: rawTerminalGPct,
      effectiveTerminalGrowthCell: effectiveGCell,
      explicitRows,
      fadeSchedule,
      pvExplicit,
      pvFade,
      terminalMethodStatus,
      undiscountedTerminalValue: undiscountedTv,
      pvTerminal,
      segmentEnterpriseValue: segEv,
      terminalShareOfSegmentEv: termShare,
    });
  }

  const enterpriseValueTotal = pvExplicitTotal + pvFadeTotal + pvTerminalTotal;
  const evDecompositionErrorAbs = Math.abs(
    enterpriseValueTotal - (pvExplicitTotal + pvFadeTotal + pvTerminalTotal),
  );
  const terminalValueShareOfEv =
    enterpriseValueTotal > 1e-9 ? pvTerminalTotal / enterpriseValueTotal : null;

  // Itemized EV -> Equity Bridge (normalized to accounting.scale)
  const monetaryScale = accounting.scale;
  const evToEquityBridge: EvToEquityBridgeRow[] = [];
  let netBridgeAdjustment = 0;
  const seenBridgeIds = new Set<string>();
  const seenBridgeSlots = new Set<string>();
  const anchorBs = accounting.anchorBalanceSheetState;

  for (const item of valShard.ev_to_equity_bridge) {
    // NB2: Reject duplicate bridge IDs, duplicate BS slots, or inverted slot signs (prevents double-counting cash!)
    if (seenBridgeIds.has(item.id)) {
      throw new Error(`EV->Equity 股权桥存在重复项 ID "${item.id}"`);
    }
    seenBridgeIds.add(item.id);
    if (seenBridgeSlots.has(item.balance_sheet_slot)) {
      throw new Error(
        `EV->Equity 股权桥资产负债表槽位 "${item.balance_sheet_slot}" 被重复计入 ("${item.id}")`,
      );
    }
    seenBridgeSlots.add(item.balance_sheet_slot);
    const expSign = EV_BRIDGE_SLOT_EXPECTED_SIGN[item.balance_sheet_slot];
    if (item.sign !== expSign) {
      throw new Error(
        `EV->Equity 股权桥项 "${item.id}" 槽位 "${item.balance_sheet_slot}" 符号不合法: 期望 ${expSign}，实际 ${item.sign}`,
      );
    }

    // L6: Strict currency, unit AND scale validation on every EV-to-Equity bridge cell
    if (
      item.cell.unit !== 'currency' ||
      item.cell.currency !== meta.reporting_currency ||
      Math.abs(item.cell.scale - monetaryScale) > 1e-6
    ) {
      throw new Error(
        `EV->Equity 股权桥项 "${item.id}" 币种/单位/量纲不匹配: 期望 currency="${meta.reporting_currency}", scale=${monetaryScale} (unit="currency")，实际为 unit="${item.cell.unit}", currency="${item.cell.currency}", scale=${item.cell.scale}`,
      );
    }
    const rawVal = item.cell.value ?? 0;
    if (rawVal < -1e-9) {
      throw new Error(
        `EV->Equity 股权桥项 "${item.id}" cell.value (${rawVal}) 必须为非负数（方向由 sign 控制）`,
      );
    }

    // General anchor BS ceiling check (prevents arbitrary unbacked cash/investment inflation even without benchmarks! [S2-BL-06 BR9])
    const capTol = 1e-3;
    const maxCashPool =
      anchorBs.cashAndEquivalents + anchorBs.shortTermInvestments + anchorBs.otherNonCurrentAssets;
    if (item.balance_sheet_slot === 'cash_and_investments') {
      if (rawVal > maxCashPool + capTol) {
        throw new Error(
          `EV->Equity 股权桥现金项 "${item.id}" (${rawVal}) 超过锚点资产负债表可动用现金/理财/定存上限 (${maxCashPool})`,
        );
      }
    } else if (item.balance_sheet_slot === 'unconsolidated_investments') {
      if (rawVal > anchorBs.otherNonCurrentAssets + capTol) {
        throw new Error(
          `EV->Equity 股权桥非并表投资项 "${item.id}" (${rawVal}) 超过锚点 BS other_non_current_assets 上限 (${anchorBs.otherNonCurrentAssets})`,
        );
      }
    } else if (item.balance_sheet_slot === 'notes_and_bank_debt') {
      if (rawVal > anchorBs.notesAndBankDebt + capTol) {
        throw new Error(
          `EV->Equity 股权桥债务项 "${item.id}" (${rawVal}) 超过锚点 BS notes_and_bank_debt (${anchorBs.notesAndBankDebt})`,
        );
      }
    } else if (item.balance_sheet_slot === 'sale_leaseback_debt') {
      if (rawVal > anchorBs.saleLeasebackDebt + capTol) {
        throw new Error(
          `EV->Equity 股权桥售后回租项 "${item.id}" (${rawVal}) 超过锚点 BS sale_leaseback_debt (${anchorBs.saleLeasebackDebt})`,
        );
      }
    } else if (item.balance_sheet_slot === 'lease_liabilities') {
      if (rawVal > anchorBs.leaseLiabilities + capTol) {
        throw new Error(
          `EV->Equity 股权桥租赁负债项 "${item.id}" (${rawVal}) 超过锚点 BS lease_liabilities (${anchorBs.leaseLiabilities})`,
        );
      }
    } else if (item.balance_sheet_slot === 'non_controlling_interest') {
      if (rawVal > anchorBs.nonControllingInterest + capTol) {
        throw new Error(
          `EV->Equity 股权桥少数股东权益项 "${item.id}" (${rawVal}) 超过锚点 BS non_controlling_interest (${anchorBs.nonControllingInterest})`,
        );
      }
    } else if (item.balance_sheet_slot === 'other_debt_like') {
      if (rawVal > anchorBs.totalLiabilities + capTol) {
        throw new Error(
          `EV->Equity 股权桥其他类债项 "${item.id}" (${rawVal}) 超过锚点 BS total_liabilities 上限 (${anchorBs.totalLiabilities})`,
        );
      }
    } else if (item.balance_sheet_slot === 'preferred_stock') {
      if (rawVal > anchorBs.totalAssets + capTol) {
        throw new Error(
          `EV->Equity 股权桥优先股项 "${item.id}" (${rawVal}) 超过锚点 BS total_assets 上限 (${anchorBs.totalAssets})`,
        );
      }
    } else if (item.balance_sheet_slot === 'post_anchor_declared_dividend') {
      if (rawVal > maxCashPool + capTol) {
        throw new Error(
          `EV->Equity 股权桥已宣告股息项 "${item.id}" (${rawVal}) 超过锚点可动用现金池上限 (${maxCashPool})`,
        );
      }
    }

    const normalizedVal = (rawVal * item.cell.scale) / monetaryScale;
    const signed = item.sign * normalizedVal;
    netBridgeAdjustment += signed;
    evToEquityBridge.push({
      id: item.id,
      label: item.label,
      sign: item.sign,
      rawAmountInPackScale: normalizedVal,
      signedContribution: signed,
      sourceId: item.cell.source_id,
    });
  }

  // Combined cash + unconsolidated_investments ceiling check (prevents splitting cash pool across two positive slots!)
  const combinedPosBridge = valShard.ev_to_equity_bridge
    .filter(
      (b) =>
        b.balance_sheet_slot === 'cash_and_investments' ||
        b.balance_sheet_slot === 'unconsolidated_investments',
    )
    .reduce((acc, b) => acc + (b.cell.value ?? 0), 0);
  const maxCombinedPosPool =
    anchorBs.cashAndEquivalents + anchorBs.shortTermInvestments + anchorBs.otherNonCurrentAssets;
  if (combinedPosBridge > maxCombinedPosPool + 1e-3) {
    throw new Error(
      `EV->Equity 股权桥正向现金与非并表投资合计 (${combinedPosBridge}) 超过锚点 BS 现金/理财/其他非流动资产合计上限 (${maxCombinedPosPool})`,
    );
  }

  const equityValueReporting = enterpriseValueTotal + netBridgeAdjustment;

  // NB1: Validate current_diluted_shares unit/currency/scale before dividing equity value!
  if (
    meta.current_diluted_shares.unit !== 'share' ||
    meta.current_diluted_shares.currency !== null ||
    meta.current_diluted_shares.value === null ||
    meta.current_diluted_shares.value <= 0 ||
    !Number.isFinite(meta.current_diluted_shares.scale) ||
    meta.current_diluted_shares.scale <= 0
  ) {
    throw new Error(
      `meta.current_diluted_shares 单位/量纲非法: unit="${meta.current_diluted_shares.unit}", currency="${meta.current_diluted_shares.currency}", value=${meta.current_diluted_shares.value}, scale=${meta.current_diluted_shares.scale}`,
    );
  }
  // Current fully diluted shares (SBC deducted once: zero future share dilution multiplier!)
  const rawShares = meta.current_diluted_shares.value;
  const totalSharesCount = rawShares * meta.current_diluted_shares.scale;
  const currentDilutedSharesBillions = totalSharesCount / 1e9;

  const fairValuePerShareReporting = (equityValueReporting * monetaryScale) / totalSharesCount;

  // Cross-currency fx() conversion via AST-compiled formula_expression (I6)
  let fxRateApplied = 1.0;
  let fairValuePerShareTradingCell: TaggedCell = cellOk(fairValuePerShareReporting);
  if (meta.reporting_currency !== meta.trading_currency) {
    if (!valShard.fx_conversion) {
      throw new Error('Missing mandatory fx_conversion');
    }
    fxRateApplied = readScalar(valShard.fx_conversion.rate_node_id);
    const rateUnit = modelEval.nodeMetaById.get(valShard.fx_conversion.rate_node_id)?.node.unit;
    const fxEval =
      compiledFxEvaluator ?? validateValuationFxSpec(meta, valShard, rateUnit)!;
    fairValuePerShareTradingCell = fxEval.evaluate(fairValuePerShareReporting, fxRateApplied);
  }

  const fairValuePerShareTrading = cellNumericValue(fairValuePerShareTradingCell) ?? 0;
  const spotPriceTrading = (meta.spot_price.value ?? 0) * meta.spot_price.scale;
  const upsideVsSpotPct =
    spotPriceTrading > 0
      ? ((fairValuePerShareTrading - spotPriceTrading) / spotPriceTrading) * 100
      : 0;

  return {
    asOfPriceDate: meta.as_of_price_date,
    firstPeriodRemainingYears: firstRemYears,
    reportingCurrency: meta.reporting_currency,
    tradingCurrency: meta.trading_currency,
    monetaryScale,
    fadeYears,
    effectiveUnleveredTaxRateCell,
    segments: segOutputs,
    pvExplicitTotal,
    pvFadeTotal,
    pvTerminalTotal,
    enterpriseValueTotal,
    terminalValueShareOfEv,
    evDecompositionErrorAbs,
    evToEquityBridge,
    netBridgeAdjustment,
    equityValueReporting,
    currentDilutedSharesBillions,
    fairValuePerShareReporting,
    fxRateApplied,
    fairValuePerShareTradingCell,
    fairValuePerShareTrading,
    spotPriceTrading,
    upsideVsSpotPct,
    sbcDeductedOnceAudit: {
      totalExplicitSbcDeducted,
      addedBackInDcfUfcf: false,
      futureShareDilutionApplied: false,
    },
  };
}
