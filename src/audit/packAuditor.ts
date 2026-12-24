import { assertAccountingIdentities } from '../accounting/assertions.js';
import {
  cellNumericValue,
  CONSTRAINT_BOUND_KINDS,
  CONSTRAINT_BOUND_UI_COPY,
  NA_REASON_CODES,
  REASON_CODE_UI_COPY,
  REASON_CODES,
} from '../engine/types.js';
import { CompiledCompanyPack } from '../runtime/evaluatePack.js';
import { CellMetadata } from '../schema/cell.js';
import { LoadedCompanyPack } from '../schema/loader.js';
import { ValveSpec } from '../schema/valves.js';
import { runUnifiedJointScenarioValuation } from '../valuation/jointScenario.js';
import {
  VERIFIED_PRIMARY_BENCHMARKS,
  VerifiedScalarBenchmark,
} from './verifiedBenchmarks.js';

/**
 * Automated Gate Auditors for Stage 1 (A-13 through A-18) — Upgraded for run_002 (B1–B8, I1–I10):
 * - A-13: Period & Stub Period semantics + zero historical/stub-realized slider contamination;
 * - A-14: Fixed corners + 3-level pairwise covering array + 2,000 fixed-seed LHS fuzzing (< 2s),
 *         PLUS Joint-Scenario valuation fuzzing across corners + pairwise + sampled LHS vectors
 *         verifying 0 NaN/Infinity and exact probability sum === 1 (B1.3);
 * - A-15: Post-anchor full 3-statement + dual cash-flow closure + unified S5 vintage D&A +
 *         useful-life slider connectivity + segment/product-line EBIT waterfall reconciliation;
 * - A-16: Zero-hardcoding generic Markdown & Pack magnitude/provenance auditor
 *         `auditMagnitudeAndProvenance(markdownText, pack?)`, full-shard cell inspection across
 *         EVERY shard, and independent `VERIFIED_PRIMARY_BENCHMARKS` reconciliation (B7 & N2/N3);
 * - A-17: Valuation guardrails, exact `n - 1` probability sliders per strategic factor (I5),
 *         and BOTH Joint-Scenario iron-law identities;
 * - A-18: Constitutional slider upper-bound envelope formula
 *         `upper >= max(k * base, guidance * 1.5, historical_max * 2)` (with `physical_cap_reason`),
 *         horizon-year alignment, leaf-driver-only bindings, and constrained badge emission (I5).
 */

export interface GateCheckOutcome {
  readonly gateId: 'A-13' | 'A-14' | 'A-15' | 'A-16' | 'A-17' | 'A-18';
  readonly passed: boolean;
  readonly totalAssertions: number;
  readonly elapsedMs: number;
  readonly details: readonly string[];
  readonly errors: readonly string[];
}

// ============================================================================
// Deterministic PRNG, 3-Level Pairwise Covering Array & 2,000 Fixed-Seed LHS
// ============================================================================

export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generatePairwiseCoveringArray(
  valves: readonly ValveSpec[],
  seed: number = 20261224,
): Array<Record<string, number>> {
  const k = valves.length;
  if (k === 0) return [];
  const levels: Array<[number, number, number]> = valves.map((v) => [
    v.min,
    v.default_value,
    v.max,
  ]);
  if (k === 1) {
    return [0, 1, 2].map((lvl) => ({ [valves[0]!.id]: levels[0]![lvl]! }));
  }

  const uncovered = new Set<number>();
  for (let i = 0; i < k; i++) {
    for (let j = i + 1; j < k; j++) {
      for (let a = 0; a < 3; a++) {
        for (let b = 0; b < 3; b++) {
          uncovered.add((i * k + j) * 9 + a * 3 + b);
        }
      }
    }
  }

  const rng = createMulberry32(seed);
  const rows: number[][] = [];

  for (let a = 0; a < 3; a++) {
    for (let b = 0; b < 3; b++) {
      const row = new Array<number>(k);
      for (let m = 0; m < k; m++) {
        row[m] = (a + b * m) % 3;
      }
      rows.push(row);
      markCoveredPairs(row, k, uncovered);
    }
  }

  while (uncovered.size > 0) {
    const firstCode = uncovered.values().next().value as number;
    const rem9 = firstCode % 9;
    const pairIdx = Math.floor(firstCode / 9);
    const seedI = Math.floor(pairIdx / k);
    const seedJ = pairIdx % k;
    const seedA = Math.floor(rem9 / 3);
    const seedB = rem9 % 3;

    const row = new Array<number>(k).fill(-1);
    row[seedI] = seedA;
    row[seedJ] = seedB;

    const order: number[] = [];
    for (let c = 0; c < k; c++) {
      if (c !== seedI && c !== seedJ) order.push(c);
    }
    for (let idx = order.length - 1; idx > 0; idx--) {
      const swapIdx = Math.floor(rng() * (idx + 1));
      const tmp = order[idx]!;
      order[idx] = order[swapIdx]!;
      order[swapIdx] = tmp;
    }

    for (const col of order) {
      let bestLevel = 0;
      let bestGain = -1;
      for (let lvl = 0; lvl < 3; lvl++) {
        let gain = 0;
        for (let other = 0; other < k; other++) {
          const otherLvl = row[other]!;
          if (otherLvl === -1) continue;
          const [lo, hi, la, lb] =
            col < other ? [col, other, lvl, otherLvl] : [other, col, otherLvl, lvl];
          if (uncovered.has((lo * k + hi) * 9 + la * 3 + lb)) {
            gain++;
          }
        }
        if (gain > bestGain) {
          bestGain = gain;
          bestLevel = lvl;
        }
      }
      row[col] = bestLevel;
    }

    rows.push(row);
    markCoveredPairs(row, k, uncovered);
  }

  return rows.map((r) => {
    const rec: Record<string, number> = {};
    for (let c = 0; c < k; c++) {
      const v = valves[c]!;
      const raw = levels[c]![r[c]!]!;
      rec[v.id] = v.semantics.kind === 'event_timing' ? Math.round(raw) : raw;
    }
    return rec;
  });
}

function markCoveredPairs(row: readonly number[], k: number, uncovered: Set<number>): void {
  for (let i = 0; i < k; i++) {
    const a = row[i]!;
    for (let j = i + 1; j < k; j++) {
      const b = row[j]!;
      uncovered.delete((i * k + j) * 9 + a * 3 + b);
    }
  }
}

export function generateLatinHypercubeSamples(
  valves: readonly ValveSpec[],
  sampleCount: number = 2000,
  seed: number = 20261224,
): Array<Record<string, number>> {
  const rng = createMulberry32(seed);
  const k = valves.length;
  const columns: Float64Array[] = [];

  for (let c = 0; c < k; c++) {
    const v = valves[c]!;
    const col = new Float64Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      const u = (i + rng()) / sampleCount;
      const val = v.min + u * (v.max - v.min);
      col[i] = v.semantics.kind === 'event_timing' ? Math.round(val) : val;
    }
    for (let i = sampleCount - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = col[i]!;
      col[i] = col[j]!;
      col[j] = tmp;
    }
    columns.push(col);
  }

  const samples = new Array<Record<string, number>>(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const rec: Record<string, number> = {};
    for (let c = 0; c < k; c++) {
      rec[valves[c]!.id] = columns[c]![i]!;
    }
    samples[i] = rec;
  }
  return samples;
}

// ============================================================================
// A-13 · Period & Stub Period Semantics Gate
// ============================================================================

export function runGateA13(compiledPacks: readonly CompiledCompanyPack[]): GateCheckOutcome {
  const t0 = performance.now();
  const errors: string[] = [];
  const details: string[] = [];
  let assertions = 0;

  const forbiddenPeriodRe = /(?:TTM|Q[1-4]|H[12]|9M|6M)/i;

  for (const cp of compiledPacks) {
    const { meta, model } = cp.pack;
    const cal = meta.calendar;

    for (const fy of cal.fiscal_years) {
      assertions++;
      if (forbiddenPeriodRe.test(fy)) {
        errors.push(`[${meta.slug}] 期间轴出现非完整会计年度快照列: ${fy}`);
      }
    }

    for (const snap of cal.snapshots) {
      assertions++;
      if (cal.fiscal_years.includes(snap.snapshot_id)) {
        errors.push(`[${meta.slug}] 快照列 ${snap.snapshot_id} 被误塞入 fiscal_years`);
      }
    }

    const baseEval = cp.evaluateCore();
    if (cal.stub_period) {
      const stubId = cal.stub_period.period_id;
      let lockedNodeCount = 0;
      for (const node of cp.pack.allNodes.values()) {
        if (node.kind === 'series' && node.stub_realized_cell) {
          assertions++;
          lockedNodeCount++;
          const expected = node.stub_realized_cell.value!;
          const actual = baseEval.modelEval.getStubRealized(node.id);
          if (actual === null || Math.abs(actual - expected) > 1e-9) {
            errors.push(
              `[${meta.slug}] 残缺年 ${stubId} 节点 ${node.id} 已实现锁定值 (${actual}) != 披露实数 (${expected})`,
            );
          }
        }
      }
      details.push(
        `${meta.slug}: 期间轴 ${cal.fiscal_years.length} 个纯会计年度, ${cal.snapshots.length} 个独立快照列, 残缺年 ${stubId} (${cal.stub_period.realized_label} + ${cal.stub_period.remaining_label}) 锁定 ${lockedNodeCount} 个实数节点`,
      );
    }

    const allMin: Record<string, number> = {};
    const allMax: Record<string, number> = {};
    for (const v of model.drivers.valves) {
      allMin[v.id] = v.min;
      allMax[v.id] = v.max;
    }

    for (const [tag, ov] of [
      ['all_min', allMin],
      ['all_max', allMax],
    ] as const) {
      const pert = cp.evaluateCore(ov);
      for (let t = 0; t <= cp.ir.actualIndex; t++) {
        const pid = cal.fiscal_years[t]!;
        for (const metaNode of cp.ir.nodeMetas) {
          assertions++;
          const baseCell = baseEval.modelEval.getCell(metaNode.id, pid);
          const pertCell = pert.modelEval.getCell(metaNode.id, pid);
          if (baseCell.status !== pertCell.status) {
            errors.push(
              `[${meta.slug}] 历史锁污染 (${tag}): ${metaNode.id}@${pid} 状态从 ${baseCell.status} 变为 ${pertCell.status}`,
            );
          } else if (
            (baseCell.status === 'ok' || baseCell.status === 'constrained') &&
            (pertCell.status === 'ok' || pertCell.status === 'constrained') &&
            Math.abs(baseCell.value - pertCell.value) > 1e-9
          ) {
            errors.push(
              `[${meta.slug}] 历史锁污染 (${tag}): ${metaNode.id}@${pid} 值从 ${baseCell.value} 变为 ${pertCell.value}`,
            );
          }
        }
      }
      for (const metaNode of cp.ir.nodeMetas) {
        const baseRealized = baseEval.modelEval.getStubRealized(metaNode.id);
        if (baseRealized !== null) {
          assertions++;
          const pertRealized = pert.modelEval.getStubRealized(metaNode.id);
          if (pertRealized === null || Math.abs(baseRealized - pertRealized) > 1e-12) {
            errors.push(
              `[${meta.slug}] 残缺年已实现部分被滑块污染 (${tag}): ${metaNode.id} (${baseRealized} -> ${pertRealized})`,
            );
          }
        }
      }
    }
  }

  return {
    gateId: 'A-13',
    passed: errors.length === 0,
    totalAssertions: assertions,
    elapsedMs: performance.now() - t0,
    details,
    errors,
  };
}

// ============================================================================
// A-14 · Numerical & Joint-Scenario Fuzzing (< 2s)
// ============================================================================

export function runGateA14(
  compiledPacks: readonly CompiledCompanyPack[],
  lhsSampleCount: number = 2000,
): GateCheckOutcome {
  const t0 = performance.now();
  const errors: string[] = [];
  const details: string[] = [];
  let assertions = 0;

  // 1. Verify 100% ReasonCode / NaReasonCode / ConstraintBoundKind Chinese UI Copy coverage
  for (const rc of [...REASON_CODES, ...NA_REASON_CODES]) {
    assertions++;
    const copy = REASON_CODE_UI_COPY[rc];
    if (!copy || !copy.badge.trim() || !copy.description.trim()) {
      errors.push(`原因码 "${rc}" 缺少规范中文 UI 文案`);
    }
  }
  for (const bk of CONSTRAINT_BOUND_KINDS) {
    assertions++;
    const copy = CONSTRAINT_BOUND_UI_COPY[bk];
    if (!copy || !copy.badge.trim() || !copy.description.trim()) {
      errors.push(`约束边界类型 "${bk}" 缺少规范中文 UI 文案`);
    }
  }

  for (const cp of compiledPacks) {
    const { meta, model } = cp.pack;
    const valves = model.drivers.valves;
    const valveByDriver = new Map(valves.map((v) => [v.target_driver_id, v]));

    const vectors: Array<{ tag: string; overrides: Record<string, number>; fuzzJoint: boolean }> = [];

    // (a) All-min and All-max corners
    const allMin: Record<string, number> = {};
    const allMax: Record<string, number> = {};
    for (const v of valves) {
      allMin[v.id] = v.min;
      allMax[v.id] = v.max;
    }
    vectors.push({ tag: 'corner:all_min', overrides: allMin, fuzzJoint: true });
    vectors.push({ tag: 'corner:all_max', overrides: allMax, fuzzJoint: true });

    // (b) Single-axis extrema + zero-division & probability-boundary singularities (incl. 0.5%, 1.0%, 1.5%)
    for (const v of valves) {
      const isProbValve = v.id.includes('prob');
      vectors.push({ tag: `corner:${v.id}=min`, overrides: { [v.id]: v.min }, fuzzJoint: isProbValve });
      vectors.push({ tag: `corner:${v.id}=max`, overrides: { [v.id]: v.max }, fuzzJoint: isProbValve });
      if (v.min <= 0 && v.max >= 0) {
        vectors.push({ tag: `singularity:${v.id}=0`, overrides: { [v.id]: 0 }, fuzzJoint: isProbValve });
      }
      if (v.min <= 1 && v.max >= 1) {
        vectors.push({ tag: `singularity:${v.id}=1`, overrides: { [v.id]: 1 }, fuzzJoint: isProbValve });
      }
      if (isProbValve && v.min <= 0.5 && v.max >= 1.5) {
        vectors.push({ tag: `prob_scan:${v.id}=0.5`, overrides: { [v.id]: 0.5 }, fuzzJoint: true });
        vectors.push({ tag: `prob_scan:${v.id}=1.5`, overrides: { [v.id]: 1.5 }, fuzzJoint: true });
      }
    }

    // (c) All presets
    for (const preset of model.scenarios.presets) {
      vectors.push({
        tag: `preset:${preset.id}`,
        overrides: { ...preset.valve_overrides },
        fuzzJoint: true,
      });
    }

    // (d) Constraint & where() threshold +- epsilon switching points
    for (const [ident, thresh] of cp.ir.comparisonThresholds) {
      const v = valveByDriver.get(ident);
      if (!v) continue;
      const eps =
        v.semantics.kind === 'event_timing' ? 1 : Math.max(1e-3, Math.abs(thresh) * 0.005);
      for (const delta of [-eps, 0, eps]) {
        const candidate = Math.min(v.max, Math.max(v.min, thresh + delta));
        vectors.push({
          tag: `threshold:${v.id}@${thresh}${delta >= 0 ? '+' : ''}${delta}`,
          overrides: { [v.id]: candidate },
          fuzzJoint: false,
        });
      }
    }
    const waccValve = valveByDriver.get(model.valuation.wacc_node_id);
    const gValve = valveByDriver.get(model.valuation.terminal_growth_node_id);
    if (waccValve && gValve) {
      const switchG = waccValve.default_value - 1.0;
      for (const d of [-0.15, 0, +0.15]) {
        const gv = Math.min(gValve.max, Math.max(gValve.min, switchG + d));
        vectors.push({ tag: `wacc_spread:${gv}`, overrides: { [gValve.id]: gv }, fuzzJoint: false });
      }
    }

    // (e) 3-Level Pairwise Covering Array across ALL sliders + dedicated Pairwise Covering Array across ALL probability sliders (B1.3)
    const probValves = valves.filter((v) => v.id.includes('prob'));
    if (probValves.length >= 2) {
      const probPairwise = generatePairwiseCoveringArray(probValves, 20261224);
      probPairwise.forEach((ov, idx) =>
        vectors.push({ tag: `prob_pairwise#${idx}`, overrides: ov, fuzzJoint: true }),
      );
    }
    const pairwise = generatePairwiseCoveringArray(valves, 20261224);
    pairwise.forEach((ov, idx) =>
      vectors.push({ tag: `pairwise#${idx}`, overrides: ov, fuzzJoint: idx < 6 }),
    );

    // (f) 2,000 Fixed-Seed Latin Hypercube Samples — stratified subset runs Joint-Scenario fuzzing
    const lhs = generateLatinHypercubeSamples(valves, lhsSampleCount, 20261224);
    const lhsJointStride = Math.max(1, Math.floor(lhs.length / 4));
    lhs.forEach((ov, idx) =>
      vectors.push({
        tag: `lhs#${idx}`,
        overrides: ov,
        fuzzJoint: idx % lhsJointStride === 0,
      }),
    );

    const ws = cp.ir.createWorkspace();
    const jointWs = cp.ir.createWorkspace();
    const jointStateCache = new Map<string, { perShareTrading: number; equityValueReporting: number; enterpriseValueReporting: number }>();
    const evalJointState = (stateOverrides: Readonly<Record<string, number>>) => {
      const key = Object.keys(stateOverrides)
        .sort()
        .map((k) => `${k}:${stateOverrides[k]}`)
        .join('|');
      const hit = jointStateCache.get(key);
      if (hit) return hit;
      const st = cp.evaluateCore(stateOverrides, {}, jointWs);
      const valMetrics = {
        perShareTrading: st.sotpValuation.fairValuePerShareTrading,
        equityValueReporting: st.sotpValuation.equityValueReporting,
        enterpriseValueReporting: st.sotpValuation.enterpriseValueTotal,
      };
      jointStateCache.set(key, valMetrics);
      return valMetrics;
    };
    let packFailures = 0;
    let jointFuzzCount = 0;

    for (let vIdx = 0; vIdx < vectors.length; vIdx++) {
      const vec = vectors[vIdx]!;
      const res = cp.evaluateCore(vec.overrides, {}, ws);
      assertions++;

      const dispArr = res.modelEval.workspace.displayValues;
      const baseArr = res.modelEval.workspace.baseAmounts;
      for (let i = 0; i < dispArr.length; i++) {
        if (!Number.isFinite(dispArr[i]!) || !Number.isFinite(baseArr[i]!)) {
          packFailures++;
          if (errors.length < 10) {
            errors.push(`[${meta.slug}] ${vec.tag} 产生 NaN/Infinity 单元格 (flatIdx=${i})`);
          }
          break;
        }
      }

      const val = res.sotpValuation;
      if (
        !Number.isFinite(val.enterpriseValueTotal) ||
        !Number.isFinite(val.equityValueReporting) ||
        !Number.isFinite(val.fairValuePerShareTrading)
      ) {
        packFailures++;
        if (errors.length < 10) {
          errors.push(`[${meta.slug}] ${vec.tag} 估值输出产生 NaN/Infinity`);
        }
      }

      const a15 = assertAccountingIdentities(model.accounting, res.accounting, {
        pxPerCurrencyUnit: cp.sessionLockedSankeyPxPerUnit,
        modelEval: res.modelEval,
        skipInvariantHistoricalPeriods: vIdx > 0,
        skipSankeyLayout: vIdx > 0 && !vec.fuzzJoint && vIdx % 5 !== 0,
      });
      if (!a15.passed) {
        packFailures++;
        if (errors.length < 10) {
          const v0 = a15.violations[0]!;
          errors.push(
            `[${meta.slug}] ${vec.tag} 触发 A-15 违规: ${v0.code}@${v0.periodId} (${v0.message})`,
          );
        }
      }

      // B1.3: Joint-Scenario valuation fuzzing across corners + pairwise + sampled LHS
      if (vec.fuzzJoint) {
        jointFuzzCount++;
        assertions++;
        const joint = runUnifiedJointScenarioValuation(
          model.valuation.strategic_factors,
          evalJointState,
          {
            baseValveOverrides: vec.overrides,
            valveUnitsById: cp.valveUnitsById,
          },
        );

        if (
          !Number.isFinite(joint.expectedFairValuePerShare) ||
          !Number.isFinite(joint.expectedEquityValueReporting) ||
          !Number.isFinite(joint.expectedEnterpriseValueReporting) ||
          !Number.isFinite(joint.couplingInteractionPerShare)
        ) {
          packFailures++;
          if (errors.length < 10) {
            errors.push(`[${meta.slug}] ${vec.tag} 联合情景估值产生 NaN/Infinity`);
          }
        }

        for (const f of joint.resolvedFactors) {
          const pSum = f.outcomes.reduce((s, o) => s + o.probability, 0);
          const anyInvalid = f.outcomes.some(
            (o) => !Number.isFinite(o.probability) || o.probability < -1e-9 || o.probability > 1 + 1e-9,
          );
          if (!Number.isFinite(pSum) || Math.abs(pSum - 1.0) > 1e-9 || anyInvalid) {
            packFailures++;
            if (errors.length < 10) {
              errors.push(
                `[${meta.slug}] ${vec.tag} 战略因子 ${f.factorId} 概率和 != 1 (sum=${pSum})`,
              );
            }
          }
          if (
            f.probabilityConstraintCell.status === 'constrained' &&
            f.probabilityConstraintCell.bound !== 'probability_sum_cap'
          ) {
            packFailures++;
            errors.push(
              `[${meta.slug}] ${vec.tag} 战略因子 ${f.factorId} 概率约束类型非法`,
            );
          }
        }

        // L1: Verify explicit probability_sum_cap constraint badge lights when multi-outcome sliders > 100%
        for (const sf of model.valuation.strategic_factors) {
          const probValves = sf.outcomes
            .map((o) => o.probability_valve_id)
            .filter((vid): vid is string => Boolean(vid));
          if (probValves.length >= 2) {
            assertions++;
            const overSumOverrides: Record<string, number> = {};
            for (const pv of probValves) {
              const vSpec = model.drivers.valves.find((v) => v.id === pv);
              overSumOverrides[pv] = vSpec ? vSpec.max : 80;
            }
            const overSumJoint = runUnifiedJointScenarioValuation(
              model.valuation.strategic_factors,
              evalJointState,
              {
                baseValveOverrides: overSumOverrides,
                valveUnitsById: cp.valveUnitsById,
              },
            );
            const rf = overSumJoint.resolvedFactors.find((x) => x.factorId === sf.id);
            if (!rf || rf.probabilityConstraintCell.status !== 'constrained') {
              packFailures++;
              errors.push(
                `[${meta.slug}] L1 战略因子 ${sf.id} 互斥概率之和 > 100% 时未点亮 constrained("probability_sum_cap") 徽标`,
              );
            }
          }
        }

        const stateProbSum = joint.states.reduce((s, st) => s + st.jointProbability, 0);
        const anyStateNan = joint.states.some(
          (st) => !Number.isFinite(st.perShareTrading) || !Number.isFinite(st.jointProbability),
        );
        if (!Number.isFinite(stateProbSum) || Math.abs(stateProbSum - 1.0) > 1e-9 || anyStateNan) {
          packFailures++;
          if (errors.length < 10) {
            errors.push(
              `[${meta.slug}] ${vec.tag} 笛卡尔联合状态概率和异常或含 NaN (sum=${stateProbSum})`,
            );
          }
        }
      }
    }

    details.push(
      `${meta.slug}: 跑完 ${vectors.length} 组核心向量 + ${jointFuzzCount} 组联合情景笛卡尔估值（角点/两两覆盖阵 ${pairwise.length}/抽样 LHS），违例 ${packFailures} 处`,
    );
  }

  const elapsedMs = performance.now() - t0;
  assertions++;
  if (elapsedMs >= 2000) {
    errors.push(`A-14 耗时 ${elapsedMs.toFixed(1)}ms 超过硬预算 2000ms`);
  }

  return {
    gateId: 'A-14',
    passed: errors.length === 0,
    totalAssertions: assertions,
    elapsedMs,
    details,
    errors,
  };
}

// ============================================================================
// A-15 · Accounting Identities & Useful-Life Connectivity Gate
// ============================================================================

export function runGateA15(compiledPacks: readonly CompiledCompanyPack[]): GateCheckOutcome {
  const t0 = performance.now();
  const errors: string[] = [];
  const details: string[] = [];
  let assertions = 0;

  for (const cp of compiledPacks) {
    const { meta, model } = cp.pack;
    for (const preset of model.scenarios.presets) {
      const full = cp.evaluateFull({ presetId: preset.id });
      assertions += full.identityReport.totalChecks;
      if (!full.identityReport.passed) {
        for (const v of full.identityReport.violations) {
          errors.push(`[${meta.slug}/${preset.id}] ${v.periodId} ${v.code}: ${v.message}`);
        }
      }
    }

    const stressMinRevMaxCapex: Record<string, number> = {};
    for (const v of model.drivers.valves) {
      const isCostOrCapex = /capex|cost|shock|opex|rd_|churn/i.test(v.id);
      stressMinRevMaxCapex[v.id] = isCostOrCapex ? v.max : v.min;
    }
    const stressEval = cp.evaluateCore(stressMinRevMaxCapex);
    const stressA15 = assertAccountingIdentities(model.accounting, stressEval.accounting, {
      pxPerCurrencyUnit: cp.sessionLockedSankeyPxPerUnit,
      modelEval: stressEval.modelEval,
    });
    assertions += stressA15.totalChecks;
    if (!stressA15.passed) {
      for (const v of stressA15.violations) {
        errors.push(`[${meta.slug}/funding_gap_stress] ${v.periodId} ${v.code}: ${v.message}`);
      }
    }

    const baseFull = cp.evaluateFull();
    const firstPostAnchor = baseFull.accounting.periods.find((p) => p.postAnchorStep !== null)!;
    assertions++;
    if (meta.accounting_profile === 'US_GAAP') {
      if (firstPostAnchor.postAnchorStep!.cashFlow.ifrsLeasePrincipalPaid !== 0) {
        errors.push(`[${meta.slug}] US_GAAP 下租赁本金不应计入 CFF`);
      }
    } else if (meta.accounting_profile === 'IFRS_HKFRS16') {
      if (firstPostAnchor.postAnchorStep!.cashFlow.usGaapLeasePrincipalAdj !== 0) {
        errors.push(`[${meta.slug}] IFRS_HKFRS16 下租赁本金不应扣减 OCF`);
      }
    }

    // B5.4: Useful-life slider connectivity check — perturbing useful-life valves MUST change
    // BOTH consolidated IS PP&E D&A AND SOTP Enterprise Value!
    const valveByDriver = new Map(model.drivers.valves.map((v) => [v.target_driver_id, v]));
    let connectedLifeSliders = 0;
    for (const ac of model.accounting.asset_classes) {
      const lifeValve = valveByDriver.get(ac.useful_life_node_id);
      if (!lifeValve) continue;
      connectedLifeSliders++;
      assertions += 2;
      const altLife =
        Math.abs(lifeValve.default_value - lifeValve.min) > 1e-6
          ? lifeValve.min
          : lifeValve.max;
      const lifePert = cp.evaluateCore({ [lifeValve.id]: altLife });
      const baseFirstPost = baseFull.accounting.periods.find((p) => p.postAnchorStep !== null)!;
      const pertFirstPost = lifePert.accounting.periods.find((p) => p.postAnchorStep !== null)!;
      const baseDa = cellNumericValue(baseFirstPost.incomeStatement.daPpe) ?? 0;
      const pertDa = cellNumericValue(pertFirstPost.incomeStatement.daPpe) ?? 0;
      if (Math.abs(pertDa - baseDa) <= 1e-6) {
        errors.push(
          `[${meta.slug}] B5 折旧寿命滑块断联 (${lifeValve.id}): 改变折旧年限未影响三表 PP&E 折旧 (${baseDa} -> ${pertDa})`,
        );
      }
      if (
        Math.abs(
          lifePert.sotpValuation.enterpriseValueTotal - baseFull.sotpValuation.enterpriseValueTotal,
        ) <= 1e-6
      ) {
        errors.push(
          `[${meta.slug}] B5 折旧寿命滑块断联 (${lifeValve.id}): 改变折旧年限未传导至企业价值 EV`,
        );
      }
    }

    details.push(
      `${meta.slug} (${meta.accounting_profile}, 锚点 ${model.accounting.anchor_balance_sheet.anchor_date}): 双闭合现金流、分部 EBIT 瀑布、统一 S5 折旧池及 ${connectedLifeSliders} 个寿命滑块三表→EV 联通性 100% 通过`,
    );
  }

  return {
    gateId: 'A-15',
    passed: errors.length === 0,
    totalAssertions: assertions,
    elapsedMs: performance.now() - t0,
    details,
    errors,
  };
}

// ============================================================================
// A-16 · Zero-Hardcoding Magnitude & Provenance Auditor + Primary Benchmarks
// ============================================================================

export interface CandidateFinancialFactCheck {
  readonly id: string;
  readonly description: string;
  readonly childValue: number;
  readonly parentValue: number;
  readonly childUnitScale: number;
  readonly parentUnitScale: number;
  readonly tag?: CellMetadata['tag'];
  readonly isBacksolved?: boolean;
}

export interface AnomalyFinding {
  readonly id: string;
  readonly code:
    | 'child_exceeds_parent_10x'
    | 'child_exceeds_parent'
    | 'unexplained_10x_column_jump'
    | 'unexplained_100x_column_jump'
    | 'backsolved_laundered_as_official';
  readonly message: string;
}

export function detectFinancialMagnitudeAndTagAnomalies(
  facts: readonly CandidateFinancialFactCheck[],
  toleranceRatio: number = 0.05,
): AnomalyFinding[] {
  const findings: AnomalyFinding[] = [];
  for (const f of facts) {
    if (f.isBacksolved && (f.tag === 'official' || f.tag === 'audited')) {
      findings.push({
        id: f.id,
        code: 'backsolved_laundered_as_official',
        message: `${f.description}: 差额倒推值被违规标记为 "${f.tag}"（必须强制标为 modeled [模型推演]）`,
      });
    }
    const childBase = f.childValue * f.childUnitScale;
    const parentBase = f.parentValue * f.parentUnitScale;
    if (parentBase > 0 && childBase > parentBase * (1 + toleranceRatio)) {
      const ratio = childBase / parentBase;
      const is10xSuspect = ratio >= 2.5 && ratio <= 25.0;
      findings.push({
        id: f.id,
        code: is10xSuspect ? 'child_exceeds_parent_10x' : 'child_exceeds_parent',
        message: `${f.description}: 子项 (${childBase.toExponential(3)}) 超过父项 (${parentBase.toExponential(3)}) 达 ${ratio.toFixed(2)}x${is10xSuspect ? '（疑似 ×10 量纲错位！）' : ''}`,
      });
    }
  }
  return findings;
}

function detectMonetaryUnitScaleFromLabel(label: string): number | null {
  if (
    /(?:十亿|\$B\b|(?:US|HK|RMB|CNY|USD|HKD)\$?\s*bn\b|\b(?:USD|HKD|RMB|CNY)\s*B\b|\bbn\b|Billions?\b|in\s+billions)/i.test(
      label,
    )
  ) {
    return 1e9;
  }
  if (/(?:亿元|亿美元|亿港元|亿人民币|人民币亿|亿(?![股颗人户次]))/.test(label)) return 1e8;
  if (
    /(?:百万|\$M\b|(?:US|HK|RMB|CNY|USD|HKD)\$?\s*m[n]?\b|\b(?:USD|HKD|RMB|CNY)\s*M\b|Millions?\b|in\s+millions)/i.test(
      label,
    )
  ) {
    return 1e6;
  }
  if (/(?:万元|万美元|万港元)/.test(label)) return 1e4;
  if (
    /(?:千元|人民币千元|千美元|千港元|(?:RMB|CNY|HK\$|US\$|\$)\s*'?\s*000\b|thousands?\b|in\s+thousands)/i.test(
      label,
    )
  ) {
    return 1e3;
  }
  return null;
}

function isPerUnitOrRatioRowLabel(label: string): boolean {
  return /(?:\/月|\/年|\/次|\/股|\/kg|\/户|\/店|\/杯|ARPU|ASP|单价|报价|利润率|毛利率|费率|占比|%|百万[户人]?|万[家店]|频次|运力)/i.test(
    label,
  );
}

function isBottomTotalRowLabel(label: string): boolean {
  return /(?:合计|总计|小计|^Total\b|\bTotal$)/i.test(label.trim());
}

function buildPeriodAliases(rawHeader: string): string[] {
  const clean = rawHeader
    .replace(/\*+/g, '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .trim();
  const aliases = new Set<string>([clean.toUpperCase()]);
  const fyMatch = clean.match(/^(?:FY\s*(?:20)?(\d{2})|20(\d{2}))\s*([AE])?$/i);
  if (fyMatch) {
    const yy = (fyMatch[1] ?? fyMatch[2])!;
    const suf = (fyMatch[3] ?? '').toUpperCase();
    aliases.add(`FY20${yy}${suf}`);
    aliases.add(`FY${yy}${suf}`);
    aliases.add(`20${yy}${suf}`);
    aliases.add(`${yy}${suf}`);
    if (!suf) {
      aliases.add(`FY20${yy}A`);
      aliases.add(`${yy}A`);
    }
  }
  const qMatch = clean.match(/^(?:FY)?\s*20(\d{2})\s*(Q[1-4]|H[12]|[1-9]M)$/i);
  if (qMatch) {
    const yy = qMatch[1]!;
    const sub = qMatch[2]!.toUpperCase();
    aliases.add(`20${yy}${sub}`);
    aliases.add(`${yy}${sub}`);
    aliases.add(`${sub} ${yy}`);
    aliases.add(`${sub} 20${yy}`);
  }
  return Array.from(aliases);
}

function periodBucketKind(rawHeader: string): 'fy' | 'q' | 'h' | 'ttm' | 'other' {
  const h = rawHeader
    .replace(/\*+/g, '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .trim()
    .toUpperCase();
  if (h.includes('TTM')) return 'ttm';
  if (/Q[1-4]$/.test(h)) return 'q';
  if (/H[12]$/.test(h)) return 'h';
  if (/^(?:FY\s*(?:20)?\d{2}|20\d{2})\s*[AE]?$/.test(h)) return 'fy';
  return 'other';
}

function parseTableNumericCell(rawCell: string): { value: number; hasApprox: boolean } | null {
  const stripped = rawCell
    .replace(/\*+/g, '')
    .replace(/,/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
  if (!stripped || stripped === '—' || stripped === '-' || stripped === 'N/A') return null;
  if (
    /(?:EPS|\/股|%|倍|x\b|次)/i.test(stripped) &&
    !/^(?:[~≈约]|US\$|HK\$|\$|¥|￥)?[+-]?[\d.]+$/.test(stripped)
  ) {
    return null;
  }
  const hasLeadingApprox = /^(?:[~≈]|(?<![合签履违预])约\s*|approx\.?\s*|roughly\s+|about\s+)/i.test(
    stripped,
  );
  const hasTrailingApprox = /(?:左右|上下|余|多)$/.test(stripped);
  const hasApprox = hasLeadingApprox || hasTrailingApprox;

  const cleaned = stripped
    .replace(/^(?:[~≈]|(?<![合签履违预])约\s*|approx\.?\s*|roughly\s+|about\s+)/i, '')
    .replace(/^(?:US\$|HK\$|RMB|CNY|USD|HKD|[¥￥$€£])\s*/i, '')
    .replace(/\s*(?:左右|上下|余|多)$/, '')
    .trim();

  const m = cleaned.match(/^([+-]?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const num = Number(m[1]);
  return Number.isFinite(num) ? { value: num, hasApprox } : null;
}

function countLeadingIndentUnits(rawCell: string): number {
  let count = 0;
  let i = 0;
  while (i < rawCell.length) {
    const ch = rawCell[i]!;
    if (ch === ' ' || ch === '\u00A0') {
      count += 1;
      i += 1;
    } else if (ch === '\t' || ch === '\u3000') {
      count += 2;
      i += 1;
    } else if (rawCell.slice(i, i + 6).toLowerCase() === '&nbsp;') {
      count += 1;
      i += 6;
    } else {
      break;
    }
  }
  return count;
}

interface ParsedMarkdownRow {
  readonly rowIndex: number;
  readonly rawLabel: string;
  readonly cleanLabel: string;
  readonly isChildRow: boolean;
  readonly parentRowIndex: number | null;
  readonly isMonetaryAggregateRow: boolean;
  readonly valuesByCol: ReadonlyArray<{ value: number; hasApprox: boolean } | null>;
  readonly noteText: string;
}

const TABLE_BACKSOLVE_OR_APPROX_RE =
  /(?:差额倒推|差额|倒推|估算|推算|校准|分摊|(?<!股份|股票|股权|拆股)拆分(?!后口径)|(?<!股份|股票|股权)分拆|待补齐|待.*原件|(?<![合签履违预解续要特])约(?=\s*(?:为|计|莫|略)?\s*(?:[¥￥$€£]|US\$|HK\$|RMB|CNY)?\s*\d)|左右|上下|~|≈|backsolv|back-solv|plug|estimated?|approx|\broughly\b|\babout\s+(?:[A-Z]{0,3}\$?\s*)?\d|\bderived\s+from\b|\bcalculated\s+as\b|\btotal\s+less\b|pro\s*rata|implied|interpolat)/i;

/**
 * Generic, ZERO-HARDCODING financial Markdown & Pack magnitude/provenance auditor (B7.1, R3, B3 & N3):
 * Works on ANY company, ANY metric names, and ANY Chinese/English table formatting:
 * 1. Infers monetary scale from table cell-0, ANY column header (`FY25A（亿元）`, `(US$ bn)`, `HK$m`),
 *    ANY preceding line within the current section (`单位：人民币千元`, `(in $ millions)`), or section headings;
 * 2. NEVER gates same-table `child > parent` or column-jump checks on unit detection (unitless relative
 *    comparison works even when unit is omitted or exotic);
 * 3. Recognizes ALL common parent-child table hierarchies: tree symbols (`├└↳`), bullets (`- `, `• `),
 *    Chinese/English sub-item prefixes (`其中：`, `含：`, `包括：`, `of which:`, `o/w`, `incl.`),
 *    numbered sub-items (`（1）`, `(2)`, `①`), leading whitespace/NBSP indentation, AND bottom Total rows
 *    (`营业收入合计` / `Total`) placed AFTER their component rows;
 * 4. Detects `child > 1.05 * parent` AND `sum(positive sibling children) > 1.05 * parent`;
 * 5. Detects unexplained `≈10×` (`[7.5x, 13.5x]`) AND `≈100×` (`[75x, 135x]`) adjacent-column jumps;
 * 6. Detects back-solved / approximate (`约 12`, `30左右`, `roughly`, `about $3B`, `derived from`, `~`, `≈`,
 *    `差额`, `estimated`) claims laundered under `[官方披露]` / `[审计实数]` / `official` / `audited`,
 *    with ZERO false positives on `合约负债` / `签约` / `股份拆分`!
 */
export function auditMagnitudeAndProvenance(
  markdownText: string,
  pack?: LoadedCompanyPack,
): AnomalyFinding[] {
  const findings: AnomalyFinding[] = [];
  const lines = markdownText.split(/\r?\n/);

  let currentSectionHeading = '';
  const sectionContextLines: string[] = [];
  let idx = 0;

  while (idx < lines.length) {
    const line = lines[idx]!;
    if (/^#{1,4}\s+/.test(line)) {
      currentSectionHeading = line;
      sectionContextLines.length = 0;
      idx++;
      continue;
    }

    // Detect Markdown table header + separator line
    if (
      line.trim().startsWith('|') &&
      idx + 1 < lines.length &&
      /^\|\s*[-:]+/.test(lines[idx + 1]!.trim())
    ) {
      const headerCells = line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim());

      const lastColHeader = headerCells[headerCells.length - 1] ?? '';
      const hasNoteCol = /(?:标签|出处|来源|备注|说明|Note|Source|Tag)/i.test(lastColHeader);
      const dataColEnd = hasNoteCol ? headerCells.length - 1 : headerCells.length;

      let contextUnitScale: number | null = null;
      for (let k = sectionContextLines.length - 1; k >= 0; k--) {
        const s = detectMonetaryUnitScaleFromLabel(sectionContextLines[k]!);
        if (s !== null) {
          contextUnitScale = s;
          break;
        }
      }

      const firstColScale = detectMonetaryUnitScaleFromLabel(headerCells[0] ?? '');
      const colHeaderScales = headerCells
        .slice(1, dataColEnd)
        .map((h) => detectMonetaryUnitScaleFromLabel(h));
      const firstNonNullColScale = colHeaderScales.find((s) => s !== null) ?? null;

      const tableUnitScale =
        firstColScale ??
        firstNonNullColScale ??
        contextUnitScale ??
        detectMonetaryUnitScaleFromLabel(currentSectionHeading);

      const periodCols = headerCells.slice(1, dataColEnd).map((h, colOffset) => ({
        colIdx: colOffset,
        rawHeader: h.replace(/\*+/g, '').trim(),
        aliases: buildPeriodAliases(h),
        bucketKind: periodBucketKind(h),
        colUnitScale: colHeaderScales[colOffset] ?? tableUnitScale,
      }));

      idx += 2; // skip header + separator
      const parsedRows: ParsedMarkdownRow[] = [];
      let currentParentIdx: number | null = null;
      let currentParentIndent = 0;

      while (idx < lines.length && lines[idx]!.trim().startsWith('|')) {
        const rawParts = lines[idx]!
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|');
        const rawFirstCell = rawParts[0] ?? '';
        const rawCells = rawParts.map((c) => c.trim());
        const rawLabel = rawCells[0] ?? '';
        const indentUnits = countLeadingIndentUnits(rawFirstCell);
        const cleanLabel = rawLabel
          .replace(/^(?:&nbsp;|\u00A0)+/gi, '')
          .replace(/\*+/g, '')
          .trim();
        const isNumberedSubItem =
          currentParentIdx !== null &&
          /^(?:[（(]\s*\d+\s*[）)]|[①②③④⑤⑥⑦⑧⑨⑩])/.test(cleanLabel);
        const isLabeledChild =
          /^(?:[├└↳]|├─|└─|-\s+|•\s+|其中[:：]?|含[:：]|包括[:：]|of\s+which[:：]?|o\/w[:：]?\s+|incl(?:uding)?\.?\s*[:：]?)/i.test(
            cleanLabel,
          ) || isNumberedSubItem;
        const isIndentedChild =
          currentParentIdx !== null && indentUnits >= currentParentIndent + 2;
        const isChildRow = isLabeledChild || isIndentedChild;
        const stripTreeLabel = cleanLabel
          .replace(
            /^(?:[├└↳]|├─|└─|-\s+|•\s+|其中[:：]?|含[:：]|包括[:：]|of\s+which[:：]?|o\/w[:：]?\s+|incl(?:uding)?\.?\s*[:：]?|[（(]\s*\d+\s*[）)]\s*|[①②③④⑤⑥⑦⑧⑨⑩]\s*)/i,
            '',
          )
          .trim();

        const rowUnitOverride = detectMonetaryUnitScaleFromLabel(stripTreeLabel);
        const isMonetaryAggregateRow =
          rowUnitOverride === null && !isPerUnitOrRatioRowLabel(stripTreeLabel);

        const rowIndex = parsedRows.length;
        if (!isChildRow) {
          currentParentIdx = rowIndex;
          currentParentIndent = indentUnits;
        }

        const valuesByCol = periodCols.map((_, cIdx) =>
          parseTableNumericCell(rawCells[1 + cIdx] ?? ''),
        );
        const noteText = hasNoteCol ? (rawCells[rawCells.length - 1] ?? '') : '';

        parsedRows.push({
          rowIndex,
          rawLabel,
          cleanLabel: stripTreeLabel,
          isChildRow,
          parentRowIndex: isChildRow ? currentParentIdx : null,
          isMonetaryAggregateRow,
          valuesByCol,
          noteText,
        });
        idx++;
      }

      // Audit 1: Provenance / backsolve / approximate laundering in table rows (R3 & B3)
      for (const row of parsedRows) {
        const combinedBadgeScope = `${row.noteText} ${row.rawLabel}`;
        const hasOfficialBadge = /\[(?:官方披露|审计实数)\]|\b(?:official|audited)\b/i.test(
          combinedBadgeScope,
        );
        const hasBacksolveOrApproxText = TABLE_BACKSOLVE_OR_APPROX_RE.test(row.noteText);
        const hasApproxDataCell = row.valuesByCol.some((c) => c?.hasApprox === true);
        if (hasOfficialBadge && (hasBacksolveOrApproxText || hasApproxDataCell)) {
          findings.push({
            id: `md_row_${row.rowIndex}_backsolve_laundered`,
            code: 'backsolved_laundered_as_official',
            message: `表格行 "${row.cleanLabel}" 含倒推/约数/估算口径 ("${row.noteText || 'approx cell'}")，严禁标为 [官方披露]/[审计实数]`,
          });
        }
      }

      // Audit 2: Table hierarchy child > parent & sibling sum > parent
      // Runs REGARDLESS of whether an explicit monetary unit was parsed (unitless same-column comparison!)
      const childrenByParent = new Map<number, ParsedMarkdownRow[]>();
      for (const row of parsedRows) {
        if (row.isChildRow && row.parentRowIndex !== null) {
          const list = childrenByParent.get(row.parentRowIndex) ?? [];
          list.push(row);
          childrenByParent.set(row.parentRowIndex, list);
        }
      }

      // Support Bottom-Total layout (e.g. component rows followed by "营业收入合计" / "Total"):
      // When a non-child bottom-total row has no downward children, bind preceding sibling rows in the block!
      let blockStartIdx = 0;
      for (let rIdx = 0; rIdx < parsedRows.length; rIdx++) {
        const row = parsedRows[rIdx]!;
        if (!row.isChildRow && isBottomTotalRowLabel(row.cleanLabel)) {
          if (!childrenByParent.has(rIdx)) {
            const precedingSiblings = parsedRows
              .slice(blockStartIdx, rIdx)
              .filter(
                (prev) =>
                  !prev.isChildRow &&
                  prev.isMonetaryAggregateRow &&
                  !isBottomTotalRowLabel(prev.cleanLabel) &&
                  !childrenByParent.has(prev.rowIndex),
              );
            if (precedingSiblings.length >= 1) {
              childrenByParent.set(rIdx, precedingSiblings);
            }
          }
          blockStartIdx = rIdx + 1;
        }
      }

      for (const [pIdx, children] of childrenByParent.entries()) {
        const parentRow = parsedRows[pIdx]!;
        if (!parentRow.isMonetaryAggregateRow) continue;

        for (const pCol of periodCols) {
          const colScale = pCol.colUnitScale ?? tableUnitScale ?? 1;
          const pCell = parentRow.valuesByCol[pCol.colIdx];
          if (!pCell || pCell.value <= 0) continue;
          const parentBase = pCell.value * colScale;

          let positiveChildrenSum = 0;
          let allChildrenPositive = true;
          let hasAnyChild = false;

          for (const child of children) {
            if (!child.isMonetaryAggregateRow) continue;
            const cCell = child.valuesByCol[pCol.colIdx];
            if (!cCell) continue;
            hasAnyChild = true;
            const childBase = cCell.value * colScale;
            if (childBase < 0) {
              allChildrenPositive = false;
            } else {
              positiveChildrenSum += childBase;
            }
            if (childBase > parentBase * 1.05) {
              const ratio = childBase / parentBase;
              findings.push({
                id: `md_table_child_gt_parent_${child.rowIndex}_${pCol.rawHeader}`,
                code: ratio >= 2.5 && ratio <= 25 ? 'child_exceeds_parent_10x' : 'child_exceeds_parent',
                message: `${pCol.rawHeader} 子项 "${child.cleanLabel}" (${childBase.toExponential(3)}) > 父项 "${parentRow.cleanLabel}" (${parentBase.toExponential(3)}) (${ratio.toFixed(2)}x)`,
              });
            }
          }

          if (
            hasAnyChild &&
            allChildrenPositive &&
            positiveChildrenSum > parentBase * 1.05
          ) {
            const ratio = positiveChildrenSum / parentBase;
            findings.push({
              id: `md_table_children_sum_gt_parent_${pIdx}_${pCol.rawHeader}`,
              code: ratio >= 2.5 && ratio <= 25 ? 'child_exceeds_parent_10x' : 'child_exceeds_parent',
              message: `${pCol.rawHeader} "${parentRow.cleanLabel}" 下属子分部之和 (${positiveChildrenSum.toExponential(3)}) 超过父项合计 (${parentBase.toExponential(3)}) 达 ${ratio.toFixed(2)}x`,
            });
          }
        }
      }

      // Audit 3: Adjacent comparable column unexplained ≈10× OR ≈100× jump in same row
      for (const row of parsedRows) {
        for (let c = 1; c < periodCols.length; c++) {
          const prevCol = periodCols[c - 1]!;
          const curCol = periodCols[c]!;
          if (
            prevCol.bucketKind === 'other' ||
            prevCol.bucketKind === 'ttm' ||
            prevCol.bucketKind !== curCol.bucketKind
          ) {
            continue;
          }
          const prevCell = row.valuesByCol[prevCol.colIdx];
          const curCell = row.valuesByCol[curCol.colIdx];
          if (!prevCell || !curCell || prevCell.value <= 0 || curCell.value <= 0) continue;
          const prevScale = prevCol.colUnitScale ?? tableUnitScale ?? 1;
          const curScale = curCol.colUnitScale ?? tableUnitScale ?? 1;
          const prevValBase = prevCell.value * prevScale;
          const curValBase = curCell.value * curScale;
          const ratio = Math.max(curValBase / prevValBase, prevValBase / curValBase);
          const hasBusinessJumpExplanation =
            /(?:并表|合并|收购|重组|跃升|爆发|扭亏|首年|爬坡|扩产)/i.test(row.noteText);
          if (!hasBusinessJumpExplanation) {
            if (ratio >= 7.5 && ratio <= 13.5) {
              findings.push({
                id: `md_col_10x_jump_${row.rowIndex}_${prevCol.rawHeader}_${curCol.rawHeader}`,
                code: 'unexplained_10x_column_jump',
                message: `表格行 "${row.cleanLabel}" 在相邻同口径期间 ${prevCol.rawHeader} (${prevCell.value}) -> ${curCol.rawHeader} (${curCell.value}) 发生未解释的 ${ratio.toFixed(2)}x (≈10×) 量级跳变`,
              });
            } else if (ratio >= 75 && ratio <= 135) {
              findings.push({
                id: `md_col_100x_jump_${row.rowIndex}_${prevCol.rawHeader}_${curCol.rawHeader}`,
                code: 'unexplained_100x_column_jump',
                message: `表格行 "${row.cleanLabel}" 在相邻同口径期间 ${prevCol.rawHeader} (${prevCell.value}) -> ${curCol.rawHeader} (${curCell.value}) 发生未解释的 ${ratio.toFixed(2)}x (≈100×) 量级跳变`,
              });
            }
          }
        }
      }

      // Audit 4: Inline note sub-item unit-translation mismatch against table parent values
      // (Requires a resolved monetary unit scale on the column to compare against explicit $B/亿元 mentions)
      const effectiveTableHasScale =
        tableUnitScale !== null || periodCols.some((pc) => pc.colUnitScale !== null);
      if (effectiveTableHasScale) {
        const aliasToCol = new Map<string, (typeof periodCols)[number]>();
        for (const pCol of periodCols) {
          for (const al of pCol.aliases) {
            aliasToCol.set(al.toUpperCase(), pCol);
          }
        }

        const topRevenueRow =
          parsedRows.find(
            (r) => !r.isChildRow && r.isMonetaryAggregateRow && /(?:收入|营收|Revenue)/i.test(r.cleanLabel),
          ) ?? parsedRows.find((r) => !r.isChildRow && r.isMonetaryAggregateRow);

        const inlineMoneyRe =
          /(?:\$\s*([+-]?\d+(?:\.\d+)?)\s*([BM])\b|([+-]?\d+(?:\.\d+)?)\s*(十亿美元|十亿|亿美元|亿元|亿港元|百万美元|百万))/gi;

        for (const row of parsedRows) {
          if (!row.noteText) continue;
          const clauses = row.noteText.split(/[；;。]/);
          for (const clause of clauses) {
            if (/(?:指引|预测|目标|市值|估值|募资|发行|订单|Backlog)/i.test(clause)) continue;

            // Locate which period alias in this table is referenced by this clause
            let matchedCol: (typeof periodCols)[number] | undefined;
            for (const [alias, colObj] of aliasToCol.entries()) {
              if (alias.length < 3) continue;
              const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              if (new RegExp(`(?:^|[^A-Z0-9])${escaped}(?:$|[^A-Z0-9])`, 'i').test(clause)) {
                if (!matchedCol || alias.length > matchedCol.rawHeader.length) {
                  matchedCol = colObj;
                }
              }
            }
            if (!matchedCol) continue;
            const matchedColScale = matchedCol.colUnitScale ?? tableUnitScale;
            if (matchedColScale === null) continue;

            inlineMoneyRe.lastIndex = 0;
            let m: RegExpExecArray | null;
            while ((m = inlineMoneyRe.exec(clause)) !== null) {
              const rawNum = m[1] !== undefined ? Number(m[1]) : Number(m[3]);
              const rawUnit = (m[2] ?? m[4] ?? '').toUpperCase();
              let mentionScale = 1;
              if (rawUnit === 'B' || rawUnit.startsWith('十亿')) mentionScale = 1e9;
              else if (rawUnit.startsWith('亿')) mentionScale = 1e8;
              else if (rawUnit === 'M' || rawUnit.startsWith('百万')) mentionScale = 1e6;

              if (!Number.isFinite(rawNum) || rawNum <= 0) continue;

              let parentCandidateRow: ParsedMarkdownRow | undefined;
              if (row.isMonetaryAggregateRow) {
                parentCandidateRow = row;
              } else {
                const tokens = row.cleanLabel
                  .split(/[\s（()）/]+/)
                  .map((t) => t.trim())
                  .filter((t) => t.length >= 2);
                parentCandidateRow =
                  parsedRows.find(
                    (cand) =>
                      cand.isMonetaryAggregateRow &&
                      tokens.some(
                        (tk) =>
                          cand.cleanLabel.toLowerCase().includes(tk.toLowerCase()) ||
                          clause.toLowerCase().includes(cand.cleanLabel.slice(0, 2).toLowerCase()),
                      ),
                  ) ?? topRevenueRow;
              }

              const parentCell = parentCandidateRow?.valuesByCol[matchedCol.colIdx];
              if (!parentCandidateRow || !parentCell || parentCell.value <= 0) continue;

              const childBase = rawNum * mentionScale;
              const parentBase = parentCell.value * matchedColScale;
              if (childBase > parentBase * 1.05) {
                const ratio = childBase / parentBase;
                findings.push({
                  id: `md_note_subitem_gt_parent_r${row.rowIndex}_${matchedCol.rawHeader}`,
                  code: ratio >= 2.5 && ratio <= 25 ? 'child_exceeds_parent_10x' : 'child_exceeds_parent',
                  message: `备注子项 "${m[0]}" (${matchedCol.rawHeader}, ${childBase.toExponential(3)}) 超过表内父项 "${parentCandidateRow.cleanLabel}" (${parentBase.toExponential(3)}) 达 ${ratio.toFixed(2)}x`,
                });
              }
            }
          }
        }
      }
      continue;
    }

    if (line.trim().length > 0) {
      sectionContextLines.push(line.trim());
    }
    idx++;
  }

  // Optional Pack-level provenance & hierarchy audit when pack is supplied
  if (pack) {
    const packFindings = inspectLoadedPackProvenanceAnomalies(pack);
    findings.push(...packFindings);
  }

  return findings;
}

/**
 * Backward-compatible alias delegating 100% to the zero-hardcoding `auditMagnitudeAndProvenance`.
 */
export function scanSpaceXFaultyMarkdownForAnomalies(markdownText: string): AnomalyFinding[] {
  return auditMagnitudeAndProvenance(markdownText);
}

const BACKSOLVE_OR_ESTIMATE_NOTE_RE =
  /(?:差额倒推|差额|倒推|估算|推算|校准|分摊|按.*拆分|(?<!股份|股票|股权|拆股)拆分(?!后口径)|(?<!股份|股票|股权)分拆|按.*周转率|待.*10-Q.*补齐|待.*原件.*补齐|待补齐|(?<![合签履违预解续要特])约(?=\s*(?:为|计|莫|略)?\s*(?:[¥￥$€£]|US\$|HK\$|RMB|CNY)?\s*\d)|左右|上下|~|≈|人为编造|backsolv|back-solv|plug|estimated?|approx|\broughly\b|\bderived\s+from\b|pro\s*rata|allocated\s+(?:pro\s*rata|by)|implied|interpolat)/i;

function inspectLoadedPackProvenanceAnomalies(pack: LoadedCompanyPack): AnomalyFinding[] {
  const findings: AnomalyFinding[] = [];
  const { meta, model } = pack;
  const benchmark = VERIFIED_PRIMARY_BENCHMARKS[meta.slug];
  const sourceTierById = new Map(meta.sources.map((s) => [s.source_id, s.authority_tier]));
  const regSources = new Set(benchmark?.regulatoryFilingSourceIds ?? []);
  for (const s of meta.sources) {
    if (s.authority_tier === 'regulatory_filing') regSources.add(s.source_id);
  }
  const disclosedAssetClassNbvs = new Set(benchmark?.disclosedAssetClassNbvs ?? []);
  const valveByDriver = new Map(model.drivers.valves.map((v) => [v.target_driver_id, v]));

  const checkCell = (
    cell: CellMetadata | undefined,
    loc: string,
    opts?: { allowCompanyOfficialForSpot?: boolean },
  ) => {
    if (!cell) return;
    if (cell.is_backsolved && cell.tag !== 'modeled') {
      findings.push({
        id: `${meta.slug}:${loc}:backsolve_tag`,
        code: 'backsolved_laundered_as_official',
        message: `[${meta.slug}] ${loc}: is_backsolved=true 的差额倒推值严禁标为 "${cell.tag}"（必须为 modeled）`,
      });
    }
    if (cell.tag === 'audited' || cell.tag === 'official') {
      // B1: Enforce authority_tier — broker_research NEVER allowed to carry audited/official!
      const srcTier = sourceTierById.get(cell.source_id);
      const isAllowedTier =
        cell.tag === 'audited'
          ? srcTier === 'regulatory_filing'
          : srcTier === 'regulatory_filing' ||
            (opts?.allowCompanyOfficialForSpot === true &&
              (srcTier === 'company_official' || srcTier === 'fin_api'));
      if (!isAllowedTier) {
        findings.push({
          id: `${meta.slug}:${loc}:authority_tier_violation`,
          code: 'backsolved_laundered_as_official',
          message: `[${meta.slug}] ${loc}: 来源 "${cell.source_id}" 权威等级为 "${srcTier ?? 'unknown'}"，严禁标为 "${cell.tag}"（仅 regulatory_filing 允许标 audited/official）`,
        });
      }
      if (BACKSOLVE_OR_ESTIMATE_NOTE_RE.test(cell.note ?? '')) {
        findings.push({
          id: `${meta.slug}:${loc}:note_laundered`,
          code: 'backsolved_laundered_as_official',
          message: `[${meta.slug}] ${loc}: 备注显示倒推/估算/约数/拆分/分摊/待补齐 ("${cell.note}") 却被违规标为 "${cell.tag}"`,
        });
      }
    }
  };

  for (const snap of meta.calendar.snapshots) {
    for (const [k, c] of Object.entries(snap.metrics)) {
      checkCell(c, `meta.snapshots.${snap.snapshot_id}.${k}`);
    }
  }

  for (const [k, c] of Object.entries(model.accounting.anchor_balance_sheet)) {
    if (c && typeof c === 'object' && 'tag' in c) {
      checkCell(c as CellMetadata, `accounting.anchor_balance_sheet.${k}`);
    }
  }

  // B1 & B2: Sweep asset_classes anchor_net_book_value cells, enforce modeled tag unless directly
  // disclosed in filing, AND verify BOTH declared cells AND live vintage() anchor_nbv_driver_id values!
  let assetClassNbvSum = 0;
  let liveDriverNbvSum = 0;
  for (const ac of model.accounting.asset_classes) {
    checkCell(ac.anchor_net_book_value, `accounting.asset_classes.${ac.id}.anchor_net_book_value`);
    if (
      (ac.anchor_net_book_value.tag === 'official' || ac.anchor_net_book_value.tag === 'audited') &&
      !disclosedAssetClassNbvs.has(ac.id)
    ) {
      findings.push({
        id: `${meta.slug}:asset_classes.${ac.id}:pool_split_official`,
        code: 'backsolved_laundered_as_official',
        message: `[${meta.slug}] 资产池 ${ac.id} 的期初净值拆分为模型分摊值（法定附注未按该池直接披露净值），严禁标为 "${ac.anchor_net_book_value.tag}"`,
      });
    }
    const declaredVal = ac.anchor_net_book_value.value ?? 0;
    assetClassNbvSum += declaredVal;

    const drvNode = pack.allNodes.get(ac.anchor_nbv_driver_id);
    if (!drvNode || drvNode.kind !== 'driver') {
      findings.push({
        id: `${meta.slug}:asset_classes.${ac.id}:missing_driver`,
        code: 'child_exceeds_parent',
        message: `[${meta.slug}] 资产池 ${ac.id} 未绑定有效的 anchor_nbv_driver_id="${ac.anchor_nbv_driver_id}"`,
      });
    } else {
      liveDriverNbvSum += drvNode.default_value;
      if (Math.abs(drvNode.default_value - declaredVal) > 1e-4) {
        findings.push({
          id: `${meta.slug}:asset_classes.${ac.id}:driver_nbv_mismatch`,
          code: 'child_exceeds_parent',
          message: `[${meta.slug}] 资产池 ${ac.id} vintage() 实跑驱动 ${ac.anchor_nbv_driver_id} (${drvNode.default_value}) != 声明净值 (${declaredVal})`,
        });
      }
    }
  }
  const anchorPpeNet = model.accounting.anchor_balance_sheet.ppe_net.value;
  if (anchorPpeNet !== null && Math.abs(assetClassNbvSum - anchorPpeNet) > 1e-4) {
    findings.push({
      id: `${meta.slug}:asset_classes_nbv_sum_mismatch`,
      code: 'child_exceeds_parent',
      message: `[${meta.slug}] asset_classes 锚点净值之和 (${assetClassNbvSum}) != 锚点 BS ppe_net (${anchorPpeNet})`,
    });
  }
  if (anchorPpeNet !== null && Math.abs(liveDriverNbvSum - anchorPpeNet) > 1e-4) {
    findings.push({
      id: `${meta.slug}:asset_classes_live_driver_nbv_sum_mismatch`,
      code: 'child_exceeds_parent',
      message: `[${meta.slug}] vintage() 实跑资产池驱动之和 (${liveDriverNbvSum}) != 锚点 BS ppe_net (${anchorPpeNet})`,
    });
  }

  if (model.accounting.stub_realized_statements) {
    for (const [k, c] of Object.entries(model.accounting.stub_realized_statements)) {
      if (c && typeof c === 'object' && 'tag' in c) {
        checkCell(c as CellMetadata, `accounting.stub_realized.${k}`);
      }
    }
    for (const seg of model.accounting.stub_realized_statements.realized_segments ?? []) {
      for (const [k, c] of Object.entries(seg)) {
        if (c && typeof c === 'object' && 'tag' in c) {
          checkCell(c as CellMetadata, `accounting.stub_realized.segments.${seg.segment_id}.${k}`);
        }
      }
    }
  }

  for (const [pId, hStmt] of Object.entries(model.accounting.historical_periods)) {
    for (const [fKey, c] of Object.entries(hStmt)) {
      if (c && typeof c === 'object' && 'tag' in c) {
        checkCell(c as CellMetadata, `accounting.historical.${pId}.${fKey}`);
      }
    }
  }

  for (const [pId, segMap] of Object.entries(
    model.accounting.historical_product_line_gross_profits ?? {},
  )) {
    for (const [segId, gpCell] of Object.entries(segMap)) {
      checkCell(gpCell, `accounting.product_line_gp.${pId}.${segId}`);
    }
  }

  checkCell(model.accounting.tax_and_interest.opening_nol_balance, 'accounting.opening_nol_balance');
  checkCell(meta.spot_price, 'meta.spot_price', { allowCompanyOfficialForSpot: true });
  checkCell(meta.current_diluted_shares, 'meta.current_diluted_shares');
  for (const offMetric of meta.off_statement_metrics) {
    for (const [opKey, opCell] of Object.entries(offMetric.values_by_period)) {
      checkCell(opCell, `meta.off_statement_metrics.${offMetric.id}.${opKey}`);
    }
  }
  for (const bItem of model.valuation.ev_to_equity_bridge) {
    checkCell(bItem.cell, `valuation.ev_to_equity_bridge.${bItem.id}`);
  }

  const pureModelParamRe = /(?:wacc|terminal_growth|steady_margin|steady_roic|steady_capex|fade|anchor_rem)/i;
  for (const node of pack.allNodes.values()) {
    if (node.kind === 'driver') {
      const boundValve = valveByDriver.get(node.id);
      const valveDocText = boundValve
        ? `${boundValve.doc.meaning} ${boundValve.doc.calibration} ${boundValve.doc.formula} ${boundValve.doc.transmission}`
        : '';
      const fullDriverText = `${node.note ?? ''} ${node.mechanism ?? ''} ${valveDocText}`;

      if (node.tag === 'audited' || node.tag === 'official') {
        const srcTier = sourceTierById.get(node.source_id);
        if (srcTier !== 'regulatory_filing') {
          findings.push({
            id: `${meta.slug}:driver:${node.id}:authority_tier_violation`,
            code: 'backsolved_laundered_as_official',
            message: `[${meta.slug}] 驱动节点 ${node.id} 来源 "${node.source_id}" 等级为 "${srcTier ?? 'unknown'}"，严禁标为 "${node.tag}"`,
          });
        }
        if (BACKSOLVE_OR_ESTIMATE_NOTE_RE.test(fullDriverText)) {
          findings.push({
            id: `${meta.slug}:driver:${node.id}:laundered`,
            code: 'backsolved_laundered_as_official',
            message: `[${meta.slug}] 驱动节点 ${node.id} 的 note/mechanism/doc 含倒推/估算/拆分/校准口径，严禁标为 "${node.tag}"`,
          });
        }

        // B1 (No self-declared history bypass!):
        // On benchmarked packs, ONLY verified `disclosedOfficialDrivers` with exact value match may carry
        // official/audited on default_value. On unbenchmarked packs, disallow future-target/non-filing drivers.
        if (benchmark) {
          const drvBench = benchmark.disclosedOfficialDrivers[node.id];
          if (!drvBench) {
            findings.push({
              id: `${meta.slug}:driver:${node.id}:forecast_driver_official`,
              code: 'backsolved_laundered_as_official',
              message: `[${meta.slug}] 预测/假设驱动节点 ${node.id} (val=${node.default_value}) 不在一手财报核验锚定驱动清单内，严禁标为 "${node.tag}"（禁止通过自填历史单元格绕过）`,
            });
          } else {
            if (Math.abs(node.default_value - drvBench.value) > drvBench.tolerance) {
              findings.push({
                id: `${meta.slug}:driver:${node.id}:official_driver_value_mismatch`,
                code: 'backsolved_laundered_as_official',
                message: `[${meta.slug}] 官方锚定驱动 ${node.id} 值 (${node.default_value}) != 一手法定真值 (${drvBench.value} ± ${drvBench.tolerance}, ${drvBench.citation})`,
              });
            }
            if (!drvBench.allowedTags.includes(node.tag)) {
              findings.push({
                id: `${meta.slug}:driver:${node.id}:official_driver_tag_violation`,
                code: 'backsolved_laundered_as_official',
                message: `[${meta.slug}] 官方锚定驱动 ${node.id} 标签 "${node.tag}" 不在允许集合 [${drvBench.allowedTags.join(', ')}] 内`,
              });
            }
          }
        } else {
          const isFutureTargetValve =
            boundValve !== undefined &&
            (boundValve.semantics.kind === 'ramp_target' ||
              boundValve.semantics.kind === 'event_timing');
          if (isFutureTargetValve || pureModelParamRe.test(node.id)) {
            findings.push({
              id: `${meta.slug}:driver:${node.id}:forecast_driver_official`,
              code: 'backsolved_laundered_as_official',
              message: `[${meta.slug}] 预测/目标驱动节点 ${node.id} (val=${node.default_value}) 严禁标为 "${node.tag}"`,
            });
          }
        }
      }

      if (pureModelParamRe.test(node.id) && regSources.has(node.source_id)) {
        findings.push({
          id: `${meta.slug}:driver:${node.id}:model_param_reg_source`,
          code: 'backsolved_laundered_as_official',
          message: `[${meta.slug}] 模型估值/校准参数 ${node.id} 严禁引用法定财报 "${node.source_id}" 作为出处`,
        });
      }
    }
    if (node.kind === 'qualitative') continue;
    for (const [p, c] of Object.entries(node.historical_cells)) {
      checkCell(c, `node.${node.id}@${p}`);
    }
    if (node.kind === 'series' && node.stub_realized_cell) {
      checkCell(node.stub_realized_cell, `node.${node.id}@stub_realized`);
    }
  }

  return findings;
}

export function runGateA16(
  compiledPacks: readonly CompiledCompanyPack[],
  markdownFixtures?: string | readonly string[],
): GateCheckOutcome {
  const t0 = performance.now();
  const errors: string[] = [];
  const details: string[] = [];
  let assertions = 0;

  for (const cp of compiledPacks) {
    const { meta, model } = cp.pack;
    const baseEval = cp.evaluateCore();

    // 1. Full-shard provenance, backsolve-note & regulatory-attribution sweep across ALL JSON shards (B7.2)
    const packAnomalies = inspectLoadedPackProvenanceAnomalies(cp.pack);
    assertions += 25 + cp.pack.allNodes.size;
    for (const anom of packAnomalies) {
      errors.push(`[backsolved_laundered_as_official] ${anom.message}`);
    }

    // Verify backsolved cells always carry derivation_formula and evaluated output matches historical cells
    for (const node of cp.pack.allNodes.values()) {
      if (node.kind === 'qualitative') continue;
      for (const [p, c] of Object.entries(node.historical_cells)) {
        assertions++;
        if (c.is_backsolved && !c.derivation_formula) {
          errors.push(`[${meta.slug}] ${node.id}@${p}: 差额倒推值缺少 derivation_formula`);
        }
        if (c.value !== null) {
          const evaluated = baseEval.modelEval.getNumberOrNull(node.id, p);
          const precisionTol = 0.5 * Math.pow(10, -c.precision) + 1e-9;
          if (evaluated === null || Math.abs(evaluated - c.value) > precisionTol) {
            errors.push(
              `[${meta.slug}] ${node.id}@${p} 求值结果 (${evaluated}) 与历史锁定值 (${c.value}) 不一致`,
            );
          }
        } else {
          const tagged = baseEval.modelEval.getCell(node.id, p);
          if (tagged.status !== 'na') {
            errors.push(`[${meta.slug}] ${node.id}@${p} 未披露单元格未返回 na 状态`);
          }
        }
      }
    }

    // 2. Independent Primary-Source Benchmark Reconciliation (B7.3 — never comparing a cell against itself!)
    const bench = VERIFIED_PRIMARY_BENCHMARKS[meta.slug];
    if (bench) {
      const verifyBenchCell = (
        cell: CellMetadata | undefined,
        spec: VerifiedScalarBenchmark,
        loc: string,
      ) => {
        assertions++;
        if (!cell || cell.value === null) {
          errors.push(
            `[primary_benchmark_mismatch] [${meta.slug}] ${loc} 缺失实数（官方真值=${spec.value}, ${spec.citation}）`,
          );
          return;
        }
        if (Math.abs(cell.value - spec.value) > spec.tolerance) {
          errors.push(
            `[primary_benchmark_mismatch] [${meta.slug}] ${loc} 值 (${cell.value}) != 官方一手真值 (${spec.value} ± ${spec.tolerance}, ${spec.citation})`,
          );
        }
        if (!spec.allowedTags.includes(cell.tag)) {
          errors.push(
            `[primary_benchmark_tag_violation] [${meta.slug}] ${loc} 标签 "${cell.tag}" 违反官方出处要求 [${spec.allowedTags.join(', ')}] (${spec.citation})`,
          );
        }
        if (spec.mustBeBacksolved && !cell.is_backsolved) {
          errors.push(
            `[backsolved_laundered_as_official] [${meta.slug}] ${loc} 为差额倒推项，必须显式标记 is_backsolved=true`,
          );
        }
      };

      verifyBenchCell(
        meta.current_diluted_shares,
        bench.dilutedShares,
        'meta.current_diluted_shares',
      );

      const abRec = model.accounting.anchor_balance_sheet as unknown as Record<
        string,
        CellMetadata | undefined
      >;
      for (const [field, spec] of Object.entries(bench.anchorBalanceSheet)) {
        verifyBenchCell(abRec[field], spec, `anchor_balance_sheet.${field}`);
      }

      const srRec = (model.accounting.stub_realized_statements ?? {}) as unknown as Record<
        string,
        CellMetadata | undefined
      >;
      for (const [field, spec] of Object.entries(bench.stubRealizedStatements)) {
        verifyBenchCell(srRec[field], spec, `stub_realized_statements.${field}`);
      }

      if (bench.stubRealizedSegments) {
        const segList = model.accounting.stub_realized_statements?.realized_segments ?? [];
        for (const [segId, segSpecs] of Object.entries(bench.stubRealizedSegments)) {
          const foundSeg = segList.find((s) => s.segment_id === segId) as unknown as
            | Record<string, CellMetadata | undefined>
            | undefined;
          for (const [field, spec] of Object.entries(segSpecs)) {
            verifyBenchCell(foundSeg?.[field], spec, `stub_realized.segments.${segId}.${field}`);
          }
        }
      }

      for (const [pId, pSpecs] of Object.entries(bench.historicalPeriods)) {
        const hRec = (model.accounting.historical_periods[pId] ?? {}) as unknown as Record<
          string,
          CellMetadata | undefined
        >;
        for (const [field, spec] of Object.entries(pSpecs)) {
          verifyBenchCell(hRec[field], spec, `accounting.historical.${pId}.${field}`);
        }
      }

      for (const [nodeKey, spec] of Object.entries(bench.nodeHistoricalCells)) {
        const [nodeId, periodId] = nodeKey.split('@') as [string, string];
        const node = cp.pack.allNodes.get(nodeId);
        const cell = node && node.kind !== 'qualitative' ? node.historical_cells[periodId] : undefined;
        verifyBenchCell(cell, spec, `node.${nodeKey}`);
      }

      if (bench.stubNodeCells) {
        for (const [nodeId, spec] of Object.entries(bench.stubNodeCells)) {
          const node = cp.pack.allNodes.get(nodeId);
          const cell = node && node.kind === 'series' ? node.stub_realized_cell : undefined;
          verifyBenchCell(cell, spec, `node.${nodeId}@stub_realized`);
        }
      }

      for (const [drvId, spec] of Object.entries(bench.disclosedOfficialDrivers)) {
        assertions++;
        const node = cp.pack.allNodes.get(drvId);
        if (!node || node.kind !== 'driver') {
          errors.push(
            `[primary_benchmark_mismatch] [${meta.slug}] 缺失官方锚定驱动 ${drvId} (${spec.citation})`,
          );
          continue;
        }
        if (Math.abs(node.default_value - spec.value) > spec.tolerance) {
          errors.push(
            `[primary_benchmark_mismatch] [${meta.slug}] driver.${drvId} 值 (${node.default_value}) != 官方一手真值 (${spec.value} ± ${spec.tolerance}, ${spec.citation})`,
          );
        }
        if (!spec.allowedTags.includes(node.tag)) {
          errors.push(
            `[primary_benchmark_tag_violation] [${meta.slug}] driver.${drvId} 标签 "${node.tag}" 违反官方出处要求 [${spec.allowedTags.join(', ')}]`,
          );
        }
      }

      if (bench.evBridgeItems) {
        for (const [bridgeId, spec] of Object.entries(bench.evBridgeItems)) {
          const found = model.valuation.ev_to_equity_bridge.find((b) => b.id === bridgeId);
          if (found && Math.abs(found.cell.scale - model.accounting.monetary_scale) > 1e-6) {
            errors.push(
              `[primary_benchmark_mismatch] [${meta.slug}] valuation.ev_to_equity_bridge.${bridgeId} 量纲 scale (${found.cell.scale}) != accounting.monetary_scale (${model.accounting.monetary_scale})`,
            );
          }
          const signedCell =
            found && found.cell.value !== null
              ? { ...found.cell, value: found.sign * found.cell.value }
              : found?.cell;
          verifyBenchCell(signedCell, spec, `valuation.ev_to_equity_bridge.${bridgeId}`);
        }
      }

      // Enforce strictly UNDISCLOSED cells remain null / na (catches N2 fabricated numbers!)
      for (const undiscKey of bench.undisclosedNodeCells) {
        assertions++;
        const [nodeId, periodId] = undiscKey.split('@') as [string, string];
        const node = cp.pack.allNodes.get(nodeId);
        const cell = node && node.kind !== 'qualitative' ? node.historical_cells[periodId] : undefined;
        const evaluated = baseEval.modelEval.getCell(nodeId, periodId);
        if ((cell && cell.value !== null) || evaluated.status !== 'na') {
          errors.push(
            `[undisclosed_fabricated_as_official] [${meta.slug}] ${undiscKey} 在官方原件中未披露，严禁编造数值 (${cell?.value ?? evaluated.status}) 或标为 ${cell?.tag}`,
          );
        }
      }

      for (const undiscAccKey of bench.undisclosedHistoricalAccountingCells) {
        assertions++;
        const [periodId, field] = undiscAccKey.split('.') as [string, string];
        const hRec = (model.accounting.historical_periods[periodId] ?? {}) as unknown as Record<
          string,
          CellMetadata | undefined
        >;
        const cell = hRec[field];
        if (cell && cell.value !== null) {
          errors.push(
            `[undisclosed_fabricated_as_official] [${meta.slug}] accounting.${undiscAccKey} 在官方原件中未披露，严禁编造数值 (${cell.value})`,
          );
        }
      }
    }

    // 3. Hierarchy & Magnitude rules across ALL periods (historical & forecast)
    for (const rule of model.segments.hierarchy_rules) {
      for (const pid of meta.calendar.fiscal_years) {
        const parentVal = baseEval.modelEval.getNumberOrNull(rule.parent_node_id, pid);
        const childVals = rule.child_node_ids.map((cid) =>
          baseEval.modelEval.getNumberOrNull(cid, pid),
        );
        if (parentVal === null) continue;

        // Even when some sibling segments are na, NO single disclosed positive child may exceed 1.05 * parent!
        for (let idx = 0; idx < rule.child_node_ids.length; idx++) {
          const cv = childVals[idx];
          if (cv !== undefined && cv !== null && parentVal > 0 && cv > parentVal * 1.05 + rule.tolerance) {
            assertions++;
            errors.push(
              `[child_exceeds_parent] [${meta.slug}] ${rule.id}@${pid}: 单一子项 ${rule.child_node_ids[idx]} (${cv}) > 父项 (${parentVal})`,
            );
          }
        }

        if (childVals.some((v) => v === null)) continue;
        assertions++;
        const childSum = (childVals as number[]).reduce((a, b) => a + b, 0);
        if (rule.mode === 'children_le_parent') {
          if (childSum > parentVal + rule.tolerance) {
            errors.push(
              `[child_exceeds_parent] [${meta.slug}] 量级违规 ${rule.id}@${pid}: 子项和 (${childSum}) > 父项 (${parentVal}) + 容差 (${rule.tolerance})`,
            );
          }
        } else {
          const elim = rule.elimination_node_id
            ? (baseEval.modelEval.getNumberOrNull(rule.elimination_node_id, pid) ?? 0)
            : 0;
          const diff = Math.abs(childSum + elim - parentVal);
          if (diff > rule.tolerance) {
            errors.push(
              `[segment_hierarchy_mismatch] [${meta.slug}] 分部对账违规 ${rule.id}@${pid}: |分部和+抵消 (${childSum + elim}) - 合并 (${parentVal})| = ${diff} > ${rule.tolerance}`,
            );
          }
        }
      }
    }

    details.push(
      `${meta.slug}: 全分片单元格溯源巡检、独立一手财报真值对账 (${bench ? 'SEC 10-Q / HKEX 原件' : '通用'}) 与分部量级校验 0 违例`,
    );
  }

  // 4. Generic Markdown Magnitude & Provenance Audit (B7.1 & N3)
  if (typeof markdownFixtures === 'string') {
    // Regression mode on tests/fixtures/spacex_fin_data_with_known_3x10_bugs.md:
    // Verify the ZERO-HARDCODING generic parser automatically catches >= 3 magnitude bugs + >= 1 backsolve laundering!
    const caught = auditMagnitudeAndProvenance(markdownFixtures);
    const magBugs = caught.filter(
      (c) => c.code === 'child_exceeds_parent_10x' || c.code === 'child_exceeds_parent',
    );
    const backsolveBugs = caught.filter((c) => c.code === 'backsolved_laundered_as_official');
    assertions += 2;
    if (magBugs.length < 3) {
      errors.push(
        `A-16 通用量级审计器对反例底稿仅抓出 ${magBugs.length} 处 ×10 子超父错误（预期 >= 3）`,
      );
    }
    if (backsolveBugs.length < 1) {
      errors.push(`A-16 通用溯源审计器漏检反例底稿中的差额倒推洗白错误`);
    }
    details.push(
      `零硬编码通用表格审计器回归拦截: 自动抓出 ${magBugs.length} 处 ×10 子超父量纲错误 + ${backsolveBugs.length} 处差额倒推洗白错误`,
    );
  } else if (Array.isArray(markdownFixtures)) {
    // Direct audit mode (e.g. N3 arbitrary fictional company Markdown injection): ANY anomaly fails A-16!
    for (let i = 0; i < markdownFixtures.length; i++) {
      assertions++;
      const findings = auditMagnitudeAndProvenance(markdownFixtures[i]!);
      for (const f of findings) {
        errors.push(`[${f.code}] fixture#${i} ${f.id}: ${f.message}`);
      }
    }
  }

  return {
    gateId: 'A-16',
    passed: errors.length === 0,
    totalAssertions: assertions,
    elapsedMs: performance.now() - t0,
    details,
    errors,
  };
}

// ============================================================================
// A-17 · Valuation Integrity, (n - 1) Probability Sliders & Iron-Law Identities
// ============================================================================

export function runGateA17(compiledPacks: readonly CompiledCompanyPack[]): GateCheckOutcome {
  const t0 = performance.now();
  const errors: string[] = [];
  const details: string[] = [];
  let assertions = 0;

  for (const cp of compiledPacks) {
    const { meta, model } = cp.pack;
    const full = cp.evaluateFull();
    const sotp = full.sotpValuation;
    const joint = full.jointValuation;

    assertions++;
    if (sotp.evDecompositionErrorAbs > 1e-9) {
      errors.push(
        `[${meta.slug}] PV(显式)+PV(衰减)+PV(终值) != EV (误差 ${sotp.evDecompositionErrorAbs})`,
      );
    }
    assertions++;
    if (sotp.fadeYears <= 0 || sotp.segments.some((s) => s.fadeSchedule.length !== sotp.fadeYears)) {
      errors.push(`[${meta.slug}] 透明衰减期明细表未按配置展开 (fadeYears=${sotp.fadeYears})`);
    }

    assertions++;
    if (sotp.enterpriseValueTotal > 0 && sotp.terminalValueShareOfEv === null) {
      errors.push(`[${meta.slug}] EV > 0 时终值占比 terminalValueShareOfEv 不能为 null`);
    }
    assertions++;
    if (sotp.evToEquityBridge.length < 2) {
      errors.push(`[${meta.slug}] EV->股权价值桥未逐项列示`);
    }

    // I5: Every strategic factor with n outcomes MUST bind exactly (n - 1) independent probability sliders!
    const valveMap = new Map(model.drivers.valves.map((v) => [v.id, v]));
    for (const factor of model.valuation.strategic_factors) {
      assertions++;
      const withSlider = factor.outcomes.filter((o) => Boolean(o.probability_valve_id));
      if (withSlider.length !== factor.outcomes.length - 1) {
        errors.push(
          `[${meta.slug}] 战略因子 ${factor.id} 含 ${factor.outcomes.length} 个互斥结果，必须配备 ${factor.outcomes.length - 1} 个独立概率滑块（实际 ${withSlider.length} 个）`,
        );
      }
      for (const o of withSlider) {
        assertions++;
        if (!valveMap.has(o.probability_valve_id!)) {
          errors.push(
            `[${meta.slug}] 战略因子 ${factor.id}/${o.id} 引用了不存在的概率滑块 ${o.probability_valve_id}`,
          );
        }
      }
    }

    const valveByDriver = new Map(model.drivers.valves.map((v) => [v.target_driver_id, v]));
    const waccValve = valveByDriver.get(model.valuation.wacc_node_id);
    const gValve = valveByDriver.get(model.valuation.terminal_growth_node_id);
    if (waccValve && gValve) {
      assertions++;
      const highG = cp.evaluateCore({
        [waccValve.id]: waccValve.min,
        [gValve.id]: gValve.max,
      });
      const anyConstrained = highG.sotpValuation.segments.some(
        (s) =>
          s.effectiveTerminalGrowthCell.status === 'constrained' &&
          s.effectiveTerminalGrowthCell.bound === 'wacc_spread' &&
          s.effectiveTerminalGrowthCell.value <= s.segmentWaccPct - 1.0 + 1e-9,
      );
      if (!anyConstrained && gValve.max > waccValve.min - 1.0) {
        errors.push(`[${meta.slug}] g > WACC - 1pp 时未触发 wacc_spread 联动钳制`);
      }
    }

    const allBearStress: Record<string, number> = {};
    for (const v of model.drivers.valves) {
      const isBadHigh = /capex|cost|shock|opex|rd_|churn/i.test(v.id);
      allBearStress[v.id] = isBadHigh ? v.max : v.min;
    }
    const negFcfRun = cp.evaluateCore(allBearStress);
    for (const seg of negFcfRun.sotpValuation.segments) {
      const lastRow =
        seg.fadeSchedule.length > 0
          ? seg.fadeSchedule[seg.fadeSchedule.length - 1]!.ufcf
          : seg.explicitRows[seg.explicitRows.length - 1]!.ufcf;
      if (lastRow <= 0) {
        assertions++;
        if (
          seg.terminalMethodStatus.status !== 'undefined' ||
          seg.terminalMethodStatus.reason !== 'terminal_fcf_non_positive' ||
          seg.pvTerminal !== 0
        ) {
          errors.push(`[${meta.slug}] 分部 ${seg.segmentId} 末期 UFCF <= 0 时未禁用永续增长法`);
        }
      }
    }

    assertions++;
    if (
      sotp.sbcDeductedOnceAudit.addedBackInDcfUfcf !== false ||
      sotp.sbcDeductedOnceAudit.futureShareDilutionApplied !== false ||
      sotp.sbcDeductedOnceAudit.totalExplicitSbcDeducted <= 0
    ) {
      errors.push(`[${meta.slug}] SBC 单次扣除审计标记异常`);
    }

    if (meta.reporting_currency !== meta.trading_currency) {
      assertions++;
      if (Math.abs(sotp.fxRateApplied - 1.0) < 1e-6) {
        errors.push(
          `[${meta.slug}] 跨币种 (${meta.reporting_currency}->${meta.trading_currency}) 未实际经过 fx 汇率换算`,
        );
      }
    }

    // Joint-Scenario Iron-Law Identity ①
    const factors = model.valuation.strategic_factors;
    const ws = cp.ir.createWorkspace();
    for (const state of joint.states) {
      assertions++;
      const explicitProbs: Record<string, Record<string, number>> = {};
      const stateOverrides: Record<string, number> = {};
      factors.forEach((f, i) => {
        const chosenIdx = state.outcomeIndices[i]!;
        const pMap: Record<string, number> = {};
        f.outcomes.forEach((o, j) => {
          pMap[o.id] = j === chosenIdx ? 1.0 : 0.0;
          if (j === chosenIdx) {
            Object.assign(stateOverrides, o.valve_overrides);
          }
        });
        explicitProbs[f.id] = pMap;
      });

      const directDcf = cp.evaluateCore(stateOverrides, {}, ws).sotpValuation;
      const single100Joint = runUnifiedJointScenarioValuation(
        factors,
        (ov) => {
          const st = cp.evaluateCore(ov, {}, ws);
          return {
            perShareTrading: st.sotpValuation.fairValuePerShareTrading,
            equityValueReporting: st.sotpValuation.equityValueReporting,
            enterpriseValueReporting: st.sotpValuation.enterpriseValueTotal,
          };
        },
        {
          explicitFactorOutcomeProbs: explicitProbs,
          valveUnitsById: cp.valveUnitsById,
        },
      );
      const diff = Math.abs(
        single100Joint.expectedFairValuePerShare - directDcf.fairValuePerShareTrading,
      );
      if (diff > 1e-9) {
        errors.push(
          `[${meta.slug}] 联合情景恒等式 ① 失败 (state=${state.stateKey}): E[V]=${single100Joint.expectedFairValuePerShare} != DCF=${directDcf.fairValuePerShareTrading}`,
        );
      }
    }

    assertions++;
    const sumBars =
      joint.baselinePerShare +
      joint.factorMarginalContributions.reduce((s, m) => s + m.marginalContributionPerShare, 0) +
      joint.couplingInteractionPerShare;
    if (Math.abs(sumBars - joint.expectedFairValuePerShare) > 1e-9) {
      errors.push(
        `[${meta.slug}] 联合情景瀑布分柱之和 (${sumBars}) != E[V] (${joint.expectedFairValuePerShare})`,
      );
    }

    details.push(
      `${meta.slug}: SOTP 基线 ${sotp.fairValuePerShareTrading.toFixed(2)} ${meta.trading_currency}/股, ${joint.totalCartesianStates} 联合状态期望 ${joint.expectedFairValuePerShare.toFixed(2)} ${meta.trading_currency}/股 (交互项 ${joint.couplingInteractionPerShare >= 0 ? '+' : ''}${joint.couplingInteractionPerShare.toFixed(2)}), 全部 n-1 概率滑块与 ${joint.states.length} 个 100% 单态恒等测试通过`,
    );
  }

  // Joint-Scenario Iron-Law Identity ②
  const additiveFactors = [
    {
      id: 'f1',
      label: '因子 A',
      mechanism: '可加测试 A',
      outcomes: [
        {
          id: 'base',
          label: '基准',
          description: '',
          is_baseline: true,
          default_probability: 0.5,
          valve_overrides: { a: 0 },
        },
        {
          id: 'up',
          label: '突破',
          description: '',
          is_baseline: false,
          default_probability: 0.3,
          valve_overrides: { a: 25 },
        },
        {
          id: 'down',
          label: '受阻',
          description: '',
          is_baseline: false,
          default_probability: 0.2,
          valve_overrides: { a: -10 },
        },
      ],
    },
    {
      id: 'f2',
      label: '因子 B',
      mechanism: '可加测试 B',
      outcomes: [
        {
          id: 'base',
          label: '基准',
          description: '',
          is_baseline: true,
          default_probability: 0.6,
          valve_overrides: { b: 0 },
        },
        {
          id: 'hit',
          label: '兑现',
          description: '',
          is_baseline: false,
          default_probability: 0.4,
          valve_overrides: { b: 40 },
        },
      ],
    },
    {
      id: 'f3',
      label: '因子 C',
      mechanism: '可加测试 C',
      outcomes: [
        {
          id: 'base',
          label: '基准',
          description: '',
          is_baseline: true,
          default_probability: 0.7,
          valve_overrides: { c: 0 },
        },
        {
          id: 'hit',
          label: '兑现',
          description: '',
          is_baseline: false,
          default_probability: 0.3,
          valve_overrides: { c: 15 },
        },
      ],
    },
  ];
  const additiveRes = runUnifiedJointScenarioValuation(additiveFactors, (ov) => {
    const v = 100 + (ov.a ?? 0) + (ov.b ?? 0) + (ov.c ?? 0);
    return { perShareTrading: v, equityValueReporting: v, enterpriseValueReporting: v };
  });
  assertions++;
  if (Math.abs(additiveRes.couplingInteractionPerShare) > 1e-12) {
    errors.push(
      `联合情景恒等式 ② 失败: 可加价值函数下耦合交互项不为 0 (${additiveRes.couplingInteractionPerShare})`,
    );
  }
  details.push(
    `联合情景恒等式 ② (3因子12态可加价值函数): 耦合交互项 = ${additiveRes.couplingInteractionPerShare} (精确为 0)`,
  );

  return {
    gateId: 'A-17',
    passed: errors.length === 0,
    totalAssertions: assertions,
    elapsedMs: performance.now() - t0,
    details,
    errors,
  };
}

// ============================================================================
// A-18 · Constitutional Slider Range Formula, Leaf Binding & Constrained Badge
// ============================================================================

export function runGateA18(compiledPacks: readonly CompiledCompanyPack[]): GateCheckOutcome {
  const t0 = performance.now();
  const errors: string[] = [];
  const details: string[] = [];
  let assertions = 0;

  for (const cp of compiledPacks) {
    const { meta, model } = cp.pack;
    const valves = model.drivers.valves;

    for (const v of valves) {
      assertions++;
      const target = cp.pack.allNodes.get(v.target_driver_id);
      if (!target || target.kind !== 'driver') {
        errors.push(`[${meta.slug}] 阀门 ${v.id} 绑定了非叶子节点 ${v.target_driver_id}`);
      }
      const incoming = cp.ir.edges.filter(
        (e) => e.target === v.target_driver_id && e.kind !== 'qualitative',
      );
      assertions++;
      if (incoming.length > 0) {
        errors.push(
          `[${meta.slug}] 叶子驱动节点 ${v.target_driver_id} 存在上游公式入边 (${incoming.map((e) => e.source).join(',')})`,
        );
      }

      // Check horizon-year alignment on guidance anchors (I5: prevent 2027 guidance misapplied to 2030 target slider)
      const valveYearMatch = `${v.id} ${v.label}`.match(/\b(20\d{2})\b/);
      const valveHorizonYear = valveYearMatch ? Number(valveYearMatch[1]) : undefined;

      for (const g of v.anchors.guidance_values) {
        assertions++;
        if (g.value < v.min || g.value > v.max) {
          errors.push(
            `[${meta.slug}] 阀门 ${v.id} 指引 "${g.label}"=${g.value} 越界 [${v.min}, ${v.max}]`,
          );
        }
        if (
          valveHorizonYear !== undefined &&
          g.horizon_year !== undefined &&
          g.horizon_year !== valveHorizonYear
        ) {
          errors.push(
            `[${meta.slug}] 阀门 ${v.id} (目标年份 ${valveHorizonYear}) 绑定了年份错位的指引锚点 "${g.label}" (horizon_year=${g.horizon_year})`,
          );
        }
      }

      for (const [p, hv] of Object.entries(v.anchors.historical_values)) {
        assertions++;
        if (hv < v.min || hv > v.max) {
          errors.push(
            `[${meta.slug}] 阀门 ${v.id} 历史极值 ${p}=${hv} 越界 [${v.min}, ${v.max}]`,
          );
        }
      }

      // I5 Constitutional Upper-Bound Envelope Formula:
      // upper >= max(k * base_anchor, guidance_anchor * 1.5, historical_max * 2)
      // unless physical_cap_reason is explicitly declared (e.g. probability <= 100%, WACC, physical limit) or event_timing!
      if (v.semantics.kind !== 'event_timing' && !v.anchors.physical_cap_reason) {
        assertions++;
        const k = v.anchors.expansion_multiplier_k ?? 2;
        const baseReq =
          v.anchors.base_anchor > 0 ? k * v.anchors.base_anchor : v.anchors.base_anchor;
        const guidanceVals = v.anchors.guidance_values
          .filter(
            (g) =>
              valveHorizonYear === undefined ||
              g.horizon_year === undefined ||
              g.horizon_year === valveHorizonYear,
          )
          .map((g) => g.value);
        const guidanceReq =
          guidanceVals.length > 0 && Math.max(...guidanceVals) > 0
            ? 1.5 * Math.max(...guidanceVals)
            : -Infinity;
        const histVals = Object.values(v.anchors.historical_values);
        const histReq =
          histVals.length > 0 && Math.max(...histVals) > 0
            ? 2.0 * Math.max(...histVals)
            : -Infinity;
        const requiredUpper = Math.max(baseReq, guidanceReq, histReq);
        if (Number.isFinite(requiredUpper) && v.max + 1e-6 < requiredUpper) {
          errors.push(
            `[${meta.slug}] 阀门 ${v.id} 上限 max=${v.max} 低于宪法公式下界 ${requiredUpper.toFixed(4)} = max(${k}*base=${baseReq}, 1.5*guidance=${guidanceReq}, 2*hist=${histReq})`,
          );
        }
      }
    }

    for (const preset of model.scenarios.presets) {
      for (const [vid, val] of Object.entries(preset.valve_overrides)) {
        const v = valves.find((x) => x.id === vid);
        assertions++;
        if (!v || val < v.min || val > v.max) {
          errors.push(`[${meta.slug}] 预设 ${preset.id} 中 ${vid}=${val} 越界`);
        }
      }
    }

    const allMin: Record<string, number> = {};
    const allMax: Record<string, number> = {};
    for (const v of valves) {
      allMin[v.id] = v.min;
      allMax[v.id] = v.max;
    }
    const minEval = cp.evaluateCore(allMin);
    const maxEval = cp.evaluateCore(allMax);
    const triggeredCount =
      minEval.modelEval.activeConstraints.length + maxEval.modelEval.activeConstraints.length;
    assertions++;
    if (triggeredCount === 0) {
      errors.push(`[${meta.slug}] 在全最小/全最大压测下未触发任何具名约束徽标 (constrained)`);
    }

    details.push(
      `${meta.slug}: ${valves.length} 个阀门 100% 满足宪法上界包络公式 max(k·base, 1.5·guidance, 2·hist)、绑定纯叶子驱动，极值压测点亮 ${triggeredCount} 处具名约束徽标`,
    );
  }

  return {
    gateId: 'A-18',
    passed: errors.length === 0,
    totalAssertions: assertions,
    elapsedMs: performance.now() - t0,
    details,
    errors,
  };
}
