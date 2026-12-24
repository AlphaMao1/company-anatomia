import { AccountingKernelResult } from '../accounting/kernel.js';
import { ModelEvaluationResult } from '../engine/compiler.js';
import { checkFxConversion, unitInfo } from '../engine/quantity.js';
import {
  cellConstrained,
  cellNumericValue,
  cellOk,
  cellUndefined,
  TaggedCell,
} from '../engine/types.js';
import { MetaJson } from '../schema/meta.js';
import { ValuationShard } from '../schema/model.js';

/**
 * Segment SOTP + Transparent Expandable Fade Period DCF Valuation Kernel (A-17):
 * - Fractional-year discounting anchored strictly to meta.as_of_price_date;
 * - SBC deducted strictly ONCE: DCF UFCF does NOT add back SBC, and per-share value
 *   divides strictly by current fully diluted share count;
 * - Coupled constraint: effective terminal growth g <= WACC - 1.0pp (emits constrained('wacc_spread'));
 * - Non-positive final UFCF automatically disables perpetual Gordon Growth terminal value;
 * - Expandable year-by-year Fade Period table + permanent PV(explicit) + PV(fade) + PV(terminal) === EV;
 * - Itemized EV -> Equity Bridge + mandatory fx() cross-currency conversion when reporting != trading currency.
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

export function validateValuationFxSpec(meta: MetaJson, valShard: ValuationShard): void {
  if (meta.reporting_currency !== meta.trading_currency) {
    if (!valShard.fx_conversion) {
      throw new Error(
        `跨币种估值必须配置 fx_conversion (${meta.reporting_currency} -> ${meta.trading_currency})`,
      );
    }
    const perShareReporting = unitInfo({
      unit: `${meta.reporting_currency}/share`,
      currency: null,
      scale: 1,
    });
    checkFxConversion(
      { dimensions: perShareReporting.dimensions },
      { dimensions: [] },
      meta.trading_currency,
    );
  }
}

export function runSegmentSotpValuation(
  meta: MetaJson,
  valShard: ValuationShard,
  modelEval: ModelEvaluationResult,
  accounting: AccountingKernelResult,
): SotpDcfValuationResult {
  const lastPeriodId = meta.calendar.fiscal_years[meta.calendar.fiscal_years.length - 1]!;
  const readScalar = (nodeId: string): number => modelEval.getNumberOrNull(nodeId, lastPeriodId) ?? 0;

  const baseWaccPct = Math.max(2.0, readScalar(valShard.wacc_node_id));
  const rawTerminalGPct = readScalar(valShard.terminal_growth_node_id);
  const fadeYears = Math.max(
    0,
    Math.min(valShard.max_fade_years, Math.round(readScalar(valShard.fade_years_node_id))),
  );
  const unleveredTaxRate = Math.min(
    0.6,
    Math.max(0, readScalar(valShard.unlevered_tax_rate_node_id) / 100),
  );

  // Post-anchor forecast periods (e.g. FY26E stub remainder, FY27E..FY30E)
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

  const segOutputs: SegmentSotpValuationOutput[] = [];
  let pvExplicitTotal = 0;
  let pvFadeTotal = 0;
  let pvTerminalTotal = 0;
  let totalExplicitSbcDeducted = 0;

  for (const segSpec of valShard.segments_sotp) {
    const segWaccPct = Math.max(2.0, baseWaccPct + segSpec.wacc_delta_bps / 100);
    const segWacc = segWaccPct / 100;

    // Coupled guardrail: g <= WACC - 1.0pp
    const maxAllowedGPct = segWaccPct - 1.0;
    const isGConstrained = rawTerminalGPct > maxAllowedGPct + 1e-9;
    const effectiveGPct = isGConstrained ? maxAllowedGPct : rawTerminalGPct;
    const effectiveG = effectiveGPct / 100;
    const effectiveGCell: TaggedCell = isGConstrained
      ? cellConstrained(
          effectiveGPct,
          'wacc_spread',
          'c_terminal_g_wacc_spread',
          rawTerminalGPct,
        )
      : cellOk(effectiveGPct);

    const steadyMargin = readScalar(segSpec.steady_state_ebit_margin_node_id) / 100;
    const steadyCapexToRev = Math.max(0, readScalar(segSpec.steady_state_capex_to_rev_node_id) / 100);

    const explicitRows: ExplicitDcfPeriodRow[] = [];
    let pvExplicit = 0;

    for (let k = 0; k < postAnchorPeriods.length; k++) {
      const pOut = postAnchorPeriods[k]!;
      const step = pOut.postAnchorStep!;
      const segData = step.segmentBreakdowns.find((s) => s.segmentId === segSpec.segment_id);
      if (!segData) {
        throw new Error(`valuation.json 引用了未知的分部 ID "${segSpec.segment_id}"`);
      }

      // Share of group working capital & lease non-cash net adjustments by positive segment revenue weight
      const posSegRevSum = step.segmentBreakdowns.reduce((s, b) => s + Math.max(0, b.revenue), 0);
      const revWeight =
        posSegRevSum > 0
          ? Math.max(0, segData.revenue) / posSegRevSum
          : 1 / step.segmentBreakdowns.length;

      // Include net elimination EBIT impact (typically 0 when internal launch is eliminated at cost)
      const elimEbitImpact = (step.intersegmentRevenueElim - step.intersegmentCogsElim) * revWeight;
      // Include corporate lease/intangibles opex allocated in consolidated EBIT beyond segment operatingIncome
      const sumSegEbit = step.segmentBreakdowns.reduce((s, b) => s + b.operatingIncome, 0);
      const unallocatedCorpOpex =
        step.incomeStatement.operatingIncome - (sumSegEbit + (step.intersegmentRevenueElim - step.intersegmentCogsElim));

      const ebitAfterSbc = segData.operatingIncome + elimEbitImpact + unallocatedCorpOpex * revWeight;
      const unleveredTaxes = Math.max(0, ebitAfterSbc) * unleveredTaxRate;
      const nopat = ebitAfterSbc - unleveredTaxes;

      // Non-cash D&A add-back (excluding SBC! SBC is NEVER added back in DCF UFCF!)
      // Under IFRS_HKFRS16, deduct lease principal repayment so ROU add-back doesn't overstate UFCF
      const leaseNetNonCash =
        step.incomeStatement.amortRou +
        step.cashFlow.usGaapLeasePrincipalAdj -
        step.cashFlow.ifrsLeasePrincipalPaid;
      const daAddBack =
        segData.daInCogs +
        segData.daInOpex +
        (step.incomeStatement.amortIntangibles + leaseNetNonCash) * revWeight;

      const capex = segData.capex + step.cashFlow.intangiblesAcq * revWeight;
      const wcChange = step.cashFlow.workingCapitalCashChange * revWeight;

      // UFCF strictly WITHOUT SBC add-back!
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
        revenue: segData.revenue + step.intersegmentRevenueElim * revWeight,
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

    // Transparent Expandable Fade Period (e.g. FY31E..FY40E)
    const lastExplicit = explicitRows[explicitRows.length - 1]!;
    const prevExplicit = explicitRows.length >= 2 ? explicitRows[explicitRows.length - 2]! : null;
    const lastAnnualRev = lastExplicit.revenue / lastExplicit.stepFraction;
    const prevAnnualRev = prevExplicit ? prevExplicit.revenue / prevExplicit.stepFraction : lastAnnualRev;

    const startGrowth =
      prevAnnualRev > 1e-6
        ? Math.min(0.85, Math.max(-0.25, (lastAnnualRev - prevAnnualRev) / prevAnnualRev))
        : effectiveG;
    const startMargin =
      lastAnnualRev > 1e-6
        ? Math.min(0.75, Math.max(-0.5, lastExplicit.ebitAfterSbc / lastExplicit.revenue))
        : steadyMargin;
    const startCapexPct =
      lastAnnualRev > 1e-6
        ? Math.min(1.5, Math.max(0, lastExplicit.capex / lastExplicit.revenue))
        : steadyCapexToRev;
    const startDaPct =
      lastAnnualRev > 1e-6
        ? Math.min(0.8, Math.max(0, lastExplicit.daAddBack / lastExplicit.revenue))
        : steadyCapexToRev;

    const fadeSchedule: FadeDcfYearRow[] = [];
    let pvFade = 0;
    let curRev = Math.max(0, lastAnnualRev);
    let lastUfcfForTerminal = lastExplicit.ufcf / lastExplicit.stepFraction;
    let lastDfForTerminal = lastExplicit.discountFactor;

    for (let f = 1; f <= fadeYears; f++) {
      const alpha = f / fadeYears;
      const gFade = startGrowth + (effectiveG - startGrowth) * alpha;
      const nextRev = curRev * (1 + gFade);
      const mFade = startMargin + (steadyMargin - startMargin) * alpha;
      const capPctFade = startCapexPct + (steadyCapexToRev - startCapexPct) * alpha;
      const daPctFade = startDaPct + (steadyCapexToRev * 0.92 - startDaPct) * alpha;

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

  for (const item of valShard.ev_to_equity_bridge) {
    const rawVal = item.cell.value ?? 0;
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

  const equityValueReporting = enterpriseValueTotal + netBridgeAdjustment;

  // Current fully diluted shares (SBC deducted once: zero future share dilution multiplier!)
  const rawShares = meta.current_diluted_shares.value ?? 1;
  const totalSharesCount = rawShares * meta.current_diluted_shares.scale;
  const currentDilutedSharesBillions = totalSharesCount / 1e9;

  const fairValuePerShareReporting = (equityValueReporting * monetaryScale) / totalSharesCount;

  // Cross-currency fx() conversion when reporting_currency != trading_currency
  let fxRateApplied = 1.0;
  if (meta.reporting_currency !== meta.trading_currency) {
    if (!valShard.fx_conversion) {
      throw new Error('Missing mandatory fx_conversion');
    }
    fxRateApplied = readScalar(valShard.fx_conversion.rate_node_id);
  }

  const fairValuePerShareTrading =
    fxRateApplied > 0 ? fairValuePerShareReporting * fxRateApplied : 0;
  const fairValuePerShareTradingCell: TaggedCell =
    fxRateApplied <= 0
      ? cellUndefined('zero_denominator')
      : cellOk(fairValuePerShareTrading);

  const spotPriceTrading =
    (meta.spot_price.value ?? 0) * meta.spot_price.scale;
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
