import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrthographicCamera, PerformanceMonitor } from '@react-three/drei';
import { Crosshair } from 'lucide-react';
import { useWorkbenchStore } from '../store/useWorkbenchStore.js';
import { THEME_PALETTES } from '../lib/colorTokens.js';
import { evaluateSceneDslExpression } from '../lib/sceneDslEvaluator.js';
import { useMediaMotion } from '../lib/hooks/useMediaMotion.js';
import { S1MarketSpace3D } from './templates/S1MarketSpace3D.js';
import { S2ValueChain3D } from './templates/S2ValueChain3D.js';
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
  WORKBENCH_TOP_BAR_PX,
} from '../../src/stage2/s5Anchors.js';

/**
 * Single Persistent `<Canvas>` Host & Scene Switcher (Battle #1, A-11, A-12, A-19, A-21, A-23):
 * - Strictly 1 WebGL Context across the entire application (ZERO `drei <View>`, ZERO postprocessing);
 * - `THREE.NoToneMapping` + `THREE.SRGBColorSpace` + transparent paper backdrop;
 * - Dynamic `frameloop` (`always` | `demand` | `never`) respecting tab visibility, viewport intersection,
 *   active layer (`S4`/`S6`/`VALUATION` pause 3D rendering without destroying context), and `prefers-reduced-motion`;
 * - `dpr` capped at `[1, 1.5]` with automatic `<PerformanceMonitor>` step-down to `1.0`;
 * - Intercepts `{ passive: false }` `ctrlKey + wheel` to prevent browser trackpad-pinch page zoom (`A-21`)
 *   while letting normal vertical scrolling flow naturally down to below-the-fold 2D plates (`A-05`);
 * - Executes `0–220ms` inverse-camera alignment & `220–340ms` 1px Blueprint Grid flash during S5 -> S6 Morph,
 *   and provides `captureS3NameplateDataUrl()` when transitioning S3 -> S4 (`A-11`).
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
  const activeLayer = useWorkbenchStore((s) => s.activeLayer);
  const activePeriodId = useWorkbenchStore((s) => s.activePeriodId);
  const theme = useWorkbenchStore((s) => s.theme);
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const evaluation = useWorkbenchStore((s) => s.evaluation);
  const isDraggingSlider = useWorkbenchStore((s) => s.isDraggingSlider);
  const morphState = useWorkbenchStore((s) => s.morphState);
  const triggerBlueprintMorphToS6 = useWorkbenchStore((s) => s.triggerBlueprintMorphToS6);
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

  const [hoveredEntityId, setHoveredEntityId] = useState<string | null>(null);
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [hoveredHotspotId, setHoveredHotspotId] = useState<string | null>(null);
  const [s2Callouts, setS2Callouts] = useState<readonly LeaderCalloutItem[]>([]);
  const [s5Hotspots, setS5Hotspots] = useState<readonly ProjectedDrilldownHotspot[]>([]);

  const is3DLayer =
    activeLayer === 'S1' ||
    activeLayer === 'S2' ||
    activeLayer === 'S3' ||
    activeLayer === 'S5';
  const isMorph3DActive =
    morphState.active &&
    (morphState.phase === 'camera_align' || morphState.phase === 'blueprint_grid');
  const isCanvasVisible = is3DLayer || isMorph3DActive;

  // Dynamic frameloop state machine (A-19 & A-23)
  const activeFrameloop: 'always' | 'demand' | 'never' = useMemo(() => {
    if (tabHidden || !inViewport || (!is3DLayer && !isMorph3DActive)) {
      return 'never';
    }
    if (isMorph3DActive || isDraggingSlider) {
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
    // Also expose S2 margin_capture_comparison integrated unit cost so SpaceX & Mixue S2 both react to sandbox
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

  const handleTriggerDrilldown = useCallback(
    (capsuleId: string) => {
      if (typeof document !== 'undefined') {
        const scrollEl = document.querySelector('[data-testid="center-stage-scroll"]');
        if (scrollEl) scrollEl.scrollTop = 0;
      }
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

  return (
    <div
      ref={hostRef}
      data-testid="persistent-3d-stage"
      style={{
        position: 'absolute',
        inset: 0,
        opacity: isCanvasVisible ? 1 : 0,
        pointerEvents: isCanvasVisible ? 'auto' : 'none',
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
            const ric = (window as unknown as { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback;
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
          morphState={morphState}
          onFrameTimeMs={(ms) => updateDiagnostics({ lastFrameMs: ms })}
        />

        <ambientLight intensity={0.95} />
        <directionalLight position={[10, 16, 12]} intensity={0.55} />

        {/* Scene Switcher: Only mounts active 3D scene inside the single persistent WebGL context */}
        {activeLayer === 'S1' && (
          <S1MarketSpace3D
            spec={compiledPack.pack.scene.s1_market_space}
            bindings={visualBindings}
            palette={palette}
            animateIdle={activeFrameloop === 'always' && !prefersReducedMotion}
          />
        )}

        {activeLayer === 'S2' && (
          <S2ValueChain3D
            spec={compiledPack.pack.scene.s2_value_chain}
            bindings={visualBindings}
            palette={palette}
            hoveredEntityId={hoveredEntityId}
            onHoverEntity={setHoveredEntityId}
            onProjectedCallouts={setS2Callouts}
            animateIdle={!prefersReducedMotion}
          />
        )}

        {activeLayer === 'S3' && (
          <S3PeerArena3D
            spec={compiledPack.pack.scene.s3_peer_arena}
            palette={palette}
            selectedPeerId={selectedPeerId}
            onSelectPeer={setSelectedPeerId}
          />
        )}

        {(activeLayer === 'S5' ||
          morphState.phase === 'camera_align' ||
          morphState.phase === 'blueprint_grid') && (
          <S5ScalingPool3D
            spec={compiledPack.pack.scene.s5_scaling_bridge}
            bindings={visualBindings}
            palette={palette}
            animateIdle={activeFrameloop === 'always' && !prefersReducedMotion}
            hoveredHotspotId={hoveredHotspotId}
            onHoverHotspot={setHoveredHotspotId}
            onTriggerDrilldown={handleTriggerDrilldown}
            onProjectedHotspots={setS5Hotspots}
          />
        )}
      </Canvas>

      {/* S2 FT Edge-Docked 1px Engineering Leader Lines */}
      {activeLayer === 'S2' && (
        <LeaderLineOverlay
          items={s2Callouts}
          widthPx={hostSize.w}
          heightPx={hostSize.h}
          topSafeInsetPx={84}
          onHoverItem={setHoveredEntityId}
        />
      )}

      {/* S5 Interactive Drilldown Aiming Reticles (瞄准框 -> 450ms Blueprint Morph into S6) */}
      {activeLayer === 'S5' && !morphState.active && (
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 11 }}>
          {s5Hotspots.map((hs) => {
            const x = Math.max(48, Math.min(hostSize.w - 190, hs.uv[0] * hostSize.w));
            const y = Math.max(82, Math.min(hostSize.h - 48, hs.uv[1] * hostSize.h));
            const isHi = hoveredHotspotId === hs.hotspotId;
            return (
              <button
                key={hs.hotspotId}
                type="button"
                data-testid={`s5-drilldown-${hs.hotspotId}`}
                onMouseEnter={() => setHoveredHotspotId(hs.hotspotId)}
                onMouseLeave={() => setHoveredHotspotId(null)}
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

const StageCameraRig: React.FC<{
  readonly activeLayer: string;
  readonly pinchZoomFactor: number;
  readonly morphState: ReturnType<typeof useWorkbenchStore.getState>['morphState'];
  readonly onFrameTimeMs: (ms: number) => void;
}> = ({ activeLayer, pinchZoomFactor, morphState, onFrameTimeMs }) => {
  const camRef = useRef<THREE.OrthographicCamera | null>(null);
  const invalidate = useThree((s) => s.invalidate);
  const size = useThree((s) => s.size);
  const frameCounterRef = useRef<number>(0);
  const morphStartRef = useRef<{
    startedAtMs: number;
    pos: THREE.Vector3;
    up: THREE.Vector3;
    target: THREE.Vector3;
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

  useEffect(() => {
    const cam = camRef.current;
    if (!cam || morphState.active) return;
    cam.position.set(defaultLayerCam.pos[0], defaultLayerCam.pos[1], defaultLayerCam.pos[2]);
    cam.up.set(0, 1, 0);
    cam.lookAt(defaultLayerCam.target[0], defaultLayerCam.target[1], defaultLayerCam.target[2]);
    cam.zoom = defaultLayerCam.zoom * pinchZoomFactor;
    cam.updateProjectionMatrix();
    invalidate();
  }, [defaultLayerCam, pinchZoomFactor, morphState.active, size.width, size.height, invalidate]);

  useFrame((_, delta) => {
    frameCounterRef.current++;
    if (frameCounterRef.current % 24 === 0) {
      onFrameTimeMs(Number(Math.min(33, delta * 1000).toFixed(2)));
    }

    // 0–220ms Inverse-Solved Match-Cut Orthographic Camera Glide + Exact Lock during 220–340ms blueprint_grid
    if (morphState.active && morphState.targetPose && camRef.current) {
      const cam = camRef.current;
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
            target: new THREE.Vector3(
              defaultLayerCam.target[0],
              defaultLayerCam.target[1],
              defaultLayerCam.target[2],
            ),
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
      }
    } else {
      morphStartRef.current = null;
    }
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
