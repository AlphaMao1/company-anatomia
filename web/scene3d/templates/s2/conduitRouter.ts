import * as THREE from 'three';
import { z } from 'zod';
import {
  S2ValueChainSceneSchema,
  SupplyChainRelationEdgeSchema,
} from '../../../../src/schema/scene.js';
import {
  S2ArchitecturalArchetypeId,
  SupplyChainEntityNode,
  resolveEntityArchetype,
} from './archetypeTaxonomy.js';
import {
  CompiledArchitecturalComplex,
  buildArchitecturalComplex,
} from './industrialComplexes.js';
import {
  addBox,
  addCylinder,
  createArchitecturalBuckets,
  mergeBucket,
  pushNormalizedPart,
} from './architecturalPrimitives.js';

type S2SceneSpec = z.infer<typeof S2ValueChainSceneSchema>;
export type SupplyChainRelationEdge = z.infer<typeof SupplyChainRelationEdgeSchema>;

export interface PlacedArchitecturalSite {
  readonly entity: SupplyChainEntityNode;
  readonly archetype: S2ArchitecturalArchetypeId;
  readonly complex: CompiledArchitecturalComplex;
  readonly position: readonly [number, number, number];
  readonly scale: number;
  /** Local anchor tailored to dockSide (`left` | `right` | `top` | `bottom`) for short, non-occluding leader lines */
  readonly calloutAnchorLocal: readonly [number, number, number];
}

export interface RoutedSupplyConduit {
  readonly edge: SupplyChainRelationEdge;
  readonly curve: THREE.CatmullRomCurve3;
  readonly tubeGeo: THREE.BufferGeometry;
  readonly isIntraCoreBridge: boolean;
  readonly isCustomerOfftake: boolean;
  readonly isTier1: boolean;
  readonly carrierCount: number;
}

export interface CompiledS2ArchitecturalBoard {
  readonly sites: readonly PlacedArchitecturalSite[];
  readonly conduits: readonly RoutedSupplyConduit[];
  readonly upstreamPlinthShellGeo: THREE.BufferGeometry | null;
  readonly upstreamPlinthSecondaryGeo: THREE.BufferGeometry | null;
  readonly corePlinthShellGeo: THREE.BufferGeometry | null;
  readonly corePlinthAccentGeo: THREE.BufferGeometry | null;
  readonly downstreamPlinthShellGeo: THREE.BufferGeometry | null;
  readonly downstreamPlinthSecondaryGeo: THREE.BufferGeometry | null;
  readonly blueprintGridLinesGeo: THREE.BufferGeometry;
  readonly trestleAndSkybridgeTrussGeo: THREE.BufferGeometry | null;
  readonly skybridgeDeckGeo: THREE.BufferGeometry | null;
  readonly dispose: () => void;
}

function appendBlueprintDatumGrid(
  segments: number[],
  cx: number,
  topY: number,
  cz: number,
  w: number,
  d: number,
  step: number = 0.65,
): void {
  const y = topY + 0.006;
  const x0 = cx - w * 0.46;
  const x1 = cx + w * 0.46;
  const z0 = cz - d * 0.46;
  const z1 = cz + d * 0.46;

  for (let x = x0; x <= x1 + 1e-4; x += step) {
    segments.push(x, y, z0, x, y, z1);
  }
  for (let z = z0; z <= z1 + 1e-4; z += step) {
    segments.push(x0, y, z, x1, y, z);
  }

  const tick = 0.14;
  for (const sx of [cx - w * 0.48, cx + w * 0.48]) {
    for (const sz of [cz - d * 0.48, cz + d * 0.48]) {
      segments.push(sx - tick, y + 0.003, sz, sx + tick, y + 0.003, sz);
      segments.push(sx, y + 0.003, sz - tick, sx, y + 0.003, sz + tick);
    }
  }
}

/**
 * Builds a segmented/dashed 3D conduit geometry for `tier2` (`certified_component`) relations
 * so `tier1` (solid continuous tube) vs `tier2` (dashed architectural sleeve track) has unmistakable dual-encoding!
 */
function buildSegmentedTubeGeometry(
  curve: THREE.CatmullRomCurve3,
  radius: number,
  dashCount: number = 14,
): THREE.BufferGeometry {
  const bucket: THREE.BufferGeometry[] = [];
  const totalLen = curve.getLength();
  const dashLen = (totalLen / dashCount) * 0.58;
  const tmpPt = new THREE.Vector3();
  const tmpTan = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion();
  const eul = new THREE.Euler();

  for (let i = 0; i < dashCount; i++) {
    const tMid = (i + 0.5) / dashCount;
    curve.getPointAt(tMid, tmpPt);
    curve.getTangentAt(tMid, tmpTan);
    quat.setFromUnitVectors(yAxis, tmpTan.normalize());
    eul.setFromQuaternion(quat);
    addCylinder(
      bucket,
      radius,
      radius,
      dashLen,
      7,
      tmpPt.x,
      tmpPt.y,
      tmpPt.z,
      eul.x,
      eul.y,
      eul.z,
    );
  }
  return mergeBucket(bucket) ?? new THREE.BufferGeometry();
}

function resolveCalloutAnchorLocal(
  ent: SupplyChainEntityNode,
  complex: CompiledArchitecturalComplex,
  colIndex: number = 0,
): readonly [number, number, number] {
  const [rx, ry, rz] = complex.roofAnchorLocal;
  if (ent.leader_line_dock_side === 'bottom') {
    // Anchor at front apron/canopy so bottom-docked callout line never crosses over building facade!
    return [0.0, Math.min(ry * 0.52, 0.52), complex.southPortLocal[2] * 0.85];
  }
  if (ent.leader_line_dock_side === 'top') {
    return [rx * 0.5, ry, Math.min(rz, -0.25)];
  }
  if (ent.leader_line_dock_side === 'left') {
    const westBias = colIndex === 0 ? -0.34 : -0.16;
    return [rx + westBias, ry * 0.92, rz];
  }
  if (ent.leader_line_dock_side === 'right') {
    return [Math.max(rx, 0.24), ry * 0.92, rz];
  }
  return complex.roofAnchorLocal;
}

export function compileS2ArchitecturalBoard(spec: S2SceneSpec): CompiledS2ArchitecturalBoard {
  const upEntities = spec.entities.filter((e) => e.stage === 'upstream');
  const midEntities = spec.entities.filter((e) => e.stage === 'midstream_core');
  const downEntities = spec.entities.filter((e) => e.stage === 'downstream');

  const sites: PlacedArchitecturalSite[] = [];
  const siteById = new Map<string, PlacedArchitecturalSite>();

  const upPlinth = createArchitecturalBuckets();
  const corePlinth = createArchitecturalBuckets();
  const downPlinth = createArchitecturalBuckets();
  const trestleBuckets = createArchitecturalBuckets();
  const gridSegments: number[] = [];

  // --- 1. UPSTREAM STEPPED ARCHITECTURAL ZONE (x = -3.52) ---
  const UP_X = -3.52;
  const isTwoColUpstream = upEntities.length >= 4;
  if (isTwoColUpstream) {
    addBox(upPlinth.secondary, 3.42, 0.16, 6.26, UP_X, 0.08, -0.06);
    addBox(upPlinth.shell, 3.28, 0.52, 2.02, UP_X, 0.34, -2.06);
    addBox(upPlinth.shell, 3.28, 0.32, 2.02, UP_X, 0.24, -0.04);
    addBox(upPlinth.shell, 3.28, 0.14, 2.06, UP_X, 0.15, 1.98);
    appendBlueprintDatumGrid(gridSegments, UP_X, 0.6, -2.06, 3.12, 1.9, 0.62);
    appendBlueprintDatumGrid(gridSegments, UP_X, 0.4, -0.04, 3.12, 1.9, 0.62);
    appendBlueprintDatumGrid(gridSegments, UP_X, 0.22, 1.98, 3.12, 1.9, 0.62);

    const rows = Math.ceil(upEntities.length / 2);
    upEntities.forEach((ent, idx) => {
      const row = Math.floor(idx / 2);
      const col = idx % 2;
      const rowFrac = rows <= 1 ? 0.5 : row / (rows - 1);
      const x = col === 0 ? UP_X - 0.74 : UP_X + 0.74;
      const zCenter = -2.22 + rowFrac * 4.16 + (col === 1 ? 0.44 : -0.14);
      const yDeck = row === 0 ? 0.6 : row === 1 ? 0.4 : 0.22;
      const archetype = resolveEntityArchetype(ent, idx);
      const complex = buildArchitecturalComplex(archetype);
      const site: PlacedArchitecturalSite = {
        entity: ent,
        archetype,
        complex,
        position: [x, yDeck, zCenter],
        scale: 0.85,
        calloutAnchorLocal: resolveCalloutAnchorLocal(ent, complex, col),
      };
      sites.push(site);
      siteById.set(ent.id, site);
    });
  } else {
    addBox(upPlinth.secondary, 2.66, 0.16, 5.04, UP_X, 0.08, 0.06);
    addBox(upPlinth.shell, 2.52, 0.38, 2.42, UP_X, 0.27, -1.18);
    addBox(upPlinth.shell, 2.52, 0.18, 2.44, UP_X, 0.17, 1.28);
    appendBlueprintDatumGrid(gridSegments, UP_X, 0.46, -1.18, 2.36, 2.24, 0.62);
    appendBlueprintDatumGrid(gridSegments, UP_X, 0.26, 1.28, 2.36, 2.24, 0.62);

    upEntities.forEach((ent, idx) => {
      const count = upEntities.length;
      const z = count === 1 ? 0 : -1.18 + (idx / (count - 1)) * 2.46;
      const yDeck = idx === 0 ? 0.46 : 0.26;
      const archetype = resolveEntityArchetype(ent, idx);
      const complex = buildArchitecturalComplex(archetype);
      const site: PlacedArchitecturalSite = {
        entity: ent,
        archetype,
        complex,
        position: [UP_X, yDeck, z],
        scale: 1.02,
        calloutAnchorLocal: resolveCalloutAnchorLocal(ent, complex, 0),
      };
      sites.push(site);
      siteById.set(ent.id, site);
    });
  }

  // --- 2. MIDSTREAM VERTICALLY-INTEGRATED CORE MONUMENT PLINTH (x = 0.0) ---
  const coreZSpan = midEntities.length >= 2 ? 4.96 : 3.72;
  addBox(corePlinth.accent, 3.08, 0.24, coreZSpan + 0.24, 0.0, 0.12, 0.02);
  addBox(corePlinth.shell, 2.92, 0.48, coreZSpan, 0.0, 0.46, 0.02);
  for (const bx of [-1.44, 1.44]) {
    for (const bz of [-coreZSpan * 0.48, 0.02, coreZSpan * 0.5]) {
      addBox(corePlinth.accent, 0.14, 0.68, 0.14, bx, 0.35, bz);
    }
  }
  appendBlueprintDatumGrid(gridSegments, 0.0, 0.7, 0.02, 2.78, coreZSpan - 0.18, 0.64);

  midEntities.forEach((ent, idx) => {
    const count = midEntities.length;
    const z = count === 1 ? -0.02 : -1.32 + (idx / (count - 1)) * 2.66;
    const archetype = resolveEntityArchetype(ent, idx);
    const complex = buildArchitecturalComplex(archetype);
    const site: PlacedArchitecturalSite = {
      entity: ent,
      archetype,
      complex,
      position: [0.0, 0.7, z],
      scale: count === 1 ? 1.02 : 0.96,
      calloutAnchorLocal: resolveCalloutAnchorLocal(ent, complex, 0),
    };
    sites.push(site);
    siteById.set(ent.id, site);
  });

  // --- 3. DOWNSTREAM OFFTAKE & MONETIZATION STEPPED ZONE (x = +3.52) ---
  const DOWN_X = 3.52;
  const downSpanZ = downEntities.length >= 3 ? 5.74 : 4.96;
  addBox(downPlinth.secondary, 2.64, 0.16, downSpanZ, DOWN_X, 0.08, 0.06);
  if (downEntities.length >= 3) {
    addBox(downPlinth.shell, 2.5, 0.46, 1.86, DOWN_X, 0.31, -1.9);
    addBox(downPlinth.shell, 2.5, 0.28, 1.86, DOWN_X, 0.22, 0.04);
    addBox(downPlinth.shell, 2.5, 0.14, 1.88, DOWN_X, 0.15, 1.98);
    appendBlueprintDatumGrid(gridSegments, DOWN_X, 0.54, -1.9, 2.34, 1.72, 0.62);
    appendBlueprintDatumGrid(gridSegments, DOWN_X, 0.36, 0.04, 2.34, 1.72, 0.62);
    appendBlueprintDatumGrid(gridSegments, DOWN_X, 0.22, 1.98, 2.34, 1.72, 0.62);
  } else {
    addBox(downPlinth.shell, 2.5, 0.38, 2.36, DOWN_X, 0.27, -1.14);
    addBox(downPlinth.shell, 2.5, 0.18, 2.38, DOWN_X, 0.17, 1.28);
    appendBlueprintDatumGrid(gridSegments, DOWN_X, 0.46, -1.14, 2.34, 2.18, 0.62);
    appendBlueprintDatumGrid(gridSegments, DOWN_X, 0.26, 1.28, 2.34, 2.18, 0.62);
  }

  downEntities.forEach((ent, idx) => {
    const count = downEntities.length;
    const z =
      count === 1
        ? 0
        : count >= 3
          ? -1.9 + (idx / (count - 1)) * 3.88
          : -1.14 + (idx / (count - 1)) * 2.42;
    const yDeck =
      count >= 3
        ? idx === 0
          ? 0.54
          : idx === 1
            ? 0.36
            : 0.22
        : idx === 0
          ? 0.46
          : 0.26;
    const archetype = resolveEntityArchetype(ent, idx);
    const complex = buildArchitecturalComplex(archetype);
    const site: PlacedArchitecturalSite = {
      entity: ent,
      archetype,
      complex,
      position: [DOWN_X, yDeck, z],
      scale: count >= 3 ? 0.92 : 1.02,
      calloutAnchorLocal: resolveCalloutAnchorLocal(ent, complex, 0),
    };
    sites.push(site);
    siteById.set(ent.id, site);
  });

  // --- 4. INTER-ZONE PIPE-RACK VIADUCT TRESTLES & ORTHOGONAL-ISOMETRIC CONDUITS ---
  for (const [corridorX, zList] of [
    [-1.68, [-1.7, 0.0, 1.7]] as const,
    [1.82, [-1.6, 0.0, 1.6]] as const,
  ]) {
    for (const tz of zList) {
      addBox(trestleBuckets.fineTruss, 0.042, 0.68, 0.042, corridorX, 0.34, tz - 0.16);
      addBox(trestleBuckets.fineTruss, 0.042, 0.68, 0.042, corridorX, 0.34, tz + 0.16);
      addBox(trestleBuckets.fineTruss, 0.16, 0.042, 0.4, corridorX, 0.68, tz);
    }
    addBox(trestleBuckets.fineTruss, 0.07, 0.036, 3.8, corridorX, 0.66, 0.0);
  }

  const conduits: RoutedSupplyConduit[] = [];
  const activeEdges = spec.edges.filter((e) => e.relation_strength !== 'tier3');

  activeEdges.forEach((edge, edgeIdx) => {
    const fromSite = siteById.get(edge.from_entity_id);
    const toSite = siteById.get(edge.to_entity_id);
    if (!fromSite || !toSite) return;

    const isIntraCoreBridge =
      fromSite.entity.stage === 'midstream_core' && toSite.entity.stage === 'midstream_core';
    const isCustomerOfftake =
      edge.relation_type === 'customer_offtake' || toSite.entity.stage === 'downstream';
    const isTier1 = edge.relation_strength === 'tier1';
    const confScore = edge.evidence_confidence.score;

    let waypoints: THREE.Vector3[];

    if (isIntraCoreBridge) {
      const pStart = new THREE.Vector3(
        fromSite.position[0] + fromSite.complex.southPortLocal[0] * fromSite.scale,
        fromSite.position[1] + 0.44,
        fromSite.position[2] + fromSite.complex.southPortLocal[2] * fromSite.scale - 0.05,
      );
      const pEnd = new THREE.Vector3(
        toSite.position[0] + toSite.complex.northPortLocal[0] * toSite.scale,
        toSite.position[1] + 0.44,
        toSite.position[2] + toSite.complex.northPortLocal[2] * toSite.scale + 0.05,
      );
      const spanLen = Math.max(0.3, pEnd.z - pStart.z);
      const midZ = (pStart.z + pEnd.z) * 0.5;
      addBox(trestleBuckets.secondary, 0.36, 0.21, spanLen, pStart.x, pStart.y - 0.02, midZ);
      addBox(trestleBuckets.fineTruss, 0.4, 0.032, spanLen, pStart.x, pStart.y + 0.1, midZ);
      addBox(trestleBuckets.fineTruss, 0.05, 0.38, 0.05, pStart.x - 0.15, 0.88, midZ);
      addBox(trestleBuckets.fineTruss, 0.05, 0.38, 0.05, pStart.x + 0.15, 0.88, midZ);

      waypoints = [
        new THREE.Vector3(pStart.x, pStart.y + 0.13, pStart.z),
        new THREE.Vector3(pStart.x, pStart.y + 0.13, midZ),
        new THREE.Vector3(pEnd.x, pEnd.y + 0.13, pEnd.z),
      ];
    } else if (fromSite.entity.stage === 'upstream') {
      const start = new THREE.Vector3(
        fromSite.position[0] + fromSite.complex.eastPortLocal[0] * fromSite.scale,
        fromSite.position[1] + fromSite.complex.eastPortLocal[1] * fromSite.scale,
        fromSite.position[2] + fromSite.complex.eastPortLocal[2] * fromSite.scale,
      );
      const zSlotOffset = ((edgeIdx % 6) - 2.5) * 0.24;
      const end = new THREE.Vector3(
        toSite.position[0] + toSite.complex.westPortLocal[0] * toSite.scale,
        toSite.position[1] + toSite.complex.westPortLocal[1] * toSite.scale,
        toSite.position[2] + zSlotOffset,
      );
      const corridorX = -1.76 + (edgeIdx % 3) * 0.08;
      const elevatedY = Math.max(start.y, end.y) + 0.12 + (edgeIdx % 2) * 0.05;

      waypoints = [
        start,
        new THREE.Vector3(start.x + 0.24, elevatedY, start.z),
        new THREE.Vector3(corridorX, elevatedY, start.z * 0.84),
        new THREE.Vector3(corridorX, elevatedY, end.z),
        new THREE.Vector3(end.x - 0.2, end.y + 0.04, end.z),
        end,
      ];
    } else {
      const zSlotOffset = ((edgeIdx % 4) - 1.5) * 0.26;
      const start = new THREE.Vector3(
        fromSite.position[0] + fromSite.complex.eastPortLocal[0] * fromSite.scale,
        fromSite.position[1] + fromSite.complex.eastPortLocal[1] * fromSite.scale,
        fromSite.position[2] + zSlotOffset * 0.5,
      );
      const end = new THREE.Vector3(
        toSite.position[0] + toSite.complex.westPortLocal[0] * toSite.scale,
        toSite.position[1] + toSite.complex.westPortLocal[1] * toSite.scale,
        toSite.position[2] + toSite.complex.westPortLocal[2] * toSite.scale,
      );
      const corridorX = 1.78 + (edgeIdx % 2) * 0.09;
      const elevatedY = Math.max(start.y, end.y) + 0.12;

      waypoints = [
        start,
        new THREE.Vector3(start.x + 0.22, elevatedY, start.z),
        new THREE.Vector3(corridorX, elevatedY, start.z),
        new THREE.Vector3(corridorX, elevatedY, end.z),
        new THREE.Vector3(end.x - 0.22, end.y + 0.04, end.z),
        end,
      ];
    }

    const curve = new THREE.CatmullRomCurve3(waypoints, false, 'catmullrom', 0.16);
    const radius = isIntraCoreBridge
      ? 0.055
      : isTier1
        ? 0.026 + confScore * 0.02
        : 0.024;

    let tubeGeo: THREE.BufferGeometry;
    if (isTier1 || isIntraCoreBridge) {
      const rawTube = new THREE.TubeGeometry(curve, 38, radius, 8, false);
      const bucket: THREE.BufferGeometry[] = [];
      pushNormalizedPart(bucket, rawTube);
      tubeGeo = bucket[0]!;
    } else {
      // Segmented architectural sleeve conduit for Tier-2 certified components (dual-encoding!)
      tubeGeo = buildSegmentedTubeGeometry(curve, radius, 16);
    }

    conduits.push({
      edge,
      curve,
      tubeGeo,
      isIntraCoreBridge,
      isCustomerOfftake,
      isTier1,
      carrierCount: isTier1 ? 2 : 1,
    });
  });

  const blueprintGridLinesGeo = new THREE.BufferGeometry();
  blueprintGridLinesGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      gridSegments.length >= 6 ? gridSegments : [0, 0, 0, 0, 0, 0],
      3,
    ),
  );

  const upstreamPlinthShellGeo = mergeBucket(upPlinth.shell);
  const upstreamPlinthSecondaryGeo = mergeBucket(upPlinth.secondary);
  const corePlinthShellGeo = mergeBucket(corePlinth.shell);
  const corePlinthAccentGeo = mergeBucket(corePlinth.accent);
  const downstreamPlinthShellGeo = mergeBucket(downPlinth.shell);
  const downstreamPlinthSecondaryGeo = mergeBucket(downPlinth.secondary);
  const trestleAndSkybridgeTrussGeo = mergeBucket(trestleBuckets.fineTruss);
  const skybridgeDeckGeo = mergeBucket(trestleBuckets.secondary);

  return {
    sites,
    conduits,
    upstreamPlinthShellGeo,
    upstreamPlinthSecondaryGeo,
    corePlinthShellGeo,
    corePlinthAccentGeo,
    downstreamPlinthShellGeo,
    downstreamPlinthSecondaryGeo,
    blueprintGridLinesGeo,
    trestleAndSkybridgeTrussGeo,
    skybridgeDeckGeo,
    dispose: () => {
      for (const s of sites) s.complex.dispose();
      for (const c of conduits) c.tubeGeo.dispose();
      upstreamPlinthShellGeo?.dispose();
      upstreamPlinthSecondaryGeo?.dispose();
      corePlinthShellGeo?.dispose();
      corePlinthAccentGeo?.dispose();
      downstreamPlinthShellGeo?.dispose();
      downstreamPlinthSecondaryGeo?.dispose();
      blueprintGridLinesGeo.dispose();
      trestleAndSkybridgeTrussGeo?.dispose();
      skybridgeDeckGeo?.dispose();
    },
  };
}
