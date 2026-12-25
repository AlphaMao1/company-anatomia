import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { OrthographicCamera, PerformanceMonitor } from '@react-three/drei';
import { ArrowLeft, ArrowUpRight, Compass, Crosshair, RotateCcw } from 'lucide-react';
import { useWorkbenchStore } from '../store/useWorkbenchStore.js';
import { THEME_PALETTES } from '../lib/colorTokens.js';
import { evaluateSceneDslExpression } from '../lib/sceneDslEvaluator.js';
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
  interpolateOpticalPushIn,
  isPointerTravelDrag,
  isTurntableRotated,
  resolveNearestS5Hotspot,
  SPATIAL_DRILLDOWN_HINT_BY_LAYER,
  StageDrilldownRequest,
  StageHoverTelemetry,
} from './interactionContract.js';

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

export function captureS3NameplateBitmap(): string | null {
  if (!sharedCanvasElementRef) return null;
  try {
    return sharedCanvasElementRef.toDataURL('image/png');
  } catch {
    return null;
  }
}

export const PersistentCanvasHost: React.FC = () => {
  const companySlug = useWorkbenchStore((s) => s.companySlug);
  const activeLayer = useWorkbenchStore((s) => s.activeLayer);
  const activePeriodId = useWorkbenchStore((s) => s.activePeriodId);
  const theme = useWorkbenchStore((s) => s.theme);
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const evaluation = useWorkbenchStore((s) => s.evaluation);
  const isDraggingSlider = useWorkbenchStore((s) => s.isDraggingSlider);
  const morphState = useWorkbenchStore((s) => s.morphState);
  const opticalDrillState = useWorkbenchStore((s) => s.opticalDrillState);
  const triggerOpticalDrilldown = useWorkbenchStore((s) => s.triggerOpticalDrilldown);
  const triggerBlueprintMorphToS6 = useWorkbenchStore((s) => s.triggerBlueprintMorphToS6);
  const escapeBack = useWorkbenchStore((s) => s.escapeBack);
  const setCanvasLayout = useWorkbenchStore((s) => s.setCanvasLayout);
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
    setHoverTelemetry(null);
    setHoveredEntityId(null);
    setHoveredHotspotId(null);
  }, [activeLayer, companySlug]);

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

  const allowWideGlobeOrbit =
    activeLayer === 'S1' &&
    compiledPack.pack.scene.s1_market_space.template_id === 'orbital_globe_shells_3d';

  // Drag-to-orbit pointer handler on 3D stage (without setPointerCapture so <canvas> click raycast stays 100% native!)
  const handleHostPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!is3DLayer || morphState.active || opticalDrillState.active) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const targetEl = e.target as HTMLElement | null;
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
    [is3DLayer, morphState.active, opticalDrillState.active, allowWideGlobeOrbit, pulseTurntableSettle],
  );

  const shouldSuppressClick = useCallback((): boolean => {
    return (
      isPointerTravelDrag(lastPointerTravelPxRef.current) ||
      morphState.active ||
      opticalDrillState.active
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
        captureS3Bitmap: captureS3NameplateBitmap,
      });
    },
    [
      shouldSuppressClick,
      compiledPack,
      handleTriggerDrilldown,
      triggerOpticalDrilldown,
      prefersReducedMotion,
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
        drilldownHint: SPATIAL_DRILLDOWN_HINT_BY_LAYER.S2,
        worldFocusPoint: s2LocalToWorld(xCoord, yBase, zCoord),
      });
    },
    [compiledPack],
  );

  const handleS2LeaderClick = useCallback(
    (entityId: string) => {
      const s2 = compiledPack.pack.scene.s2_value_chain;
      const ent = s2.entities.find((e) => e.id === entityId);
      const xCoord =
        ent?.stage === 'upstream' ? -5.4 : ent?.stage === 'midstream_core' ? 0 : 5.4;
      triggerOpticalDrilldown('S3', {
        reducedMotion: prefersReducedMotion,
        worldFocusPoint: s2LocalToWorld(xCoord, 1.1, 0),
        entityId,
      });
    },
    [compiledPack, triggerOpticalDrilldown, prefersReducedMotion],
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
        captureS3Bitmap: captureS3NameplateBitmap,
      });
    },
    [shouldSuppressClick, compiledPack, triggerOpticalDrilldown, prefersReducedMotion],
  );

  const turntableRotated = isTurntableRotated(
    turntableAngles.azimuthRad,
    turntableAngles.elevationRad,
    pinchZoomFactor,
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
          WebGL 图形上下文已安全挂起，正在自动恢复正交制图画布…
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

        {/* Scene Switcher + Raycast Catch-All Contract (plug-and-play for any multi-part 3D upgrade!) */}
        {activeLayer === 'S1' && (
          <SceneRaycastCatchAll
            layer="S1"
            layerTitle={compiledPack.pack.meta.layer_titles.S1}
            layerSubtitle={compiledPack.pack.meta.layer_subtitles.S1}
            onHoverTelemetry={setHoverTelemetry}
            onDrilldown={handleStageDrilldown}
            shouldSuppressClick={shouldSuppressClick}
          >
            <S1MarketSpace3D
              spec={compiledPack.pack.scene.s1_market_space}
              bindings={visualBindings}
              palette={palette}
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
            layerTitle={compiledPack.pack.meta.layer_titles.S2}
            layerSubtitle={compiledPack.pack.meta.layer_subtitles.S2}
            onHoverTelemetry={setHoverTelemetry}
            onDrilldown={handleStageDrilldown}
            shouldSuppressClick={shouldSuppressClick}
          >
            <S2ValueChain3D
              spec={compiledPack.pack.scene.s2_value_chain}
              bindings={visualBindings}
              palette={palette}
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
            layerTitle={compiledPack.pack.meta.layer_titles.S3}
            layerSubtitle={compiledPack.pack.meta.layer_subtitles.S3}
            s3Peers={compiledPack.pack.scene.s3_peer_arena.peers}
            s3RulerUnit={compiledPack.pack.scene.s3_peer_arena.metric_ruler_unit}
            onHoverTelemetry={setHoverTelemetry}
            onDrilldown={handleStageDrilldown}
            shouldSuppressClick={shouldSuppressClick}
          >
            <S3PeerArena3D
              spec={compiledPack.pack.scene.s3_peer_arena}
              palette={palette}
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
            layerTitle={compiledPack.pack.meta.layer_titles.S5}
            layerSubtitle={compiledPack.pack.meta.layer_subtitles.S5}
            s5Hotspots={compiledPack.pack.scene.s5_scaling_bridge.drilldown_hotspots}
            onHoverTelemetry={setHoverTelemetry}
            onDrilldown={handleStageDrilldown}
            shouldSuppressClick={shouldSuppressClick}
          >
            <S5ScalingPool3D
              spec={compiledPack.pack.scene.s5_scaling_bridge}
              bindings={visualBindings}
              palette={palette}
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

      {/* S5 Interactive Drilldown Aiming Reticles (瞄准框 -> 450ms Blueprint Morph into S6, collision-resolved) */}
      {activeLayer === 'S5' && !morphState.active && (
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 11 }}>
          {(() => {
            const placedPills: Array<{ x: number; y: number }> = [];
            return s5Hotspots.map((hs, hsIdx) => {
              const x = Math.max(48, Math.min(hostSize.w - 220, hs.uv[0] * hostSize.w));
              let y = Math.max(84, Math.min(hostSize.h - 56, hs.uv[1] * hostSize.h));
              for (const prev of placedPills) {
                if (Math.abs(x - prev.x) < 225 && Math.abs(y - prev.y) < 32) {
                  y = Math.min(hostSize.h - 52, prev.y + 34);
                }
              }
              placedPills.push({ x, y });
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
                      subtitle: '单点爆炸剖面配准热区',
                      metricText: '反向配准误差 < 0.5px · 0ms 预缓存切入',
                      badgeText: '450ms Blueprint Morph',
                      targetLayer: 'S6',
                      targetCapsuleId: hs.targetCapsuleId,
                      drilldownHint: `${SPATIAL_DRILLDOWN_HINT_BY_LAYER.S5} (${hs.label})`,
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
            });
          })()}
        </div>
      )}

      {/* Hover 4-Corner Industrial Aiming Reticle + Floating Parameter Telemetry Card */}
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
          />
        )}

      {/* Bottom Spatial Drafting Bar: Compact Left Esc Step-Back + Right Drag/Click Hint & "视角复位" Pill (zero overlap with S3 launch pad cards!) */}
      {is3DLayer && !morphState.active && (
        <div
          style={{
            position: 'absolute',
            left: 12,
            right: 12,
            bottom: 8,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            pointerEvents: 'none',
            zIndex: 16,
          }}
        >
          <div>
            {activeLayer !== 'S1' && (
              <button
                type="button"
                data-testid="hero-esc-back-btn"
                className="cmd-btn"
                onClick={escapeBack}
                style={{
                  pointerEvents: 'auto',
                  height: 24,
                  padding: '0 8px',
                  fontSize: 11,
                  backgroundColor: 'color-mix(in srgb, var(--surface) 94%, transparent)',
                  backdropFilter: 'blur(4px)',
                }}
                title="按 Esc 逐级退回上一空间尺度层"
              >
                <ArrowLeft size={11.5} strokeWidth={1.6} />
                <span>Esc 返回</span>
              </button>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {turntableRotated ? (
              <button
                type="button"
                data-testid="turntable-reset-btn"
                className="cmd-btn active"
                onClick={handleResetTurntable}
                style={{
                  pointerEvents: 'auto',
                  height: 24,
                  padding: '0 9px',
                  fontSize: 11,
                  boxShadow: 'var(--shadow-float)',
                }}
                title="复位正交工程轴测标准视角"
              >
                <RotateCcw size={11.5} strokeWidth={1.6} />
                <span>视角复位</span>
                <span className="tabular-nums-mono" style={{ fontSize: 10, opacity: 0.92 }}>
                  {Math.round((turntableAngles.azimuthRad * 180) / Math.PI)}°
                </span>
              </button>
            ) : (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  height: 24,
                  padding: '0 8px',
                  fontSize: 10.5,
                  fontWeight: 500,
                  color: 'var(--ink-secondary)',
                  backgroundColor: 'color-mix(in srgb, var(--surface) 88%, transparent)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-control)',
                }}
              >
                <Compass size={11} strokeWidth={1.5} style={{ color: 'var(--prussian)' }} />
                <span>拖拽旋转 · 点击钻取</span>
              </div>
            )}
          </div>
        </div>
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

/**
 * Scene-level Raycast Catch-All Wrapper:
 * Guarantees that ANY 3D mesh added by future Pack templates or upgraded multi-part 3D assemblies
 * automatically participates in hover reticle telemetry and click-to-drilldown even if individual
 * sub-parts omit explicit pointer handlers!
 */
const SceneRaycastCatchAll: React.FC<{
  readonly layer: 'S1' | 'S2' | 'S3' | 'S5';
  readonly layerTitle: string;
  readonly layerSubtitle: string;
  readonly s3Peers?: ReadonlyArray<{
    readonly id: string;
    readonly company_name: string;
    readonly product_or_format_name: string;
    readonly physical_height_or_area_m: number;
    readonly physical_width_or_diameter_m: number;
    readonly reusable_or_self_owned_ratio: number;
  }>;
  readonly s3RulerUnit?: string;
  readonly s5Hotspots?: ReadonlyArray<{
    readonly hotspot_id: string;
    readonly target_s6_capsule_id: string;
    readonly anchor_part_id: string;
    readonly label: string;
  }>;
  readonly onHoverTelemetry: (telemetry: StageHoverTelemetry | null) => void;
  readonly onDrilldown: (request: StageDrilldownRequest) => void;
  readonly shouldSuppressClick: () => boolean;
  readonly children: React.ReactNode;
}> = ({
  layer,
  layerTitle,
  layerSubtitle,
  s3Peers,
  s3RulerUnit = 'm',
  s5Hotspots,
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

  const handleFallbackOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const pt: readonly [number, number, number] = [
      Number(e.point.x.toFixed(3)),
      Number(e.point.y.toFixed(3)),
      Number(e.point.z.toFixed(3)),
    ];
    if (layer === 'S3' && s3Peers && s3Peers.length > 0) {
      const norm = Math.max(0, Math.min(1, (pt[0] + 8.0) / 16.0));
      const idx = Math.min(s3Peers.length - 1, Math.max(0, Math.round(norm * (s3Peers.length - 1))));
      const peer = s3Peers[idx]!;
      onHoverTelemetry({
        id: peer.id,
        title: `${peer.company_name} · ${peer.product_or_format_name}`,
        subtitle: `1:1 比例尺 ${peer.physical_height_or_area_m}${s3RulerUnit} × ${peer.physical_width_or_diameter_m}m`,
        metricText: layerSubtitle,
        badgeText: `${Math.round(peer.reusable_or_self_owned_ratio * 100)}%`,
        targetLayer: 'S4',
        drilldownHint: `${SPATIAL_DRILLDOWN_HINT_BY_LAYER.S3}（冻结铭牌）`,
        worldFocusPoint: pt,
      });
      return;
    }
    if (layer === 'S5' && s5Hotspots && s5Hotspots.length > 0) {
      const hs = resolveNearestS5Hotspot(pt, s5Hotspots);
      if (hs) {
        onHoverTelemetry({
          id: hs.hotspot_id,
          title: hs.label,
          subtitle: layerSubtitle,
          metricText: '450ms 相机反向配准切入单点爆炸剖面',
          badgeText: 'Blueprint Morph',
          targetLayer: 'S6',
          targetCapsuleId: hs.target_s6_capsule_id,
          drilldownHint: `${SPATIAL_DRILLDOWN_HINT_BY_LAYER.S5} (${hs.label})`,
          worldFocusPoint: pt,
        });
        return;
      }
    }
    onHoverTelemetry({
      id: `${layer}_assembly_focus`,
      title: layerTitle,
      subtitle: layerSubtitle,
      metricText: '正交轴测空间组件检视就绪',
      targetLayer: targetLayerMap[layer],
      drilldownHint: SPATIAL_DRILLDOWN_HINT_BY_LAYER[layer],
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
      onPointerOut={() => onHoverTelemetry(null)}
      onClick={handleFallbackClick}
    >
      {children}
    </group>
  );
};

const StageTelemetryOverlay: React.FC<{
  readonly telemetry: StageHoverTelemetry;
  readonly projectedUv: readonly [number, number];
  readonly hostWidthPx: number;
  readonly hostHeightPx: number;
}> = ({ telemetry, projectedUv, hostWidthPx, hostHeightPx }) => {
  const reticleX = Math.max(30, Math.min(hostWidthPx - 30, projectedUv[0] * hostWidthPx));
  const reticleY = Math.max(88, Math.min(hostHeightPx - 48, projectedUv[1] * hostHeightPx));

  const cardWidth = 258;
  const placeOnLeft = reticleX + 26 + cardWidth > hostWidthPx - 14;
  const cardLeft = placeOnLeft
    ? Math.max(14, reticleX - 24 - cardWidth)
    : Math.min(hostWidthPx - cardWidth - 14, reticleX + 24);
  const cardTop = Math.max(86, Math.min(hostHeightPx - 142, reticleY - 46));
  const lineEndX = placeOnLeft ? cardLeft + cardWidth : cardLeft;
  const lineEndY = cardTop + 34;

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
          x1={placeOnLeft ? reticleX - 17 : reticleX + 17}
          y1={reticleY}
          x2={lineEndX}
          y2={lineEndY}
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

      {/* Floating Parameter Telemetry Card */}
      <div
        data-testid="hover-telemetry-card"
        data-hovered-entity-id={telemetry.id}
        style={{
          position: 'absolute',
          left: cardLeft,
          top: cardTop,
          width: cardWidth,
          padding: '8px 11px',
          backgroundColor: 'color-mix(in srgb, var(--surface) 95%, transparent)',
          backdropFilter: 'blur(6px)',
          border: '1px solid var(--prussian)',
          borderRadius: 'var(--radius-control)',
          boxShadow: 'var(--shadow-float)',
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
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
              fontSize: 12,
              fontWeight: 700,
              color: 'var(--ink)',
              lineHeight: 1.3,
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
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {telemetry.subtitle}
          </div>
        )}

        <div
          className="tabular-nums-mono"
          style={{
            fontSize: 11.5,
            fontWeight: 700,
            color: 'var(--ink)',
            lineHeight: 1.35,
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
            fontSize: 11,
            fontWeight: 700,
            color: 'var(--prussian)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Crosshair size={11.5} strokeWidth={1.6} />
            <span>{telemetry.drilldownHint}</span>
          </span>
          <ArrowUpRight size={12.5} strokeWidth={1.6} />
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
      return { pos: [0, 7.6, 15.0] as const, target: [0, 0.5, 0] as const, zoom: 40 };
    }
    if (activeLayer === 'S3') {
      return { pos: [0, 1.2, 18.0] as const, target: [0, 0.5, 0] as const, zoom: 34 };
    }
    return { pos: [0, 7.2, 14.8] as const, target: [0, 0.4, 0] as const, zoom: 42 };
  }, [activeLayer]);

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
