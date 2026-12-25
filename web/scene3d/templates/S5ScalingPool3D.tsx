import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useFrame, useThree } from '@react-three/fiber';
import { z } from 'zod';
import {
  S5ScalingSceneSchema,
  S5StationArchetype,
} from '../../../src/schema/scene.js';
import {
  getS5HotspotLocalAnchor,
  S5_ROOT_OFFSET_Y,
  S5_ROOT_ROTATION_Y,
  s5LocalToWorld,
} from '../../../src/stage2/s5Anchors.js';
import { ThemePalette } from '../../lib/colorTokens.js';
import { DraftingMesh } from '../materials/DraftingMesh.js';
import {
  getSpatialDrilldownHint,
  StageHoverTelemetry,
} from '../interactionContract.js';
import type { UiLang } from '../../i18n/uiStrings.js';

type S5SceneSpec = z.infer<typeof S5ScalingSceneSchema>;
type S5HotspotSpec = S5SceneSpec['drilldown_hotspots'][number];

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
  readonly lang?: UiLang;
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

function pushStrut(
  list: THREE.BufferGeometry[],
  p0: readonly [number, number, number],
  p1: readonly [number, number, number],
  radius: number,
): void {
  const v0 = new THREE.Vector3(p0[0], p0[1], p0[2]);
  const v1 = new THREE.Vector3(p1[0], p1[1], p1[2]);
  const dir = v1.clone().sub(v0);
  const len = dir.length();
  if (len < 1e-4) return;
  const g = new THREE.CylinderGeometry(radius, radius, len, 6);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize(),
  );
  const mid = v0.add(v1).multiplyScalar(0.5);
  const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(mat);
  list.push(normGeo(g));
  g.dispose();
}

function pushSphere(
  list: THREE.BufferGeometry[],
  radius: number,
  x: number,
  y: number,
  z: number,
  wSegs: number = 18,
  hSegs: number = 14,
): void {
  const g = new THREE.SphereGeometry(radius, wSegs, hSegs);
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
    shape.lineTo(sx + step * 0.2, toothH);
    shape.lineTo(sx + step, 0);
  }
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: depthZ, bevelEnabled: false });
  g.translate(x, yBase, z - depthZ * 0.5);
  list.push(normGeo(g));
  g.dispose();
}

function pushBarrelVault(
  list: THREE.BufferGeometry[],
  spanX: number,
  archH: number,
  depthZ: number,
  x: number,
  yBase: number,
  z: number,
): void {
  const shape = new THREE.Shape();
  const half = spanX * 0.5;
  shape.moveTo(-half, 0);
  const segs = 12;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    shape.lineTo(-half + t * spanX, Math.sin(t * Math.PI) * archH);
  }
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: depthZ, bevelEnabled: false });
  g.translate(x, yBase, z - depthZ * 0.5);
  list.push(normGeo(g));
  g.dispose();
}

function pushPitchedGable(
  list: THREE.BufferGeometry[],
  spanX: number,
  ridgeH: number,
  depthZ: number,
  x: number,
  yBase: number,
  z: number,
): void {
  const shape = new THREE.Shape();
  shape.moveTo(-spanX * 0.5, 0);
  shape.lineTo(0, ridgeH);
  shape.lineTo(spanX * 0.5, 0);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: depthZ, bevelEnabled: false });
  g.translate(x, yBase, z - depthZ * 0.5);
  list.push(normGeo(g));
  g.dispose();
}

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

  const bore = new THREE.Path();
  bore.absarc(0, 0, innerBoreR, 0, Math.PI * 2, true);
  shape.holes.push(bore);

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

function mergePartsOpt(parts: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0]!;
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergePartsOpt(parts) ?? normGeo(new THREE.BoxGeometry(0.001, 0.001, 0.001));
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

function sampleStadiumOvalTrack(
  tNorm: number,
  cx: number,
  cz: number,
  radius: number,
  halfStraightZ: number,
): { readonly x: number; readonly z: number; readonly rotY: number } {
  const straightLen = halfStraightZ * 2;
  const arcLen = Math.PI * radius;
  const totalLen = Math.max(1e-4, 2 * straightLen + 2 * arcLen);
  let s = (((tNorm % 1) + 1) % 1) * totalLen;

  if (s < straightLen) {
    return { x: cx + radius, z: cz - halfStraightZ + s, rotY: 0 };
  }
  s -= straightLen;

  if (s < arcLen) {
    const phi = s / radius;
    return {
      x: cx + Math.cos(phi) * radius,
      z: cz + halfStraightZ + Math.sin(phi) * radius,
      rotY: Math.atan2(-Math.sin(phi), Math.cos(phi)),
    };
  }
  s -= arcLen;

  if (s < straightLen) {
    return { x: cx - radius, z: cz + halfStraightZ - s, rotY: Math.PI };
  }
  s -= straightLen;

  const phi = Math.PI + s / radius;
  return {
    x: cx + Math.cos(phi) * radius,
    z: cz - halfStraightZ + Math.sin(phi) * radius,
    rotY: Math.atan2(-Math.sin(phi), Math.cos(phi)),
  };
}

// ============================================================================
// Generalized Station Archetype & Pill Solver (A-01: ZERO Hardcoded Part IDs!)
// ============================================================================

const AEROSPACE_ARCHETYPE_CYCLE: readonly S5StationArchetype[] = [
  'launch_catch_conveyor',
  'orbital_dispenser_rack',
  'engine_test_cell',
  'liquid_ai_compute_hall',
];

const RETAIL_ARCHETYPE_CYCLE: readonly S5StationArchetype[] = [
  'planetary_retail_flywheel',
  'smart_syrup_megafactory',
  'cold_chain_asrs_hub',
];

export function resolveS5StationArchetype(
  hs: S5HotspotSpec,
  templateId: S5SceneSpec['template_id'],
  index: number,
): S5StationArchetype {
  if (hs.station_archetype) return hs.station_archetype;
  const cycle =
    templateId === 'fleet_turnaround_and_vintage_pool_3d'
      ? AEROSPACE_ARCHETYPE_CYCLE
      : RETAIL_ARCHETYPE_CYCLE;
  return cycle[index % cycle.length]!;
}

function defaultLeaderOffsetForArchetype(
  archetype: S5StationArchetype,
): readonly [number, number, number] {
  switch (archetype) {
    case 'launch_catch_conveyor':
      return [0, 0.35, 0];
    case 'engine_test_cell':
      return [0, 0.48, 0];
    case 'orbital_dispenser_rack':
      return [0, 0.25, 0];
    case 'liquid_ai_compute_hall':
      return [-0.1, -0.35, -0.05];
    case 'planetary_retail_flywheel':
      return [-0.22, -0.05, 0.08];
    case 'smart_syrup_megafactory':
      return [0.64, 0.05, 0.14];
    case 'cold_chain_asrs_hub':
      return [0, 0.25, 0];
  }
}

function computeDefaultPillOffsetUv(
  anchor: readonly [number, number, number],
  index: number,
  total: number,
): readonly [number, number] {
  // Deterministic alternating above/below offsets so arbitrary N hotspots stay crisp & readable
  const isTopRow = anchor[2] < -0.2 || (Math.abs(anchor[2]) <= 0.2 && index % 2 === 1);
  const horizNudge =
    total <= 1 ? 0 : anchor[0] < -1.5 ? -0.08 : anchor[0] > 1.5 ? 0.05 : 0.0;
  return [horizNudge, isTopRow ? -0.155 : 0.175];
}

function estimateReticlePillWidthPx(label: string): number {
  let width = 36;
  for (const ch of label) {
    width += ch.charCodeAt(0) > 255 ? 12.2 : 7.0;
  }
  return Math.ceil(width);
}

interface RawHotspotProjection {
  readonly hotspotId: string;
  readonly label: string;
  readonly targetCapsuleId: string;
  readonly rawUv: readonly [number, number];
  readonly preferredOffsetUv: readonly [number, number];
}

function resolveNonCollidingHotspotUvs(
  rawItems: readonly RawHotspotProjection[],
  viewportW: number,
  viewportH: number,
): ProjectedDrilldownHotspot[] {
  const W = Math.max(480, viewportW);
  const H = Math.max(360, viewportH);
  const pillH = 30;
  const padX = 14;
  const padY = 10;

  const boxes = rawItems.map((it) => {
    const wPx = estimateReticlePillWidthPx(it.label);
    const maxAnchorX = Math.max(48, Math.min(W - 190, W - wPx + 4));
    const minAnchorX = 48;
    const minAnchorY = 104;
    const maxAnchorY = H - 48;

    const desiredX = (it.rawUv[0] + it.preferredOffsetUv[0]) * W;
    const desiredY = (it.rawUv[1] + it.preferredOffsetUv[1]) * H;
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
// Parametric Multi-Part Architectural Station Builders (MAJ-9 S3-Grade Craft!)
// Every station builds in local coordinates centered at (0, 0, 0) so placing
// it at `getS5HotspotLocalAnchor` guarantees 0.00px alignment for ANY Pack!
// ============================================================================

interface StationGeometryBundle {
  readonly paperGeo: THREE.BufferGeometry | null;
  readonly steelGeo: THREE.BufferGeometry | null;
  readonly carbonGeo: THREE.BufferGeometry | null;
  readonly primaryGeo: THREE.BufferGeometry | null;
  readonly secondaryAccentGeo: THREE.BufferGeometry | null;
  readonly hatchedDangerGeo: THREE.BufferGeometry | null;
  readonly fineTrussGeo: THREE.BufferGeometry | null;
  readonly secondaryTone: 'profit' | 'warning';
  readonly dispose: () => void;
}

function finalizeStationBundle(
  buckets: {
    paper: THREE.BufferGeometry[];
    steel: THREE.BufferGeometry[];
    carbon: THREE.BufferGeometry[];
    primary: THREE.BufferGeometry[];
    secondaryAccent: THREE.BufferGeometry[];
    hatchedDanger: THREE.BufferGeometry[];
    fineTruss: THREE.BufferGeometry[];
  },
  secondaryTone: 'profit' | 'warning',
): StationGeometryBundle {
  const paperGeo = mergePartsOpt(buckets.paper);
  const steelGeo = mergePartsOpt(buckets.steel);
  const carbonGeo = mergePartsOpt(buckets.carbon);
  const primaryGeo = mergePartsOpt(buckets.primary);
  const secondaryAccentGeo = mergePartsOpt(buckets.secondaryAccent);
  const hatchedDangerGeo = mergePartsOpt(buckets.hatchedDanger);
  const fineTrussGeo = mergePartsOpt(buckets.fineTruss);
  return {
    paperGeo,
    steelGeo,
    carbonGeo,
    primaryGeo,
    secondaryAccentGeo,
    hatchedDangerGeo,
    fineTrussGeo,
    secondaryTone,
    dispose: () => {
      paperGeo?.dispose();
      steelGeo?.dispose();
      carbonGeo?.dispose();
      primaryGeo?.dispose();
      secondaryAccentGeo?.dispose();
      hatchedDangerGeo?.dispose();
      fineTrussGeo?.dispose();
    },
  };
}

function buildStationCadByArchetype(
  archetype: S5StationArchetype,
  strataCount: number,
): StationGeometryBundle {
  const b = {
    paper: [] as THREE.BufferGeometry[],
    steel: [] as THREE.BufferGeometry[],
    carbon: [] as THREE.BufferGeometry[],
    primary: [] as THREE.BufferGeometry[],
    secondaryAccent: [] as THREE.BufferGeometry[],
    hatchedDanger: [] as THREE.BufferGeometry[],
    fineTruss: [] as THREE.BufferGeometry[],
  };

  if (archetype === 'launch_catch_conveyor') {
    // Concrete orbital launch mount + flame deflector trench + water deluge manifolds
    pushBox(b.paper, 1.56, 0.16, 1.38, -0.18, 0.08, 0.08);
    pushBox(b.carbon, 0.92, 0.14, 0.56, 0.0, 0.15, 0.0, 0, 0, 0.18); // angled flame trench chute
    pushCyl(b.steel, 0.52, 0.62, 0.36, 16, 0, 0.28, 0);
    for (let leg = 0; leg < 6; leg++) {
      const a = (leg / 6) * Math.PI * 2;
      pushCyl(b.steel, 0.06, 0.075, 0.42, 8, Math.cos(a) * 0.48, 0.24, Math.sin(a) * 0.48);
    }
    // Deluge water manifold ring
    pushCyl(b.primary, 0.045, 0.045, 0.9, 8, 0.52, 0.24, -0.34, 0, 0, Math.PI / 2);

    // Mechazilla 4-column X-braced lattice tower (`x = -0.66, z = 0.22`)
    const tx = -0.66;
    const tz = 0.22;
    const th = 3.05;
    for (const dx of [-0.22, 0.22]) {
      for (const dz of [-0.22, 0.22]) {
        pushBox(b.steel, 0.065, th, 0.065, tx + dx, 0.08 + th * 0.5, tz + dz);
      }
    }
    for (let tier = 0; tier < 7; tier++) {
      const ty = 0.28 + tier * 0.42;
      pushBox(b.steel, 0.48, 0.04, 0.48, tx, ty, tz);
      pushStrut(b.fineTruss, [tx - 0.22, ty, tz + 0.22], [tx + 0.22, ty + 0.42, tz + 0.22], 0.022);
      pushStrut(b.fineTruss, [tx + 0.22, ty, tz + 0.22], [tx - 0.22, ty + 0.42, tz + 0.22], 0.022);
      pushStrut(b.fineTruss, [tx - 0.22, ty, tz - 0.22], [tx + 0.22, ty + 0.42, tz - 0.22], 0.022);
      pushStrut(b.fineTruss, [tx + 0.22, ty, tz - 0.22], [tx - 0.22, ty + 0.42, tz - 0.22], 0.022);
    }
    // Chopstick catch carriage + cryo umbilical swing arm
    pushBox(b.primary, 0.88, 0.075, 0.075, -0.26, 1.78, -0.18);
    pushBox(b.primary, 0.88, 0.075, 0.075, -0.26, 1.78, 0.22);
    pushBox(b.secondaryAccent, 0.68, 0.05, 0.06, -0.34, 2.38, 0.08);

    // Multi-stage reusable booster + Octaweb nozzles + grid fins + folded legs + Stage 2 + Ogive Fairing
    for (let n = 0; n < 5; n++) {
      const a = (n / 5) * Math.PI * 2;
      pushLathe(
        b.carbon,
        [
          [0.055, 0.36],
          [0.035, 0.48],
        ],
        10,
        Math.cos(a) * 0.12,
        0,
        Math.sin(a) * 0.12,
      );
    }
    pushLathe(
      b.primary,
      [
        [0.0, 0.46],
        [0.25, 0.46],
        [0.215, 0.58],
        [0.215, 1.85],
        [0.0, 1.85],
      ],
      24,
      0,
      0,
      0,
    );
    for (let f = 0; f < 4; f++) {
      const fa = (f / 4) * Math.PI * 2 + Math.PI / 4;
      pushBox(b.steel, 0.16, 0.035, 0.13, Math.cos(fa) * 0.28, 1.76, Math.sin(fa) * 0.28, 0, -fa, 0);
      pushBox(b.carbon, 0.055, 0.48, 0.08, Math.cos(fa) * 0.23, 0.74, Math.sin(fa) * 0.23, 0, -fa, 0);
    }
    pushCyl(b.hatchedDanger, 0.21, 0.21, 0.48, 24, 0, 2.1, 0);
    pushLathe(
      b.paper,
      [
        [0.0, 2.34],
        [0.255, 2.38],
        [0.255, 2.68],
        [0.175, 2.94],
        [0.0, 3.16],
      ],
      24,
      0,
      0,
      0,
    );
    return finalizeStationBundle(b, 'warning');
  }

  if (archetype === 'engine_test_cell') {
    // Open Structural Steel A-Frame Test Stand + Concrete Flame Trench + Twin Vertical Cryo Run-Tanks!
    pushBox(b.paper, 2.05, 0.18, 1.56, 0, 0.09, 0);
    // Concrete flame deflector trench + sloped blast chute exiting rear-right
    pushBox(b.carbon, 0.92, 0.26, 0.94, 0, 0.24, 0);
    pushBox(b.steel, 0.88, 0.12, 0.72, 0.12, 0.26, 0.42, 0.42, 0, 0);
    // Canted A-Frame Structural Steel Legs (4 inclined beams + mid work platform + overhead thrust crown)
    const baseSpanX = 0.66;
    const baseSpanZ = 0.52;
    const topSpanX = 0.42;
    const topSpanZ = 0.36;
    const standH = 2.08;
    const legPairs: ReadonlyArray<readonly [[number, number, number], [number, number, number]]> = [
      [[-baseSpanX, 0.18, -baseSpanZ], [-topSpanX, standH, -topSpanZ]],
      [[baseSpanX, 0.18, -baseSpanZ], [topSpanX, standH, -topSpanZ]],
      [[-baseSpanX, 0.18, baseSpanZ], [-topSpanX, standH, topSpanZ]],
      [[baseSpanX, 0.18, baseSpanZ], [topSpanX, standH, topSpanZ]],
    ];
    for (const [p0, p1] of legPairs) {
      pushStrut(b.steel, p0, p1, 0.048);
    }
    // Mid-level inspection catwalk & cross-bracing trusses
    pushBox(b.steel, 1.18, 0.06, 0.94, 0, 1.12, 0);
    pushStrut(b.fineTruss, [-baseSpanX, 0.24, baseSpanZ], [0.49, 1.12, 0.44], 0.022);
    pushStrut(b.fineTruss, [baseSpanX, 0.24, baseSpanZ], [-0.49, 1.12, 0.44], 0.022);
    pushStrut(b.fineTruss, [-0.49, 1.12, -0.44], [topSpanX, standH, -topSpanZ], 0.022);
    pushStrut(b.fineTruss, [0.49, 1.12, -0.44], [-topSpanX, standH, -topSpanZ], 0.022);
    // Overhead thrust mount & bridge crane trolley
    pushBox(b.steel, 1.02, 0.12, 0.86, 0, standH + 0.06, 0);
    pushBox(b.secondaryAccent, 0.24, 0.14, 0.92, 0, standH + 0.16, 0);

    // Twin Vertical Cryogenic LOX / LCH4 Run-Tanks flanking the A-frame with hemispherical caps & feed manifolds!
    for (const [tx, isLox] of [[-0.86, true], [0.86, false]] as const) {
      pushCyl(b.steel, 0.19, 0.19, 1.18, 16, tx, 0.92, -0.34);
      pushSphere(b.steel, 0.19, tx, 1.51, -0.34, 14, 10);
      pushSphere(b.steel, 0.19, tx, 0.34, -0.34, 14, 10);
      pushCyl(b.carbon, 0.16, 0.21, 0.22, 12, tx, 0.26, -0.34);
      // Overhead cryogenic transfer manifold feeding straight into Raptor powerhead!
      pushStrut(b.fineTruss, [tx, 1.66, -0.34], [tx * 0.36, 1.72, -0.04], 0.032);
      if (isLox) {
        pushCyl(b.primary, 0.205, 0.205, 0.12, 16, tx, 1.24, -0.34);
      } else {
        pushCyl(b.secondaryAccent, 0.205, 0.205, 0.12, 16, tx, 1.24, -0.34);
      }
    }

    // Suspended Multi-Part Parabolic Raptor 3 Engine (Nozzle + Stiffening Rings + Throat + Twin Turbopumps)
    pushLathe(
      b.steel,
      [
        [0.0, 0.42],
        [0.39, 0.42],
        [0.34, 0.72],
        [0.22, 0.96],
        [0.14, 1.16],
        [0.24, 1.38],
        [0.26, 1.56],
        [0.0, 1.56],
      ],
      28,
      0,
      0,
      0,
    );
    pushCyl(b.carbon, 0.35, 0.35, 0.05, 24, 0, 0.68, 0);
    pushCyl(b.carbon, 0.28, 0.28, 0.05, 24, 0, 0.88, 0);
    // Twin angled turbopump volute housings + regenerative cooling downcomers
    pushCyl(b.secondaryAccent, 0.135, 0.135, 0.34, 16, -0.19, 1.66, 0.04, 0, 0, 0.22);
    pushCyl(b.primary, 0.13, 0.13, 0.32, 16, 0.19, 1.65, 0.04, 0, 0, -0.22);
    pushStrut(b.fineTruss, [-0.26, 1.54, 0.12], [-0.22, 0.84, 0.14], 0.028);
    pushStrut(b.fineTruss, [0.26, 1.54, 0.12], [0.22, 0.84, 0.14], 0.028);
    return finalizeStationBundle(b, 'profit');
  }

  if (archetype === 'orbital_dispenser_rack') {
    // Open Steel Truss Uprights + Robotic Dispenser Rail + Multi-Winged V3 Satellite Stack + Hero Spacecraft!
    const strata = Math.max(2, Math.min(5, strataCount));
    const topY = 0.44 + strata * 0.32;
    pushBox(b.paper, 2.38, 0.18, 1.92, 0, 0.09, 0);

    // 4 Corner Steel Truss Uprights with Diagonal X-Bracing
    for (const dx of [-0.98, 0.98]) {
      for (const dz of [-0.78, 0.78]) {
        pushBox(b.steel, 0.075, topY + 0.18, 0.075, dx, 0.14 + (topY + 0.18) * 0.5, dz);
      }
    }
    for (let s = 0; s < strata; s++) {
      const y0 = 0.24 + s * 0.32;
      const y1 = y0 + 0.32;
      pushStrut(b.fineTruss, [-0.98, y0, -0.78], [-0.98, y1, 0.78], 0.02);
      pushStrut(b.fineTruss, [0.98, y0, -0.78], [0.98, y1, 0.78], 0.02);
    }

    // Vertical Robotic Dispenser Guide Rail & Cantilevered Gripper Arm on Front-Left Side
    pushBox(b.carbon, 0.12, topY + 0.46, 0.14, -1.14, 0.18 + (topY + 0.46) * 0.5, 0.52);
    pushBox(b.primary, 0.52, 0.08, 0.18, -0.88, topY - 0.12, 0.52);
    pushCyl(b.steel, 0.06, 0.06, 0.24, 10, -0.62, topY - 0.06, 0.52);

    // Stratified Multi-Part Winged Satellite Cassette Trays (NOT flat tiles!)
    for (let s = 0; s < strata; s++) {
      const sy = 0.38 + s * 0.32;
      pushBox(b.steel, 1.94, 0.055, 1.52, 0, sy, 0);
      for (const ox of [-0.56, 0, 0.56]) {
        // Dark phased-array bus + angled twin solar-wing folds + laser ISL dome per satellite
        pushBox(b.carbon, 0.36, 0.07, 0.76, ox, sy + 0.065, 0);
        pushBox(b.primary, 0.16, 0.035, 1.18, ox - 0.18, sy + 0.095, 0, 0, 0, 0.14);
        pushBox(b.primary, 0.16, 0.035, 1.18, ox + 0.18, sy + 0.095, 0, 0, 0, -0.14);
        pushCyl(b.steel, 0.045, 0.055, 0.07, 8, ox, sy + 0.12, 0.24);
      }
    }

    // Crowning Hero Articulated Dual-ROSA Starlink V3 Spacecraft
    const heroY = Math.max(1.74, topY + 0.42);
    pushCyl(b.steel, 0.065, 0.09, heroY - topY + 0.14, 12, 0, (heroY + topY) * 0.5, 0);
    pushBox(b.steel, 0.78, 0.11, 0.52, 0, heroY, 0);
    pushBox(b.carbon, 0.68, 0.05, 0.44, 0, heroY - 0.07, 0.04);
    for (const [tx, tz] of [[-0.3, -0.2], [0.3, -0.2], [-0.3, 0.2], [0.3, 0.2]] as const) {
      pushCyl(b.carbon, 0.04, 0.05, 0.11, 8, tx, heroY + 0.1, tz);
    }
    pushCyl(b.secondaryAccent, 0.055, 0.055, 0.24, 10, 0, heroY + 0.09, -0.1, Math.PI / 2, 0, 0);
    // Deployed Twin ROSA Wings with Structural Mast Booms
    pushBox(b.primary, 1.08, 0.035, 0.48, -0.96, heroY + 0.06, 0, 0.22, 0, 0.08);
    pushBox(b.primary, 1.08, 0.035, 0.48, 0.96, heroY + 0.06, 0, 0.22, 0, -0.08);
    pushStrut(b.fineTruss, [-0.38, heroY + 0.04, 0], [-1.52, heroY + 0.11, 0], 0.02);
    pushStrut(b.fineTruss, [0.38, heroY + 0.04, 0], [1.52, heroY + 0.11, 0], 0.02);
    return finalizeStationBundle(b, 'profit');
  }

  if (archetype === 'liquid_ai_compute_hall') {
    // Colossus 1GW+ Compute Hall: Pitched Cooling-Tower Vent Bays, Perforated Server Louvers,
    // HV Busbar Transformers, Overhead Glycol Piping & Megapack BESS!
    const strata = Math.max(2, Math.min(5, strataCount));
    pushBox(b.paper, 2.74, 0.18, 2.38, 0, 0.09, 0);
    const hallH = 0.46 + strata * 0.28;
    const hallX = -0.26;
    const hallZ = -0.14;

    // Steel Structural Frame + Recessed Dark Perforated Server-Aisle Louvers
    pushBox(b.paper, 1.88, hallH, 1.48, hallX, 0.18 + hallH * 0.5, hallZ);
    for (let s = 0; s < strata; s++) {
      const sy = 0.38 + s * 0.28;
      // Dark carbon louvered compute rack galleries along front & left facades
      pushBox(b.carbon, 1.64, 0.16, 0.1, hallX, sy, hallZ + 0.72);
      pushBox(b.carbon, 0.1, 0.16, 1.24, hallX - 0.92, sy, hallZ);
      // Warm amber GPU indicator / busway divider ribs
      for (let c = -2; c <= 2; c++) {
        pushBox(b.secondaryAccent, 0.22, 0.055, 0.12, hallX + c * 0.31, sy, hallZ + 0.73);
      }
    }
    // Corner structural columns
    for (const dx of [-0.94, 0.94]) {
      for (const dz of [-0.74, 0.74]) {
        pushBox(b.steel, 0.09, hallH + 0.16, 0.09, hallX + dx, 0.18 + (hallH + 0.16) * 0.5, hallZ + dz);
      }
    }

    // Pitched Sawtooth Cooling-Tower Vent Bays + 6 Induced-Draft Fan Shrouds on Roof!
    const roofY = 0.18 + hallH;
    pushSawtoothBay(b.steel, 1.84, 3, 0.34, 1.42, hallX, roofY, hallZ);
    for (const fx of [-0.56, 0, 0.56]) {
      for (const fz of [-0.36, 0.36]) {
        pushCyl(b.primary, 0.2, 0.23, 0.16, 16, hallX + fx, roofY + 0.28, hallZ + fz);
        pushCyl(b.carbon, 0.13, 0.13, 0.06, 12, hallX + fx, roofY + 0.37, hallZ + fz);
      }
    }

    // Vertical Liquid-Cooling Supply/Return Headers + Overhead Insulated Pipe Rack Bridge
    for (const [px, col] of [[-1.24, 'primary'], [-1.12, 'steel']] as const) {
      pushCyl(col === 'primary' ? b.primary : b.steel, 0.055, 0.055, hallH + 0.24, 10, px, 0.18 + (hallH + 0.24) * 0.5, hallZ + 0.32);
      pushStrut(b.fineTruss, [px, roofY + 0.16, hallZ + 0.32], [hallX - 0.6, roofY + 0.16, hallZ + 0.32], 0.032);
    }

    // Twin Step-Down HV Substation Transformers (with Cooling Radiator Fins & Ceramic Bushings!) + Busbar Bridge
    for (const tz of [-0.56, 0.16]) {
      const tx = 1.02;
      pushBox(b.steel, 0.52, 0.56, 0.46, tx, 0.46, tz);
      // Radiator cooling fins along transformer sides
      for (let fin = -2; fin <= 2; fin++) {
        pushBox(b.carbon, 0.58, 0.38, 0.03, tx, 0.44, tz + fin * 0.085);
      }
      // 3 HV Ceramic Insulator Bushings + Copper Busbar Feeders
      for (const bx of [-0.14, 0, 0.14]) {
        pushCyl(b.secondaryAccent, 0.035, 0.048, 0.26, 8, tx + bx, 0.87, tz);
      }
      pushStrut(b.fineTruss, [tx - 0.18, 0.94, tz], [hallX + 0.94, 0.94, tz], 0.028);
    }

    // Louvered Utility BESS Megapack Enclosures along Front-East Apron
    for (const mx of [0.36, 0.96]) {
      pushBox(b.paper, 0.46, 0.44, 0.42, mx, 0.4, 0.84);
      pushBox(b.secondaryAccent, 0.48, 0.07, 0.44, mx, 0.64, 0.84);
      pushBox(b.carbon, 0.34, 0.2, 0.05, mx, 0.4, 1.05);
    }
    return finalizeStationBundle(b, 'warning');
  }

  if (archetype === 'planetary_retail_flywheel') {
    // Elevated Architectural Dual-Storefront Cutaway Comparison Pavilion (28 sqm Standard vs High-Rent Lounge!)
    pushBox(b.steel, 2.08, 0.14, 1.24, 0, 0.58, 0);
    for (const dx of [-0.9, 0.9]) {
      for (const dz of [-0.48, 0.48]) {
        pushBox(b.steel, 0.11, 0.58, 0.11, dx, 0.29, dz);
      }
    }
    // Left Half: 28 sqm High-Efficiency County Standard Cutaway Storefront
    pushBox(b.paper, 0.92, 0.78, 0.08, -0.49, 1.02, -0.52);
    pushBox(b.paper, 0.08, 0.78, 1.02, -0.92, 1.02, 0);
    pushPitchedGable(b.steel, 0.96, 0.22, 1.06, -0.48, 1.41, -0.02);
    pushBox(b.primary, 0.96, 0.2, 0.14, -0.49, 1.34, 0.48); // storefront fascia signboard
    pushBox(b.primary, 0.98, 0.065, 0.36, -0.49, 1.18, 0.62, 0.24, 0, 0); // pitched canopy
    for (let rib = -2; rib <= 2; rib++) {
      pushBox(b.paper, 0.05, 0.075, 0.35, -0.49 + rib * 0.2, 1.19, 0.62, 0.24, 0, 0);
    }
    pushBox(b.steel, 0.74, 0.3, 0.28, -0.46, 0.8, 0.24); // stainless front pickup ice-bar
    pushBox(b.paper, 0.26, 0.4, 0.22, -0.66, 1.14, 0.24); // twin-spout ice cream machine
    pushBox(b.primary, 0.66, 0.56, 0.28, -0.49, 0.93, -0.26); // rear walk-in cold room

    // Right Half: High-Rent Tier-1 Third-Space Lounge (crimson-hatched contrast!)
    pushBox(b.hatchedDanger, 0.88, 0.09, 1.0, 0.49, 0.69, 0);
    pushBox(b.paper, 0.88, 0.78, 0.08, 0.49, 1.02, -0.52);
    pushBox(b.hatchedDanger, 0.88, 0.18, 0.11, 0.49, 1.33, 0.48);
    for (const tz of [-0.18, 0.24]) {
      pushCyl(b.hatchedDanger, 0.17, 0.17, 0.045, 14, 0.49, 0.92, tz);
      pushCyl(b.carbon, 0.035, 0.055, 0.18, 8, 0.49, 0.81, tz);
    }
    return finalizeStationBundle(b, 'profit');
  }

  if (archetype === 'smart_syrup_megafactory') {
    // Architectural North-Light Sawtooth Skylight Megafactory + 5 Stainless Silos + Cutaway Cup Tower!
    const strata = Math.max(2, Math.min(5, strataCount));
    pushBox(b.paper, 2.86, 0.18, 2.24, 0, 0.09, 0);

    const facTopY = 0.22 + strata * 0.26;
    for (let f = 0; f < strata; f++) {
      pushBox(b.paper, 1.72, 0.22, 1.44, -0.42, 0.31 + f * 0.26, 0.16);
      pushBox(b.carbon, 1.54, 0.06, 0.06, -0.42, 0.31 + f * 0.26, 0.89); // clerestory glazing strip
    }
    pushSawtoothBay(b.primary, 1.72, 4, 0.34, 1.44, -0.42, facTopY, 0.16);

    // 5 Stainless Steel Fermentation & Syrup Extraction Silos + Overhead Catwalk & Process Pipe Bridge
    for (let s = 0; s < 5; s++) {
      const sx = -1.16 + s * 0.38;
      pushCyl(b.steel, 0.145, 0.145, 1.32, 16, sx, 0.84, -0.78);
      pushCyl(b.secondaryAccent, 0.035, 0.145, 0.18, 16, sx, 1.59, -0.78);
      pushCyl(b.carbon, 0.11, 0.145, 0.16, 12, sx, 0.22, -0.78);
    }
    pushBox(b.steel, 1.78, 0.06, 0.18, -0.4, 1.36, -0.78);
    pushStrut(b.fineTruss, [-0.4, 1.42, -0.78], [0.72, 1.42, 0.14], 0.032);

    // Architectural Cutaway Beverage Cup & Dosing Tower (`x = +0.76, z = +0.16`)
    const cupX = 0.76;
    const cupZ = 0.16;
    pushCyl(b.steel, 0.48, 0.56, 0.3, 20, cupX, 0.32, cupZ);
    pushLathe(
      b.paper,
      [
        [0.0, 0.47],
        [0.32, 0.47],
        [0.38, 0.98],
        [0.45, 1.74],
        [0.51, 1.77],
        [0.51, 1.85],
        [0.0, 1.85],
      ],
      28,
      cupX,
      0,
      cupZ,
    );
    pushCyl(b.secondaryAccent, 0.425, 0.39, 0.42, 28, cupX, 1.24, cupZ);
    pushCyl(b.primary, 0.06, 0.06, 0.78, 12, cupX + 0.13, 2.12, cupZ, 0.12, 0, -0.24);
    return finalizeStationBundle(b, 'profit');
  }

  // archetype === 'cold_chain_asrs_hub': Automated High-Bay Cold-Chain AS/RS Warehouse + Skylight Roof + Truck Docks!
  const strata = Math.max(2, Math.min(5, strataCount));
  pushBox(b.paper, 2.74, 0.18, 2.34, 0, 0.09, 0);
  const coldTopY = 0.22 + strata * 0.29;
  for (let c = 0; c < strata; c++) {
    pushBox(b.paper, 1.96, 0.24, 1.34, 0, 0.32 + c * 0.29, -0.26);
    pushBox(b.secondaryAccent, 2.0, 0.055, 1.38, 0, 0.45 + c * 0.29, -0.26);
  }
  // Pitched Architectural Roof + Rooftop Evaporative Refrigeration Condensers & Piping
  pushPitchedGable(b.steel, 1.98, 0.34, 1.36, 0, coldTopY, -0.26);
  for (const ox of [-0.56, 0, 0.56]) {
    pushBox(b.secondaryAccent, 0.36, 0.24, 0.42, ox, coldTopY + 0.24, -0.26);
    pushCyl(b.carbon, 0.12, 0.12, 0.08, 12, ox, coldTopY + 0.38, -0.26);
  }
  // 3 Insulated Loading-Dock Canopies + Roll-Up Doors + 3 Cab-Over Cold-Chain Delivery Trucks!
  for (const dockX of [-0.62, 0, 0.62]) {
    pushBox(b.carbon, 0.38, 0.38, 0.08, dockX, 0.38, 0.44);
    pushBox(b.primary, 0.44, 0.06, 0.24, dockX, 0.62, 0.52, 0.16, 0, 0);
  }
  for (const tx of [-0.62, 0, 0.62]) {
    const uz = 0.84;
    pushBox(b.paper, 0.34, 0.34, 0.54, tx, 0.4, uz - 0.06);
    pushBox(b.secondaryAccent, 0.32, 0.26, 0.22, tx, 0.36, uz + 0.32);
    pushBox(b.primary, 0.2, 0.09, 0.12, tx, 0.55, uz - 0.28);
    for (const [wx, wz] of [[-0.16, -0.2], [0.16, -0.2], [-0.16, 0.26], [0.16, 0.26]] as const) {
      pushCyl(b.carbon, 0.065, 0.065, 0.05, 10, tx + wx, 0.24, uz + wz, 0, 0, Math.PI / 2);
    }
  }
  return finalizeStationBundle(b, 'profit');
}

/**
 * Secondary Aerospace Vintage Context Complex: Barrel-Vaulted Integration Hangar + 4 Stainless Cryo
 * Bullet Tanks + 2 Tripod-Mounted Horton Spheres + Lattice Deluge Water Tower (Replaces primitive green box!)
 */
function buildCryoFacilitiesContextBundle(facStrataCount: number): StationGeometryBundle {
  const b = {
    paper: [] as THREE.BufferGeometry[],
    steel: [] as THREE.BufferGeometry[],
    carbon: [] as THREE.BufferGeometry[],
    primary: [] as THREE.BufferGeometry[],
    secondaryAccent: [] as THREE.BufferGeometry[],
    hatchedDanger: [] as THREE.BufferGeometry[],
    fineTruss: [] as THREE.BufferGeometry[],
  };
  pushBox(b.paper, 2.38, 0.16, 1.66, 0, 0.08, 0);

  // Barrel-Vaulted Horizontal Integration Hangar on Left Half (`x = -0.52`)
  const hangarH = 0.38 + Math.min(3, facStrataCount) * 0.14;
  pushBox(b.paper, 1.12, hangarH, 1.18, -0.52, 0.16 + hangarH * 0.5, 0.04);
  pushBarrelVault(b.steel, 1.16, 0.28, 1.22, -0.52, 0.16 + hangarH, 0.04);
  // Clerestory hangar doors
  pushBox(b.carbon, 0.72, hangarH * 0.78, 0.06, -0.52, 0.16 + hangarH * 0.4, 0.64);
  pushBox(b.secondaryAccent, 1.16, 0.06, 0.08, -0.52, 0.16 + hangarH, 0.64);

  // 4 Vertical Stainless Cryogenic Propellant Bullet Tanks + Overhead Pipe Manifold
  for (let t = 0; t < 4; t++) {
    const tx = 0.18 + (t % 2) * 0.3;
    const tz = -0.44 + Math.floor(t / 2) * 0.34;
    pushCyl(b.steel, 0.1, 0.1, 0.88, 14, tx, 0.62, tz);
    pushSphere(b.steel, 0.1, tx, 1.06, tz, 12, 8);
  }
  pushStrut(b.fineTruss, [0.18, 0.92, -0.44], [0.76, 0.68, 0.34], 0.024);

  // Twin Cryogenic Horton Spheres mounted on 6-Leg Tubular Steel Tripods (NOT balls on a single stick!)
  for (const dz of [-0.34, 0.36]) {
    const sx = 0.78;
    const sy = 0.62;
    pushSphere(b.paper, 0.28, sx, sy, dz, 18, 14);
    pushCyl(b.secondaryAccent, 0.29, 0.29, 0.045, 18, sx, sy, dz); // equatorial weld ring
    for (let leg = 0; leg < 6; leg++) {
      const a = (leg / 6) * Math.PI * 2;
      pushStrut(
        b.steel,
        [sx + Math.cos(a) * 0.25, sy - 0.04, dz + Math.sin(a) * 0.25],
        [sx + Math.cos(a) * 0.29, 0.16, dz + Math.sin(a) * 0.29],
        0.022,
      );
    }
  }

  // Lattice Water-Deluge Tower on Rear-Left Corner
  const wx = -0.92;
  const wz = -0.52;
  for (const [dx, dz] of [[-0.11, -0.11], [0.11, -0.11], [-0.11, 0.11], [0.11, 0.11]] as const) {
    pushStrut(b.fineTruss, [wx + dx, 0.16, wz + dz], [wx + dx * 0.7, 1.18, wz + dz * 0.7], 0.02);
  }
  pushCyl(b.secondaryAccent, 0.22, 0.2, 0.34, 16, wx, 1.32, wz);
  pushCyl(b.steel, 0.04, 0.22, 0.14, 16, wx, 1.56, wz);

  return finalizeStationBundle(b, 'profit');
}

// ============================================================================
// Orthographic Blueprint Deck Texture Builder (Enlarged 15.4 x 9.6 for >= 65% Hero Fill!)
// ============================================================================

const S5_DECK_W = 15.6;
const S5_DECK_D = 11.6;

function buildS5BlueprintDeckTexture(
  palette: ThemePalette,
  stationAnchors: ReadonlyArray<readonly [number, number, number]>,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  const W = 2048;
  const H = 1266;
  const canvas = makeCanvas2D(W, H);
  const ctx = canvas.getContext('2d') as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null;
  if (!ctx) return null;

  const wx = (xU: number) => ((xU + S5_DECK_W * 0.5) / S5_DECK_W) * W;
  const wz = (zU: number) => ((zU + S5_DECK_D * 0.5) / S5_DECK_D) * H;

  ctx.fillStyle = palette.surfaceBg;
  ctx.fillRect(0, 0, W, H);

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

  if (palette.showHatchAndVitruvian && stationAnchors[0]) {
    ctx.save();
    ctx.strokeStyle = palette.borderStrong;
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(wx(stationAnchors[0][0]), wz(stationAnchors[0][2]), 340, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.strokeStyle = palette.borderStrong;
  ctx.lineWidth = 3.2;
  ctx.strokeRect(18, 18, W - 36, H - 36);
  ctx.lineWidth = 1.2;
  ctx.strokeRect(28, 28, W - 56, H - 56);

  // Dashed engineering divider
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

  // Dynamic schematic busbar linking all active hotspot stations cleanly along orthogonal grid!
  if (stationAnchors.length >= 2) {
    ctx.strokeStyle = palette.primary;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    for (let i = 0; i < stationAnchors.length - 1; i++) {
      const a = stationAnchors[i]!;
      const b = stationAnchors[i + 1]!;
      const midX = (wx(a[0]) + wx(b[0])) * 0.5;
      ctx.moveTo(wx(a[0]), wz(a[2]));
      ctx.lineTo(midX, wz(a[2]));
      ctx.lineTo(midX, wz(b[2]));
      ctx.lineTo(wx(b[0]), wz(b[2]));
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// Main Generalized S5 Scaling Pool Component (A-01 + MAJ-9!)
// ============================================================================

interface S5CalloutLeaderStem {
  readonly hotspotId: string;
  readonly pillX: number;
  readonly pillY: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly visible: boolean;
}

interface CompiledHotspotStation {
  readonly hotspot: S5HotspotSpec;
  readonly archetype: S5StationArchetype;
  readonly anchor: readonly [number, number, number];
  readonly leaderTarget: readonly [number, number, number];
  readonly pillOffsetUv: readonly [number, number];
  readonly stationScale: number;
  readonly bundle: StationGeometryBundle;
}

export const S5ScalingPool3D: React.FC<S5ScalingPool3DProps> = ({
  spec,
  bindings,
  palette,
  lang = 'zh',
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

  const northGearRef = useRef<THREE.Group | null>(null);
  const southGearRef = useRef<THREE.Group | null>(null);
  const carriagesRef = useRef<THREE.Group | null>(null);
  const mainFlyGearRef = useRef<THREE.Group | null>(null);
  const govFlyGearRef = useRef<THREE.Group | null>(null);
  const kiosksRef = useRef<THREE.Group | null>(null);
  const phaseRef = useRef<number>(0);

  const stageHostEl = useMemo(() => {
    if (typeof document === 'undefined') return null;
    return (
      (gl.domElement.closest('[data-testid="persistent-3d-stage"]') as HTMLElement | null) ??
      gl.domElement.parentElement
    );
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

  const carriageCount = useMemo(
    () => Math.max(4, Math.min(10, Math.round((bindings.active_fleet_boosters ?? 24) / 3.2))),
    [bindings.active_fleet_boosters],
  );
  const kioskCount = useMemo(
    () => Math.max(5, Math.min(12, Math.round((bindings.global_active_stores ?? 67443) / 7200))),
    [bindings.global_active_stores],
  );
  const satStrataCount = useMemo(
    () => Math.max(2, Math.min(5, Math.round((bindings.satellite_vintage_da_b ?? 3.4) * 1.15))),
    [bindings.satellite_vintage_da_b],
  );
  const gpuStrataCount = useMemo(
    () => Math.max(2, Math.min(5, Math.round((bindings.gpu_vintage_da_b ?? 9.8) * 0.45))),
    [bindings.gpu_vintage_da_b],
  );
  const facStrataCount = useMemo(
    () => Math.max(2, Math.min(4, Math.round((bindings.space_facilities_vintage_da_b ?? 1.6) * 1.6))),
    [bindings.space_facilities_vintage_da_b],
  );
  const factoryStrata = useMemo(
    () => Math.max(2, Math.min(5, Math.round((bindings.factory_vintage_da_yi ?? 2.87) * 1.15))),
    [bindings.factory_vintage_da_yi],
  );
  const coldStrata = useMemo(
    () => Math.max(2, Math.min(5, Math.round((bindings.cold_chain_vintage_da_yi ?? 2.08) * 1.35))),
    [bindings.cold_chain_vintage_da_yi],
  );

  // 100% Pack-driven hotspot station compilation (ZERO hardcoded part IDs; exact Match-Cut anchor parity!)
  const stations: readonly CompiledHotspotStation[] = useMemo(() => {
    const hotspots = spec.drilldown_hotspots;
    const count = hotspots.length;
    const anchors = hotspots.map((hs, idx) =>
      getS5HotspotLocalAnchor(hs.anchor_part_id, idx, count),
    );

    return hotspots.map((hs, idx) => {
      const anchor = anchors[idx]!;
      const archetype = resolveS5StationArchetype(hs, spec.template_id, idx);
      const offset = hs.leader_target_offset_3d ?? defaultLeaderOffsetForArchetype(archetype);
      const leaderTarget: [number, number, number] = [
        anchor[0] + offset[0],
        anchor[1] + offset[1],
        anchor[2] + offset[2],
      ];
      const pillOffsetUv = hs.pill_offset_uv ?? computeDefaultPillOffsetUv(anchor, idx, count);

      // Compute spacing to nearest neighbor so Company #3 linear anchors stay collision-free,
      // while generously spaced layouts render at commanding 1.14x hero fill (>= 65% viewport!)
      let minNeighborDist = 99;
      for (let j = 0; j < anchors.length; j++) {
        if (j === idx) continue;
        const d = Math.hypot(anchor[0] - anchors[j]![0], anchor[2] - anchors[j]![2]);
        if (d < minNeighborDist) minNeighborDist = d;
      }
      const stationScale =
        minNeighborDist < 2.45
          ? Number(Math.max(0.78, Math.min(0.98, minNeighborDist / 2.5)).toFixed(3))
          : 1.18;

      const strata =
        archetype === 'orbital_dispenser_rack'
          ? satStrataCount
          : archetype === 'liquid_ai_compute_hall'
            ? gpuStrataCount
            : archetype === 'smart_syrup_megafactory'
              ? factoryStrata
              : archetype === 'cold_chain_asrs_hub'
                ? coldStrata
                : 3;

      const bundle = buildStationCadByArchetype(archetype, strata);
      return {
        hotspot: hs,
        archetype,
        anchor,
        leaderTarget,
        pillOffsetUv,
        stationScale,
        bundle,
      };
    });
  }, [
    spec.drilldown_hotspots,
    spec.template_id,
    satStrataCount,
    gpuStrataCount,
    factoryStrata,
    coldStrata,
  ]);

  useEffect(() => {
    return () => {
      for (const st of stations) st.bundle.dispose();
    };
  }, [stations]);

  // Dynamic kinetic conveyor track anchored cleanly to any `launch_catch_conveyor` station
  const conveyorSpec = useMemo(() => {
    const launchSt = stations.find((s) => s.archetype === 'launch_catch_conveyor');
    if (!launchSt) return null;
    const engineSt = stations.find((s) => s.archetype === 'engine_test_cell');
    const pairedVertically =
      engineSt !== undefined &&
      Math.abs(engineSt.anchor[0] - launchSt.anchor[0]) < 0.8 &&
      Math.abs(engineSt.anchor[2] - launchSt.anchor[2]) >= 1.6 &&
      Math.abs(engineSt.anchor[2] - launchSt.anchor[2]) <= 3.6;

    const cx = launchSt.anchor[0];
    const cz = pairedVertically ? (launchSt.anchor[2] + engineSt!.anchor[2]) * 0.5 : launchSt.anchor[2];
    const radius = pairedVertically ? 1.78 : 1.05;
    const halfStraightZ = pairedVertically
      ? Math.abs(launchSt.anchor[2] - engineSt!.anchor[2]) * 0.34
      : 0.22;
    return { cx, cz, radius, halfStraightZ, includeDroneShip: pairedVertically };
  }, [stations]);

  const conveyorGeos = useMemo(() => {
    if (!conveyorSpec) return null;
    const { cx, cz, radius, halfStraightZ, includeDroneShip } = conveyorSpec;
    const railMetal: THREE.BufferGeometry[] = [];
    const railAccent: THREE.BufferGeometry[] = [];

    const segN = 48;
    for (let i = 0; i < segN; i++) {
      const p0 = sampleStadiumOvalTrack(i / segN, cx, cz, radius, halfStraightZ);
      const p1 = sampleStadiumOvalTrack((i + 1) / segN, cx, cz, radius, halfStraightZ);
      const mx = (p0.x + p1.x) * 0.5;
      const mz = (p0.z + p1.z) * 0.5;
      const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z) * 1.06;
      const ang = Math.atan2(p1.x - p0.x, p1.z - p0.z);
      const nx = Math.cos(ang);
      const nz = -Math.sin(ang);
      pushBox(railMetal, 0.065, 0.095, segLen, mx + nx * 0.16, 0.08, mz + nz * 0.16, 0, ang, 0);
      pushBox(railMetal, 0.065, 0.095, segLen, mx - nx * 0.16, 0.08, mz - nz * 0.16, 0, ang, 0);
      if (i % 2 === 0) {
        pushBox(railMetal, 0.46, 0.04, 0.08, p0.x, 0.045, p0.z, 0, p0.rotY, 0);
      }
    }

    if (includeDroneShip) {
      const bx = cx - radius - 0.58;
      const bz = cz;
      pushBox(railMetal, 1.02, 0.18, 1.72, bx, 0.12, bz);
      pushBox(railMetal, 0.86, 0.24, 0.12, bx, 0.28, bz - 0.74);
      pushCyl(railAccent, 0.36, 0.36, 0.03, 22, bx, 0.22, bz + 0.05);
      for (const [tx, tz] of [[-0.48, -0.68], [0.48, -0.68], [-0.48, 0.68], [0.48, 0.68]] as const) {
        pushCyl(railAccent, 0.075, 0.075, 0.2, 10, bx + tx, 0.12, bz + tz);
      }
    }

    const driveGearGeo = buildSpurGearGeometry(radius * 0.72, 22, 0.11, 0.24, 6);
    const carChassis: THREE.BufferGeometry[] = [];
    const carAccent: THREE.BufferGeometry[] = [];
    pushBox(carChassis, 0.36, 0.08, 0.46, 0, 0.04, 0);
    pushLathe(
      carChassis,
      [
        [0.0, 0.08],
        [0.125, 0.08],
        [0.1, 0.19],
        [0.1, 0.88],
        [0.11, 0.92],
        [0.08, 1.08],
        [0.0, 1.2],
      ],
      16,
      0,
      0.04,
      0,
    );
    pushBox(carAccent, 0.32, 0.03, 0.06, 0, 0.78, 0);
    pushBox(carAccent, 0.06, 0.03, 0.32, 0, 0.78, 0);
    pushCyl(carAccent, 0.105, 0.13, 0.11, 12, 0, 0.14, 0);

    return {
      railMetalGeo: mergeParts(railMetal),
      railAccentGeo: mergeParts(railAccent),
      driveGearGeo,
      carChassisGeo: mergeParts(carChassis),
      carAccentGeo: mergeParts(carAccent),
    };
  }, [conveyorSpec]);

  useEffect(() => {
    return () => {
      if (!conveyorGeos) return;
      conveyorGeos.railMetalGeo.dispose();
      conveyorGeos.railAccentGeo.dispose();
      conveyorGeos.driveGearGeo.dispose();
      conveyorGeos.carChassisGeo.dispose();
      conveyorGeos.carAccentGeo.dispose();
    };
  }, [conveyorGeos]);

  // Dynamic planetary retail flywheel anchored cleanly to any `planetary_retail_flywheel` station
  const flywheelSpec = useMemo(() => {
    const flySt = stations.find((s) => s.archetype === 'planetary_retail_flywheel');
    if (!flySt) return null;
    const cx = flySt.anchor[0];
    const cz = flySt.anchor[2] - 0.52;
    const mainR = 1.62;
    const govR = 0.81;
    const govCz = cz - (mainR + govR);
    return { cx, cz, mainR, govR, govCz, trackR: 2.04 };
  }, [stations]);

  const flywheelGeos = useMemo(() => {
    if (!flywheelSpec) return null;
    const { cx, cz, mainR, govR, govCz, trackR } = flywheelSpec;
    const mainGearGeo = buildSpurGearGeometry(mainR, 32, 0.13, 0.3, 6);
    const govGearGeo = buildSpurGearGeometry(govR, 16, 0.13, 0.18, 4);

    const ringParts: THREE.BufferGeometry[] = [];
    pushCyl(ringParts, 0.36, 0.4, 0.28, 20, cx, 0.17, cz);
    pushCyl(ringParts, 0.2, 0.24, 0.28, 16, cx, 0.17, govCz);
    const segs = 44;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const mx = cx + Math.cos((a0 + a1) * 0.5) * trackR;
      const mz = cz + Math.sin((a0 + a1) * 0.5) * trackR;
      const segLen = 2 * trackR * Math.sin(Math.PI / segs) * 1.06;
      pushBox(ringParts, 0.085, 0.075, segLen, mx, 0.06, mz, 0, -(a0 + a1) * 0.5, 0);
    }

    const kioskWall: THREE.BufferGeometry[] = [];
    const kioskAwning: THREE.BufferGeometry[] = [];
    pushBox(kioskWall, 0.38, 0.34, 0.3, 0, 0.2, 0);
    pushBox(kioskAwning, 0.42, 0.065, 0.16, 0, 0.34, 0.15, 0.22, 0, 0);
    pushCyl(kioskAwning, 0.07, 0.055, 0.16, 10, 0, 0.46, 0);

    return {
      mainGearGeo,
      govGearGeo,
      ringGeo: mergeParts(ringParts),
      kioskWallGeo: mergeParts(kioskWall),
      kioskAwningGeo: mergeParts(kioskAwning),
    };
  }, [flywheelSpec]);

  useEffect(() => {
    return () => {
      if (!flywheelGeos) return;
      flywheelGeos.mainGearGeo.dispose();
      flywheelGeos.govGearGeo.dispose();
      flywheelGeos.ringGeo.dispose();
      flywheelGeos.kioskWallGeo.dispose();
      flywheelGeos.kioskAwningGeo.dispose();
    };
  }, [flywheelGeos]);

  // Non-drilldown secondary vintage asset complex (only placed in open deck space!)
  const secondaryContext = useMemo(() => {
    const candidateSlots: ReadonlyArray<readonly [number, number]> = isAerospace
      ? [
          [1.35, 2.35],
          [0.0, 2.75],
          [4.2, 2.55],
        ]
      : [
          [4.35, 1.35],
          [4.35, 2.45],
          [0.2, 2.55],
        ];
    const chosen = candidateSlots.find(([sx, sz]) =>
      stations.every((st) => Math.hypot(st.anchor[0] - sx, st.anchor[2] - sz) >= 2.05),
    );
    if (!chosen) return null;
    const bundle = isAerospace
      ? buildCryoFacilitiesContextBundle(facStrataCount)
      : buildStationCadByArchetype('cold_chain_asrs_hub', coldStrata);
    return { pos: [chosen[0], 0, chosen[1]] as const, bundle };
  }, [isAerospace, stations, facStrataCount, coldStrata]);

  useEffect(() => {
    return () => secondaryContext?.bundle.dispose();
  }, [secondaryContext]);

  // Animate conveyor / flywheel + project hotspot pills & 1px leader stems every frame!
  useFrame((_, delta) => {
    if (animateIdle) {
      phaseRef.current = (phaseRef.current + delta * cadenceSpeed * 0.14) % 1;
      if (northGearRef.current) northGearRef.current.rotation.y += delta * cadenceSpeed * 0.85;
      if (southGearRef.current) southGearRef.current.rotation.y += delta * cadenceSpeed * 0.85;
      const dTheta = delta * cadenceSpeed * 0.68;
      if (mainFlyGearRef.current) mainFlyGearRef.current.rotation.y += dTheta;
      if (govFlyGearRef.current) govFlyGearRef.current.rotation.y -= dTheta * 2.0;
      if (kiosksRef.current) kiosksRef.current.rotation.y += dTheta;
    }

    if (conveyorSpec && carriagesRef.current) {
      const children = carriagesRef.current.children;
      for (let i = 0; i < children.length; i++) {
        const child = children[i];
        if (!child) continue;
        const p = sampleStadiumOvalTrack(
          phaseRef.current + i / Math.max(1, carriageCount),
          conveyorSpec.cx,
          conveyorSpec.cz,
          conveyorSpec.radius,
          conveyorSpec.halfStraightZ,
        );
        child.position.set(p.x, 0.16, p.z);
        child.rotation.set(0, p.rotY, 0);
      }
    }

    camera.updateMatrixWorld();
    const tmp = new THREE.Vector3();
    const rawItems: RawHotspotProjection[] = [];

    for (const st of stations) {
      tmp.set(st.anchor[0], st.anchor[1], st.anchor[2]);
      tmp.applyEuler(new THREE.Euler(0, S5_ROOT_ROTATION_Y, 0));
      tmp.y += S5_ROOT_OFFSET_Y;
      tmp.project(camera);
      rawItems.push({
        hotspotId: st.hotspot.hotspot_id,
        label: st.hotspot.label,
        targetCapsuleId: st.hotspot.target_s6_capsule_id,
        rawUv: [(tmp.x + 1) * 0.5, (1 - tmp.y) * 0.5],
        preferredOffsetUv: st.pillOffsetUv,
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

    if (stageHostEl && typeof document !== 'undefined') {
      const hostRect = stageHostEl.getBoundingClientRect();
      const W = Math.max(1, size.width);
      const H = Math.max(1, size.height);
      const nextStems: S5CalloutLeaderStem[] = [];

      for (const st of stations) {
        tmp.set(st.leaderTarget[0], st.leaderTarget[1], st.leaderTarget[2]);
        tmp.applyEuler(new THREE.Euler(0, S5_ROOT_ROTATION_Y, 0));
        tmp.y += S5_ROOT_OFFSET_Y;
        tmp.project(camera);
        const targetX = Math.round(((tmp.x + 1) * 0.5) * W);
        const targetY = Math.round(((1 - tmp.y) * 0.5) * H);

        const pillEl = stageHostEl.querySelector(
          `[data-testid="s5-drilldown-${st.hotspot.hotspot_id}"]`,
        ) as HTMLElement | null;
        if (!pillEl) {
          nextStems.push({
            hotspotId: st.hotspot.hotspot_id,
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

        const pillX = Math.round(Math.max(pLeft + 14, Math.min(pRight - 14, targetX)));
        const pillY = Math.round(targetY >= pMidY ? pBot : pTop);
        nextStems.push({
          hotspotId: st.hotspot.hotspot_id,
          pillX,
          pillY,
          targetX,
          targetY,
          visible: pr.width > 0 && pr.height > 0,
        });
      }

      const stemHash = nextStems
        .map(
          (s) =>
            `${s.hotspotId}:${s.visible ? 1 : 0}:${s.pillX},${s.pillY}->${s.targetX},${s.targetY}`,
        )
        .join('|');
      if (stemHash !== lastStemHashRef.current) {
        lastStemHashRef.current = stemHash;
        setLeaderStems(nextStems);
      }
    }
  });

  const stationAnchorList = useMemo(() => stations.map((s) => s.anchor), [stations]);
  const deckTexture = useMemo(
    () => buildS5BlueprintDeckTexture(palette, stationAnchorList),
    [palette, stationAnchorList],
  );

  const baseAssets = useMemo(() => {
    const slabParts: THREE.BufferGeometry[] = [];
    pushBox(slabParts, S5_DECK_W + 0.42, 0.24, S5_DECK_D + 0.42, 0, -0.16, 0);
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
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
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
            <circle cx={st.targetX} cy={st.targetY} r={5.2} fill="none" stroke={stroke} strokeWidth={1.0} />
            <circle cx={st.targetX} cy={st.targetY} r={2.6} fill={palette.primary} />
          </g>
        );
      })}
    </svg>
  ) : null;

  useS5DomLeaderOverlay(stageHostEl, s5StemsNode);

  const steelTint = palette.id === 'studio' ? '#C4D1DE' : '#CCC3B2';
  const carbonTint = palette.id === 'studio' ? '#2B3A4E' : '#3A3127';

  const renderStationBundle = (
    bundle: StationGeometryBundle,
    isHi: boolean,
    events?: {
      readonly onPointerOver: (e: { stopPropagation: () => void }) => void;
      readonly onPointerOut: (e: { stopPropagation: () => void }) => void;
      readonly onClick: (e: { stopPropagation: () => void }) => void;
    },
  ) => {
    const secColor = bundle.secondaryTone === 'warning' ? palette.warning : palette.profit;
    const outlinePx = isHi ? 1.8 : 1.2;
    return (
      <>
        {bundle.paperGeo && (
          <DraftingMesh
            geometry={bundle.paperGeo}
            fillHex={palette.surfaceBg}
            finish="paper"
            outlineHex={isHi ? palette.primary : palette.outlineInk}
            creaseHex={palette.creaseInk}
            outlineThicknessPx={outlinePx}
            {...events}
          />
        )}
        {bundle.steelGeo && (
          <DraftingMesh
            geometry={bundle.steelGeo}
            fillHex={steelTint}
            finish="machined_steel"
            outlineHex={isHi ? palette.primary : palette.outlineInk}
            creaseHex={palette.creaseInk}
            outlineThicknessPx={outlinePx}
            {...events}
          />
        )}
        {bundle.carbonGeo && (
          <DraftingMesh
            geometry={bundle.carbonGeo}
            fillHex={carbonTint}
            finish="carbon_tps"
            outlineHex={palette.outlineInk}
            creaseHex={palette.borderStrong}
            outlineThicknessPx={1.15}
            {...events}
          />
        )}
        {bundle.primaryGeo && (
          <DraftingMesh
            geometry={bundle.primaryGeo}
            fillHex={isHi ? palette.warning : palette.primary}
            finish="anodized"
            outlineHex={palette.outlineInk}
            creaseHex={palette.outlineInk}
            outlineThicknessPx={outlinePx}
            {...events}
          />
        )}
        {bundle.secondaryAccentGeo && (
          <DraftingMesh
            geometry={bundle.secondaryAccentGeo}
            fillHex={isHi ? palette.primary : secColor}
            finish="anodized"
            outlineHex={palette.outlineInk}
            creaseHex={palette.outlineInk}
            outlineThicknessPx={outlinePx}
            {...events}
          />
        )}
        {bundle.hatchedDangerGeo && (
          <DraftingMesh
            geometry={bundle.hatchedDangerGeo}
            fillHex={palette.danger}
            hatched={true}
            hatchColorHex={palette.outlineInk}
            finish="anodized"
            outlineHex={palette.outlineInk}
            creaseHex={palette.outlineInk}
            outlineThicknessPx={1.2}
            {...events}
          />
        )}
        {bundle.fineTrussGeo && (
          <DraftingMesh
            geometry={bundle.fineTrussGeo}
            fillHex={palette.inkSecondary}
            finish="machined_steel"
            outlineHex={palette.outlineInk}
            creaseHex={palette.outlineInk}
            outline={false}
            creases={false}
            {...events}
          />
        )}
      </>
    );
  };

  return (
    <group position={[0, S5_ROOT_OFFSET_Y, 0]} rotation={[0, S5_ROOT_ROTATION_Y, 0]}>
      {/* Unified Enlarged Orthographic Engineering Datum Table + Printed Blueprint Schematic */}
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

      {/* Dynamic Kinetic Conveyor Track & Orbiting Carriages (anchored strictly to `launch_catch_conveyor`!) */}
      {conveyorSpec && conveyorGeos && (
        <group>
          <DraftingMesh
            geometry={conveyorGeos.railMetalGeo}
            fillHex={steelTint}
            finish="machined_steel"
            outlineHex={palette.outlineInk}
            creaseHex={palette.creaseInk}
            outlineThicknessPx={1.1}
          />
          <DraftingMesh
            geometry={conveyorGeos.railAccentGeo}
            fillHex={palette.primary}
            finish="anodized"
            outlineHex={palette.outlineInk}
            creaseHex={palette.outlineInk}
            outlineThicknessPx={1.1}
          />
          <group
            ref={northGearRef}
            position={[conveyorSpec.cx, 0.05, conveyorSpec.cz - conveyorSpec.halfStraightZ]}
          >
            <DraftingMesh
              geometry={conveyorGeos.driveGearGeo}
              fillHex={steelTint}
              finish="machined_steel"
              outlineHex={palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={1.05}
            />
          </group>
          <group
            ref={southGearRef}
            position={[conveyorSpec.cx, 0.05, conveyorSpec.cz + conveyorSpec.halfStraightZ]}
          >
            <DraftingMesh
              geometry={conveyorGeos.driveGearGeo}
              fillHex={steelTint}
              finish="machined_steel"
              outlineHex={palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={1.05}
            />
          </group>
          <group ref={carriagesRef}>
            {Array.from({ length: carriageCount }).map((_, idx) => (
              <group key={idx}>
                <DraftingMesh
                  geometry={conveyorGeos.carChassisGeo}
                  fillHex={palette.surfaceBg}
                  finish="paper"
                  outlineHex={palette.outlineInk}
                  creaseHex={palette.creaseInk}
                  outlineThicknessPx={1.1}
                />
                <DraftingMesh
                  geometry={conveyorGeos.carAccentGeo}
                  fillHex={idx % 2 === 0 ? palette.primary : palette.profit}
                  finish="anodized"
                  outlineHex={palette.outlineInk}
                  creaseHex={palette.outlineInk}
                  outlineThicknessPx={1.05}
                />
              </group>
            ))}
          </group>
        </group>
      )}

      {/* Dynamic Planetary Spur-Gear Flywheel (anchored strictly to `planetary_retail_flywheel`!) */}
      {flywheelSpec && flywheelGeos && (
        <group>
          <DraftingMesh
            geometry={flywheelGeos.ringGeo}
            fillHex={steelTint}
            finish="machined_steel"
            outlineHex={palette.outlineInk}
            creaseHex={palette.creaseInk}
            outlineThicknessPx={1.1}
          />
          <group ref={mainFlyGearRef} position={[flywheelSpec.cx, 0.06, flywheelSpec.cz]}>
            <DraftingMesh
              geometry={flywheelGeos.mainGearGeo}
              fillHex={palette.primarySoft}
              finish="machined_steel"
              outlineHex={palette.outlineInk}
              creaseHex={palette.primary}
              outlineThicknessPx={1.15}
            />
          </group>
          <group
            ref={govFlyGearRef}
            position={[flywheelSpec.cx, 0.06, flywheelSpec.govCz]}
            rotation={[0, Math.PI / 16, 0]}
          >
            <DraftingMesh
              geometry={flywheelGeos.govGearGeo}
              fillHex={palette.profitSoft}
              finish="machined_steel"
              outlineHex={palette.outlineInk}
              creaseHex={palette.profit}
              outlineThicknessPx={1.15}
            />
          </group>
          <group ref={kiosksRef} position={[flywheelSpec.cx, 0.04, flywheelSpec.cz]}>
            {Array.from({ length: kioskCount }).map((_, idx) => {
              const ang = (idx / kioskCount) * Math.PI * 2;
              const rx = Math.cos(ang) * flywheelSpec.trackR;
              const rz = Math.sin(ang) * flywheelSpec.trackR;
              return (
                <group key={idx} position={[rx, 0, rz]} rotation={[0, -ang + Math.PI / 2, 0]}>
                  <DraftingMesh
                    geometry={flywheelGeos.kioskWallGeo}
                    fillHex={palette.surfaceBg}
                    finish="paper"
                    outlineHex={palette.outlineInk}
                    creaseHex={palette.creaseInk}
                    outlineThicknessPx={1.05}
                  />
                  <DraftingMesh
                    geometry={flywheelGeos.kioskAwningGeo}
                    fillHex={idx % 2 === 0 ? palette.primary : palette.profit}
                    finish="anodized"
                    outlineHex={palette.outlineInk}
                    creaseHex={palette.outlineInk}
                    outlineThicknessPx={1.05}
                  />
                </group>
              );
            })}
          </group>
        </group>
      )}

      {/* Pack-Driven Interactive Drilldown Stations — EVERY station sits on its exact `getS5HotspotLocalAnchor`! */}
      {stations.map((st) => {
        const isHi = hoveredHotspotId === st.hotspot.hotspot_id;
        const worldFocus = s5LocalToWorld(st.leaderTarget);
        const events = {
          onPointerOver: (e: { stopPropagation: () => void }) => {
            e.stopPropagation();
            onHoverHotspot(st.hotspot.hotspot_id);
            onHoverTelemetry?.({
              id: st.hotspot.hotspot_id,
              title: st.hotspot.label,
              subtitle:
                lang === 'en'
                  ? '450ms Blueprint Morph Inverse-Registered Station'
                  : '450ms Blueprint Morph 反向配准工位',
              metricText:
                lang === 'en'
                  ? 'Click for Ortho Push-In → 1px Blueprint Dissolve → 25% Explode'
                  : '点击执行正交推镜 → 1px 蓝图网格溶出 → 25% 轻拉爆',
              badgeText: 'Blueprint Morph',
              targetLayer: 'S6',
              targetCapsuleId: st.hotspot.target_s6_capsule_id,
              drilldownHint: `${getSpatialDrilldownHint('S5', lang)} (${st.hotspot.label})`,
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
            onTriggerDrilldown(st.hotspot.target_s6_capsule_id);
          },
        };

        return (
          <group
            key={st.hotspot.hotspot_id}
            position={[st.anchor[0], 0, st.anchor[2]]}
            scale={[st.stationScale, st.stationScale, st.stationScale]}
            userData={{
              hotspotId: st.hotspot.hotspot_id,
              targetCapsuleId: st.hotspot.target_s6_capsule_id,
              archetype: st.archetype,
            }}
          >
            {renderStationBundle(st.bundle, isHi, events)}
          </group>
        );
      })}

      {/* Non-Drilldown Secondary Vintage Asset Complex (Cryo Tank Farm / Cold-Chain AS/RS Hub) */}
      {secondaryContext && (
        <group position={[secondaryContext.pos[0], 0, secondaryContext.pos[2]]} scale={1.15}>
          {renderStationBundle(secondaryContext.bundle, false)}
        </group>
      )}
    </group>
  );
};
