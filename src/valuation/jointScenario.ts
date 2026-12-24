import { StrategicFactor } from '../schema/model.js';
import { cellConstrained, cellOk, TaggedCell } from '../engine/types.js';
import { SotpDcfValuationResult } from './dcf.js';

/**
 * Unified Cartesian Joint-Scenario Probability-Weighted Valuation Engine (Battle #3, A-17 & B1):
 * - Enumerates the Cartesian product S = O_1 × O_2 × ... × O_K of all strategic uncertainty factors
 *   (compile-time hard cap |S| <= 64);
 * - Strictly enforces mutually exclusive outcome probabilities per factor summing to 1.0
 *   (n - 1 sliders + 1 automatic residual);
 * - Converts slider values STRICTLY according to declared valve.unit:
 *     unit === "%" -> unconditionally divide by 100 (ZERO > 1.000001 heuristic guessing! Fixes B1 cliff!)
 *     unit === "ratio" | "1" -> raw value
 * - Computes exact Expected Fair Value E[V] = Σ_{s ∈ S} P(s) * V(s);
 * - Decomposes E[V] into deterministic waterfall bars:
 *     Baseline SOTP V(s_0)
 *   + Each factor's marginal contribution Σ_{j != base} p_{i,j} * (V(s^{(i,j)}) - V(s_0))
 *     (downside outcomes preserve negative ΔV!)
 *   + Explicit "多因子耦合交互项" (Coupling Interaction Bar, positive, negative, or 0 when additive!)
 * - Guarantees BOTH iron-law identities:
 *   ① When any single joint state s* has P(s*) = 100%, E[V] === Full DCF(s*) to machine precision;
 *   ② When the value function V(s) is additive across factors, Coupling Interaction === 0.
 */

export type StateValuationRunner = (
  mergedValveOverrides: Readonly<Record<string, number>>,
) => {
  readonly perShareTrading: number;
  readonly equityValueReporting: number;
  readonly enterpriseValueReporting: number;
  readonly fullDcf?: SotpDcfValuationResult;
};

export interface ResolvedFactorProbabilities {
  readonly factorId: string;
  readonly label: string;
  readonly outcomes: ReadonlyArray<{
    readonly outcomeId: string;
    readonly label: string;
    readonly isBaseline: boolean;
    readonly probability: number;
    readonly singleFactorDeltaPerShare: number;
  }>;
  readonly probabilitySum: number;
  readonly probabilityConstraintCell: TaggedCell;
}

export interface JointScenarioStateResult {
  readonly stateKey: string;
  readonly outcomeIndices: readonly number[];
  readonly outcomeIds: readonly string[];
  readonly outcomeLabels: readonly string[];
  readonly jointProbability: number;
  readonly perShareTrading: number;
  readonly equityValueReporting: number;
  readonly enterpriseValueReporting: number;
}

export interface JointValuationWaterfallBar {
  readonly id: string;
  readonly kind: 'baseline_sotp' | 'factor_marginal' | 'coupling_interaction' | 'expected_total';
  readonly label: string;
  readonly valuePerShare: number;
  readonly runningFrom: number;
  readonly runningTo: number;
}

export interface UnifiedJointScenarioResult {
  readonly totalCartesianStates: number;
  readonly resolvedFactors: readonly ResolvedFactorProbabilities[];
  readonly states: readonly JointScenarioStateResult[];
  readonly baselinePerShare: number;
  readonly baselineEquityValueReporting: number;
  readonly factorMarginalContributions: ReadonlyArray<{
    readonly factorId: string;
    readonly label: string;
    readonly marginalContributionPerShare: number;
    readonly marginalContributionEquityReporting: number;
  }>;
  readonly couplingInteractionPerShare: number;
  readonly couplingInteractionEquityReporting: number;
  readonly expectedFairValuePerShare: number;
  readonly expectedEquityValueReporting: number;
  readonly expectedEnterpriseValueReporting: number;
  readonly constrainedProbabilityFactors: readonly string[];
  readonly waterfallBars: readonly JointValuationWaterfallBar[];
}

/**
 * Converts a probability slider reading to a [0, 1] probability strictly by its declared unit (B1).
 */
export function normalizeProbabilitySliderByUnit(rawSlider: number, declaredUnit: string = '%'): number {
  if (declaredUnit === '%') {
    return rawSlider / 100;
  }
  if (declaredUnit === 'bps') {
    return rawSlider / 10_000;
  }
  if (declaredUnit === 'ratio' || declaredUnit === '1') {
    return rawSlider;
  }
  throw new Error(
    `概率滑块声明了不支持的单位 "${declaredUnit}"（仅允许 "%", "ratio", "1", "bps"）`,
  );
}

export interface ResolvedFactorProbVector {
  readonly probs: number[];
  readonly constraintCell: TaggedCell;
}

/**
 * Resolves mutually exclusive outcome probabilities for a factor from slider values
 * or explicit outcome probability overrides, enforcing p >= 0 and Σ p === 1.0,
 * and surfacing an explicit constrained('probability_sum_cap') TaggedCell whenever
 * multi-outcome sliders exceed 100% (L1: zero silent clamping!).
 */
export function resolveFactorOutcomeProbabilitiesWithConstraint(
  factor: StrategicFactor,
  valveValues: Readonly<Record<string, number>> = {},
  explicitOutcomeProbs?: Readonly<Record<string, number>>,
  valveUnitsById?: Readonly<Record<string, string>>,
): ResolvedFactorProbVector {
  const m = factor.outcomes.length;
  if (explicitOutcomeProbs) {
    const raw = factor.outcomes.map((o) => Math.max(0, explicitOutcomeProbs[o.id] ?? 0));
    const sum = raw.reduce((a, b) => a + b, 0);
    if (sum <= 0) {
      return {
        probs: factor.outcomes.map((o) => (o.is_baseline ? 1 : 0)),
        constraintCell: cellConstrained(1, 'probability_sum_cap', `c_prob_sum_${factor.id}`, 0),
      };
    }
    const wasNormalized = Math.abs(sum - 1) > 1e-6;
    return {
      probs: raw.map((v) => v / sum),
      constraintCell: wasNormalized
        ? cellConstrained(1, 'probability_sum_cap', `c_prob_sum_${factor.id}`, sum)
        : cellOk(1),
    };
  }

  // n - 1 probability sliders + 1 residual outcome (typically baseline)
  const probs = new Array<number>(m).fill(0);
  let residualIdx = factor.outcomes.findIndex((o) => !o.probability_valve_id);
  if (residualIdx === -1) {
    residualIdx = factor.outcomes.findIndex((o) => o.is_baseline);
  }
  if (residualIdx === -1) residualIdx = 0;

  let nonResidualSum = 0;
  let anyIndividualClamped = false;
  let rawMaxOver = 0;
  for (let j = 0; j < m; j++) {
    if (j === residualIdx) continue;
    const out = factor.outcomes[j]!;
    let p = out.default_probability;
    if (out.probability_valve_id && out.probability_valve_id in valveValues) {
      const rawSlider = valveValues[out.probability_valve_id]!;
      const declaredUnit = valveUnitsById?.[out.probability_valve_id] ?? '%';
      p = normalizeProbabilitySliderByUnit(rawSlider, declaredUnit);
    }
    if (p < -1e-9 || p > 1 + 1e-9) {
      anyIndividualClamped = true;
      rawMaxOver = Math.max(rawMaxOver, p);
    }
    p = Math.min(1, Math.max(0, p));
    probs[j] = p;
    nonResidualSum += p;
  }

  if (nonResidualSum > 1 + 1e-9) {
    // Proportionally normalize non-residual sliders and surface explicit constrained cell (L1)
    for (let j = 0; j < m; j++) {
      if (j === residualIdx) probs[j] = 0;
      else probs[j] = probs[j]! / nonResidualSum;
    }
    return {
      probs,
      constraintCell: cellConstrained(
        1,
        'probability_sum_cap',
        `c_prob_sum_${factor.id}`,
        nonResidualSum,
      ),
    };
  }

  probs[residualIdx] = Math.max(0, 1 - nonResidualSum);
  return {
    probs,
    constraintCell: anyIndividualClamped
      ? cellConstrained(1, 'probability_sum_cap', `c_prob_sum_${factor.id}`, rawMaxOver)
      : cellOk(1),
  };
}

export function resolveFactorOutcomeProbabilities(
  factor: StrategicFactor,
  valveValues: Readonly<Record<string, number>> = {},
  explicitOutcomeProbs?: Readonly<Record<string, number>>,
  valveUnitsById?: Readonly<Record<string, string>>,
): number[] {
  return resolveFactorOutcomeProbabilitiesWithConstraint(
    factor,
    valveValues,
    explicitOutcomeProbs,
    valveUnitsById,
  ).probs;
}

export function runUnifiedJointScenarioValuation(
  factors: readonly StrategicFactor[],
  runStateValuation: StateValuationRunner,
  options: {
    baseValveOverrides?: Readonly<Record<string, number>>;
    explicitFactorOutcomeProbs?: Readonly<Record<string, Readonly<Record<string, number>>>>;
    valveUnitsById?: Readonly<Record<string, string>>;
  } = {},
): UnifiedJointScenarioResult {
  const K = factors.length;
  const totalStates = factors.reduce((prod, f) => prod * f.outcomes.length, 1);
  if (totalStates > 64) {
    throw new Error(`联合情景笛卡尔积状态数 (${totalStates}) 超出硬上限 64`);
  }

  const baseOverrides = options.baseValveOverrides ?? {};
  const baselineIndices = factors.map((f) => {
    const idx = f.outcomes.findIndex((o) => o.is_baseline);
    if (idx === -1) {
      throw new Error(`战略因子 "${f.id}" 缺少 is_baseline=true 结果`);
    }
    return idx;
  });

  const resolvedVectors = factors.map((f) =>
    resolveFactorOutcomeProbabilitiesWithConstraint(
      f,
      baseOverrides,
      options.explicitFactorOutcomeProbs?.[f.id],
      options.valveUnitsById,
    ),
  );
  const factorProbs: number[][] = resolvedVectors.map((v) => v.probs);

  // Enumerate Cartesian product states deterministically
  const states: JointScenarioStateResult[] = [];
  const stateByIndexKey = new Map<string, JointScenarioStateResult>();

  const currentIdxTuple = new Array<number>(K).fill(0);

  function enumerate(depth: number): void {
    if (depth === K) {
      const tuple = [...currentIdxTuple];
      const key = tuple.join(',');
      let jointProb = 1;
      const mergedOverrides: Record<string, number> = { ...baseOverrides };
      const outcomeIds: string[] = [];
      const outcomeLabels: string[] = [];

      for (let i = 0; i < K; i++) {
        const j = tuple[i]!;
        jointProb *= factorProbs[i]![j]!;
        const out = factors[i]!.outcomes[j]!;
        outcomeIds.push(`${factors[i]!.id}:${out.id}`);
        outcomeLabels.push(out.label);
        for (const [vid, val] of Object.entries(out.valve_overrides)) {
          mergedOverrides[vid] = val;
        }
      }

      const valOut = runStateValuation(mergedOverrides);
      const stateRes: JointScenarioStateResult = {
        stateKey: key,
        outcomeIndices: tuple,
        outcomeIds,
        outcomeLabels,
        jointProbability: jointProb,
        perShareTrading: valOut.perShareTrading,
        equityValueReporting: valOut.equityValueReporting,
        enterpriseValueReporting: valOut.enterpriseValueReporting,
      };
      states.push(stateRes);
      stateByIndexKey.set(key, stateRes);
      return;
    }

    const m = factors[depth]!.outcomes.length;
    for (let j = 0; j < m; j++) {
      currentIdxTuple[depth] = j;
      enumerate(depth + 1);
    }
  }

  enumerate(0);

  const baseKey = baselineIndices.join(',');
  const baseState = stateByIndexKey.get(baseKey)!;

  let expectedFairValuePerShare = 0;
  let expectedEquityValueReporting = 0;
  let expectedEnterpriseValueReporting = 0;

  for (const s of states) {
    expectedFairValuePerShare += s.jointProbability * s.perShareTrading;
    expectedEquityValueReporting += s.jointProbability * s.equityValueReporting;
    expectedEnterpriseValueReporting += s.jointProbability * s.enterpriseValueReporting;
  }

  // Exact ANOVA / Möbius marginal contributions + explicit Coupling Interaction bar
  const factorMarginalContributions: Array<{
    factorId: string;
    label: string;
    marginalContributionPerShare: number;
    marginalContributionEquityReporting: number;
  }> = [];
  const resolvedFactors: ResolvedFactorProbabilities[] = [];

  let sumMarginalPerShare = 0;
  let sumMarginalEquity = 0;

  for (let i = 0; i < K; i++) {
    const factor = factors[i]!;
    const probs = factorProbs[i]!;
    const baseJ = baselineIndices[i]!;
    let margPerShare = 0;
    let margEquity = 0;

    const outcomeSummaries = factor.outcomes.map((o, j) => {
      let deltaPerShare = 0;
      if (j !== baseJ) {
        const singleTuple = [...baselineIndices];
        singleTuple[i] = j;
        const singleState = stateByIndexKey.get(singleTuple.join(','))!;
        deltaPerShare = singleState.perShareTrading - baseState.perShareTrading;
        const deltaEq = singleState.equityValueReporting - baseState.equityValueReporting;
        margPerShare += probs[j]! * deltaPerShare;
        margEquity += probs[j]! * deltaEq;
      }
      return {
        outcomeId: o.id,
        label: o.label,
        isBaseline: o.is_baseline,
        probability: probs[j]!,
        singleFactorDeltaPerShare: deltaPerShare,
      };
    });

    sumMarginalPerShare += margPerShare;
    sumMarginalEquity += margEquity;

    factorMarginalContributions.push({
      factorId: factor.id,
      label: factor.label,
      marginalContributionPerShare: margPerShare,
      marginalContributionEquityReporting: margEquity,
    });

    resolvedFactors.push({
      factorId: factor.id,
      label: factor.label,
      outcomes: outcomeSummaries,
      probabilitySum: probs.reduce((a, b) => a + b, 0),
      probabilityConstraintCell: resolvedVectors[i]!.constraintCell,
    });
  }

  const constrainedProbabilityFactors = resolvedFactors
    .filter((rf) => rf.probabilityConstraintCell.status === 'constrained')
    .map((rf) => rf.factorId);

  const rawInteractionPerShare =
    expectedFairValuePerShare - baseState.perShareTrading - sumMarginalPerShare;
  const rawInteractionEquity =
    expectedEquityValueReporting - baseState.equityValueReporting - sumMarginalEquity;

  // Clean IEEE-754 ~1e-14 noise to exact 0 when additive
  const couplingInteractionPerShare =
    Math.abs(rawInteractionPerShare) <= 1e-12 * Math.max(1, Math.abs(expectedFairValuePerShare))
      ? 0
      : rawInteractionPerShare;
  const couplingInteractionEquityReporting =
    Math.abs(rawInteractionEquity) <= 1e-12 * Math.max(1, Math.abs(expectedEquityValueReporting))
      ? 0
      : rawInteractionEquity;

  const waterfallBars: JointValuationWaterfallBar[] = [];
  let running = baseState.perShareTrading;
  waterfallBars.push({
    id: 'baseline_sotp',
    kind: 'baseline_sotp',
    label: '分部 SOTP 基线价值',
    valuePerShare: baseState.perShareTrading,
    runningFrom: 0,
    runningTo: running,
  });

  for (const fm of factorMarginalContributions) {
    const next = running + fm.marginalContributionPerShare;
    waterfallBars.push({
      id: `marginal_${fm.factorId}`,
      kind: 'factor_marginal',
      label: `${fm.label}（情景概率加权边际贡献）`,
      valuePerShare: fm.marginalContributionPerShare,
      runningFrom: running,
      runningTo: next,
    });
    running = next;
  }

  const afterInteraction = running + couplingInteractionPerShare;
  waterfallBars.push({
    id: 'coupling_interaction',
    kind: 'coupling_interaction',
    label: '多因子耦合交互项',
    valuePerShare: couplingInteractionPerShare,
    runningFrom: running,
    runningTo: afterInteraction,
  });

  waterfallBars.push({
    id: 'expected_fair_value_total',
    kind: 'expected_total',
    label: '情景概率加权公允价值合计',
    valuePerShare: expectedFairValuePerShare,
    runningFrom: 0,
    runningTo: expectedFairValuePerShare,
  });

  return {
    totalCartesianStates: totalStates,
    resolvedFactors,
    states,
    baselinePerShare: baseState.perShareTrading,
    baselineEquityValueReporting: baseState.equityValueReporting,
    factorMarginalContributions,
    couplingInteractionPerShare,
    couplingInteractionEquityReporting,
    expectedFairValuePerShare,
    expectedEquityValueReporting,
    expectedEnterpriseValueReporting,
    constrainedProbabilityFactors,
    waterfallBars,
  };
}
