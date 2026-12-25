import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { z } from 'zod';
import { S5ScalingSceneSchema } from '../../../src/schema/scene.js';
import {
  getS5HotspotLocalAnchor,
  S5_ROOT_OFFSET_Y,
  S5_ROOT_ROTATION_Y,
  s5LocalToWorld,
} from '../../../src/stage2/s5Anchors.js';
import { ThemePalette } from '../../lib/colorTokens.js';
import { DraftingMesh } from '../materials/DraftingMesh.js';
import {
  resolveNearestS5Hotspot,
  SPATIAL_DRILLDOWN_HINT_BY_LAYER,
  StageHoverTelemetry,
} from '../interactionContract.js';

type S5SceneSpec = z.infer<typeof S5ScalingSceneSchema>;

export interface ProjectedDrilldownHotspot {
  readonly hotspotId: string;
  readonly label: string;
  readonly targetCapsuleId: string;
  readonly uv: readonly [number, number];
}

export interface S5ScalingPool3DProps {
  readonly spec: S5SceneSpec;
  readonly bindings: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
  readonly animateIdle: boolean;
  readonly hoveredHotspotId: string | null;
  readonly onHoverHotspot: (id: string | null) => void;
  readonly onTriggerDrilldown: (capsuleId: string) => void;
  readonly onProjectedHotspots: (hotspots: readonly ProjectedDrilldownHotspot[]) => void;
  readonly onHoverTelemetry?: (telemetry: StageHoverTelemetry | null) => void;
  readonly shouldSuppressClick?: () => boolean;
}

// ============================================================================
// Geometry Construction & Parametric CAD Helpers (Bartosz Ciechanowski B-01)
// ============================================================================

function normGeo(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIdx = geo.index ? geo.toNonIndexed() : geo.clone();
  nonIdx.computeVertexNormals();
  for (const key of Object.keys(nonIdx.attributes)) {
    if (key !== 'position' && key !== 'normal') {
      nonIdx.deleteAttribute(key);
    }
  }
  return nonIdx;
}

function pushBox(
  list: THREE.BufferGeometry[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx: number = 0,
  ry: number = 0,
  rz: number = 0,
): void {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx !== 0 || ry !== 0 || rz !== 0) {
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  }
  g.translate(x, y, z);
  list.push(normGeo(g));
  g.dispose();
}

function pushCyl(
  list: THREE.BufferGeometry[],
  rTop: number,
  rBot: number,
  h: number,
  segs: number,
  x: number,
  y: number,
  z: number,
  rx: number = 0,
  ry: number = 0,
  rz: number = 0,
): void {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, segs);
  if (rx !== 0 || ry !== 0 || rz !== 0) {
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  }
  g.translate(x, y, z);
  list.push(normGeo(g));
  g.dispose();
}

function pushLathe(
  list: THREE.BufferGeometry[],
  pts: readonly [number, number][],
  segs: number,
  x: number,
  y: number,
  z: number,
  rx: number = 0,
  ry: number = 0,
  rz: number = 0,
): void {
  const v2 = pts.map(([r, py]) => new THREE.Vector2(r, py));
  const g = new THREE.LatheGeometry(v2, segs);
  if (rx !== 0 || ry !== 0 || rz !== 0) {
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  }
  g.translate(x, y, z);
  list.push(normGeo(g));
  g.dispose();
}

function pushSawtoothBay(
  list: THREE.BufferGeometry[],
  spanX: number,
  toothCount: number,
  toothH: number,
  depthZ: number,
  x: number,
  yBase: number,
  z: number,
): void {
  const shape = new THREE.Shape();
  const x0 = -spanX * 0.5;
  const step = spanX / toothCount;
  shape.moveTo(x0, 0);
  for (let i = 0; i < toothCount; i++) {
    const sx = x0 + i * step;
    shape.lineTo(sx + step * 0.18, toothH);
    shape.lineTo(sx + step, 0);
  }
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: depthZ, bevelEnabled: false });
  g.translate(x, yBase, z - depthZ * 0.5);
  list.push(normGeo(g));
  g.dispose();
}

/**
 * Bartosz Ciechanowski-grade Mechanical Turnaround Loop & Multi-Asset `vintage()` Cohort Pools (B-01):
 * - `fleet_turnaround_and_vintage_pool_3d`: Closed orbital booster turnaround track + 3-asset `vintage()`
 *   depreciation cohort reservoirs (Satellites / AI GPU / Space Facilities);
 * - `city_tier_expansion_grid_3d`: Lagged payback store-opening flywheel gear + 6-Factory / 31+9 Cold-Chain
 *   `vintage()` cohort reservoirs;
 * - Clicking ANY 3D assembly (turnaround loop, rotating tokens, vintage cohort pools, or hotspot beacons)
 *   triggers the exact 450ms Blueprint Morph (`triggerBlueprintMorphToS6`) for the matching S6 capsule!
 */
function buildSpurGearGeometry(
  pitchRadius: number,
  teeth: number,
  thickness: number,
  innerBoreR: number,
  windowCount: number = 6,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const addendum = pitchRadius * 0.085;
  const dedendum = pitchRadius * 0.095;
  const rOuter = pitchRadius + addendum;
  const rRoot = Math.max(innerBoreR + 0.08, pitchRadius - dedendum);
  const step = (Math.PI * 2) / teeth;

  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const pts: Array<[number, number]> = [
      [rRoot, a0],
      [rRoot, a0 + step * 0.18],
      [rOuter, a0 + step * 0.31],
      [rOuter, a0 + step * 0.56],
      [rRoot, a0 + step * 0.69],
    ];
    for (let k = 0; k < pts.length; k++) {
      const [r, ang] = pts[k]!;
      const px = Math.cos(ang) * r;
      const py = Math.sin(ang) * r;
      if (i === 0 && k === 0) shape.moveTo(px, py);
      else shape.lineTo(px, py);
    }
  }
  shape.closePath();

  // Center shaft bore
  const bore = new THREE.Path();
  bore.absarc(0, 0, innerBoreR, 0, Math.PI * 2, true);
  shape.holes.push(bore);

  // Radial lightening windows between hub & rim
  const winInner = innerBoreR + (rRoot - innerBoreR) * 0.24;
  const winOuter = innerBoreR + (rRoot - innerBoreR) * 0.76;
  if (windowCount > 0 && winOuter - winInner > 0.16) {
    const wStep = (Math.PI * 2) / windowCount;
    for (let w = 0; w < windowCount; w++) {
      const wa0 = w * wStep + 0.14;
      const wa1 = (w + 1) * wStep - 0.14;
      if (wa1 <= wa0 + 0.08) continue;
      const hole = new THREE.Path();
      hole.moveTo(Math.cos(wa0) * winInner, Math.sin(wa0) * winInner);
      hole.absarc(0, 0, winInner, wa0, wa1, false);
      hole.lineTo(Math.cos(wa1) * winOuter, Math.sin(wa1) * winOuter);
      hole.absarc(0, 0, winOuter, wa1, wa0, true);
      hole.closePath();
      shape.holes.push(hole);
    }
  }

  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, thickness, 0);
  const out = normGeo(geo);
  geo.dispose();
  return out;
}

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (parts.length === 0) {
    return normGeo(new THREE.BoxGeometry(0.001, 0.001, 0.001));
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged ?? normGeo(new THREE.BoxGeometry(0.001, 0.001, 0.001));
}

function makeCanvas2D(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
}

function useS5DomLeaderOverlay(
  stageHostEl: HTMLElement | null,
  content: React.ReactNode,
): void {
  const rootRef = useRef<Root | null>(null);

  useLayoutEffect(() => {
    if (!stageHostEl || typeof document === 'undefined') return undefined;
    const hostDiv = document.createElement('div');
    hostDiv.setAttribute('data-testid', 's5-hotspot-leader-stems-host');
    hostDiv.style.position = 'absolute';
    hostDiv.style.inset = '0';
    hostDiv.style.pointerEvents = 'none';
    hostDiv.style.zIndex = '10';
    stageHostEl.appendChild(hostDiv);
    const root = createRoot(hostDiv);
    rootRef.current = root;
    return () => {
      rootRef.current = null;
      queueMicrotask(() => {
        try {
          root.unmount();
        } catch {}
        hostDiv.remove();
      });
    };
  }, [stageHostEl]);

  useLayoutEffect(() => {
    rootRef.current?.render(<>{content}</>);
  });
}

/**
 * Parameterizes a stadium-oval mechanical conveyor rail track centered at `(cx, cz)`
 * with semicircle radius `radius` and straight Z-run half-length `halfStraightZ`.
 */
function sampleStadiumOvalTrack(
  tNorm: number,
  cx: number,
  cz: number,
  radius: number,
  halfStraightZ: number,
): { readonly x: number; readonly z: number; readonly rotY: number } {
  const straightLen = halfStraightZ * 2;
  const arcLen = Math.PI * radius;
  const totalLen = 2 * straightLen + 2 * arcLen;
  let s = (((tNorm % 1) + 1) % 1) * totalLen;

  // Segment 1: East rail (+radius), moving South (-halfStraightZ -> +halfStraightZ)
  if (s < straightLen) {
    const z = cz - halfStraightZ + s;
    return { x: cx + radius, z, rotY: 0 };
  }
  s -= straightLen;

  // Segment 2: South semicircle (+halfStraightZ), sweeping East -> West (angle 0 -> PI)
  if (s < arcLen) {
    const phi = s / radius;
    const x = cx + Math.cos(phi) * radius;
    const z = cz + halfStraightZ + Math.sin(phi) * radius;
    const dx = -Math.sin(phi);
    const dz = Math.cos(phi);
    return { x, z, rotY: Math.atan2(dx, dz) };
  }
  s -= arcLen;

  // Segment 3: West rail (-radius), moving North (+halfStraightZ -> -halfStraightZ)
  if (s < straightLen) {
    const z = cz + halfStraightZ - s;
    return { x: cx - radius, z, rotY: Math.PI };
  }
  s -= straightLen;

  // Segment 4: North semicircle (-halfStraightZ), sweeping West -> East (angle PI -> 2*PI)
  const phi = Math.PI + s / radius;
  const x = cx + Math.cos(phi) * radius;
  const z = cz - halfStraightZ + Math.sin(phi) * radius;
  const dx = -Math.sin(phi);
  const dz = Math.cos(phi);
  return { x, z, rotY: Math.atan2(dx, dz) };
}

// ============================================================================
// Deterministic Reticle Pill Anti-Collision Solver (Fixes #8 Mixue S5 overlap!)
// ============================================================================

function estimateReticlePillWidthPx(label: string): number {
  let width = 36;
  for (const ch of label) {
    width += ch.charCodeAt(0) > 255 ? 12.2 : 7.0;
  }
  return Math.ceil(width);
}

const PREFERRED_PILL_UV_OFFSET_BY_ANCHOR: Readonly<Record<string, readonly [number, number]>> = {
  // SpaceX 4-quadrant editorial separation: Raptor directly above green test stand, Starlink above rack!
  raptor_ffsc_chamber: [-0.015, -0.155],
  sat_phased_array: [0.035, -0.14],
  stage1_merlin_octaweb: [-0.125, 0.175],
  ai_gb300_liquid_rack: [0.045, 0.195],
  // Mixue diagonal separation: store comparison lower-left apron, single cup snugly above DaKa cup straw!
  store_front_ice_bar: [-0.135, 0.18],
  cup_fresh_fruit_syrup: [-0.015, -0.115],
};

/**
 * Exact 3D visual callout-target coordinates inside each station (so the 1px pointer hairline
 * lands dead-center on the Raptor 3 engine powerhead, Mechazilla booster, V3 satellite bus,
 * Colossus GB300 pod, Mixue 28 sqm storefront awning, and Mixue DaKa cutaway beverage cup!).
 */
const VISUAL_LEADER_TARGET_BY_ANCHOR: Readonly<Record<string, readonly [number, number, number]>> = {
  stage1_merlin_octaweb: [-3.4, 1.35, 1.1],
  raptor_ffsc_chamber: [-3.4, 1.32, -1.5],
  sat_phased_array: [1.4, 1.72, -1.4],
  ai_gb300_liquid_rack: [4.0, 1.45, 0.65],
  store_front_ice_bar: [-3.65, 1.08, 0.68],
  cup_fresh_fruit_syrup: [2.44, 1.42, -0.96],
};

function resolveNonCollidingHotspotUvs(
  rawItems: ReadonlyArray<{
    readonly hotspotId: string;
    readonly anchorPartId: string;
    readonly label: string;
    readonly targetCapsuleId: string;
    readonly rawUv: readonly [number, number];
  }>,
  viewportW: number,
  viewportH: number,
): ProjectedDrilldownHotspot[] {
  const W = Math.max(480, viewportW);
  const H = Math.max(360, viewportH);
  const pillH = 30;
  const padX = 14;
  const padY = 10;

  // PersistentCanvasHost clamps x in [48, W - 190] and y in [82, H - 48], then translates (-14, -14)
  const boxes = rawItems.map((it) => {
    const pref = PREFERRED_PILL_UV_OFFSET_BY_ANCHOR[it.anchorPartId] ?? [0, -0.12];
    const wPx = estimateReticlePillWidthPx(it.label);
    const maxAnchorX = Math.max(48, Math.min(W - 190, W - wPx + 4));
    const minAnchorX = 48;
    const minAnchorY = 104; // Clears top KPI buoys (height ~84px) cleanly
    const maxAnchorY = H - 48;

    const desiredX = (it.rawUv[0] + pref[0]) * W;
    const desiredY = (it.rawUv[1] + pref[1]) * H;
    return {
      ...it,
      wPx,
      minAnchorX,
      maxAnchorX,
      minAnchorY,
      maxAnchorY,
      x: Math.max(minAnchorX, Math.min(maxAnchorX, desiredX)),
      y: Math.max(minAnchorY, Math.min(maxAnchorY, desiredY)),
    };
  });

  // Iterative pairwise AABB push-apart guarantee for any N hotspots (SpaceX, Mixue, or Company #3!)
  for (let iter = 0; iter < 12; iter++) {
    let moved = false;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const aLeft = a.x - 14;
        const aRight = aLeft + a.wPx;
        const aTop = a.y - 14;
        const aBot = aTop + pillH;

        const bLeft = b.x - 14;
        const bRight = bLeft + b.wPx;
        const bTop = b.y - 14;
        const bBot = bTop + pillH;

        const overlapX = Math.min(aRight, bRight) - Math.max(aLeft, bLeft) + padX;
        const overlapY = Math.min(aBot, bBot) - Math.max(aTop, bTop) + padY;

        if (overlapX > 0 && overlapY > 0) {
          // Separate along vertical axis first (preserving left-to-right spatial correspondence)
          const pushY = overlapY * 0.55;
          if (a.y <= b.y) {
            a.y = Math.max(a.minAnchorY, Math.min(a.maxAnchorY, a.y - pushY));
            b.y = Math.max(b.minAnchorY, Math.min(b.maxAnchorY, b.y + pushY));
          } else {
            a.y = Math.max(a.minAnchorY, Math.min(a.maxAnchorY, a.y + pushY));
            b.y = Math.max(b.minAnchorY, Math.min(b.maxAnchorY, b.y - pushY));
          }
          moved = true;
        }
      }
    }
    if (!moved) break;
  }

  return boxes.map((b) => ({
    hotspotId: b.hotspotId,
    label: b.label,
    targetCapsuleId: b.targetCapsuleId,
    uv: [b.x / W, b.y / H] as const,
  }));
}

// ============================================================================
// Orthographic Blueprint Deck Texture Builder (SpaceX & Mixue S5)
// ============================================================================

const S5_DECK_W = 13.6;
const S5_DECK_D = 8.4;

function buildS5BlueprintDeckTexture(
  palette: ThemePalette,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  const W = 2048;
  const H = 1264;
  const canvas = makeCanvas2D(W, H);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) return null;

  const wx = (xU: number) => ((xU + S5_DECK_W * 0.5) / S5_DECK_W) * W;
  const wz = (zU: number) => ((zU + S5_DECK_D * 0.5) / S5_DECK_D) * H;

  ctx.fillStyle = palette.surfaceBg;
  ctx.fillRect(0, 0, W, H);

  // Pure Orthographic Blueprint Grid (ZERO ground text so 3D meshes NEVER occlude or smudge typography!)
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.1;
  const step = 64;
  ctx.beginPath();
  for (let gx = step; gx < W; gx += step) {
    ctx.moveTo(gx, 24);
    ctx.lineTo(gx, H - 24);
  }
  for (let gy = step; gy < H; gy += step) {
    ctx.moveTo(24, gy);
    ctx.lineTo(W - 24, gy);
  }
  ctx.stroke();

  // Major 256px blueprint grid rulings
  ctx.strokeStyle = palette.gridLine;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let gx = 256; gx < W; gx += 256) {
    ctx.moveTo(gx, 24);
    ctx.lineTo(gx, H - 24);
  }
  for (let gy = 256; gy < H; gy += 256) {
    ctx.moveTo(24, gy);
    ctx.lineTo(W - 24, gy);
  }
  ctx.stroke();

  if (palette.showHatchAndVitruvian) {
    ctx.save();
    ctx.strokeStyle = palette.borderStrong;
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(wx(-3.4), wz(-0.15), 320, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Outer double blueprint frame
  ctx.strokeStyle = palette.borderStrong;
  ctx.lineWidth = 3.2;
  ctx.strokeRect(18, 18, W - 36, H - 36);
  ctx.lineWidth = 1.2;
  ctx.strokeRect(28, 28, W - 56, H - 56);

  // Dashed engineering zone divider between Zone I (Turnaround / Flywheel) and Zone II (Vintage Racks)
  const divX = wx(-0.55);
  ctx.save();
  ctx.strokeStyle = palette.primary;
  ctx.setLineDash([12, 8]);
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(divX, 36);
  ctx.lineTo(divX, H - 36);
  ctx.stroke();
  ctx.restore();

  // Clean schematic busbars linking Zone I turnaround output into Zone II vintage asset cohorts
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(wx(-1.4), wz(-0.15));
  ctx.lineTo(wx(0.15), wz(-0.15));
  ctx.lineTo(wx(0.15), wz(-1.35));
  ctx.lineTo(wx(1.1), wz(-1.35));
  ctx.moveTo(wx(0.15), wz(-0.15));
  ctx.lineTo(wx(0.15), wz(0.95));
  ctx.lineTo(wx(3.6), wz(0.95));
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// Main S5 Scaling Pool Component (SpaceX Aerospace & Mixue Retail Systems)
// ============================================================================

interface S5CalloutLeaderStem {
  readonly hotspotId: string;
  readonly pillX: number;
  readonly pillY: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly visible: boolean;
}

export const S5ScalingPool3D: React.FC<S5ScalingPool3DProps> = ({
  spec,
  bindings,
  palette,
  animateIdle,
  hoveredHotspotId,
  onHoverHotspot,
  onTriggerDrilldown,
  onProjectedHotspots,
  onHoverTelemetry,
  shouldSuppressClick,
}) => {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const lastHashRef = useRef<string>('');
  const lastStemHashRef = useRef<string>('');
  const [leaderStems, setLeaderStems] = useState<readonly S5CalloutLeaderStem[]>([]);

  const stageHostEl = useMemo(() => {
    if (typeof document === 'undefined') return null;
    return (gl.domElement.closest('[data-testid="persistent-3d-stage"]') as HTMLElement | null) ?? gl.domElement.parentElement;
  }, [gl]);

  const isAerospace = spec.template_id === 'fleet_turnaround_and_vintage_pool_3d';

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    document.body.style.cursor = hoveredHotspotId ? 'pointer' : 'auto';
    return () => {
      document.body.style.cursor = 'auto';
    };
  }, [hoveredHotspotId]);

  const cadenceSpeed = useMemo(() => {
    if (isAerospace) {
      const launches = bindings.annual_total_launches ?? 185;
      return Math.max(0.16, Math.min(1.6, launches / 210));
    }
    const mult = bindings.flywheel_open_mult ?? 1.0;
    return Math.max(0.14, Math.min(1.5, mult * 0.55));
  }, [isAerospace, bindings]);

  // Deterministic 3D anchor coordinates keyed strictly by `hs.anchor_part_id` (shared with blueprintMorph, B1!)
  const hotspotAnchors3D = useMemo(() => {
    const map = new Map<string, [number, number, number]>();
    const count = spec.drilldown_hotspots.length;
    spec.drilldown_hotspots.forEach((hs, idx) => {
      const anchor = getS5HotspotLocalAnchor(hs.anchor_part_id, idx, count);
      map.set(hs.hotspot_id, [anchor[0], anchor[1], anchor[2]]);
    });
    return map;
  }, [spec.drilldown_hotspots]);

  useFrame((_, delta) => {
    if (animateIdle && !hoveredHotspotId && wheelRef.current) {
      wheelRef.current.rotation.y += delta * cadenceSpeed;
    }
    return map;
  }, [spec.drilldown_hotspots]);

  useFrame(() => {
    camera.updateMatrixWorld();
    const tmp = new THREE.Vector3();
    const rawItems: Array<{
      hotspotId: string;
      anchorPartId: string;
      label: string;
      targetCapsuleId: string;
      rawUv: readonly [number, number];
    }> = [];

    for (const hs of spec.drilldown_hotspots) {
      const p3 = hotspotAnchors3D.get(hs.hotspot_id);
      if (!p3) continue;
      const worldP = s5LocalToWorld(p3);
      tmp.set(worldP[0], worldP[1], worldP[2]);
      tmp.project(camera);
      rawItems.push({
        hotspotId: hs.hotspot_id,
        anchorPartId: hs.anchor_part_id,
        label: hs.label,
        targetCapsuleId: hs.target_s6_capsule_id,
        rawUv: [(tmp.x + 1) * 0.5, (1 - tmp.y) * 0.5],
      });
    }

    const resolved = resolveNonCollidingHotspotUvs(rawItems, size.width, size.height);
    const hash = resolved
      .map((o) => `${o.hotspotId}:${o.uv[0].toFixed(3)},${o.uv[1].toFixed(3)}`)
      .join('|');
    if (hash !== lastHashRef.current) {
      lastHashRef.current = hash;
      onProjectedHotspots(resolved);
    }

    // Fix #15-4: Compute exact 1px SVG pointer stems from live DOM reticle pills to exact 3D station targets!
    if (stageHostEl && typeof document !== 'undefined') {
      const hostRect = stageHostEl.getBoundingClientRect();
      const W = Math.max(1, size.width);
      const H = Math.max(1, size.height);
      const nextStems: S5CalloutLeaderStem[] = [];

      for (const hs of spec.drilldown_hotspots) {
        const tgtLocal =
          VISUAL_LEADER_TARGET_BY_ANCHOR[hs.anchor_part_id] ??
          hotspotAnchors3D.get(hs.hotspot_id);
        if (!tgtLocal) continue;
        tmp.set(tgtLocal[0], tgtLocal[1], tgtLocal[2]);
        tmp.applyEuler(new THREE.Euler(0, S5_ROOT_ROTATION_Y, 0));
        tmp.y += S5_ROOT_OFFSET_Y;
        tmp.project(camera);
        const targetX = Math.round(((tmp.x + 1) * 0.5) * W);
        const targetY = Math.round(((1 - tmp.y) * 0.5) * H);

        const pillEl = stageHostEl.querySelector(
          `[data-testid="s5-drilldown-${hs.hotspot_id}"]`,
        ) as HTMLElement | null;
        if (!pillEl) {
          nextStems.push({
            hotspotId: hs.hotspot_id,
            pillX: targetX,
            pillY: targetY,
            targetX,
            targetY,
            visible: false,
          });
          continue;
        }
        const pr = pillEl.getBoundingClientRect();
        const pLeft = pr.left - hostRect.left;
        const pRight = pr.right - hostRect.left;
        const pTop = pr.top - hostRect.top;
        const pBot = pr.bottom - hostRect.top;
        const pMidY = (pTop + pBot) * 0.5;

        // Attach stem cleanly to top or bottom edge of pill facing the 3D station target
        const pillX = Math.round(
          Math.max(pLeft + 14, Math.min(pRight - 14, targetX)),
        );
        const pillY = Math.round(targetY >= pMidY ? pBot : pTop);
        nextStems.push({
          hotspotId: hs.hotspot_id,
          pillX,
          pillY,
          targetX,
          targetY,
          visible: pr.width > 0 && pr.height > 0,
        });
      }

      const stemHash = nextStems
        .map((s) => `${s.hotspotId}:${s.visible ? 1 : 0}:${s.pillX},${s.pillY}->${s.targetX},${s.targetY}`)
        .join('|');
      if (stemHash !== lastStemHashRef.current) {
        lastStemHashRef.current = stemHash;
        setLeaderStems(nextStems);
      }
    }
  });

  const deckTexture = useMemo(
    () => buildS5BlueprintDeckTexture(palette),
    [palette],
  );

  const baseAssets = useMemo(() => {
    const slabParts: THREE.BufferGeometry[] = [];
    pushBox(slabParts, S5_DECK_W + 0.36, 0.22, S5_DECK_D + 0.36, 0, -0.15, 0);
    pushBox(slabParts, S5_DECK_W, 0.08, S5_DECK_D, 0, -0.02, 0);
    const baseGeo = mergeParts(slabParts);

    const planeGeo = new THREE.PlaneGeometry(S5_DECK_W, S5_DECK_D);
    planeGeo.rotateX(-Math.PI / 2);
    return { baseGeo, planeGeo };
  }, []);

  useEffect(() => {
    return () => {
      baseAssets.baseGeo.dispose();
      baseAssets.planeGeo.dispose();
    };
  }, [baseAssets]);

  // Compute live vintage() D&A pool heights & metric descriptions
  const pools = useMemo(() => {
    if (isAerospace) {
      const satDa = bindings.satellite_vintage_da_b ?? 3.8;
      const gpuDa = bindings.gpu_vintage_da_b ?? 8.2;
      const facDa = bindings.space_facilities_vintage_da_b ?? 1.6;
      return [
        {
          id: 'sat',
          title: '在轨卫星群 vintage() 折旧池',
          metricText: `年度折旧 $${satDa.toFixed(2)}B/年`,
          x: 1.4,
          z: -1.4,
          h: Math.min(4.2, Math.max(0.35, satDa * 0.26)),
          color: palette.primary,
        },
        {
          id: 'gpu',
          title: 'Colossus AI 算力集群 vintage() 折旧池',
          metricText: `年度折旧 $${gpuDa.toFixed(2)}B/年`,
          x: 4.1,
          z: 0.7,
          h: Math.min(4.6, Math.max(0.4, gpuDa * 0.18)),
          color: palette.warning,
        },
        {
          id: 'fac',
          title: '发射工位与工厂基础设施折旧池',
          metricText: `年度折旧 $${facDa.toFixed(2)}B/年`,
          x: 1.5,
          z: 1.9,
          h: Math.min(3.4, Math.max(0.3, facDa * 0.45)),
          color: palette.profit,
        },
      ];
    }
    const facYi = bindings.factory_vintage_da_yi ?? 4.6;
    const coldYi = bindings.cold_chain_vintage_da_yi ?? 2.1;
    return [
      {
        id: 'daka_factories',
        title: '大咖国际六大基地 vintage() 折旧池',
        metricText: `年度折旧 ${facYi.toFixed(2)} 亿元/年`,
        x: 1.8,
        z: -1.1,
        h: Math.min(4.0, Math.max(0.45, facYi * 0.34)),
        color: palette.primary,
      },
      {
        id: 'shangdao_coldchain',
        title: '上岛 31+9 国冷链仓网 vintage() 折旧池',
        metricText: `年度折旧 ${coldYi.toFixed(2)} 亿元/年`,
        x: 4.1,
        z: 1.0,
        h: Math.min(3.6, Math.max(0.35, coldYi * 0.45)),
        color: palette.profit,
      },
    ];
  }, [isAerospace, bindings, palette]);

  const s5StemsNode = leaderStems.some((s) => s.visible) ? (
    <svg
      data-testid="s5-hotspot-leader-stems"
      width={size.width}
      height={size.height}
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
      }}
    >
      {leaderStems.map((st) => {
        if (!st.visible) return null;
        const isHi = hoveredHotspotId === st.hotspotId;
        const stroke = isHi ? palette.primary : palette.outlineInk;
        const elbowY = Math.round(st.pillY + (st.targetY - st.pillY) * 0.45);
        return (
          <g key={st.hotspotId} opacity={isHi ? 1.0 : 0.84}>
            <polyline
              points={`${st.pillX},${st.pillY} ${st.pillX},${elbowY} ${st.targetX},${elbowY} ${st.targetX},${st.targetY}`}
              fill="none"
              stroke={stroke}
              strokeWidth={isHi ? 1.65 : 1.15}
            />
            <circle
              cx={st.targetX}
              cy={st.targetY}
              r={5.2}
              fill="none"
              stroke={stroke}
              strokeWidth={1.0}
            />
            <circle cx={st.targetX} cy={st.targetY} r={2.6} fill={palette.primary} />
          </g>
        );
      })}
    </svg>
  ) : null;

  useS5DomLeaderOverlay(stageHostEl, s5StemsNode);

  const flywheelMetricText = useMemo(() => {
    if (isAerospace) {
      const fleet = Math.round(bindings.active_fleet_boosters ?? 22);
      const launches = Math.round(bindings.annual_total_launches ?? 185);
      return `活跃助推器 ${fleet} 枚 · 年周转 ${launches} 发/年`;
    }
    const stores = Math.round(bindings.global_active_stores ?? 64000);
    const mult = (bindings.flywheel_open_mult ?? 1.0).toFixed(2);
    return `全球在营 ${stores.toLocaleString()} 家 · 滞后飞轮倍率 ${mult}x`;
  }, [isAerospace, bindings]);

  const emitHotspotTelemetry = useCallback(
    (
      hs: S5SceneSpec['drilldown_hotspots'][number],
      subtitleText: string,
      metricText: string,
      customWorldAnchor?: readonly [number, number, number],
    ) => {
      const localAnchor = hotspotAnchors3D.get(hs.hotspot_id) ?? [0, 1.2, 0];
      const worldAnchor = customWorldAnchor ?? s5LocalToWorld(localAnchor);
      onHoverHotspot(hs.hotspot_id);
      onHoverTelemetry?.({
        id: hs.hotspot_id,
        title: hs.label,
        subtitle: subtitleText,
        metricText,
        badgeText: '450ms Blueprint Morph',
        targetLayer: 'S6',
        targetCapsuleId: hs.target_s6_capsule_id,
        drilldownHint: `${SPATIAL_DRILLDOWN_HINT_BY_LAYER.S5} (${hs.label})`,
        worldFocusPoint: worldAnchor,
      });
    },
    [hotspotAnchors3D, onHoverHotspot, onHoverTelemetry],
  );

  const clearHover = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      onHoverHotspot(null);
      onHoverTelemetry?.(null);
    },
    [onHoverHotspot, onHoverTelemetry],
  );

  const triggerCapsuleClick = useCallback(
    (e: ThreeEvent<MouseEvent>, capsuleId: string) => {
      e.stopPropagation();
      if (shouldSuppressClick?.()) return;
      onTriggerDrilldown(capsuleId);
    },
    [shouldSuppressClick, onTriggerDrilldown],
  );

  // Resolve primary flywheel hotspot (closest to [-3.4, 1.0, 0.8]) and secondary flywheel hotspot ([-3.4, 1.0, -1.2])
  const primaryWheelHotspot = useMemo(
    () =>
      resolveNearestS5Hotspot(s5LocalToWorld([-3.4, 1.1, 1.0]), spec.drilldown_hotspots) ??
      spec.drilldown_hotspots[0]!,
    [spec.drilldown_hotspots],
  );
  const secondaryWheelHotspot = useMemo(
    () =>
      resolveNearestS5Hotspot(s5LocalToWorld([-3.4, 0.9, -1.4]), spec.drilldown_hotspots) ??
      primaryWheelHotspot,
    [spec.drilldown_hotspots, primaryWheelHotspot],
  );

  const isWheelHighlighted =
    hoveredHotspotId === primaryWheelHotspot?.hotspot_id ||
    hoveredHotspotId === secondaryWheelHotspot?.hotspot_id;

  return (
    <group position={[0, S5_ROOT_OFFSET_Y, 0]} rotation={[0, S5_ROOT_ROTATION_Y, 0]}>
      {/* Unified Drafting Datum Base (clicking base resolves nearest S5 hotspot in 3D space) */}
      <DraftingMesh
        geometry={baseAssets.baseGeo}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.gridLine}
        onClick={(e) => {
          const hitHs = resolveNearestS5Hotspot(
            [e.point.x, e.point.y, e.point.z],
            spec.drilldown_hotspots,
          );
          if (hitHs) triggerCapsuleClick(e, hitHs.target_s6_capsule_id);
        }}
      />
      {deckTexture && (
        <mesh geometry={baseAssets.planeGeo} position={[0, 0.026, 0]}>
          <meshBasicMaterial map={deckTexture} toneMapped={false} />
        </mesh>
      )}

      {/* Left Mechanical Turnaround / Lagged Expansion Flywheel Ring */}
      <group position={[-3.4, 0.32, 0]}>
        <DraftingMesh
          geometry={ringTrackGeo}
          rotation={[Math.PI / 2, 0, 0]}
          fillHex={isWheelHighlighted ? palette.primarySoft : palette.subtleBg}
          outlineHex={isWheelHighlighted ? palette.primary : palette.outlineInk}
          creaseHex={palette.creaseInk}
          outlineThicknessPx={isWheelHighlighted ? 1.9 : 1.25}
          onPointerOver={(e) => {
            e.stopPropagation();
            if (primaryWheelHotspot) {
              emitHotspotTelemetry(
                primaryWheelHotspot,
                isAerospace ? '发射-回收-翻修机械周转闭环' : '滞后回本驱动开店扩张飞轮',
                flywheelMetricText,
              );
            }
          }}
          onPointerOut={clearHover}
          onClick={(e) => {
            const hitHs =
              resolveNearestS5Hotspot([e.point.x, e.point.y, e.point.z], spec.drilldown_hotspots) ??
              primaryWheelHotspot;
            if (hitHs) triggerCapsuleClick(e, hitHs.target_s6_capsule_id);
          }}
        />
      ) : (
        <RetailFlywheelAndSupplyVintageScene
          bindings={bindings}
          palette={palette}
          animateIdle={animateIdle}
          cadenceSpeed={cadenceSpeed}
          hoveredHotspotId={hoveredHotspotId}
          hotspotByPartId={hotspotByPartId}
          onHoverHotspot={onHoverHotspot}
          onTriggerDrilldown={onTriggerDrilldown}
        />
      )}
    </group>
  );
};

        <group ref={wheelRef}>
          {Array.from({ length: tokenCount }).map((_, ti) => {
            const ang = (ti / tokenCount) * Math.PI * 2;
            const rx = Math.cos(ang) * 2.35;
            const rz = Math.sin(ang) * 2.35;
            const tokenHs = rz >= 0 ? primaryWheelHotspot : secondaryWheelHotspot;
            const isTokHi = Boolean(tokenHs && hoveredHotspotId === tokenHs.hotspot_id);

            return (
              <DraftingMesh
                key={ti}
                geometry={tokenCylGeo}
                position={[rx, 0.55, rz]}
                scale={isAerospace ? [1, 1, 1] : [1.3, 0.65, 1.3]}
                fillHex={
                  isTokHi
                    ? palette.warning
                    : ti % 3 === 0
                      ? palette.primary
                      : palette.profit
                }
                outlineHex={palette.outlineInk}
                creaseHex={palette.creaseInk}
                outlineThicknessPx={isTokHi ? 1.9 : 1.25}
                onPointerOver={(e) => {
                  e.stopPropagation();
                  if (tokenHs) {
                    emitHotspotTelemetry(
                      tokenHs,
                      isAerospace ? `在役周转单元 #${ti + 1}` : `门店扩张批次 #${ti + 1}`,
                      flywheelMetricText,
                    );
                  }
                }}
                onPointerOut={clearHover}
                onClick={(e) => {
                  if (tokenHs) triggerCapsuleClick(e, tokenHs.target_s6_capsule_id);
                }}
              />
              <DraftingMesh
                geometry={geos.kioskAwningGeo}
                fillHex={idx % 2 === 0 ? palette.primary : palette.profit}
                outlineHex={palette.outlineInk}
                creaseHex={palette.outlineInk}
                outlineThicknessPx={1.05}
              />
            </group>
          );
        })}
      </group>

      {/* Right Multi-Asset vintage() Depreciation Cohort Reservoirs */}
      {pools.map((p) => {
        const poolWorldPos = s5LocalToWorld([p.x, 0.22 + p.h * 0.65, p.z]);
        const matchedHs =
          resolveNearestS5Hotspot(poolWorldPos, spec.drilldown_hotspots) ??
          spec.drilldown_hotspots[0];
        const isPoolHi = Boolean(matchedHs && hoveredHotspotId === matchedHs.hotspot_id);

        return (
          <group
            key={p.id}
            position={[p.x, 0, p.z]}
            onPointerOver={(e) => {
              e.stopPropagation();
              if (matchedHs) {
                emitHotspotTelemetry(matchedHs, p.title, p.metricText, poolWorldPos);
              }
            }}
            onPointerOut={clearHover}
            onClick={(e) => {
              if (matchedHs) triggerCapsuleClick(e, matchedHs.target_s6_capsule_id);
            }}
          >
            <DraftingMesh
              geometry={poolBasinGeo}
              position={[0, 0.11, 0]}
              fillHex={isPoolHi ? palette.primarySoft : palette.subtleBg}
              outlineHex={isPoolHi ? palette.primary : palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={isPoolHi ? 1.85 : 1.25}
            />
            <DraftingMesh
              geometry={cohortSlabGeo}
              position={[0, 0.22 + p.h / 2, 0]}
              scale={[1, p.h, 1]}
              fillHex={p.color}
              outlineHex={palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={isPoolHi ? 2.0 : 1.25}
            />
          </group>
        );
      })}

      {/* Interactive S6 Drilldown Hotspot Beacons */}
      {spec.drilldown_hotspots.map((hs) => {
        const pos = hotspotAnchors3D.get(hs.hotspot_id);
        if (!pos) return null;
        const isHi = hoveredHotspotId === hs.hotspot_id;
        return (
          <DraftingMesh
            key={hs.hotspot_id}
            geometry={beaconGeo}
            position={pos}
            scale={isHi ? 1.35 : 1.0}
            fillHex={isHi ? palette.warning : palette.primary}
            outlineHex={palette.outlineInk}
            creaseHex={palette.outlineInk}
            outlineThicknessPx={isHi ? 1.9 : 1.25}
            onPointerOver={(e) => {
              e.stopPropagation();
              emitHotspotTelemetry(hs, '单点爆炸剖面配准锚点', flywheelMetricText);
            }}
            onPointerOut={clearHover}
            onClick={(e) => triggerCapsuleClick(e, hs.target_s6_capsule_id)}
          />
        );
      })}
    </group>
  );
};
