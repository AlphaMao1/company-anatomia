import { useEffect } from 'react';
import { StandardLayerId, StandardLayerIdSchema } from '../../../src/schema/meta.js';
import { ThemeId } from '../colorTokens.js';
import { SerializableWorkbenchState } from '../urlState.js';
import {
  RuntimeDiagnosticsSnapshot,
  useWorkbenchStore,
} from '../../store/useWorkbenchStore.js';

/**
 * Exposes `window.__anatomia` automation, screen-recording, and red-team audit bridge (A-22),
 * plus global `Escape` reverse-drilldown keyboard handler (A-11).
 */

export interface AnatomiaGlobalBridge {
  getState: () => SerializableWorkbenchState & {
    readonly fairValuePerShare: number;
    readonly expectedFairValuePerShare: number;
    readonly spotPrice: number;
    readonly asOfPriceDate: string;
    readonly hoveredPartId: string | null;
    readonly selectedPartId: string | null;
  };
  setCompany: (slug: string) => void;
  setLayer: (layerId: StandardLayerId) => void;
  setPeriod: (periodId: string) => void;
  setTheme: (theme: ThemeId) => void;
  setLang: (lang: 'zh' | 'en') => void;
  setValve: (valveId: string, value: number) => void;
  setTableOverride: (nodeId: string, periodId: string, value: number | null) => void;
  setExplode: (ratio: number) => void;
  escapeBack: () => void;
  resetAll: () => void;
  getDiagnostics: () => RuntimeDiagnosticsSnapshot;
}

declare global {
  interface Window {
    __anatomia?: AnatomiaGlobalBridge;
  }
}

function scanDomForNaNOrInfinity(): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  const text = document.body.innerText ?? '';
  return /\bNaN\b|\bInfinity\b/.test(text);
}

export function useAnatomiaBridge(): void {
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const bridge: AnatomiaGlobalBridge = {
      getState: () => {
        const s = useWorkbenchStore.getState();
        return {
          ...s.getSerializableState(),
          fairValuePerShare: Number(
            s.evaluation.sotpValuation.fairValuePerShareTrading.toFixed(4),
          ),
          expectedFairValuePerShare: Number(
            s.evaluation.jointValuation.expectedFairValuePerShare.toFixed(4),
          ),
          spotPrice: s.evaluation.sotpValuation.spotPriceTrading,
          asOfPriceDate: s.evaluation.sotpValuation.asOfPriceDate,
          hoveredPartId: s.hoveredPartId,
          selectedPartId: s.selectedPartId,
        };
      },
      setCompany: (slug: string) => {
        useWorkbenchStore.getState().setCompany(slug);
      },
      setLayer: (layerId: StandardLayerId) => {
        const parsed = StandardLayerIdSchema.safeParse(layerId);
        if (parsed.success) {
          useWorkbenchStore.getState().setLayer(parsed.data);
        }
      },
      setPeriod: (periodId: string) => {
        useWorkbenchStore.getState().setPeriod(periodId);
      },
      setTheme: (theme: ThemeId) => {
        if (theme === 'studio' || theme === 'codex') {
          useWorkbenchStore.getState().setTheme(theme);
        }
      },
      setLang: (lang: 'zh' | 'en') => {
        if (lang === 'zh' || lang === 'en') {
          useWorkbenchStore.getState().setLang(lang);
        }
      },
      setValve: (valveId: string, value: number) => {
        useWorkbenchStore.getState().setValve(valveId, value);
      },
      setTableOverride: (nodeId: string, periodId: string, value: number | null) => {
        useWorkbenchStore.getState().setTableOverride(nodeId, periodId, value);
      },
      setExplode: (ratio: number) => {
        useWorkbenchStore.getState().setExplodeRatio(ratio);
      },
      escapeBack: () => {
        useWorkbenchStore.getState().escapeBack();
      },
      resetAll: () => {
        useWorkbenchStore.getState().resetAll();
      },
      getDiagnostics: () => {
        const s = useWorkbenchStore.getState();
        const hasNaNInDom = scanDomForNaNOrInfinity();
        const liveCanvases =
          typeof document !== 'undefined'
            ? document.querySelectorAll('canvas[data-webgl-host="persistent-single-canvas"]').length
            : 1;
        return {
          ...s.diagnostics,
          webglContextCount: liveCanvases > 0 ? liveCanvases : s.diagnostics.webglContextCount,
          hasNaNInDom,
        };
      },
    };

    window.__anatomia = bridge;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
        if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;
        useWorkbenchStore.getState().escapeBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    // Global non-passive ctrl+wheel / meta+wheel pinch-zoom guard across the entire workbench (MIN-2, A-21)
    const onGlobalWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
      }
    };
    window.addEventListener('wheel', onGlobalWheel, { passive: false });

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('wheel', onGlobalWheel);
      delete window.__anatomia;
    };
  }, []);
}
