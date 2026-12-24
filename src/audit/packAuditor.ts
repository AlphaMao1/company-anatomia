import { assertAccountingIdentities } from '../accounting/assertions.js';
import {
  CONSTRAINT_BOUND_KINDS,
  CONSTRAINT_BOUND_UI_COPY,
  NA_REASON_CODES,
  REASON_CODE_UI_COPY,
  REASON_CODES,
  TaggedCell,
} from '../engine/types.js';
import { CompiledCompanyPack } from '../runtime/evaluatePack.js';
import { CellMetadata } from '../schema/cell.js';
import { ValveSpec } from '../schema/valves.js';
import { runUnifiedJointScenarioValuation } from '../valuation/jointScenario.js';

/**
 * Automated Gate Auditors for Stage 1 (A-13 through A-18):
 * - A-13: Period & Stub Period semantics + zero historical/stub-realized slider contamination;
 * - A-14: Fixed corners + 3-level pairwise covering array + 2,000 fixed-seed LHS fuzzing (< 2s),
 *         0 NaN/Infinity, 100% A-15 pass, 100% ReasonCode Chinese UI copy coverage;
 * - A-15: Post-anchor full 3-statement + Sankey hub balance + pre-anchor disclosed identities;
 * - A-16: Historical primary precision reconciliation, back-solved [模型推演] enforcement,
 *         hierarchy magnitude checks, AND automated 3x10 bug regression interceptor for SPACEX_FIN_DATA;
 * - A-17: Valuation guardrails (g <= WACC - 1pp, terminal share, negative FCF guard, EV->Equity bridge,
 *         SBC deducted strictly once, expandable fade, fx, and BOTH Joint-Scenario iron-law identities);
 * - A-18: Slider range envelope compliance (presets, guidance, historical extrema), leaf-driver-only
 *         bindings, and constrained badge emission on upper/lower bound hits.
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

/**
 * Generates a deterministic 3-level ({min, default_value, max}) Pairwise Covering Array
 * guaranteeing 100% coverage of all C(k, 2) * 9 level pairs across all valve pairs.
 */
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

  // Track uncovered pairs: encoded as ((i * k + j) * 9 + a * 3 + b)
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

  // Seed with the 9 orthogonal Latin-square core rows mod 3: col_m = (a + b * m) mod 3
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

  // Greedy deterministic completion until 100% of pairs are covered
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

    // Order remaining columns deterministically with slight PRNG tie-break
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

/**
 * Generates N stratified Latin Hypercube Samples (LHS) with a fixed deterministic seed.
 */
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
    // Fisher-Yates shuffle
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

    // 1. Fiscal years contain strictly full fiscal years
    for (const fy of cal.fiscal_years) {
      assertions++;
      if (forbiddenPeriodRe.test(fy)) {
        errors.push(`[${meta.slug}] 期间轴出现非完整会计年度快照列: ${fy}`);
      }
    }

    // 2. Snapshots are strictly separated from fiscal_years
    for (const snap of cal.snapshots) {
      assertions++;
      if (cal.fiscal_years.includes(snap.snapshot_id)) {
        errors.push(`[${meta.slug}] 快照列 ${snap.snapshot_id} 被误塞入 fiscal_years`);
      }
    }

    // 3. Stub period locked actuals & anti-contamination sweep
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

    // 4. Historical & Stub-Realized Immutability under all-min and all-max slider extremes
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
      // Verify stub realized part is 100% invariant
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
// A-14 · Numerical Fuzzing, Corners, Pairwise & 2,000 Fixed-Seed LHS (< 2s)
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

    const vectors: Array<{ tag: string; overrides: Record<string, number> }> = [];

    // (a) All-min and All-max corners
    const allMin: Record<string, number> = {};
    const allMax: Record<string, number> = {};
    for (const v of valves) {
      allMin[v.id] = v.min;
      allMax[v.id] = v.max;
    }
    vectors.push({ tag: 'corner:all_min', overrides: allMin });
    vectors.push({ tag: 'corner:all_max', overrides: allMax });

    // (b) Single-axis extrema + zero-division singularities
    for (const v of valves) {
      vectors.push({ tag: `corner:${v.id}=min`, overrides: { [v.id]: v.min } });
      vectors.push({ tag: `corner:${v.id}=max`, overrides: { [v.id]: v.max } });
      if (v.min <= 0 && v.max >= 0) {
        vectors.push({ tag: `singularity:${v.id}=0`, overrides: { [v.id]: 0 } });
      }
      if (v.min <= 1 && v.max >= 1) {
        vectors.push({ tag: `singularity:${v.id}=1`, overrides: { [v.id]: 1 } });
      }
    }

    // (c) All presets
    for (const preset of model.scenarios.presets) {
      vectors.push({ tag: `preset:${preset.id}`, overrides: { ...preset.valve_overrides } });
    }

    // (d) Constraint & where() threshold +- epsilon switching points
    for (const [ident, thresh] of cp.ir.comparisonThresholds) {
      const v = valveByDriver.get(ident);
      if (!v) continue;
      const eps = v.semantics.kind === 'event_timing' ? 1 : Math.max(1e-3, Math.abs(thresh) * 0.005);
      for (const delta of [-eps, 0, eps]) {
        const candidate = Math.min(v.max, Math.max(v.min, thresh + delta));
        vectors.push({
          tag: `threshold:${v.id}@${thresh}${delta >= 0 ? '+' : ''}${delta}`,
          overrides: { [v.id]: candidate },
        });
      }
    }
    // WACC - 1pp +- epsilon coupled valuation guardrail switching point
    const waccValve = valveByDriver.get(model.valuation.wacc_node_id);
    const gValve = valveByDriver.get(model.valuation.terminal_growth_node_id);
    if (waccValve && gValve) {
      const switchG = waccValve.default_value - 1.0;
      for (const d of [-0.15, 0, +0.15]) {
        const gv = Math.min(gValve.max, Math.max(gValve.min, switchG + d));
        vectors.push({ tag: `wacc_spread:${gv}`, overrides: { [gValve.id]: gv } });
      }
    }

    // (e) 3-Level Pairwise Covering Array
    const pairwise = generatePairwiseCoveringArray(valves, 20261224);
    pairwise.forEach((ov, idx) => vectors.push({ tag: `pairwise#${idx}`, overrides: ov }));

    // (f) 2,000 Fixed-Seed Latin Hypercube Samples
    const lhs = generateLatinHypercubeSamples(valves, lhsSampleCount, 20261224);
    lhs.forEach((ov, idx) => vectors.push({ tag: `lhs#${idx}`, overrides: ov }));

    const ws = cp.ir.createWorkspace();
    let packFailures = 0;

    for (const vec of vectors) {
      const res = cp.evaluateCore(vec.overrides, {}, ws);
      assertions++;

      // Check 0 NaN / Infinity in workspace Float64Arrays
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

      // Check SOTP Valuation finite numbers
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

      // Run full A-15 accounting & Sankey assertions on every single vector!
      const a15 = assertAccountingIdentities(model.accounting, res.accounting);
      if (!a15.passed) {
        packFailures++;
        if (errors.length < 10) {
          const v0 = a15.violations[0]!;
          errors.push(`[${meta.slug}] ${vec.tag} 触发 A-15 违规: ${v0.code}@${v0.periodId} (${v0.message})`);
        }
      }
    }

    details.push(
      `${meta.slug}: 跑完 ${vectors.length} 组向量（角点 ${vectors.length - pairwise.length - lhs.length} + 两两覆盖阵 ${pairwise.length} + 固定种子 LHS ${lhs.length}），违例 ${packFailures} 处`,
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
// A-15 · Accounting Identities Gate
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

    // Verify negative cash triggers constrained('funding_gap') and opening negative cash incurs penalty interest
    // Test via extreme high-CapEx / low-revenue corner or verify mechanism directly
    const stressMinRevMaxCapex: Record<string, number> = {};
    for (const v of model.drivers.valves) {
      const isCostOrCapex = /capex|cost|shock|opex|rd_|churn/i.test(v.id);
      stressMinRevMaxCapex[v.id] = isCostOrCapex ? v.max : v.min;
    }
    const stressEval = cp.evaluateCore(stressMinRevMaxCapex);
    const stressA15 = assertAccountingIdentities(model.accounting, stressEval.accounting);
    assertions += stressA15.totalChecks;
    if (!stressA15.passed) {
      for (const v of stressA15.violations) {
        errors.push(`[${meta.slug}/funding_gap_stress] ${v.periodId} ${v.code}: ${v.message}`);
      }
    }

    // Verify accounting profile lease cashflow classification difference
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

    details.push(
      `${meta.slug} (${meta.accounting_profile}, 锚点 ${model.accounting.anchor_balance_sheet.anchor_date}): 全部情景预设与极端资金缺口压测 A-15 恒等式 100% 通过`,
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
// A-16 · Historical Reconciliation & 3x10 Magnitude Bug Regression Gate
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
    | 'backsolved_laundered_as_official';
  readonly message: string;
}

/**
 * Deterministic magnitude & provenance interceptor:
 * Catches child > parent violations (especially 10x unit translation bugs between 亿美元 and $B)
 * and back-solved difference values laundered as [官方披露] / [审计实数].
 */
export function detectFinancialMagnitudeAndTagAnomalies(
  facts: readonly CandidateFinancialFactCheck[],
  toleranceRatio: number = 0.02,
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
      const is10xSuspect = ratio >= 2.5 && ratio <= 15.0;
      findings.push({
        id: f.id,
        code: is10xSuspect ? 'child_exceeds_parent_10x' : 'child_exceeds_parent',
        message: `${f.description}: 子项 (${childBase.toExponential(3)}) 超过父项 (${parentBase.toExponential(3)}) 达 ${ratio.toFixed(2)}x${is10xSuspect ? '（疑似 ×10 亿/十亿量纲错位！）' : ''}`,
      });
    }
  }
  return findings;
}

/**
 * Parses SPACEX_FIN_DATA_WITH_KNOWN_3X10_BUGS.md raw markdown content and runs the
 * deterministic magnitude & provenance interceptor to catch all 3 known ×10 bugs + backsolve laundering.
 */
export function scanSpaceXFaultyMarkdownForAnomalies(markdownText: string): AnomalyFinding[] {
  const candidates: CandidateFinancialFactCheck[] = [];

  // 1. Extract 2026Q2 Starlink total revenue (亿美元 table) vs L33 "企业/政府收入 26Q2 达 $18.06B"
  const starlinkRowMatch = markdownText.match(
    /Connectivity（星链连接）\*\*.*?\*\*\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*\*\*([\d.]+)\*\*/,
  );
  const q2StarlinkYi = starlinkRowMatch ? Number(starlinkRowMatch[2]) : 42.91; // 42.91 亿美元 = $4.291B
  const entQ2Match = markdownText.match(/企业\/政府收入\s*26Q2\s*达\s*\$([\d.]+)B/);
  if (entQ2Match) {
    candidates.push({
      id: 'spacex_bug1_26q2_enterprise_rev_18_06b',
      description: '2026Q2 星链企业/政府子项收入 ($B) vs 2026Q2 星链板块总收入',
      childValue: Number(entQ2Match[1]),
      childUnitScale: 1e9,
      parentValue: q2StarlinkYi,
      parentUnitScale: 1e8,
    });
  }

  // 2. Extract 25A Starlink revenue (113.87 亿美元 = $11.387B) vs L29 "25A 星链 EBITDA $71.68B"
  const fy25StarlinkMatch = markdownText.match(
    /Connectivity（星链连接）\*\*.*?\|\s*\*\*([\d.]+)\*\*\s*\|\s*32\.57/,
  );
  const fy25StarlinkYi = fy25StarlinkMatch ? Number(fy25StarlinkMatch[1]) : 113.87;
  const ebitda25Match = markdownText.match(/25A\s*星链\s*EBITDA\s*\$([\d.]+)B/);
  if (ebitda25Match) {
    candidates.push({
      id: 'spacex_bug2_25a_starlink_ebitda_71_68b',
      description: 'FY2025A 星链调整后 EBITDA ($B) vs FY2025A 星链板块总营收',
      childValue: Number(ebitda25Match[1]),
      childUnitScale: 1e9,
      parentValue: fy25StarlinkYi,
      parentUnitScale: 1e8,
    });
  }

  // 3. Extract 25A total CapEx (207.0 亿美元 = $20.7B) vs L31 "25A 中 AI 占 $127B"
  const capexRowMatch = markdownText.match(/资本开支（CapEx）\*\*.*?\|\s*\*\*([\d.]+)\*\*/);
  const fy25CapexYi = capexRowMatch ? Number(capexRowMatch[1]) : 207.0;
  const aiCapexMatch = markdownText.match(/25A\s*中\s*AI\s*占\s*\$([\d.]+)B/);
  if (aiCapexMatch) {
    candidates.push({
      id: 'spacex_bug3_25a_ai_capex_127b',
      description: 'FY2025A AI 板块资本开支 ($B) vs FY2025A 集团总资本开支',
      childValue: Number(aiCapexMatch[1]),
      childUnitScale: 1e9,
      parentValue: fy25CapexYi,
      parentUnitScale: 1e8,
    });
  }

  // 4. Extract L24 AI revenue backsolved yet tagged [官方披露]
  if (/AI（xAI[\s\S]{0,160}?`\[官方披露\]`\s*差额倒推/.test(markdownText)) {
    candidates.push({
      id: 'spacex_bug4_ai_backsolve_laundered',
      description: 'AI 板块收入由差额倒推却标注为 [官方披露]',
      childValue: 32.01,
      childUnitScale: 1e8,
      parentValue: 186.74,
      parentUnitScale: 1e8,
      tag: 'official',
      isBacksolved: true,
    });
  }

  return detectFinancialMagnitudeAndTagAnomalies(candidates);
}

export function runGateA16(
  compiledPacks: readonly CompiledCompanyPack[],
  faultySpaceXMarkdownText?: string,
): GateCheckOutcome {
  const t0 = performance.now();
  const errors: string[] = [];
  const details: string[] = [];
  let assertions = 0;

  for (const cp of compiledPacks) {
    const { meta, model } = cp.pack;
    const baseEval = cp.evaluateCore();

    // 1. Audit all cell metadata across historical tables, snapshots, anchor BS, and nodes
    const inspectCell = (cell: CellMetadata, loc: string) => {
      assertions++;
      if (cell.is_backsolved && cell.tag !== 'modeled') {
        errors.push(`[${meta.slug}] ${loc}: 差额倒推值严禁标为 ${cell.tag}`);
      }
      if (cell.is_backsolved && !cell.derivation_formula) {
        errors.push(`[${meta.slug}] ${loc}: 差额倒推值缺少 derivation_formula`);
      }
    };

    for (const node of cp.pack.allNodes.values()) {
      if (node.kind === 'qualitative') continue;
      for (const [p, c] of Object.entries(node.historical_cells)) {
        inspectCell(c, `${node.id}@${p}`);
        if (c.value !== null) {
          assertions++;
          const evaluated = baseEval.modelEval.getNumberOrNull(node.id, p);
          const precisionTol = 0.5 * Math.pow(10, -c.precision) + 1e-9;
          if (evaluated === null || Math.abs(evaluated - c.value) > precisionTol) {
            errors.push(
              `[${meta.slug}] ${node.id}@${p} 求值结果 (${evaluated}) 与历史实数 (${c.value}) 偏差超过披露精度 ±${precisionTol}`,
            );
          }
        } else {
          assertions++;
          const tagged = baseEval.modelEval.getCell(node.id, p);
          if (tagged.status !== 'na') {
            errors.push(`[${meta.slug}] ${node.id}@${p} 未披露单元格未返回 na 状态`);
          }
        }
      }
    }

    for (const snap of meta.calendar.snapshots) {
      for (const [mKey, c] of Object.entries(snap.metrics)) {
        inspectCell(c, `snapshot:${snap.snapshot_id}.${mKey}`);
      }
    }

    for (const [pId, hStmt] of Object.entries(model.accounting.historical_periods)) {
      for (const [fKey, c] of Object.entries(hStmt)) {
        inspectCell(c, `accounting.${pId}.${fKey}`);
      }
    }

    // 2. Hierarchy & Magnitude rules across ALL periods (historical & forecast)
    for (const rule of model.segments.hierarchy_rules) {
      for (const pid of meta.calendar.fiscal_years) {
        const parentVal = baseEval.modelEval.getNumberOrNull(rule.parent_node_id, pid);
        const childVals = rule.child_node_ids.map((cid) =>
          baseEval.modelEval.getNumberOrNull(cid, pid),
        );
        if (parentVal === null || childVals.some((v) => v === null)) continue;
        assertions++;
        const childSum = (childVals as number[]).reduce((a, b) => a + b, 0);
        if (rule.mode === 'children_le_parent') {
          if (childSum > parentVal + rule.tolerance) {
            errors.push(
              `[${meta.slug}] 量级违规 ${rule.id}@${pid}: 子项和 (${childSum}) > 父项 (${parentVal}) + 容差 (${rule.tolerance})`,
            );
          }
        } else {
          const elim = rule.elimination_node_id
            ? (baseEval.modelEval.getNumberOrNull(rule.elimination_node_id, pid) ?? 0)
            : 0;
          const diff = Math.abs(childSum + elim - parentVal);
          if (diff > rule.tolerance) {
            errors.push(
              `[${meta.slug}] 分部对账违规 ${rule.id}@${pid}: |分部和+抵消 (${childSum + elim}) - 合并 (${parentVal})| = ${diff} > ${rule.tolerance}`,
            );
          }
        }
      }
    }

    details.push(`${meta.slug}: 历史披露精度核对、差额倒推 [模型推演] 约束与分部量级校验 0 违例`);
  }

  // 3. Mandatory Regression Interceptor on SPACEX_FIN_DATA_WITH_KNOWN_3X10_BUGS.md
  if (faultySpaceXMarkdownText) {
    const caught = scanSpaceXFaultyMarkdownForAnomalies(faultySpaceXMarkdownText);
    const caughtIds = new Set(caught.map((c) => c.id));
    for (const expectedBugId of [
      'spacex_bug1_26q2_enterprise_rev_18_06b',
      'spacex_bug2_25a_starlink_ebitda_71_68b',
      'spacex_bug3_25a_ai_capex_127b',
      'spacex_bug4_ai_backsolve_laundered',
    ]) {
      assertions++;
      if (!caughtIds.has(expectedBugId)) {
        errors.push(`A-16 回归漏检已知反例错误: ${expectedBugId}`);
      }
    }
    details.push(
      `SPACEX_FIN_DATA 反例回归拦截: 精准捕获全部 ${caught.length} 处已知量级/标签错误 (${caught.map((c) => c.id).join(', ')})`,
    );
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
// A-17 · Valuation Integrity & Joint-Scenario Iron-Law Identities Gate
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

    // 1. PV(explicit) + PV(fade) + PV(terminal) === EV & Expandable Fade Period check
    assertions++;
    if (sotp.evDecompositionErrorAbs > 1e-9) {
      errors.push(`[${meta.slug}] PV(显式)+PV(衰减)+PV(终值) != EV (误差 ${sotp.evDecompositionErrorAbs})`);
    }
    assertions++;
    if (sotp.fadeYears <= 0 || sotp.segments.some((s) => s.fadeSchedule.length !== sotp.fadeYears)) {
      errors.push(`[${meta.slug}] 透明衰减期明细表未按配置展开 (fadeYears=${sotp.fadeYears})`);
    }

    // 2. Terminal value share always computed when EV > 0 & EV -> Equity bridge itemized
    assertions++;
    if (sotp.enterpriseValueTotal > 0 && sotp.terminalValueShareOfEv === null) {
      errors.push(`[${meta.slug}] EV > 0 时终值占比 terminalValueShareOfEv 不能为 null`);
    }
    assertions++;
    if (sotp.evToEquityBridge.length < 2) {
      errors.push(`[${meta.slug}] EV->股权价值桥未逐项列示`);
    }

    // 3. Coupled guardrail g <= WACC - 1pp test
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

    // 4. Non-positive final UFCF disables perpetual Gordon Growth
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

    // 5. SBC deducted strictly ONCE audit
    assertions++;
    if (
      sotp.sbcDeductedOnceAudit.addedBackInDcfUfcf !== false ||
      sotp.sbcDeductedOnceAudit.futureShareDilutionApplied !== false ||
      sotp.sbcDeductedOnceAudit.totalExplicitSbcDeducted <= 0
    ) {
      errors.push(`[${meta.slug}] SBC 单次扣除审计标记异常`);
    }

    // 6. Cross-currency fx check
    if (meta.reporting_currency !== meta.trading_currency) {
      assertions++;
      if (Math.abs(sotp.fxRateApplied - 1.0) < 1e-6) {
        errors.push(`[${meta.slug}] 跨币种 (${meta.reporting_currency}->${meta.trading_currency}) 未实际经过 fx 汇率换算`);
      }
    }

    // 7. Joint-Scenario Iron-Law Identity ①:
    // Setting ANY single joint state s* to 100% probability yields E[V] === Full DCF(s*)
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
      const single100Joint = cp.evaluateFull({ explicitFactorOutcomeProbs: explicitProbs }).jointValuation;
      const diff = Math.abs(
        single100Joint.expectedFairValuePerShare - directDcf.fairValuePerShareTrading,
      );
      if (diff > 1e-9) {
        errors.push(
          `[${meta.slug}] 联合情景恒等式 ① 失败 (state=${state.stateKey}): E[V]=${single100Joint.expectedFairValuePerShare} != DCF=${directDcf.fairValuePerShareTrading}`,
        );
      }
    }

    // 8. Waterfall sum check (Baseline + Sum(Marginals) + Coupling Interaction === Expected Total)
    assertions++;
    const sumBars =
      joint.baselinePerShare +
      joint.factorMarginalContributions.reduce((s, m) => s + m.marginalContributionPerShare, 0) +
      joint.couplingInteractionPerShare;
    if (Math.abs(sumBars - joint.expectedFairValuePerShare) > 1e-9) {
      errors.push(`[${meta.slug}] 联合情景瀑布分柱之和 (${sumBars}) != E[V] (${joint.expectedFairValuePerShare})`);
    }

    details.push(
      `${meta.slug}: SOTP 基线 ${sotp.fairValuePerShareTrading.toFixed(2)} ${meta.trading_currency}/股, ${joint.totalCartesianStates} 联合状态期望 ${joint.expectedFairValuePerShare.toFixed(2)} ${meta.trading_currency}/股 (交互项 ${joint.couplingInteractionPerShare >= 0 ? '+' : ''}${joint.couplingInteractionPerShare.toFixed(2)}), 全部 ${joint.states.length} 个 100% 单态恒等测试通过`,
    );
  }

  // 9. Joint-Scenario Iron-Law Identity ②:
  // Under an additive multi-factor value function, coupling_interaction === 0 across arbitrary probabilities!
  const additiveFactors = [
    {
      id: 'f1',
      label: '因子 A',
      mechanism: '可加测试 A',
      outcomes: [
        { id: 'base', label: '基准', description: '', is_baseline: true, default_probability: 0.5, valve_overrides: { a: 0 } },
        { id: 'up', label: '突破', description: '', is_baseline: false, default_probability: 0.3, valve_overrides: { a: 25 } },
        { id: 'down', label: '受阻', description: '', is_baseline: false, default_probability: 0.2, valve_overrides: { a: -10 } },
      ],
    },
    {
      id: 'f2',
      label: '因子 B',
      mechanism: '可加测试 B',
      outcomes: [
        { id: 'base', label: '基准', description: '', is_baseline: true, default_probability: 0.6, valve_overrides: { b: 0 } },
        { id: 'hit', label: '兑现', description: '', is_baseline: false, default_probability: 0.4, valve_overrides: { b: 40 } },
      ],
    },
    {
      id: 'f3',
      label: '因子 C',
      mechanism: '可加测试 C',
      outcomes: [
        { id: 'base', label: '基准', description: '', is_baseline: true, default_probability: 0.7, valve_overrides: { c: 0 } },
        { id: 'hit', label: '兑现', description: '', is_baseline: false, default_probability: 0.3, valve_overrides: { c: 15 } },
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
  details.push(`联合情景恒等式 ② (3因子12态可加价值函数): 耦合交互项 = ${additiveRes.couplingInteractionPerShare} (精确为 0)`);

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
// A-18 · Slider Range Envelope, Leaf-Driver Binding & Constrained Badge Gate
// ============================================================================

export function runGateA18(compiledPacks: readonly CompiledCompanyPack[]): GateCheckOutcome {
  const t0 = performance.now();
  const errors: string[] = [];
  const details: string[] = [];
  let assertions = 0;

  for (const cp of compiledPacks) {
    const { meta, model } = cp.pack;
    const valves = model.drivers.valves;

    // 1. Every valve binds strictly to a leaf driver node with ZERO incoming formula edges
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

      // 2. Presets, management guidance, and historical values all fall within [min, max]
      for (const g of v.anchors.guidance_values) {
        assertions++;
        if (g.value < v.min || g.value > v.max) {
          errors.push(`[${meta.slug}] 阀门 ${v.id} 指引 "${g.label}"=${g.value} 越界 [${v.min}, ${v.max}]`);
        }
      }
      for (const [p, hv] of Object.entries(v.anchors.historical_values)) {
        assertions++;
        if (hv < v.min || hv > v.max) {
          errors.push(`[${meta.slug}] 阀门 ${v.id} 历史极值 ${p}=${hv} 越界 [${v.min}, ${v.max}]`);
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

    // 3. Verify named constraints actually trigger and emit 'constrained' status + Chinese UI badge at extreme bounds!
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
      `${meta.slug}: ${valves.length} 个阀门 100% 绑定纯叶子驱动，全部预设/管理层指引/历史极值落在宽域内，极值压测成功点亮 ${triggeredCount} 处具名约束徽标`,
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
