import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useFrame, useThree } from '@react-three/fiber';
import { z } from 'zod';
import { S3PeerArenaSceneSchema } from '../../../src/schema/scene.js';
import { ThemePalette } from '../../lib/colorTokens.js';
import { DraftingMesh, TechnicalSeamLines } from '../materials/DraftingMesh.js';
import {
  formatPeerCapacityValueText,
  formatPeerUnitEconText,
  isNegativeBenchmarkPeer,
  resolveS3ArenaLabels,
} from '../../lib/s3ArenaLabels.js';
import {
  getSpatialDrilldownHint,
  StageDrilldownRequest,
  StageHoverTelemetry,
} from '../interactionContract.js';
import type { UiLang } from '../../i18n/uiStrings.js';

type S3SceneSpec = z.infer<typeof S3PeerArenaSceneSchema>;

export interface ComputeCampusArena3DProps {
  readonly spec: S3SceneSpec;
  readonly palette: ThemePalette;
  readonly lang?: UiLang;
  readonly selectedPeerId: string | null;
  readonly onSelectPeer: (peerId: string | null) => void;
  readonly hoveredPeerId?: string | null;
  readonly onHoverTelemetry?: (telemetry: StageHoverTelemetry | null) => void;
  readonly onDrilldown?: (request: StageDrilldownRequest) => void;
  readonly shouldSuppressClick?: () => boolean;
}

function normalizeGeoForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIdx = geo.index ? geo.toNonIndexed() : geo.clone();
  nonIdx.computeVertexNormals();
  for (const key of Object.keys(nonIdx.attributes)) {
    if (key !== 'position' && key !== 'normal') {
      nonIdx.deleteAttribute(key);
    }
  }
  return nonIdx;
}

function addBoxPart(
  bucket: THREE.BufferGeometry[],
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
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
    g.applyMatrix4(m);
  }
  g.translate(x, y, z);
  bucket.push(normalizeGeoForMerge(g));
  g.dispose();
}

function addCylPart(
  bucket: THREE.BufferGeometry[],
  rTop: number,
  rBot: number,
  h: number,
  radialSegs: number,
  x: number,
  y: number,
  z: number,
  rx: number = 0,
  ry: number = 0,
  rz: number = 0,
): void {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, radialSegs);
  if (rx !== 0 || ry !== 0 || rz !== 0) {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
    g.applyMatrix4(m);
  }
  g.translate(x, y, z);
  bucket.push(normalizeGeoForMerge(g));
  g.dispose();
}

function addSawtoothRoofPart(
  bucket: THREE.BufferGeometry[],
  widthX: number,
  ridgeH: number,
  depthZ: number,
  x: number,
  yBase: number,
  z: number,
): void {
  const shape = new THREE.Shape();
  shape.moveTo(-widthX * 0.5, 0);
  shape.lineTo(widthX * 0.5, 0);
  shape.lineTo(widthX * 0.34, ridgeH);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: depthZ, bevelEnabled: false });
  g.translate(x, yBase, z - depthZ * 0.5);
  bucket.push(normalizeGeoForMerge(g));
  g.dispose();
}

function mergeBucket(bucket: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (bucket.length === 0) {
    return normalizeGeoForMerge(new THREE.BoxGeometry(0.001, 0.001, 0.001));
  }
  const merged = mergeGeometries(bucket, false);
  for (const b of bucket) {
    b.dispose();
  }
  return merged ?? normalizeGeoForMerge(new THREE.BoxGeometry(0.001, 0.001, 0.001));
}

function createCanvas2D(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
}

function useCampusDomOverlay(
  stageHostEl: HTMLElement | null,
  testId: string,
  zIndex: number,
  content: React.ReactNode,
): void {
  const rootRef = useRef<Root | null>(null);

  useLayoutEffect(() => {
    if (!stageHostEl || typeof document === 'undefined') return undefined;
    const hostDiv = document.createElement('div');
    hostDiv.setAttribute('data-testid', testId);
    hostDiv.style.position = 'absolute';
    hostDiv.style.inset = '0';
    hostDiv.style.pointerEvents = 'none';
    hostDiv.style.zIndex = String(zIndex);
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
  }, [stageHostEl, testId, zIndex]);

  useLayoutEffect(() => {
    rootRef.current?.render(<>{content}</>);
  });
}

interface CampusPlacement {
  readonly peer: S3SceneSpec['peers'][number];
  readonly widthM: number;
  readonly depthM: number;
  readonly areaSqm: number;
  readonly wU: number;
  readonly dU: number;
  readonly cxU: number;
  readonly czU: number;
  readonly isHeavyAssetNeg: boolean;
  readonly capacityNorm: number;
}

const BOARD_W_U = 18.6;
const BOARD_D_U = 7.8;

function buildCampusBoardDeckTexture(
  placements: readonly CampusPlacement[],
  metersPerUnit: number,
  palette: ThemePalette,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  const W = 2048;
  const H = 860;
  const canvas = createCanvas2D(W, H);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) return null;

  const wx = (xU: number) => ((xU + BOARD_W_U * 0.5) / BOARD_W_U) * W;
  const wz = (zU: number) => ((zU + BOARD_D_U * 0.5) / BOARD_D_U) * H;
  const pxPerMeterX = W / (BOARD_W_U * metersPerUnit);
  const pxPerMeterZ = H / (BOARD_D_U * metersPerUnit);

  ctx.fillStyle = palette.surfaceBg;
  ctx.fillRect(0, 0, W, H);

  // 1m x 1m fine engineering drafting grid (PURE VECTOR RULING — ZERO occluded ground text!)
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (let xm = 1; xm < BOARD_W_U * metersPerUnit; xm += 1) {
    const px = xm * pxPerMeterX;
    ctx.moveTo(px, 20);
    ctx.lineTo(px, H - 20);
  }
  for (let zm = 1; zm < BOARD_D_U * metersPerUnit; zm += 1) {
    const pz = zm * pxPerMeterZ;
    ctx.moveTo(20, pz);
    ctx.lineTo(W - 20, pz);
  }
  ctx.stroke();

  // 5m x 5m major structural survey grid
  ctx.strokeStyle = palette.gridLine;
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  for (let xm = 5; xm < BOARD_W_U * metersPerUnit; xm += 5) {
    const px = xm * pxPerMeterX;
    ctx.moveTo(px, 20);
    ctx.lineTo(px, H - 20);
  }
  for (let zm = 5; zm < BOARD_D_U * metersPerUnit; zm += 5) {
    const pz = zm * pxPerMeterZ;
    ctx.moveTo(20, pz);
    ctx.lineTo(W - 20, pz);
  }
  ctx.stroke();

  // Rear optical fiber & 220kV power spine datum bus bar across the drafting board
  const spineZ = wz(-3.32);
  ctx.strokeStyle = palette.primary;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 3.0;
  ctx.beginPath();
  ctx.moveTo(42, spineZ);
  ctx.lineTo(W - 42, spineZ);
  ctx.stroke();
  ctx.setLineDash([12, 8]);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(42, spineZ - 10);
  ctx.lineTo(W - 42, spineZ - 10);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  // Double outer blueprint frame
  ctx.strokeStyle = palette.borderStrong;
  ctx.lineWidth = 3.2;
  ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.lineWidth = 1.2;
  ctx.strokeRect(24, 24, W - 48, H - 48);

  // Per-campus architectural dimension extension ticks & rear spine feeder tap lines
  placements.forEach((pl) => {
    const xL = wx(pl.cxU - pl.wU * 0.5);
    const xR = wx(pl.cxU + pl.wU * 0.5);
    const xMid = wx(pl.cxU);
    const zBack = wz(pl.czU - pl.dU * 0.5);
    const zFront = wz(pl.czU + pl.dU * 0.5);
    const accent = pl.peer.is_subject_company
      ? palette.primary
      : pl.isHeavyAssetNeg
        ? palette.danger
        : palette.profit;

    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    // Width dimension ticks at front edge
    ctx.moveTo(xL, zFront + 6);
    ctx.lineTo(xL, zFront + 24);
    ctx.moveTo(xR, zFront + 6);
    ctx.lineTo(xR, zFront + 24);
    ctx.moveTo(xL, zFront + 16);
    ctx.lineTo(xR, zFront + 16);

    // Depth dimension ticks along right edge
    ctx.moveTo(xR + 6, zBack);
    ctx.lineTo(xR + 22, zBack);
    ctx.moveTo(xR + 6, zFront);
    ctx.lineTo(xR + 22, zFront);
    ctx.moveTo(xR + 14, zBack);
    ctx.lineTo(xR + 14, zFront);

    // Feeder spur connecting rear spine datum to each campus bay
    if (!pl.isHeavyAssetNeg) {
      ctx.moveTo(xMid, spineZ);
      ctx.lineTo(xMid, zBack);
    }
    ctx.stroke();
  });

  const tex = new THREE.CanvasTexture(canvas as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

interface ComputeCampusMeshes {
  readonly slabGeo: THREE.BufferGeometry;
  readonly shellGeo: THREE.BufferGeometry;
  readonly hardwareGeo: THREE.BufferGeometry;
  readonly accentGeo: THREE.BufferGeometry;
  readonly seamPositions: Float32Array;
  readonly dispose: () => void;
}

/**
 * Builds Bartosz Ciechanowski x SCMP 1:1 isometric architectural cutaway geometry for each peer:
 * - High-ratio AI Cloud / Digital Platform peers: multi-bay liquid-cooled GPU compute halls,
 *   rooftop dry-cooler chiller arrays with twin axial fans, high-voltage substation transformer yards,
 *   and optical fiber spine conduits scaled proportionally to physical footprint & MW capacity;
 * - Low-ratio heavy-asset negative benchmarks (<= 35% ratio or >= 120 sqm): sprawling sawtooth
 *   1P fulfillment warehouse shed bays, pallet racking aisles, central belt sorter & front loading docks!
 */
function buildComputeCampusGeometries(pl: CampusPlacement): ComputeCampusMeshes {
  const { wU, dU, peer, isHeavyAssetNeg, capacityNorm } = pl;
  const slabParts: THREE.BufferGeometry[] = [];
  const shellParts: THREE.BufferGeometry[] = [];
  const hardwareParts: THREE.BufferGeometry[] = [];
  const accentParts: THREE.BufferGeometry[] = [];
  const seamPts: number[] = [];

  const pushSeg = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    seamPts.push(x0, y0, z0, x1, y1, z1);
  };

  const zBack = -dU * 0.5;
  const zFront = dU * 0.5;
  const xLeft = -wU * 0.5;
  const xRight = wU * 0.5;
  const wallT = 0.072;

  // 1. 1:1 Concrete Foundation Plinth Slab
  addBoxPart(slabParts, wU, 0.13, dU, 0, 0.065, 0);

  if (isHeavyAssetNeg) {
    // =========================================================================
    // HEAVY-ASSET 1P FULFILLMENT WAREHOUSE SHED + LOADING DOCKS (Negative Benchmark)
    // =========================================================================
    const shedH = 0.92;
    const lowCutH = 0.24;

    // Rear wall + left structural bay wall + stepped cutaway right wall
    addBoxPart(shellParts, wU, shedH, wallT, 0, 0.13 + shedH * 0.5, zBack + wallT * 0.5);
    addBoxPart(shellParts, wallT, shedH, dU * 0.84, xLeft + wallT * 0.5, 0.13 + shedH * 0.5, zBack + dU * 0.42);
    addBoxPart(shellParts, wallT, shedH * 0.85, dU * 0.28, xRight - wallT * 0.5, 0.13 + shedH * 0.425, zBack + dU * 0.14);
    addBoxPart(shellParts, wallT, lowCutH, dU * 0.56, xRight - wallT * 0.5, 0.13 + lowCutH * 0.5, zBack + dU * 0.56);

    // Sawtooth industrial warehouse roof bays over rear 32% of footprint (cutaway exposes massive rack floor!)
    const bayCount = Math.max(3, Math.round(wU / 1.05));
    const bayW = (wU - 0.14) / bayCount;
    const rearRoofD = dU * 0.3;
    for (let b = 0; b < bayCount; b++) {
      const bx = xLeft + 0.07 + bayW * (b + 0.5);
      addSawtoothRoofPart(
        shellParts,
        bayW * 0.96,
        0.24,
        rearRoofD,
        bx,
        0.13 + shedH,
        zBack + rearRoofD * 0.5 + 0.04,
      );
      // Perimeter I-beam structural columns along sawtooth bays
      addBoxPart(shellParts, 0.08, shedH, 0.08, bx - bayW * 0.46, 0.13 + shedH * 0.5, zBack + rearRoofD + 0.04);
    }

    // Massive interior high-bay pallet racking aisles (~72% of floor consumed by 1P inventory!)
    const rackRows = Math.max(3, Math.min(5, Math.floor((dU * 0.56) / 0.54)));
    const rackCols = Math.max(3, Math.min(5, Math.floor((wU - 0.45) / 0.72)));
    const colSpan = (wU - 0.55) / rackCols;
    const rowSpan = (dU * 0.52) / rackRows;
    for (let r = 0; r < rackRows; r++) {
      const rz = zBack + dU * 0.32 + rowSpan * (r + 0.35);
      for (let c = 0; c < rackCols; c++) {
        const rx = xLeft + 0.32 + colSpan * (c + 0.5);
        // Steel pallet upright frame + stacked inventory cartons (crimson-hatched accent)
        addBoxPart(hardwareParts, colSpan * 0.72, 0.46, 0.22, rx, 0.36, rz);
        addBoxPart(accentParts, colSpan * 0.62, 0.2, 0.19, rx, 0.69, rz);
      }
    }

    // Central fulfillment belt conveyor spine connecting racking bays to front dispatch apron
    addBoxPart(shellParts, 0.26, 0.16, dU * 0.54, 0, 0.21, zBack + dU * 0.58);
    pushSeg(0, 0.3, zBack + dU * 0.32, 0, 0.3, zFront - 0.52);

    // Front Dock Levelers & 4 Parked 1P Freight Box-Truck Trailers protruding onto the loading apron
    const dockZ = zFront - 0.28;
    addBoxPart(accentParts, wU * 0.92, 0.24, 0.18, 0, 0.25, dockZ);
    const truckCount = Math.max(3, Math.min(5, Math.floor(wU / 0.85)));
    const tStep = (wU - 0.6) / truckCount;
    for (let ti = 0; ti < truckCount; ti++) {
      const tx = xLeft + 0.3 + tStep * (ti + 0.5);
      // Dock door shutter bay + cargo trailer body + tractor cab nose
      addBoxPart(shellParts, 0.34, 0.34, 0.44, tx, 0.32, zFront - 0.04);
      addBoxPart(accentParts, 0.3, 0.24, 0.18, tx, 0.27, zFront + 0.26);
    }
  } else {
    // =========================================================================
    // HIGH-RATIO MODULAR AI LIQUID-COOLED COMPUTE & PLATFORM INFRASTRUCTURE CAMPUS
    // =========================================================================
    const hallH = 0.88 + capacityNorm * 0.34; // Scales visually with peer MW capacity!
    const lowCutH = 0.24;
    const isUltraCompact = pl.areaSqm <= 32; // e.g., ultra-light marketplace like PDD (28 sqm)

    // Rear & left structural compute-hall enclosure + open isometric cutaway front-right wall
    addBoxPart(shellParts, wU, hallH, wallT, 0, 0.13 + hallH * 0.5, zBack + wallT * 0.5);
    addBoxPart(shellParts, wallT, hallH, dU * 0.92, xLeft + wallT * 0.5, 0.13 + hallH * 0.5, zBack + dU * 0.46);
    addBoxPart(shellParts, wallT, hallH * 0.85, dU * 0.34, xRight - wallT * 0.5, 0.13 + hallH * 0.425, zBack + dU * 0.17);
    addBoxPart(shellParts, wallT, lowCutH, dU * 0.64, xRight - wallT * 0.5, 0.13 + lowCutH * 0.5, zBack + dU * 0.66);

    // Structural roof mezzanine deck over rear 38% supporting Dry-Cooler Chiller Arrays
    const roofDeckD = dU * 0.38;
    const roofDeckZ = zBack + roofDeckD * 0.5 + 0.03;
    addBoxPart(shellParts, wU - 0.06, 0.09, roofDeckD, 0, 0.13 + hallH - 0.04, roofDeckZ);

    // Rooftop Dry-Cooler / Liquid-Cooling Chiller Array with cylindrical axial exhaust shrouds
    const chillerCount = isUltraCompact ? 2 : Math.max(2, Math.min(4, Math.round(wU / 0.62)));
    const chillerStep = (wU - 0.36) / chillerCount;
    const roofTopY = 0.13 + hallH;
    for (let ci = 0; ci < chillerCount; ci++) {
      const cx = xLeft + 0.18 + chillerStep * (ci + 0.5);
      // Louvered heat-exchanger chiller cabinet
      addBoxPart(hardwareParts, chillerStep * 0.72, 0.24, roofDeckD * 0.62, cx, roofTopY + 0.12, roofDeckZ);
      // Cylindrical axial cooling fan shroud atop each chiller bay
      addCylPart(accentParts, 0.12, 0.13, 0.12, 12, cx, roofTopY + 0.28, roofDeckZ);
      // Vertical coolant riser pipe descending into the GPU hall
      addCylPart(accentParts, 0.035, 0.035, hallH * 0.86, 8, cx, 0.13 + hallH * 0.45, zBack + roofDeckD + 0.05);
    }

    // Interior Liquid-Cooled GPU Compute Rack Aisles (High-density cold/hot aisles clearly visible!)
    const rackRows = isUltraCompact ? 2 : Math.max(2, Math.min(3, Math.round((dU * 0.52) / 0.54)));
    const racksPerRow = Math.max(2, Math.min(5, Math.round((wU * 0.64) / 0.34)));
    const rackAreaW = wU * 0.64;
    const rackStartX = xLeft + 0.22;
    const rackStepX = rackAreaW / racksPerRow;
    const rackStartZ = zBack + roofDeckD + 0.24;
    const rackStepZ = (dU - roofDeckD - 0.44) / Math.max(1, rackRows);
    const rackH = peer.is_subject_company ? 0.58 : 0.48 + capacityNorm * 0.1;

    for (let r = 0; r < rackRows; r++) {
      const rz = rackStartZ + rackStepZ * (r + 0.42);
      // Overhead CDU liquid coolant distribution manifold rail spanning the GPU aisle
      addBoxPart(
        accentParts,
        rackAreaW * 0.94,
        0.055,
        0.075,
        rackStartX + rackAreaW * 0.5 - 0.04,
        0.13 + rackH + 0.06,
        rz,
      );
      for (let k = 0; k < racksPerRow; k++) {
        const rx = rackStartX + rackStepX * (k + 0.5);
        // High-density liquid-cooled GPU cabinet body + top blade cap
        addBoxPart(hardwareParts, rackStepX * 0.72, rackH, 0.24, rx, 0.13 + rackH * 0.5, rz);
        addBoxPart(accentParts, rackStepX * 0.66, 0.06, 0.1, rx, 0.13 + rackH + 0.03, rz + 0.08);
      }
      // Subtle aisle datum ruling
      pushSeg(rackStartX, 0.145, rz + 0.18, rackStartX + rackAreaW, 0.145, rz + 0.18);
    }

    // High-Voltage Substation Transformer Yard (right-front dedicated power bay)
    const txX = xRight - Math.max(0.36, wU * 0.17);
    const txZ = zFront - Math.max(0.42, dU * 0.22);
    // Main step-down transformer tank + radiator fins
    addBoxPart(shellParts, Math.min(0.46, wU * 0.22), 0.38, Math.min(0.44, dU * 0.22), txX, 0.32, txZ);
    // 3 High-voltage porcelain insulator bushings on top of transformer
    for (let bi = -1; bi <= 1; bi++) {
      addCylPart(accentParts, 0.028, 0.042, 0.2, 8, txX + bi * 0.09, 0.6, txZ);
    }
    // Substation busbar portal frame over transformer yard
    addBoxPart(hardwareParts, 0.045, 0.62, 0.045, txX - 0.18, 0.44, txZ - 0.22);
    addBoxPart(hardwareParts, 0.045, 0.62, 0.045, txX + 0.18, 0.44, txZ - 0.22);
    addBoxPart(hardwareParts, 0.42, 0.045, 0.045, txX, 0.74, txZ - 0.22);

    // Fiber Spine Conduit & Rear Optical Trunk Tower (connecting campus back to backbone bus)
    addBoxPart(accentParts, 0.16, hallH + 0.18, 0.16, 0, 0.13 + (hallH + 0.18) * 0.5, zBack + 0.1);
    addBoxPart(accentParts, wU * 0.88, 0.09, 0.11, 0, 0.13 + hallH - 0.06, zFront - 0.06);
    // Front structural fascia pilasters framing the cutaway
    addBoxPart(shellParts, 0.08, hallH, 0.08, xLeft + 0.05, 0.13 + hallH * 0.5, zFront - 0.05);
    addBoxPart(shellParts, 0.08, hallH * 0.86, 0.08, xRight - 0.05, 0.13 + hallH * 0.43, zFront - 0.05);

    // Optical spine conduit trace from rear spine tower to front gateway portal
    pushSeg(0, 0.13 + hallH + 0.18, zBack + 0.1, 0, 0.13 + hallH + 0.18, zBack - 0.32);
    pushSeg(txX, 0.74, txZ - 0.22, rackStartX + rackAreaW * 0.85, 0.13 + rackH + 0.06, rackStartZ);
  }

  const slabGeo = mergeBucket(slabParts);
  const shellGeo = mergeBucket(shellParts);
  const hardwareGeo = mergeBucket(hardwareParts);
  const accentGeo = mergeBucket(accentParts);

  return {
    slabGeo,
    shellGeo,
    hardwareGeo,
    accentGeo,
    seamPositions: new Float32Array(seamPts),
    dispose: () => {
      slabGeo.dispose();
      shellGeo.dispose();
      hardwareGeo.dispose();
      accentGeo.dispose();
    },
  };
}

interface ProjectedCampusPlaque {
  readonly peerId: string;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly cardLeft: number;
  readonly cardTop: number;
  readonly cardW: number;
}

export const ComputeCampusArena3D: React.FC<ComputeCampusArena3DProps> = ({
  spec,
  palette,
  lang = 'zh',
  selectedPeerId,
  onSelectPeer,
  hoveredPeerId: externalHoveredPeerId = null,
  onHoverTelemetry,
  onDrilldown,
  shouldSuppressClick,
}) => {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const boardGroupRef = useRef<THREE.Group | null>(null);
  const lastPlaqueHashRef = useRef<string>('');
  const [localHoveredId, setLocalHoveredId] = useState<string | null>(null);
  const [plaques, setPlaques] = useState<readonly ProjectedCampusPlaque[]>([]);
  const hoveredId = localHoveredId ?? externalHoveredPeerId;

  const labels = useMemo(() => resolveS3ArenaLabels(spec, lang), [spec, lang]);

  const stageHostEl = useMemo(() => {
    if (typeof document === 'undefined') return null;
    return (
      (gl.domElement.closest('[data-testid="persistent-3d-stage"]') as HTMLElement | null) ??
      gl.domElement.parentElement
    );
  }, [gl]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    document.body.style.cursor = hoveredId ? 'pointer' : 'auto';
    return () => {
      document.body.style.cursor = 'auto';
    };
  }, [hoveredId]);

  const { placements, metersPerUnit } = useMemo(() => {
    const gapU = 0.84;
    const rawMetrics = spec.peers.map((peer) => {
      const areaSqm = peer.physical_height_or_area_m;
      const widthM = peer.physical_width_or_diameter_m;
      const depthM = areaSqm / Math.max(0.5, widthM);
      return { peer, areaSqm, widthM, depthM };
    });

    const sumWidthM = rawMetrics.reduce((s, r) => s + r.widthM, 0);
    const maxDepthM = Math.max(1, ...rawMetrics.map((r) => r.depthM));
    const usableW = BOARD_W_U - 1.5 - gapU * Math.max(0, rawMetrics.length - 1);
    const usableD = BOARD_D_U - 1.8;
    const mpu = Math.max(2.62, sumWidthM / Math.max(4, usableW), maxDepthM / Math.max(3, usableD));

    const maxCap = Math.max(1, ...spec.peers.map((p) => p.capacity_metric_value.value ?? 0));
    const sized = rawMetrics.map((r) => ({
      ...r,
      wU: r.widthM / mpu,
      dU: r.depthM / mpu,
      isHeavyAssetNeg: isNegativeBenchmarkPeer(r.peer, spec),
      capacityNorm: Math.max(0.18, Math.min(1.0, (r.peer.capacity_metric_value.value ?? 0) / maxCap)),
    }));

    const totalSpanU =
      sized.reduce((acc, it) => acc + it.wU, 0) + gapU * Math.max(0, sized.length - 1);
    let cursor = -totalSpanU * 0.5;
    const rearDatumZ = -3.08;

    const list: CampusPlacement[] = sized.map((it) => {
      const cxU = cursor + it.wU * 0.5;
      cursor += it.wU + gapU;
      const czU = rearDatumZ + it.dU * 0.5;
      return { ...it, cxU, czU };
    });

    return { placements: list, metersPerUnit: mpu };
  }, [spec]);

  const boardAssets = useMemo(() => {
    const plinthParts: THREE.BufferGeometry[] = [];
    addBoxPart(plinthParts, BOARD_W_U + 0.34, 0.24, BOARD_D_U + 0.34, 0, -0.14, 0);
    // Elevated rear fiber backbone spine rail running along the top of the board
    addBoxPart(plinthParts, BOARD_W_U - 0.9, 0.08, 0.14, 0, 0.04, -3.32);
    const boardPlinthGeo = mergeBucket(plinthParts);

    const deckPlaneGeo = new THREE.PlaneGeometry(BOARD_W_U, BOARD_D_U);
    deckPlaneGeo.rotateX(-Math.PI / 2);

    const campuses = placements.map((pl) => ({
      placement: pl,
      meshes: buildComputeCampusGeometries(pl),
    }));

    return {
      boardPlinthGeo,
      deckPlaneGeo,
      campuses,
    };
  }, [placements]);

  const deckTexture = useMemo(
    () => buildCampusBoardDeckTexture(placements, metersPerUnit, palette),
    [placements, metersPerUnit, palette],
  );

  useEffect(() => {
    return () => {
      boardAssets.boardPlinthGeo.dispose();
      boardAssets.deckPlaneGeo.dispose();
      boardAssets.campuses.forEach((c) => c.meshes.dispose());
    };
  }, [boardAssets]);

  useEffect(() => {
    return () => {
      deckTexture?.dispose();
    };
  }, [deckTexture]);

  // Project each campus front plinth anchor into zero-overlap native DOM plaques (turntable-safe!)
  useFrame(() => {
    const g = boardGroupRef.current;
    if (!g) return;
    g.updateMatrixWorld(true);

    const W = Math.max(480, size.width);
    const H = Math.max(360, size.height);
    const count = Math.max(1, placements.length);
    const minGap = 8;
    const cardW = Math.min(168, Math.max(118, Math.floor((W - 28 - minGap * (count - 1)) / count)));
    const cardH = 74;
    const tmp = new THREE.Vector3();

    camera.updateMatrixWorld();
    const raw = placements.map((pl) => {
      tmp.set(pl.cxU, 0.08, pl.czU + pl.dU * 0.5 + 0.08);
      tmp.applyMatrix4(g.matrixWorld);
      tmp.project(camera);
      return {
        pl,
        ax: Math.round(((tmp.x + 1) * 0.5) * W),
        ay: Math.round(((1 - tmp.y) * 0.5) * H),
      };
    });

    const sorted = [...raw].sort((a, b) => a.ax - b.ax);
    const lefts = sorted.map((r) =>
      Math.max(12, Math.min(W - cardW - 12, Math.round(r.ax - cardW * 0.5))),
    );
    for (let i = 1; i < lefts.length; i++) {
      if (lefts[i]! < lefts[i - 1]! + cardW + minGap) {
        lefts[i] = lefts[i - 1]! + cardW + minGap;
      }
    }
    if (lefts[lefts.length - 1]! > W - cardW - 12) {
      lefts[lefts.length - 1] = W - cardW - 12;
      for (let i = lefts.length - 2; i >= 0; i--) {
        if (lefts[i]! > lefts[i + 1]! - cardW - minGap) {
          lefts[i] = Math.max(12, lefts[i + 1]! - cardW - minGap);
        }
      }
    }

    const rowTop = H - cardH - 10;
    const next: ProjectedCampusPlaque[] = sorted.map((r, idx) => ({
      peerId: r.pl.peer.id,
      anchorX: r.ax,
      anchorY: r.ay,
      cardLeft: lefts[idx]!,
      cardTop: rowTop,
      cardW,
    }));

    const hash = next.map((p) => `${p.peerId}:${p.anchorX},${p.anchorY},${p.cardLeft}`).join('|');
    if (hash !== lastPlaqueHashRef.current) {
      lastPlaqueHashRef.current = hash;
      setPlaques(next);
    }
  });

  const computeCampusWorldAnchor = (pl: CampusPlacement): readonly [number, number, number] => {
    const v = new THREE.Vector3(pl.cxU, 0.5, pl.czU);
    v.applyEuler(new THREE.Euler(0.56, -0.2, 0));
    v.y -= 0.14;
    return [Number(v.x.toFixed(3)), Number(v.y.toFixed(3)), Number(v.z.toFixed(3))];
  };

  const emitCampusHover = (pl: CampusPlacement) => {
    setLocalHoveredId(pl.peer.id);
    const capText = formatPeerCapacityValueText(pl.peer, spec, false, lang);
    const econText = formatPeerUnitEconText(pl.peer, lang);
    onHoverTelemetry?.({
      id: pl.peer.id,
      title: `${pl.peer.company_name} · ${pl.peer.product_or_format_name}`,
      subtitle:
        lang === 'en'
          ? `1:1 Scale ${pl.areaSqm}m² (${pl.widthM.toFixed(1)}m × ${pl.depthM.toFixed(1)}m)`
          : `1:1 比例尺 ${pl.areaSqm}㎡ (${pl.widthM.toFixed(1)}m × ${pl.depthM.toFixed(1)}m)`,
      metricText: `${labels.capacityBarLabel} ${capText} · ${labels.unitEconomicsBarLabel} ${econText}`,
      badgeText: `${labels.ratioShortLabel} ${Math.round(pl.peer.reusable_or_self_owned_ratio * 100)}%`,
      targetLayer: 'S4',
      drilldownHint:
        lang === 'en'
          ? `${getSpatialDrilldownHint('S3', lang)} (Frozen Strip)`
          : `${getSpatialDrilldownHint('S3', lang)}（冻结铭牌）`,
      worldFocusPoint: computeCampusWorldAnchor(pl),
    });
  };

  const clearCampusHover = (peerId: string) => {
    setLocalHoveredId((prev) => (prev === peerId ? null : prev));
    onHoverTelemetry?.(null);
  };

  const fireCampusDrill = (pl: CampusPlacement) => {
    if (shouldSuppressClick?.()) return;
    if (onDrilldown) {
      onDrilldown({
        sourceLayer: 'S3',
        targetLayer: 'S4',
        worldFocusPoint: computeCampusWorldAnchor(pl),
        entityId: pl.peer.id,
      });
    }
    onSelectPeer(pl.peer.id);
  };

  const s3OverlayNode =
    plaques.length > 0 ? (
      <>
        <div
          className="tabular-nums-mono"
          style={{
            position: 'absolute',
            right: 18,
            top: 140,
            padding: '3px 9px',
            fontSize: 11,
            fontWeight: 600,
            color: 'var(--ink-secondary)',
            backgroundColor: 'color-mix(in srgb, var(--surface) 94%, transparent)',
            border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-pill)',
          }}
        >
          {lang === 'en'
            ? 'SCMP 1:1 AI Compute & Facility Plan Scale · Minor 1.0m × 1.0m · Major 5.0m × 5.0m'
            : 'SCMP 1:1 智算与设施平面比例尺 · 细格 1.0m × 1.0m · 粗格 5.0m × 5.0m'}
        </div>

        <svg
          width={size.width}
          height={size.height}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        >
          {plaques.map((sp) => {
            const pl = placements.find((x) => x.peer.id === sp.peerId);
            if (!pl) return null;
            const accent = pl.peer.is_subject_company
              ? palette.primary
              : pl.isHeavyAssetNeg
                ? palette.danger
                : palette.profit;
            const isHi = selectedPeerId === sp.peerId || hoveredId === sp.peerId;
            const cardMidX = sp.cardLeft + sp.cardW * 0.5;
            const safeAnchorY = Math.min(sp.cardTop - 8, sp.anchorY);
            const elbowY = Math.min(sp.cardTop - 4, Math.round((safeAnchorY + sp.cardTop) * 0.55));
            return (
              <g key={sp.peerId}>
                <polyline
                  points={`${cardMidX},${sp.cardTop} ${cardMidX},${elbowY} ${sp.anchorX},${elbowY} ${sp.anchorX},${safeAnchorY}`}
                  fill="none"
                  stroke={accent}
                  strokeWidth={isHi ? 1.6 : 1.1}
                />
                <circle cx={sp.anchorX} cy={safeAnchorY} r={2.6} fill={accent} />
              </g>
            );
          })}
        </svg>

        {plaques.map((sp) => {
          const pl = placements.find((x) => x.peer.id === sp.peerId);
          if (!pl) return null;
          const { peer, areaSqm, widthM, depthM, isHeavyAssetNeg } = pl;
          const accent = peer.is_subject_company
            ? palette.primary
            : isHeavyAssetNeg
              ? palette.danger
              : palette.profit;
          const isHi = selectedPeerId === sp.peerId || hoveredId === sp.peerId;
          const capCompact = formatPeerCapacityValueText(peer, spec, true, lang);
          const econCompact = formatPeerUnitEconText(peer, lang);

          return (
            <div
              key={sp.peerId}
              data-testid={`compute-s3-plaque-${sp.peerId}`}
              data-overlay-interactive="true"
              onMouseEnter={() => emitCampusHover(pl)}
              onMouseLeave={() => clearCampusHover(peer.id)}
              onClick={() => fireCampusDrill(pl)}
              style={{
                position: 'absolute',
                left: sp.cardLeft,
                top: sp.cardTop,
                width: sp.cardW,
                padding: '5px 7px',
                boxSizing: 'border-box',
                pointerEvents: 'auto',
                cursor: 'pointer',
                backgroundColor: isHi
                  ? 'var(--prussian-soft)'
                  : 'color-mix(in srgb, var(--surface) 95%, transparent)',
                border: `1px solid ${isHi ? accent : 'var(--border-strong)'}`,
                borderTop: `2.5px solid ${accent}`,
                borderRadius: 'var(--radius-control)',
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 4,
                }}
              >
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    color: 'var(--ink)',
                    lineHeight: 1.2,
                    whiteSpace: 'normal',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {peer.company_name}
                </span>
                <span
                  className="tabular-nums-mono"
                  style={{ fontSize: 11, fontWeight: 700, color: accent, flexShrink: 0 }}
                >
                  {areaSqm}
                  {lang === 'en' ? 'm²' : '㎡'}
                </span>
              </div>
              <div
                className="tabular-nums-mono"
                style={{ fontSize: 10, fontWeight: 600, color: 'var(--ink-secondary)' }}
              >
                {widthM.toFixed(1)}×{depthM.toFixed(1)}m · {econCompact}
              </div>
              <div
                className="tabular-nums-mono"
                style={{
                  fontSize: 9.5,
                  fontWeight: 600,
                  lineHeight: 1.2,
                  color: isHeavyAssetNeg ? 'var(--danger)' : 'var(--ink-muted)',
                  whiteSpace: 'normal',
                  overflowWrap: 'anywhere',
                }}
              >
                {isHeavyAssetNeg
                  ? `${capCompact} · ${labels.negativeBenchmarkBadge}`
                  : `${capCompact} · ${labels.ratioShortLabel}${lang === 'en' ? ' ' : ''}${Math.round(peer.reusable_or_self_owned_ratio * 100)}%`}
              </div>
            </div>
          );
        })}
      </>
    ) : null;

  useCampusDomOverlay(stageHostEl, 'compute-s3-dom-plaques', 7, s3OverlayNode);

  return (
    <group ref={boardGroupRef} position={[0, -0.14, 0]} rotation={[0.56, -0.2, 0]}>
      {/* Orthographic Engineering Presentation Board Plinth */}
      <DraftingMesh
        geometry={boardAssets.boardPlinthGeo}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.gridLine}
      />

      {/* SCMP 1m x 1m Metric Drafting Grid & Optical Backbone Datum Bus */}
      {deckTexture && (
        <mesh geometry={boardAssets.deckPlaneGeo} position={[0, -0.012, 0]}>
          <meshBasicMaterial map={deckTexture} toneMapped={false} />
        </mesh>
      )}

      {/* 1:1 Modular AI Compute Campuses vs Heavy-Asset 1P Fulfillment Benchmark */}
      {boardAssets.campuses.map(({ placement, meshes }) => {
        const { peer, cxU, czU, isHeavyAssetNeg } = placement;
        const isSelected = selectedPeerId === peer.id;
        const isHovered = hoveredId === peer.id;
        const outlinePx = isSelected ? 1.85 : isHovered ? 1.55 : 1.2;

        const slabFill = peer.is_subject_company
          ? palette.primarySoft
          : isHeavyAssetNeg
            ? palette.dangerSoft
            : palette.subtleBg;

        const accentFill = peer.is_subject_company
          ? palette.primary
          : isHeavyAssetNeg
            ? palette.danger
            : palette.profit;

        const hardwareFill = peer.is_subject_company
          ? palette.profit
          : isHeavyAssetNeg
            ? palette.subtleBg
            : palette.id === 'studio'
              ? '#64748B'
              : '#7C705F';

        return (
          <group
            key={peer.id}
            position={[cxU, 0, czU]}
            userData={{ peerId: peer.id }}
            onPointerOver={(e) => {
              e.stopPropagation();
              emitCampusHover(placement);
            }}
            onPointerOut={(e) => {
              e.stopPropagation();
              clearCampusHover(peer.id);
            }}
            onClick={(e) => {
              e.stopPropagation();
              fireCampusDrill(placement);
            }}
          >
            {/* 1:1 Foundation Slab (45-deg crimson hatch on heavy-asset low-margin negative benchmark!) */}
            <DraftingMesh
              geometry={meshes.slabGeo}
              fillHex={slabFill}
              hatched={isHeavyAssetNeg}
              hatchColorHex={palette.danger}
              outlineHex={palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={outlinePx}
            />

            {/* Cutaway Structural Hall Shell / Sawtooth Warehouse Framing */}
            <DraftingMesh
              geometry={meshes.shellGeo}
              fillHex={palette.surfaceBg}
              outlineHex={palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={outlinePx}
            />

            {/* Liquid-Cooled GPU Rack Aisles, Chillers & Substations / Warehouse Pallet Racks */}
            <DraftingMesh
              geometry={meshes.hardwareGeo}
              fillHex={hardwareFill}
              finish={isHeavyAssetNeg ? 'paper' : 'anodized'}
              outlineHex={palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={1.1}
            />

            {/* Cooling Fan Shrouds, CDU Manifolds, Porcelain Bushings & Fiber Spine / Hatched Inventory & Docks */}
            <DraftingMesh
              geometry={meshes.accentGeo}
              fillHex={accentFill}
              hatched={isHeavyAssetNeg}
              hatchColorHex={palette.outlineInk}
              outlineHex={palette.outlineInk}
              creaseHex={palette.outlineInk}
              outlineThicknessPx={1.15}
            />

            {meshes.seamPositions.length >= 6 && (
              <TechnicalSeamLines
                positions={meshes.seamPositions}
                colorHex={accentFill}
                linewidthPx={1.05}
                opacity={0.78}
              />
            )}
          </group>
        );
      })}
    </group>
  );
};
