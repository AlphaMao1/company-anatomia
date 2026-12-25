import { ModelEvaluationResult } from '../engine/compiler.js';
import { parseExpression } from '../engine/parser.js';
import { FormulaCompileError } from '../engine/quantity.js';
import { cellConstrained, cellNa, cellOk, TaggedCell } from '../engine/types.js';
import { CellMetadata } from '../schema/cell.js';
import { AccountingProfile, MetaJson } from '../schema/meta.js';
import { AccountingShard, AnyModelNode } from '../schema/model.js';

/**
 * Built-in Minimal Complete 3-Statement Accounting Kernel (A-09 & A-15):
 * - Enforces strict unit, currency, and scale matching between DSL nodes and accounting.json (I2);
 * - Consumes unified asset-pool vintage() D&A nodes directly from DSL (single source of truth with S5, B5);
 * - Uses Pack-declared sbc_expense_split across COGS / R&D / SG&A (zero hardcoded 60/40, I1);
 * - Maintains BOTH 100% closed post-anchor stub step Cash Flow AND 100% closed Full-Year Cash Flow (B4);
 * - Explicitly tracks Other Operating Income/Restructuring inside EBIT and Minority Interest (NCI)
 *   across IS and BS Equity so S4 Sankey & Segment Profit Waterfall close with ZERO residual plug (B3, I4).
 */

export interface SegmentPnlBreakdown {
  readonly segmentId: string;
  readonly label: string;
  readonly isIntersegmentSupplier: boolean;
  readonly includeInCarveout: boolean;
  readonly revenue: number;
  readonly externalRevenue: number;
  readonly cashCogs: number;
  readonly daInCogs: number;
  readonly sbcInCogs: number;
  readonly gaapCogs: number;
  readonly grossProfit: number;
  readonly cashRd: number;
  readonly sbcInRd: number;
  readonly gaapRd: number;
  readonly cashSga: number;
  readonly daInOpex: number;
  readonly sbcInSga: number;
  readonly gaapSga: number;
  readonly otherOperatingIncomeNet: number;
  readonly sbcExpense: number;
  readonly operatingIncome: number;
  readonly capex: number;
  readonly workingCapitalCashChange: number;
}

export interface IncomeStatement {
  readonly revenue: TaggedCell;
  readonly cogs: TaggedCell;
  readonly grossProfit: TaggedCell;
  readonly rdExpense: TaggedCell;
  readonly sgaExpense: TaggedCell;
  readonly impairmentExpense: TaggedCell;
  readonly otherOperatingIncomeNet: TaggedCell;
  readonly operatingIncome: TaggedCell;
  readonly interestIncome: TaggedCell;
  readonly interestExpense: TaggedCell;
  readonly penaltyOverdraftInterest: TaggedCell;
  readonly leaseFinanceInterest: TaggedCell;
  readonly otherNonOpIncome: TaggedCell;
  readonly ebt: TaggedCell;
  readonly incomeTaxExpense: TaggedCell;
  readonly netIncome: TaggedCell;
  readonly minorityInterestIncome: TaggedCell;
  readonly netIncomeAttributableToParent: TaggedCell;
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
  readonly nonControllingInterest: TaggedCell;
  readonly totalEquity: TaggedCell;

  // Memos
  readonly nolCarryforwardBalance: TaggedCell;
  readonly externalFundingGap: number;
}

export interface CashFlowStatement {
  readonly openingCash: TaggedCell;
  readonly closingCash: TaggedCell;
  readonly cashFlowBasisRestrictedOffset: number;

  readonly netIncome: TaggedCell;
  readonly daAddBack: TaggedCell;
  readonly impairmentAddBack: TaggedCell;
  readonly sbcAddBack: TaggedCell;
  readonly workingCapitalCashChange: TaggedCell;
  readonly usGaapLeasePrincipalAdjustment: TaggedCell;
  readonly gaapOcf: TaggedCell;

  readonly capex: TaggedCell; // Positive magnitude
  readonly intangiblesAcquisitions: TaggedCell;
  readonly otherInvestingCashFlow: TaggedCell;
  readonly cfiTotal: TaggedCell; // Signed net investing cash flow

  readonly debtIssued: TaggedCell;
  readonly debtRepaid: TaggedCell;
  readonly equityIssued: TaggedCell;
  readonly dividendsPaid: TaggedCell;
  readonly ifrsLeasePrincipalPaid: TaggedCell;
  readonly otherFinancingCashFlow: TaggedCell;
  readonly cffTotal: TaggedCell; // Signed net financing cash flow

  readonly fxEffectOnCash: TaggedCell;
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
  readonly corporateUnallocatedEbitAdjustment: number;
  readonly assetClassCapex: Readonly<Record<string, number>>;
  readonly assetClassDa: Readonly<Record<string, number>>;
}

export interface ProductLineGrossProfitEntry {
  readonly segmentId: string;
  readonly label: string;
  readonly grossProfit: number;
}

export interface AccountingPeriodOutput {
  readonly periodId: string;
  readonly isHistorical: boolean;
  readonly isStubPeriod: boolean;
  readonly hasFullBalanceSheetAnchor: boolean;
  readonly profitWaterfallMode: 'segment_ebit' | 'product_line_gross_profit_bridge';
  readonly segmentEbitDisclosed: boolean;
  readonly undisclosedSegmentIds: readonly string[];
  readonly productLineGrossProfits: readonly ProductLineGrossProfitEntry[];
  readonly corporateUnallocatedEbitAdjustment: number;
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
  nonControllingInterest: number;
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
  otherOperatingIncomeNet: number;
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
  minorityInterestIncome: number;
  netIncomeAttributableToParent: number;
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

function cellMetaToTagged(c: CellMetadata | undefined, fallbackZero: boolean = false): TaggedCell {
  if (!c) {
    return fallbackZero ? cellOk(0) : cellNa('undisclosed');
  }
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

/**
 * Enforces strict unit, currency, and scale matching between DSL nodes and accounting.json (I2 & N6).
 * Prevents any $M (1e6) or 万元 (1e4) node from silently entering a $B (1e9) or 亿元 (1e8) accounting kernel!
 */
export function validateAccountingNodeBindings(
  acc: AccountingShard,
  getNodeSpec: (
    nodeId: string,
  ) =>
    | (Pick<Exclude<AnyModelNode, { kind: 'qualitative' }>, 'id' | 'unit' | 'scale' | 'currency'> & {
        kind?: AnyModelNode['kind'];
        forecast_expr?: string;
        stub_expr?: string;
        stub_remainder_expr?: string;
        period_expressions?: Readonly<Record<string, string>>;
      })
    | undefined,
): void {
  const checkMonetary = (nodeId: string | undefined, role: string) => {
    if (!nodeId) return;
    const spec = getNodeSpec(nodeId);
    if (!spec) {
      throw new FormulaCompileError(
        'unknown_accounting_node',
        `accounting.json (${role}) 引用了不存在的定量节点 "${nodeId}"`,
      );
    }
    if (
      spec.unit !== 'currency' ||
      spec.currency !== acc.currency ||
      Math.abs(spec.scale - acc.monetary_scale) > 1e-6
    ) {
      throw new FormulaCompileError(
        'accounting_unit_scale_mismatch',
        `会计内核量纲/币种不匹配 (${role} -> "${nodeId}"): 节点声明为 unit="${spec.unit}", currency="${spec.currency}", scale=${spec.scale}，但 accounting.json 要求 currency="${acc.currency}", monetary_scale=${acc.monetary_scale}`,
      );
    }
  };

  const checkNonMonetary = (
    nodeId: string | undefined,
    allowedUnits: readonly string[],
    role: string,
  ) => {
    if (!nodeId) return;
    const spec = getNodeSpec(nodeId);
    if (!spec) {
      throw new FormulaCompileError(
        'unknown_accounting_node',
        `accounting.json (${role}) 引用了不存在的定量节点 "${nodeId}"`,
      );
    }
    if (spec.currency !== null || Math.abs(spec.scale - 1) > 1e-6 || !allowedUnits.includes(spec.unit)) {
      throw new FormulaCompileError(
        'accounting_unit_scale_mismatch',
        `会计内核参数量纲不匹配 (${role} -> "${nodeId}"): 期望无币种 unit∈[${allowedUnits.join(',')}] scale=1，实际为 unit="${spec.unit}", currency="${spec.currency}", scale=${spec.scale}`,
      );
    }
  };

  for (const seg of acc.segments) {
    checkMonetary(seg.revenue_node_id, `segments[${seg.id}].revenue_node_id`);
    checkMonetary(seg.cash_cogs_node_id, `segments[${seg.id}].cash_cogs_node_id`);
    checkMonetary(seg.cash_rd_node_id, `segments[${seg.id}].cash_rd_node_id`);
    checkMonetary(seg.cash_sga_node_id, `segments[${seg.id}].cash_sga_node_id`);
    checkMonetary(seg.sbc_node_id, `segments[${seg.id}].sbc_node_id`);
  }

  checkMonetary(acc.eliminations.intersegment_revenue_elim_node_id, 'eliminations.intersegment_revenue');
  checkMonetary(acc.eliminations.intersegment_cogs_elim_node_id, 'eliminations.intersegment_cogs');

  const seenAnchorNbvDrivers = new Set<string>();
  for (const ac of acc.asset_classes) {
    checkMonetary(ac.capex_node_id, `asset_classes[${ac.id}].capex_node_id`);
    checkMonetary(ac.da_node_id, `asset_classes[${ac.id}].da_node_id`);
    checkMonetary(ac.anchor_nbv_driver_id, `asset_classes[${ac.id}].anchor_nbv_driver_id`);
    checkNonMonetary(ac.useful_life_node_id, ['year', 'years', '1'], `asset_classes[${ac.id}].useful_life`);
    checkNonMonetary(
      ac.anchor_rem_factor_driver_id,
      ['1'],
      `asset_classes[${ac.id}].anchor_rem_factor_driver_id`,
    );

    if (seenAnchorNbvDrivers.has(ac.anchor_nbv_driver_id)) {
      throw new FormulaCompileError(
        'accounting_unit_scale_mismatch',
        `资产类别 "${ac.id}" 重复绑定了已被其他资产池占用的 anchor_nbv_driver_id="${ac.anchor_nbv_driver_id}"`,
      );
    }
    seenAnchorNbvDrivers.add(ac.anchor_nbv_driver_id);

    // NB4 Complete Structural AST Proof (closes V1-V14):
    // 1. da_node_id MUST NOT define ANY period_expressions (forbids forecast bypasses V9-V11);
    // 2. forecast_expr, stub_remainder_expr, and stub_expr (if present) MUST EACH be a single top-level
    //    5-argument vintage(capex_node_id, useful_life_node_id, max_span, anchor_nbv_driver_id, anchor_rem_factor_driver_id)
    //    where arg #4 and arg #5 are exact pure Identifier tokens matching the declared driver IDs!
    const daSpec = getNodeSpec(ac.da_node_id);
    if (daSpec && daSpec.period_expressions && Object.keys(daSpec.period_expressions).length > 0) {
      throw new FormulaCompileError(
        'accounting_unit_scale_mismatch',
        `资产类别 "${ac.id}" 折旧节点 "${ac.da_node_id}" 严禁配置 period_expressions 分年覆盖公式（发现期间: [${Object.keys(daSpec.period_expressions).join(', ')}]，防绕过统一 vintage 折旧证明）`,
      );
    }
    const assertExactVintageAst = (
      expr: string | undefined,
      exprField: string,
      required: boolean = false,
    ) => {
      if (typeof expr !== 'string' || expr.trim().length === 0) {
        if (required) {
          throw new FormulaCompileError(
            'accounting_unit_scale_mismatch',
            `资产类别 "${ac.id}" 折旧节点 "${ac.da_node_id}.${exprField}" 缺失必需的 vintage(...) 表达式`,
          );
        }
        return;
      }
      const ast = parseExpression(expr);
      if (ast.type !== 'CallExpr' || ast.callee !== 'vintage') {
        throw new FormulaCompileError(
          'accounting_unit_scale_mismatch',
          `资产类别 "${ac.id}" 折旧节点 "${ac.da_node_id}.${exprField}" 顶层必须为单个 vintage(...) 调用（严禁附加死引用或乘数项）`,
        );
      }
      if (ast.args.length !== 5) {
        throw new FormulaCompileError(
          'accounting_unit_scale_mismatch',
          `资产类别 "${ac.id}" 折旧节点 "${ac.da_node_id}.${exprField}" 的 vintage() 必须严格为 5 参调用（含第 4 参 "${ac.anchor_nbv_driver_id}" 与第 5 参 "${ac.anchor_rem_factor_driver_id}"，当前 ${ast.args.length} 参）`,
        );
      }
      const [argCapex, argLife, argSpan, argAnchor, argRemFactor] = ast.args;
      if (argCapex?.type !== 'Identifier' || argCapex.name !== ac.capex_node_id) {
        throw new FormulaCompileError(
          'accounting_unit_scale_mismatch',
          `资产类别 "${ac.id}" ${ac.da_node_id}.${exprField} vintage() 第 1 参必须为 "${ac.capex_node_id}"`,
        );
      }
      if (argLife?.type !== 'Identifier' || argLife.name !== ac.useful_life_node_id) {
        throw new FormulaCompileError(
          'accounting_unit_scale_mismatch',
          `资产类别 "${ac.id}" ${ac.da_node_id}.${exprField} vintage() 第 2 参必须为 "${ac.useful_life_node_id}"`,
        );
      }
      if (argSpan?.type !== 'NumberLiteral' || argSpan.value !== ac.max_span) {
        throw new FormulaCompileError(
          'accounting_unit_scale_mismatch',
          `资产类别 "${ac.id}" ${ac.da_node_id}.${exprField} vintage() 第 3 参 max_span 必须为 ${ac.max_span}`,
        );
      }
      if (argAnchor?.type !== 'Identifier' || argAnchor.name !== ac.anchor_nbv_driver_id) {
        throw new FormulaCompileError(
          'accounting_unit_scale_mismatch',
          `资产类别 "${ac.id}" ${ac.da_node_id}.${exprField} vintage() 第 4 参必须为纯标识符 "${ac.anchor_nbv_driver_id}"（严禁乘数、加和或替换）`,
        );
      }
      if (
        argRemFactor?.type !== 'Identifier' ||
        argRemFactor.name !== ac.anchor_rem_factor_driver_id
      ) {
        throw new FormulaCompileError(
          'accounting_unit_scale_mismatch',
          `资产类别 "${ac.id}" ${ac.da_node_id}.${exprField} vintage() 第 5 参必须为纯标识符 "${ac.anchor_rem_factor_driver_id}"（严禁常数或表达式倍率篡改）`,
        );
      }
    };
    if (daSpec) {
      assertExactVintageAst(daSpec.forecast_expr, 'forecast_expr', true);
      assertExactVintageAst(daSpec.stub_remainder_expr, 'stub_remainder_expr', false);
      assertExactVintageAst(daSpec.stub_expr, 'stub_expr', false);
    }
  }

  checkNonMonetary(acc.working_capital.dso_node_id, ['day', 'days', '1'], 'working_capital.dso');
  checkNonMonetary(acc.working_capital.dio_node_id, ['day', 'days', '1'], 'working_capital.dio');
  checkNonMonetary(acc.working_capital.dpo_node_id, ['day', 'days', '1'], 'working_capital.dpo');
  if (acc.working_capital.capex_ap_days_node_id) {
    checkNonMonetary(
      acc.working_capital.capex_ap_days_node_id,
      ['day', 'days', '1'],
      'working_capital.capex_ap_days',
    );
  }

  checkNonMonetary(acc.tax_and_interest.effective_tax_rate_node_id, ['%'], 'tax_and_interest.effective_tax_rate');
  checkNonMonetary(acc.tax_and_interest.cash_yield_rate_node_id, ['%'], 'tax_and_interest.cash_yield_rate');
  checkNonMonetary(acc.tax_and_interest.debt_interest_rate_node_id, ['%'], 'tax_and_interest.debt_interest_rate');
  checkNonMonetary(acc.tax_and_interest.penalty_overdraft_rate_node_id, ['%'], 'tax_and_interest.penalty_rate');
  checkMonetary(acc.tax_and_interest.other_operating_income_node_id, 'tax_and_interest.other_operating_income');
  checkMonetary(acc.tax_and_interest.other_non_op_income_node_id, 'tax_and_interest.other_non_op_income');
  checkMonetary(acc.tax_and_interest.minority_interest_node_id, 'tax_and_interest.minority_interest');

  const checkRoll = (roll: AccountingShard['bridge_items']['deferred_revenue']['roll'], where: string) => {
    if (roll.mode === 'ratio_of') {
      checkMonetary(roll.driver_node_id, `${where}.driver_node_id`);
    } else if (roll.mode === 'schedule') {
      checkMonetary(roll.additions_node_id, `${where}.additions_node_id`);
      checkMonetary(roll.reductions_node_id, `${where}.reductions_node_id`);
    }
  };
  checkRoll(acc.bridge_items.intangibles_goodwill.roll, 'bridge_items.intangibles_goodwill');
  checkRoll(acc.bridge_items.deferred_revenue.roll, 'bridge_items.deferred_revenue');
  checkRoll(acc.bridge_items.lease_rou_and_liab.roll, 'bridge_items.lease_rou_and_liab');
  checkRoll(acc.bridge_items.sbc.roll, 'bridge_items.sbc');
  checkRoll(acc.bridge_items.financing_and_dividends.roll, 'bridge_items.financing_and_dividends');

  const fin = acc.bridge_items.financing_and_dividends;
  checkMonetary(fin.debt_issuance_node_id, 'financing.debt_issuance');
  checkMonetary(fin.debt_repayment_node_id, 'financing.debt_repayment');
  checkMonetary(fin.equity_issuance_node_id, 'financing.equity_issuance');
  checkMonetary(fin.dividends_paid_node_id, 'financing.dividends_paid');
}

interface SegmentWcState {
  ar: number;
  inv: number;
  ap: number;
  defRev: number;
}

/**
 * Executes the deterministic 3-Statement Accounting Kernel over a ModelEvaluationResult.
 */
export function runAccountingKernel(
  meta: MetaJson,
  acc: AccountingShard,
  modelEval: ModelEvaluationResult,
): AccountingKernelResult {
  // Enforce strict unit/currency/scale validation on every referenced node (I2 & N6)
  validateAccountingNodeBindings(acc, (nodeId) => modelEval.nodeMetaById.get(nodeId)?.node);

  const profile = meta.accounting_profile;
  const fiscalYears = meta.calendar.fiscal_years;
  const actualIdx = fiscalYears.indexOf(meta.calendar.actual_through);
  const stub = meta.calendar.stub_period;
  const stubIdx = stub ? fiscalYears.indexOf(stub.period_id) : -1;

  const anchorState = readAnchorBalanceSheet(acc);
  const sbcSplit = acc.sbc_expense_split;

  // Restricted cash offset between Cash Flow Statement cash basis (e.g. ASC 230 Cash & Restricted Cash)
  // and Balance Sheet unrestricted cash_and_equivalents (0 when identical, e.g. $2.092B for SpaceX)
  const sr = acc.stub_realized_statements;
  const restrictedCashCfOffset =
    sr && sr.ending_cash_cf_basis.value !== null
      ? sr.ending_cash_cf_basis.value - anchorState.cashAndEquivalents
      : 0;

  let currentBs: NumericBalanceSheetState = { ...anchorState };
  const outputs: AccountingPeriodOutput[] = [];
  const byPeriod: Record<string, AccountingPeriodOutput> = {};

  const readFlowForStep = (
    nodeId: string,
    periodId: string,
    isStub: boolean,
    remFrac: number,
  ): number => {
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

  // Initialize decoupled per-segment working capital balances at the Anchor BS date (B8.1)
  // Using locked realized segment shares (invariant to forecast sliders!) so changing AI sliders
  // NEVER alters Space or Connectivity opening working capital!
  const segWcStates = new Map<string, SegmentWcState>();
  const defRoll = acc.bridge_items.deferred_revenue.roll;
  const segIds = acc.segments.map((s) => s.id);
  const realizedSegMap = new Map((sr?.realized_segments ?? []).map((rs) => [rs.segment_id, rs]));
  let anchorRevWeights: number[];
  let anchorCogsWeights: number[];
  let anchorApWeights: number[];

  if (realizedSegMap.size === acc.segments.length) {
    const rRevs = acc.segments.map((s) => Math.max(0, realizedSegMap.get(s.id)?.revenue.value ?? 0));
    const rCogs = acc.segments.map((s) => Math.max(0, realizedSegMap.get(s.id)?.gaap_cogs.value ?? 0));
    const rCapex = acc.segments.map((s) => Math.max(0, realizedSegMap.get(s.id)?.capex.value ?? 0));
    const rRevSum = rRevs.reduce((a, b) => a + b, 0);
    const rCogsSum = rCogs.reduce((a, b) => a + b, 0);
    anchorRevWeights =
      rRevSum > 0 ? rRevs.map((v) => v / rRevSum) : acc.segments.map(() => 1 / acc.segments.length);
    anchorCogsWeights =
      rCogsSum > 0 ? rCogs.map((v) => v / rCogsSum) : anchorRevWeights;

    // Weight opening anchor AP using immutable realized segment COGS * base DPO + CapEx * base CapEx-AP-days
    // (100% invariant to forecast slider overrides so B8 zero cross-talk holds, while eliminating
    //  artificial inter-segment Q4E working-capital swings when anchor AP includes CapEx payables!)
    const dpoNodeMeta = modelEval.nodeMetaById.get(acc.working_capital.dpo_node_id)?.node;
    const capexApNodeMeta = acc.working_capital.capex_ap_days_node_id
      ? modelEval.nodeMetaById.get(acc.working_capital.capex_ap_days_node_id)?.node
      : undefined;
    const firstPostPeriodId = fiscalYears[actualIdx + 1] ?? fiscalYears[0]!;
    const baseDpoDays =
      dpoNodeMeta && dpoNodeMeta.kind === 'driver'
        ? Math.max(0, dpoNodeMeta.default_value)
        : Math.max(0, readLevelAtPeriod(acc.working_capital.dpo_node_id, firstPostPeriodId));
    const baseCapexApDays =
      capexApNodeMeta && capexApNodeMeta.kind === 'driver'
        ? Math.max(0, capexApNodeMeta.default_value)
        : acc.working_capital.capex_ap_days_node_id
          ? Math.max(
              0,
              readLevelAtPeriod(acc.working_capital.capex_ap_days_node_id, firstPostPeriodId),
            )
          : 0;
    if (baseCapexApDays > 0) {
      const rApProxies = acc.segments.map(
        (_, i) => rCogs[i]! * baseDpoDays + rCapex[i]! * baseCapexApDays,
      );
      const rApSum = rApProxies.reduce((a, b) => a + b, 0);
      anchorApWeights = rApSum > 0 ? rApProxies.map((v) => v / rApSum) : anchorCogsWeights;
    } else {
      anchorApWeights = anchorCogsWeights;
    }
  } else {
    anchorRevWeights = acc.segments.map(() => 1 / acc.segments.length);
    anchorCogsWeights = anchorRevWeights;
    anchorApWeights = anchorCogsWeights;
  }

  acc.segments.forEach((seg, idx) => {
    let defShare = anchorRevWeights[idx]!;
    if (defRoll.mode === 'ratio_of') {
      const matchIdx = acc.segments.findIndex((s) => s.revenue_node_id === defRoll.driver_node_id);
      if (matchIdx !== -1) {
        defShare = matchIdx === idx ? 1 : 0;
      }
    }
    segWcStates.set(seg.id, {
      ar: anchorState.accountsReceivable * anchorRevWeights[idx]!,
      inv: anchorState.inventory * anchorCogsWeights[idx]!,
      ap: anchorState.accountsPayable * anchorApWeights[idx]!,
      defRev: anchorState.deferredRevenue * defShare,
    });
  });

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

    // 2a. Unified Asset Pool CapEx & vintage() D&A directly from DSL nodes (B5 Single Source of Truth!)
    const assetClassCapex: Record<string, number> = {};
    const assetClassDa: Record<string, number> = {};
    let totalStepCapex = 0;
    let stepDaPpe = 0;

    for (const ac of acc.asset_classes) {
      const capexStep = Math.max(
        0,
        readFlowForStep(ac.capex_node_id, periodId, isStub, stepFraction),
      );
      const classDa = Math.max(
        0,
        readFlowForStep(ac.da_node_id, periodId, isStub, stepFraction),
      );
      assetClassCapex[ac.id] = capexStep;
      assetClassDa[ac.id] = classDa;
      totalStepCapex += capexStep;
      stepDaPpe += classDa;
    }

    // 2b. Eliminations & Working Capital days
    const stepElimRev = acc.eliminations.intersegment_revenue_elim_node_id
      ? readFlowForStep(
          acc.eliminations.intersegment_revenue_elim_node_id,
          periodId,
          isStub,
          stepFraction,
        )
      : 0;
    const stepElimCogs = acc.eliminations.intersegment_cogs_elim_node_id
      ? readFlowForStep(
          acc.eliminations.intersegment_cogs_elim_node_id,
          periodId,
          isStub,
          stepFraction,
        )
      : 0;

    const dso = Math.max(0, readLevelAtPeriod(acc.working_capital.dso_node_id, periodId));
    const dio = Math.max(0, readLevelAtPeriod(acc.working_capital.dio_node_id, periodId));
    const dpo = Math.max(0, readLevelAtPeriod(acc.working_capital.dpo_node_id, periodId));
    const capexApDays = acc.working_capital.capex_ap_days_node_id
      ? Math.max(0, readLevelAtPeriod(acc.working_capital.capex_ap_days_node_id, periodId))
      : 0;

    const supplierCount = Math.max(
      1,
      acc.segments.filter((s) => s.is_intersegment_supplier).length,
    );
    const hasExplicitSupplier = acc.segments.some((s) => s.is_intersegment_supplier);

    // 2c. Segment physical flows, GAAP cost split, and decoupled segment NWC
    const segmentBreakdowns: SegmentPnlBreakdown[] = [];
    let stepGrossSegRev = 0;
    let stepCashCogs = 0;
    let stepDaInCogs = 0;
    let stepDaInOpex = 0;
    let stepCashRd = 0;
    let stepCashSga = 0;
    let stepSbc = 0;

    let sumClosingSegAr = 0;
    let sumClosingSegInv = 0;
    let sumClosingSegAp = 0;
    let sumClosingSegDefRev = 0;

    const assetSpecMap = new Map(acc.asset_classes.map((a) => [a.id, a]));
    const defMatchSegIdx =
      defRoll.mode === 'ratio_of'
        ? acc.segments.findIndex((s) => s.revenue_node_id === defRoll.driver_node_id)
        : -1;

    for (let sIdx = 0; sIdx < acc.segments.length; sIdx++) {
      const seg = acc.segments[sIdx]!;
      const rev = readFlowForStep(seg.revenue_node_id, periodId, isStub, stepFraction);
      const cCogs = readFlowForStep(seg.cash_cogs_node_id, periodId, isStub, stepFraction);
      const cRd = readFlowForStep(seg.cash_rd_node_id, periodId, isStub, stepFraction);
      const cSga = readFlowForStep(seg.cash_sga_node_id, periodId, isStub, stepFraction);
      const sbc = readFlowForStep(seg.sbc_node_id, periodId, isStub, stepFraction);

      const elimShare = hasExplicitSupplier
        ? seg.is_intersegment_supplier
          ? 1 / supplierCount
          : 0
        : 1 / segIds.length;
      const extRev = rev + stepElimRev * elimShare;
      const extCashCogs = cCogs + stepElimCogs * elimShare;

      let segDaCogs = 0;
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

      const sbcInCogs = sbc * sbcSplit.cogs;
      const sbcInRd = sbc * sbcSplit.rd;
      const sbcInSga = sbc - sbcInCogs - sbcInRd;

      const gaapCogs = cCogs + segDaCogs + sbcInCogs;
      const gp = rev - gaapCogs;
      const gaapRd = cRd + sbcInRd;
      const gaapSga = cSga + segDaOpex + sbcInSga;
      const ebit = gp - gaapRd - gaapSga;

      // Per-segment decoupled working capital roll-forward
      const prevSegWc = segWcStates.get(seg.id)!;
      const annSegExtRev = extRev / stepFraction;
      const annSegExtCashCogs = Math.max(0, extCashCogs) / stepFraction;
      const annSegCapex = Math.max(0, segCapex) / stepFraction;
      const closeSegAr = annSegExtRev * (dso / 365);
      const closeSegInv = annSegExtCashCogs * (dio / 365);
      const closeSegAp =
        annSegExtCashCogs * (dpo / 365) +
        (capexApDays > 0 ? annSegCapex * (capexApDays / 365) : 0);
      let closeSegDefRev = prevSegWc.defRev;
      if (defRoll.mode === 'ratio_of') {
        if (defMatchSegIdx !== -1) {
          closeSegDefRev =
            defMatchSegIdx === sIdx
              ? Math.max(0, readLevelAtPeriod(defRoll.driver_node_id, periodId) * defRoll.anchor_ratio)
              : 0;
        } else {
          // Consolidated revenue driver: decompose linearly across external segment revenues
          closeSegDefRev = Math.max(0, annSegExtRev * defRoll.anchor_ratio);
        }
      }

      const segWcChange =
        -(closeSegAr - prevSegWc.ar) -
        (closeSegInv - prevSegWc.inv) +
        (closeSegAp - prevSegWc.ap) +
        (closeSegDefRev - prevSegWc.defRev);

      segWcStates.set(seg.id, {
        ar: closeSegAr,
        inv: closeSegInv,
        ap: closeSegAp,
        defRev: closeSegDefRev,
      });

      sumClosingSegAr += closeSegAr;
      sumClosingSegInv += closeSegInv;
      sumClosingSegAp += closeSegAp;
      sumClosingSegDefRev += closeSegDefRev;

      segmentBreakdowns.push({
        segmentId: seg.id,
        label: seg.label,
        isIntersegmentSupplier: seg.is_intersegment_supplier,
        includeInCarveout: seg.include_in_carveout,
        revenue: rev,
        externalRevenue: extRev,
        cashCogs: cCogs,
        daInCogs: segDaCogs,
        sbcInCogs,
        gaapCogs,
        grossProfit: gp,
        cashRd: cRd,
        sbcInRd,
        gaapRd,
        cashSga: cSga,
        daInOpex: segDaOpex,
        sbcInSga,
        gaapSga,
        otherOperatingIncomeNet: 0,
        sbcExpense: sbc,
        operatingIncome: ebit,
        capex: segCapex,
        workingCapitalCashChange: segWcChange,
      });

      stepGrossSegRev += rev;
      stepCashCogs += cCogs;
      stepDaInCogs += segDaCogs;
      stepDaInOpex += segDaOpex;
      stepCashRd += cRd;
      stepCashSga += cSga;
      stepSbc += sbc;
    }

    const stepRevenue = stepGrossSegRev + stepElimRev;
    const stepNetCashCogs = stepCashCogs + stepElimCogs;

    // 2d. Bridge Items: Intangibles & Goodwill, Leases (US_GAAP vs IFRS_HKFRS16)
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
    const closingIntangibles =
      openingBs.intangiblesAndGoodwill + stepIntangiblesAcq - stepAmortIntangibles;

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
    const stepLeaseInterest =
      openingBs.leaseLiabilities * leaseCfg.lease_interest_rate * stepFraction;

    const closingRou = openingBs.leaseRouAssets + stepLeaseAdditions - stepAmortRou;
    const closingLeaseLiab =
      openingBs.leaseLiabilities + stepLeaseAdditions - stepLeasePrincipalPaid;

    const leaseOpexInEbit =
      profile === 'US_GAAP' ? stepAmortRou + stepLeaseInterest : stepAmortRou;
    const leaseFinanceInterestBelowEbit = profile === 'IFRS_HKFRS16' ? stepLeaseInterest : 0;

    const stepSbcInCogs = stepSbc * sbcSplit.cogs;
    const stepSbcInRd = stepSbc * sbcSplit.rd;
    const stepSbcInSga = stepSbc - stepSbcInCogs - stepSbcInRd;

    const stepGaapCogs = stepNetCashCogs + stepDaInCogs + stepSbcInCogs;
    const stepGrossProfit = stepRevenue - stepGaapCogs;
    const stepGaapRd = stepCashRd + stepSbcInRd;
    const stepGaapSga =
      stepCashSga + stepSbcInSga + stepDaInOpex + stepAmortIntangibles + leaseOpexInEbit;
    const stepOtherOperatingIncome = acc.tax_and_interest.other_operating_income_node_id
      ? readFlowForStep(
          acc.tax_and_interest.other_operating_income_node_id,
          periodId,
          isStub,
          stepFraction,
        )
      : 0;
    const stepOperatingIncome =
      stepGrossProfit - stepGaapRd - stepGaapSga + stepOtherOperatingIncome;
    const corporateUnallocatedEbitAdjustment =
      stepOtherOperatingIncome - stepAmortIntangibles - leaseOpexInEbit;

    // 2e. Strictly Opening-Balance Interest & Penalty Overdraft Interest (zero contemporaneous loop!)
    const cashYieldRate =
      readLevelAtPeriod(acc.tax_and_interest.cash_yield_rate_node_id, periodId) / 100;
    const debtIntRate =
      readLevelAtPeriod(acc.tax_and_interest.debt_interest_rate_node_id, periodId) / 100;
    const penaltyRate =
      readLevelAtPeriod(acc.tax_and_interest.penalty_overdraft_rate_node_id, periodId) / 100;

    const openingInvestableCash =
      Math.max(0, openingBs.cashAndEquivalents) + openingBs.shortTermInvestments;
    const openingNegativeCashGap = Math.max(0, -openingBs.cashAndEquivalents);
    const openingTotalDebtPrincipal = openingBs.notesAndBankDebt + openingBs.saleLeasebackDebt;

    const stepInterestIncome = openingInvestableCash * cashYieldRate * stepFraction;
    const stepDebtInterest = openingTotalDebtPrincipal * debtIntRate * stepFraction;
    const stepPenaltyInterest = openingNegativeCashGap * penaltyRate * stepFraction;
    const stepOtherNonOp = acc.tax_and_interest.other_non_op_income_node_id
      ? readFlowForStep(
          acc.tax_and_interest.other_non_op_income_node_id,
          periodId,
          isStub,
          stepFraction,
        )
      : 0;

    const stepEbt =
      stepOperatingIncome +
      stepInterestIncome -
      stepDebtInterest -
      stepPenaltyInterest -
      leaseFinanceInterestBelowEbit +
      stepOtherNonOp;

    // 2f. NOL Carryforward Stock, Income Tax & Minority Interest (NCI)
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
    const stepMinorityInterest = acc.tax_and_interest.minority_interest_node_id
      ? readFlowForStep(
          acc.tax_and_interest.minority_interest_node_id,
          periodId,
          isStub,
          stepFraction,
        )
      : 0;
    const stepParentNetIncome = stepNetIncome - stepMinorityInterest;

    // 2g. Consolidated Working Capital & Deferred Revenue Bridge (reconciled with segment WC)
    const closingAr = sumClosingSegAr;
    const closingInv = sumClosingSegInv;
    const closingAp = sumClosingSegAp;
    let closingDefRev = sumClosingSegDefRev;
    if (defRoll.mode === 'flat') {
      closingDefRev = openingBs.deferredRevenue;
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

    // 2h. Financing & Dividends Bridge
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

    // 2i. Cash Flow Statement (US_GAAP vs IFRS_HKFRS16 strict lease classification!)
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

    // 2j. Closing Balance Sheet — Cash is the SOLE balancing item (zero plug!)
    const closingCash = openingBs.cashAndEquivalents + stepNetCashChange;
    const closingPpe = openingBs.ppeNet + totalStepCapex - stepDaPpe;
    const closingNotesBankDebt = openingBs.notesAndBankDebt + stepDebtIssued - stepDebtRepaid;
    const closingApic = openingBs.paidInCapitalAndApic + stepEquityIssued + stepSbc;
    const closingRetainedEarnings =
      openingBs.retainedEarnings + stepParentNetIncome - stepDividendsPaid;
    const closingNci = openingBs.nonControllingInterest + stepMinorityInterest;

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
      closingApic + closingRetainedEarnings + openingBs.otherEquityAndOci + closingNci;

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
      nonControllingInterest: closingNci,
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
      otherOperatingIncomeNet: stepOtherOperatingIncome,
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
      minorityInterestIncome: stepMinorityInterest,
      netIncomeAttributableToParent: stepParentNetIncome,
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
      corporateUnallocatedEbitAdjustment,
      assetClassCapex,
      assetClassDa,
    };

    const periodOutput = buildPostAnchorPeriodOutput(
      periodId,
      isStub,
      acc,
      modelEval,
      postAnchorStep,
      restrictedCashCfOffset,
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
  const intangiblesAndGoodwill = requireAnchorNumber(
    b.intangibles_and_goodwill,
    'intangibles_and_goodwill',
  );
  const otherNonCurrentAssets = requireAnchorNumber(
    b.other_non_current_assets,
    'other_non_current_assets',
  );
  const totalAssets = requireAnchorNumber(b.total_assets, 'total_assets');

  const accountsPayable = requireAnchorNumber(b.accounts_payable, 'accounts_payable');
  const deferredRevenue = requireAnchorNumber(b.deferred_revenue, 'deferred_revenue');
  const otherCurrentLiabilities = requireAnchorNumber(
    b.other_current_liabilities,
    'other_current_liabilities',
  );
  const notesAndBankDebt = requireAnchorNumber(b.notes_and_bank_debt, 'notes_and_bank_debt');
  const saleLeasebackDebt = requireAnchorNumber(b.sale_leaseback_debt, 'sale_leaseback_debt');
  const leaseLiabilities = requireAnchorNumber(b.lease_liabilities, 'lease_liabilities');
  const otherNonCurrentLiabilities = requireAnchorNumber(
    b.other_non_current_liabilities,
    'other_non_current_liabilities',
  );
  const totalLiabilities = requireAnchorNumber(b.total_liabilities, 'total_liabilities');

  const paidInCapitalAndApic = requireAnchorNumber(
    b.paid_in_capital_and_apic,
    'paid_in_capital_and_apic',
  );
  const retainedEarnings = requireAnchorNumber(b.retained_earnings, 'retained_earnings');
  const otherEquityAndOci = requireAnchorNumber(b.other_equity_and_oci, 'other_equity_and_oci');
  const nonControllingInterest = b.non_controlling_interest
    ? requireAnchorNumber(b.non_controlling_interest, 'non_controlling_interest')
    : 0;
  const totalEquity = requireAnchorNumber(b.total_equity, 'total_equity');

  const nolBalance = requireAnchorNumber(
    acc.tax_and_interest.opening_nol_balance,
    'opening_nol_balance',
  );

  // Note: Schema validation enforces disk JSON integrity at load time, while
  // assertAccountingIdentities (A-15) independently audits anchor BS sum & A === L + E
  // so in-memory negative mutations (e.g. N1) return structured A-15 gate failures.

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
    nonControllingInterest,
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
  const othOpNet = cellMetaToTagged(hist.other_operating_income_net, true);
  const ebit = cellMetaToTagged(hist.operating_income);
  const intInc = cellMetaToTagged(hist.interest_income);
  const intExp = cellMetaToTagged(hist.interest_expense);
  const othInc = cellMetaToTagged(hist.other_non_op_income);
  const tax = cellMetaToTagged(hist.income_tax_expense);
  const ni = cellMetaToTagged(hist.net_income);
  const nci = cellMetaToTagged(hist.minority_interest_income, true);
  const da = cellMetaToTagged(hist.da_total);
  const sbc = cellMetaToTagged(hist.sbc_expense);

  const parentNiCell =
    ni.status === 'ok'
      ? cellOk(ni.value - (nci.status === 'ok' ? nci.value : 0))
      : cellNa('undisclosed');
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
    otherOperatingIncomeNet: othOpNet,
    operatingIncome: ebit,
    interestIncome: intInc,
    interestExpense: intExp,
    penaltyOverdraftInterest: cellOk(0),
    leaseFinanceInterest: cellOk(0),
    otherNonOpIncome: othInc,
    ebt: ebtCell,
    incomeTaxExpense: tax,
    netIncome: ni,
    minorityInterestIncome: nci,
    netIncomeAttributableToParent: parentNiCell,
    daPpe: da,
    amortIntangibles: cellOk(0),
    amortRou: cellOk(0),
    daTotal: da,
    sbcExpense: sbc,
    adjustedEbitda: ebitdaCell,
  };

  const cashInv = cellMetaToTagged(hist.cash_and_investments);
  const cashEq = hist.cash_and_equivalents ? cellMetaToTagged(hist.cash_and_equivalents) : cashInv;
  const stInv = hist.short_term_investments
    ? cellMetaToTagged(hist.short_term_investments)
    : cashInv.status === 'ok' && cashEq.status === 'ok'
      ? cellOk(Math.max(0, cashInv.value - cashEq.value))
      : cellNa('undisclosed');
  const totDebt = cellMetaToTagged(hist.total_debt);
  const totAssets = cellMetaToTagged(hist.total_assets);
  const totLiab = cellMetaToTagged(hist.total_liabilities);
  const totEq = cellMetaToTagged(hist.total_equity);
  const naCell = cellNa('undisclosed');

  const ppeNetCell = hist.ppe_net ? cellMetaToTagged(hist.ppe_net) : naCell;
  const deferredRevCell = hist.deferred_revenue ? cellMetaToTagged(hist.deferred_revenue) : naCell;

  const balanceSheet: BalanceSheet = {
    cashAndEquivalents: cashEq,
    shortTermInvestments: stInv,
    totalCashAndInvestments: cashInv,
    accountsReceivable: naCell,
    inventory: naCell,
    otherCurrentAssets: naCell,
    totalCurrentAssets: naCell,
    ppeNet: ppeNetCell,
    leaseRouAssets: naCell,
    intangiblesAndGoodwill: naCell,
    otherNonCurrentAssets: naCell,
    totalAssets: totAssets,
    accountsPayable: naCell,
    deferredRevenue: deferredRevCell,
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
    nonControllingInterest: naCell,
    totalEquity: totEq,
    nolCarryforwardBalance: naCell,
    externalFundingGap: 0,
  };

  const ocf = cellMetaToTagged(hist.gaap_ocf);
  const capex = cellMetaToTagged(hist.capex);
  const fcf = cellMetaToTagged(hist.fcf);

  const cashFlow: CashFlowStatement = {
    openingCash: naCell,
    closingCash: cashEq,
    cashFlowBasisRestrictedOffset: 0,
    netIncome: ni,
    daAddBack: da,
    impairmentAddBack: imp,
    sbcAddBack: sbc,
    workingCapitalCashChange: naCell,
    usGaapLeasePrincipalAdjustment: cellOk(0),
    gaapOcf: ocf,
    capex,
    intangiblesAcquisitions: cellOk(0),
    otherInvestingCashFlow: naCell,
    cfiTotal: capex.status === 'ok' ? cellOk(-capex.value) : naCell,
    debtIssued: naCell,
    debtRepaid: naCell,
    equityIssued: naCell,
    dividendsPaid: naCell,
    ifrsLeasePrincipalPaid: naCell,
    otherFinancingCashFlow: naCell,
    cffTotal: naCell,
    fxEffectOnCash: naCell,
    netCashChange: naCell,
    freeCashFlow: fcf,
  };

  const segments: SegmentPnlBreakdown[] = [];
  const undisclosedSegmentIds: string[] = [];
  let carveRev = 0;
  let carveHasRev = true;
  let carveEbit = 0;
  let carveHasEbit = true;
  let carveCapex = 0;
  let carveHasCapex = true;

  const elimRev = acc.eliminations.intersegment_revenue_elim_node_id
    ? (modelEval.getNumberOrNull(acc.eliminations.intersegment_revenue_elim_node_id, periodId) ?? 0)
    : 0;
  const elimCogs = acc.eliminations.intersegment_cogs_elim_node_id
    ? (modelEval.getNumberOrNull(acc.eliminations.intersegment_cogs_elim_node_id, periodId) ?? 0)
    : 0;
  const supplierCount = Math.max(
    1,
    acc.segments.filter((s) => s.is_intersegment_supplier).length,
  );
  const histSegEbitRec = acc.historical_segment_operating_income?.[periodId];
  const assetSpecById = new Map(acc.asset_classes.map((a) => [a.id, a]));
  let disclosedSegEbitCount = 0;

  for (const seg of acc.segments) {
    const sRev = modelEval.getNumberOrNull(seg.revenue_node_id, periodId);
    if (sRev !== null) {
      const extRev = seg.is_intersegment_supplier ? sRev + elimRev / supplierCount : sRev;
      const sCashCogs = modelEval.getNumberOrNull(seg.cash_cogs_node_id, periodId) ?? 0;
      const sCashRd = modelEval.getNumberOrNull(seg.cash_rd_node_id, periodId) ?? 0;
      const sCashSga = modelEval.getNumberOrNull(seg.cash_sga_node_id, periodId) ?? 0;
      const sSbc = modelEval.getNumberOrNull(seg.sbc_node_id, periodId) ?? 0;
      const gpVal = sRev - sCashCogs;
      const disclosedEbitCell = histSegEbitRec?.[seg.id];
      const hasDisclosedSegEbit =
        disclosedEbitCell !== undefined && disclosedEbitCell.value !== null;
      if (hasDisclosedSegEbit) disclosedSegEbitCount++;
      const opVal = hasDisclosedSegEbit
        ? disclosedEbitCell!.value!
        : gpVal - sCashRd - sCashSga - sSbc;

      let segCapex = 0;
      let segHasCapex = seg.da_allocation_asset_ids.length > 0;
      for (const aid of seg.da_allocation_asset_ids) {
        const aSpec = assetSpecById.get(aid);
        const capVal = aSpec ? modelEval.getNumberOrNull(aSpec.capex_node_id, periodId) : null;
        if (capVal === null) {
          segHasCapex = false;
        } else {
          segCapex += capVal;
        }
      }

      segments.push({
        segmentId: seg.id,
        label: seg.label,
        isIntersegmentSupplier: seg.is_intersegment_supplier,
        includeInCarveout: seg.include_in_carveout,
        revenue: sRev,
        externalRevenue: extRev,
        cashCogs: sCashCogs,
        daInCogs: 0,
        sbcInCogs: 0,
        gaapCogs: sCashCogs,
        grossProfit: gpVal,
        cashRd: sCashRd,
        sbcInRd: 0,
        gaapRd: sCashRd,
        cashSga: sCashSga,
        daInOpex: 0,
        sbcInSga: 0,
        gaapSga: sCashSga,
        otherOperatingIncomeNet: 0,
        sbcExpense: sSbc,
        operatingIncome: opVal,
        capex: segHasCapex ? segCapex : 0,
        workingCapitalCashChange: 0,
      });
      if (seg.include_in_carveout) {
        carveRev += extRev;
        if (hasDisclosedSegEbit) {
          carveEbit += opVal;
        } else {
          carveHasEbit = false;
        }
        if (segHasCapex) {
          carveCapex += segCapex;
        } else {
          carveHasCapex = false;
        }
      }
    } else {
      undisclosedSegmentIds.push(seg.id);
      if (seg.include_in_carveout) {
        carveHasRev = false;
        carveHasEbit = false;
        carveHasCapex = false;
      }
    }
  }

  const productLineGrossProfits: ProductLineGrossProfitEntry[] = [];
  if (acc.profit_waterfall_mode === 'product_line_gross_profit_bridge') {
    const gpRec = acc.historical_product_line_gross_profits[periodId];
    if (gpRec) {
      for (const seg of acc.segments) {
        const gpCell = gpRec[seg.id];
        if (gpCell && gpCell.value !== null) {
          productLineGrossProfits.push({
            segmentId: seg.id,
            label: seg.label,
            grossProfit: gpCell.value,
          });
        }
      }
    }
  }

  const segmentEbitDisclosed =
    acc.profit_waterfall_mode === 'product_line_gross_profit_bridge'
      ? productLineGrossProfits.length === acc.segments.length
      : acc.historical_segment_ebit_disclosed_periods.includes(periodId) &&
        undisclosedSegmentIds.length === 0 &&
        (!histSegEbitRec || disclosedSegEbitCount === acc.segments.length);

  return {
    periodId,
    isHistorical: true,
    isStubPeriod: false,
    hasFullBalanceSheetAnchor: false,
    profitWaterfallMode: acc.profit_waterfall_mode,
    segmentEbitDisclosed,
    undisclosedSegmentIds,
    productLineGrossProfits,
    corporateUnallocatedEbitAdjustment: 0,
    incomeStatement,
    balanceSheet,
    cashFlow,
    segments,
    intersegmentRevenueElim: elimRev,
    intersegmentCogsElim: elimCogs,
    carveoutSummary: {
      revenue: carveHasRev ? carveRev : null,
      operatingIncome: segmentEbitDisclosed && carveHasEbit ? carveEbit : null,
      capex: carveHasCapex ? carveCapex : null,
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
  restrictedCashCfOffset: number,
): AccountingPeriodOutput {
  const stepPnl = step.incomeStatement;
  const stepCf = step.cashFlow;
  const bs = step.closingBalanceSheet;

  const sr = isStub ? acc.stub_realized_statements : undefined;
  const addRealized = (stepVal: number, cell?: CellMetadata): number =>
    stepVal + (cell && cell.value !== null ? cell.value : 0);

  const fyRev = addRealized(stepPnl.revenue, sr?.revenue);
  const fyCogs = addRealized(stepPnl.cogs, sr?.cogs);
  const fyGp = addRealized(stepPnl.grossProfit, sr?.gross_profit);
  const fyRd = addRealized(stepPnl.rdExpense, sr?.rd_expense);
  const fySga = addRealized(stepPnl.sgaExpense, sr?.sga_expense);
  const fyImp = addRealized(stepPnl.impairmentExpense, sr?.impairment_expense);
  const fyOthOpNet = addRealized(stepPnl.otherOperatingIncomeNet, sr?.other_operating_income_net);
  const fyEbit = addRealized(stepPnl.operatingIncome, sr?.operating_income);
  const fyIntInc = addRealized(stepPnl.interestIncome, sr?.interest_income);
  const fyIntExp = addRealized(stepPnl.debtInterestExpense, sr?.interest_expense);
  const fyOthInc = addRealized(stepPnl.otherNonOpIncome, sr?.other_non_op_income);
  const fyTax = addRealized(stepPnl.incomeTaxExpense, sr?.income_tax_expense);
  const fyNi = addRealized(stepPnl.netIncome, sr?.net_income);
  const fyNci = addRealized(stepPnl.minorityInterestIncome, sr?.minority_interest_income);
  const fyParentNi = fyNi - fyNci;

  const fyDaPpe = addRealized(stepPnl.daPpe, sr?.da_ppe ?? sr?.da_total);
  const fyAmortIntang = addRealized(stepPnl.amortIntangibles, sr?.amort_intangibles);
  const fyAmortRou = addRealized(stepPnl.amortRou, sr?.amort_rou);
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
    otherOperatingIncomeNet: cellOk(fyOthOpNet),
    operatingIncome: cellOk(fyEbit),
    interestIncome: cellOk(fyIntInc),
    interestExpense: cellOk(fyIntExp),
    penaltyOverdraftInterest: cellOk(stepPnl.penaltyOverdraftInterest),
    leaseFinanceInterest: cellOk(stepPnl.leaseInterestExpense),
    otherNonOpIncome: cellOk(fyOthInc),
    ebt: cellOk(fyEbt),
    incomeTaxExpense: cellOk(fyTax),
    netIncome: cellOk(fyNi),
    minorityInterestIncome: cellOk(fyNci),
    netIncomeAttributableToParent: cellOk(fyParentNi),
    daPpe: cellOk(fyDaPpe),
    amortIntangibles: cellOk(fyAmortIntang),
    amortRou: cellOk(fyAmortRou),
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
    nonControllingInterest: cellOk(bs.nonControllingInterest),
    totalEquity: cellOk(bs.totalEquity),

    nolCarryforwardBalance: cellOk(bs.nolBalance),
    externalFundingGap,
  };

  // Full-Year 100%-Closed Cash Flow Statement (B4: EVERY line is Realized + StubRem on stub year!)
  const fyOcf = addRealized(stepCf.gaapOcf, sr?.gaap_ocf);
  const fyWcChange = addRealized(stepCf.workingCapitalCashChange, sr?.working_capital_and_other_ocf);
  const fyCapex = addRealized(stepCf.capex, sr?.capex);
  const fyOtherInvesting = sr?.other_investing_cf.value ?? 0;
  const fyCfi = addRealized(stepCf.cfiTotal, sr?.cfi_total);

  const fyDebtIssued = addRealized(stepCf.debtIssued, sr?.debt_issued);
  const fyDebtRepaid = addRealized(stepCf.debtRepaid, sr?.debt_repaid);
  const fyEquityIssued = addRealized(stepCf.equityIssued, sr?.equity_issued);
  const fyDividendsPaid = addRealized(stepCf.dividendsPaid, sr?.dividends_paid);
  const fyIfrsLeasePaid = addRealized(stepCf.ifrsLeasePrincipalPaid, sr?.ifrs_lease_principal_paid);
  const fyOtherFinancing = sr?.other_financing_cf?.value ?? 0;
  const fyCff = addRealized(stepCf.cffTotal, sr?.cff_total);

  const fyFx = sr?.fx_effect_on_cash.value ?? 0;
  const fyNetCashChange = addRealized(stepCf.netCashChange, sr?.net_cash_change);
  const fyFcf = fyOcf - fyCapex;

  const fyOpeningCash =
    isStub && sr && sr.beginning_cash_cf_basis.value !== null
      ? sr.beginning_cash_cf_basis.value
      : step.openingBalanceSheet.cashAndEquivalents + restrictedCashCfOffset;
  const fyClosingCash =
    isStub && sr && sr.ending_cash_cf_basis.value !== null
      ? sr.ending_cash_cf_basis.value + stepCf.netCashChange
      : step.closingBalanceSheet.cashAndEquivalents + restrictedCashCfOffset;

  const cashFlow: CashFlowStatement = {
    openingCash: cellOk(fyOpeningCash),
    closingCash: cellOk(fyClosingCash),
    cashFlowBasisRestrictedOffset: restrictedCashCfOffset,
    netIncome: cellOk(fyNi),
    daAddBack: cellOk(fyDaTotal),
    impairmentAddBack: cellOk(fyImp),
    sbcAddBack: cellOk(fySbc),
    workingCapitalCashChange: cellOk(fyWcChange),
    usGaapLeasePrincipalAdjustment: cellOk(stepCf.usGaapLeasePrincipalAdj),
    gaapOcf: cellOk(fyOcf),
    capex: cellOk(fyCapex),
    intangiblesAcquisitions: cellOk(stepCf.intangiblesAcq),
    otherInvestingCashFlow: cellOk(fyOtherInvesting),
    cfiTotal: cellOk(fyCfi),
    debtIssued: cellOk(fyDebtIssued),
    debtRepaid: cellOk(fyDebtRepaid),
    equityIssued: cellOk(fyEquityIssued),
    dividendsPaid: cellOk(fyDividendsPaid),
    ifrsLeasePrincipalPaid: cellOk(fyIfrsLeasePaid),
    otherFinancingCashFlow: cellOk(fyOtherFinancing),
    cffTotal: cellOk(fyCff),
    fxEffectOnCash: cellOk(fyFx),
    netCashChange: cellOk(fyNetCashChange),
    freeCashFlow: cellOk(fyFcf),
  };

  const fyElimRev = acc.eliminations.intersegment_revenue_elim_node_id
    ? (modelEval.getNumberOrNull(acc.eliminations.intersegment_revenue_elim_node_id, periodId) ?? 0)
    : 0;
  const fyElimCogs = acc.eliminations.intersegment_cogs_elim_node_id
    ? (modelEval.getNumberOrNull(acc.eliminations.intersegment_cogs_elim_node_id, periodId) ?? 0)
    : 0;

  const realizedSegMap = new Map(
    (sr?.realized_segments ?? []).map((rs) => [rs.segment_id, rs]),
  );
  const realizedElimRev = fyElimRev - step.intersegmentRevenueElim;
  const realizedElimCogs = fyElimCogs - step.intersegmentCogsElim;
  const supplierCount = Math.max(
    1,
    acc.segments.filter((s) => s.is_intersegment_supplier).length,
  );

  // Full-year segment breakdowns (locking exact official Note 18 9M26 / HKEX 2026H1 segment figures on stub year!)
  const fullSegments: SegmentPnlBreakdown[] = isStub
    ? acc.segments.map((seg, idx) => {
        const stSeg = step.segmentBreakdowns[idx]!;
        const rSeg = realizedSegMap.get(seg.id);
        if (rSeg) {
          const rExtRev = rSeg.revenue.value ?? 0;
          const rInternalRev = seg.is_intersegment_supplier ? -realizedElimRev / supplierCount : 0;
          const rInternalCogs = seg.is_intersegment_supplier ? -realizedElimCogs / supplierCount : 0;
          const fullGrossRev = rExtRev + rInternalRev + stSeg.revenue;
          const fullExtRev = rExtRev + stSeg.externalRevenue;
          const fullGaapCogs = (rSeg.gaap_cogs.value ?? 0) + rInternalCogs + stSeg.gaapCogs;
          const fullGp = (rSeg.gross_profit.value ?? 0) + (rInternalRev - rInternalCogs) + stSeg.grossProfit;
          const fullGaapRd = (rSeg.rd_expense.value ?? 0) + stSeg.gaapRd;
          const fullGaapSga = (rSeg.sga_expense.value ?? 0) + stSeg.gaapSga;
          const fullOthOp = (rSeg.other_operating_income_net?.value ?? 0) + stSeg.otherOperatingIncomeNet;
          const fullEbit =
            (rSeg.operating_income.value ?? 0) + (rInternalRev - rInternalCogs) + stSeg.operatingIncome;
          const fullSbc = (rSeg.sbc_expense.value ?? 0) + stSeg.sbcExpense;
          const fullCapex = (rSeg.capex.value ?? 0) + stSeg.capex;
          const rDa = rSeg.da_total.value ?? 0;
          return {
            segmentId: seg.id,
            label: seg.label,
            isIntersegmentSupplier: seg.is_intersegment_supplier,
            includeInCarveout: seg.include_in_carveout,
            revenue: fullGrossRev,
            externalRevenue: fullExtRev,
            cashCogs: stSeg.cashCogs + ((rSeg.gaap_cogs.value ?? 0) + rInternalCogs - rDa),
            daInCogs: stSeg.daInCogs + rDa,
            sbcInCogs: stSeg.sbcInCogs,
            gaapCogs: fullGaapCogs,
            grossProfit: fullGp,
            cashRd: fullGaapRd - stSeg.sbcInRd,
            sbcInRd: stSeg.sbcInRd,
            gaapRd: fullGaapRd,
            cashSga: fullGaapSga - stSeg.daInOpex - stSeg.sbcInSga,
            daInOpex: stSeg.daInOpex,
            sbcInSga: stSeg.sbcInSga,
            gaapSga: fullGaapSga,
            otherOperatingIncomeNet: fullOthOp,
            sbcExpense: fullSbc,
            operatingIncome: fullEbit,
            capex: fullCapex,
            workingCapitalCashChange: stSeg.workingCapitalCashChange,
          };
        }
        return stSeg;
      })
    : [...step.segmentBreakdowns];

  const sumFullSegEbit = fullSegments.reduce((s, b) => s + b.operatingIncome, 0);
  const fyElimNet = fyElimRev - fyElimCogs;
  const fyCorporateUnallocatedEbitAdjustment = fyEbit - (sumFullSegEbit + fyElimNet);

  const productLineGrossProfits: ProductLineGrossProfitEntry[] =
    acc.profit_waterfall_mode === 'product_line_gross_profit_bridge'
      ? fullSegments.map((seg) => ({
          segmentId: seg.segmentId,
          label: seg.label,
          grossProfit: seg.grossProfit,
        }))
      : [];

  let carveRev = 0;
  let carveEbit = 0;
  let carveCapex = 0;
  for (const s of fullSegments) {
    if (s.includeInCarveout) {
      carveRev += s.externalRevenue;
      carveEbit += s.operatingIncome;
      carveCapex += s.capex;
    }
  }

  return {
    periodId,
    isHistorical: false,
    isStubPeriod: isStub,
    hasFullBalanceSheetAnchor: true,
    profitWaterfallMode: acc.profit_waterfall_mode,
    segmentEbitDisclosed: true,
    undisclosedSegmentIds: [],
    productLineGrossProfits,
    corporateUnallocatedEbitAdjustment: fyCorporateUnallocatedEbitAdjustment,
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
