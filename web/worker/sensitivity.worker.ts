import {
  Sensitivity5x5Result,
  TornadoScanResult,
} from '../../src/engine/sensitivity.js';
import {
  BenchmarkCompanySlug,
  getCompiledBenchmarkPack,
  isRegisteredCompanySlug,
} from '../packs/registry.js';

/**
 * Off-main-thread Web Worker for Reasonable-Band Absolute-Delta Tornado & 5×5 Matrix (< 200ms, A-08 & A-19).
 * Imports strictly browser-safe modules (zero node:fs / node:path).
 */

export interface SensitivityWorkerRequest {
  readonly requestId: number;
  readonly companySlug: BenchmarkCompanySlug;
  readonly presetId: string;
  readonly valveOverrides: Readonly<Record<string, number>>;
  readonly xValveId: string;
  readonly yValveId: string;
}

export interface SensitivityWorkerResponse {
  readonly requestId: number;
  readonly tornado: TornadoScanResult;
  readonly matrix5x5: Sensitivity5x5Result;
  readonly elapsedMs: number;
}

export function executeSensitivityScanSync(
  req: SensitivityWorkerRequest,
): SensitivityWorkerResponse {
  const t0 = performance.now();
  const slug: BenchmarkCompanySlug = isRegisteredCompanySlug(req.companySlug)
    ? req.companySlug
    : 'spacex-spcx';
  const cp = getCompiledBenchmarkPack(slug);
  const preset = cp.pack.model.scenarios.presets.find((p) => p.id === req.presetId);
  const mergedOverrides: Record<string, number> = {
    ...(preset?.valve_overrides ?? {}),
    ...req.valveOverrides,
  };

  const tornado = cp.runTornadoOnFairValue(mergedOverrides);

  const valves = cp.pack.model.drivers.valves;
  const xValid = valves.some((v) => v.id === req.xValveId) ? req.xValveId : valves[0]!.id;
  const yValid =
    valves.some((v) => v.id === req.yValveId) && req.yValveId !== xValid
      ? req.yValveId
      : valves.find((v) => v.id !== xValid)?.id ?? valves[1]!.id;

  const matrix5x5 = cp.run5x5OnFairValue(xValid, yValid, mergedOverrides);
  const elapsedMs = performance.now() - t0;

  return {
    requestId: req.requestId,
    tornado,
    matrix5x5,
    elapsedMs,
  };
}

// Attach message handler only when running inside a Web Worker global scope
const globalScope = globalThis as unknown as {
  onmessage?: ((ev: MessageEvent<SensitivityWorkerRequest>) => void) | null;
  postMessage?: (msg: SensitivityWorkerResponse) => void;
  document?: unknown;
};

if (typeof globalScope.document === 'undefined' && typeof globalScope.postMessage === 'function') {
  globalScope.onmessage = (ev: MessageEvent<SensitivityWorkerRequest>) => {
    const res = executeSensitivityScanSync(ev.data);
    globalScope.postMessage!(res);
  };
}
