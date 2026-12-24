import {
  A15AssertionReport,
  assertAccountingIdentities,
} from '../accounting/assertions.js';
import {
  AccountingKernelResult,
  runAccountingKernel,
} from '../accounting/kernel.js';
import {
  buildDeterministicBalancedSankey,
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
import { LoadedCompanyPack } from '../schema/loader.js';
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
  readonly sankeyByPeriod: Readonly<Record<string, S4DeterministicLedgerLayout>>;
  readonly identityReport: A15AssertionReport;
}

export interface CompiledCompanyPack {
  readonly pack: LoadedCompanyPack;
  readonly ir: CompiledModelIR;
  readonly causalDag: CausalDag;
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
  ): TornadoScanResult;
  run5x5OnFairValue(
    xValveId: string,
    yValveId: string,
    valveOverrides?: Readonly<Record<string, number>>,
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
  validateValuationFxSpec(pack.meta, pack.model.valuation);

  const allNodesList = Array.from(pack.allNodes.values());
  const ir = compileModelIR(pack.meta.calendar, allNodesList, pack.model.drivers.valves);
  const causalDag = buildCausalDag(ir);
  const sharedScratchWorkspace = ir.createWorkspace();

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
    );
    return { modelEval, accounting, sotpValuation };
  }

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

    // Joint-Scenario Cartesian evaluation (reusing fast scratch workspace per state!)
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
        baseValveOverrides: mergedValves,
        explicitFactorOutcomeProbs: options.explicitFactorOutcomeProbs,
      },
    );

    const sankeyByPeriod: Record<string, S4DeterministicLedgerLayout> = {};
    for (const p of core.accounting.periods) {
      sankeyByPeriod[p.periodId] = buildDeterministicBalancedSankey(p);
    }

    const identityReport = assertAccountingIdentities(
      pack.model.accounting,
      core.accounting,
    );

    return {
      ...core,
      jointValuation,
      sankeyByPeriod,
      identityReport,
    };
  }

  function runTornadoOnFairValue(
    valveOverrides: Readonly<Record<string, number>> = {},
  ): TornadoScanResult {
    return computeReasonableBandTornado(
      pack.model.drivers.valves,
      (ov) => {
        const c = evaluateCore(ov, {}, sharedScratchWorkspace);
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
        const c = evaluateCore(ov, {}, sharedScratchWorkspace);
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
    evaluateCore,
    evaluateFull,
    runTornadoOnFairValue,
    run5x5OnFairValue,
    getTopCausalPaths(valveId, targetNodeId, topN = 3, periodId) {
      return getTopImpactPaths(ir, valveId, targetNodeId, topN, periodId);
    },
    inspectNodeDependencies(nodeId) {
      return inspectRowDependencies(ir, nodeId);
    },
  };
}
