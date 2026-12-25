import { useEffect, useRef } from 'react';
import { useWorkbenchStore } from '../store/useWorkbenchStore.js';
import {
  executeSensitivityScanSync,
  SensitivityWorkerRequest,
  SensitivityWorkerResponse,
} from './sensitivity.worker.js';

/**
 * Triggers Web Worker sensitivity scans (Tornado + 5×5 Matrix) ONLY after slider release (A-19):
 * keeps active slider drag on the fast < 2ms Float64Array main-thread path at 60fps.
 */
export function useSensitivityWorker(): void {
  const companySlug = useWorkbenchStore((s) => s.companySlug);
  const activePresetId = useWorkbenchStore((s) => s.activePresetId);
  const valveOverrides = useWorkbenchStore((s) => s.valveOverrides);
  const tablePeriodOverrides = useWorkbenchStore((s) => s.tablePeriodOverrides);
  const isDraggingSlider = useWorkbenchStore((s) => s.isDraggingSlider);
  const releasePulseTick = useWorkbenchStore((s) => s.releasePulseTick);
  const xValveId = useWorkbenchStore((s) => s.sensitivityXValveId);
  const yValveId = useWorkbenchStore((s) => s.sensitivityYValveId);
  const setWorkerResults = useWorkbenchStore((s) => s.setWorkerResults);

  const workerRef = useRef<Worker | null>(null);
  const reqCounterRef = useRef<number>(0);

  useEffect(() => {
    if (typeof Worker === 'undefined') return;
    try {
      const worker = new Worker(new URL('./sensitivity.worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (ev: MessageEvent<SensitivityWorkerResponse>) => {
        if (ev.data.requestId === reqCounterRef.current) {
          setWorkerResults(ev.data.tornado, ev.data.matrix5x5, ev.data.elapsedMs);
        }
      };
      workerRef.current = worker;
      return () => {
        worker.terminate();
        workerRef.current = null;
      };
    } catch {
      workerRef.current = null;
      return undefined;
    }
  }, [setWorkerResults]);

  useEffect(() => {
    if (isDraggingSlider) return;

    const reqId = ++reqCounterRef.current;
    const payload: SensitivityWorkerRequest = {
      requestId: reqId,
      companySlug,
      presetId: activePresetId,
      valveOverrides,
      tablePeriodOverrides,
      xValveId,
      yValveId,
    };

    const timer = setTimeout(() => {
      if (workerRef.current) {
        workerRef.current.postMessage(payload);
      } else {
        const res = executeSensitivityScanSync(payload);
        setWorkerResults(res.tornado, res.matrix5x5, res.elapsedMs);
      }
    }, 16);

    return () => clearTimeout(timer);
  }, [
    companySlug,
    activePresetId,
    valveOverrides,
    tablePeriodOverrides,
    isDraggingSlider,
    releasePulseTick,
    xValveId,
    yValveId,
    setWorkerResults,
  ]);
}
