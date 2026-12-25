import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { OrthographicCamera, PerformanceMonitor } from '@react-three/drei';
import { ArrowUpRight, Crosshair } from 'lucide-react';
import { useWorkbenchStore } from '../store/useWorkbenchStore.js';
import { THEME_PALETTES, ThemeId } from '../lib/colorTokens.js';
import { evaluateSceneDslExpression } from '../lib/sceneDslEvaluator.js';
import { formatFiniteNumber, formatMoneyInScale } from '../lib/formatters.js';
import {
  formatPeerCapacityValueText,
  formatPeerUnitEconText,
  resolveS3ArenaLabels,
} from '../lib/s3ArenaLabels.js';
import { useMediaMotion } from '../lib/hooks/useMediaMotion.js';
import { S1MarketSpace3D } from './templates/S1MarketSpace3D.js';
import { S2ValueChain3D, s2LocalToWorld } from './templates/S2ValueChain3D.js';
import { S3PeerArena3D } from './templates/S3PeerArena3D.js';
import {
  ProjectedDrilldownHotspot,
  S5ScalingPool3D,
} from './templates/S5ScalingPool3D.js';
import {
  LeaderCalloutItem,
  LeaderLineOverlay,
} from '../components/common/LeaderLineOverlay.js';
import { BLUEPRINT_MORPH_TIMELINE } from '../lib/uiPhysics.js';
import {
  CanvasScreenLayout,
  getS5HotspotWorldAnchor,
  WORKBENCH_TOP_BAR_PX,
} from '../../src/stage2/s5Anchors.js';
import {
  clampTurntableAngles,
  computeTurntableCameraPosition,
  getSpatialDrilldownHint,
  interpolateOpticalPushIn,
  isPointerTravelDrag,
  isTurntableRotated,
  POST_LAYER_SWITCH_CLICK_COOLDOWN_MS,
  resolveNearestS5Hotspot,
  StageDrilldownRequest,
  StageHoverTelemetry,
  TURNTABLE_S3_LINEUP_MAX_AZIMUTH_RAD,
} from './interactionContract.js';
import type { UiLang } from '../i18n/uiStrings.js';

/**
 * Single Persistent `<Canvas>` Host, Spatial Drilldown & Orthographic Turntable Rig
 * (Battle #1, A-05, A-11, A-12, A-19, A-20, A-21, A-23):
 * - Strictly 1 WebGL Context across the entire application (ZERO `drei <View>`, ZERO postprocessing);
 * - `THREE.NoToneMapping` + `THREE.SRGBColorSpace` + transparent paper backdrop;
 * - Drag-to-orbit orthographic turntable (`pointer travel > 5px` drag vs `<= 5px` click) within tasteful
 *   drafting bounds + `"视角复位"` pill when rotated;
 * - Hover part/entity highlight + 4-corner industrial aiming reticle + floating parameter telemetry card;
 * - Click-to-drilldown:
 *   • `S1 -> S2`, `S2 -> S3`, `S3 -> S4` (with frozen S3 nameplate bitmap strip): ~380ms optical camera push-in;
 *   • `S5 -> S6`: exact 450ms inverse-registered Blueprint Morph (`<= 0.01px` frame-0 Match-Cut);
 * - Normal vertical wheel scrolling is NEVER hijacked (`A-05`), while `ctrlKey + wheel` pinch-zoom is intercepted (`A-21`).
 */

let sharedCanvasElementRef: HTMLCanvasElement | null = null;

/**
 * Captures a crisp high-DPR wide horizontal S3 lineup nameplate strip (MAJ-6):
 * Tightly crops the rendered 3D peer lineup band (skipping top KPI margin) and composites it
 * aspect-preserving (`contain`, zero head/feet clipping) onto a wide high-DPR strip canvas.
 */
export function captureS3NameplateBitmap(theme: ThemeId = 'studio'): string | null {
  if (!sharedCanvasElementRef || typeof document === 'undefined') return null;
  try {
    const src = sharedCanvasElementRef;
    const sw = src.width;
    const sh = src.height;
    if (sw < 40 || sh < 40) return src.toDataURL('image/png');

    // Scan downsampled alpha channel to find the tight S3 3D lineup band (excluding empty margins)
    const sampleW = 240;
    const sampleH = Math.max(80, Math.round((sh / sw) * sampleW));
    const probe = document.createElement('canvas');
    probe.width = sampleW;
    probe.height = sampleH;
    const pCtx = probe.getContext('2d', { willReadFrequently: true });
    if (!pCtx) return src.toDataURL('image/png');
    pCtx.drawImage(src, 0, 0, sampleW, sampleH);
    const data = pCtx.getImageData(0, 0, sampleW, sampleH).data;

    let minX = sampleW;
    let maxX = -1;
    let minY = sampleH;
    let maxY = -1;
    const startY = Math.floor(sampleH * 0.12);
    for (let y = startY; y < sampleH; y++) {
      for (let x = 0; x < sampleW; x++) {
        const a = data[(y * sampleW + x) * 4 + 3] ?? 0;
        if (a > 18) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    const scaleX = sw / sampleW;
    const scaleY = sh / sampleH;
    const hasContent = maxX > minX + 4 && maxY > minY + 4;
    const padX = hasContent ? Math.round(sw * 0.012) : 0;
    const padY = hasContent ? Math.round(sh * 0.015) : 0;
    const cropX = hasContent ? Math.max(0, Math.floor(minX * scaleX) - padX) : 0;
    const cropY = hasContent ? Math.max(0, Math.floor(minY * scaleY) - padY) : Math.floor(sh * 0.14);
    const cropRight = hasContent ? Math.min(sw, Math.ceil((maxX + 1) * scaleX) + padX) : sw;
    const cropBottom = hasContent ? Math.min(sh, Math.ceil((maxY + 1) * scaleY) + padY) : sh;
    const cropW = Math.max(16, cropRight - cropX);
    const cropH = Math.max(16, cropBottom - cropY);

    // High-DPR wide horizontal elevation plate (displayed full-width at 82px height with object-fit: contain)
    const outW = 1280;
    const outH = 176;
    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const ctx = out.getContext('2d');
    if (!ctx) return src.toDataURL('image/png');

    const isCodex = theme === 'codex';
    ctx.fillStyle = isCodex ? '#FAF7F0' : '#F8FAFC';
    ctx.fillRect(0, 0, outW, outH);

    // Subtle engineering survey grid & baseline rule across the elevation strip
    ctx.strokeStyle = isCodex ? 'rgba(139, 115, 85, 0.14)' : 'rgba(148, 163, 184, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = 40; gx < outW; gx += 40) {
      ctx.moveTo(gx, 8);
      ctx.lineTo(gx, outH - 12);
    }
    ctx.stroke();

    ctx.strokeStyle = isCodex ? 'rgba(139, 115, 85, 0.36)' : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(16, outH - 10);
    ctx.lineTo(outW - 16, outH - 10);
    ctx.stroke();

    const availW = outW - 24;
    const availH = outH - 16;
    const fit = Math.min(availW / cropW, availH / cropH);
    const drawW = Math.round(cropW * fit);
    const drawH = Math.round(cropH * fit);
    const drawX = Math.round((outW - drawW) * 0.5);
    const drawY = Math.round((outH - 10 - drawH) * 0.5 + 1);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, cropX, cropY, cropW, cropH, drawX, drawY, drawW, drawH);

    // Architectural elevation stamp in corners when wide margins exist
    if (drawX > 180) {
      ctx.fillStyle = isCodex ? '#6B5E4F' : '#64748B';
      ctx.font = '600 13px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('1:1 SCALE ELEVATION', 24, outH * 0.48);
      ctx.textAlign = 'right';
      ctx.fillText('FROZEN S3 SNAPSHOT', outW - 24, outH * 0.48);
    }

    return out.toDataURL('image/png');
  } catch {
    return null;
  }
}

export const PersistentCanvasHost: React.FC = () => {
  const companySlug = useWorkbenchStore((s) => s.companySlug);
  const activeLayer = useWorkbenchStore((s) => s.activeLayer);
  const activePeriodId = useWorkbenchStore((s) => s.activePeriodId);
  const theme = useWorkbenchStore((s) => s.theme);
  const lang = useWorkbenchStore((s) => s.lang);
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const evaluation = useWorkbenchStore((s) => s.evaluation);
  const isDraggingSlider = useWorkbenchStore((s) => s.isDraggingSlider);
  const morphState = useWorkbenchStore((s) => s.morphState);
  const opticalDrillState = useWorkbenchStore((s) => s.opticalDrillState);
  const triggerOpticalDrilldown = useWorkbenchStore((s) => s.triggerOpticalDrilldown);
  const triggerBlueprintMorphToS6 = useWorkbenchStore((s) => s.triggerBlueprintMorphToS6);
  const setCanvasLayout = useWorkbenchStore((s) => s.setCanvasLayout);
  const setTurntableStatus = useWorkbenchStore((s) => s.setTurntableStatus);
  const turntableResetTick = useWorkbenchStore((s) => s.turntableResetTick);
  const updateDiagnostics = useWorkbenchStore((s) => s.updateDiagnostics);

  const prefersReducedMotion = useMediaMotion();
  const palette = THEME_PALETTES[theme];

  const hostRef = useRef<HTMLDivElement | null>(null);
  const [hostSize, setHostSize] = useState<{ w: number; h: number }>({ w: 960, h: 520 });
  const [inViewport, setInViewport] = useState<boolean>(true);
  const [tabHidden, setTabHidden] = useState<boolean>(false);
  const [contextLost, setContextLost] = useState<boolean>(false);
  const [dpr, setDpr] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.min(1.5, window.devicePixelRatio || 1) : 1,
  );
  const [pinchZoomFactor, setPinchZoomFactor] = useState<number>(1.0);

  // Turntable inspection rig state (resets cleanly on layer/company switch)
  const [turntableAngles, setTurntableAngles] = useState<{
    readonly azimuthRad: number;
    readonly elevationRad: number;
  }>({ azimuthRad: 0, elevationRad: 0 });
  const turntableTargetRef = useRef<{ azimuthRad: number; elevationRad: number }>({
    azimuthRad: 0,
    elevationRad: 0,
  });
  const [isDraggingTurntable, setIsDraggingTurntable] = useState<boolean>(false);
  const [isTurntableSettling, setIsTurntableSettling] = useState<boolean>(false);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPointerTravelPxRef = useRef<number>(0);
  const lastPointerDownClientRef = useRef<{ x: number; y: number } | null>(null);
  const lastPointerDownAtMsRef = useRef<number>(0);
  const lastDrillClientRef = useRef<{ x: number; y: number } | null>(null);
  const sawMidTransitionClickRef = useRef<boolean>(false);
  const lastResetTickRef = useRef<number>(turntableResetTick);
  const lastMissedClickMsRef = useRef<number>(0);

  // Synchronous 260ms post-layer-transition drilldown click cooldown (MIN-3)
  const prevLayerRef = useRef<string>(activeLayer);
  const lastLayerSwitchMsRef = useRef<number>(0);
  if (prevLayerRef.current !== activeLayer) {
    prevLayerRef.current = activeLayer;
    lastLayerSwitchMsRef.current =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  const [hoverTelemetry, setHoverTelemetry] = useState<StageHoverTelemetry | null>(null);
  const [projectedFocusUv, setProjectedFocusUv] = useState<readonly [number, number]>([0.5, 0.5]);
  const [hoveredEntityId, setHoveredEntityId] = useState<string | null>(null);
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [hoveredHotspotId, setHoveredHotspotId] = useState<string | null>(null);
  const [s2Callouts, setS2Callouts] = useState<readonly LeaderCalloutItem[]>([]);
  const [s5Hotspots, setS5Hotspots] = useState<readonly ProjectedDrilldownHotspot[]>([]);

  // Reset per-layer transient hover & turntable state whenever activeLayer or companySlug switches
  useEffect(() => {
    turntableTargetRef.current = { azimuthRad: 0, elevationRad: 0 };
    setTurntableAngles({ azimuthRad: 0, elevationRad: 0 });
    setPinchZoomFactor(1.0);
    setIsDraggingTurntable(false);
    setIsTurntableSettling(false);
    lastPointerTravelPxRef.current = 0;
    lastPointerDownAtMsRef.current = 0;
    setHoverTelemetry(null);
    setHoveredEntityId(null);
    setHoveredHotspotId(null);
    if (activeLayer !== 'S2') {
      setS2Callouts([]);
    }
    // Re-stamp cooldown after the newly mounted layer paints its first visible frame (double-rAF, MIN-3)
    const stampNow = () => {
      lastLayerSwitchMsRef.current =
        typeof performance !== 'undefined' ? performance.now() : Date.now();
    };
    stampNow();
    if (typeof requestAnimationFrame === 'function') {
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        stampNow();
        raf2 = requestAnimationFrame(stampNow);
      });
      return () => {
        cancelAnimationFrame(raf1);
        if (raf2) cancelAnimationFrame(raf2);
      };
    }
    return undefined;
  }, [activeLayer, companySlug]);

  // Clear company-specific projected 2D overlays immediately on company switch so stale SpaceX/Mixue cards never flash for 1 frame
  useEffect(() => {
    setS2Callouts([]);
    setS5Hotspots([]);
    setSelectedPeerId(null);
  }, [companySlug]);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    };
  }, []);

  const is3DLayer =
    activeLayer === 'S1' ||
    activeLayer === 'S2' ||
    activeLayer === 'S3' ||
    activeLayer === 'S5';
  const isMorph3DActive =
    morphState.active &&
    (morphState.phase === 'camera_align' || morphState.phase === 'blueprint_grid');
  const isCanvasVisible = is3DLayer || isMorph3DActive;

  // Dynamic frameloop state machine (A-19 & A-23): keeps 60fps active during turntable orbit & optical push-in on S2/S3!
  const activeFrameloop: 'always' | 'demand' | 'never' = useMemo(() => {
    if (tabHidden || !inViewport || (!is3DLayer && !isMorph3DActive)) {
      return 'never';
    }
    if (
      isMorph3DActive ||
      opticalDrillState.active ||
      isDraggingTurntable ||
      isTurntableSettling ||
      isDraggingSlider
    ) {
      return 'always';
    }
    if ((activeLayer === 'S1' || activeLayer === 'S5') && !prefersReducedMotion) {
      return 'always';
    }
    return 'demand';
  }, [
    tabHidden,
    inViewport,
    is3DLayer,
    isMorph3DActive,
    opticalDrillState.active,
    isDraggingTurntable,
    isTurntableSettling,
    isDraggingSlider,
    activeLayer,
    prefersReducedMotion,
  ]);

  useEffect(() => {
    updateDiagnostics({ activeFrameloop, dpr });
  }, [activeFrameloop, dpr, updateDiagnostics]);

  // Measure host size + IntersectionObserver + visibilitychange + non-passive ctrlKey wheel guard (A-21)
  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof window === 'undefined') return undefined;

    const syncHostLayout = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        const w = Math.round(r.width);
        const h = Math.round(r.height);
        setHostSize({ w, h });
        setCanvasLayout({
          canvasLeftPx: Math.round(r.left),
          canvasTopPx: WORKBENCH_TOP_BAR_PX,
          canvasWidthPx: w,
          canvasHeightPx: h,
        });
      }
    };

    syncHostLayout();
    const ro = new ResizeObserver(() => {
      syncHostLayout();
    });
    ro.observe(el);
    window.addEventListener('resize', syncHostLayout);

    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInViewport(entry.isIntersecting);
      },
      { threshold: 0.05 },
    );
    io.observe(el);

    const onVis = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        // Prevent browser page pinch-zoom on Mac/Windows trackpads (A-21)
        e.preventDefault();
        setPinchZoomFactor((prev) =>
          Math.min(1.65, Math.max(0.65, prev * (e.deltaY < 0 ? 1.04 : 0.96))),
        );
      }
      // Normal wheel (!ctrlKey) is NEVER intercepted so vertical scroll flows down to 2D tables!
    };
    el.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      ro.disconnect();
      io.disconnect();
      window.removeEventListener('resize', syncHostLayout);
      document.removeEventListener('visibilitychange', onVis);
      el.removeEventListener('wheel', onWheel);
    };
  }, [setCanvasLayout]);

  const pulseTurntableSettle = useCallback((ms: number = 280) => {
    setIsTurntableSettling(true);
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(() => {
      setIsTurntableSettling(false);
    }, ms);
  }, []);

  const handleResetTurntable = useCallback(() => {
    turntableTargetRef.current = { azimuthRad: 0, elevationRad: 0 };
    setTurntableAngles({ azimuthRad: 0, elevationRad: 0 });
    setPinchZoomFactor(1.0);
    pulseTurntableSettle(300);
  }, [pulseTurntableSettle]);

  // Listen for `视角复位` reset trigger dispatched from TopCommandBar (MAJ-1)
  useEffect(() => {
    if (turntableResetTick !== lastResetTickRef.current) {
      lastResetTickRef.current = turntableResetTick;
      handleResetTurntable();
    }
  }, [turntableResetTick, handleResetTurntable]);

  const allowWideGlobeOrbit =
    activeLayer === 'S1' &&
    compiledPack.pack.scene.s1_market_space.template_id === 'orbital_globe_shells_3d';
  const maxAzimuthRadOverride =
    activeLayer === 'S3' ? TURNTABLE_S3_LINEUP_MAX_AZIMUTH_RAD : undefined;

  // Drag-to-orbit pointer handler on 3D stage (without setPointerCapture so <canvas> click raycast stays 100% native!)
  const handleHostPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (opticalDrillState.active || morphState.active) {
        sawMidTransitionClickRef.current = true;
        return;
      }
      if (!is3DLayer) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const targetEl = e.target as HTMLElement | null;
      lastPointerDownClientRef.current = { x: e.clientX, y: e.clientY };
      lastPointerDownAtMsRef.current =
        typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (targetEl?.closest('button, [data-overlay-interactive="true"]')) {
        lastPointerTravelPxRef.current = 0;
        return;
      }

      lastPointerTravelPxRef.current = 0;
      const startX = e.clientX;
      const startY = e.clientY;
      const startAz = turntableTargetRef.current.azimuthRad;
      const startEl = turntableTargetRef.current.elevationRad;
      let maxTravel = 0;

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const travel = Math.hypot(dx, dy);
        if (travel > maxTravel) {
          maxTravel = travel;
          lastPointerTravelPxRef.current = maxTravel;
        }
        if (isPointerTravelDrag(maxTravel)) {
          setIsDraggingTurntable(true);
          const next = clampTurntableAngles(startAz + dx * 0.0056, startEl + dy * 0.0044, {
            allowWideGlobeOrbit,
            maxAzimuthRad: maxAzimuthRadOverride,
          });
          turntableTargetRef.current = next;
          setTurntableAngles(next);
        }
      };

      const onEnd = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        setIsDraggingTurntable(false);
        if (isPointerTravelDrag(maxTravel)) {
          pulseTurntableSettle(220);
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    },
    [
      is3DLayer,
      morphState.active,
      opticalDrillState.active,
      allowWideGlobeOrbit,
      maxAzimuthRadOverride,
      pulseTurntableSettle,
    ],
  );

  const shouldSuppressClick = useCallback((): boolean => {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const sinceSwitchMs = nowMs - lastLayerSwitchMsRef.current;
    const downBeforeCooldown =
      lastPointerDownAtMsRef.current > 0 &&
      lastPointerDownAtMsRef.current - lastLayerSwitchMsRef.current <
        POST_LAYER_SWITCH_CLICK_COOLDOWN_MS;
    const sameSpotAsLastDrill =
      lastPointerDownClientRef.current !== null &&
      lastDrillClientRef.current !== null &&
      Math.hypot(
        lastPointerDownClientRef.current.x - lastDrillClientRef.current.x,
        lastPointerDownClientRef.current.y - lastDrillClientRef.current.y,
      ) <= 14;
    if (sawMidTransitionClickRef.current && sameSpotAsLastDrill && sinceSwitchMs < 1100) {
      sawMidTransitionClickRef.current = false;
      return true;
    }
    if (sinceSwitchMs >= 1100) {
      sawMidTransitionClickRef.current = false;
    }
    const isSameSpotBurst = sinceSwitchMs < 320 && sameSpotAsLastDrill;
    return (
      isPointerTravelDrag(lastPointerTravelPxRef.current) ||
      morphState.active ||
      opticalDrillState.active ||
      sinceSwitchMs < POST_LAYER_SWITCH_CLICK_COOLDOWN_MS ||
      downBeforeCooldown ||
      isSameSpotBurst
    );
  }, [morphState.active, opticalDrillState.active]);

  // Evaluate visual_bindings for current period via whitelisted DSL evaluator
  const visualBindings = useMemo(() => {
    const scene = compiledPack.pack.scene;
    const cal = compiledPack.pack.meta.calendar;
    const scale = compiledPack.pack.model.accounting.monetary_scale;
    const list =
      activeLayer === 'S1'
        ? scene.s1_market_space.visual_bindings
        : activeLayer === 'S2'
          ? scene.s2_value_chain.visual_bindings
          : activeLayer === 'S3'
            ? scene.s3_peer_arena.visual_bindings
            : activeLayer === 'S5'
              ? scene.s5_scaling_bridge.visual_bindings
              : [];

    const out: Record<string, number> = {};
    for (const b of list) {
      const evaluated = evaluateSceneDslExpression(
        b.dsl_expression,
        evaluation.modelEval,
        cal,
        activePeriodId,
        { unitDisplay: b.unit_display, packMonetaryScale: scale },
      );
      if (evaluated.value !== null) {
        out[b.visual_prop] = evaluated.value;
      }
    }
    if (activeLayer === 'S2' && Object.keys(out).length === 0) {
      const mc = scene.s2_value_chain.margin_capture_comparison;
      const evaluated = evaluateSceneDslExpression(
        mc.integrated_cost_dsl_expression,
        evaluation.modelEval,
        cal,
        activePeriodId,
        { unitDisplay: mc.outsourced_unit_cost.unit, packMonetaryScale: scale },
      );
      if (evaluated.value !== null) {
        out['integrated_unit_cost'] = evaluated.value;
      }
    }
    return out;
  }, [compiledPack, evaluation, activeLayer, activePeriodId]);

  // S5 -> S6 exact 450ms Blueprint Morph trigger (preserves <= 0.01px frame-0 registration!)
  const handleTriggerDrilldown = useCallback(
    (capsuleId: string) => {
      if (typeof document !== 'undefined') {
        const scrollEl = document.querySelector('[data-testid="center-stage-scroll"]');
        if (scrollEl) scrollEl.scrollTop = 0;
      }
      setHoverTelemetry(null);
      const r = hostRef.current?.getBoundingClientRect();
      const layout: CanvasScreenLayout =
        r && r.width > 0 && r.height > 0
          ? {
              canvasLeftPx: Math.round(r.left),
              canvasTopPx: WORKBENCH_TOP_BAR_PX,
              canvasWidthPx: Math.round(r.width),
              canvasHeightPx: Math.round(r.height),
            }
          : {
              canvasLeftPx: 228,
              canvasTopPx: WORKBENCH_TOP_BAR_PX,
              canvasWidthPx: hostSize.w,
              canvasHeightPx: hostSize.h,
            };
      const aspect = layout.canvasHeightPx > 0 ? layout.canvasWidthPx / layout.canvasHeightPx : 1.65;
      triggerBlueprintMorphToS6(capsuleId, {
        reducedMotion: prefersReducedMotion,
        viewportAspect: aspect,
        viewportWidth: layout.canvasWidthPx,
        viewportHeight: layout.canvasHeightPx,
        canvasLayout: layout,
      });
    },
    [hostSize, prefersReducedMotion, triggerBlueprintMorphToS6],
  );

  // Unified Spatial Drilldown Handler across S1 -> S2 -> S3 -> S4 & S5 -> S6
  const handleStageDrilldown = useCallback(
    (request: StageDrilldownRequest) => {
      if (shouldSuppressClick()) return;
      sawMidTransitionClickRef.current = false;
      lastDrillClientRef.current = lastPointerDownClientRef.current;
      setHoverTelemetry(null);

      if (request.sourceLayer === 'S5' || request.targetLayer === 'S6') {
        const fallbackCapId =
          compiledPack.pack.scene.s6_unit_economics.capsules[0]?.capsule_id ?? '';
        handleTriggerDrilldown(request.targetCapsuleId ?? fallbackCapId);
        return;
      }

      triggerOpticalDrilldown(request.targetLayer, {
        reducedMotion: prefersReducedMotion,
        worldFocusPoint: request.worldFocusPoint,
        entityId: request.entityId,
        captureS3Bitmap: () => captureS3NameplateBitmap(theme),
      });
    },
    [
      shouldSuppressClick,
      compiledPack,
      handleTriggerDrilldown,
      triggerOpticalDrilldown,
      prefersReducedMotion,
      theme,
    ],
  );

  // Sync S2 LeaderLineOverlay hover/click with 3D entity highlight & optical drilldown
  const handleS2LeaderHover = useCallback(
    (entityId: string | null) => {
      setHoveredEntityId(entityId);
      if (!entityId) {
        setHoverTelemetry(null);
        return;
      }
      const s2 = compiledPack.pack.scene.s2_value_chain;
      const ent = s2.entities.find((e) => e.id === entityId);
      if (!ent) return;
      const stageList = s2.entities.filter((e) => e.stage === ent.stage);
      const idx = Math.max(0, stageList.findIndex((e) => e.id === ent.id));
      const count = stageList.length;
      const xCoord = ent.stage === 'upstream' ? -5.4 : ent.stage === 'midstream_core' ? 0 : 5.4;
      const yBase = ent.stage === 'midstream_core' ? 1.6 : 0.95;
      const zSpan =
        ent.stage === 'upstream'
          ? Math.min(8.6, Math.max(3.6, (count - 1) * 1.65))
          : ent.stage === 'midstream_core'
            ? Math.min(4.8, Math.max(2.2, (count - 1) * 2.6))
            : Math.min(7.2, Math.max(3.2, (count - 1) * 2.2));
      const zCoord = count <= 1 ? 0 : -zSpan / 2 + (idx / (count - 1)) * zSpan;

      setHoverTelemetry({
        id: ent.id,
        title: ent.ticker_or_code ? `${ent.name} (${ent.ticker_or_code})` : ent.name,
        subtitle: `${ent.country_or_region} · ${ent.role_summary}`,
        metricText: ent.contract_or_share_detail,
        badgeText: `${ent.evidence_confidence.level.toUpperCase()} ${Math.round(
          ent.evidence_confidence.score * 100,
        )}%`,
        targetLayer: 'S3',
        drilldownHint: getSpatialDrilldownHint('S2', lang),
        worldFocusPoint: s2LocalToWorld(xCoord, yBase, zCoord),
      });
    },
    [compiledPack, lang],
  );

  const handleS2LeaderClick = useCallback(
    (entityId: string) => {
      if (shouldSuppressClick()) return;
      const s2 = compiledPack.pack.scene.s2_value_chain;
      const ent = s2.entities.find((e) => e.id === entityId);
      const xCoord =
        ent?.stage === 'upstream' ? -3.52 : ent?.stage === 'midstream_core' ? 0 : 3.52;
      triggerOpticalDrilldown('S3', {
        reducedMotion: prefersReducedMotion,
        worldFocusPoint: s2LocalToWorld(xCoord, 1.1, 0),
        entityId,
      });
    },
    [shouldSuppressClick, compiledPack, triggerOpticalDrilldown, prefersReducedMotion],
  );

  // Legacy-compatible S3 onSelectPeer bridge: if an upgraded S3 template calls onSelectPeer(peerId)
  // with stopPropagation() without calling onDrilldown, still execute S3 -> S4 optical drilldown!
  const handleS3SelectPeerBridge = useCallback(
    (peerId: string | null) => {
      setSelectedPeerId(peerId);
      if (!peerId || shouldSuppressClick()) return;
      if (useWorkbenchStore.getState().opticalDrillState.active) return;
      const peers = compiledPack.pack.scene.s3_peer_arena.peers;
      const idx = peers.findIndex((p) => p.id === peerId);
      const count = Math.max(1, peers.length);
      const approxX = count <= 1 ? 0 : -7.5 + (Math.max(0, idx) / (count - 1)) * 15.0;
      triggerOpticalDrilldown('S4', {
        reducedMotion: prefersReducedMotion,
        worldFocusPoint: [approxX, 0.2, 0],
        entityId: peerId,
        captureS3Bitmap: () => captureS3NameplateBitmap(theme),
      });
    },
    [shouldSuppressClick, compiledPack, triggerOpticalDrilldown, prefersReducedMotion, theme],
  );

  const turntableRotated = isTurntableRotated(
    turntableAngles.azimuthRad,
    turntableAngles.elevationRad,
    pinchZoomFactor,
  );

  // Sync turntable rotation status into WorkbenchStore so TopCommandBar renders un-occluded `视角复位` (MAJ-1)
  useEffect(() => {
    const azDeg = Math.round((turntableAngles.azimuthRad * 180) / Math.PI);
    setTurntableStatus(is3DLayer && turntableRotated, azDeg);
  }, [is3DLayer, turntableRotated, turntableAngles.azimuthRad, setTurntableStatus]);

  // Evaluate S1 SOM summary once per period for entity-specific S1 fallback telemetry (MAJ-4)
  const s1SomMetricSummary = useMemo(() => {
    const s1 = compiledPack.pack.scene.s1_market_space;
    const somStage = s1.funnel_stages.find((f) => f.tier === 'SOM') ?? s1.funnel_stages[s1.funnel_stages.length - 1];
    if (!somStage) return '';
    const scale = compiledPack.pack.model.accounting.monetary_scale;
    const curr = compiledPack.pack.meta.reporting_currency;
    const res = evaluateSceneDslExpression(
      somStage.dsl_expression,
      evaluation.modelEval,
      compiledPack.pack.meta.calendar,
      activePeriodId,
      { packMonetaryScale: scale },
    );
    if (res.value === null) return somStage.label;
    return `SOM ${formatMoneyInScale(res.value, scale, curr, res.value >= 1000 ? 0 : 2, false, lang)}`;
  }, [compiledPack, evaluation.modelEval, activePeriodId, lang]);

  const handleHostDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!is3DLayer || !turntableRotated || morphState.active || opticalDrillState.active) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('button, [data-overlay-interactive="true"]')) return;
      if (!hoverTelemetry) {
        handleResetTurntable();
      }
    },
    [is3DLayer, turntableRotated, morphState.active, opticalDrillState.active, hoverTelemetry, handleResetTurntable],
  );

  const stageCursor = isDraggingTurntable
    ? 'grabbing'
    : hoverTelemetry !== null
      ? 'pointer'
      : 'grab';

  const activeFocusWorldPoint = useMemo(() => {
    if (opticalDrillState.active && opticalDrillState.worldFocusPoint) {
      return opticalDrillState.worldFocusPoint;
    }
    return hoverTelemetry?.worldFocusPoint ?? null;
  }, [opticalDrillState, hoverTelemetry]);

  return (
    <div
      ref={hostRef}
      data-testid="persistent-3d-stage"
      data-turntable-azimuth-deg={Math.round((turntableAngles.azimuthRad * 180) / Math.PI)}
      data-turntable-elevation-deg={Math.round((turntableAngles.elevationRad * 180) / Math.PI)}
      onPointerDown={handleHostPointerDown}
      onPointerMove={(e) => {
        if (!opticalDrillState.active && !morphState.active && lastDrillClientRef.current) {
          if (
            Math.hypot(
              e.clientX - lastDrillClientRef.current.x,
              e.clientY - lastDrillClientRef.current.y,
            ) > 24
          ) {
            sawMidTransitionClickRef.current = false;
            lastDrillClientRef.current = null;
          }
        }
      }}
      onDoubleClick={handleHostDoubleClick}
      onMouseLeave={() => {
        if (!isDraggingTurntable) {
          setHoverTelemetry(null);
          setHoveredEntityId(null);
          setHoveredHotspotId(null);
        }
      }}
      style={{
        position: 'absolute',
        inset: 0,
        opacity: isCanvasVisible ? 1 : 0,
        pointerEvents: isCanvasVisible ? 'auto' : 'none',
        cursor: stageCursor,
        touchAction: 'pan-y',
        userSelect: 'none',
        transition: prefersReducedMotion || activeLayer === 'S6' ? 'none' : 'opacity 160ms ease',
      }}
    >
      {contextLost && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'var(--paper)',
            color: 'var(--ink-secondary)',
            fontWeight: 600,
            zIndex: 30,
          }}
        >
          {lang === 'en'
            ? 'WebGL context suspended safely — restoring orthographic drafting canvas...'
            : 'WebGL 图形上下文已安全挂起，正在自动恢复正交制图画布…'}
        </div>
      )}

      <Canvas
        frameloop={activeFrameloop}
        dpr={dpr}
        gl={{
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: true,
          toneMapping: THREE.NoToneMapping,
          outputColorSpace: THREE.SRGBColorSpace,
        }}
        onPointerMissed={() => {
          setHoverTelemetry(null);
          setHoveredEntityId(null);
          setHoveredHotspotId(null);
          const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
          if (
            turntableRotated &&
            !isDraggingTurntable &&
            !morphState.active &&
            !opticalDrillState.active &&
            now - lastMissedClickMsRef.current < 360
          ) {
            lastMissedClickMsRef.current = 0;
            handleResetTurntable();
          } else {
            lastMissedClickMsRef.current = now;
          }
        }}
        onCreated={({ gl, scene, camera }) => {
          gl.toneMapping = THREE.NoToneMapping;
          gl.outputColorSpace = THREE.SRGBColorSpace;
          const dom = gl.domElement;
          dom.setAttribute('data-webgl-host', 'persistent-single-canvas');
          sharedCanvasElementRef = dom;

          // Pre-warm shaders during idle callback to prevent first-switch frame jank
          if (typeof window !== 'undefined') {
            const warm = () => {
              try {
                gl.compile(scene, camera);
              } catch {}
            };
            const ric = (
              window as unknown as { requestIdleCallback?: (cb: () => void) => void }
            ).requestIdleCallback;
            if (ric) ric(warm);
            else setTimeout(warm, 50);
          }

          const onLost = (ev: Event) => {
            ev.preventDefault();
            setContextLost(true);
          };
          const onRestored = () => {
            setContextLost(false);
          };
          dom.addEventListener('webglcontextlost', onLost, false);
          dom.addEventListener('webglcontextrestored', onRestored, false);
        }}
      >
        <PerformanceMonitor
          onDecline={() => setDpr(1)}
          onIncline={() =>
            setDpr(
              typeof window !== 'undefined'
                ? Math.min(1.5, window.devicePixelRatio || 1)
                : 1.25,
            )
          }
        />

        <StageCameraRig
          activeLayer={activeLayer}
          pinchZoomFactor={pinchZoomFactor}
          turntableAngles={turntableAngles}
          morphState={morphState}
          opticalDrillState={opticalDrillState}
          focusWorldPoint={activeFocusWorldPoint}
          hoverKey={hoverTelemetry?.id ?? null}
          onProjectedFocusUv={setProjectedFocusUv}
          onFrameTimeMs={(ms) => updateDiagnostics({ lastFrameMs: ms })}
        />

        <ambientLight intensity={0.95} />
        <directionalLight position={[10, 16, 12]} intensity={0.55} />

        {/* Scene Switcher + Entity-Specific Raycast Catch-All Contract (MAJ-4: ZERO generic fallback hits!) */}
        {activeLayer === 'S1' && (
          <SceneRaycastCatchAll
            layer="S1"
            lang={lang}
            layerTitle={compiledPack.pack.meta.layer_titles.S1}
            layerSubtitle={compiledPack.pack.meta.layer_subtitles.S1}
            s1Spec={compiledPack.pack.scene.s1_market_space}
            s1Bindings={visualBindings}
            s1SomSummary={s1SomMetricSummary}
            allNodes={compiledPack.pack.allNodes}
            onHoverTelemetry={setHoverTelemetry}
            onDrilldown={handleStageDrilldown}
            shouldSuppressClick={shouldSuppressClick}
          >
            <S1MarketSpace3D
              spec={compiledPack.pack.scene.s1_market_space}
              bindings={visualBindings}
              palette={palette}
              lang={lang}
              animateIdle={activeFrameloop === 'always' && !prefersReducedMotion}
              hoveredId={hoverTelemetry?.id ?? null}
              onHoverTelemetry={setHoverTelemetry}
              onDrilldown={handleStageDrilldown}
              shouldSuppressClick={shouldSuppressClick}
            />
          </SceneRaycastCatchAll>
        )}

        {activeLayer === 'S2' && (
          <SceneRaycastCatchAll
            layer="S2"
            lang={lang}
            layerTitle={compiledPack.pack.meta.layer_titles.S2}
            layerSubtitle={compiledPack.pack.meta.layer_subtitles.S2}
            s2Entities={compiledPack.pack.scene.s2_value_chain.entities}
            onHoverS2Entity={setHoveredEntityId}
            onHoverTelemetry={setHoverTelemetry}
            onDrilldown={handleStageDrilldown}
            shouldSuppressClick={shouldSuppressClick}
          >
            <S2ValueChain3D
              spec={compiledPack.pack.scene.s2_value_chain}
              bindings={visualBindings}
              palette={palette}
              lang={lang}
              hoveredEntityId={hoveredEntityId}
              onHoverEntity={setHoveredEntityId}
              onProjectedCallouts={setS2Callouts}
              animateIdle={!prefersReducedMotion}
              onHoverTelemetry={setHoverTelemetry}
              onDrilldown={handleStageDrilldown}
              shouldSuppressClick={shouldSuppressClick}
            />
          </SceneRaycastCatchAll>
        )}

        {activeLayer === 'S3' && (
          <SceneRaycastCatchAll
            layer="S3"
            lang={lang}
            layerTitle={compiledPack.pack.meta.layer_titles.S3}
            layerSubtitle={compiledPack.pack.meta.layer_subtitles.S3}
            s3Spec={compiledPack.pack.scene.s3_peer_arena}
            onHoverTelemetry={setHoverTelemetry}
            onDrilldown={handleStageDrilldown}
            shouldSuppressClick={shouldSuppressClick}
          >
            <S3PeerArena3D
              spec={compiledPack.pack.scene.s3_peer_arena}
              palette={palette}
              lang={lang}
              selectedPeerId={selectedPeerId}
              onSelectPeer={handleS3SelectPeerBridge}
              hoveredPeerId={hoverTelemetry?.id ?? null}
              onHoverTelemetry={setHoverTelemetry}
              onDrilldown={handleStageDrilldown}
              shouldSuppressClick={shouldSuppressClick}
            />
          </SceneRaycastCatchAll>
        )}

        {(activeLayer === 'S5' ||
          morphState.phase === 'camera_align' ||
          morphState.phase === 'blueprint_grid') && (
          <SceneRaycastCatchAll
            layer="S5"
            lang={lang}
            layerTitle={compiledPack.pack.meta.layer_titles.S5}
            layerSubtitle={compiledPack.pack.meta.layer_subtitles.S5}
            s5Hotspots={compiledPack.pack.scene.s5_scaling_bridge.drilldown_hotspots}
            s5VisualBindings={compiledPack.pack.scene.s5_scaling_bridge.visual_bindings}
            s5BindingValues={visualBindings}
            allNodes={compiledPack.pack.allNodes}
            onHoverTelemetry={setHoverTelemetry}
            onDrilldown={handleStageDrilldown}
            shouldSuppressClick={shouldSuppressClick}
          >
            <S5ScalingPool3D
              spec={compiledPack.pack.scene.s5_scaling_bridge}
              bindings={visualBindings}
              palette={palette}
              lang={lang}
              animateIdle={activeFrameloop === 'always' && !prefersReducedMotion}
              hoveredHotspotId={hoveredHotspotId}
              onHoverHotspot={setHoveredHotspotId}
              onTriggerDrilldown={handleTriggerDrilldown}
              onProjectedHotspots={setS5Hotspots}
              onHoverTelemetry={setHoverTelemetry}
              shouldSuppressClick={shouldSuppressClick}
            />
          </SceneRaycastCatchAll>
        )}
      </Canvas>

      {/* S2 FT Edge-Docked 1px Engineering Leader Lines (interactive hover & click-to-drilldown!) */}
      {activeLayer === 'S2' && (
        <LeaderLineOverlay
          items={s2Callouts}
          widthPx={hostSize.w}
          heightPx={hostSize.h}
          topSafeInsetPx={84}
          bottomSafeInsetPx={42}
          onHoverItem={handleS2LeaderHover}
          onClickItem={handleS2LeaderClick}
        />
      )}

      {/* S5 Interactive Drilldown Aiming Reticles (瞄准框 -> 450ms Blueprint Morph into S6, synced 1:1 with S5ScalingPool3D 1px stems) */}
      {activeLayer === 'S5' && !morphState.active && (
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 11 }}>
          {s5Hotspots.map((hs, hsIdx) => {
            const x = Math.max(48, Math.min(hostSize.w - 190, hs.uv[0] * hostSize.w));
            const y = Math.max(82, Math.min(hostSize.h - 48, hs.uv[1] * hostSize.h));
            const isHi = hoveredHotspotId === hs.hotspotId;
            return (
              <button
                key={hs.hotspotId}
                type="button"
                data-testid={`s5-drilldown-${hs.hotspotId}`}
                onMouseEnter={() => {
                  setHoveredHotspotId(hs.hotspotId);
                  const specHs =
                    compiledPack.pack.scene.s5_scaling_bridge.drilldown_hotspots[hsIdx];
                  const worldP = specHs
                    ? getS5HotspotWorldAnchor(
                        specHs.anchor_part_id,
                        hsIdx,
                        compiledPack.pack.scene.s5_scaling_bridge.drilldown_hotspots.length,
                      )
                    : ([0, 0.8, 0] as const);
                  setHoverTelemetry({
                    id: hs.hotspotId,
                    title: hs.label,
                    subtitle:
                      lang === 'en'
                        ? 'Single-Unit Exploded Cutaway Reticle'
                        : '单点爆炸剖面配准热区',
                    metricText:
                      lang === 'en'
                        ? 'Inverse Registration Err < 0.5px · 0ms Pre-Cached Morph'
                        : '反向配准误差 < 0.5px · 0ms 预缓存切入',
                    badgeText: '450ms Blueprint Morph',
                    targetLayer: 'S6',
                    targetCapsuleId: hs.targetCapsuleId,
                    drilldownHint: `${getSpatialDrilldownHint('S5', lang)} (${hs.label})`,
                    worldFocusPoint: worldP,
                  });
                }}
                onMouseLeave={() => {
                  setHoveredHotspotId(null);
                  setHoverTelemetry(null);
                }}
                onClick={() => handleTriggerDrilldown(hs.targetCapsuleId)}
                style={{
                  position: 'absolute',
                  left: x,
                  top: y,
                  transform: 'translate(-14px, -14px)',
                  pointerEvents: 'auto',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '4px 9px',
                  backgroundColor: isHi
                    ? 'var(--prussian)'
                    : 'color-mix(in srgb, var(--surface) 92%, transparent)',
                  color: isHi ? '#FFFFFF' : 'var(--ink)',
                  border: `1px solid ${isHi ? 'var(--prussian)' : 'var(--border-strong)'}`,
                  borderRadius: 'var(--radius-control)',
                  boxShadow: isHi ? 'var(--shadow-float)' : 'none',
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Crosshair size={13} strokeWidth={1.5} />
                <span>{hs.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Hover 4-Corner Industrial Aiming Reticle + Collision-Avoiding Parameter Telemetry Card (MAJ-3) */}
      {is3DLayer &&
        hoverTelemetry &&
        !isDraggingTurntable &&
        !morphState.active &&
        !opticalDrillState.active && (
          <StageTelemetryOverlay
            telemetry={hoverTelemetry}
            projectedUv={projectedFocusUv}
            hostWidthPx={hostSize.w}
            hostHeightPx={hostSize.h}
            hostRef={hostRef}
          />
        )}

      {/* Optical Push-In Registration Reticle Overlay during 380ms S1->S2 / S2->S3 / S3->S4 Drilldown */}
      {opticalDrillState.active && (
        <div
          data-testid="optical-drilldown-overlay"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 26,
            backgroundImage:
              'linear-gradient(to right, rgba(0, 71, 171, 0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(0, 71, 171, 0.12) 1px, transparent 1px)',
            backgroundSize: '32px 32px',
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: `${Math.max(12, Math.min(88, projectedFocusUv[0] * 100))}%`,
              top: `${Math.max(18, Math.min(82, projectedFocusUv[1] * 100))}%`,
              width: 84,
              height: 84,
              transform: 'translate(-50%, -50%)',
              border: '1px dashed var(--prussian)',
              borderRadius: 2,
            }}
          />
        </div>
      )}

      {/* 220–340ms 1px Engineering Blueprint Registration Grid Dissolve Overlay (A-11) */}
      {morphState.active && morphState.phase === 'blueprint_grid' && (
        <div
          data-testid="blueprint-morph-grid"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 28,
            backgroundImage:
              'linear-gradient(to right, rgba(0, 71, 171, 0.24) 1px, transparent 1px), linear-gradient(to bottom, rgba(0, 71, 171, 0.24) 1px, transparent 1px)',
            backgroundSize: '24px 24px',
            backgroundColor: 'rgba(248, 250, 252, 0.55)',
          }}
        >
          {morphState.targetPose && (
            <div
              data-testid="blueprint-morph-target-box"
              style={{
                position: 'absolute',
                left: `${morphState.targetPose.targetViewportRect.x * 100}%`,
                top: `${morphState.targetPose.targetViewportRect.y * 100}%`,
                width: `${morphState.targetPose.targetViewportRect.w * 100}%`,
                height: `${morphState.targetPose.targetViewportRect.h * 100}%`,
                border: '1px dashed rgba(0, 71, 171, 0.65)',
                boxSizing: 'border-box',
              }}
            />
          )}
        </div>
      )}
    </div>
  );
};

type CompiledPackShape = ReturnType<typeof useWorkbenchStore.getState>['compiledPack']['pack'];

function findTaggedAncestorId(obj: THREE.Object3D | null | undefined, keys: readonly string[]): string | null {
  let cur: THREE.Object3D | null | undefined = obj;
  while (cur) {
    const ud = cur.userData as Record<string, unknown> | undefined;
    if (ud) {
      for (const k of keys) {
        const v = ud[k];
        if (typeof v === 'string' && v.length > 0) return v;
      }
    }
    cur = cur.parent;
  }
  return null;
}

/**
 * Computes deterministic world-space centers for every S2 entity matching `conduitRouter.ts`
 * so untagged plinth/conduit/deck hits resolve cleanly to the nearest real Pack entity (`MAJ-4`).
 */
function buildS2EntityWorldAnchors(
  entities: CompiledPackShape['scene']['s2_value_chain']['entities'],
): ReadonlyArray<{
  readonly entity: CompiledPackShape['scene']['s2_value_chain']['entities'][number];
  readonly worldPos: readonly [number, number, number];
}> {
  const out: Array<{
    entity: CompiledPackShape['scene']['s2_value_chain']['entities'][number];
    worldPos: readonly [number, number, number];
  }> = [];

  const up = entities.filter((e) => e.stage === 'upstream');
  const mid = entities.filter((e) => e.stage === 'midstream_core');
  const down = entities.filter((e) => e.stage === 'downstream');

  // Upstream (UP_X = -3.52)
  const UP_X = -3.52;
  if (up.length >= 4) {
    const rows = Math.ceil(up.length / 2);
    up.forEach((ent, idx) => {
      const row = Math.floor(idx / 2);
      const col = idx % 2;
      const rowFrac = rows <= 1 ? 0.5 : row / (rows - 1);
      const x = col === 0 ? UP_X - 0.74 : UP_X + 0.74;
      const z = -2.22 + rowFrac * 4.16 + (col === 1 ? 0.44 : -0.14);
      const y = row === 0 ? 1.1 : row === 1 ? 0.9 : 0.72;
      out.push({ entity: ent, worldPos: s2LocalToWorld(x, y, z) });
    });
  } else {
    up.forEach((ent, idx) => {
      const z = up.length <= 1 ? 0 : -1.18 + (idx / (up.length - 1)) * 2.46;
      out.push({ entity: ent, worldPos: s2LocalToWorld(UP_X, 0.95, z) });
    });
  }

  // Midstream Core (MID_X = 0)
  mid.forEach((ent, idx) => {
    const z = mid.length <= 1 ? 0 : -1.25 + (idx / (mid.length - 1)) * 2.5;
    out.push({ entity: ent, worldPos: s2LocalToWorld(0, 1.35, z) });
  });

  // Downstream (DOWN_X = +3.52)
  const DOWN_X = 3.52;
  down.forEach((ent, idx) => {
    const z = down.length <= 1 ? 0 : -1.85 + (idx / (down.length - 1)) * 3.7;
    out.push({ entity: ent, worldPos: s2LocalToWorld(DOWN_X, 0.95, z) });
  });

  return out;
}

/**
 * Scene-level Raycast Catch-All Wrapper (`MAJ-4`):
 * Resolves untagged sub-mesh hits on S1 / S2 / S3 / S5 to the nearest real Pack entity, zone, peer,
 * or drilldown hotspot in 3D space (respecting `userData.entityId` / `zoneId` / `peerId` when present)
 * so hovering any structural part emits rich entity-specific telemetry instead of generic boilerplate!
 */
const SceneRaycastCatchAll: React.FC<{
  readonly layer: 'S1' | 'S2' | 'S3' | 'S5';
  readonly lang: UiLang;
  readonly layerTitle: string;
  readonly layerSubtitle: string;
  readonly s1Spec?: CompiledPackShape['scene']['s1_market_space'];
  readonly s1Bindings?: Readonly<Record<string, number>>;
  readonly s1SomSummary?: string;
  readonly s2Entities?: CompiledPackShape['scene']['s2_value_chain']['entities'];
  readonly onHoverS2Entity?: (id: string | null) => void;
  readonly s3Spec?: CompiledPackShape['scene']['s3_peer_arena'];
  readonly s5Hotspots?: CompiledPackShape['scene']['s5_scaling_bridge']['drilldown_hotspots'];
  readonly s5VisualBindings?: CompiledPackShape['scene']['s5_scaling_bridge']['visual_bindings'];
  readonly s5BindingValues?: Readonly<Record<string, number>>;
  readonly allNodes?: CompiledPackShape['allNodes'];
  readonly onHoverTelemetry: (telemetry: StageHoverTelemetry | null) => void;
  readonly onDrilldown: (request: StageDrilldownRequest) => void;
  readonly shouldSuppressClick: () => boolean;
  readonly children: React.ReactNode;
}> = ({
  layer,
  lang,
  layerTitle,
  layerSubtitle,
  s1Spec,
  s1Bindings,
  s1SomSummary,
  s2Entities,
  onHoverS2Entity,
  s3Spec,
  s5Hotspots,
  s5VisualBindings,
  s5BindingValues,
  allNodes,
  onHoverTelemetry,
  onDrilldown,
  shouldSuppressClick,
  children,
}) => {
  const targetLayerMap = {
    S1: 'S2',
    S2: 'S3',
    S3: 'S4',
    S5: 'S6',
  } as const;

  const s2Anchors = useMemo(
    () => (s2Entities ? buildS2EntityWorldAnchors(s2Entities) : []),
    [s2Entities],
  );

  const resolveS2Nearest = useCallback(
    (pt: readonly [number, number, number], obj?: THREE.Object3D | null) => {
      if (!s2Entities || s2Entities.length === 0) return null;
      const tagged = findTaggedAncestorId(obj, ['entityId', 's2EntityId']);
      if (tagged) {
        const hit = s2Entities.find((ent) => ent.id === tagged);
        if (hit) return hit;
      }
      let best = s2Anchors[0] ?? null;
      let bestD2 = Number.POSITIVE_INFINITY;
      for (const a of s2Anchors) {
        const dx = pt[0] - a.worldPos[0];
        const dy = (pt[1] - a.worldPos[1]) * 0.45;
        const dz = pt[2] - a.worldPos[2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = a;
        }
      }
      return best?.entity ?? s2Entities[0] ?? null;
    },
    [s2Entities, s2Anchors],
  );

  const resolveS3Nearest = useCallback(
    (pt: readonly [number, number, number], obj?: THREE.Object3D | null) => {
      if (!s3Spec || s3Spec.peers.length === 0) return null;
      const tagged = findTaggedAncestorId(obj, ['peerId', 'entityId']);
      if (tagged) {
        const hit = s3Spec.peers.find((p) => p.id === tagged);
        if (hit) return hit;
      }
      const peers = s3Spec.peers;
      if (s3Spec.template_id === 'metric_scale_lineup_1to1_3d') {
        const xStart = -6.72;
        const spacingX = 2.42;
        let bestIdx = 0;
        let bestDx = Number.POSITIVE_INFINITY;
        for (let i = 0; i < peers.length; i++) {
          const px = xStart + i * spacingX;
          const d = Math.abs(pt[0] - px);
          if (d < bestDx) {
            bestDx = d;
            bestIdx = i;
          }
        }
        return peers[bestIdx]!;
      }
      // Store chessboard / generic horizontal lineup (inverse-rotate slight isometric yaw if present)
      const norm = Math.max(0, Math.min(1, (pt[0] + 7.2) / 14.4));
      const idx = Math.min(peers.length - 1, Math.max(0, Math.round(norm * (peers.length - 1))));
      return peers[idx]!;
    },
    [s3Spec],
  );

  const handleFallbackOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const pt: readonly [number, number, number] = [
      Number(e.point.x.toFixed(3)),
      Number(e.point.y.toFixed(3)),
      Number(e.point.z.toFixed(3)),
    ];

    if (layer === 'S1' && s1Spec) {
      const bindingsList = s1Spec.visual_bindings;
      const terrainZones = s1Spec.terrain_zones;
      const taggedZone = findTaggedAncestorId(e.object, ['zoneId', 'entityId']);

      // First resolve Pack-driven `terrain_zones` (works cleanly even when Company #3 renames all zone_ids!)
      if (terrainZones && terrainZones.length > 0) {
        let matchedZone = taggedZone
          ? terrainZones.find((z) => z.zone_id === taggedZone)
          : undefined;
        if (!matchedZone) {
          const c = Math.cos(0.58);
          const s = Math.sin(0.58);
          const localX = pt[0] * c + pt[2] * s;
          const idx =
            terrainZones.length >= 3
              ? localX < -2.1
                ? 0
                : localX > 2.1
                  ? 2
                  : 1
              : localX < 0
                ? 0
                : terrainZones.length - 1;
          matchedZone = terrainZones[Math.min(terrainZones.length - 1, Math.max(0, idx))];
        }
        if (matchedZone) {
          const activeVal = s1Bindings?.[matchedZone.stores_visual_prop] ?? 0;
          const ceilingVal = Math.max(1, s1Bindings?.[matchedZone.ceiling_visual_prop] ?? activeVal);
          const unitLbl = matchedZone.unit_label ?? '家';
          const penPct = ((activeVal / ceilingVal) * 100).toFixed(1);
          const fmtNum = (v: number) => {
            const r1 = Number(v.toFixed(1));
            return Math.abs(v) >= 200 || Number.isInteger(r1)
              ? Math.round(v).toLocaleString('en-US')
              : r1.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
          };
          onHoverTelemetry({
            id: `s1_zone_${matchedZone.zone_id}`,
            title: matchedZone.title,
            subtitle: matchedZone.subtitle,
            metricText:
              lang === 'en'
                ? `Active ${fmtNum(activeVal)} ${unitLbl} / SAM Cap ${fmtNum(ceilingVal)} ${unitLbl}`
                : `当前 ${fmtNum(activeVal)} ${unitLbl} / SAM 上限 ${fmtNum(ceilingVal)} ${unitLbl}`,
            badgeText: lang === 'en' ? `Penetration ${penPct}%` : `渗透率 ${penPct}%`,
            targetLayer: 'S2',
            drilldownHint: getSpatialDrilldownHint('S1', lang),
            worldFocusPoint: pt,
          });
          return;
        }
      }

      let chosenBinding = bindingsList[0];

      if (taggedZone) {
        const matched = bindingsList.find(
          (b) => b.visual_prop.includes(taggedZone) || b.dsl_expression.includes(taggedZone),
        );
        if (matched) chosenBinding = matched;
      } else if (s1Spec.template_id === 'city_tier_density_terrain_3d' && bindingsList.length >= 2) {
        // Inverse-rotate world hit by +0.58 rad (canceling S1 parent rotation.y = -0.58)
        const c = Math.cos(0.58);
        const s = Math.sin(0.58);
        const localX = pt[0] * c + pt[2] * s;
        const zoneIdx =
          bindingsList.length >= 3
            ? localX < -2.1
              ? 0
              : localX > 2.1
                ? 2
                : 1
            : localX < 0
              ? 0
              : 1;
        chosenBinding = bindingsList[Math.min(bindingsList.length - 1, zoneIdx)];
      } else if (bindingsList.length >= 2) {
        // Orbital globe left vs foreground hero right (or spatial X split for any generic S1 template)
        chosenBinding = pt[0] >= 1.5 ? bindingsList[1] : bindingsList[0];
      }

      const nodeMeta = chosenBinding ? allNodes?.get(chosenBinding.dsl_expression) : undefined;
      const liveVal =
        chosenBinding && s1Bindings ? s1Bindings[chosenBinding.visual_prop] : undefined;
      const unitStr = chosenBinding?.unit_display ?? '';
      const valText =
        typeof liveVal === 'number' && Number.isFinite(liveVal)
          ? `${formatFiniteNumber(liveVal, liveVal >= 100 ? 0 : 1)} ${unitStr}`.trim()
          : '';
      const metricSummary = [valText, s1SomSummary].filter(Boolean).join(' · ');
      const primaryScale =
        typeof s1Spec.template_params.primary_scale_label === 'string'
          ? s1Spec.template_params.primary_scale_label
          : layerSubtitle;

      onHoverTelemetry({
        id: taggedZone ?? (chosenBinding ? `s1_zone_${chosenBinding.visual_prop}` : 's1_market_zone'),
        title: nodeMeta?.label ?? chosenBinding?.visual_prop ?? layerTitle,
        subtitle: primaryScale,
        metricText: metricSummary || s1Spec.five_axis_boundary.product_scope,
        badgeText: s1Spec.funnel_stages[s1Spec.funnel_stages.length - 1]?.tier ?? 'S1',
        targetLayer: 'S2',
        drilldownHint: getSpatialDrilldownHint('S1', lang),
        worldFocusPoint: pt,
      });
      return;
    }

    if (layer === 'S2' && s2Entities && s2Entities.length > 0) {
      const ent = resolveS2Nearest(pt, e.object);
      if (ent) {
        onHoverS2Entity?.(ent.id);
        onHoverTelemetry({
          id: ent.id,
          title: ent.ticker_or_code ? `${ent.name} (${ent.ticker_or_code})` : ent.name,
          subtitle: `${ent.country_or_region} · ${ent.role_summary}`,
          metricText: ent.contract_or_share_detail,
          badgeText: `${ent.evidence_confidence.level.toUpperCase()} ${Math.round(
            ent.evidence_confidence.score * 100,
          )}%`,
          targetLayer: 'S3',
          drilldownHint: getSpatialDrilldownHint('S2', lang),
          worldFocusPoint: pt,
        });
        return;
      }
    }

    if (layer === 'S3' && s3Spec && s3Spec.peers.length > 0) {
      const peer = resolveS3Nearest(pt, e.object);
      if (peer) {
        const s3Labels = resolveS3ArenaLabels(s3Spec, lang);
        const capText = formatPeerCapacityValueText(peer, s3Spec, false, lang);
        const priceText = formatPeerUnitEconText(peer, lang);
        const rulerU =
          lang === 'en' && s3Spec.metric_ruler_unit === 'sqm' ? 'm²' : s3Spec.metric_ruler_unit;

        onHoverTelemetry({
          id: peer.id,
          title: `${peer.company_name} · ${peer.product_or_format_name}`,
          subtitle:
            lang === 'en'
              ? `1:1 Scale ${peer.physical_height_or_area_m}${rulerU} × ${peer.physical_width_or_diameter_m}m`
              : `1:1 比例尺 ${peer.physical_height_or_area_m}${s3Spec.metric_ruler_unit} × ${peer.physical_width_or_diameter_m}m`,
          metricText: `${s3Labels.capacityBarLabel} ${capText} · ${s3Labels.unitEconomicsBarLabel} ${priceText}`,
          badgeText: `${s3Labels.ratioShortLabel} ${Math.round(peer.reusable_or_self_owned_ratio * 100)}%`,
          targetLayer: 'S4',
          drilldownHint:
            lang === 'en'
              ? `${getSpatialDrilldownHint('S3', lang)} (Frozen Strip)`
              : `${getSpatialDrilldownHint('S3', lang)}（冻结铭牌）`,
          worldFocusPoint: pt,
        });
        return;
      }
    }

    if (layer === 'S5' && s5Hotspots && s5Hotspots.length > 0) {
      const hs = resolveNearestS5Hotspot(pt, s5Hotspots);
      if (hs) {
        const hsIdx = s5Hotspots.findIndex((x) => x.hotspot_id === hs.hotspot_id);
        const bind =
          s5VisualBindings && s5VisualBindings.length > 0
            ? s5VisualBindings[Math.max(0, hsIdx) % s5VisualBindings.length]
            : undefined;
        const bVal = bind && s5BindingValues ? s5BindingValues[bind.visual_prop] : undefined;
        const bLabel = bind ? allNodes?.get(bind.dsl_expression)?.label ?? bind.visual_prop : '';
        const liveMetric =
          bind && typeof bVal === 'number' && Number.isFinite(bVal)
            ? `${bLabel}: ${formatFiniteNumber(bVal, bVal >= 200 ? 0 : 2)} ${bind.unit_display ?? ''}`.trim()
            : lang === 'en'
              ? '450ms inverse-registered morph into exploded unit cutaway'
              : '450ms 相机反向配准切入单点爆炸剖面';

        onHoverTelemetry({
          id: hs.hotspot_id,
          title: hs.label,
          subtitle: layerSubtitle,
          metricText: liveMetric,
          badgeText: 'Blueprint Morph',
          targetLayer: 'S6',
          targetCapsuleId: hs.target_s6_capsule_id,
          drilldownHint: `${getSpatialDrilldownHint('S5', lang)} (${hs.label})`,
          worldFocusPoint: pt,
        });
        return;
      }
    }

    onHoverTelemetry({
      id: `${layer}_spatial_node`,
      title: layerTitle,
      subtitle: layerSubtitle,
      metricText: layerSubtitle,
      targetLayer: targetLayerMap[layer],
      drilldownHint: getSpatialDrilldownHint(layer, lang),
      worldFocusPoint: pt,
    });
  };

  const handleFallbackClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (shouldSuppressClick()) return;
    const pt: readonly [number, number, number] = [
      Number(e.point.x.toFixed(3)),
      Number(e.point.y.toFixed(3)),
      Number(e.point.z.toFixed(3)),
    ];
    if (layer === 'S2' && s2Entities && s2Entities.length > 0) {
      const ent = resolveS2Nearest(pt, e.object);
      onDrilldown({
        sourceLayer: 'S2',
        targetLayer: 'S3',
        worldFocusPoint: pt,
        entityId: ent?.id,
      });
      return;
    }
    if (layer === 'S3' && s3Spec && s3Spec.peers.length > 0) {
      const peer = resolveS3Nearest(pt, e.object);
      onDrilldown({
        sourceLayer: 'S3',
        targetLayer: 'S4',
        worldFocusPoint: pt,
        entityId: peer?.id,
      });
      return;
    }
    if (layer === 'S5' && s5Hotspots && s5Hotspots.length > 0) {
      const hs = resolveNearestS5Hotspot(pt, s5Hotspots);
      onDrilldown({
        sourceLayer: 'S5',
        targetLayer: 'S6',
        worldFocusPoint: pt,
        targetCapsuleId: hs?.target_s6_capsule_id,
      });
      return;
    }
    onDrilldown({
      sourceLayer: layer,
      targetLayer: targetLayerMap[layer],
      worldFocusPoint: pt,
    });
  };

  return (
    <group
      onPointerOver={handleFallbackOver}
      onPointerOut={() => {
        onHoverTelemetry(null);
        if (layer === 'S2') onHoverS2Entity?.(null);
      }}
      onClick={handleFallbackClick}
    >
      {children}
    </group>
  );
};

interface ObstacleBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

function rectIntersectionArea(
  ax0: number,
  ay0: number,
  ax1: number,
  ay1: number,
  b: ObstacleBox,
): number {
  const ox = Math.min(ax1, b.x1) - Math.max(ax0, b.x0);
  const oy = Math.min(ay1, b.y1) - Math.max(ay0, b.y0);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

const StageTelemetryOverlay: React.FC<{
  readonly telemetry: StageHoverTelemetry;
  readonly projectedUv: readonly [number, number];
  readonly hostWidthPx: number;
  readonly hostHeightPx: number;
  readonly hostRef: React.RefObject<HTMLDivElement | null>;
}> = ({ telemetry, projectedUv, hostWidthPx, hostHeightPx, hostRef }) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [measuredCardH, setMeasuredCardH] = useState<number>(116);
  const [obstacles, setObstacles] = useState<readonly ObstacleBox[]>([]);

  const reticleX = Math.max(30, Math.min(hostWidthPx - 30, projectedUv[0] * hostWidthPx));
  const reticleY = Math.max(82, Math.min(hostHeightPx - 44, projectedUv[1] * hostHeightPx));
  const cardWidth = Math.min(246, Math.max(204, Math.floor(hostWidthPx * 0.29)));

  // Collect visible overlay & KPI obstacle AABBs so telemetry card snaps into a 0px-overlap pocket (MAJ-3)
  useLayoutEffect(() => {
    const hostEl = hostRef.current;
    if (!hostEl) return;
    const hr = hostEl.getBoundingClientRect();
    if (hr.width <= 0 || hr.height <= 0) return;

    const boxes: ObstacleBox[] = [];
    const pad = 4;
    const pushNode = (node: Element) => {
      const r = node.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return;
      const x0 = r.left - hr.left - pad;
      const y0 = r.top - hr.top - pad;
      const x1 = r.right - hr.left + pad;
      const y1 = r.bottom - hr.top + pad;
      if (x1 > 0 && x0 < hr.width && y1 > 0 && y0 < hr.height) {
        boxes.push({ x0, y0, x1, y1 });
      }
    };

    hostEl
      .querySelectorAll(
        '[data-overlay-interactive="true"], .leader-callout-card, [data-testid^="s5-drilldown-"], [data-testid^="mixue-s1-plaque-"], [data-testid^="compute-s1-plaque-"], [data-testid^="mixue-s3-plaque-"], [data-testid^="compute-s3-plaque-"], [data-testid^="s3-pad-card-"], [data-testid="s3-loupe-dossier-card"]',
      )
      .forEach(pushNode);

    // Also avoid ALL portal-rendered 3D scale legends, loupe headers, and plaques (Mixue & SpaceX & Alibaba & Company #3!)
    hostEl
      .querySelectorAll(
        '[data-scene3d-portal-root="true"] div, [data-testid="s3-rocket-dom-overlay"] div, [data-testid="mixue-s3-dom-plaques"] div, [data-testid="compute-s3-dom-plaques"] div, [data-testid="mixue-s1-dom-plaques"] div, [data-testid="compute-s1-dom-plaques"] div',
      )
      .forEach((node) => {
        if (
          node.closest('[data-testid="hover-telemetry-card"]') ||
          node.closest('[data-testid="hover-aiming-reticle"]')
        ) {
          return;
        }
        const r = node.getBoundingClientRect();
        // Skip full-stage wrapper containers; keep concrete legend/plaque/callout boxes with text
        if (r.width > hr.width * 0.88 && r.height > hr.height * 0.6) return;
        if (r.width < 12 || r.height < 10) return;
        if ((node.textContent || '').trim().length === 0) return;
        pushNode(node);
      });

    const scrollEl = hostEl.closest('[data-testid="center-stage-scroll"]');
    scrollEl?.querySelectorAll('.hero-kpi-buoy').forEach(pushNode);

    setObstacles(boxes);

    if (cardRef.current) {
      const h = Math.ceil(cardRef.current.getBoundingClientRect().height);
      if (h > 40 && Math.abs(h - measuredCardH) > 2) {
        setMeasuredCardH(h);
      }
    }
  }, [hostRef, telemetry.id, telemetry.title, hostWidthPx, hostHeightPx, projectedUv, measuredCardH]);

  const placement = useMemo(() => {
    const cardH = Math.min(180, Math.max(88, measuredCardH));
    const margin = 10;
    const minX = margin;
    const maxX = Math.max(margin, hostWidthPx - cardWidth - margin);
    const minY = 74;
    const maxY = Math.max(minY, hostHeightPx - cardH - margin);

    const clampX = (x: number) => Math.max(minX, Math.min(maxX, Math.round(x)));
    const clampY = (y: number) => Math.max(minY, Math.min(maxY, Math.round(y)));

    const candidates: Array<{ x: number; y: number }> = [
      // Immediate reticle neighborhoods
      { x: clampX(reticleX + 24), y: clampY(reticleY - cardH * 0.42) },
      { x: clampX(reticleX - 24 - cardWidth), y: clampY(reticleY - cardH * 0.42) },
      { x: clampX(reticleX - cardWidth * 0.5), y: clampY(reticleY + 26) },
      { x: clampX(reticleX - cardWidth * 0.5), y: clampY(reticleY - 26 - cardH) },
      { x: clampX(reticleX + 22), y: clampY(reticleY + 22) },
      { x: clampX(reticleX - 22 - cardWidth), y: clampY(reticleY + 22) },
      { x: clampX(reticleX + 22), y: clampY(reticleY - 22 - cardH) },
      { x: clampX(reticleX - 22 - cardWidth), y: clampY(reticleY - 22 - cardH) },
      // Clean corridor pockets (center-bottom, center-top, center-mid)
      { x: clampX((hostWidthPx - cardWidth) * 0.5), y: clampY(maxY) },
      { x: clampX((hostWidthPx - cardWidth) * 0.5), y: clampY(minY + 12) },
      { x: clampX((hostWidthPx - cardWidth) * 0.5), y: clampY((hostHeightPx - cardH) * 0.55) },
    ];

    // Coarse 6x5 interior grid scan to guarantee finding any 0px-overlap pocket
    for (let gy = 0; gy < 5; gy++) {
      const y = clampY(minY + ((maxY - minY) * gy) / 4);
      for (let gx = 0; gx < 6; gx++) {
        const x = clampX(minX + ((maxX - minX) * gx) / 5);
        candidates.push({ x, y });
      }
    }

    const reticleBox: ObstacleBox = {
      x0: reticleX - 20,
      y0: reticleY - 20,
      x1: reticleX + 20,
      y1: reticleY + 20,
    };

    let best = candidates[0]!;
    let bestScore = Number.POSITIVE_INFINITY;

    for (const c of candidates) {
      let obsOverlap = 0;
      for (const ob of obstacles) {
        obsOverlap += rectIntersectionArea(c.x, c.y, c.x + cardWidth, c.y + cardH, ob);
      }
      const retOverlap = rectIntersectionArea(c.x, c.y, c.x + cardWidth, c.y + cardH, reticleBox);
      const cx = c.x + cardWidth * 0.5;
      const cy = c.y + cardH * 0.5;
      const dist = Math.hypot(cx - reticleX, cy - reticleY);
      const score = obsOverlap * 10000 + retOverlap * 250 + dist;
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }

    // Nearest point on card perimeter to reticle for clean 1px dashed connector
    const lineEndX = Math.max(best.x, Math.min(best.x + cardWidth, reticleX));
    const lineEndY = Math.max(best.y, Math.min(best.y + cardH, reticleY));
    const dx = lineEndX - reticleX;
    const dy = lineEndY - reticleY;
    const dLen = Math.hypot(dx, dy) || 1;
    const lineStartX = reticleX + (dx / dLen) * 17;
    const lineStartY = reticleY + (dy / dLen) * 17;

    return {
      cardLeft: best.x,
      cardTop: best.y,
      lineStartX,
      lineStartY,
      lineEndX,
      lineEndY,
    };
  }, [obstacles, measuredCardH, hostWidthPx, hostHeightPx, cardWidth, reticleX, reticleY]);

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 18,
      }}
    >
      {/* 1px Crisp Connector Line between Reticle & Telemetry Card */}
      <svg
        width={hostWidthPx}
        height={hostHeightPx}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      >
        <line
          x1={placement.lineStartX}
          y1={placement.lineStartY}
          x2={placement.lineEndX}
          y2={placement.lineEndY}
          stroke="var(--prussian)"
          strokeWidth={1}
          strokeDasharray="3 2"
        />
      </svg>

      {/* 4-Corner Industrial Aiming Reticle */}
      <div
        data-testid="hover-aiming-reticle"
        style={{
          position: 'absolute',
          left: reticleX,
          top: reticleY,
          width: 34,
          height: 34,
          transform: 'translate(-50%, -50%)',
        }}
      >
        <svg width={34} height={34} viewBox="0 0 34 34" style={{ display: 'block' }}>
          <path
            d="M 1 9 L 1 1 L 9 1 M 25 1 L 33 1 L 33 9 M 33 25 L 33 33 L 25 33 M 9 33 L 1 33 L 1 25"
            fill="none"
            stroke="var(--prussian)"
            strokeWidth={1.6}
          />
          <line x1={13} y1={17} x2={21} y2={17} stroke="var(--prussian)" strokeWidth={1.1} />
          <line x1={17} y1={13} x2={17} y2={21} stroke="var(--prussian)" strokeWidth={1.1} />
        </svg>
      </div>

      {/* Floating Parameter Telemetry Card (Zero Truncation & Zero Card Overlap!) */}
      <div
        ref={cardRef}
        data-testid="hover-telemetry-card"
        data-hovered-entity-id={telemetry.id}
        style={{
          position: 'absolute',
          left: placement.cardLeft,
          top: placement.cardTop,
          width: cardWidth,
          boxSizing: 'border-box',
          padding: '7px 10px',
          backgroundColor: 'color-mix(in srgb, var(--surface) 96%, transparent)',
          backdropFilter: 'blur(6px)',
          border: '1px solid var(--prussian)',
          borderRadius: 'var(--radius-control)',
          boxShadow: 'var(--shadow-float)',
          display: 'flex',
          flexDirection: 'column',
          gap: 3,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 6,
          }}
        >
          <span
            style={{
              fontSize: 11.5,
              fontWeight: 700,
              color: 'var(--ink)',
              lineHeight: 1.28,
              whiteSpace: 'normal',
              overflowWrap: 'anywhere',
            }}
          >
            {telemetry.title}
          </span>
          {telemetry.badgeText && (
            <span
              className="tabular-nums-mono"
              style={{
                padding: '1px 5px',
                borderRadius: 3,
                backgroundColor: 'var(--prussian-soft)',
                color: 'var(--prussian)',
                fontSize: 10,
                fontWeight: 700,
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              {telemetry.badgeText}
            </span>
          )}
        </div>

        {telemetry.subtitle && (
          <div
            style={{
              fontSize: 10.5,
              color: 'var(--ink-secondary)',
              lineHeight: 1.26,
              whiteSpace: 'normal',
              overflowWrap: 'anywhere',
            }}
          >
            {telemetry.subtitle}
          </div>
        )}

        <div
          className="tabular-nums-mono"
          style={{
            fontSize: 11,
            fontWeight: 700,
            color: 'var(--ink)',
            lineHeight: 1.32,
          }}
        >
          {telemetry.metricText}
        </div>

        <div
          data-testid="hover-telemetry-drilldown-hint"
          style={{
            marginTop: 2,
            paddingTop: 4,
            borderTop: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 10.5,
            fontWeight: 700,
            color: 'var(--prussian)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Crosshair size={11} strokeWidth={1.6} />
            <span>{telemetry.drilldownHint}</span>
          </span>
          <ArrowUpRight size={12} strokeWidth={1.6} />
        </div>
      </div>
    </div>
  );
};

const StageCameraRig: React.FC<{
  readonly activeLayer: string;
  readonly pinchZoomFactor: number;
  readonly turntableAngles: { readonly azimuthRad: number; readonly elevationRad: number };
  readonly morphState: ReturnType<typeof useWorkbenchStore.getState>['morphState'];
  readonly opticalDrillState: ReturnType<typeof useWorkbenchStore.getState>['opticalDrillState'];
  readonly focusWorldPoint: readonly [number, number, number] | null;
  readonly hoverKey: string | null;
  readonly onProjectedFocusUv: (uv: readonly [number, number]) => void;
  readonly onFrameTimeMs: (ms: number) => void;
}> = ({
  activeLayer,
  pinchZoomFactor,
  turntableAngles,
  morphState,
  opticalDrillState,
  focusWorldPoint,
  hoverKey,
  onProjectedFocusUv,
  onFrameTimeMs,
}) => {
  const camRef = useRef<THREE.OrthographicCamera | null>(null);
  const invalidate = useThree((s) => s.invalidate);
  const size = useThree((s) => s.size);
  const frameCounterRef = useRef<number>(0);

  const currentAnglesRef = useRef<{ azimuthRad: number; elevationRad: number }>({
    azimuthRad: 0,
    elevationRad: 0,
  });
  const currentLookTargetRef = useRef<THREE.Vector3>(new THREE.Vector3(0, 0.4, 0));
  const lastUvRef = useRef<readonly [number, number]>([0.5, 0.5]);

  const morphStartRef = useRef<{
    startedAtMs: number;
    pos: THREE.Vector3;
    up: THREE.Vector3;
    target: THREE.Vector3;
    zoom: number;
  } | null>(null);

  const opticalStartRef = useRef<{
    startedAtMs: number;
    pos: readonly [number, number, number];
    target: readonly [number, number, number];
    zoom: number;
  } | null>(null);

  const defaultLayerCam = useMemo(() => {
    if (activeLayer === 'S1') {
      return { pos: [0, 4.8, 14.5] as const, target: [0, 0.2, 0] as const, zoom: 42 };
    }
    if (activeLayer === 'S2') {
      // Viewport-responsive S2 framing (MAJ-3): keeps the 3D campus centered inside the corridor
      // between left/right LeaderLineOverlay columns and cleanly below top-docked cards at 1280/1440/1920!
      const w = Math.max(480, size.width);
      const sideCardW = Math.min(232, Math.max(164, Math.floor(w * 0.235)));
      const corridorW = Math.max(280, w - 2 * (sideCardW + 18));
      const s2Zoom = Number(Math.min(43, Math.max(25.5, (corridorW * 0.95) / 12.2)).toFixed(2));
      return { pos: [0, 8.15, 15.0] as const, target: [0, 1.05, 0] as const, zoom: s2Zoom };
    }
    if (activeLayer === 'S3') {
      return { pos: [0, 1.2, 18.0] as const, target: [0, 0.5, 0] as const, zoom: 34 };
    }
    return { pos: [0, 7.2, 14.8] as const, target: [0, 0.4, 0] as const, zoom: 42 };
  }, [activeLayer, size.width]);

  const projectFocusNow = useCallback(
    (cam: THREE.OrthographicCamera) => {
      if (!focusWorldPoint) return;
      const tmp = new THREE.Vector3(
        focusWorldPoint[0],
        focusWorldPoint[1],
        focusWorldPoint[2],
      ).project(cam);
      const u = (tmp.x + 1) * 0.5;
      const v = (1 - tmp.y) * 0.5;
      if (
        Math.abs(u - lastUvRef.current[0]) > 0.0015 ||
        Math.abs(v - lastUvRef.current[1]) > 0.0015
      ) {
        lastUvRef.current = [u, v];
        onProjectedFocusUv([u, v]);
      }
    },
    [focusWorldPoint, onProjectedFocusUv],
  );

  // Snap cleanly on layer switch; trigger demand re-render on hover/pinch/turntable updates
  useEffect(() => {
    currentAnglesRef.current = { azimuthRad: 0, elevationRad: 0 };
  }, [activeLayer]);

  useEffect(() => {
    const cam = camRef.current;
    if (!cam || morphState.active || opticalDrillState.active) return;

    const orbitedPos = computeTurntableCameraPosition(
      defaultLayerCam.pos,
      defaultLayerCam.target,
      turntableAngles.azimuthRad,
      turntableAngles.elevationRad,
    );
    cam.position.set(orbitedPos[0], orbitedPos[1], orbitedPos[2]);
    cam.up.set(0, 1, 0);
    cam.lookAt(defaultLayerCam.target[0], defaultLayerCam.target[1], defaultLayerCam.target[2]);
    currentLookTargetRef.current.set(
      defaultLayerCam.target[0],
      defaultLayerCam.target[1],
      defaultLayerCam.target[2],
    );
    cam.zoom = defaultLayerCam.zoom * pinchZoomFactor;
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();
    projectFocusNow(cam);
    invalidate();
  }, [
    defaultLayerCam,
    pinchZoomFactor,
    turntableAngles,
    morphState.active,
    opticalDrillState.active,
    hoverKey,
    focusWorldPoint,
    size.width,
    size.height,
    projectFocusNow,
    invalidate,
  ]);

  useFrame((_, delta) => {
    frameCounterRef.current++;
    if (frameCounterRef.current % 24 === 0) {
      onFrameTimeMs(Number(Math.min(33, delta * 1000).toFixed(2)));
    }

    const cam = camRef.current;
    if (!cam) return;

    // 1. S5 -> S6: 0–220ms Inverse-Solved Match-Cut Orthographic Camera Glide + Exact Lock during 220–340ms blueprint_grid
    if (morphState.active && morphState.targetPose) {
      opticalStartRef.current = null;
      const pose = morphState.targetPose;

      if (morphState.phase === 'blueprint_grid') {
        cam.position.set(pose.position[0], pose.position[1], pose.position[2]);
        cam.up.set(pose.up[0], pose.up[1], pose.up[2]);
        cam.lookAt(pose.target[0], pose.target[1], pose.target[2]);
        cam.zoom = pose.appZoom;
        cam.updateProjectionMatrix();
        return;
      }

      if (morphState.phase === 'camera_align') {
        if (!morphStartRef.current || morphStartRef.current.startedAtMs !== morphState.startedAtMs) {
          morphStartRef.current = {
            startedAtMs: morphState.startedAtMs,
            pos: cam.position.clone(),
            up: cam.up.clone(),
            target: currentLookTargetRef.current.clone(),
            zoom: cam.zoom,
          };
        }
        const start = morphStartRef.current;
        const elapsed = performance.now() - morphState.startedAtMs;
        const t = Math.min(1, Math.max(0, elapsed / BLUEPRINT_MORPH_TIMELINE.cameraAlignEndMs));
        const ease = 1 - Math.pow(1 - t, 3);

        cam.position.lerpVectors(
          start.pos,
          new THREE.Vector3(pose.position[0], pose.position[1], pose.position[2]),
          ease,
        );
        cam.up
          .lerpVectors(start.up, new THREE.Vector3(pose.up[0], pose.up[1], pose.up[2]), ease)
          .normalize();
        const lookTarget = new THREE.Vector3().lerpVectors(
          start.target,
          new THREE.Vector3(pose.target[0], pose.target[1], pose.target[2]),
          ease,
        );
        cam.lookAt(lookTarget);
        cam.zoom = start.zoom + (pose.appZoom - start.zoom) * ease;
        cam.updateProjectionMatrix();
        return;
      }
    } else {
      morphStartRef.current = null;
    }

    // 2. S1->S2 / S2->S3 / S3->S4: ~380ms Optical Camera Zoom-In / Push-In Transition
    if (opticalDrillState.active) {
      if (
        !opticalStartRef.current ||
        opticalStartRef.current.startedAtMs !== opticalDrillState.startedAtMs
      ) {
        opticalStartRef.current = {
          startedAtMs: opticalDrillState.startedAtMs,
          pos: [cam.position.x, cam.position.y, cam.position.z],
          target: [
            currentLookTargetRef.current.x,
            currentLookTargetRef.current.y,
            currentLookTargetRef.current.z,
          ],
          zoom: cam.zoom,
        };
      }
      const start = opticalStartRef.current;
      const elapsed = performance.now() - opticalDrillState.startedAtMs;
      const t = Math.min(1, Math.max(0, elapsed / Math.max(1, opticalDrillState.durationMs)));
      const focusPt = opticalDrillState.worldFocusPoint ?? defaultLayerCam.target;

      const pushed = interpolateOpticalPushIn(
        start.pos,
        start.target,
        start.zoom,
        focusPt,
        t,
        1.68,
      );
      cam.position.set(pushed.position[0], pushed.position[1], pushed.position[2]);
      cam.up.set(0, 1, 0);
      cam.lookAt(pushed.target[0], pushed.target[1], pushed.target[2]);
      currentLookTargetRef.current.set(pushed.target[0], pushed.target[1], pushed.target[2]);
      cam.zoom = pushed.zoom;
      cam.updateMatrixWorld(true);
      cam.updateProjectionMatrix();
      projectFocusNow(cam);
      return;
    } else {
      opticalStartRef.current = null;
    }

    // 3. Smooth damped Turntable Inspection Rig
    const damp = 1 - Math.exp(-Math.min(0.06, delta) * 20);
    const curAz = currentAnglesRef.current.azimuthRad;
    const curEl = currentAnglesRef.current.elevationRad;
    const nextAz =
      Math.abs(turntableAngles.azimuthRad - curAz) < 1e-4
        ? turntableAngles.azimuthRad
        : curAz + (turntableAngles.azimuthRad - curAz) * damp;
    const nextEl =
      Math.abs(turntableAngles.elevationRad - curEl) < 1e-4
        ? turntableAngles.elevationRad
        : curEl + (turntableAngles.elevationRad - curEl) * damp;

    if (nextAz !== curAz || nextEl !== curEl) {
      currentAnglesRef.current = { azimuthRad: nextAz, elevationRad: nextEl };
      const orbited = computeTurntableCameraPosition(
        defaultLayerCam.pos,
        defaultLayerCam.target,
        nextAz,
        nextEl,
      );
      cam.position.set(orbited[0], orbited[1], orbited[2]);
      cam.up.set(0, 1, 0);
      cam.lookAt(defaultLayerCam.target[0], defaultLayerCam.target[1], defaultLayerCam.target[2]);
      currentLookTargetRef.current.set(
        defaultLayerCam.target[0],
        defaultLayerCam.target[1],
        defaultLayerCam.target[2],
      );
      cam.zoom = defaultLayerCam.zoom * pinchZoomFactor;
      cam.updateMatrixWorld(true);
      cam.updateProjectionMatrix();
    }

    projectFocusNow(cam);
  });

  return (
    <OrthographicCamera
      ref={camRef}
      makeDefault
      position={[defaultLayerCam.pos[0], defaultLayerCam.pos[1], defaultLayerCam.pos[2]]}
      zoom={defaultLayerCam.zoom * pinchZoomFactor}
      near={-80}
      far={160}
    />
  );
};
