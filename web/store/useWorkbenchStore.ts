import { create } from 'zustand';
import { StandardLayerId } from '../../src/schema/meta.js';
import {
  CompiledCompanyPack,
  FullPackEvaluation,
} from '../../src/runtime/evaluatePack.js';
import {
  Sensitivity5x5Result,
  TornadoScanResult,
} from '../../src/engine/sensitivity.js';
import {
  BenchmarkCompanySlug,
  getCompiledBenchmarkPack,
  isRegisteredCompanySlug,
} from '../packs/registry.js';
import { localizeCompiledPack, UiLang } from '../i18n/packLocalizer.js';
import { t } from '../i18n/uiStrings.js';
import { ThemeId } from '../lib/colorTokens.js';
import {
  parseWorkbenchFromQueryString,
  SerializableWorkbenchState,
  serializeWorkbenchToQueryString,
  StageViewMode,
} from '../lib/urlState.js';
import {
  evaluateMatchCutRegistration,
  MatchCutRegistrationMetrics,
  OrthographicCameraPose,
  solveMatchCutOrthographicPose,
} from '../scene3d/transitions/blueprintMorph.js';
import {
  CanvasScreenLayout,
  LEFT_RAIL_EXPANDED_PX,
  WORKBENCH_TOP_BAR_PX,
  computeS6TargetRectIn3DCanvas,
  getS5HotspotWorldAnchor,
} from '../../src/stage2/s5Anchors.js';
import { BLUEPRINT_MORPH_TIMELINE } from '../lib/uiPhysics.js';
import { prewarmCapsuleBitmapBundle } from '../scene25d/proceduralCutawaySheet.js';
import {
  getEscapeStepBackLayer,
  OPTICAL_DRILLDOWN_DURATION_MS,
  POST_LAYER_SWITCH_CLICK_COOLDOWN_MS,
} from '../../src/stage2/spatialInteraction.js';

export interface WorkbenchHistorySnapshot {
  readonly activePresetId: string;
  readonly valveOverrides: Readonly<Record<string, number>>;
  readonly tablePeriodOverrides: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

export interface BlueprintMorphState {
  readonly active: boolean;
  readonly phase: 'idle' | 'camera_align' | 'blueprint_grid' | 'cutaway_settle';
  readonly targetCapsuleId: string | null;
  readonly targetPose: OrthographicCameraPose | null;
  readonly startedAtMs: number;
}

export interface OpticalDrilldownState {
  readonly active: boolean;
  readonly sourceLayer: 'S1' | 'S2' | 'S3' | null;
  readonly targetLayer: 'S2' | 'S3' | 'S4' | null;
  readonly worldFocusPoint: readonly [number, number, number] | null;
  readonly entityId: string | null;
  readonly startedAtMs: number;
  readonly durationMs: number;
}

export interface RuntimeDiagnosticsSnapshot {
  webglContextCount: number;
  activeFrameloop: 'always' | 'demand' | 'never';
  dpr: number;
  lastFrameMs: number;
  workerMs: number;
  matchCutMetrics: MatchCutRegistrationMetrics | null;
  sankeyMaxHubErrorPx: number;
  hasNaNInDom: boolean;
}

export interface CausalModalFocus {
  readonly open: boolean;
  readonly valveId: string | null;
  readonly targetNodeId: string;
  readonly inspectRowNodeId: string | null;
}

export interface WorkbenchStoreState {
  readonly companySlug: BenchmarkCompanySlug;
  readonly compiledPack: CompiledCompanyPack;
  readonly evaluation: FullPackEvaluation;

  readonly activeLayer: StandardLayerId;
  readonly previousLayer: StandardLayerId | null;
  readonly lastSpatialLayer: StandardLayerId;
  readonly activePeriodId: string;
  readonly activeSnapshotId: string | null;
  readonly theme: ThemeId;
  readonly lang: UiLang;
  readonly viewMode: StageViewMode;

  readonly activePresetId: string;
  readonly pendingPresetConfirmId: string | null;
  readonly valveOverrides: Readonly<Record<string, number>>;
  readonly tablePeriodOverrides: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly isDraggingSlider: boolean;
  readonly lastReleasedValveId: string | null;
  readonly releasePulseTick: number;

  readonly past: readonly WorkbenchHistorySnapshot[];
  readonly future: readonly WorkbenchHistorySnapshot[];

  readonly leftRailManualCollapsed: boolean;
  readonly rightSandboxCollapsed: boolean;
  readonly s4CarveoutEnabled: boolean;
  readonly s3FrozenStripDataUrl: string | null;

  readonly activeCapsuleId: string;
  readonly selectedPartId: string | null;
  readonly hoveredPartId: string | null;
  readonly explodeRatio: number;

  readonly fadeExpanded: boolean;
  readonly valuationSubTab: 'sotp' | 'statements' | 'dag' | 'sensitivity';
  readonly sensitivityXValveId: string;
  readonly sensitivityYValveId: string;
  readonly tornadoResult: TornadoScanResult | null;
  readonly matrix5x5Result: Sensitivity5x5Result | null;

  readonly morphState: BlueprintMorphState;
  readonly opticalDrillState: OpticalDrilldownState;
  readonly canvasLayout: CanvasScreenLayout;
  readonly turntableDirty: boolean;
  readonly turntableAzimuthDeg: number;
  readonly turntableResetTick: number;
  readonly causalModal: CausalModalFocus;
  readonly methodologyModalOpen: boolean;
  readonly sandboxNotice: string | null;
  readonly diagnostics: RuntimeDiagnosticsSnapshot;

  // Actions
  setCompany: (slug: string) => void;
  setLayer: (layer: StandardLayerId, options?: { captureS3Bitmap?: () => string | null }) => void;
  setPeriod: (periodId: string) => void;
  setSnapshot: (snapshotId: string | null) => void;
  setTheme: (theme: ThemeId) => void;
  setLang: (lang: UiLang) => void;
  setViewMode: (mode: StageViewMode) => void;

  setSliderDragging: (dragging: boolean, releasedValveId?: string) => void;
  setValve: (valveId: string, value: number, options?: { skipHistory?: boolean }) => void;
  setTableOverride: (nodeId: string, periodId: string, value: number | null) => void;
  clearTableOverridesForDriver: (driverId: string) => void;

  requestPresetSwitch: (presetId: string) => void;
  confirmPresetSwitch: () => void;
  cancelPresetSwitch: () => void;
  applyPresetImmediate: (presetId: string) => void;
  resetAll: () => void;
  undo: () => void;
  redo: () => void;

  setLeftRailManualCollapsed: (collapsed: boolean) => void;
  setRightSandboxCollapsed: (collapsed: boolean) => void;
  setS4CarveoutEnabled: (enabled: boolean) => void;
  setS3FrozenStripDataUrl: (dataUrl: string | null) => void;

  setActiveCapsuleId: (capsuleId: string) => void;
  setSelectedPartId: (partId: string | null) => void;
  setHoveredPartId: (partId: string | null) => void;
  setExplodeRatio: (ratio: number) => void;

  setFadeExpanded: (expanded: boolean) => void;
  setValuationSubTab: (tab: 'sotp' | 'statements' | 'dag' | 'sensitivity') => void;
  setSensitivityAxes: (xValveId: string, yValveId: string) => void;
  setWorkerResults: (
    tornado: TornadoScanResult,
    matrix: Sensitivity5x5Result,
    workerMs: number,
  ) => void;

  setCanvasLayout: (layout: CanvasScreenLayout) => void;
  setTurntableStatus: (dirty: boolean, azimuthDeg: number) => void;
  resetTurntable: () => void;
  triggerOpticalDrilldown: (
    targetLayer: 'S2' | 'S3' | 'S4',
    options?: {
      reducedMotion?: boolean;
      worldFocusPoint?: readonly [number, number, number];
      entityId?: string;
      captureS3Bitmap?: () => string | null;
    },
  ) => void;
  triggerBlueprintMorphToS6: (
    capsuleId: string,
    options?: {
      reducedMotion?: boolean;
      viewportAspect?: number;
      viewportWidth?: number;
      viewportHeight?: number;
      canvasLayout?: CanvasScreenLayout;
    },
  ) => void;
  escapeBack: () => void;

  openCausalModalForValve: (valveId: string, targetNodeId?: string) => void;
  openCausalModalForRow: (nodeId: string) => void;
  closeCausalModal: () => void;
  openMethodologyModal: () => void;
  closeMethodologyModal: () => void;
  clearSandboxNotice: () => void;

  updateDiagnostics: (patch: Partial<RuntimeDiagnosticsSnapshot>) => void;
  getSerializableState: () => SerializableWorkbenchState;
  syncUrlNow: () => string;
}

function defaultPeriodForPack(cp: CompiledCompanyPack): string {
  const cal = cp.pack.meta.calendar;
  if (cal.stub_period) return cal.stub_period.period_id;
  const actIdx = cal.fiscal_years.indexOf(cal.actual_through);
  return cal.fiscal_years[Math.min(cal.fiscal_years.length - 1, actIdx + 1)] ?? cal.fiscal_years[0]!;
}

function defaultSensitivityAxesForPack(cp: CompiledCompanyPack): readonly [string, string] {
  const valves = cp.pack.model.drivers.valves;
  const wacc = valves.find((v) => v.id.includes('wacc'))?.id;
  const primaryBiz =
    valves.find((v) => v.top_pins.some((tp) => tp.layer === 'S5' && tp.rank === 1))?.id ??
    valves[0]!.id;
  const second =
    wacc && wacc !== primaryBiz
      ? wacc
      : valves.find((v) => v.id !== primaryBiz)?.id ?? valves[1]?.id ?? primaryBiz;
  return [primaryBiz, second];
}

function computeSankeyMaxErrorPx(evalRes: FullPackEvaluation, periodId: string): number {
  const layout =
    evalRes.sankeyByPeriod[periodId] ??
    Object.values(evalRes.sankeyByPeriod)[0];
  if (!layout) return 0;
  let maxErr = 0;
  for (const h of layout.hubs) {
    maxErr = Math.max(maxErr, h.balanceErrorPx);
  }
  return Number(maxErr.toFixed(6));
}

const DEFAULT_CANVAS_LAYOUT: CanvasScreenLayout = {
  canvasLeftPx: LEFT_RAIL_EXPANDED_PX,
  canvasTopPx: WORKBENCH_TOP_BAR_PX,
  canvasWidthPx: 857,
  canvasHeightPx: 520,
};

function solveCapsuleMatchCut(
  cp: CompiledCompanyPack,
  capsuleId: string,
  layout: CanvasScreenLayout = DEFAULT_CANVAS_LAYOUT,
): { pose: OrthographicCameraPose; metrics: MatchCutRegistrationMetrics } | null {
  const cap =
    cp.pack.scene.s6_unit_economics.capsules.find((c) => c.capsule_id === capsuleId) ??
    cp.pack.scene.s6_unit_economics.capsules[0];
  if (!cap) return null;
  const aspect = layout.canvasHeightPx > 0 ? layout.canvasWidthPx / layout.canvasHeightPx : 1.65;
  const targetViewportRect = computeS6TargetRectIn3DCanvas(layout);
  const hsIdx = cp.pack.scene.s5_scaling_bridge.drilldown_hotspots.findIndex(
    (h) => h.target_s6_capsule_id === cap.capsule_id,
  );
  const hs =
    hsIdx >= 0 ? cp.pack.scene.s5_scaling_bridge.drilldown_hotspots[hsIdx] : undefined;
  const s5AnchorWorldPos = hs
    ? getS5HotspotWorldAnchor(
        hs.anchor_part_id,
        hsIdx,
        cp.pack.scene.s5_scaling_bridge.drilldown_hotspots.length,
      )
    : undefined;

  const pose = solveMatchCutOrthographicPose(cap, aspect, 4.0, {
    viewportHeightPx: layout.canvasHeightPx,
    targetViewportRect,
  });
  const metrics = evaluateMatchCutRegistration(pose, cap, { s5AnchorWorldPos });
  return { pose, metrics };
}

function computeDefaultMatchCutForPack(
  cp: CompiledCompanyPack,
  layout: CanvasScreenLayout = DEFAULT_CANVAS_LAYOUT,
): MatchCutRegistrationMetrics | null {
  const cap0 = cp.pack.scene.s6_unit_economics.capsules[0];
  if (!cap0) return null;
  return solveCapsuleMatchCut(cp, cap0.capsule_id, layout)?.metrics ?? null;
}

function buildInitialState() {
  const urlParsed =
    typeof window !== 'undefined'
      ? parseWorkbenchFromQueryString(window.location.search)
      : {};

  const companySlug: BenchmarkCompanySlug = urlParsed.companySlug ?? 'spacex-spcx';
  const lang: UiLang = urlParsed.lang ?? 'zh';
  const cp = localizeCompiledPack(getCompiledBenchmarkPack(companySlug), lang);
  const cal = cp.pack.meta.calendar;

  const validPeriod =
    urlParsed.activePeriodId && cal.fiscal_years.includes(urlParsed.activePeriodId)
      ? urlParsed.activePeriodId
      : defaultPeriodForPack(cp);

  const validSnapshot =
    urlParsed.activeSnapshotId &&
    cal.snapshots.some((s) => s.snapshot_id === urlParsed.activeSnapshotId)
      ? urlParsed.activeSnapshotId
      : null;

  const validPreset =
    urlParsed.activePresetId &&
    cp.pack.model.scenarios.presets.some((p) => p.id === urlParsed.activePresetId)
      ? urlParsed.activePresetId
      : cp.pack.model.scenarios.default_preset_id;

  const presetObj = cp.pack.model.scenarios.presets.find((p) => p.id === validPreset);
  const initialValves: Record<string, number> = {
    ...(presetObj?.valve_overrides ?? {}),
    ...(urlParsed.valveOverrides ?? {}),
  };
  const initialTable: Record<string, Readonly<Record<string, number>>> = {
    ...(presetObj?.table_period_overrides ?? {}),
    ...(urlParsed.tablePeriodOverrides ?? {}),
  };

  const evalRes = cp.evaluateFull({
    presetId: validPreset,
    valveOverrides: initialValves,
    tablePeriodOverrides: initialTable,
  });

  const capsules = cp.pack.scene.s6_unit_economics.capsules;
  const validCapsule =
    urlParsed.activeCapsuleId && capsules.some((c) => c.capsule_id === urlParsed.activeCapsuleId)
      ? urlParsed.activeCapsuleId
      : capsules[0]!.capsule_id;

  const [axX, axY] = defaultSensitivityAxesForPack(cp);
  const theme: ThemeId = urlParsed.theme ?? 'studio';
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', theme);
  }

  const initialLayer: StandardLayerId = urlParsed.activeLayer ?? 'S1';

  return {
    companySlug,
    compiledPack: cp,
    evaluation: evalRes,
    activeLayer: initialLayer,
    previousLayer: null as StandardLayerId | null,
    lastSpatialLayer: (initialLayer !== 'VALUATION' ? initialLayer : 'S6') as StandardLayerId,
    activePeriodId: validPeriod,
    activeSnapshotId: validSnapshot,
    theme,
    lang,
    viewMode: urlParsed.viewMode ?? ('stage' as StageViewMode),
    activePresetId: validPreset,
    pendingPresetConfirmId: null as string | null,
    valveOverrides: initialValves,
    tablePeriodOverrides: initialTable,
    isDraggingSlider: false,
    lastReleasedValveId: null as string | null,
    releasePulseTick: 0,
    past: [] as WorkbenchHistorySnapshot[],
    future: [] as WorkbenchHistorySnapshot[],
    leftRailManualCollapsed: false,
    rightSandboxCollapsed: false,
    s4CarveoutEnabled: urlParsed.s4CarveoutEnabled ?? false,
    s3FrozenStripDataUrl: null as string | null,
    activeCapsuleId: validCapsule,
    selectedPartId: null as string | null,
    hoveredPartId: null as string | null,
    explodeRatio: urlParsed.explodeRatio ?? BLUEPRINT_MORPH_TIMELINE.entryExplodeRatio,
    fadeExpanded: urlParsed.fadeExpanded ?? false,
    valuationSubTab: 'sotp' as const,
    sensitivityXValveId: axX,
    sensitivityYValveId: axY,
    tornadoResult: null as TornadoScanResult | null,
    matrix5x5Result: null as Sensitivity5x5Result | null,
    morphState: {
      active: false,
      phase: 'idle' as const,
      targetCapsuleId: null,
      targetPose: null,
      startedAtMs: 0,
    },
    opticalDrillState: {
      active: false,
      sourceLayer: null,
      targetLayer: null,
      worldFocusPoint: null,
      entityId: null,
      startedAtMs: 0,
      durationMs: OPTICAL_DRILLDOWN_DURATION_MS,
    } as OpticalDrilldownState,
    canvasLayout: DEFAULT_CANVAS_LAYOUT,
    turntableDirty: false,
    turntableAzimuthDeg: 0,
    turntableResetTick: 0,
    causalModal: {
      open: false,
      valveId: null,
      targetNodeId: 'val_fair_value_per_share',
      inspectRowNodeId: null,
    },
    methodologyModalOpen: false,
    sandboxNotice: null as string | null,
    diagnostics: {
      webglContextCount: 1,
      activeFrameloop: 'always' as const,
      dpr: 1,
      lastFrameMs: 8.2,
      workerMs: 0,
      matchCutMetrics: computeDefaultMatchCutForPack(cp),
      sankeyMaxHubErrorPx: computeSankeyMaxErrorPx(evalRes, validPeriod),
      hasNaNInDom: false,
    },
  };
}

const IDLE_OPTICAL_DRILL_STATE: OpticalDrilldownState = {
  active: false,
  sourceLayer: null,
  targetLayer: null,
  worldFocusPoint: null,
  entityId: null,
  startedAtMs: 0,
  durationMs: OPTICAL_DRILLDOWN_DURATION_MS,
};

let morphRafId: number | null = null;
let morphFallbackTimer: ReturnType<typeof setTimeout> | null = null;
let opticalDrillTimer: ReturnType<typeof setTimeout> | null = null;
let lastLayerTransitionAtMs: number = 0;

function markLayerTransitionNow(): void {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  lastLayerTransitionAtMs = now();
  // Re-stamp once the new layer's first frame actually commits so heavy WebGL mount time cannot eat the 260ms cooldown (MIN-3)
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      lastLayerTransitionAtMs = now();
    });
  }
}

function clearMorphTimers(): void {
  if (morphRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(morphRafId);
  }
  if (morphFallbackTimer !== null) {
    clearTimeout(morphFallbackTimer);
  }
  morphRafId = null;
  morphFallbackTimer = null;
}

function clearOpticalTimers(): void {
  if (opticalDrillTimer !== null) {
    clearTimeout(opticalDrillTimer);
  }
  opticalDrillTimer = null;
}

function scrollCenterStageToTop(): void {
  if (typeof document === 'undefined') return;
  const scrollEl = document.querySelector('[data-testid="center-stage-scroll"]');
  if (scrollEl) {
    scrollEl.scrollTop = 0;
  }
}

export const useWorkbenchStore = create<WorkbenchStoreState>((set, get) => ({
  ...buildInitialState(),

  setCompany: (rawSlug) => {
    if (!isRegisteredCompanySlug(rawSlug)) return;
    clearMorphTimers();
    clearOpticalTimers();
    const curLang = get().lang;
    const cp = localizeCompiledPack(getCompiledBenchmarkPack(rawSlug), curLang);
    const defaultPreset = cp.pack.model.scenarios.default_preset_id;
    const presetObj = cp.pack.model.scenarios.presets.find((p) => p.id === defaultPreset);
    const valves = { ...(presetObj?.valve_overrides ?? {}) };
    const table = { ...(presetObj?.table_period_overrides ?? {}) };
    const periodId = defaultPeriodForPack(cp);
    const evalRes = cp.evaluateFull({
      presetId: defaultPreset,
      valveOverrides: valves,
      tablePeriodOverrides: table,
    });
    const [axX, axY] = defaultSensitivityAxesForPack(cp);
    const cap0 = cp.pack.scene.s6_unit_economics.capsules[0]!.capsule_id;

    set((s) => ({
      companySlug: rawSlug,
      compiledPack: cp,
      evaluation: evalRes,
      activePeriodId: periodId,
      activeSnapshotId: null,
      activePresetId: defaultPreset,
      pendingPresetConfirmId: null,
      valveOverrides: valves,
      tablePeriodOverrides: table,
      past: [],
      future: [],
      s4CarveoutEnabled: false,
      s3FrozenStripDataUrl: null,
      activeCapsuleId: cap0,
      selectedPartId: null,
      hoveredPartId: null,
      explodeRatio: BLUEPRINT_MORPH_TIMELINE.entryExplodeRatio,
      sensitivityXValveId: axX,
      sensitivityYValveId: axY,
      tornadoResult: null,
      matrix5x5Result: null,
      morphState: {
        active: false,
        phase: 'idle',
        targetCapsuleId: null,
        targetPose: null,
        startedAtMs: 0,
      },
      opticalDrillState: IDLE_OPTICAL_DRILL_STATE,
      turntableDirty: false,
      turntableAzimuthDeg: 0,
      sandboxNotice: null,
      diagnostics: {
        ...s.diagnostics,
        matchCutMetrics: computeDefaultMatchCutForPack(cp),
        sankeyMaxHubErrorPx: computeSankeyMaxErrorPx(evalRes, periodId),
      },
    }));
    get().syncUrlNow();
  },

  setLayer: (layer, options) => {
    clearMorphTimers();
    clearOpticalTimers();
    const cur = get();
    let frozenStrip = cur.s3FrozenStripDataUrl;
    if (cur.activeLayer === 'S3' && layer === 'S4' && options?.captureS3Bitmap) {
      const captured = options.captureS3Bitmap();
      if (captured) frozenStrip = captured;
    }
    scrollCenterStageToTop();
    if (cur.activeLayer !== layer) {
      markLayerTransitionNow();
    }
    set({
      previousLayer: cur.activeLayer !== layer ? cur.activeLayer : cur.previousLayer,
      lastSpatialLayer:
        layer !== 'VALUATION'
          ? layer
          : cur.activeLayer !== 'VALUATION'
            ? cur.activeLayer
            : cur.lastSpatialLayer,
      activeLayer: layer,
      s3FrozenStripDataUrl: frozenStrip,
      morphState: {
        active: false,
        phase: 'idle',
        targetCapsuleId: null,
        targetPose: null,
        startedAtMs: 0,
      },
      opticalDrillState: IDLE_OPTICAL_DRILL_STATE,
      turntableDirty: false,
      turntableAzimuthDeg: 0,
    });
    get().syncUrlNow();
  },

  setPeriod: (periodId) => {
    const { compiledPack, evaluation } = get();
    if (!compiledPack.pack.meta.calendar.fiscal_years.includes(periodId)) return;
    set((s) => ({
      activePeriodId: periodId,
      activeSnapshotId: null,
      diagnostics: {
        ...s.diagnostics,
        sankeyMaxHubErrorPx: computeSankeyMaxErrorPx(evaluation, periodId),
      },
    }));
    get().syncUrlNow();
  },

  setSnapshot: (snapshotId) => {
    const { compiledPack } = get();
    if (
      snapshotId !== null &&
      !compiledPack.pack.meta.calendar.snapshots.some((sn) => sn.snapshot_id === snapshotId)
    ) {
      return;
    }
    set({ activeSnapshotId: snapshotId });
    get().syncUrlNow();
  },

  setTheme: (theme) => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
    set({ theme });
    get().syncUrlNow();
  },

  setLang: (lang) => {
    const state = get();
    if (state.lang === lang) return;
    const localizedCp = localizeCompiledPack(getCompiledBenchmarkPack(state.companySlug), lang);
    const evalRes = localizedCp.evaluateFull({
      presetId: state.activePresetId,
      valveOverrides: state.valveOverrides,
      tablePeriodOverrides: state.tablePeriodOverrides,
    });
    set({
      lang,
      compiledPack: localizedCp,
      evaluation: evalRes,
      sandboxNotice: null,
    });
    get().syncUrlNow();
  },

  setViewMode: (viewMode) => {
    set({ viewMode });
    get().syncUrlNow();
  },

  setSliderDragging: (dragging, releasedValveId) => {
    set((s) => {
      if (dragging) {
        if (s.isDraggingSlider) return s;
        // Record ONE clean pre-drag history snapshot so mouse drags are 100% undoable (B4, A-07)!
        return {
          isDraggingSlider: true,
          past: [
            ...s.past.slice(-39),
            {
              activePresetId: s.activePresetId,
              valveOverrides: { ...s.valveOverrides },
              tablePeriodOverrides: s.tablePeriodOverrides,
            },
          ],
          future: [],
        };
      }
      // On drag release, drop the pre-drag snapshot if the user clicked without changing any valve
      let nextPast = s.past;
      const top = s.past[s.past.length - 1];
      if (top) {
        const curKeys = Object.keys(s.valveOverrides);
        const topKeys = Object.keys(top.valveOverrides);
        const unchanged =
          curKeys.length === topKeys.length &&
          curKeys.every((k) => s.valveOverrides[k] === top.valveOverrides[k]) &&
          s.activePresetId === top.activePresetId;
        if (unchanged) {
          nextPast = s.past.slice(0, -1);
        }
      }
      return {
        isDraggingSlider: false,
        past: nextPast,
        lastReleasedValveId: releasedValveId ? releasedValveId : s.lastReleasedValveId,
        releasePulseTick: s.releasePulseTick + 1,
      };
    });
    if (!dragging) {
      get().syncUrlNow();
    }
  },

  setValve: (valveId, rawValue, options) => {
    const state = get();
    const { compiledPack } = state;
    const valve = compiledPack.pack.model.drivers.valves.find((v) => v.id === valveId);
    if (!valve || !Number.isFinite(rawValue)) return;

    const clamped =
      valve.semantics.kind === 'event_timing'
        ? Math.round(Math.min(valve.max, Math.max(valve.min, rawValue)))
        : Math.min(valve.max, Math.max(valve.min, rawValue));

    // Historical Lock Anti-Dead-Slider (A-07):
    // If user is currently viewing a historical fiscal year or read-only snapshot, auto-clone to sandbox
    // and jump period view to first forecast year (e.g. FY26E) without locking out the user!
    const cal = compiledPack.pack.meta.calendar;
    const actualIdx = cal.fiscal_years.indexOf(cal.actual_through);
    const curPeriodIdx = cal.fiscal_years.indexOf(state.activePeriodId);
    let nextPeriodId = state.activePeriodId;
    let nextSnapshotId = state.activeSnapshotId;
    let notice = state.sandboxNotice;

    if (curPeriodIdx <= actualIdx || state.activeSnapshotId !== null) {
      nextPeriodId = defaultPeriodForPack(compiledPack);
      nextSnapshotId = null;
      notice = `${t(state.lang, 'sandbox.hist_lock_notice')} ${nextPeriodId}`;
    }

    const nextValves = {
      ...state.valveOverrides,
      [valveId]: clamped,
    };

    const nextPast =
      options?.skipHistory || state.isDraggingSlider
        ? state.past
        : [
            ...state.past.slice(-39),
            {
              activePresetId: state.activePresetId,
              valveOverrides: state.valveOverrides,
              tablePeriodOverrides: state.tablePeriodOverrides,
            },
          ];

    const evalRes = compiledPack.evaluateFull({
      presetId: state.activePresetId,
      valveOverrides: nextValves,
      tablePeriodOverrides: state.tablePeriodOverrides,
    });

    set((s) => ({
      activePeriodId: nextPeriodId,
      activeSnapshotId: nextSnapshotId,
      valveOverrides: nextValves,
      evaluation: evalRes,
      past: nextPast,
      future: options?.skipHistory ? s.future : [],
      sandboxNotice: notice,
      diagnostics: {
        ...s.diagnostics,
        sankeyMaxHubErrorPx: computeSankeyMaxErrorPx(evalRes, nextPeriodId),
      },
    }));

    if (!state.isDraggingSlider) {
      get().syncUrlNow();
    }
  },

  setTableOverride: (nodeId, periodId, value) => {
    const state = get();
    const { compiledPack } = state;
    const cal = compiledPack.pack.meta.calendar;
    const actualIdx = cal.fiscal_years.indexOf(cal.actual_through);
    const pIdx = cal.fiscal_years.indexOf(periodId);
    // Strict Historical Lock: table overrides only permitted on forecast periods > actual_through!
    if (pIdx <= actualIdx) return;

    const nextTable: Record<string, Record<string, number>> = {};
    for (const [nid, rec] of Object.entries(state.tablePeriodOverrides)) {
      nextTable[nid] = { ...rec };
    }

    if (value === null || !Number.isFinite(value)) {
      if (nextTable[nodeId]) {
        delete nextTable[nodeId]![periodId];
        if (Object.keys(nextTable[nodeId]!).length === 0) {
          delete nextTable[nodeId];
        }
      }
    } else {
      const bucket = (nextTable[nodeId] ??= {});
      bucket[periodId] = value;
    }

    const evalRes = compiledPack.evaluateFull({
      presetId: state.activePresetId,
      valveOverrides: state.valveOverrides,
      tablePeriodOverrides: nextTable,
    });

    set((s) => ({
      tablePeriodOverrides: nextTable,
      evaluation: evalRes,
      past: [
        ...state.past.slice(-39),
        {
          activePresetId: state.activePresetId,
          valveOverrides: state.valveOverrides,
          tablePeriodOverrides: state.tablePeriodOverrides,
        },
      ],
      future: [],
      releasePulseTick: s.releasePulseTick + 1,
      diagnostics: {
        ...s.diagnostics,
        sankeyMaxHubErrorPx: computeSankeyMaxErrorPx(evalRes, state.activePeriodId),
      },
    }));
    get().syncUrlNow();
  },

  clearTableOverridesForDriver: (driverId) => {
    const state = get();
    if (!(driverId in state.tablePeriodOverrides)) return;
    const nextTable: Record<string, Readonly<Record<string, number>>> = {
      ...state.tablePeriodOverrides,
    };
    delete nextTable[driverId];

    const evalRes = state.compiledPack.evaluateFull({
      presetId: state.activePresetId,
      valveOverrides: state.valveOverrides,
      tablePeriodOverrides: nextTable,
    });

    set((s) => ({
      tablePeriodOverrides: nextTable,
      evaluation: evalRes,
      past: [
        ...state.past.slice(-39),
        {
          activePresetId: state.activePresetId,
          valveOverrides: state.valveOverrides,
          tablePeriodOverrides: state.tablePeriodOverrides,
        },
      ],
      future: [],
      releasePulseTick: s.releasePulseTick + 1,
      diagnostics: {
        ...s.diagnostics,
        sankeyMaxHubErrorPx: computeSankeyMaxErrorPx(evalRes, state.activePeriodId),
      },
    }));
    get().syncUrlNow();
  },

  requestPresetSwitch: (presetId) => {
    const state = get();
    if (presetId === state.activePresetId && Object.keys(state.tablePeriodOverrides).length === 0) {
      // Check if user manually tweaked valves away from activePreset
      const curPreset = state.compiledPack.pack.model.scenarios.presets.find(
        (p) => p.id === state.activePresetId,
      );
      const presetValves = curPreset?.valve_overrides ?? {};
      const hasCustom = Object.entries(state.valveOverrides).some(([k, v]) => {
        const baseV =
          presetValves[k] ??
          state.compiledPack.pack.model.drivers.valves.find((vl) => vl.id === k)?.default_value ??
          v;
        return Math.abs(v - baseV) > 1e-9;
      });
      if (!hasCustom) return;
    }

    const curPreset = state.compiledPack.pack.model.scenarios.presets.find(
      (p) => p.id === state.activePresetId,
    );
    const presetValves = curPreset?.valve_overrides ?? {};
    const hasManualDiff =
      Object.keys(state.tablePeriodOverrides).length > 0 ||
      Object.entries(state.valveOverrides).some(([k, v]) => {
        const baseV =
          presetValves[k] ??
          state.compiledPack.pack.model.drivers.valves.find((vl) => vl.id === k)?.default_value ??
          v;
        return Math.abs(v - baseV) > 1e-9;
      });

    if (hasManualDiff) {
      set({ pendingPresetConfirmId: presetId });
    } else {
      get().applyPresetImmediate(presetId);
    }
  },

  confirmPresetSwitch: () => {
    const pending = get().pendingPresetConfirmId;
    if (!pending) return;
    get().applyPresetImmediate(pending);
  },

  cancelPresetSwitch: () => {
    set({ pendingPresetConfirmId: null });
  },

  applyPresetImmediate: (presetId) => {
    const state = get();
    const preset = state.compiledPack.pack.model.scenarios.presets.find((p) => p.id === presetId);
    if (!preset) return;
    const valves = { ...preset.valve_overrides };
    const table = { ...preset.table_period_overrides };
    const evalRes = state.compiledPack.evaluateFull({
      presetId,
      valveOverrides: valves,
      tablePeriodOverrides: table,
    });

    set((s) => ({
      activePresetId: presetId,
      pendingPresetConfirmId: null,
      valveOverrides: valves,
      tablePeriodOverrides: table,
      evaluation: evalRes,
      past: [
        ...state.past.slice(-39),
        {
          activePresetId: state.activePresetId,
          valveOverrides: state.valveOverrides,
          tablePeriodOverrides: state.tablePeriodOverrides,
        },
      ],
      future: [],
      releasePulseTick: s.releasePulseTick + 1,
      diagnostics: {
        ...s.diagnostics,
        sankeyMaxHubErrorPx: computeSankeyMaxErrorPx(evalRes, state.activePeriodId),
      },
    }));
    get().syncUrlNow();
  },

  resetAll: () => {
    const state = get();
    const defaultPreset = state.compiledPack.pack.model.scenarios.default_preset_id;
    const preset = state.compiledPack.pack.model.scenarios.presets.find(
      (p) => p.id === defaultPreset,
    );
    const valves = { ...(preset?.valve_overrides ?? {}) };
    const table = { ...(preset?.table_period_overrides ?? {}) };
    const evalRes = state.compiledPack.evaluateFull({
      presetId: defaultPreset,
      valveOverrides: valves,
      tablePeriodOverrides: table,
    });
    const periodId = defaultPeriodForPack(state.compiledPack);

    set((s) => ({
      activePresetId: defaultPreset,
      pendingPresetConfirmId: null,
      activePeriodId: periodId,
      activeSnapshotId: null,
      valveOverrides: valves,
      tablePeriodOverrides: table,
      evaluation: evalRes,
      past: [
        ...state.past.slice(-39),
        {
          activePresetId: state.activePresetId,
          valveOverrides: state.valveOverrides,
          tablePeriodOverrides: state.tablePeriodOverrides,
        },
      ],
      future: [],
      explodeRatio: BLUEPRINT_MORPH_TIMELINE.entryExplodeRatio,
      sandboxNotice: null,
      releasePulseTick: s.releasePulseTick + 1,
      diagnostics: {
        ...s.diagnostics,
        sankeyMaxHubErrorPx: computeSankeyMaxErrorPx(evalRes, periodId),
      },
    }));
    get().syncUrlNow();
  },

  undo: () => {
    const state = get();
    if (state.past.length === 0) return;
    const prev = state.past[state.past.length - 1]!;
    const currentSnap: WorkbenchHistorySnapshot = {
      activePresetId: state.activePresetId,
      valveOverrides: state.valveOverrides,
      tablePeriodOverrides: state.tablePeriodOverrides,
    };
    const evalRes = state.compiledPack.evaluateFull({
      presetId: prev.activePresetId,
      valveOverrides: prev.valveOverrides,
      tablePeriodOverrides: prev.tablePeriodOverrides,
    });
    set((s) => ({
      activePresetId: prev.activePresetId,
      valveOverrides: prev.valveOverrides,
      tablePeriodOverrides: prev.tablePeriodOverrides,
      evaluation: evalRes,
      past: state.past.slice(0, -1),
      future: [currentSnap, ...state.future.slice(0, 39)],
      releasePulseTick: s.releasePulseTick + 1,
      diagnostics: {
        ...s.diagnostics,
        sankeyMaxHubErrorPx: computeSankeyMaxErrorPx(evalRes, state.activePeriodId),
      },
    }));
    get().syncUrlNow();
  },

  redo: () => {
    const state = get();
    if (state.future.length === 0) return;
    const next = state.future[0]!;
    const currentSnap: WorkbenchHistorySnapshot = {
      activePresetId: state.activePresetId,
      valveOverrides: state.valveOverrides,
      tablePeriodOverrides: state.tablePeriodOverrides,
    };
    const evalRes = state.compiledPack.evaluateFull({
      presetId: next.activePresetId,
      valveOverrides: next.valveOverrides,
      tablePeriodOverrides: next.tablePeriodOverrides,
    });
    set((s) => ({
      activePresetId: next.activePresetId,
      valveOverrides: next.valveOverrides,
      tablePeriodOverrides: next.tablePeriodOverrides,
      evaluation: evalRes,
      past: [...state.past.slice(-39), currentSnap],
      future: state.future.slice(1),
      releasePulseTick: s.releasePulseTick + 1,
      diagnostics: {
        ...s.diagnostics,
        sankeyMaxHubErrorPx: computeSankeyMaxErrorPx(evalRes, state.activePeriodId),
      },
    }));
    get().syncUrlNow();
  },

  setLeftRailManualCollapsed: (collapsed) => set({ leftRailManualCollapsed: collapsed }),
  setRightSandboxCollapsed: (collapsed) => set({ rightSandboxCollapsed: collapsed }),
  setS4CarveoutEnabled: (enabled) => {
    set({ s4CarveoutEnabled: enabled });
    get().syncUrlNow();
  },
  setS3FrozenStripDataUrl: (dataUrl) => set({ s3FrozenStripDataUrl: dataUrl }),

  setActiveCapsuleId: (capsuleId) => {
    const state = get();
    const cap = state.compiledPack.pack.scene.s6_unit_economics.capsules.find(
      (c) => c.capsule_id === capsuleId,
    );
    if (!cap) return;
    const solved = solveCapsuleMatchCut(state.compiledPack, cap.capsule_id, state.canvasLayout);
    set((s) => ({
      activeCapsuleId: capsuleId,
      selectedPartId: null,
      hoveredPartId: null,
      diagnostics: {
        ...s.diagnostics,
        matchCutMetrics: solved?.metrics ?? s.diagnostics.matchCutMetrics,
      },
    }));
    get().syncUrlNow();
  },

  setSelectedPartId: (partId) => set({ selectedPartId: partId }),
  setHoveredPartId: (partId) => set({ hoveredPartId: partId }),
  setExplodeRatio: (ratio) => {
    const clamped = Math.max(0, Math.min(1, ratio));
    set({ explodeRatio: clamped });
    get().syncUrlNow();
  },

  setFadeExpanded: (expanded) => {
    set({ fadeExpanded: expanded });
    get().syncUrlNow();
  },
  setValuationSubTab: (tab) => set({ valuationSubTab: tab }),
  setSensitivityAxes: (xValveId, yValveId) => {
    if (xValveId === yValveId) return;
    set({ sensitivityXValveId: xValveId, sensitivityYValveId: yValveId });
  },
  setWorkerResults: (tornado, matrix, workerMs) => {
    set((s) => ({
      tornadoResult: tornado,
      matrix5x5Result: matrix,
      diagnostics: {
        ...s.diagnostics,
        workerMs: Number(workerMs.toFixed(2)),
      },
    }));
  },

  setCanvasLayout: (layout) => {
    const cur = get().canvasLayout;
    if (
      cur.canvasLeftPx === layout.canvasLeftPx &&
      cur.canvasTopPx === layout.canvasTopPx &&
      cur.canvasWidthPx === layout.canvasWidthPx &&
      cur.canvasHeightPx === layout.canvasHeightPx
    ) {
      return;
    }
    const state = get();
    const solved = solveCapsuleMatchCut(state.compiledPack, state.activeCapsuleId, layout);
    set((s) => ({
      canvasLayout: layout,
      diagnostics: {
        ...s.diagnostics,
        matchCutMetrics: solved?.metrics ?? s.diagnostics.matchCutMetrics,
      },
    }));
  },

  setTurntableStatus: (dirty, azimuthDeg) => {
    const cur = get();
    const rounded = Math.round(azimuthDeg);
    if (cur.turntableDirty === dirty && cur.turntableAzimuthDeg === rounded) return;
    set({ turntableDirty: dirty, turntableAzimuthDeg: rounded });
  },

  resetTurntable: () => {
    set((s) => ({
      turntableDirty: false,
      turntableAzimuthDeg: 0,
      turntableResetTick: s.turntableResetTick + 1,
    }));
  },

  triggerOpticalDrilldown: (targetLayer, options) => {
    const cur = get();
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (
      cur.morphState.active ||
      cur.opticalDrillState.active ||
      nowMs - lastLayerTransitionAtMs < POST_LAYER_SWITCH_CLICK_COOLDOWN_MS
    ) {
      return;
    }
    const sourceLayer = cur.activeLayer;
    if (sourceLayer !== 'S1' && sourceLayer !== 'S2' && sourceLayer !== 'S3') {
      cur.setLayer(targetLayer, { captureS3Bitmap: options?.captureS3Bitmap });
      return;
    }

    // Capture full S3 lineup nameplate bitmap at t=0ms while S3 is cleanly framed before pushing into 1 rocket/store
    let preCapturedStrip = cur.s3FrozenStripDataUrl;
    if (sourceLayer === 'S3' && targetLayer === 'S4' && options?.captureS3Bitmap) {
      const snap = options.captureS3Bitmap();
      if (snap) {
        preCapturedStrip = snap;
      }
    }

    if (options?.reducedMotion) {
      clearOpticalTimers();
      scrollCenterStageToTop();
      markLayerTransitionNow();
      set({
        previousLayer: sourceLayer,
        lastSpatialLayer: targetLayer,
        activeLayer: targetLayer,
        s3FrozenStripDataUrl: preCapturedStrip,
        opticalDrillState: IDLE_OPTICAL_DRILL_STATE,
        turntableDirty: false,
        turntableAzimuthDeg: 0,
      });
      get().syncUrlNow();
      return;
    }

    const startedAtMs = performance.now();
    const durationMs = OPTICAL_DRILLDOWN_DURATION_MS;
    set({
      opticalDrillState: {
        active: true,
        sourceLayer,
        targetLayer,
        worldFocusPoint: options?.worldFocusPoint ?? [0, 0.4, 0],
        entityId: options?.entityId ?? null,
        startedAtMs,
        durationMs,
      },
    });

    clearOpticalTimers();
    opticalDrillTimer = setTimeout(() => {
      opticalDrillTimer = null;
      const latest = get();
      if (!latest.opticalDrillState.active) {
        return;
      }
      scrollCenterStageToTop();
      markLayerTransitionNow();
      set({
        previousLayer: sourceLayer,
        lastSpatialLayer: targetLayer,
        activeLayer: targetLayer,
        s3FrozenStripDataUrl: preCapturedStrip,
        opticalDrillState: IDLE_OPTICAL_DRILL_STATE,
        turntableDirty: false,
        turntableAzimuthDeg: 0,
      });
      get().syncUrlNow();
    }, durationMs);
  },

  triggerBlueprintMorphToS6: (capsuleId, options) => {
    clearMorphTimers();
    clearOpticalTimers();
    // Always scroll center-stage to top FIRST before reading live 3D host rect (MAJ-5)
    scrollCenterStageToTop();
    const state = get();
    const cap =
      state.compiledPack.pack.scene.s6_unit_economics.capsules.find(
        (c) => c.capsule_id === capsuleId,
      ) ?? state.compiledPack.pack.scene.s6_unit_economics.capsules[0]!;

    let measuredLayout: CanvasScreenLayout | null = null;
    if (!options?.canvasLayout && typeof document !== 'undefined') {
      const hostEl = document.querySelector('[data-testid="persistent-3d-stage"]');
      const r = hostEl?.getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0) {
        measuredLayout = {
          canvasLeftPx: Math.round(r.left),
          canvasTopPx: WORKBENCH_TOP_BAR_PX,
          canvasWidthPx: Math.round(r.width),
          canvasHeightPx: Math.round(r.height),
        };
      }
    }

    const layout: CanvasScreenLayout = options?.canvasLayout ?? measuredLayout ?? {
      canvasLeftPx: state.canvasLayout.canvasLeftPx,
      canvasTopPx: WORKBENCH_TOP_BAR_PX,
      canvasWidthPx:
        options?.viewportWidth ??
        Math.round((options?.viewportHeight ?? state.canvasLayout.canvasHeightPx) * (options?.viewportAspect ?? 1.65)),
      canvasHeightPx: options?.viewportHeight ?? state.canvasLayout.canvasHeightPx,
    };
    const solved = solveCapsuleMatchCut(state.compiledPack, cap.capsule_id, layout)!;
    const { pose, metrics } = solved;
    // Pre-warm dual-skin OffscreenCanvas & ImageBitmap cache at t=0ms so S6 Frame #1 is 0ms instant (N1)
    prewarmCapsuleBitmapBundle(cap);

    if (options?.reducedMotion) {
      scrollCenterStageToTop();
      set((s) => ({
        previousLayer: s.activeLayer !== 'S6' ? s.activeLayer : s.previousLayer,
        lastSpatialLayer: 'S6',
        activeLayer: 'S6',
        activeCapsuleId: cap.capsule_id,
        selectedPartId: null,
        explodeRatio: BLUEPRINT_MORPH_TIMELINE.entryExplodeRatio,
        turntableDirty: false,
        turntableAzimuthDeg: 0,
        morphState: {
          active: false,
          phase: 'idle',
          targetCapsuleId: null,
          targetPose: null,
          startedAtMs: 0,
        },
        opticalDrillState: IDLE_OPTICAL_DRILL_STATE,
        diagnostics: {
          ...s.diagnostics,
          matchCutMetrics: metrics,
        },
      }));
      get().syncUrlNow();
      return;
    }

    const startedAtMs = performance.now();
    // Phase 1 (0 - 220ms): 3D camera inverse-aligns to exact 2.5D screen sub-rect pose
    set((s) => ({
      previousLayer: s.activeLayer !== 'S6' ? s.activeLayer : s.previousLayer,
      activeCapsuleId: cap.capsule_id,
      selectedPartId: null,
      explodeRatio: 0,
      turntableDirty: false,
      turntableAzimuthDeg: 0,
      morphState: {
        active: true,
        phase: 'camera_align',
        targetCapsuleId: cap.capsule_id,
        targetPose: pose,
        startedAtMs,
      },
      opticalDrillState: IDLE_OPTICAL_DRILL_STATE,
      diagnostics: {
        ...s.diagnostics,
        matchCutMetrics: metrics,
      },
    }));

    // Single rAF-driven timeline clock: guarantees exact 220ms align -> 120ms blueprint grid -> 110ms cutaway settle!
    let gridStartMs: number | null = null;
    let settleStartMs: number | null = null;

    const tick = () => {
      const cur = get();
      if (!cur.morphState.active) {
        clearMorphTimers();
        return;
      }
      const now = performance.now();
      const elapsed = now - startedAtMs;

      if (cur.morphState.phase === 'camera_align') {
        if (elapsed >= BLUEPRINT_MORPH_TIMELINE.cameraAlignEndMs) {
          gridStartMs = now;
          set((s) => ({
            morphState: {
              ...s.morphState,
              phase: 'blueprint_grid',
            },
          }));
        }
      } else if (cur.morphState.phase === 'blueprint_grid') {
        const gridElapsed = now - (gridStartMs ?? now);
        // Guarantee full 120ms blueprint grid dissolve even under heavy SwiftShader frames
        const minGridMs =
          BLUEPRINT_MORPH_TIMELINE.blueprintDissolveEndMs -
          BLUEPRINT_MORPH_TIMELINE.cameraAlignEndMs;
        if (gridElapsed >= minGridMs) {
          settleStartMs = now;
          scrollCenterStageToTop();
          set((s) => ({
            activeLayer: 'S6',
            lastSpatialLayer: 'S6',
            explodeRatio: BLUEPRINT_MORPH_TIMELINE.entryExplodeRatio,
            morphState: {
              ...s.morphState,
              phase: 'cutaway_settle',
            },
          }));
        }
      } else if (cur.morphState.phase === 'cutaway_settle') {
        const settleElapsed = now - (settleStartMs ?? now);
        const minSettleMs =
          BLUEPRINT_MORPH_TIMELINE.totalDurationMs -
          BLUEPRINT_MORPH_TIMELINE.blueprintDissolveEndMs;
        if (settleElapsed >= minSettleMs) {
          clearMorphTimers();
          scrollCenterStageToTop();
          set({
            morphState: {
              active: false,
              phase: 'idle',
              targetCapsuleId: null,
              targetPose: null,
              startedAtMs: 0,
            },
          });
          get().syncUrlNow();
          return;
        }
      }

      if (typeof requestAnimationFrame === 'function') {
        morphRafId = requestAnimationFrame(tick);
      } else {
        morphFallbackTimer = setTimeout(tick, 16);
      }
    };

    if (typeof requestAnimationFrame === 'function') {
      morphRafId = requestAnimationFrame(tick);
    } else {
      morphFallbackTimer = setTimeout(tick, 16);
    }
  },

  escapeBack: () => {
    const state = get();
    if (state.methodologyModalOpen) {
      set({ methodologyModalOpen: false });
      return;
    }
    if (state.causalModal.open) {
      set({
        causalModal: { ...state.causalModal, open: false },
      });
      return;
    }
    if (state.pendingPresetConfirmId) {
      set({ pendingPresetConfirmId: null });
      return;
    }
    // Abort in-progress S5 -> S6 Blueprint Morph immediately (including 0-220ms camera_align!)
    if (state.morphState.active) {
      clearMorphTimers();
      scrollCenterStageToTop();
      set({
        activeLayer: 'S5',
        lastSpatialLayer: 'S5',
        morphState: {
          active: false,
          phase: 'idle',
          targetCapsuleId: null,
          targetPose: null,
          startedAtMs: 0,
        },
      });
      get().syncUrlNow();
      return;
    }
    // Abort in-progress S1..S3 optical camera push-in transition cleanly
    if (state.opticalDrillState.active) {
      clearOpticalTimers();
      set({
        opticalDrillState: IDLE_OPTICAL_DRILL_STATE,
      });
      return;
    }
    // Full Spatial Layer Reverse Stack: S6 -> S5 -> S4 -> S3 -> S2 -> S1 (and VALUATION -> lastSpatialLayer)
    const stepBackLayer = getEscapeStepBackLayer(state.activeLayer, state.lastSpatialLayer);
    if (stepBackLayer !== null) {
      clearMorphTimers();
      clearOpticalTimers();
      scrollCenterStageToTop();
      set({
        previousLayer: state.activeLayer,
        activeLayer: stepBackLayer,
        lastSpatialLayer:
          stepBackLayer !== 'VALUATION' ? stepBackLayer : state.lastSpatialLayer,
        turntableDirty: false,
        turntableAzimuthDeg: 0,
        morphState: {
          active: false,
          phase: 'idle',
          targetCapsuleId: null,
          targetPose: null,
          startedAtMs: 0,
        },
        opticalDrillState: IDLE_OPTICAL_DRILL_STATE,
      });
      get().syncUrlNow();
    }
  },

  openCausalModalForValve: (valveId, targetNodeId = 'val_fair_value_per_share') => {
    set({
      causalModal: {
        open: true,
        valveId,
        targetNodeId,
        inspectRowNodeId: null,
      },
    });
  },

  openCausalModalForRow: (nodeId) => {
    set({
      causalModal: {
        open: true,
        valveId: null,
        targetNodeId: 'val_fair_value_per_share',
        inspectRowNodeId: nodeId,
      },
    });
  },

  closeCausalModal: () => {
    set((s) => ({
      causalModal: {
        ...s.causalModal,
        open: false,
      },
    }));
  },

  openMethodologyModal: () => set({ methodologyModalOpen: true }),
  closeMethodologyModal: () => set({ methodologyModalOpen: false }),

  clearSandboxNotice: () => set({ sandboxNotice: null }),

  updateDiagnostics: (patch) => {
    set((s) => ({
      diagnostics: {
        ...s.diagnostics,
        ...patch,
      },
    }));
  },

  getSerializableState: () => {
    const s = get();
    return {
      companySlug: s.companySlug,
      activeLayer: s.activeLayer,
      activePeriodId: s.activePeriodId,
      activeSnapshotId: s.activeSnapshotId,
      theme: s.theme,
      lang: s.lang,
      activePresetId: s.activePresetId,
      viewMode: s.viewMode,
      s4CarveoutEnabled: s.s4CarveoutEnabled,
      activeCapsuleId: s.activeCapsuleId,
      explodeRatio: s.explodeRatio,
      fadeExpanded: s.fadeExpanded,
      valveOverrides: s.valveOverrides,
      tablePeriodOverrides: s.tablePeriodOverrides,
    };
  },

  syncUrlNow: () => {
    const s = get();
    const defaultMap: Record<string, number> = {};
    for (const v of s.compiledPack.pack.model.drivers.valves) {
      defaultMap[v.id] = v.default_value;
    }
    const qs = serializeWorkbenchToQueryString(s.getSerializableState(), defaultMap);
    if (typeof window !== 'undefined' && window.history?.replaceState) {
      const nextUrl = `${window.location.pathname}?${qs}`;
      window.history.replaceState(null, '', nextUrl);
      return window.location.href;
    }
    return `?${qs}`;
  },
}));
