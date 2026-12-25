import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useFrame, useThree } from '@react-three/fiber';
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
 * Generates an involute-style extruded mechanical spur gear lying flat in the XZ plane (`y = 0..thickness`)
 * with center bore and radial lightening windows (Bartosz Ciechanowski *Mechanical Watch* precision).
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

  const hotspotByPartId = useMemo(() => {
    const map = new Map<string, S5SceneSpec['drilldown_hotspots'][number]>();
    for (const hs of spec.drilldown_hotspots) {
      map.set(hs.anchor_part_id, hs);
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
      tmp.set(p3[0], p3[1], p3[2]);
      tmp.applyEuler(new THREE.Euler(0, S5_ROOT_ROTATION_Y, 0));
      tmp.y += S5_ROOT_OFFSET_Y;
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

  useEffect(() => {
    return () => {
      deckTexture?.dispose();
    };
  }, [deckTexture]);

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

  return (
    <group position={[0, S5_ROOT_OFFSET_Y, 0]} rotation={[0, S5_ROOT_ROTATION_Y, 0]}>
      {/* Unified Orthographic Engineering Datum Table + Printed Blueprint Schematic */}
      <DraftingMesh
        geometry={baseAssets.baseGeo}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.gridLine}
      />
      {deckTexture && (
        <mesh geometry={baseAssets.planeGeo} position={[0, 0.026, 0]}>
          <meshBasicMaterial map={deckTexture} toneMapped={false} />
        </mesh>
      )}

      {isAerospace ? (
        <AerospaceTurnaroundAndVintageScene
          bindings={bindings}
          palette={palette}
          animateIdle={animateIdle}
          cadenceSpeed={cadenceSpeed}
          hoveredHotspotId={hoveredHotspotId}
          hotspotByPartId={hotspotByPartId}
          onHoverHotspot={onHoverHotspot}
          onTriggerDrilldown={onTriggerDrilldown}
          onHoverTelemetry={onHoverTelemetry}
          shouldSuppressClick={shouldSuppressClick}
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
          onHoverTelemetry={onHoverTelemetry}
          shouldSuppressClick={shouldSuppressClick}
        />
      )}
    </group>
  );
};

// ============================================================================
// Sub-Scene A: SpaceX Mechanical Turnaround Conveyor + Stratified Vintage Racks
// ============================================================================

interface SubSceneProps {
  readonly bindings: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
  readonly animateIdle: boolean;
  readonly cadenceSpeed: number;
  readonly hoveredHotspotId: string | null;
  readonly hotspotByPartId: ReadonlyMap<string, S5SceneSpec['drilldown_hotspots'][number]>;
  readonly onHoverHotspot: (id: string | null) => void;
  readonly onTriggerDrilldown: (capsuleId: string) => void;
  readonly onHoverTelemetry?: (telemetry: StageHoverTelemetry | null) => void;
  readonly shouldSuppressClick?: () => boolean;
}

const TRACK_CX = -3.4;
const TRACK_CZ = -0.2;
const TRACK_R = 1.65;
const TRACK_HALF_Z = 0.85;

const AerospaceTurnaroundAndVintageScene: React.FC<SubSceneProps> = ({
  bindings,
  palette,
  animateIdle,
  cadenceSpeed,
  hoveredHotspotId,
  hotspotByPartId,
  onHoverHotspot,
  onTriggerDrilldown,
  onHoverTelemetry,
  shouldSuppressClick,
}) => {
  const northGearRef = useRef<THREE.Group | null>(null);
  const southGearRef = useRef<THREE.Group | null>(null);
  const carriagesRef = useRef<THREE.Group | null>(null);
  const phaseRef = useRef<number>(0);

  const carriageCount = useMemo(
    () => Math.max(4, Math.min(10, Math.round((bindings.active_fleet_boosters ?? 24) / 3.2))),
    [bindings.active_fleet_boosters],
  );

  const satStrataCount = useMemo(
    () => Math.max(2, Math.min(6, Math.round((bindings.satellite_vintage_da_b ?? 3.4) * 1.15))),
    [bindings.satellite_vintage_da_b],
  );
  const gpuStrataCount = useMemo(
    () => Math.max(2, Math.min(6, Math.round((bindings.gpu_vintage_da_b ?? 9.8) * 0.45))),
    [bindings.gpu_vintage_da_b],
  );
  const facStrataCount = useMemo(
    () => Math.max(2, Math.min(4, Math.round((bindings.space_facilities_vintage_da_b ?? 1.6) * 1.6))),
    [bindings.space_facilities_vintage_da_b],
  );

  useFrame((_, delta) => {
    if (animateIdle) {
      phaseRef.current = (phaseRef.current + delta * cadenceSpeed * 0.14) % 1;
      if (northGearRef.current) northGearRef.current.rotation.y += delta * cadenceSpeed * 0.85;
      if (southGearRef.current) southGearRef.current.rotation.y += delta * cadenceSpeed * 0.85;
    }
    if (carriagesRef.current) {
      const children = carriagesRef.current.children;
      for (let i = 0; i < children.length; i++) {
        const child = children[i];
        if (!child) continue;
        const p = sampleStadiumOvalTrack(
          phaseRef.current + i / Math.max(1, carriageCount),
          TRACK_CX,
          TRACK_CZ,
          TRACK_R,
          TRACK_HALF_Z,
        );
        child.position.set(p.x, 0.16, p.z);
        child.rotation.set(0, p.rotY, 0);
      }
    }
  });

  // Static & Parametric CAD Geometries (merged per semantic material layer for minimal draw calls!)
  const geos = useMemo(() => {
    // 1. Stadium Double-Rail Conveyor Track + ASDS Recovery Barge + Elevated Busbars
    const railMetal: THREE.BufferGeometry[] = [];
    const railAccent: THREE.BufferGeometry[] = [];

    // Sample 48 sleepers + inner/outer steel I-beam rail segments around stadium track
    const segN = 48;
    for (let i = 0; i < segN; i++) {
      const p0 = sampleStadiumOvalTrack(i / segN, TRACK_CX, TRACK_CZ, TRACK_R, TRACK_HALF_Z);
      const p1 = sampleStadiumOvalTrack((i + 1) / segN, TRACK_CX, TRACK_CZ, TRACK_R, TRACK_HALF_Z);
      const mx = (p0.x + p1.x) * 0.5;
      const mz = (p0.z + p1.z) * 0.5;
      const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z) * 1.06;
      const ang = Math.atan2(p1.x - p0.x, p1.z - p0.z);
      // Outer & inner rail pair
      const nx = Math.cos(ang);
      const nz = -Math.sin(ang);
      pushBox(railMetal, 0.06, 0.09, segLen, mx + nx * 0.15, 0.08, mz + nz * 0.15, 0, ang, 0);
      pushBox(railMetal, 0.06, 0.09, segLen, mx - nx * 0.15, 0.08, mz - nz * 0.15, 0, ang, 0);
      if (i % 2 === 0) {
        pushBox(railMetal, 0.44, 0.04, 0.08, p0.x, 0.045, p0.z, 0, p0.rotY, 0);
      }
    }

    // West Arc ASDS Autonomous Recovery Drone Ship Barge ("Just Read The Instructions")
    const bx = TRACK_CX - TRACK_R - 0.55;
    const bz = TRACK_CZ;
    pushBox(railMetal, 0.92, 0.16, 1.55, bx, 0.11, bz);
    pushBox(railMetal, 0.78, 0.22, 0.12, bx, 0.26, bz - 0.68); // blast shield wall
    pushCyl(railAccent, 0.32, 0.32, 0.03, 20, bx, 0.2, bz + 0.05); // landing target ring
    for (const [tx, tz] of [
      [-0.44, -0.62],
      [0.44, -0.62],
      [-0.44, 0.62],
      [0.44, 0.62],
    ] as const) {
      pushCyl(railAccent, 0.07, 0.07, 0.18, 10, bx + tx, 0.11, bz + tz);
    }

    // 2. Toothed Drive Sprocket Gear (shared by North & South conveyor hubs)
    const driveGearGeo = buildSpurGearGeometry(1.18, 22, 0.1, 0.24, 6);

    // 3. Booster Transporter Carriage (reused across animated orbit carriages)
    const carChassis: THREE.BufferGeometry[] = [];
    const carAccent: THREE.BufferGeometry[] = [];
    pushBox(carChassis, 0.34, 0.08, 0.44, 0, 0.04, 0);
    // Miniature multi-part reusable booster with ogive nose, 4 grid fins & Octaweb nozzle skirt
    pushLathe(
      carChassis,
      [
        [0.0, 0.08],
        [0.12, 0.08],
        [0.095, 0.18],
        [0.095, 0.82],
        [0.105, 0.86],
        [0.075, 1.02],
        [0.0, 1.12],
      ],
      16,
      0,
      0.04,
      0,
    );
    pushBox(carAccent, 0.3, 0.03, 0.06, 0, 0.72, 0);
    pushBox(carAccent, 0.06, 0.03, 0.3, 0, 0.72, 0);
    pushCyl(carAccent, 0.1, 0.125, 0.1, 12, 0, 0.13, 0);

    // 4. HERO STATION A (`stage1_merlin_octaweb` at [-3.4, 1.1, +1.1]):
    // Mechazilla Launch & Chopstick Catch Tower + Full Multi-Stage Falcon/Starship Stack!
    const padStruct: THREE.BufferGeometry[] = [];
    const padPrimary: THREE.BufferGeometry[] = [];
    const padExpendable: THREE.BufferGeometry[] = [];

    // Orbital Launch Mount table (centered at [-3.4, y, 1.25])
    pushCyl(padStruct, 0.48, 0.56, 0.34, 12, -3.4, 0.2, 1.15);
    for (let leg = 0; leg < 6; leg++) {
      const a = (leg / 6) * Math.PI * 2;
      pushCyl(padStruct, 0.055, 0.065, 0.36, 8, -3.4 + Math.cos(a) * 0.44, 0.18, 1.15 + Math.sin(a) * 0.44);
    }
    // Mechazilla 4-column Lattice Truss Tower (at [-3.98, y, 1.35])
    const tx0 = -3.98;
    const tz0 = 1.32;
    const towerH = 2.75;
    for (const dx of [-0.2, 0.2]) {
      for (const dz of [-0.2, 0.2]) {
        pushBox(padStruct, 0.06, towerH, 0.06, tx0 + dx, 0.05 + towerH * 0.5, tz0 + dz);
      }
    }
    for (let tier = 0; tier < 6; tier++) {
      const ty = 0.28 + tier * 0.44;
      pushBox(padStruct, 0.44, 0.04, 0.44, tx0, ty, tz0);
      // Diagonal truss X-brace
      pushBox(padStruct, 0.035, 0.52, 0.035, tx0, ty + 0.22, tz0 + 0.2, 0, 0, 0.68);
      pushBox(padStruct, 0.035, 0.52, 0.035, tx0, ty + 0.22, tz0 - 0.2, 0, 0, -0.68);
    }
    // Chopstick catch arms extending around the booster right at y = 1.55!
    pushBox(padPrimary, 0.78, 0.07, 0.07, -3.62, 1.56, 0.96);
    pushBox(padPrimary, 0.78, 0.07, 0.07, -3.62, 1.56, 1.32);

    // Hero Multi-Stage Launch Vehicle standing in the Orbital Mount at [-3.4, y, 1.1]!
    // Stage 1 Reusable Booster + Octaweb 9-nozzle skirt
    pushLathe(
      padPrimary,
      [
        [0.0, 0.36],
        [0.24, 0.36],
        [0.2, 0.48],
        [0.2, 1.62],
        [0.0, 1.62],
      ],
      24,
      -3.4,
      0,
      1.1,
    );
    // 4 Titanium Waffle Grid Fins + 4 Folded Landing Legs
    for (let f = 0; f < 4; f++) {
      const fa = (f / 4) * Math.PI * 2 + Math.PI / 4;
      pushBox(
        padStruct,
        0.14,
        0.03,
        0.12,
        -3.4 + Math.cos(fa) * 0.26,
        1.54,
        1.1 + Math.sin(fa) * 0.26,
        0,
        -fa,
        0,
      );
      pushBox(
        padStruct,
        0.05,
        0.42,
        0.07,
        -3.4 + Math.cos(fa) * 0.22,
        0.62,
        1.1 + Math.sin(fa) * 0.22,
        0,
        -fa,
        0,
      );
    }
    // Stage 2 Expendable Upper Stage (hatched red!) + Ogive Payload Fairing
    pushCyl(padExpendable, 0.195, 0.195, 0.44, 24, -3.4, 1.84, 1.1);
    pushLathe(
      padStruct,
      [
        [0.0, 2.06],
        [0.23, 2.08],
        [0.23, 2.34],
        [0.16, 2.58],
        [0.0, 2.76],
      ],
      24,
      -3.4,
      0,
      1.1,
    );

    // 5. HERO STATION B (`raptor_ffsc_chamber` at [-3.4, 0.85, -1.5]):
    // Open Truss Engine Refurbishment Bay + Vertical Parabolic Raptor 3 Engine Test Stand!
    const rapStruct: THREE.BufferGeometry[] = [];
    const rapAccent: THREE.BufferGeometry[] = [];
    const rx0 = -3.4;
    const rz0 = -1.5;
    // Test cell gantry frame & overhead hoist beam
    pushBox(rapStruct, 1.35, 0.12, 1.05, rx0, 0.09, rz0);
    for (const dx of [-0.56, 0.56]) {
      for (const dz of [-0.42, 0.42]) {
        pushBox(rapStruct, 0.07, 1.72, 0.07, rx0 + dx, 0.96, rz0 + dz);
      }
    }
    pushBox(rapStruct, 1.22, 0.09, 0.12, rx0, 1.82, rz0 - 0.38);
    pushBox(rapStruct, 1.22, 0.09, 0.12, rx0, 1.82, rz0 + 0.38);
    pushBox(rapAccent, 0.14, 0.12, 0.92, rx0, 1.84, rz0); // crane bridge trolley

    // Detailed Raptor 3 Full-Flow Staged Combustion Engine (Nozzle + Throat + Dual Turbopumps + Feed Manifolds)
    pushLathe(
      rapStruct,
      [
        [0.0, 0.28],
        [0.36, 0.28],
        [0.31, 0.56],
        [0.21, 0.78],
        [0.14, 0.96],
        [0.22, 1.14],
        [0.25, 1.32],
        [0.0, 1.32],
      ],
      24,
      rx0,
      0,
      rz0,
    );
    // Twin LOX/CH4 turbopump housings & regenerative cooling downcomers
    pushCyl(rapAccent, 0.14, 0.14, 0.34, 16, rx0 - 0.17, 1.44, rz0);
    pushCyl(rapAccent, 0.13, 0.13, 0.3, 16, rx0 + 0.17, 1.42, rz0);
    pushBox(rapAccent, 0.05, 0.62, 0.05, rx0 - 0.24, 0.98, rz0 + 0.14, 0.18, 0, -0.15);
    pushBox(rapAccent, 0.05, 0.62, 0.05, rx0 + 0.24, 0.98, rz0 + 0.14, 0.18, 0, 0.15);

    // 6. VINTAGE RACK 1 (`sat_phased_array` at [1.4, 1.6, -1.4]):
    // 5-Year Orbital Satellite Vintage Calibration Rack + Articulated Dual-Wing Starlink V3 Hero!
    const satStruct: THREE.BufferGeometry[] = [];
    const satPrimary: THREE.BufferGeometry[] = [];
    const sx0 = 1.4;
    const sz0 = -1.4;
    const satTopY = 0.32 + satStrataCount * 0.28;
    pushBox(satStruct, 2.15, 0.14, 1.75, sx0, 0.1, sz0);
    for (const dx of [-0.92, 0.92]) {
      for (const dz of [-0.72, 0.72]) {
        pushBox(satStruct, 0.07, satTopY + 0.12, 0.07, sx0 + dx, (satTopY + 0.12) * 0.5 + 0.1, sz0 + dz);
      }
    }
    // Stratified annual vintage() satellite dispenser trays
    for (let s = 0; s < satStrataCount; s++) {
      const sy = 0.34 + s * 0.28;
      pushBox(satStruct, 1.82, 0.05, 1.42, sx0, sy, sz0);
      // 3 flat-panel satellite cassettes per annual cohort tray
      for (const ox of [-0.52, 0, 0.52]) {
        pushBox(satPrimary, 0.42, 0.06, 1.12, sx0 + ox, sy + 0.065, sz0);
      }
    }
    // Crown Hero: Articulated Dual-Wing Starlink V3 Spacecraft right above the rack!
    const heroSatY = Math.max(1.58, satTopY + 0.34);
    pushCyl(satStruct, 0.06, 0.08, heroSatY - satTopY + 0.12, 10, sx0, (heroSatY + satTopY) * 0.5, sz0);
    // Phased-array flat bus + laser ISL optical turret
    pushBox(satStruct, 0.68, 0.12, 0.48, sx0, heroSatY, sz0);
    pushCyl(satPrimary, 0.09, 0.11, 0.16, 12, sx0, heroSatY + 0.14, sz0);
    // Deployed twin solar array wings (2.4u total wingspan!)
    pushBox(satPrimary, 0.96, 0.035, 0.42, sx0 - 0.86, heroSatY + 0.04, sz0, 0.22, 0, 0.06);
    pushBox(satPrimary, 0.96, 0.035, 0.42, sx0 + 0.86, heroSatY + 0.04, sz0, 0.22, 0, -0.06);

    // 7. VINTAGE RACK 2 (`ai_gb300_liquid_rack` at [4.1, 1.9, +0.7]):
    // Colossus 1GW+ Multi-Strata Liquid-Cooled GB300 Compute Hall + Chiller Deck + Megapack Yard!
    const gpuStruct: THREE.BufferGeometry[] = [];
    const gpuWarn: THREE.BufferGeometry[] = [];
    const gpuCoolant: THREE.BufferGeometry[] = [];
    const gx0 = 4.1;
    const gz0 = 0.7;
    pushBox(gpuStruct, 2.45, 0.16, 2.15, gx0, 0.11, gz0);
    const podTopY = 0.24 + gpuStrataCount * 0.34;
    // Stratified 4-Year GPU Cohort Server Blade Halls
    for (let g = 0; g < gpuStrataCount; g++) {
      const gy = 0.35 + g * 0.34;
      pushBox(gpuStruct, 1.76, 0.22, 1.38, gx0 - 0.18, gy, gz0 - 0.12);
      // Warm amber GPU compute blade faceplates along front & left aisle
      for (let b = -2; b <= 2; b++) {
        pushBox(gpuWarn, 0.26, 0.14, 0.06, gx0 - 0.18 + b * 0.32, gy, gz0 + 0.58);
      }
    }
    // Vertical Liquid-Cooling Header Manifolds + Rooftop Chiller Fan Bank
    pushCyl(gpuCoolant, 0.065, 0.065, podTopY, 10, gx0 - 0.98, 0.18 + podTopY * 0.5, gz0 + 0.42);
    pushCyl(gpuCoolant, 0.065, 0.065, podTopY, 10, gx0 - 0.98, 0.18 + podTopY * 0.5, gz0 + 0.16);
    pushBox(gpuStruct, 1.62, 0.14, 1.24, gx0 - 0.18, podTopY + 0.14, gz0 - 0.12);
    for (const [fx, fz] of [
      [-0.45, -0.32],
      [0.45, -0.32],
      [-0.45, 0.32],
      [0.45, 0.32],
    ] as const) {
      pushCyl(gpuCoolant, 0.24, 0.24, 0.12, 16, gx0 - 0.18 + fx, podTopY + 0.25, gz0 - 0.12 + fz);
    }
    // Adjacent Tesla Megapack Utility Battery Bank along East apron
    for (let mp = 0; mp < 3; mp++) {
      pushBox(gpuWarn, 0.36, 0.44, 0.52, gx0 + 0.95, 0.41, gz0 - 0.54 + mp * 0.58);
    }

    // 8. VINTAGE RACK 3 (Space Facilities & Cryo Tank Farm at [1.45, 0, +2.0]):
    const facStruct: THREE.BufferGeometry[] = [];
    const facProfit: THREE.BufferGeometry[] = [];
    const fx0 = 1.45;
    const fz0 = 2.05;
    pushBox(facStruct, 2.05, 0.14, 1.45, fx0, 0.1, fz0);
    for (let f = 0; f < facStrataCount; f++) {
      pushBox(facProfit, 1.05 - f * 0.12, 0.2, 0.95 - f * 0.1, fx0 - 0.36, 0.27 + f * 0.22, fz0);
    }
    // Twin Cryogenic LOX / LCH4 Horton Spheres + Water-Deluge Tower
    for (const dz of [-0.34, 0.34]) {
      const sph = new THREE.SphereGeometry(0.28, 18, 14);
      sph.translate(fx0 + 0.52, 0.56, fz0 + dz);
      facStruct.push(normGeo(sph));
      sph.dispose();
      pushCyl(facProfit, 0.04, 0.05, 0.34, 8, fx0 + 0.52, 0.28, fz0 + dz);
    }
    pushCyl(facProfit, 0.11, 0.14, 1.25, 12, fx0 - 0.72, 0.74, fz0 - 0.42);

    return {
      railMetalGeo: mergeParts(railMetal),
      railAccentGeo: mergeParts(railAccent),
      driveGearGeo,
      carChassisGeo: mergeParts(carChassis),
      carAccentGeo: mergeParts(carAccent),
      padStructGeo: mergeParts(padStruct),
      padPrimaryGeo: mergeParts(padPrimary),
      padExpendableGeo: mergeParts(padExpendable),
      rapStructGeo: mergeParts(rapStruct),
      rapAccentGeo: mergeParts(rapAccent),
      satStructGeo: mergeParts(satStruct),
      satPrimaryGeo: mergeParts(satPrimary),
      gpuStructGeo: mergeParts(gpuStruct),
      gpuWarnGeo: mergeParts(gpuWarn),
      gpuCoolantGeo: mergeParts(gpuCoolant),
      facStructGeo: mergeParts(facStruct),
      facProfitGeo: mergeParts(facProfit),
    };
  }, [satStrataCount, gpuStrataCount, facStrataCount]);

  useEffect(() => {
    return () => {
      Object.values(geos).forEach((g) => g.dispose());
    };
  }, [geos]);

  const hsBooster = hotspotByPartId.get('stage1_merlin_octaweb');
  const hsRaptor = hotspotByPartId.get('raptor_ffsc_chamber');
  const hsSat = hotspotByPartId.get('sat_phased_array');
  const hsGpu = hotspotByPartId.get('ai_gb300_liquid_rack');

  const bindStationEvents = (hs: S5SceneSpec['drilldown_hotspots'][number] | undefined) => {
    if (!hs) return {};
    const visualTarget =
      VISUAL_LEADER_TARGET_BY_ANCHOR[hs.anchor_part_id] ??
      getS5HotspotLocalAnchor(hs.anchor_part_id, 0, 4);
    const worldFocus = s5LocalToWorld(visualTarget);
    return {
      onPointerOver: (e: { stopPropagation: () => void }) => {
        e.stopPropagation();
        onHoverHotspot(hs.hotspot_id);
        onHoverTelemetry?.({
          id: hs.hotspot_id,
          title: hs.label,
          subtitle: '450ms Blueprint Morph 反向配准工位',
          metricText: '点击执行正交推镜 → 1px 蓝图网格溶出 → 25% 轻拉爆',
          badgeText: 'Blueprint Morph',
          targetLayer: 'S6',
          targetCapsuleId: hs.target_s6_capsule_id,
          drilldownHint: `${SPATIAL_DRILLDOWN_HINT_BY_LAYER.S5} (${hs.label})`,
          worldFocusPoint: worldFocus,
        });
      },
      onPointerOut: (e: { stopPropagation: () => void }) => {
        e.stopPropagation();
        onHoverHotspot(null);
        onHoverTelemetry?.(null);
      },
      onClick: (e: { stopPropagation: () => void }) => {
        e.stopPropagation();
        if (shouldSuppressClick?.()) return;
        onTriggerDrilldown(hs.target_s6_capsule_id);
      },
    };
  };

  return (
    <group>
      {/* Stadium Double-Rail Conveyor Track & ASDS Drone Ship */}
      <DraftingMesh
        geometry={geos.railMetalGeo}
        fillHex={palette.subtleBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.creaseInk}
        outlineThicknessPx={1.1}
      />
      <DraftingMesh
        geometry={geos.railAccentGeo}
        fillHex={palette.primary}
        outlineHex={palette.outlineInk}
        creaseHex={palette.outlineInk}
        outlineThicknessPx={1.1}
      />

      {/* Twin Toothed Conveyor Drive Sprocket Gears */}
      <group ref={northGearRef} position={[TRACK_CX, 0.05, TRACK_CZ - TRACK_HALF_Z]}>
        <DraftingMesh
          geometry={geos.driveGearGeo}
          fillHex={palette.subtleBg}
          outlineHex={palette.outlineInk}
          creaseHex={palette.creaseInk}
          outlineThicknessPx={1.05}
        />
      </group>
      <group ref={southGearRef} position={[TRACK_CX, 0.05, TRACK_CZ + TRACK_HALF_Z]}>
        <DraftingMesh
          geometry={geos.driveGearGeo}
          fillHex={palette.subtleBg}
          outlineHex={palette.outlineInk}
          creaseHex={palette.creaseInk}
          outlineThicknessPx={1.05}
        />
      </group>

      {/* Orbiting Multi-Part Booster Transporter Carriages */}
      <group ref={carriagesRef}>
        {Array.from({ length: carriageCount }).map((_, idx) => (
          <group key={idx}>
            <DraftingMesh
              geometry={geos.carChassisGeo}
              fillHex={palette.surfaceBg}
              outlineHex={palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={1.1}
            />
            <DraftingMesh
              geometry={geos.carAccentGeo}
              fillHex={idx % 2 === 0 ? palette.primary : palette.profit}
              outlineHex={palette.outlineInk}
              creaseHex={palette.outlineInk}
              outlineThicknessPx={1.05}
            />
          </group>
        ))}
      </group>

      {/* Clickable Station 1: Mechazilla Catch Tower + Falcon/Starship Stack */}
      <group {...bindStationEvents(hsBooster)}>
        <DraftingMesh
          geometry={geos.padStructGeo}
          fillHex={palette.surfaceBg}
          outlineHex={palette.outlineInk}
          creaseHex={palette.creaseInk}
          outlineThicknessPx={hoveredHotspotId === hsBooster?.hotspot_id ? 1.8 : 1.2}
        />
        <DraftingMesh
          geometry={geos.padPrimaryGeo}
          fillHex={hoveredHotspotId === hsBooster?.hotspot_id ? palette.warning : palette.primary}
          outlineHex={palette.outlineInk}
          creaseHex={palette.outlineInk}
          outlineThicknessPx={hoveredHotspotId === hsBooster?.hotspot_id ? 1.8 : 1.25}
        />
        <DraftingMesh
          geometry={geos.padExpendableGeo}
          fillHex={palette.danger}
          hatched={true}
          hatchColorHex={palette.outlineInk}
          outlineHex={palette.outlineInk}
          creaseHex={palette.outlineInk}
          outlineThicknessPx={1.2}
        />
      </group>

      {/* Clickable Station 2: Engine Refurbishment Bay + Vertical Raptor 3 Test Stand */}
      <group {...bindStationEvents(hsRaptor)}>
        <DraftingMesh
          geometry={geos.rapStructGeo}
          fillHex={palette.surfaceBg}
          outlineHex={palette.outlineInk}
          creaseHex={palette.creaseInk}
          outlineThicknessPx={hoveredHotspotId === hsRaptor?.hotspot_id ? 1.8 : 1.2}
        />
        <DraftingMesh
          geometry={geos.rapAccentGeo}
          fillHex={hoveredHotspotId === hsRaptor?.hotspot_id ? palette.warning : palette.profit}
          outlineHex={palette.outlineInk}
          creaseHex={palette.outlineInk}
          outlineThicknessPx={hoveredHotspotId === hsRaptor?.hotspot_id ? 1.8 : 1.2}
        />
      </group>

      {/* Clickable Station 3: Stratified Starlink Orbital Vintage Rack + Dual-Wing V3 Hero */}
      <group {...bindStationEvents(hsSat)}>
        <DraftingMesh
          geometry={geos.satStructGeo}
          fillHex={palette.surfaceBg}
          outlineHex={palette.outlineInk}
          creaseHex={palette.creaseInk}
          outlineThicknessPx={hoveredHotspotId === hsSat?.hotspot_id ? 1.8 : 1.2}
        />
        <DraftingMesh
          geometry={geos.satPrimaryGeo}
          fillHex={hoveredHotspotId === hsSat?.hotspot_id ? palette.warning : palette.primary}
          outlineHex={palette.outlineInk}
          creaseHex={palette.outlineInk}
          outlineThicknessPx={hoveredHotspotId === hsSat?.hotspot_id ? 1.8 : 1.25}
        />
      </group>

      {/* Clickable Station 4: Colossus 1GW+ Multi-Strata Liquid-Cooled GB300 Compute Complex */}
      <group {...bindStationEvents(hsGpu)}>
        <DraftingMesh
          geometry={geos.gpuStructGeo}
          fillHex={palette.surfaceBg}
          outlineHex={palette.outlineInk}
          creaseHex={palette.creaseInk}
          outlineThicknessPx={hoveredHotspotId === hsGpu?.hotspot_id ? 1.8 : 1.2}
        />
        <DraftingMesh
          geometry={geos.gpuWarnGeo}
          fillHex={hoveredHotspotId === hsGpu?.hotspot_id ? palette.primary : palette.warning}
          outlineHex={palette.outlineInk}
          creaseHex={palette.outlineInk}
          outlineThicknessPx={hoveredHotspotId === hsGpu?.hotspot_id ? 1.8 : 1.2}
        />
        <DraftingMesh
          geometry={geos.gpuCoolantGeo}
          fillHex={palette.primary}
          outlineHex={palette.outlineInk}
          creaseHex={palette.outlineInk}
          outlineThicknessPx={1.1}
        />
      </group>

      {/* Non-Drilldown Vintage Cohort 3: Space Launch Pads & Cryo Propellant Tank Farm */}
      <DraftingMesh
        geometry={geos.facStructGeo}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.creaseInk}
        outlineThicknessPx={1.15}
      />
      <DraftingMesh
        geometry={geos.facProfitGeo}
        fillHex={palette.profit}
        outlineHex={palette.outlineInk}
        creaseHex={palette.outlineInk}
        outlineThicknessPx={1.15}
      />
    </group>
  );
};

// ============================================================================
// Sub-Scene B: Mixue Planetary Store-Payback Flywheel + DaKa & Cold-Chain Vintage
// ============================================================================

const RetailFlywheelAndSupplyVintageScene: React.FC<SubSceneProps> = ({
  bindings,
  palette,
  animateIdle,
  cadenceSpeed,
  hoveredHotspotId,
  hotspotByPartId,
  onHoverHotspot,
  onTriggerDrilldown,
  onHoverTelemetry,
  shouldSuppressClick,
}) => {
  const mainGearRef = useRef<THREE.Group | null>(null);
  const govGearRef = useRef<THREE.Group | null>(null);
  const kiosksRef = useRef<THREE.Group | null>(null);

  const kioskCount = useMemo(
    () => Math.max(5, Math.min(12, Math.round((bindings.global_active_stores ?? 67443) / 7200))),
    [bindings.global_active_stores],
  );
  const factoryStrata = useMemo(
    () => Math.max(2, Math.min(5, Math.round((bindings.factory_vintage_da_yi ?? 2.87) * 1.15))),
    [bindings.factory_vintage_da_yi],
  );
  const coldStrata = useMemo(
    () => Math.max(2, Math.min(5, Math.round((bindings.cold_chain_vintage_da_yi ?? 2.08) * 1.35))),
    [bindings.cold_chain_vintage_da_yi],
  );

  // Main planetary gear (32 teeth, r=1.62) meshes teeth-to-teeth with Payback Governor Gear (16 teeth, r=0.81) at z = -0.35 - 2.43 = -2.78 -> let's place main at (-3.4, -0.05) with r=1.48 and governor at (-3.4, -2.27) with r=0.74 (exact distance = 2.22u!)
  const MAIN_R = 1.48;
  const GOV_R = 0.74;
  const FLY_CX = -3.4;
  const FLY_CZ = 0.05;
  const GOV_CZ = FLY_CZ - (MAIN_R + GOV_R);

  useFrame((_, delta) => {
    if (!animateIdle) return;
    const dTheta = delta * cadenceSpeed * 0.68;
    if (mainGearRef.current) mainGearRef.current.rotation.y += dTheta;
    // Exact -2.0x mechanical gear-tooth counter-rotation!
    if (govGearRef.current) govGearRef.current.rotation.y -= dTheta * 2.0;
    if (kiosksRef.current) kiosksRef.current.rotation.y += dTheta;
  });

  const geos = useMemo(() => {
    const mainGearGeo = buildSpurGearGeometry(MAIN_R, 32, 0.12, 0.28, 6);
    const govGearGeo = buildSpurGearGeometry(GOV_R, 16, 0.12, 0.16, 4);

    // Hub bearings & outer circular street guide track
    const ringParts: THREE.BufferGeometry[] = [];
    pushCyl(ringParts, 0.32, 0.36, 0.26, 20, FLY_CX, 0.16, FLY_CZ);
    pushCyl(ringParts, 0.18, 0.22, 0.26, 16, FLY_CX, 0.16, GOV_CZ);
    const segs = 40;
    const trackR = 1.88;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const mx = FLY_CX + Math.cos((a0 + a1) * 0.5) * trackR;
      const mz = FLY_CZ + Math.sin((a0 + a1) * 0.5) * trackR;
      const segLen = 2 * trackR * Math.sin(Math.PI / segs) * 1.06;
      pushBox(ringParts, 0.08, 0.07, segLen, mx, 0.06, mz, 0, -(a0 + a1) * 0.5, 0);
    }

    // Miniature Multi-Part Snow King Retail Kiosk riding the flywheel ring
    const kioskWall: THREE.BufferGeometry[] = [];
    const kioskAwning: THREE.BufferGeometry[] = [];
    pushBox(kioskWall, 0.34, 0.3, 0.28, 0, 0.18, 0);
    pushBox(kioskAwning, 0.38, 0.06, 0.14, 0, 0.3, 0.14, 0.22, 0, 0);
    pushCyl(kioskAwning, 0.065, 0.05, 0.15, 10, 0, 0.41, 0); // miniature rooftop cup emblem

    // HERO STATION 1 (`store_front_ice_bar` at [-3.4, 1.15, +0.6]):
    // Elevated Dual-Storefront Cutaway Comparison Pavilion (28 sqm Standard County Kiosk vs High-Rent Tier-1 Facade!)
    const stStruct: THREE.BufferGeometry[] = [];
    const stPrimary: THREE.BufferGeometry[] = [];
    const stHighRent: THREE.BufferGeometry[] = [];
    const sx = -3.4;
    const sz = 0.6;
    // Elevated bridge deck straddling the front of the flywheel ring
    pushBox(stStruct, 1.78, 0.12, 1.06, sx, 0.56, sz);
    pushBox(stStruct, 0.1, 0.54, 0.1, sx - 0.78, 0.29, sz - 0.42);
    pushBox(stStruct, 0.1, 0.54, 0.1, sx + 0.78, 0.29, sz - 0.42);
    pushBox(stStruct, 0.1, 0.54, 0.1, sx - 0.78, 0.29, sz + 0.42);
    pushBox(stStruct, 0.1, 0.54, 0.1, sx + 0.78, 0.29, sz + 0.42);

    // Left Half: 28 sqm High-Efficiency County Standard Cutaway Store (Snow King awning + soft-serve + cold room)
    pushBox(stStruct, 0.78, 0.68, 0.07, sx - 0.42, 0.96, sz - 0.44);
    pushBox(stStruct, 0.07, 0.68, 0.88, sx - 0.78, 0.96, sz);
    pushBox(stPrimary, 0.82, 0.18, 0.12, sx - 0.42, 1.25, sz + 0.4); // signboard fascia
    pushBox(stPrimary, 0.84, 0.06, 0.3, sx - 0.42, 1.12, sz + 0.52, 0.24, 0, 0); // cantilevered striped awning
    pushBox(stPrimary, 0.62, 0.26, 0.24, sx - 0.4, 0.75, sz + 0.22); // front pickup ice-bar
    pushBox(stStruct, 0.22, 0.34, 0.2, sx - 0.56, 1.04, sz + 0.22); // twin-spout ice cream machine
    pushBox(stPrimary, 0.58, 0.48, 0.26, sx - 0.42, 0.86, sz - 0.22); // rear Daka cold storage

    // Right Half: High-Rent Tier-1 Lounge Facade (crimson hatched floor & idle seating contrast!)
    pushBox(stHighRent, 0.76, 0.08, 0.86, sx + 0.42, 0.66, sz);
    pushBox(stStruct, 0.76, 0.68, 0.07, sx + 0.42, 0.96, sz - 0.44);
    pushBox(stHighRent, 0.76, 0.16, 0.1, sx + 0.42, 1.24, sz + 0.4);
    for (const tz of [-0.14, 0.22]) {
      pushCyl(stHighRent, 0.15, 0.15, 0.04, 12, sx + 0.42, 0.86, sz + tz);
      pushCyl(stStruct, 0.035, 0.05, 0.16, 8, sx + 0.42, 0.76, sz + tz);
    }

    // HERO STATION 2 (`cup_fresh_fruit_syrup` at [1.8, 1.45, -1.1]):
    // DaKa International 6-Base Sawtooth Smart Factory Cohort Rack + 4 Stainless Silos + Cutaway Beverage Cup Tower!
    const dkStruct: THREE.BufferGeometry[] = [];
    const dkPrimary: THREE.BufferGeometry[] = [];
    const dkProfit: THREE.BufferGeometry[] = [];
    const dx0 = 1.8;
    const dz0 = -1.1;
    pushBox(dkStruct, 2.55, 0.16, 1.95, dx0, 0.1, dz0);

    // Stratified Sawtooth Factory Production Tiers (scaling with factory_vintage_da_yi)
    const facTopY = 0.18 + factoryStrata * 0.26;
    for (let f = 0; f < factoryStrata; f++) {
      pushBox(dkStruct, 1.56, 0.2, 1.32, dx0 - 0.36, 0.28 + f * 0.26, dz0 + 0.12);
    }
    pushSawtoothBay(dkPrimary, 1.56, 3, 0.28, 1.32, dx0 - 0.36, facTopY, dz0 + 0.12);

    // 4 Stainless Fermentation / Fruit-Syrup Extraction Silos + Overhead Pipe Bridge
    for (let s = 0; s < 4; s++) {
      const siloX = dx0 - 0.92 + s * 0.42;
      pushCyl(dkStruct, 0.15, 0.15, 1.18, 14, siloX, 0.76, dz0 - 0.68);
      pushCyl(dkProfit, 0.04, 0.15, 0.16, 14, siloX, 1.43, dz0 - 0.68);
    }
    pushBox(dkProfit, 1.65, 0.07, 0.09, dx0 - 0.28, 1.24, dz0 - 0.68);

    // Architectural Cutaway 6.4-Yuan Beverage Cup & Dosing Tower centered at [1.8 + 0.62, y, -1.1 + 0.1]!
    const cupX = dx0 + 0.68;
    const cupZ = dz0 + 0.14;
    pushCyl(dkStruct, 0.44, 0.5, 0.28, 18, cupX, 0.32, cupZ);
    // Tapered PP Cup Body + Layered Fruit-Tea Band + Heat-Seal Rim + Angled Straw!
    pushLathe(
      dkStruct,
      [
        [0.0, 0.46],
        [0.29, 0.46],
        [0.34, 0.92],
        [0.41, 1.62],
        [0.46, 1.64],
        [0.46, 1.71],
        [0.0, 1.71],
      ],
      24,
      cupX,
      0,
      cupZ,
    );
    // Mid-cup Daka fruit-syrup value collar + angled drinking straw
    pushCyl(dkProfit, 0.385, 0.355, 0.36, 24, cupX, 1.18, cupZ);
    pushCyl(dkPrimary, 0.055, 0.055, 0.68, 12, cupX + 0.12, 1.96, cupZ, 0.12, 0, -0.24);

    // VINTAGE COHORT 2: Shangdao 31+9 Automated High-Bay Cold-Chain Warehouse + Refrigerated Trucks ([4.1, 0, +1.0])
    const ccStruct: THREE.BufferGeometry[] = [];
    const ccProfit: THREE.BufferGeometry[] = [];
    const cx0 = 4.1;
    const cz0 = 1.05;
    pushBox(ccStruct, 2.35, 0.15, 2.05, cx0, 0.1, cz0);
    const coldTopY = 0.18 + coldStrata * 0.28;
    for (let c = 0; c < coldStrata; c++) {
      pushBox(ccStruct, 1.72, 0.22, 1.22, cx0, 0.29 + c * 0.28, cz0 - 0.22);
      pushBox(ccProfit, 1.76, 0.05, 1.26, cx0, 0.41 + c * 0.28, cz0 - 0.22);
    }
    // Rooftop refrigeration condenser units
    for (const ox of [-0.48, 0, 0.48]) {
      pushBox(ccProfit, 0.34, 0.22, 0.42, cx0 + ox, coldTopY + 0.14, cz0 - 0.22);
    }
    // 3 Insulated Loading-Dock Canopies + 2 Cab-Over Refrigerated Cold-Chain Delivery Trucks!
    for (const dockX of [-0.52, 0, 0.52]) {
      pushBox(ccProfit, 0.34, 0.34, 0.12, cx0 + dockX, 0.35, cz0 + 0.42);
    }
    for (const tx of [-0.46, 0.42]) {
      const ux = cx0 + tx;
      const uz = cz0 + 0.72;
      // Insulated reefer cargo box + cab + 4 wheel housings
      pushBox(ccStruct, 0.32, 0.32, 0.48, ux, 0.38, uz - 0.06);
      pushBox(ccProfit, 0.3, 0.24, 0.2, ux, 0.34, uz + 0.29);
      pushBox(ccProfit, 0.18, 0.08, 0.1, ux, 0.52, uz - 0.26); // nose chiller unit
      for (const [wx, wz] of [
        [-0.15, -0.18],
        [0.15, -0.18],
        [-0.15, 0.24],
        [0.15, 0.24],
      ] as const) {
        pushCyl(ccProfit, 0.06, 0.06, 0.05, 10, ux + wx, 0.22, uz + wz, 0, 0, Math.PI / 2);
      }
    }

    return {
      mainGearGeo,
      govGearGeo,
      ringGeo: mergeParts(ringParts),
      kioskWallGeo: mergeParts(kioskWall),
      kioskAwningGeo: mergeParts(kioskAwning),
      stStructGeo: mergeParts(stStruct),
      stPrimaryGeo: mergeParts(stPrimary),
      stHighRentGeo: mergeParts(stHighRent),
      dkStructGeo: mergeParts(dkStruct),
      dkPrimaryGeo: mergeParts(dkPrimary),
      dkProfitGeo: mergeParts(dkProfit),
      ccStructGeo: mergeParts(ccStruct),
      ccProfitGeo: mergeParts(ccProfit),
    };
  }, [factoryStrata, coldStrata, FLY_CX, FLY_CZ, GOV_CZ, MAIN_R, GOV_R]);

  useEffect(() => {
    return () => {
      Object.values(geos).forEach((g) => g.dispose());
    };
  }, [geos]);

  const hsStore = hotspotByPartId.get('store_front_ice_bar');
  const hsCup = hotspotByPartId.get('cup_fresh_fruit_syrup');

  const bindStationEvents = (hs: S5SceneSpec['drilldown_hotspots'][number] | undefined) => {
    if (!hs) return {};
    const visualTarget =
      VISUAL_LEADER_TARGET_BY_ANCHOR[hs.anchor_part_id] ??
      getS5HotspotLocalAnchor(hs.anchor_part_id, 0, 4);
    const worldFocus = s5LocalToWorld(visualTarget);
    return {
      onPointerOver: (e: { stopPropagation: () => void }) => {
        e.stopPropagation();
        onHoverHotspot(hs.hotspot_id);
        onHoverTelemetry?.({
          id: hs.hotspot_id,
          title: hs.label,
          subtitle: '450ms Blueprint Morph 反向配准工位',
          metricText: '点击执行正交推镜 → 1px 蓝图网格溶出 → 25% 轻拉爆',
          badgeText: 'Blueprint Morph',
          targetLayer: 'S6',
          targetCapsuleId: hs.target_s6_capsule_id,
          drilldownHint: `${SPATIAL_DRILLDOWN_HINT_BY_LAYER.S5} (${hs.label})`,
          worldFocusPoint: worldFocus,
        });
      },
      onPointerOut: (e: { stopPropagation: () => void }) => {
        e.stopPropagation();
        onHoverHotspot(null);
        onHoverTelemetry?.(null);
      },
      onClick: (e: { stopPropagation: () => void }) => {
        e.stopPropagation();
        if (shouldSuppressClick?.()) return;
        onTriggerDrilldown(hs.target_s6_capsule_id);
      },
    };
  };

  return (
    <group>
      {/* Flywheel Hub Bearings & Outer Circular Street Track */}
      <DraftingMesh
        geometry={geos.ringGeo}
        fillHex={palette.subtleBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.creaseInk}
        outlineThicknessPx={1.1}
      />

      {/* 32-Tooth Planetary Store-Expansion Spur Gear */}
      <group ref={mainGearRef} position={[FLY_CX, 0.06, FLY_CZ]}>
        <DraftingMesh
          geometry={geos.mainGearGeo}
          fillHex={palette.primarySoft}
          outlineHex={palette.outlineInk}
          creaseHex={palette.primary}
          outlineThicknessPx={1.15}
        />
      </group>

      {/* Meshed 16-Tooth Lagged-Payback (t-1) Governor Gear */}
      <group ref={govGearRef} position={[FLY_CX, 0.06, GOV_CZ]} rotation={[0, Math.PI / 16, 0]}>
        <DraftingMesh
          geometry={geos.govGearGeo}
          fillHex={palette.profitSoft}
          outlineHex={palette.outlineInk}
          creaseHex={palette.profit}
          outlineThicknessPx={1.15}
        />
      </group>

      {/* Orbiting Multi-Part Snow King Retail Kiosks */}
      <group ref={kiosksRef} position={[FLY_CX, 0.04, FLY_CZ]}>
        {Array.from({ length: kioskCount }).map((_, idx) => {
          const ang = (idx / kioskCount) * Math.PI * 2;
          const rx = Math.cos(ang) * 1.88;
          const rz = Math.sin(ang) * 1.88;
          return (
            <group key={idx} position={[rx, 0, rz]} rotation={[0, -ang + Math.PI / 2, 0]}>
              <DraftingMesh
                geometry={geos.kioskWallGeo}
                fillHex={palette.surfaceBg}
                outlineHex={palette.outlineInk}
                creaseHex={palette.creaseInk}
                outlineThicknessPx={1.05}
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

      {/* Clickable Station 1: Dual-Storefront Cutaway Comparison Pavilion (28 sqm Standard vs High-Rent) */}
      <group {...bindStationEvents(hsStore)}>
        <DraftingMesh
          geometry={geos.stStructGeo}
          fillHex={palette.surfaceBg}
          outlineHex={palette.outlineInk}
          creaseHex={palette.creaseInk}
          outlineThicknessPx={hoveredHotspotId === hsStore?.hotspot_id ? 1.8 : 1.2}
        />
        <DraftingMesh
          geometry={geos.stPrimaryGeo}
          fillHex={hoveredHotspotId === hsStore?.hotspot_id ? palette.warning : palette.primary}
          outlineHex={palette.outlineInk}
          creaseHex={palette.outlineInk}
          outlineThicknessPx={hoveredHotspotId === hsStore?.hotspot_id ? 1.8 : 1.2}
        />
        <DraftingMesh
          geometry={geos.stHighRentGeo}
          fillHex={palette.danger}
          hatched={true}
          hatchColorHex={palette.outlineInk}
          outlineHex={palette.outlineInk}
          creaseHex={palette.outlineInk}
          outlineThicknessPx={1.15}
        />
      </group>

      {/* Clickable Station 2: DaKa 6-Base Sawtooth Smart Factory + Stainless Silos + Cutaway Cup Tower */}
      <group {...bindStationEvents(hsCup)}>
        <DraftingMesh
          geometry={geos.dkStructGeo}
          fillHex={palette.surfaceBg}
          outlineHex={palette.outlineInk}
          creaseHex={palette.creaseInk}
          outlineThicknessPx={hoveredHotspotId === hsCup?.hotspot_id ? 1.8 : 1.2}
        />
        <DraftingMesh
          geometry={geos.dkPrimaryGeo}
          fillHex={hoveredHotspotId === hsCup?.hotspot_id ? palette.warning : palette.primary}
          outlineHex={palette.outlineInk}
          creaseHex={palette.outlineInk}
          outlineThicknessPx={hoveredHotspotId === hsCup?.hotspot_id ? 1.8 : 1.2}
        />
        <DraftingMesh
          geometry={geos.dkProfitGeo}
          fillHex={palette.profit}
          outlineHex={palette.outlineInk}
          creaseHex={palette.outlineInk}
          outlineThicknessPx={1.15}
        />
      </group>

      {/* Vintage Cohort 2: Shangdao 31+9 High-Bay Cold-Chain AS/RS Warehouse + Refrigerated Trucks */}
      <DraftingMesh
        geometry={geos.ccStructGeo}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.creaseInk}
        outlineThicknessPx={1.15}
      />
      <DraftingMesh
        geometry={geos.ccProfitGeo}
        fillHex={palette.profit}
        outlineHex={palette.outlineInk}
        creaseHex={palette.outlineInk}
        outlineThicknessPx={1.15}
      />
    </group>
  );
};
