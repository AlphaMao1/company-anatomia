import { ValveSpec } from '../schema/valves.js';
import { TaggedCell } from './types.js';

/**
 * Reasonable-Band Absolute-Delta Tornado Scanner & 5x5 Dual-Axis Sensitivity Matrix (A-08 & A-19):
 * - Tornado scans each valve's reasonable_band [low, high] (preset span / historical band / P10-P90)
 *   and outputs strictly ABSOLUTE DELTAS (never percentage elasticity whose denominator can be 0!).
 * - Works identically on any target scalar evaluator (e.g. Fair Value per Share, Enterprise Value,
 *   FY30E FCF, or Operating Income) in both main thread and Web Worker contexts.
 */

export type TargetMetricEvaluator = (
  valveOverrides: Readonly<Record<string, number>>,
) => TaggedCell;

export interface TornadoBarItem {
  readonly valveId: string;
  readonly label: string;
  readonly groupLabel: string;
  readonly baseInput: number;
  readonly lowInput: number;
  readonly highInput: number;
  readonly bandBasis: ValveSpec['reasonable_band']['basis'];
  readonly baseOutput: number | null;
  readonly lowOutput: number | null;
  readonly highOutput: number | null;
  /** Strictly Absolute Delta: lowOutput - baseOutput (never % elasticity!) */
  readonly deltaLowAbs: number | null;
  /** Strictly Absolute Delta: highOutput - baseOutput (never % elasticity!) */
  readonly deltaHighAbs: number | null;
  /** Total absolute swing across reasonable band: max(low, base, high) - min(low, base, high) */
  readonly swingAbs: number;
  readonly rank: number;
}

export interface TornadoScanResult {
  readonly targetLabel: string;
  readonly targetUnit: string;
  readonly baseOutput: TaggedCell;
  readonly items: readonly TornadoBarItem[];
  readonly elapsedMs: number;
}

export function computeReasonableBandTornado(
  valves: readonly ValveSpec[],
  evaluateTarget: TargetMetricEvaluator,
  options: {
    targetLabel: string;
    targetUnit: string;
    currentOverrides?: Readonly<Record<string, number>>;
  },
): TornadoScanResult {
  const t0 = performance.now();
  const baseOverrides = options.currentOverrides ?? {};
  const baseCell = evaluateTarget(baseOverrides);
  const baseVal = baseCell.status === 'ok' || baseCell.status === 'constrained' ? baseCell.value : null;

  const rawItems: Array<Omit<TornadoBarItem, 'rank'>> = [];

  for (const valve of valves) {
    const baseInput = baseOverrides[valve.id] ?? valve.default_value;
    const lowInput = Math.min(baseInput, valve.reasonable_band.low);
    const highInput = Math.max(baseInput, valve.reasonable_band.high);

    const lowCell =
      Math.abs(lowInput - baseInput) < 1e-12
        ? baseCell
        : evaluateTarget({ ...baseOverrides, [valve.id]: lowInput });
    const highCell =
      Math.abs(highInput - baseInput) < 1e-12
        ? baseCell
        : evaluateTarget({ ...baseOverrides, [valve.id]: highInput });

    const lowOut = lowCell.status === 'ok' || lowCell.status === 'constrained' ? lowCell.value : null;
    const highOut = highCell.status === 'ok' || highCell.status === 'constrained' ? highCell.value : null;

    const deltaLowAbs = lowOut !== null && baseVal !== null ? lowOut - baseVal : null;
    const deltaHighAbs = highOut !== null && baseVal !== null ? highOut - baseVal : null;

    const finiteVals = [lowOut, baseVal, highOut].filter((x): x is number => x !== null);
    const swingAbs =
      finiteVals.length >= 2 ? Math.max(...finiteVals) - Math.min(...finiteVals) : 0;

    rawItems.push({
      valveId: valve.id,
      label: valve.label,
      groupLabel: valve.group_label,
      baseInput,
      lowInput,
      highInput,
      bandBasis: valve.reasonable_band.basis,
      baseOutput: baseVal,
      lowOutput: lowOut,
      highOutput: highOut,
      deltaLowAbs,
      deltaHighAbs,
      swingAbs,
    });
  }

  rawItems.sort((a, b) => b.swingAbs - a.swingAbs);
  const items: TornadoBarItem[] = rawItems.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));

  return {
    targetLabel: options.targetLabel,
    targetUnit: options.targetUnit,
    baseOutput: baseCell,
    items,
    elapsedMs: performance.now() - t0,
  };
}

export interface Sensitivity5x5Axis {
  readonly valveId: string;
  readonly label: string;
  readonly unit: string;
  readonly steps: readonly [number, number, number, number, number];
}

export interface Sensitivity5x5Result {
  readonly targetLabel: string;
  readonly targetUnit: string;
  readonly xAxis: Sensitivity5x5Axis;
  readonly yAxis: Sensitivity5x5Axis;
  /** 5 rows (yIndex 0..4) × 5 cols (xIndex 0..4) of TaggedCell outputs */
  readonly grid: ReadonlyArray<ReadonlyArray<TaggedCell>>;
  /** Center cell [2][2] corresponding to current/base anchor */
  readonly centerCell: TaggedCell;
  readonly elapsedMs: number;
}

export function build5StepAxis(valve: ValveSpec, centerValue?: number): Sensitivity5x5Axis {
  const c = Math.min(valve.max, Math.max(valve.min, centerValue ?? valve.default_value));
  const lo = Math.max(valve.min, Math.min(c, valve.reasonable_band.low));
  const hi = Math.min(valve.max, Math.max(c, valve.reasonable_band.high));

  const s0 = lo;
  const s1 = (lo + c) / 2;
  const s2 = c;
  const s3 = (c + hi) / 2;
  const s4 = hi;

  const roundStep = (v: number) =>
    valve.semantics.kind === 'event_timing' ? Math.round(v) : Number(v.toFixed(4));

  return {
    valveId: valve.id,
    label: valve.label,
    unit: valve.unit,
    steps: [roundStep(s0), roundStep(s1), roundStep(s2), roundStep(s3), roundStep(s4)],
  };
}

export function compute5x5SensitivityMatrix(
  xValve: ValveSpec,
  yValve: ValveSpec,
  evaluateTarget: TargetMetricEvaluator,
  options: {
    targetLabel: string;
    targetUnit: string;
    currentOverrides?: Readonly<Record<string, number>>;
    customXSteps?: readonly [number, number, number, number, number];
    customYSteps?: readonly [number, number, number, number, number];
  },
): Sensitivity5x5Result {
  if (xValve.id === yValve.id) {
    throw new Error(`5x5 敏感性矩阵 X 轴与 Y 轴不可绑定同一阀门 "${xValve.id}"`);
  }
  const t0 = performance.now();
  const baseOverrides = options.currentOverrides ?? {};
  const xAxis: Sensitivity5x5Axis = options.customXSteps
    ? { valveId: xValve.id, label: xValve.label, unit: xValve.unit, steps: options.customXSteps }
    : build5StepAxis(xValve, baseOverrides[xValve.id]);
  const yAxis: Sensitivity5x5Axis = options.customYSteps
    ? { valveId: yValve.id, label: yValve.label, unit: yValve.unit, steps: options.customYSteps }
    : build5StepAxis(yValve, baseOverrides[yValve.id]);

  const grid: TaggedCell[][] = [];
  for (let yi = 0; yi < 5; yi++) {
    const row: TaggedCell[] = [];
    const yVal = yAxis.steps[yi]!;
    for (let xi = 0; xi < 5; xi++) {
      const xVal = xAxis.steps[xi]!;
      row.push(
        evaluateTarget({
          ...baseOverrides,
          [xValve.id]: xVal,
          [yValve.id]: yVal,
        }),
      );
    }
    grid.push(row);
  }

  return {
    targetLabel: options.targetLabel,
    targetUnit: options.targetUnit,
    xAxis,
    yAxis,
    grid,
    centerCell: grid[2]![2]!,
    elapsedMs: performance.now() - t0,
  };
}
