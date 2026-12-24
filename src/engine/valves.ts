import { CalendarSpec } from '../schema/meta.js';
import { DriverNode } from '../schema/model.js';
import { ValveSpec } from '../schema/valves.js';
import { cellConstrained, cellOk, TaggedCell } from './types.js';

/**
 * Valve slider piecewise-linear scale mapper and 3-semantics driver trajectory resolver:
 * 1. Piecewise-linear track: middle 60% covers [hist_min, hist_max] for fine control,
 *    outer 20% + 20% compress wide stress bounds [min, hist_min] and [hist_max, max].
 * 2. Three explicit slider semantics:
 *    - ramp_target (linear | s_curve | cagr interpolation from anchor to target period)
 *    - run_rate_level (active from first forecast period including stub remainder + optional annual drift)
 *    - event_timing (integer milestone year compared via where(period_year >= valve, ...))
 * 3. Override priority: tablePeriodOverrides[driverId][periodId] > slider trajectory,
 *    with historical lock strictly protecting periods <= actual_through.
 * 4. Zero silent clamp (I1): any external valve override exceeding [min, max] emits an explicit
 *    TaggedCell constrained('valve_bounds') record on ValveOverrideReport.
 */

export function sliderTrackToValue(valve: ValveSpec, trackPos: number): number {
  const u = Math.min(1, Math.max(0, trackPos));
  const c = valve.piecewise_domain.center_track_ratio;
  const leftMargin = (1 - c) / 2;
  const rightStart = 1 - leftMargin;
  const { min, max } = valve;
  const { hist_min: hMin, hist_max: hMax } = valve.piecewise_domain;

  if (u <= leftMargin) {
    if (leftMargin <= 0 || hMin <= min) return min;
    return min + (u / leftMargin) * (hMin - min);
  }
  if (u <= rightStart) {
    if (c <= 0 || hMax <= hMin) return hMin;
    return hMin + ((u - leftMargin) / c) * (hMax - hMin);
  }
  if (1 - rightStart <= 0 || max <= hMax) return max;
  return hMax + ((u - rightStart) / (1 - rightStart)) * (max - hMax);
}

export function valueToSliderTrack(valve: ValveSpec, rawValue: number): number {
  const v = Math.min(valve.max, Math.max(valve.min, rawValue));
  const c = valve.piecewise_domain.center_track_ratio;
  const leftMargin = (1 - c) / 2;
  const rightStart = 1 - leftMargin;
  const { min, max } = valve;
  const { hist_min: hMin, hist_max: hMax } = valve.piecewise_domain;

  if (v < hMin && hMin > min) {
    return leftMargin * ((v - min) / (hMin - min));
  }
  if (v <= hMax) {
    if (hMax <= hMin) return 0.5;
    return leftMargin + c * ((v - hMin) / (hMax - hMin));
  }
  if (max <= hMax) return 1;
  return rightStart + (1 - rightStart) * ((v - hMax) / (max - hMax));
}

export interface ValveOverrideReport {
  readonly valveId: string;
  readonly driverId: string;
  readonly rawRequestedValue: number;
  readonly sliderValue: number;
  readonly wasClampedToBounds: boolean;
  readonly sliderCell: TaggedCell;
  readonly isModifiedFromDefault: boolean;
  readonly overriddenPeriods: readonly string[];
  readonly overriddenYearCount: number;
  readonly overrideBadgeText: string | null;
}

export interface ResolvedDriverInputs {
  /** Display-unit values indexed by [driverIdx][periodIdx] */
  readonly seriesByDriver: ReadonlyMap<string, Float64Array>;
  readonly naMaskByDriver: ReadonlyMap<string, Uint8Array>;
  readonly effectiveValveValues: Readonly<Record<string, number>>;
  readonly valveReports: readonly ValveOverrideReport[];
  readonly modifiedValveIds: readonly string[];
  readonly clampedValveCells: Readonly<Record<string, TaggedCell>>;
}

export function resolveDriverSeries(
  calendar: CalendarSpec,
  drivers: readonly DriverNode[],
  valves: readonly ValveSpec[],
  valveOverrides: Readonly<Record<string, number>> = {},
  tablePeriodOverrides: Readonly<Record<string, Readonly<Record<string, number>>>> = {},
): ResolvedDriverInputs {
  const T = calendar.fiscal_years.length;
  const actualIdx = calendar.fiscal_years.indexOf(calendar.actual_through);
  const firstForecastIdx = actualIdx + 1;

  const valveByDriver = new Map<string, ValveSpec>();
  const effectiveValveValues: Record<string, number> = {};
  const rawRequestedByValve: Record<string, number> = {};
  const sliderCellByValve: Record<string, TaggedCell> = {};
  const clampedValveCells: Record<string, TaggedCell> = {};
  const modifiedValveIds: string[] = [];

  for (const v of valves) {
    valveByDriver.set(v.target_driver_id, v);
    const raw = valveOverrides[v.id] ?? v.default_value;
    rawRequestedByValve[v.id] = raw;
    const isOutOfBounds = raw < v.min - 1e-12 || raw > v.max + 1e-12;
    const clamped = Math.min(v.max, Math.max(v.min, raw));
    const finalVal = v.semantics.kind === 'event_timing' ? Math.round(clamped) : clamped;
    effectiveValveValues[v.id] = finalVal;

    const cell: TaggedCell = isOutOfBounds
      ? cellConstrained(finalVal, 'valve_bounds', v.id, raw)
      : cellOk(finalVal);
    sliderCellByValve[v.id] = cell;
    if (isOutOfBounds) {
      clampedValveCells[v.id] = cell;
    }

    if (Math.abs(finalVal - v.default_value) > 1e-9) {
      modifiedValveIds.push(v.id);
    }
  }

  const seriesByDriver = new Map<string, Float64Array>();
  const naMaskByDriver = new Map<string, Uint8Array>();
  const valveReports: ValveOverrideReport[] = [];

  const stubFraction = calendar.stub_period ? calendar.stub_period.realized_fraction : 0;

  for (const d of drivers) {
    const arr = new Float64Array(T);
    const naMask = new Uint8Array(T);
    const valve = valveByDriver.get(d.id);
    const sliderVal = valve ? effectiveValveValues[valve.id]! : d.default_value;
    const driverTableOverrides = tablePeriodOverrides[d.id];
    const overriddenPeriods: string[] = [];

    for (let t = 0; t < T; t++) {
      const periodId = calendar.fiscal_years[t]!;

      // Historical Lock (A-07 & A-13): strictly immutable for t <= actualIdx
      if (t <= actualIdx) {
        const histCell = d.historical_cells[periodId];
        if (histCell) {
          if (histCell.value === null) {
            naMask[t] = 1;
            arr[t] = 0;
          } else {
            arr[t] = histCell.value;
          }
        } else {
          arr[t] = d.default_value;
        }
        continue;
      }

      // Forecast periods (t >= firstForecastIdx): table cell override takes priority over slider
      if (driverTableOverrides && periodId in driverTableOverrides) {
        const ov = driverTableOverrides[periodId]!;
        if (Number.isFinite(ov)) {
          arr[t] = ov;
          overriddenPeriods.push(periodId);
          continue;
        }
      }

      if (!valve) {
        arr[t] = d.default_value;
        continue;
      }

      const sem = valve.semantics;
      if (sem.kind === 'event_timing') {
        arr[t] = sliderVal;
      } else if (sem.kind === 'run_rate_level') {
        const yearsElapsed = t - firstForecastIdx;
        const driftFactor =
          sem.annual_drift_pct === 0 ? 1 : Math.pow(1 + sem.annual_drift_pct / 100, yearsElapsed);
        arr[t] = sliderVal * driftFactor;
      } else {
        // ramp_target
        const targetIdx = calendar.fiscal_years.indexOf(sem.target_period_id);
        const anchorTime = actualIdx + stubFraction;
        const targetTime = targetIdx >= firstForecastIdx ? targetIdx : T - 1;
        const span = Math.max(1e-6, targetTime - anchorTime);
        const p = Math.min(1, Math.max(0, (t - anchorTime) / span));
        const v0 = sem.start_anchor_value;
        const v1 = sliderVal;

        if (sem.ramp_shape === 'linear') {
          arr[t] = v0 + (v1 - v0) * p;
        } else if (sem.ramp_shape === 's_curve') {
          const s = p * p * (3 - 2 * p);
          arr[t] = v0 + (v1 - v0) * s;
        } else {
          if (v0 > 0 && v1 > 0) {
            arr[t] = v0 * Math.pow(v1 / v0, p);
          } else {
            arr[t] = v0 + (v1 - v0) * p;
          }
        }
      }
    }

    seriesByDriver.set(d.id, arr);
    naMaskByDriver.set(d.id, naMask);

    if (valve) {
      const sCell = sliderCellByValve[valve.id]!;
      valveReports.push({
        valveId: valve.id,
        driverId: d.id,
        rawRequestedValue: rawRequestedByValve[valve.id]!,
        sliderValue: sliderVal,
        wasClampedToBounds: sCell.status === 'constrained',
        sliderCell: sCell,
        isModifiedFromDefault: Math.abs(sliderVal - valve.default_value) > 1e-9,
        overriddenPeriods,
        overriddenYearCount: overriddenPeriods.length,
        overrideBadgeText:
          overriddenPeriods.length > 0 ? `${overriddenPeriods.length} 年被覆写` : null,
      });
    }
  }

  return {
    seriesByDriver,
    naMaskByDriver,
    effectiveValveValues,
    valveReports,
    modifiedValveIds,
    clampedValveCells,
  };
}
