import {
  A15AssertionReport,
  assertAccountingIdentities,
} from '../accounting/assertions.js';
import {
  AccountingKernelResult,
  runAccountingKernel,
  validateAccountingNodeBindings,
} from '../accounting/kernel.js';
import {
  buildDeterministicBalancedSankey,
  deriveSessionSankeyPxPerUnit,
  S4DeterministicLedgerLayout,
} from '../accounting/sankey.js';
import {
  CompiledModelIR,
  compileModelIR,
  EvalWorkspace,
  ModelEvaluationResult,
} from '../engine/compiler.js';
import {
  buildCausalDag,
  CausalDag,
  getTopImpactPaths,
  inspectRowDependencies,
  RowDependencyNeighbors,
  TopImpactSubgraph,
} from '../engine/dag.js';
import {
  compute5x5SensitivityMatrix,
  computeReasonableBandTornado,
  Sensitivity5x5Result,
  TornadoScanResult,
} from '../engine/sensitivity.js';
import { cellNumericValue } from '../engine/types.js';
import type { LoadedCompanyPack } from '../schema/browserLoader.js';
import {
  runSegmentSotpValuation,
  SotpDcfValuationResult,
  validateValuationFxSpec,
} from '../valuation/dcf.js';
import {
  runUnifiedJointScenarioValuation,
  UnifiedJointScenarioResult,
} from '../valuation/jointScenario.js';

export interface CorePackEvaluation {
  readonly modelEval: ModelEvaluationResult;
  readonly accounting: AccountingKernelResult;
  readonly sotpValuation: SotpDcfValuationResult;
}

export interface FullPackEvaluation extends CorePackEvaluation {
  readonly jointValuation: UnifiedJointScenarioResult;
  readonly sessionLockedSankeyPxPerUnit: number;
  readonly sankeyByPeriod: Readonly<Record<string, S4DeterministicLedgerLayout>>;
  readonly identityReport: A15AssertionReport;
}

export interface CompiledCompanyPack {
  readonly pack: LoadedCompanyPack;
  readonly ir: CompiledModelIR;
  readonly causalDag: CausalDag;
  readonly sessionLockedSankeyPxPerUnit: number;
  readonly valveUnitsById: Readonly<Record<string, string>>;
  evaluateCore(
    valveOverrides?: Readonly<Record<string, number>>,
    tablePeriodOverrides?: Readonly<Record<string, Readonly<Record<string, number>>>>,
    reuseWorkspace?: EvalWorkspace,
  ): CorePackEvaluation;
  evaluateFull(
    options?: {
      presetId?: string;
      valveOverrides?: Readonly<Record<string, number>>;
      tablePeriodOverrides?: Readonly<Record<string, Readonly<Record<string, number>>>>;
      explicitFactorOutcomeProbs?: Readonly<Record<string, Readonly<Record<string, number>>>>;
    },
  ): FullPackEvaluation;
  runTornadoOnFairValue(
    valveOverrides?: Readonly<Record<string, number>>,
    tablePeriodOverrides?: Readonly<Record<string, Readonly<Record<string, number>>>>,
  ): TornadoScanResult;
  run5x5OnFairValue(
    xValveId: string,
    yValveId: string,
    valveOverrides?: Readonly<Record<string, number>>,
    tablePeriodOverrides?: Readonly<Record<string, Readonly<Record<string, number>>>>,
  ): Sensitivity5x5Result;
  getTopCausalPaths(
    valveId: string,
    targetNodeId: string,
    topN?: number,
    periodId?: string,
  ): TopImpactSubgraph;
  inspectNodeDependencies(nodeId: string): RowDependencyNeighbors;
}

/**
 * Compiles a LoadedCompanyPack once into an immutable, reusable execution handle.
 */
export function compileCompanyPack(pack: LoadedCompanyPack): CompiledCompanyPack {
  const rateNodeUnit = pack.model.valuation.fx_conversion
    ? (() => {
        const rn = pack.allNodes.get(pack.model.valuation.fx_conversion.rate_node_id);
        return rn && rn.kind !== 'qualitative' ? rn.unit : undefined;
      })()
    : undefined;
  const compiledFxEvaluator = validateValuationFxSpec(
    pack.meta,
    pack.model.valuation,
    rateNodeUnit,
  );

  // Enforce compile-time unit/currency/scale validation on all accounting bindings (I2 & N6)
  validateAccountingNodeBindings(pack.model.accounting, (nodeId) => {
    const n = pack.allNodes.get(nodeId);
    return n && n.kind !== 'qualitative' ? n : undefined;
  });

  const allNodesList = Array.from(pack.allNodes.values());
  const ir = compileModelIR(pack.meta.calendar, allNodesList, pack.model.drivers.valves);
  const causalDag = buildCausalDag(ir, {
    accounting: pack.model.accounting,
    valuation: pack.model.valuation,
  });
  const sharedScratchWorkspace = ir.createWorkspace();

  const valveUnitsById: Record<string, string> = {};
  for (const v of pack.model.drivers.valves) {
    valveUnitsById[v.id] = v.unit;
  }

  function evaluateCore(
    valveOverrides: Readonly<Record<string, number>> = {},
    tablePeriodOverrides: Readonly<Record<string, Readonly<Record<string, number>>>> = {},
    reuseWorkspace?: EvalWorkspace,
  ): CorePackEvaluation {
    const modelEval = ir.evaluate(valveOverrides, tablePeriodOverrides, reuseWorkspace);
    const accounting = runAccountingKernel(pack.meta, pack.model.accounting, modelEval);
    const sotpValuation = runSegmentSotpValuation(
      pack.meta,
      pack.model.valuation,
      modelEval,
      accounting,
      compiledFxEvaluator,
    );
    return { modelEval, accounting, sotpValuation };
  }

  // Compute adaptive session-locked Sankey px/unit scale once from baseline run (I4)
  const baselineCoreForScale = evaluateCore({}, {}, sharedScratchWorkspace);
  const sessionLockedSankeyPxPerUnit = deriveSessionSankeyPxPerUnit(
    baselineCoreForScale.accounting.periods,
    240,
  );

  function resolvePresetOverrides(presetId?: string): {
    valves: Record<string, number>;
    table: Record<string, Record<string, number>>;
  } {
    const pid = presetId ?? pack.model.scenarios.default_preset_id;
    const preset = pack.model.scenarios.presets.find((p) => p.id === pid);
    if (!preset) {
      throw new Error(`Unknown preset "${pid}" in pack "${pack.meta.slug}"`);
    }
    return {
      valves: { ...preset.valve_overrides },
      table: { ...preset.table_period_overrides },
    };
  }

  function evaluateFull(
    options: {
      presetId?: string;
      valveOverrides?: Readonly<Record<string, number>>;
      tablePeriodOverrides?: Readonly<Record<string, Readonly<Record<string, number>>>>;
      explicitFactorOutcomeProbs?: Readonly<Record<string, Readonly<Record<string, number>>>>;
    } = {},
  ): FullPackEvaluation {
    const presetBase = options.presetId
      ? resolvePresetOverrides(options.presetId)
      : { valves: {}, table: {} };
    const mergedValves: Record<string, number> = {
      ...presetBase.valves,
      ...(options.valveOverrides ?? {}),
    };
    const mergedTable: Record<string, Readonly<Record<string, number>>> = {
      ...presetBase.table,
      ...(options.tablePeriodOverrides ?? {}),
    };

    const core = evaluateCore(mergedValves, mergedTable);

    // L1: Pass clamped effectiveValveValues (matching IR valve_bounds) into Joint-Scenario engine!
    const effectiveClampedValves: Record<string, number> = {
      ...mergedValves,
      ...core.modelEval.driverInputs.effectiveValveValues,
    };

    // Joint-Scenario Cartesian evaluation (reusing fast scratch workspace per state + passing valveUnitsById for B1!)
    const stateWs = ir.createWorkspace();
    const jointValuation = runUnifiedJointScenarioValuation(
      pack.model.valuation.strategic_factors,
      (stateValveOverrides) => {
        const stCore = evaluateCore(stateValveOverrides, mergedTable, stateWs);
        return {
          perShareTrading: stCore.sotpValuation.fairValuePerShareTrading,
          equityValueReporting: stCore.sotpValuation.equityValueReporting,
          enterpriseValueReporting: stCore.sotpValuation.enterpriseValueTotal,
        };
      },
      {
        baseValveOverrides: effectiveClampedValves,
        explicitFactorOutcomeProbs: options.explicitFactorOutcomeProbs,
        valveUnitsById,
      },
    );

    const sankeyByPeriod: Record<string, S4DeterministicLedgerLayout> = {};
    for (const p of core.accounting.periods) {
      sankeyByPeriod[p.periodId] = buildDeterministicBalancedSankey(p, {
        sessionLockedPxPerUnit: sessionLockedSankeyPxPerUnit,
      });
    }

    const identityReport = assertAccountingIdentities(
      pack.model.accounting,
      core.accounting,
      {
        pxPerCurrencyUnit: sessionLockedSankeyPxPerUnit,
        modelEval: core.modelEval,
      },
    );

    return {
      ...core,
      jointValuation,
      sessionLockedSankeyPxPerUnit,
      sankeyByPeriod,
      identityReport,
    };
  }

  function evaluateTerminalMetricsForDag(
    ov: Readonly<Record<string, number>>,
    periodId: string,
  ): Readonly<Record<string, number | null>> {
    const full = evaluateFull({ valveOverrides: ov });
    const pOut =
      full.accounting.byPeriod[periodId] ??
      full.accounting.periods[full.accounting.periods.length - 1]!;
    const out: Record<string, number | null> = {
      acct_consolidated_revenue: cellNumericValue(pOut.incomeStatement.revenue),
      acct_da_total: cellNumericValue(pOut.incomeStatement.daTotal),
      acct_consolidated_ebit: cellNumericValue(pOut.incomeStatement.operatingIncome),
      acct_net_income: cellNumericValue(pOut.incomeStatement.netIncome),
      acct_gaap_ocf: cellNumericValue(pOut.cashFlow.gaapOcf),
      acct_total_capex: cellNumericValue(pOut.cashFlow.capex),
      acct_free_cash_flow: cellNumericValue(pOut.cashFlow.freeCashFlow),
      acct_closing_cash: cellNumericValue(pOut.balanceSheet.cashAndEquivalents),
      val_enterprise_value: full.sotpValuation.enterpriseValueTotal,
      val_equity_value: full.sotpValuation.equityValueReporting,
      val_fair_value_per_share: full.sotpValuation.fairValuePerShareTrading,
      val_expected_fair_value_per_share: full.jointValuation.expectedFairValuePerShare,
    };
    for (const seg of full.sotpValuation.segments) {
      out[`val_segment_ev_${seg.segmentId}`] = seg.segmentEnterpriseValue;
    }
    return out;
  }

  function runTornadoOnFairValue(
    valveOverrides: Readonly<Record<string, number>> = {},
    tablePeriodOverrides: Readonly<Record<string, Readonly<Record<string, number>>>> = {},
  ): TornadoScanResult {
    return computeReasonableBandTornado(
      pack.model.drivers.valves,
      (ov) => {
        const c = evaluateCore(ov, tablePeriodOverrides, sharedScratchWorkspace);
        return c.sotpValuation.fairValuePerShareTradingCell;
      },
      {
        targetLabel: `${pack.meta.company_name} 基线 SOTP 每股价值`,
        targetUnit: `${pack.meta.trading_currency}/share`,
        currentOverrides: valveOverrides,
      },
    );
  }

  function run5x5OnFairValue(
    xValveId: string,
    yValveId: string,
    valveOverrides: Readonly<Record<string, number>> = {},
    tablePeriodOverrides: Readonly<Record<string, Readonly<Record<string, number>>>> = {},
  ): Sensitivity5x5Result {
    const xv = pack.model.drivers.valves.find((v) => v.id === xValveId);
    const yv = pack.model.drivers.valves.find((v) => v.id === yValveId);
    if (!xv || !yv) {
      throw new Error(`Unknown valves for 5x5 sensitivity: ${xValveId}, ${yValveId}`);
    }
    return compute5x5SensitivityMatrix(
      xv,
      yv,
      (ov) => {
        const c = evaluateCore(ov, tablePeriodOverrides, sharedScratchWorkspace);
        return c.sotpValuation.fairValuePerShareTradingCell;
      },
      {
        targetLabel: `${pack.meta.company_name} 基线 SOTP 每股价值`,
        targetUnit: `${pack.meta.trading_currency}/share`,
        currentOverrides: valveOverrides,
      },
    );
  }

  return {
    pack,
    ir,
    causalDag,
    sessionLockedSankeyPxPerUnit,
    valveUnitsById,
    evaluateCore,
    evaluateFull,
    runTornadoOnFairValue,
    run5x5OnFairValue,
    getTopCausalPaths(valveId, targetNodeId, topN = 3, periodId) {
      return getTopImpactPaths(
        ir,
        valveId,
        targetNodeId,
        topN,
        periodId,
        {},
        causalDag,
        evaluateTerminalMetricsForDag,
      );
    },
    inspectNodeDependencies(nodeId) {
      return inspectRowDependencies(ir, nodeId, causalDag);
    },
  };
}
