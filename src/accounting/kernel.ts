import { CellMetadata } from '../schema/cell.js';
import { AccountingProfile, MetaJson } from '../schema/meta.js';
import { AccountingShard } from '../schema/model.js';
import { ModelEvaluationResult } from '../engine/compiler.js';
import { cellConstrained, cellNa, cellOk, TaggedCell } from '../engine/types.js';

/**
 * Built-in Minimal Complete 3-Statement Accounting Kernel (A-09 & A-15):
 * - Packs ONLY provide physical business drivers (segment revenues, cash costs, asset CapEx, WC days);
 *   ALL accounting identities, interest, NOL carryforwards, depreciation roll-forwards, SBC 4-way linkage,
 *   US_GAAP vs IFRS_HKFRS16 lease cash-flow classification, and Balance Sheet balancing are computed here.
 * - Strict rules:
 *   1. Interest income/expense strictly on OPENING balances (zero contemporaneous loop),
 *      with penalty overdraft interest on negative opening cash;
 *   2. Automatic NOL carryforward stock accumulation in loss years & statutory capped offset in profit years;
 *   3. Cash is the SOLE balancing item (zero automatic revolver or min-cash plug; cash < 0 emits
 *      constrained("funding_gap") with exact external funding needed);
 *   4. SBC 4-way linkage (P&L expense, GAAP OCF add-back, Equity APIC credit, disclosure memo);
 *   5. Lease cash flows strictly follow AccountingProfile (US_GAAP operating lease in OCF vs
 *      IFRS_HKFRS16 lease principal repayment in CFF);
 *   6. Missing historical items stay explicitly na("undisclosed"), never 0.
 */

export interface SegmentPnlBreakdown {
  readonly segmentId: string;
  readonly label: string;
  readonly includeInCarveout: boolean;
  readonly revenue: number;
  readonly cashCogs: number;
  readonly daInCogs: number;
  readonly gaapCogs: number;
  readonly grossProfit: number;
  readonly cashRd: number;
  readonly cashSga: number;
  readonly daInOpex: number;
  readonly sbcExpense: number;
  readonly operatingIncome: number;
  readonly capex: number;
}

export interface IncomeStatement {
  readonly revenue: TaggedCell;
  readonly cogs: TaggedCell;
  readonly grossProfit: TaggedCell;
  readonly rdExpense: TaggedCell;
  readonly sgaExpense: TaggedCell;
  readonly impairmentExpense: TaggedCell;
  readonly operatingIncome: TaggedCell;
  readonly interestIncome: TaggedCell;
  readonly interestExpense: TaggedCell;
  readonly penaltyOverdraftInterest: TaggedCell;
  readonly leaseFinanceInterest: TaggedCell;
  readonly otherNonOpIncome: TaggedCell;
  readonly ebt: TaggedCell;
  readonly incomeTaxExpense: TaggedCell;
  readonly netIncome: TaggedCell;
  // Disclosure & non-cash breakdown memos
  readonly daPpe: TaggedCell;
  readonly amortIntangibles: TaggedCell;
  readonly amortRou: TaggedCell;
  readonly daTotal: TaggedCell;
  readonly sbcExpense: TaggedCell;
  readonly adjustedEbitda: TaggedCell;
}

export interface BalanceSheet {
  readonly cashAndEquivalents: TaggedCell;
  readonly shortTermInvestments: TaggedCell;
  readonly totalCashAndInvestments: TaggedCell;
  readonly accountsReceivable: TaggedCell;
  readonly inventory: TaggedCell;
  readonly otherCurrentAssets: TaggedCell;
  readonly totalCurrentAssets: TaggedCell;
  readonly ppeNet: TaggedCell;
  readonly leaseRouAssets: TaggedCell;
  readonly intangiblesAndGoodwill: TaggedCell;
  readonly otherNonCurrentAssets: TaggedCell;
  readonly totalAssets: TaggedCell;

  readonly accountsPayable: TaggedCell;
  readonly deferredRevenue: TaggedCell;
  readonly otherCurrentLiabilities: TaggedCell;
  readonly totalCurrentLiabilities: TaggedCell;
  readonly notesAndBankDebt: TaggedCell;
  readonly saleLeasebackDebt: TaggedCell;
  readonly totalDebtPrincipal: TaggedCell;
  readonly leaseLiabilities: TaggedCell;
  readonly otherNonCurrentLiabilities: TaggedCell;
  readonly totalLiabilities: TaggedCell;

  readonly paidInCapitalAndApic: TaggedCell;
  readonly retainedEarnings: TaggedCell;
  readonly otherEquityAndOci: TaggedCell;
  readonly totalEquity: TaggedCell;

  // Memos
  readonly nolCarryforwardBalance: TaggedCell;
  readonly externalFundingGap: number;
}

export interface CashFlowStatement {
  readonly netIncome: TaggedCell;
  readonly daAddBack: TaggedCell;
  readonly impairmentAddBack: TaggedCell;
  readonly sbcAddBack: TaggedCell;
  readonly workingCapitalCashChange: TaggedCell;
  readonly usGaapLeasePrincipalAdjustment: TaggedCell;
  readonly gaapOcf: TaggedCell;

  readonly capex: TaggedCell; // Positive number representing capital expenditure Magnitude
  readonly intangiblesAcquisitions: TaggedCell;
  readonly cfiTotal: TaggedCell; // Signed net investing cash flow (typically negative)

  readonly debtIssued: TaggedCell;
  readonly debtRepaid: TaggedCell;
  readonly equityIssued: TaggedCell;
  readonly dividendsPaid: TaggedCell;
  readonly ifrsLeasePrincipalPaid: TaggedCell;
  readonly cffTotal: TaggedCell; // Signed net financing cash flow

  readonly netCashChange: TaggedCell;
  readonly freeCashFlow: TaggedCell; // GAAP OCF - CapEx
}

export interface PostAnchorStepMetrics {
  readonly stepFraction: number;
  readonly openingBalanceSheet: NumericBalanceSheetState;
  readonly closingBalanceSheet: NumericBalanceSheetState;
  readonly incomeStatement: NumericStepPnl;
  readonly cashFlow: NumericStepCf;
  readonly segmentBreakdowns: readonly SegmentPnlBreakdown[];
  readonly intersegmentRevenueElim: number;
  readonly intersegmentCogsElim: number;
  readonly assetClassCapex: Readonly<Record<string, number>>;
  readonly assetClassDa: Readonly<Record<string, number>>;
  readonly existingPpeDa: number;
}

export interface AccountingPeriodOutput {
  readonly periodId: string;
  readonly isHistorical: boolean;
  readonly isStubPeriod: boolean;
  readonly hasFullBalanceSheetAnchor: boolean;
  readonly incomeStatement: IncomeStatement;
  readonly balanceSheet: BalanceSheet;
  readonly cashFlow: CashFlowStatement;
  readonly segments: readonly SegmentPnlBreakdown[];
  readonly intersegmentRevenueElim: number;
  readonly intersegmentCogsElim: number;
  readonly carveoutSummary: {
    readonly revenue: number | null;
    readonly operatingIncome: number | null;
    readonly capex: number | null;
  };
  /** Populated for all periods from stub/first-forecast onward (used for exact BS roll & DCF post-anchor UFCF) */
  readonly postAnchorStep: PostAnchorStepMetrics | null;
}

export interface AccountingKernelResult {
  readonly profile: AccountingProfile;
  readonly currency: string;
  readonly scale: number;
  readonly anchorDate: string;
  readonly anchorBalanceSheetState: NumericBalanceSheetState;
  readonly periods: readonly AccountingPeriodOutput[];
  readonly byPeriod: Readonly<Record<string, AccountingPeriodOutput>>;
}

export interface NumericBalanceSheetState {
  cashAndEquivalents: number;
  shortTermInvestments: number;
  accountsReceivable: number;
  inventory: number;
  otherCurrentAssets: number;
  ppeNet: number;
  leaseRouAssets: number;
  intangiblesAndGoodwill: number;
  otherNonCurrentAssets: number;
  totalAssets: number;

  accountsPayable: number;
  deferredRevenue: number;
  otherCurrentLiabilities: number;
  notesAndBankDebt: number;
  saleLeasebackDebt: number;
  leaseLiabilities: number;
  otherNonCurrentLiabilities: number;
  totalLiabilities: number;

  paidInCapitalAndApic: number;
  retainedEarnings: number;
  otherEquityAndOci: number;
  totalEquity: number;

  nolBalance: number;
}

export interface NumericStepPnl {
  revenue: number;
  cogs: number;
  grossProfit: number;
  rdExpense: number;
  sgaExpense: number;
  impairmentExpense: number;
  operatingIncome: number;
  interestIncome: number;
  debtInterestExpense: number;
  penaltyOverdraftInterest: number;
  leaseInterestExpense: number;
  otherNonOpIncome: number;
  ebt: number;
  nolUtilized: number;
  nolAdded: number;
  incomeTaxExpense: number;
  netIncome: number;
  daPpe: number;
  amortIntangibles: number;
  amortRou: number;
  sbcExpense: number;
}

export interface NumericStepCf {
  gaapOcf: number;
  workingCapitalCashChange: number;
  usGaapLeasePrincipalAdj: number;
  capex: number;
  intangiblesAcq: number;
  cfiTotal: number;
  debtIssued: number;
  debtRepaid: number;
  equityIssued: number;
  dividendsPaid: number;
  ifrsLeasePrincipalPaid: number;
  cffTotal: number;
  netCashChange: number;
  freeCashFlow: number;
}

function cellMetaToTagged(c: CellMetadata): TaggedCell {
  if (c.value === null) {
    return cellNa(c.na_reason ?? 'undisclosed');
  }
  return cellOk(c.value);
}

function requireAnchorNumber(c: CellMetadata, name: string): number {
  if (c.value === null || !Number.isFinite(c.value)) {
    throw new Error(`Anchor Balance Sheet 科目 "${name}" 必须为有限实数（不可为 null）`);
  }
  return c.value;
}

interface CohortRecord {
  readonly amount: number;
  /** Cumulative life fraction already depreciated prior to current period */
  consumedYears: number;
}

/**
 * Executes the deterministic 3-Statement Accounting Kernel over a ModelEvaluationResult.
 */
export function runAccountingKernel(
  meta: MetaJson,
  acc: AccountingShard,
  modelEval: ModelEvaluationResult,
): AccountingKernelResult {
  const profile = meta.accounting_profile;
  const fiscalYears = meta.calendar.fiscal_years;
  const actualIdx = fiscalYears.indexOf(meta.calendar.actual_through);
  const stub = meta.calendar.stub_period;
  const stubIdx = stub ? fiscalYears.indexOf(stub.period_id) : -1;

  const anchorState = readAnchorBalanceSheet(acc);

  // Track post-anchor CapEx cohorts per asset class for exact straight-line vintage() roll-forward
  const postAnchorCohorts = new Map<string, CohortRecord[]>();
  for (const ac of acc.asset_classes) {
    postAnchorCohorts.set(ac.id, []);
  }
  let remainingAnchorPpePool = anchorState.ppeNet;

  let currentBs: NumericBalanceSheetState = { ...anchorState };
  const outputs: AccountingPeriodOutput[] = [];
  const byPeriod: Record<string, AccountingPeriodOutput> = {};

  const readFlowForStep = (nodeId: string, periodId: string, isStub: boolean, remFrac: number): number => {
    if (isStub) {
      const rem = modelEval.getStubRemainder(nodeId);
      if (rem !== null) {
        return rem.status === 'ok' || rem.status === 'constrained' ? rem.value : 0;
      }
      const full = modelEval.getNumberOrNull(nodeId, periodId) ?? 0;
      return full * remFrac;
    }
    return modelEval.getNumberOrNull(nodeId, periodId) ?? 0;
  };

  const readLevelAtPeriod = (nodeId: string, periodId: string): number => {
    return modelEval.getNumberOrNull(nodeId, periodId) ?? 0;
  };

  for (let t = 0; t < fiscalYears.length; t++) {
    const periodId = fiscalYears[t]!;

    // 1. Historical periods (t <= actualIdx): strictly read disclosed cells (keeping NA as NA!)
    if (t <= actualIdx) {
      const hist = acc.historical_periods[periodId];
      if (!hist) {
        throw new Error(`accounting.json 缺少历史会计年度 "${periodId}" 的披露记录`);
      }
      const histOut = buildHistoricalPeriodOutput(periodId, acc, hist, modelEval);
      outputs.push(histOut);
      byPeriod[periodId] = histOut;
      continue;
    }

    // 2. Post-anchor periods (Stub year t === stubIdx with step = remaining_fraction, then full years step = 1.0)
    const isStub = t === stubIdx && stub !== undefined;
    const stepFraction = isStub ? stub.remaining_fraction : 1.0;
    const openingBs: NumericBalanceSheetState = { ...currentBs };

    // 2a. Asset CapEx & exact vintage() cohort depreciation for the post-anchor step
    const assetClassCapex: Record<string, number> = {};
    const assetClassDa: Record<string, number> = {};
    let totalStepCapex = 0;
    let totalVintageStepDa = 0;

    for (const ac of acc.asset_classes) {
      const capexStep = Math.max(0, readFlowForStep(ac.capex_node_id, periodId, isStub, stepFraction));
      const rawLife = readLevelAtPeriod(ac.useful_life_node_id, periodId);
      const lifeYears = Math.max(0.5, rawLife);
      const cohorts = postAnchorCohorts.get(ac.id)!;
      if (capexStep > 0) {
        cohorts.push({ amount: capexStep, consumedYears: 0 });
      }
      // Enforce max_span window from asset class spec
      const startIdx = Math.max(0, cohorts.length - ac.max_span);
      let classDa = 0;
      for (let ci = startIdx; ci < cohorts.length; ci++) {
        const c = cohorts[ci]!;
        const remainingLife = Math.max(0, lifeYears - c.consumedYears);
        const usedThisStep = Math.min(stepFraction, remainingLife);
        if (usedThisStep > 0) {
          classDa += c.amount * (usedThisStep / lifeYears);
          c.consumedYears += usedThisStep;
        }
      }
      assetClassCapex[ac.id] = capexStep;
      assetClassDa[ac.id] = classDa;
      totalStepCapex += capexStep;
      totalVintageStepDa += classDa;
    }

    const scheduledExistingDa = acc.existing_ppe_da_by_period[periodId] ?? 0;
    const existingPpeDa = Math.min(remainingAnchorPpePool, scheduledExistingDa);
    remainingAnchorPpePool = Math.max(0, remainingAnchorPpePool - existingPpeDa);
    const stepDaPpe = existingPpeDa + totalVintageStepDa;

    // 2b. Segment physical flows & eliminations
    const segmentBreakdowns: SegmentPnlBreakdown[] = [];
    let stepGrossSegRev = 0;
    let stepCashCogs = 0;
    let stepDaInCogs = 0;
    let stepDaInOpex = 0;
    let stepCashRd = 0;
    let stepCashSga = 0;
    let stepSbc = 0;

    const assetSpecMap = new Map(acc.asset_classes.map((a) => [a.id, a]));

    for (const seg of acc.segments) {
      const rev = readFlowForStep(seg.revenue_node_id, periodId, isStub, stepFraction);
      const cCogs = readFlowForStep(seg.cash_cogs_node_id, periodId, isStub, stepFraction);
      const cRd = readFlowForStep(seg.cash_rd_node_id, periodId, isStub, stepFraction);
      const cSga = readFlowForStep(seg.cash_sga_node_id, periodId, isStub, stepFraction);
      const sbc = readFlowForStep(seg.sbc_node_id, periodId, isStub, stepFraction);

      let segDaCogs = existingPpeDa * seg.existing_da_weight;
      let segDaOpex = 0;
      let segCapex = 0;
      for (const aid of seg.da_allocation_asset_ids) {
        const aSpec = assetSpecMap.get(aid);
        const daVal = assetClassDa[aid] ?? 0;
        const cRatio = aSpec ? aSpec.in_cogs_ratio : 1;
        segDaCogs += daVal * cRatio;
        segDaOpex += daVal * (1 - cRatio);
        segCapex += assetClassCapex[aid] ?? 0;
      }

      const gaapCogs = cCogs + segDaCogs;
      const gp = rev - gaapCogs;
      const ebit = gp - cRd - cSga - segDaOpex - sbc;

      segmentBreakdowns.push({
        segmentId: seg.id,
        label: seg.label,
        includeInCarveout: seg.include_in_carveout,
        revenue: rev,
        cashCogs: cCogs,
        daInCogs: segDaCogs,
        gaapCogs,
        grossProfit: gp,
        cashRd: cRd,
        cashSga: cSga,
        daInOpex: segDaOpex,
        sbcExpense: sbc,
        operatingIncome: ebit,
        capex: segCapex,
      });

      stepGrossSegRev += rev;
      stepCashCogs += cCogs;
      stepDaInCogs += segDaCogs;
      stepDaInOpex += segDaOpex;
      stepCashRd += cRd;
      stepCashSga += cSga;
      stepSbc += sbc;
    }

    const stepElimRev = acc.eliminations.intersegment_revenue_elim_node_id
      ? readFlowForStep(acc.eliminations.intersegment_revenue_elim_node_id, periodId, isStub, stepFraction)
      : 0;
    const stepElimCogs = acc.eliminations.intersegment_cogs_elim_node_id
      ? readFlowForStep(acc.eliminations.intersegment_cogs_elim_node_id, periodId, isStub, stepFraction)
      : 0;

    const stepRevenue = stepGrossSegRev + stepElimRev;
    const stepNetCashCogs = stepCashCogs + stepElimCogs;

    // 2c. Bridge Items: Intangibles & Goodwill, Leases (US_GAAP vs IFRS_HKFRS16)
    const igRoll = acc.bridge_items.intangibles_goodwill.roll;
    let stepIntangiblesAcq = 0;
    let stepAmortIntangibles = 0;
    if (igRoll.mode === 'schedule') {
      if (igRoll.additions_node_id) {
        stepIntangiblesAcq = Math.max(
          0,
          readFlowForStep(igRoll.additions_node_id, periodId, isStub, stepFraction),
        );
      }
      if (igRoll.annual_amortization_rate) {
        stepAmortIntangibles = Math.min(
          openingBs.intangiblesAndGoodwill,
          openingBs.intangiblesAndGoodwill * igRoll.annual_amortization_rate * stepFraction,
        );
      }
    }
    const closingIntangibles = openingBs.intangiblesAndGoodwill + stepIntangiblesAcq - stepAmortIntangibles;

    const leaseCfg = acc.bridge_items.lease_rou_and_liab;
    const stepLeaseAdditions = leaseCfg.annual_new_lease_additions * stepFraction;
    const stepLeasePrincipalPaid = Math.min(
      openingBs.leaseLiabilities + stepLeaseAdditions,
      leaseCfg.annual_lease_principal_payment * stepFraction,
    );
    const stepAmortRou = Math.min(
      openingBs.leaseRouAssets + stepLeaseAdditions,
      leaseCfg.annual_lease_principal_payment * stepFraction,
    );
    const stepLeaseInterest = openingBs.leaseLiabilities * leaseCfg.lease_interest_rate * stepFraction;

    const closingRou = openingBs.leaseRouAssets + stepLeaseAdditions - stepAmortRou;
    const closingLeaseLiab = openingBs.leaseLiabilities + stepLeaseAdditions - stepLeasePrincipalPaid;

    // Under US_GAAP, single operating lease cost (ROU amort + lease interest) sits inside SGA/EBIT;
    // Under IFRS_HKFRS16, ROU amort sits inside SGA/EBIT while lease interest sits in Finance Costs below EBIT.
    const leaseOpexInEbit =
      profile === 'US_GAAP' ? stepAmortRou + stepLeaseInterest : stepAmortRou;
    const leaseFinanceInterestBelowEbit = profile === 'IFRS_HKFRS16' ? stepLeaseInterest : 0;

    const stepGaapCogs = stepNetCashCogs + stepDaInCogs;
    const stepGrossProfit = stepRevenue - stepGaapCogs;
    // Split total SBC across R&D (60%) and SGA (40%) for GAAP line display while preserving exact sum
    const sbcInRd = stepSbc * 0.6;
    const sbcInSga = stepSbc - sbcInRd;
    const stepGaapRd = stepCashRd + sbcInRd;
    const stepGaapSga = stepCashSga + sbcInSga + stepDaInOpex + stepAmortIntangibles + leaseOpexInEbit;
    const stepOperatingIncome = stepGrossProfit - stepGaapRd - stepGaapSga;

    // 2d. Strictly Opening-Balance Interest & Penalty Overdraft Interest (zero contemporaneous loop!)
    const cashYieldRate = readLevelAtPeriod(acc.tax_and_interest.cash_yield_rate_node_id, periodId) / 100;
    const debtIntRate = readLevelAtPeriod(acc.tax_and_interest.debt_interest_rate_node_id, periodId) / 100;
    const penaltyRate = readLevelAtPeriod(acc.tax_and_interest.penalty_overdraft_rate_node_id, periodId) / 100;

    const openingInvestableCash = Math.max(0, openingBs.cashAndEquivalents) + openingBs.shortTermInvestments;
    const openingNegativeCashGap = Math.max(0, -openingBs.cashAndEquivalents);
    const openingTotalDebtPrincipal = openingBs.notesAndBankDebt + openingBs.saleLeasebackDebt;

    const stepInterestIncome = openingInvestableCash * cashYieldRate * stepFraction;
    const stepDebtInterest = openingTotalDebtPrincipal * debtIntRate * stepFraction;
    const stepPenaltyInterest = openingNegativeCashGap * penaltyRate * stepFraction;
    const stepOtherNonOp = acc.tax_and_interest.other_non_op_income_node_id
      ? readFlowForStep(acc.tax_and_interest.other_non_op_income_node_id, periodId, isStub, stepFraction)
      : 0;

    const stepEbt =
      stepOperatingIncome +
      stepInterestIncome -
      stepDebtInterest -
      stepPenaltyInterest -
      leaseFinanceInterestBelowEbit +
      stepOtherNonOp;

    // 2e. NOL Carryforward Stock & Income Tax
    const effTaxRate = Math.max(
      0,
      readLevelAtPeriod(acc.tax_and_interest.effective_tax_rate_node_id, periodId) / 100,
    );
    let nolAdded = 0;
    let nolUtilized = 0;
    let stepIncomeTax = 0;
    if (stepEbt < 0) {
      nolAdded = -stepEbt;
    } else if (stepEbt > 0) {
      const maxOffset = stepEbt * acc.tax_and_interest.nol_offset_cap_ratio;
      nolUtilized = Math.min(openingBs.nolBalance, maxOffset);
      const taxableIncome = Math.max(0, stepEbt - nolUtilized);
      stepIncomeTax = taxableIncome * effTaxRate;
    }
    const closingNol = openingBs.nolBalance + nolAdded - nolUtilized;
    const stepNetIncome = stepEbt - stepIncomeTax;

    // 2f. Working Capital & Deferred Revenue Bridge
    const annualizedRev = stepRevenue / stepFraction;
    const annualizedCashCogs = Math.max(0, stepNetCashCogs) / stepFraction;
    const dso = Math.max(0, readLevelAtPeriod(acc.working_capital.dso_node_id, periodId));
    const dio = Math.max(0, readLevelAtPeriod(acc.working_capital.dio_node_id, periodId));
    const dpo = Math.max(0, readLevelAtPeriod(acc.working_capital.dpo_node_id, periodId));

    const closingAr = annualizedRev * (dso / 365);
    const closingInv = annualizedCashCogs * (dio / 365);
    const closingAp = annualizedCashCogs * (dpo / 365);

    let closingDefRev = openingBs.deferredRevenue;
    const defRoll = acc.bridge_items.deferred_revenue.roll;
    if (defRoll.mode === 'ratio_of') {
      const driverAnnual = readLevelAtPeriod(defRoll.driver_node_id, periodId);
      closingDefRev = Math.max(0, driverAnnual * defRoll.anchor_ratio);
    } else if (defRoll.mode === 'schedule') {
      const add = defRoll.additions_node_id
        ? readFlowForStep(defRoll.additions_node_id, periodId, isStub, stepFraction)
        : 0;
      const red = defRoll.reductions_node_id
        ? readFlowForStep(defRoll.reductions_node_id, periodId, isStub, stepFraction)
        : 0;
      closingDefRev = Math.max(0, openingBs.deferredRevenue + add - red);
    }

    const deltaAr = closingAr - openingBs.accountsReceivable;
    const deltaInv = closingInv - openingBs.inventory;
    const deltaAp = closingAp - openingBs.accountsPayable;
    const deltaDefRev = closingDefRev - openingBs.deferredRevenue;
    const wcCashChange = -deltaAr - deltaInv + deltaAp + deltaDefRev;

    // 2g. Financing & Dividends Bridge
    const finCfg = acc.bridge_items.financing_and_dividends;
    const stepDebtIssued = finCfg.debt_issuance_node_id
      ? Math.max(0, readFlowForStep(finCfg.debt_issuance_node_id, periodId, isStub, stepFraction))
      : 0;
    const rawDebtRepaid = finCfg.debt_repayment_node_id
      ? Math.max(0, readFlowForStep(finCfg.debt_repayment_node_id, periodId, isStub, stepFraction))
      : 0;
    const stepDebtRepaid = Math.min(openingBs.notesAndBankDebt + stepDebtIssued, rawDebtRepaid);
    const stepEquityIssued = finCfg.equity_issuance_node_id
      ? readFlowForStep(finCfg.equity_issuance_node_id, periodId, isStub, stepFraction)
      : 0;
    const stepDividendsPaid = finCfg.dividends_paid_node_id
      ? Math.max(0, readFlowForStep(finCfg.dividends_paid_node_id, periodId, isStub, stepFraction))
      : 0;

    // 2h. Cash Flow Statement (US_GAAP vs IFRS_HKFRS16 strict lease classification!)
    const usGaapLeasePrincipalAdj = profile === 'US_GAAP' ? -stepLeasePrincipalPaid : 0;
    const ifrsLeasePrincipalPaid = profile === 'IFRS_HKFRS16' ? stepLeasePrincipalPaid : 0;

    const stepGaapOcf =
      stepNetIncome +
      stepDaPpe +
      stepAmortIntangibles +
      stepAmortRou +
      stepSbc +
      wcCashChange +
      usGaapLeasePrincipalAdj;

    const stepCfi = -totalStepCapex - stepIntangiblesAcq;
    const stepCff =
      stepDebtIssued -
      stepDebtRepaid +
      stepEquityIssued -
      stepDividendsPaid -
      ifrsLeasePrincipalPaid;

    const stepNetCashChange = stepGaapOcf + stepCfi + stepCff;
    const stepFreeCashFlow = stepGaapOcf - totalStepCapex;

    // 2i. Closing Balance Sheet — Cash is the SOLE balancing item (zero plug!)
    const closingCash = openingBs.cashAndEquivalents + stepNetCashChange;
    const closingPpe = openingBs.ppeNet + totalStepCapex - stepDaPpe;
    const closingNotesBankDebt = openingBs.notesAndBankDebt + stepDebtIssued - stepDebtRepaid;
    const closingApic = openingBs.paidInCapitalAndApic + stepEquityIssued + stepSbc;
    const closingRetainedEarnings = openingBs.retainedEarnings + stepNetIncome - stepDividendsPaid;

    const closingTotalAssets =
      closingCash +
      openingBs.shortTermInvestments +
      closingAr +
      closingInv +
      openingBs.otherCurrentAssets +
      closingPpe +
      closingRou +
      closingIntangibles +
      openingBs.otherNonCurrentAssets;

    const closingTotalLiabilities =
      closingAp +
      closingDefRev +
      openingBs.otherCurrentLiabilities +
      closingNotesBankDebt +
      openingBs.saleLeasebackDebt +
      closingLeaseLiab +
      openingBs.otherNonCurrentLiabilities;

    const closingTotalEquity =
      closingApic + closingRetainedEarnings + openingBs.otherEquityAndOci;

    const closingBs: NumericBalanceSheetState = {
      cashAndEquivalents: closingCash,
      shortTermInvestments: openingBs.shortTermInvestments,
      accountsReceivable: closingAr,
      inventory: closingInv,
      otherCurrentAssets: openingBs.otherCurrentAssets,
      ppeNet: closingPpe,
      leaseRouAssets: closingRou,
      intangiblesAndGoodwill: closingIntangibles,
      otherNonCurrentAssets: openingBs.otherNonCurrentAssets,
      totalAssets: closingTotalAssets,

      accountsPayable: closingAp,
      deferredRevenue: closingDefRev,
      otherCurrentLiabilities: openingBs.otherCurrentLiabilities,
      notesAndBankDebt: closingNotesBankDebt,
      saleLeasebackDebt: openingBs.saleLeasebackDebt,
      leaseLiabilities: closingLeaseLiab,
      otherNonCurrentLiabilities: openingBs.otherNonCurrentLiabilities,
      totalLiabilities: closingTotalLiabilities,

      paidInCapitalAndApic: closingApic,
      retainedEarnings: closingRetainedEarnings,
      otherEquityAndOci: openingBs.otherEquityAndOci,
      totalEquity: closingTotalEquity,

      nolBalance: closingNol,
    };

    currentBs = closingBs;

    const stepPnl: NumericStepPnl = {
      revenue: stepRevenue,
      cogs: stepGaapCogs,
      grossProfit: stepGrossProfit,
      rdExpense: stepGaapRd,
      sgaExpense: stepGaapSga,
      impairmentExpense: 0,
      operatingIncome: stepOperatingIncome,
      interestIncome: stepInterestIncome,
      debtInterestExpense: stepDebtInterest,
      penaltyOverdraftInterest: stepPenaltyInterest,
      leaseInterestExpense: leaseFinanceInterestBelowEbit,
      otherNonOpIncome: stepOtherNonOp,
      ebt: stepEbt,
      nolUtilized,
      nolAdded,
      incomeTaxExpense: stepIncomeTax,
      netIncome: stepNetIncome,
      daPpe: stepDaPpe,
      amortIntangibles: stepAmortIntangibles,
      amortRou: stepAmortRou,
      sbcExpense: stepSbc,
    };

    const stepCf: NumericStepCf = {
      gaapOcf: stepGaapOcf,
      workingCapitalCashChange: wcCashChange,
      usGaapLeasePrincipalAdj,
      capex: totalStepCapex,
      intangiblesAcq: stepIntangiblesAcq,
      cfiTotal: stepCfi,
      debtIssued: stepDebtIssued,
      debtRepaid: stepDebtRepaid,
      equityIssued: stepEquityIssued,
      dividendsPaid: stepDividendsPaid,
      ifrsLeasePrincipalPaid,
      cffTotal: stepCff,
      netCashChange: stepNetCashChange,
      freeCashFlow: stepFreeCashFlow,
    };

    const postAnchorStep: PostAnchorStepMetrics = {
      stepFraction,
      openingBalanceSheet: openingBs,
      closingBalanceSheet: closingBs,
      incomeStatement: stepPnl,
      cashFlow: stepCf,
      segmentBreakdowns,
      intersegmentRevenueElim: stepElimRev,
      intersegmentCogsElim: stepElimCogs,
      assetClassCapex,
      assetClassDa,
      existingPpeDa,
    };

    // Assemble Full Fiscal Year output (for Stub FY26E: locked 9M26A/2026H1 + modeled Q4E/2026H2E!)
    const periodOutput = buildPostAnchorPeriodOutput(
      periodId,
      isStub,
      acc,
      modelEval,
      postAnchorStep,
    );
    outputs.push(periodOutput);
    byPeriod[periodId] = periodOutput;
  }

  return {
    profile,
    currency: acc.currency,
    scale: acc.monetary_scale,
    anchorDate: acc.anchor_balance_sheet.anchor_date,
    anchorBalanceSheetState: anchorState,
    periods: outputs,
    byPeriod,
  };
}

function readAnchorBalanceSheet(acc: AccountingShard): NumericBalanceSheetState {
  const b = acc.anchor_balance_sheet;
  const cashAndEquivalents = requireAnchorNumber(b.cash_and_equivalents, 'cash_and_equivalents');
  const shortTermInvestments = requireAnchorNumber(b.short_term_investments, 'short_term_investments');
  const accountsReceivable = requireAnchorNumber(b.accounts_receivable, 'accounts_receivable');
  const inventory = requireAnchorNumber(b.inventory, 'inventory');
  const otherCurrentAssets = requireAnchorNumber(b.other_current_assets, 'other_current_assets');
  const ppeNet = requireAnchorNumber(b.ppe_net, 'ppe_net');
  const leaseRouAssets = requireAnchorNumber(b.lease_rou_assets, 'lease_rou_assets');
  const intangiblesAndGoodwill = requireAnchorNumber(b.intangibles_and_goodwill, 'intangibles_and_goodwill');
  const otherNonCurrentAssets = requireAnchorNumber(b.other_non_current_assets, 'other_non_current_assets');
  const totalAssets = requireAnchorNumber(b.total_assets, 'total_assets');

  const accountsPayable = requireAnchorNumber(b.accounts_payable, 'accounts_payable');
  const deferredRevenue = requireAnchorNumber(b.deferred_revenue, 'deferred_revenue');
  const otherCurrentLiabilities = requireAnchorNumber(b.other_current_liabilities, 'other_current_liabilities');
  const notesAndBankDebt = requireAnchorNumber(b.notes_and_bank_debt, 'notes_and_bank_debt');
  const saleLeasebackDebt = requireAnchorNumber(b.sale_leaseback_debt, 'sale_leaseback_debt');
  const leaseLiabilities = requireAnchorNumber(b.lease_liabilities, 'lease_liabilities');
  const otherNonCurrentLiabilities = requireAnchorNumber(
    b.other_non_current_liabilities,
    'other_non_current_liabilities',
  );
  const totalLiabilities = requireAnchorNumber(b.total_liabilities, 'total_liabilities');

  const paidInCapitalAndApic = requireAnchorNumber(b.paid_in_capital_and_apic, 'paid_in_capital_and_apic');
  const retainedEarnings = requireAnchorNumber(b.retained_earnings, 'retained_earnings');
  const otherEquityAndOci = requireAnchorNumber(b.other_equity_and_oci, 'other_equity_and_oci');
  const totalEquity = requireAnchorNumber(b.total_equity, 'total_equity');

  const nolBalance = requireAnchorNumber(acc.tax_and_interest.opening_nol_balance, 'opening_nol_balance');

  const sumAssets =
    cashAndEquivalents +
    shortTermInvestments +
    accountsReceivable +
    inventory +
    otherCurrentAssets +
    ppeNet +
    leaseRouAssets +
    intangiblesAndGoodwill +
    otherNonCurrentAssets;
  const sumLiab =
    accountsPayable +
    deferredRevenue +
    otherCurrentLiabilities +
    notesAndBankDebt +
    saleLeasebackDebt +
    leaseLiabilities +
    otherNonCurrentLiabilities;
  const sumEq = paidInCapitalAndApic + retainedEarnings + otherEquityAndOci;

  const tol = 1e-6 * Math.max(1, totalAssets);
  if (Math.abs(sumAssets - totalAssets) > tol) {
    throw new Error(`Anchor BS 资产分项加总 (${sumAssets}) 与 total_assets (${totalAssets}) 不一致`);
  }
  if (Math.abs(sumLiab - totalLiabilities) > tol) {
    throw new Error(`Anchor BS 负债分项加总 (${sumLiab}) 与 total_liabilities (${totalLiabilities}) 不一致`);
  }
  if (Math.abs(sumEq - totalEquity) > tol) {
    throw new Error(`Anchor BS 权益分项加总 (${sumEq}) 与 total_equity (${totalEquity}) 不一致`);
  }
  if (Math.abs(totalAssets - (totalLiabilities + totalEquity)) > tol) {
    throw new Error(
      `Anchor BS 会计恒等式不成立: Assets (${totalAssets}) != Liabilities (${totalLiabilities}) + Equity (${totalEquity})`,
    );
  }

  return {
    cashAndEquivalents,
    shortTermInvestments,
    accountsReceivable,
    inventory,
    otherCurrentAssets,
    ppeNet,
    leaseRouAssets,
    intangiblesAndGoodwill,
    otherNonCurrentAssets,
    totalAssets,
    accountsPayable,
    deferredRevenue,
    otherCurrentLiabilities,
    notesAndBankDebt,
    saleLeasebackDebt,
    leaseLiabilities,
    otherNonCurrentLiabilities,
    totalLiabilities,
    paidInCapitalAndApic,
    retainedEarnings,
    otherEquityAndOci,
    totalEquity,
    nolBalance,
  };
}

function buildHistoricalPeriodOutput(
  periodId: string,
  acc: AccountingShard,
  hist: AccountingShard['historical_periods'][string],
  modelEval: ModelEvaluationResult,
): AccountingPeriodOutput {
  const rev = cellMetaToTagged(hist.revenue);
  const cogs = cellMetaToTagged(hist.cogs);
  const gp = cellMetaToTagged(hist.gross_profit);
  const rd = cellMetaToTagged(hist.rd_expense);
  const sga = cellMetaToTagged(hist.sga_expense);
  const imp = cellMetaToTagged(hist.impairment_expense);
  const ebit = cellMetaToTagged(hist.operating_income);
  const intInc = cellMetaToTagged(hist.interest_income);
  const intExp = cellMetaToTagged(hist.interest_expense);
  const othInc = cellMetaToTagged(hist.other_non_op_income);
  const tax = cellMetaToTagged(hist.income_tax_expense);
  const ni = cellMetaToTagged(hist.net_income);
  const da = cellMetaToTagged(hist.da_total);
  const sbc = cellMetaToTagged(hist.sbc_expense);

  const ebtCell =
    ni.status === 'ok' && tax.status === 'ok' ? cellOk(ni.value + tax.value) : cellNa('undisclosed');
  const ebitdaCell =
    ebit.status === 'ok' && da.status === 'ok' && sbc.status === 'ok'
      ? cellOk(ebit.value + da.value + sbc.value + (imp.status === 'ok' ? imp.value : 0))
      : cellNa('undisclosed');

  const incomeStatement: IncomeStatement = {
    revenue: rev,
    cogs,
    grossProfit: gp,
    rdExpense: rd,
    sgaExpense: sga,
    impairmentExpense: imp,
    operatingIncome: ebit,
    interestIncome: intInc,
    interestExpense: intExp,
    penaltyOverdraftInterest: cellOk(0),
    leaseFinanceInterest: cellOk(0),
    otherNonOpIncome: othInc,
    ebt: ebtCell,
    incomeTaxExpense: tax,
    netIncome: ni,
    daPpe: da,
    amortIntangibles: cellOk(0),
    amortRou: cellOk(0),
    daTotal: da,
    sbcExpense: sbc,
    adjustedEbitda: ebitdaCell,
  };

  const cashInv = cellMetaToTagged(hist.cash_and_investments);
  const totDebt = cellMetaToTagged(hist.total_debt);
  const totAssets = cellMetaToTagged(hist.total_assets);
  const totLiab = cellMetaToTagged(hist.total_liabilities);
  const totEq = cellMetaToTagged(hist.total_equity);
  const naCell = cellNa('undisclosed');

  const balanceSheet: BalanceSheet = {
    cashAndEquivalents: cashInv,
    shortTermInvestments: cashInv.status === 'ok' ? cellOk(0) : naCell,
    totalCashAndInvestments: cashInv,
    accountsReceivable: naCell,
    inventory: naCell,
    otherCurrentAssets: naCell,
    totalCurrentAssets: naCell,
    ppeNet: naCell,
    leaseRouAssets: naCell,
    intangiblesAndGoodwill: naCell,
    otherNonCurrentAssets: naCell,
    totalAssets: totAssets,
    accountsPayable: naCell,
    deferredRevenue: naCell,
    otherCurrentLiabilities: naCell,
    totalCurrentLiabilities: naCell,
    notesAndBankDebt: totDebt,
    saleLeasebackDebt: totDebt.status === 'ok' ? cellOk(0) : naCell,
    totalDebtPrincipal: totDebt,
    leaseLiabilities: naCell,
    otherNonCurrentLiabilities: naCell,
    totalLiabilities: totLiab,
    paidInCapitalAndApic: naCell,
    retainedEarnings: naCell,
    otherEquityAndOci: naCell,
    totalEquity: totEq,
    nolCarryforwardBalance: naCell,
    externalFundingGap: 0,
  };

  const ocf = cellMetaToTagged(hist.gaap_ocf);
  const capex = cellMetaToTagged(hist.capex);
  const fcf = cellMetaToTagged(hist.fcf);

  const cashFlow: CashFlowStatement = {
    netIncome: ni,
    daAddBack: da,
    impairmentAddBack: imp,
    sbcAddBack: sbc,
    workingCapitalCashChange: naCell,
    usGaapLeasePrincipalAdjustment: cellOk(0),
    gaapOcf: ocf,
    capex,
    intangiblesAcquisitions: cellOk(0),
    cfiTotal: capex.status === 'ok' ? cellOk(-capex.value) : naCell,
    debtIssued: naCell,
    debtRepaid: naCell,
    equityIssued: naCell,
    dividendsPaid: naCell,
    ifrsLeasePrincipalPaid: naCell,
    cffTotal: naCell,
    netCashChange: naCell,
    freeCashFlow: fcf,
  };

  const segments: SegmentPnlBreakdown[] = [];
  let carveRev = 0;
  let carveHasRev = true;
  for (const seg of acc.segments) {
    const sRev = modelEval.getNumberOrNull(seg.revenue_node_id, periodId);
    if (sRev !== null) {
      const sCashCogs = modelEval.getNumberOrNull(seg.cash_cogs_node_id, periodId) ?? 0;
      const sCashRd = modelEval.getNumberOrNull(seg.cash_rd_node_id, periodId) ?? 0;
      const sCashSga = modelEval.getNumberOrNull(seg.cash_sga_node_id, periodId) ?? 0;
      const sSbc = modelEval.getNumberOrNull(seg.sbc_node_id, periodId) ?? 0;
      const gpVal = sRev - sCashCogs;
      const opVal = gpVal - sCashRd - sCashSga - sSbc;
      segments.push({
        segmentId: seg.id,
        label: seg.label,
        includeInCarveout: seg.include_in_carveout,
        revenue: sRev,
        cashCogs: sCashCogs,
        daInCogs: 0,
        gaapCogs: sCashCogs,
        grossProfit: gpVal,
        cashRd: sCashRd,
        cashSga: sCashSga,
        daInOpex: 0,
        sbcExpense: sSbc,
        operatingIncome: opVal,
        capex: 0,
      });
      if (seg.include_in_carveout) carveRev += sRev;
    } else {
      if (seg.include_in_carveout) carveHasRev = false;
    }
  }

  return {
    periodId,
    isHistorical: true,
    isStubPeriod: false,
    hasFullBalanceSheetAnchor: false,
    incomeStatement,
    balanceSheet,
    cashFlow,
    segments,
    intersegmentRevenueElim: acc.eliminations.intersegment_revenue_elim_node_id
      ? (modelEval.getNumberOrNull(acc.eliminations.intersegment_revenue_elim_node_id, periodId) ?? 0)
      : 0,
    intersegmentCogsElim: acc.eliminations.intersegment_cogs_elim_node_id
      ? (modelEval.getNumberOrNull(acc.eliminations.intersegment_cogs_elim_node_id, periodId) ?? 0)
      : 0,
    carveoutSummary: {
      revenue: carveHasRev ? carveRev : null,
      operatingIncome: null,
      capex: null,
    },
    postAnchorStep: null,
  };
}

function buildPostAnchorPeriodOutput(
  periodId: string,
  isStub: boolean,
  acc: AccountingShard,
  modelEval: ModelEvaluationResult,
  step: PostAnchorStepMetrics,
): AccountingPeriodOutput {
  const stepPnl = step.incomeStatement;
  const stepCf = step.cashFlow;
  const bs = step.closingBalanceSheet;

  // On Stub Period (e.g. FY26E = 9M26A + Q4E or 2026H1 + 2026H2E), full-year P&L and OCF/CapEx/FCF
  // sum the locked realized stub statements + modeled post-anchor step!
  const sr = isStub ? acc.stub_realized_statements : undefined;
  const addRealized = (stepVal: number, cell?: CellMetadata): number =>
    stepVal + (cell && cell.value !== null ? cell.value : 0);

  const fyRev = addRealized(stepPnl.revenue, sr?.revenue);
  const fyCogs = addRealized(stepPnl.cogs, sr?.cogs);
  const fyGp = addRealized(stepPnl.grossProfit, sr?.gross_profit);
  const fyRd = addRealized(stepPnl.rdExpense, sr?.rd_expense);
  const fySga = addRealized(stepPnl.sgaExpense, sr?.sga_expense);
  const fyImp = addRealized(stepPnl.impairmentExpense, sr?.impairment_expense);
  const fyEbit = addRealized(stepPnl.operatingIncome, sr?.operating_income);
  const fyIntInc = addRealized(stepPnl.interestIncome, sr?.interest_income);
  const fyIntExp = addRealized(stepPnl.debtInterestExpense, sr?.interest_expense);
  const fyOthInc = addRealized(stepPnl.otherNonOpIncome, sr?.other_non_op_income);
  const fyTax = addRealized(stepPnl.incomeTaxExpense, sr?.income_tax_expense);
  const fyNi = addRealized(stepPnl.netIncome, sr?.net_income);
  const fyDaTotal = addRealized(
    stepPnl.daPpe + stepPnl.amortIntangibles + stepPnl.amortRou,
    sr?.da_total,
  );
  const fySbc = addRealized(stepPnl.sbcExpense, sr?.sbc_expense);
  const fyEbt = fyNi + fyTax;

  const incomeStatement: IncomeStatement = {
    revenue: cellOk(fyRev),
    cogs: cellOk(fyCogs),
    grossProfit: cellOk(fyGp),
    rdExpense: cellOk(fyRd),
    sgaExpense: cellOk(fySga),
    impairmentExpense: cellOk(fyImp),
    operatingIncome: cellOk(fyEbit),
    interestIncome: cellOk(fyIntInc),
    interestExpense: cellOk(fyIntExp),
    penaltyOverdraftInterest: cellOk(stepPnl.penaltyOverdraftInterest),
    leaseFinanceInterest: cellOk(stepPnl.leaseInterestExpense),
    otherNonOpIncome: cellOk(fyOthInc),
    ebt: cellOk(fyEbt),
    incomeTaxExpense: cellOk(fyTax),
    netIncome: cellOk(fyNi),
    daPpe: cellOk(addRealized(stepPnl.daPpe, sr?.da_total)),
    amortIntangibles: cellOk(stepPnl.amortIntangibles),
    amortRou: cellOk(stepPnl.amortRou),
    daTotal: cellOk(fyDaTotal),
    sbcExpense: cellOk(fySbc),
    adjustedEbitda: cellOk(fyEbit + fyDaTotal + fySbc + fyImp),
  };

  // Cash is the SOLE balancing item: when cash < 0, emit constrained('funding_gap')!
  const externalFundingGap = bs.cashAndEquivalents < -1e-9 ? -bs.cashAndEquivalents : 0;
  const cashCell: TaggedCell =
    externalFundingGap > 0
      ? cellConstrained(
          bs.cashAndEquivalents,
          'funding_gap',
          'c_cash_funding_gap',
          bs.cashAndEquivalents,
        )
      : cellOk(bs.cashAndEquivalents);

  const totalCurrentAssets =
    bs.cashAndEquivalents +
    bs.shortTermInvestments +
    bs.accountsReceivable +
    bs.inventory +
    bs.otherCurrentAssets;
  const totalCurrentLiabilities =
    bs.accountsPayable + bs.deferredRevenue + bs.otherCurrentLiabilities;

  const balanceSheet: BalanceSheet = {
    cashAndEquivalents: cashCell,
    shortTermInvestments: cellOk(bs.shortTermInvestments),
    totalCashAndInvestments:
      externalFundingGap > 0 && bs.cashAndEquivalents + bs.shortTermInvestments < 0
        ? cellConstrained(
            bs.cashAndEquivalents + bs.shortTermInvestments,
            'funding_gap',
            'c_cash_funding_gap',
            bs.cashAndEquivalents + bs.shortTermInvestments,
          )
        : cellOk(bs.cashAndEquivalents + bs.shortTermInvestments),
    accountsReceivable: cellOk(bs.accountsReceivable),
    inventory: cellOk(bs.inventory),
    otherCurrentAssets: cellOk(bs.otherCurrentAssets),
    totalCurrentAssets: cellOk(totalCurrentAssets),
    ppeNet: cellOk(bs.ppeNet),
    leaseRouAssets: cellOk(bs.leaseRouAssets),
    intangiblesAndGoodwill: cellOk(bs.intangiblesAndGoodwill),
    otherNonCurrentAssets: cellOk(bs.otherNonCurrentAssets),
    totalAssets: cellOk(bs.totalAssets),

    accountsPayable: cellOk(bs.accountsPayable),
    deferredRevenue: cellOk(bs.deferredRevenue),
    otherCurrentLiabilities: cellOk(bs.otherCurrentLiabilities),
    totalCurrentLiabilities: cellOk(totalCurrentLiabilities),
    notesAndBankDebt: cellOk(bs.notesAndBankDebt),
    saleLeasebackDebt: cellOk(bs.saleLeasebackDebt),
    totalDebtPrincipal: cellOk(bs.notesAndBankDebt + bs.saleLeasebackDebt),
    leaseLiabilities: cellOk(bs.leaseLiabilities),
    otherNonCurrentLiabilities: cellOk(bs.otherNonCurrentLiabilities),
    totalLiabilities: cellOk(bs.totalLiabilities),

    paidInCapitalAndApic: cellOk(bs.paidInCapitalAndApic),
    retainedEarnings: cellOk(bs.retainedEarnings),
    otherEquityAndOci: cellOk(bs.otherEquityAndOci),
    totalEquity: cellOk(bs.totalEquity),

    nolCarryforwardBalance: cellOk(bs.nolBalance),
    externalFundingGap,
  };

  const fyOcf = addRealized(stepCf.gaapOcf, sr?.gaap_ocf);
  const fyCapex = addRealized(stepCf.capex, sr?.capex);
  const fyFcf = fyOcf - fyCapex;

  const cashFlow: CashFlowStatement = {
    netIncome: cellOk(fyNi),
    daAddBack: cellOk(fyDaTotal),
    impairmentAddBack: cellOk(fyImp),
    sbcAddBack: cellOk(fySbc),
    workingCapitalCashChange: cellOk(stepCf.workingCapitalCashChange),
    usGaapLeasePrincipalAdjustment: cellOk(stepCf.usGaapLeasePrincipalAdj),
    gaapOcf: cellOk(fyOcf),
    capex: cellOk(fyCapex),
    intangiblesAcquisitions: cellOk(stepCf.intangiblesAcq),
    cfiTotal: cellOk(-fyCapex - stepCf.intangiblesAcq),
    debtIssued: cellOk(stepCf.debtIssued),
    debtRepaid: cellOk(stepCf.debtRepaid),
    equityIssued: cellOk(stepCf.equityIssued),
    dividendsPaid: cellOk(stepCf.dividendsPaid),
    ifrsLeasePrincipalPaid: cellOk(stepCf.ifrsLeasePrincipalPaid),
    cffTotal: cellOk(stepCf.cffTotal),
    netCashChange: cellOk(stepCf.netCashChange),
    freeCashFlow: cellOk(fyFcf),
  };

  // Full-year segment breakdowns (adding locked stub realized segment revenues/costs on stub year)
  const fullSegments: SegmentPnlBreakdown[] = isStub
    ? acc.segments.map((seg, idx) => {
        const stSeg = step.segmentBreakdowns[idx]!;
        const fullRev = modelEval.getNumberOrNull(seg.revenue_node_id, periodId) ?? stSeg.revenue;
        const fullCashCogs = modelEval.getNumberOrNull(seg.cash_cogs_node_id, periodId) ?? stSeg.cashCogs;
        const fullCashRd = modelEval.getNumberOrNull(seg.cash_rd_node_id, periodId) ?? stSeg.cashRd;
        const fullCashSga = modelEval.getNumberOrNull(seg.cash_sga_node_id, periodId) ?? stSeg.cashSga;
        const fullSbc = modelEval.getNumberOrNull(seg.sbc_node_id, periodId) ?? stSeg.sbcExpense;
        // Allocate locked 9M26A/2026H1 D&A across segments proportionally to asset/existing weights
        const realizedDa = sr?.da_total.value ?? 0;
        const stepTotDa = Math.max(
          1e-9,
          step.segmentBreakdowns.reduce((s, b) => s + b.daInCogs + b.daInOpex, 0),
        );
        const segDaShare = (stSeg.daInCogs + stSeg.daInOpex) / stepTotDa;
        const fullDaCogs = stSeg.daInCogs + realizedDa * segDaShare;
        const fullGaapCogs = fullCashCogs + fullDaCogs;
        const fullGp = fullRev - fullGaapCogs;
        const fullEbit = fullGp - fullCashRd - fullCashSga - stSeg.daInOpex - fullSbc;
        let fullSegCapex = 0;
        for (const aid of seg.da_allocation_asset_ids) {
          const ac = acc.asset_classes.find((a) => a.id === aid);
          if (ac) {
            fullSegCapex += modelEval.getNumberOrNull(ac.capex_node_id, periodId) ?? 0;
          }
        }
        return {
          segmentId: seg.id,
          label: seg.label,
          includeInCarveout: seg.include_in_carveout,
          revenue: fullRev,
          cashCogs: fullCashCogs,
          daInCogs: fullDaCogs,
          gaapCogs: fullGaapCogs,
          grossProfit: fullGp,
          cashRd: fullCashRd,
          cashSga: fullCashSga,
          daInOpex: stSeg.daInOpex,
          sbcExpense: fullSbc,
          operatingIncome: fullEbit,
          capex: fullSegCapex,
        };
      })
    : [...step.segmentBreakdowns];

  const fyElimRev = acc.eliminations.intersegment_revenue_elim_node_id
    ? (modelEval.getNumberOrNull(acc.eliminations.intersegment_revenue_elim_node_id, periodId) ?? 0)
    : 0;
  const fyElimCogs = acc.eliminations.intersegment_cogs_elim_node_id
    ? (modelEval.getNumberOrNull(acc.eliminations.intersegment_cogs_elim_node_id, periodId) ?? 0)
    : 0;

  let carveRev = fyElimRev;
  let carveEbit = fyElimRev - fyElimCogs;
  let carveCapex = 0;
  for (const s of fullSegments) {
    if (s.includeInCarveout) {
      carveRev += s.revenue;
      carveEbit += s.operatingIncome;
      carveCapex += s.capex;
    }
  }

  return {
    periodId,
    isHistorical: false,
    isStubPeriod: isStub,
    hasFullBalanceSheetAnchor: true,
    incomeStatement,
    balanceSheet,
    cashFlow,
    segments: fullSegments,
    intersegmentRevenueElim: fyElimRev,
    intersegmentCogsElim: fyElimCogs,
    carveoutSummary: {
      revenue: carveRev,
      operatingIncome: carveEbit,
      capex: carveCapex,
    },
    postAnchorStep: step,
  };
}
