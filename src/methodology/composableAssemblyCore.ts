import * as THREE from 'three';
import {
  CadToneRole,
  ComposableCadAssemblySchema,
  ComposableCadAssemblySpec,
  ComposableCadModule,
  ComposableCadPrimitiveKind,
} from './composableCadSpec.js';

/**
 * Bartosz-Grade Composable Parametric Engineering CAD Builder:
 * - Zero naked single-`BoxGeometry` toy blocks: every one of the 12 parametric primitives
 *   assembles bevels, flanges, ribs, louvers, cylinders, domes, or X-braced trusses.
 * - Normalizes & merges sub-geometries by semantic drafting bucket (`shell`, `secondary`,
 *   `cutaway`, `accent`, `accentSoft`, `warmAccent`, `truss`) + collects constant-pixel
 *   CAD seam/vernier segments (`seamPositions: Float32Array`) ready for `DraftingMesh` + `TechnicalSeamLines`.
 * - Pure THREE.js (zero DOM/Node-only APIs) so it runs identically in WebGL browsers & Node test suites.
 */

export class CadSeamCollector {
  private readonly coords: number[] = [];

  public addSegment(
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
  ): void {
    this.coords.push(x1, y1, z1, x2, y2, z2);
  }

  public addTransformedSegment(
    mat: THREE.Matrix4,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
  ): void {
    const a = new THREE.Vector3(x1, y1, z1).applyMatrix4(mat);
    const b = new THREE.Vector3(x2, y2, z2).applyMatrix4(mat);
    this.addSegment(a.x, a.y, a.z, b.x, b.y, b.z);
  }

  public addRingTransformed(
    mat: THREE.Matrix4,
    y: number,
    radius: number,
    segments: number = 24,
    cx: number = 0,
    cz: number = 0,
  ): void {
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      this.addTransformedSegment(
        mat,
        cx + Math.cos(a0) * radius,
        y,
        cz + Math.sin(a0) * radius,
        cx + Math.cos(a1) * radius,
        y,
        cz + Math.sin(a1) * radius,
      );
    }
  }

  public toFloat32Array(): Float32Array {
    return Float32Array.from(this.coords);
  }

  public get segmentCount(): number {
    return Math.floor(this.coords.length / 6);
  }
}

interface BucketCollectors {
  readonly shell: THREE.BufferGeometry[];
  readonly secondary: THREE.BufferGeometry[];
  readonly cutaway: THREE.BufferGeometry[];
  readonly accent: THREE.BufferGeometry[];
  readonly accentSoft: THREE.BufferGeometry[];
  readonly warmAccent: THREE.BufferGeometry[];
  readonly truss: THREE.BufferGeometry[];
}

export interface BuiltComposableCadAssembly {
  readonly assemblyId: string;
  readonly title: string;
  readonly moduleCount: number;
  readonly primitiveKindsUsed: readonly ComposableCadPrimitiveKind[];
  readonly shellGeo: THREE.BufferGeometry | null;
  readonly secondaryGeo: THREE.BufferGeometry | null;
  readonly cutawayGeo: THREE.BufferGeometry | null;
  readonly accentGeo: THREE.BufferGeometry | null;
  readonly accentSoftGeo: THREE.BufferGeometry | null;
  readonly warmAccentGeo: THREE.BufferGeometry | null;
  readonly trussGeo: THREE.BufferGeometry | null;
  readonly seamPositions: Float32Array;
  readonly seamSegmentCount: number;
  readonly totalVertexCount: number;
  readonly totalTriangleCount: number;
  readonly bounds: {
    readonly min: readonly [number, number, number];
    readonly max: readonly [number, number, number];
  };
  readonly dispose: () => void;
}

function normalizeAndTransform(
  rawGeo: THREE.BufferGeometry,
  localMat: THREE.Matrix4,
  moduleMat: THREE.Matrix4,
): THREE.BufferGeometry {
  const nonIdx = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  rawGeo.dispose();

  const fullMat = new THREE.Matrix4().multiplyMatrices(moduleMat, localMat);
  nonIdx.applyMatrix4(fullMat);
  for (const attr of Object.keys(nonIdx.attributes)) {
    if (attr !== 'position' && attr !== 'normal') {
      nonIdx.deleteAttribute(attr);
    }
  }
  nonIdx.computeVertexNormals();
  return nonIdx;
}

function composeLocal(
  x: number,
  y: number,
  z: number,
  rx: number = 0,
  ry: number = 0,
  rz: number = 0,
): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
  return m;
}

function pushBoxPart(
  bucket: THREE.BufferGeometry[],
  modMat: THREE.Matrix4,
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
  bucket.push(
    normalizeAndTransform(new THREE.BoxGeometry(w, h, d), composeLocal(x, y, z, rx, ry, rz), modMat),
  );
}

function pushCylPart(
  bucket: THREE.BufferGeometry[],
  modMat: THREE.Matrix4,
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
  bucket.push(
    normalizeAndTransform(
      new THREE.CylinderGeometry(rTop, rBot, h, segs),
      composeLocal(x, y, z, rx, ry, rz),
      modMat,
    ),
  );
}

function pushStrutPart(
  bucket: THREE.BufferGeometry[],
  modMat: THREE.Matrix4,
  p0: readonly [number, number, number],
  p1: readonly [number, number, number],
  radius: number,
): void {
  const v0 = new THREE.Vector3(p0[0], p0[1], p0[2]);
  const v1 = new THREE.Vector3(p1[0], p1[1], p1[2]);
  const delta = v1.clone().sub(v0);
  const len = delta.length();
  if (len < 1e-4) return;
  const mid = v0.clone().add(v1).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  const localMat = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
  bucket.push(normalizeAndTransform(new THREE.CylinderGeometry(radius, radius, len, 6), localMat, modMat));
}

function mergeNormalizedBucket(parts: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0]!;

  let totalVertices = 0;
  for (const g of parts) {
    const pos = g.getAttribute('position');
    if (pos) totalVertices += pos.count;
  }
  if (totalVertices === 0) {
    for (const g of parts) g.dispose();
    return null;
  }

  const posOut = new Float32Array(totalVertices * 3);
  const normOut = new Float32Array(totalVertices * 3);
  let offset = 0;

  for (const g of parts) {
    const pos = g.getAttribute('position');
    const norm = g.getAttribute('normal');
    if (pos) {
      const count = pos.count;
      const pArr = pos.array as ArrayLike<number>;
      for (let i = 0; i < count * 3; i++) {
        posOut[offset * 3 + i] = pArr[i]!;
      }
      if (norm) {
        const nArr = norm.array as ArrayLike<number>;
        for (let i = 0; i < count * 3; i++) {
          normOut[offset * 3 + i] = nArr[i]!;
        }
      }
      offset += count;
    }
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posOut, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normOut, 3));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

function resolveAccentBucket(buckets: BucketCollectors, tone?: CadToneRole): THREE.BufferGeometry[] {
  if (!tone) return buckets.accent;
  return buckets[tone];
}

function buildPrimitiveIntoBuckets(
  mod: ComposableCadModule,
  modMat: THREE.Matrix4,
  buckets: BucketCollectors,
  seams: CadSeamCollector,
): void {
  const dim = mod.dimensions ?? {};
  const accentBucket = resolveAccentBucket(buckets, mod.tone);

  switch (mod.primitive) {
    case 'stepped_survey_plinth': {
      const w = dim.width ?? 6.4;
      const h = dim.height ?? 0.24;
      const d = dim.depth ?? 4.4;
      // Three stepped foundation tiers + corner brass survey monuments + top coordinate grid seams
      pushBoxPart(buckets.secondary, modMat, w, h * 0.42, d, 0, h * 0.21, 0);
      pushBoxPart(buckets.shell, modMat, w - 0.14, h * 0.36, d - 0.14, 0, h * 0.6, 0);
      pushBoxPart(buckets.shell, modMat, w - 0.28, h * 0.22, d - 0.28, 0, h * 0.89, 0);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          pushCylPart(
            buckets.warmAccent,
            modMat,
            0.055,
            0.07,
            h * 0.24,
            8,
            sx * (w * 0.5 - 0.24),
            h + h * 0.12,
            sz * (d * 0.5 - 0.24),
          );
        }
      }
      const gxSteps = Math.max(4, Math.round(w));
      const gzSteps = Math.max(3, Math.round(d));
      for (let i = 1; i < gxSteps; i++) {
        const x = -w * 0.46 + (i / gxSteps) * (w * 0.92);
        seams.addTransformedSegment(modMat, x, h + 0.004, -d * 0.45, x, h + 0.004, d * 0.45);
      }
      for (let j = 1; j < gzSteps; j++) {
        const z = -d * 0.46 + (j / gzSteps) * (d * 0.92);
        seams.addTransformedSegment(modMat, -w * 0.45, h + 0.004, z, w * 0.45, h + 0.004, z);
      }
      break;
    }

    case 'vernier_capacity_gantry': {
      const w = dim.width ?? 2.4;
      const h = dim.height ?? 2.5;
      const d = dim.depth ?? 0.56;
      const ratio = dim.ratio ?? 0.68;
      // Footing pads, twin flanged I-beam columns, top ceiling bridge, and movable vernier caliper carriage
      for (const sx of [-1, 1]) {
        const cx = sx * (w * 0.5 - 0.12);
        pushBoxPart(buckets.secondary, modMat, 0.3, 0.09, d, cx, 0.045, 0);
        pushBoxPart(buckets.shell, modMat, 0.14, h, 0.18, cx, h * 0.5, 0);
        pushBoxPart(buckets.truss, modMat, 0.18, h, 0.04, cx, h * 0.5, 0.09);
        pushBoxPart(buckets.truss, modMat, 0.18, h, 0.04, cx, h * 0.5, -0.09);
      }
      // Top physical ceiling beam + caliper limit stops
      pushBoxPart(buckets.secondary, modMat, w + 0.16, 0.14, 0.24, 0, h + 0.07, 0);
      pushBoxPart(buckets.warmAccent, modMat, w - 0.18, 0.045, 0.28, 0, h - 0.03, 0);
      // Active ratio vernier carriage + center indicator bar
      const vy = Math.max(0.24, Math.min(h - 0.22, h * ratio));
      pushBoxPart(accentBucket, modMat, w - 0.16, 0.11, 0.26, 0, vy, 0);
      pushBoxPart(buckets.accentSoft, modMat, w - 0.46, vy - 0.12, 0.1, 0, (vy + 0.12) * 0.5, -0.04);
      // Vernier ruler scale ticks along left & right uprights
      const ticks = 10;
      for (let t = 1; t < ticks; t++) {
        const ty = (t / ticks) * h;
        const len = t % 2 === 0 ? 0.16 : 0.09;
        seams.addTransformedSegment(modMat, -w * 0.5 + 0.2, ty, 0.1, -w * 0.5 + 0.2 + len, ty, 0.1);
        seams.addTransformedSegment(modMat, w * 0.5 - 0.2 - len, ty, 0.1, w * 0.5 - 0.2, ty, 0.1);
      }
      break;
    }

    case 'liquid_compute_rack_pod': {
      const w = dim.width ?? 1.9;
      const h = dim.height ?? 1.6;
      const d = dim.depth ?? 1.4;
      const bays = dim.bays ?? 4;
      // Raised cold-aisle floor plenum + rack enclosure + individual server rack columns + overhead manifold pipes
      pushBoxPart(buckets.secondary, modMat, w, 0.12, d, 0, 0.06, 0);
      pushBoxPart(buckets.cutaway, modMat, w - 0.12, h - 0.22, d - 0.16, 0, 0.12 + (h - 0.22) * 0.5, -0.04);
      const rackGap = 0.05;
      const rackW = (w - 0.16 - rackGap * (bays - 1)) / bays;
      for (let i = 0; i < bays; i++) {
        const rx = -w * 0.5 + 0.08 + rackW * 0.5 + i * (rackW + rackGap);
        pushBoxPart(buckets.shell, modMat, rackW, h - 0.24, d - 0.22, rx, 0.12 + (h - 0.24) * 0.5, 0.02);
        // Active GPU blade telemetry strip + rear liquid manifold riser
        pushBoxPart(accentBucket, modMat, rackW * 0.72, (h - 0.42) * 0.78, 0.04, rx, 0.16 + (h - 0.24) * 0.5, d * 0.5 - 0.08);
        pushCylPart(buckets.warmAccent, modMat, 0.032, 0.032, h - 0.1, 8, rx, 0.12 + (h - 0.1) * 0.5, -d * 0.5 + 0.08);
        // Horizontal blade drawer seams
        for (let u = 1; u <= 5; u++) {
          const uy = 0.18 + (u / 6) * (h - 0.34);
          seams.addTransformedSegment(modMat, rx - rackW * 0.44, uy, d * 0.5 - 0.05, rx + rackW * 0.44, uy, d * 0.5 - 0.05);
        }
      }
      // Top power busway & coolant header trunk
      pushBoxPart(buckets.secondary, modMat, w + 0.06, 0.09, d * 0.45, 0, h - 0.02, 0);
      pushCylPart(buckets.truss, modMat, 0.045, 0.045, w + 0.12, 10, 0, h + 0.06, -d * 0.22, 0, 0, Math.PI / 2);
      pushCylPart(accentBucket, modMat, 0.045, 0.045, w + 0.12, 10, 0, h + 0.06, d * 0.22, 0, 0, Math.PI / 2);
      break;
    }

    case 'rooftop_chiller_array': {
      const w = dim.width ?? 2.4;
      const h = dim.height ?? 0.5;
      const d = dim.depth ?? 1.1;
      const bays = dim.bays ?? 4;
      // Skid frame + louvered heat-exchanger plenum + axial fan shrouds + header pipe
      pushBoxPart(buckets.truss, modMat, w, 0.06, d, 0, 0.03, 0);
      pushBoxPart(buckets.shell, modMat, w - 0.08, h * 0.62, d - 0.08, 0, 0.06 + h * 0.31, 0);
      const cellW = (w - 0.16) / bays;
      const fanR = Math.min(cellW * 0.38, d * 0.36);
      for (let i = 0; i < bays; i++) {
        const fx = -w * 0.5 + 0.08 + cellW * (i + 0.5);
        pushCylPart(buckets.secondary, modMat, fanR, fanR * 1.08, h * 0.34, 14, fx, 0.06 + h * 0.78, 0);
        pushCylPart(buckets.cutaway, modMat, fanR * 0.74, fanR * 0.74, h * 0.16, 12, fx, 0.06 + h * 0.88, 0);
        // Crossbar fan guard seams
        seams.addTransformedSegment(modMat, fx - fanR * 0.85, 0.06 + h * 0.96, 0, fx + fanR * 0.85, 0.06 + h * 0.96, 0);
        seams.addTransformedSegment(modMat, fx, 0.06 + h * 0.96, -fanR * 0.85, fx, 0.06 + h * 0.96, fanR * 0.85);
      }
      pushCylPart(buckets.accentSoft, modMat, 0.04, 0.04, w + 0.08, 8, 0, 0.06 + h * 0.34, d * 0.5 + 0.02, 0, 0, Math.PI / 2);
      break;
    }

    case 'substation_transformer_yard': {
      const w = dim.width ?? 2.1;
      const h = dim.height ?? 1.3;
      const d = dim.depth ?? 1.7;
      const bays = Math.max(2, dim.bays ?? 2);
      // Containment concrete pad + dual oil transformers with cooling radiator fins + HV bushings + busbar portal
      pushBoxPart(buckets.secondary, modMat, w, 0.1, d, 0, 0.05, 0);
      const unitW = (w - 0.35) / bays;
      for (let i = 0; i < bays; i++) {
        const tx = -w * 0.5 + 0.175 + unitW * (i + 0.5);
        pushBoxPart(buckets.shell, modMat, unitW * 0.72, h * 0.52, d * 0.48, tx, 0.1 + h * 0.26, 0.1);
        // Cooling radiator fin banks on both sides
        for (let f = -2; f <= 2; f++) {
          pushBoxPart(buckets.truss, modMat, unitW * 0.86, h * 0.38, 0.03, tx, 0.1 + h * 0.25, 0.1 + f * 0.11);
        }
        // Conservator expansion tank cylinder on top
        pushCylPart(buckets.secondary, modMat, 0.09, 0.09, unitW * 0.58, 10, tx, 0.1 + h * 0.62, -0.08, 0, 0, Math.PI / 2);
        // 3 Angled HV porcelain insulator bushings
        for (const bx of [-0.14, 0, 0.14]) {
          pushCylPart(buckets.warmAccent, modMat, 0.028, 0.042, h * 0.34, 8, tx + bx, 0.1 + h * 0.72, 0.16, 0.24, 0, 0);
        }
      }
      // Rear HV busbar portal gantry + overhead conductors
      pushBoxPart(buckets.truss, modMat, 0.06, h, 0.06, -w * 0.44, 0.1 + h * 0.5, -d * 0.36);
      pushBoxPart(buckets.truss, modMat, 0.06, h, 0.06, w * 0.44, 0.1 + h * 0.5, -d * 0.36);
      pushBoxPart(buckets.truss, modMat, w * 0.94, 0.06, 0.06, 0, 0.1 + h * 0.96, -d * 0.36);
      for (let k = -1; k <= 1; k++) {
        const zWire = -d * 0.36 + k * 0.08;
        seams.addTransformedSegment(modMat, -w * 0.44, 0.1 + h * 0.92, zWire, w * 0.44, 0.1 + h * 0.92, zWire);
      }
      break;
    }

    case 'pressurized_vessel_column': {
      const r = dim.radius ?? 0.42;
      const h = dim.height ?? 2.3;
      const tiers = dim.tiers ?? 3;
      // Lathe pressure shell with hemispherical domes + conical support skirt + stiffening rings + pipe ladder
      const skirtH = h * 0.14;
      const bodyH = h * 0.7;
      const pts: THREE.Vector2[] = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(r * 1.12, 0),
        new THREE.Vector2(r * 0.96, skirtH),
        new THREE.Vector2(r, skirtH + r * 0.28),
        new THREE.Vector2(r, skirtH + bodyH),
        new THREE.Vector2(r * 0.86, skirtH + bodyH + r * 0.28),
        new THREE.Vector2(r * 0.52, skirtH + bodyH + r * 0.48),
        new THREE.Vector2(0.001, skirtH + bodyH + r * 0.56),
      ];
      buckets.shell.push(
        normalizeAndTransform(new THREE.LatheGeometry(pts, 20), composeLocal(0, 0, 0), modMat),
      );
      // Stiffening ring flanges & seam weld rings
      for (let t = 1; t <= tiers; t++) {
        const ry = skirtH + (t / (tiers + 1)) * bodyH;
        pushCylPart(buckets.secondary, modMat, r * 1.07, r * 1.07, 0.045, 20, 0, ry, 0);
        seams.addRingTransformed(modMat, ry + 0.025, r * 1.07, 20);
      }
      // Accent identification collar + vertical process manifold pipe
      pushCylPart(accentBucket, modMat, r * 1.03, r * 1.03, bodyH * 0.16, 20, 0, skirtH + bodyH * 0.74, 0);
      pushCylPart(buckets.truss, modMat, 0.036, 0.036, h * 0.88, 8, r + 0.1, h * 0.44, 0);
      pushBoxPart(buckets.truss, modMat, 0.16, 0.035, 0.06, r + 0.03, skirtH + bodyH * 0.85, 0);
      pushBoxPart(buckets.truss, modMat, 0.16, 0.035, 0.06, r + 0.03, skirtH + bodyH * 0.25, 0);
      break;
    }

    case 'truss_gantry_tower': {
      const w = dim.width ?? 1.05;
      const h = dim.height ?? 3.3;
      const d = dim.depth ?? 1.05;
      const tiers = Math.max(3, dim.tiers ?? 5);
      // Concrete pedestal + 4 corner steel legs + X-braced diagonal struts + cantilevered boom arms
      pushBoxPart(buckets.secondary, modMat, w * 1.24, 0.18, d * 1.24, 0, 0.09, 0);
      const hw = w * 0.5;
      const hd = d * 0.5;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          pushBoxPart(buckets.shell, modMat, 0.075, h, 0.075, sx * hw, 0.18 + h * 0.5, sz * hd);
        }
      }
      const tierH = h / tiers;
      for (let t = 0; t < tiers; t++) {
        const y0 = 0.18 + t * tierH;
        const y1 = y0 + tierH;
        // Horizontal perimeter girts
        pushBoxPart(buckets.secondary, modMat, w, 0.045, 0.045, 0, y1, hd);
        pushBoxPart(buckets.secondary, modMat, w, 0.045, 0.045, 0, y1, -hd);
        pushBoxPart(buckets.secondary, modMat, 0.045, 0.045, d, hw, y1, 0);
        pushBoxPart(buckets.secondary, modMat, 0.045, 0.045, d, -hw, y1, 0);
        // X-brace struts on front and right faces
        pushStrutPart(buckets.truss, modMat, [-hw, y0, hd], [hw, y1, hd], 0.022);
        pushStrutPart(buckets.truss, modMat, [hw, y0, hd], [-hw, y1, hd], 0.022);
        pushStrutPart(buckets.truss, modMat, [hw, y0, -hd], [hw, y1, hd], 0.022);
        seams.addTransformedSegment(modMat, -hw, y0, -hd, hw, y1, -hd);
      }
      // Twin cantilevered catch / hoist gantry arms
      const armY = 0.18 + h * 0.72;
      pushBoxPart(accentBucket, modMat, w * 1.35, 0.09, 0.09, w * 0.65, armY, -hd * 0.7);
      pushBoxPart(accentBucket, modMat, w * 1.35, 0.09, 0.09, w * 0.65, armY, hd * 0.7);
      pushBoxPart(buckets.warmAccent, modMat, w * 1.1, 0.1, d * 1.1, 0, 0.18 + h + 0.05, 0);
      break;
    }

    case 'sawtooth_factory_bay': {
      const w = dim.width ?? 3.6;
      const h = dim.height ?? 1.65;
      const d = dim.depth ?? 2.4;
      const bays = Math.max(2, dim.bays ?? 3);
      const wallH = h * 0.66;
      const toothH = h * 0.34;
      // Stepped foundation + main shell walls + recessed cutaway bay + extruded sawtooth north-light roofs
      pushBoxPart(buckets.secondary, modMat, w + 0.12, 0.12, d + 0.12, 0, 0.06, 0);
      pushBoxPart(buckets.shell, modMat, w, wallH, d, 0, 0.12 + wallH * 0.5, 0);
      pushBoxPart(buckets.cutaway, modMat, w * 0.76, wallH * 0.58, 0.08, 0, 0.12 + wallH * 0.42, d * 0.5 + 0.01);
      // Perimeter structural pilasters along front facade
      const bayW = w / bays;
      for (let i = 0; i <= bays; i++) {
        const px = -w * 0.5 + i * bayW;
        pushBoxPart(buckets.secondary, modMat, 0.09, wallH + 0.04, 0.1, px, 0.12 + wallH * 0.5, d * 0.5 + 0.02);
      }
      // Extruded sawtooth roof bays + north-light skylight strips
      for (let i = 0; i < bays; i++) {
        const x0 = -w * 0.5 + i * bayW;
        const xPeak = x0 + bayW * 0.8;
        const x1 = x0 + bayW;
        const shape = new THREE.Shape();
        shape.moveTo(x0, 0);
        shape.lineTo(xPeak, toothH);
        shape.lineTo(x1, 0);
        shape.closePath();
        const ext = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
        buckets.secondary.push(normalizeAndTransform(ext, composeLocal(0, 0.12 + wallH, -d * 0.5), modMat));
        // Glazed north-light strip
        const dx = x1 - xPeak;
        const paneLen = Math.hypot(dx, toothH) * 0.78;
        const ang = Math.atan2(toothH, dx);
        pushBoxPart(
          buckets.accentSoft,
          modMat,
          0.032,
          paneLen,
          d * 0.88,
          (xPeak + x1) * 0.5 + 0.015,
          0.12 + wallH + toothH * 0.5,
          0,
          0,
          0,
          -ang + Math.PI / 2,
        );
        seams.addTransformedSegment(modMat, xPeak, 0.12 + wallH + toothH, -d * 0.5, xPeak, 0.12 + wallH + toothH, d * 0.5);
      }
      break;
    }

    case 'fulfillment_dock_shed': {
      const w = dim.width ?? 2.3;
      const h = dim.height ?? 1.3;
      const d = dim.depth ?? 1.9;
      const bays = Math.max(2, dim.bays ?? 4);
      // Dock apron + elevated warehouse hull + pitched roof cap + cantilevered loading canopy + dock doors & parcel pallets
      pushBoxPart(buckets.secondary, modMat, w + 0.16, 0.16, d + 0.45, 0, 0.08, 0.14);
      pushBoxPart(buckets.shell, modMat, w, h * 0.78, d, 0, 0.16 + h * 0.39, -0.06);
      pushBoxPart(buckets.secondary, modMat, w + 0.14, 0.12, d + 0.14, 0, 0.16 + h * 0.82, -0.06);
      // Cantilevered rain canopy over dock levelers
      pushBoxPart(accentBucket, modMat, w + 0.04, 0.07, 0.52, 0, 0.16 + h * 0.58, d * 0.5 + 0.18, 0.1, 0, 0);
      const bayW = (w - 0.24) / bays;
      for (let i = 0; i < bays; i++) {
        const bx = -w * 0.5 + 0.12 + bayW * (i + 0.5);
        // Recessed loading bay door
        pushBoxPart(buckets.cutaway, modMat, bayW * 0.72, h * 0.44, 0.06, bx, 0.16 + h * 0.24, d * 0.5 - 0.04);
        // Yellow/ochre dock bumpers + staged pallet unit
        pushBoxPart(buckets.warmAccent, modMat, bayW * 0.34, 0.16, 0.22, bx, 0.24, d * 0.5 + 0.16);
        seams.addTransformedSegment(modMat, bx - bayW * 0.36, 0.16 + h * 0.46, d * 0.5, bx + bayW * 0.36, 0.16 + h * 0.46, d * 0.5);
      }
      break;
    }

    case 'bilateral_clearing_switchboard': {
      const w = dim.width ?? 2.3;
      const h = dim.height ?? 1.7;
      const d = dim.depth ?? 1.4;
      const bays = Math.max(3, dim.bays ?? 4);
      const takeRatio = dim.ratio ?? 0.52;
      // Stepped console plinth + Left Supply Busbar & Right Demand Busbar + Central Take-Rate Gate Housing + Metering Dial
      pushBoxPart(buckets.secondary, modMat, w, 0.14, d, 0, 0.07, 0);
      // Left (Supply / Merchants / Senders) & Right (Demand / Buyers / Receivers) vertical busbar cabinets
      pushBoxPart(buckets.shell, modMat, w * 0.24, h * 0.74, d * 0.78, -w * 0.34, 0.14 + h * 0.37, 0);
      pushBoxPart(buckets.shell, modMat, w * 0.24, h * 0.74, d * 0.78, w * 0.34, 0.14 + h * 0.37, 0);
      // Central Take-Rate / Clearing Gate monolith with recessed meter slot
      pushBoxPart(buckets.secondary, modMat, w * 0.32, h * 0.92, d * 0.88, 0, 0.14 + h * 0.46, 0);
      pushBoxPart(buckets.cutaway, modMat, w * 0.22, h * 0.62, 0.08, 0, 0.14 + h * 0.46, d * 0.44);
      // Calibrated Take-Rate Gate Slider Block (height reflects ratio!)
      const gateH = Math.max(0.16, h * 0.56 * takeRatio);
      pushBoxPart(accentBucket, modMat, w * 0.19, gateH, 0.12, 0, 0.14 + h * 0.16 + gateH * 0.5, d * 0.46);
      // Top clearing crown dial cylinder
      pushCylPart(buckets.warmAccent, modMat, 0.16, 0.18, 0.18, 16, 0, 0.14 + h * 0.96, 0);
      // Parallel horizontal clearing conduit rails bridging Supply -> Gate -> Demand
      for (let b = 0; b < bays; b++) {
        const py = 0.28 + (b / Math.max(1, bays - 1)) * (h * 0.52);
        pushCylPart(buckets.truss, modMat, 0.026, 0.026, w * 0.74, 8, 0, py, -d * 0.16, 0, 0, Math.PI / 2);
        seams.addTransformedSegment(modMat, -w * 0.45, py, d * 0.4, w * 0.45, py, d * 0.4);
      }
      break;
    }

    case 'saas_cohort_layer_cake': {
      const w = dim.width ?? 2.0;
      const h = dim.height ?? 2.2;
      const d = dim.depth ?? 2.0;
      const tiers = Math.max(3, dim.tiers ?? 5);
      const nrrRatio = dim.ratio ?? 0.85;
      // Central core spine shaft + multi-vintage stacked octagonal/beveled cohort plates + NRR expansion collar rings + index pins
      const baseR = Math.min(w, d) * 0.46;
      pushCylPart(buckets.secondary, modMat, baseR * 1.06, baseR * 1.12, 0.14, 8, 0, 0.07, 0);
      pushCylPart(buckets.truss, modMat, baseR * 0.16, baseR * 0.18, h + 0.16, 12, 0, (h + 0.16) * 0.5, 0);
      const layerStep = (h - 0.18) / tiers;
      for (let t = 0; t < tiers; t++) {
        const yCenter = 0.16 + (t + 0.5) * layerStep;
        // Cohort radius evolves smoothly with vintage index & NRR expansion ratio
        const tierFactor = 0.62 + 0.38 * Math.pow(nrrRatio, tiers - 1 - t);
        const rLayer = baseR * tierFactor;
        const plateH = layerStep * 0.62;
        const targetBucket = t === tiers - 1 ? accentBucket : t % 2 === 0 ? buckets.shell : buckets.accentSoft;
        pushCylPart(targetBucket, modMat, rLayer, rLayer * 1.04, plateH, 8, 0, yCenter, 0);
        // Cohort expansion collar ring & seam outline
        pushCylPart(buckets.secondary, modMat, rLayer * 0.86, rLayer * 0.86, layerStep * 0.26, 8, 0, yCenter + plateH * 0.5 + layerStep * 0.1, 0);
        seams.addRingTransformed(modMat, yCenter + plateH * 0.5, rLayer, 8);
      }
      // 3 Vertical cohort index pins around perimeter
      for (let k = 0; k < 3; k++) {
        const ang = (k / 3) * Math.PI * 2 + Math.PI / 6;
        pushCylPart(
          buckets.warmAccent,
          modMat,
          0.025,
          0.025,
          h * 0.94,
          6,
          Math.cos(ang) * baseR * 0.96,
          0.14 + h * 0.47,
          Math.sin(ang) * baseR * 0.96,
        );
      }
      break;
    }

    case 'conduit_busway_bridge': {
      const w = dim.width ?? 2.4;
      const h = dim.height ?? 0.92;
      const d = dim.depth ?? 0.5;
      const bays = Math.max(2, dim.bays ?? 3);
      // Twin A-frame piers + overhead deck flange + triple parallel conduit/busway trunks + truss cross-braces
      for (const sx of [-1, 1]) {
        const px = sx * (w * 0.42);
        pushBoxPart(buckets.secondary, modMat, 0.14, 0.08, d * 1.1, px, 0.04, 0);
        pushStrutPart(buckets.truss, modMat, [px, 0.08, -d * 0.44], [px, h, -d * 0.24], 0.028);
        pushStrutPart(buckets.truss, modMat, [px, 0.08, d * 0.44], [px, h, d * 0.24], 0.028);
        pushBoxPart(buckets.secondary, modMat, 0.1, 0.06, d * 0.9, px, h, 0);
      }
      // Deck tray & triple conduit tubes
      pushBoxPart(buckets.shell, modMat, w, 0.06, d * 0.72, 0, h + 0.03, 0);
      for (const [oz, isAccent] of [[-d * 0.22, false], [0, true], [d * 0.22, false]] as const) {
        pushCylPart(
          isAccent ? accentBucket : buckets.truss,
          modMat,
          0.038,
          0.038,
          w + 0.08,
          8,
          0,
          h + 0.11,
          oz,
          0,
          0,
          Math.PI / 2,
        );
      }
      // Overhead diagonal sway braces & flow direction chevrons
      const bayW = (w * 0.84) / bays;
      for (let i = 0; i < bays; i++) {
        const x0 = -w * 0.42 + i * bayW;
        const x1 = x0 + bayW;
        seams.addTransformedSegment(modMat, x0, h + 0.065, -d * 0.34, x1, h + 0.065, d * 0.34);
        seams.addTransformedSegment(modMat, x0, h + 0.065, d * 0.34, x1, h + 0.065, -d * 0.34);
      }
      break;
    }
  }
}

/**
 * Compiles any Zod-validated `ComposableCadAssemblySpec` into merged material buckets +
 * constant-pixel `SeamCollector` line arrays ready for `DraftingMesh` and `TechnicalSeamLines`.
 */
export function buildComposableCadAssembly(
  rawSpec: ComposableCadAssemblySpec,
): BuiltComposableCadAssembly {
  const spec = ComposableCadAssemblySchema.parse(rawSpec);
  const buckets: BucketCollectors = {
    shell: [],
    secondary: [],
    cutaway: [],
    accent: [],
    accentSoft: [],
    warmAccent: [],
    truss: [],
  };
  const seams = new CadSeamCollector();
  const kindsUsed = new Set<ComposableCadPrimitiveKind>();

  for (const mod of spec.modules) {
    kindsUsed.add(mod.primitive);
    const modMat = new THREE.Matrix4();
    const pos = new THREE.Vector3(mod.position[0], mod.position[1], mod.position[2]);
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, mod.rotationY ?? 0, 0));
    const scl = mod.scale
      ? new THREE.Vector3(mod.scale[0], mod.scale[1], mod.scale[2])
      : new THREE.Vector3(1, 1, 1);
    modMat.compose(pos, quat, scl);
    buildPrimitiveIntoBuckets(mod, modMat, buckets, seams);
  }

  const shellGeo = mergeNormalizedBucket(buckets.shell);
  const secondaryGeo = mergeNormalizedBucket(buckets.secondary);
  const cutawayGeo = mergeNormalizedBucket(buckets.cutaway);
  const accentGeo = mergeNormalizedBucket(buckets.accent);
  const accentSoftGeo = mergeNormalizedBucket(buckets.accentSoft);
  const warmAccentGeo = mergeNormalizedBucket(buckets.warmAccent);
  const trussGeo = mergeNormalizedBucket(buckets.truss);

  const allGeos = [
    shellGeo,
    secondaryGeo,
    cutawayGeo,
    accentGeo,
    accentSoftGeo,
    warmAccentGeo,
    trussGeo,
  ].filter((g): g is THREE.BufferGeometry => g !== null);

  let totalVertexCount = 0;
  const minVec = new THREE.Vector3(Infinity, Infinity, Infinity);
  const maxVec = new THREE.Vector3(-Infinity, -Infinity, -Infinity);

  for (const g of allGeos) {
    const pos = g.getAttribute('position');
    if (pos) totalVertexCount += pos.count;
    if (!g.boundingBox) g.computeBoundingBox();
    if (g.boundingBox) {
      minVec.min(g.boundingBox.min);
      maxVec.max(g.boundingBox.max);
    }
  }

  const seamPositions = seams.toFloat32Array();
  const hasBounds = Number.isFinite(minVec.x) && Number.isFinite(maxVec.x);

  return {
    assemblyId: spec.assembly_id,
    title: spec.title,
    moduleCount: spec.modules.length,
    primitiveKindsUsed: Array.from(kindsUsed),
    shellGeo,
    secondaryGeo,
    cutawayGeo,
    accentGeo,
    accentSoftGeo,
    warmAccentGeo,
    trussGeo,
    seamPositions,
    seamSegmentCount: seams.segmentCount,
    totalVertexCount,
    totalTriangleCount: Math.floor(totalVertexCount / 3),
    bounds: {
      min: hasBounds ? [minVec.x, minVec.y, minVec.z] : [0, 0, 0],
      max: hasBounds ? [maxVec.x, maxVec.y, maxVec.z] : [0, 0, 0],
    },
    dispose: () => {
      for (const g of allGeos) g.dispose();
    },
  };
}
