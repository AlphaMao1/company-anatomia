import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Precision Parametric Architectural CAD Kit for FT Visual Journalism Isometric Cutaways (A-12, A-19, B-01, B-02):
 * - Composes multi-part industrial & commercial complexes (30–90 architectural elements per site)
 *   and merges them by semantic ink bucket into <= 7 BufferGeometries per site for ultra-fast (<2ms) single-WebGL rendering.
 * - Normalizes every sub-part into clean non-indexed `(position, normal)` attributes before merging so:
 *   1) `mergeGeometries` never encounters index/UV layout mismatches;
 *   2) `LineSegments2` (`EdgesGeometry`) extracts crisp sharp architectural creases;
 *   3) `buildAveragedNormalsAttribute` welds shared vertex positions per sub-part so 90° Inverted-Hull silhouettes never split!
 */

export interface ArchitecturalBuckets {
  /** Primary architectural walls, hulls, silos, cleanroom volumes (surface paper fill + 1.25px outline) */
  readonly shell: THREE.BufferGeometry[];
  /** Roof slopes, podium slabs, canopies, secondary industrial housings (subtle tone + 1.1px outline) */
  readonly secondary: THREE.BufferGeometry[];
  /** Recessed cutaway interior floors, bays & shadows (darker cutaway interior wash, outline: false) */
  readonly cutaway: THREE.BufferGeometry[];
  /** Stage primary accent: skylights, core stacks, GPU racks, awnings, signage (primary/profit fill) */
  readonly accent: THREE.BufferGeometry[];
  /** Soft semantic glazing, strip windows, pallet stock, solar panels (primarySoft/profitSoft fill) */
  readonly accentSoft: THREE.BufferGeometry[];
  /** Editorial ochre/amber contrast highlights: gantry cranes, citrus canopies, kiln/furnace cores, copper tanks */
  readonly warmAccent: THREE.BufferGeometry[];
  /** Fine lattice towers, pipe manifolds, catwalks, crane trusses, dish struts (outline: false, crisp 1px creases) */
  readonly fineTruss: THREE.BufferGeometry[];
}

export function createArchitecturalBuckets(): ArchitecturalBuckets {
  return {
    shell: [],
    secondary: [],
    cutaway: [],
    accent: [],
    accentSoft: [],
    warmAccent: [],
    fineTruss: [],
  };
}

const TMP_MAT = new THREE.Matrix4();
const TMP_POS = new THREE.Vector3();
const TMP_QUAT = new THREE.Quaternion();
const TMP_EUL = new THREE.Euler();
const TMP_SCL = new THREE.Vector3(1, 1, 1);

export function pushNormalizedPart(
  bucket: THREE.BufferGeometry[],
  rawGeo: THREE.BufferGeometry,
  x: number = 0,
  y: number = 0,
  z: number = 0,
  rx: number = 0,
  ry: number = 0,
  rz: number = 0,
  sx: number = 1,
  sy: number = 1,
  sz: number = 1,
): void {
  const nonIndexed = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  rawGeo.dispose();

  TMP_POS.set(x, y, z);
  TMP_EUL.set(rx, ry, rz);
  TMP_QUAT.setFromEuler(TMP_EUL);
  TMP_SCL.set(sx, sy, sz);
  TMP_MAT.compose(TMP_POS, TMP_QUAT, TMP_SCL);
  nonIndexed.applyMatrix4(TMP_MAT);

  // Strip unused attributes (uv, color, etc.) so mergeGeometries has 100% uniform [position, normal] schema
  for (const attrName of Object.keys(nonIndexed.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal') {
      nonIndexed.deleteAttribute(attrName);
    }
  }
  nonIndexed.computeVertexNormals();
  bucket.push(nonIndexed);
}

export function mergeBucket(bucket: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (bucket.length === 0) return null;
  if (bucket.length === 1) return bucket[0]!;
  const merged = mergeGeometries(bucket, false);
  for (const g of bucket) {
    g.dispose();
  }
  return merged;
}

export function addBox(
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
  pushNormalizedPart(bucket, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
}

export function addCylinder(
  bucket: THREE.BufferGeometry[],
  rTop: number,
  rBottom: number,
  h: number,
  radialSegments: number,
  x: number,
  y: number,
  z: number,
  rx: number = 0,
  ry: number = 0,
  rz: number = 0,
): void {
  pushNormalizedPart(
    bucket,
    new THREE.CylinderGeometry(rTop, rBottom, h, radialSegments),
    x,
    y,
    z,
    rx,
    ry,
    rz,
  );
}

/**
 * Stepped architectural foundation podium with perimeter curb & recessed base reveal.
 */
export function addArchitecturalPodium(
  buckets: ArchitecturalBuckets,
  w: number,
  d: number,
  h: number = 0.1,
  x: number = 0,
  y: number = 0,
  z: number = 0,
): void {
  addBox(buckets.secondary, w, h * 0.65, d, x, y + h * 0.325, z);
  addBox(buckets.shell, w - 0.08, h * 0.45, d - 0.08, x, y + h * 0.775, z);
}

/**
 * Extruded North-Light Sawtooth Industrial Factory Roof (`/\ /\ /\`) with angled skylight glazing strips.
 */
export function addSawtoothRoof(
  roofBucket: THREE.BufferGeometry[],
  skylightBucket: THREE.BufferGeometry[],
  totalWidthX: number,
  toothCount: number,
  toothHeight: number,
  depthZ: number,
  centerX: number,
  baseY: number,
  centerZ: number,
): void {
  const bayW = totalWidthX / toothCount;
  const startX = -totalWidthX / 2;

  for (let i = 0; i < toothCount; i++) {
    const x0 = startX + i * bayW;
    const xPeak = x0 + bayW * 0.82;
    const x1 = x0 + bayW;

    const shape = new THREE.Shape();
    shape.moveTo(x0, 0);
    shape.lineTo(xPeak, toothHeight);
    shape.lineTo(x1, 0);
    shape.closePath();

    const extruded = new THREE.ExtrudeGeometry(shape, {
      depth: depthZ,
      bevelEnabled: false,
    });
    pushNormalizedPart(roofBucket, extruded, centerX, baseY, centerZ - depthZ / 2);

    // Steep North-light skylight window strip on the [xPeak -> x1] face
    const dx = x1 - xPeak;
    const dy = toothHeight;
    const paneLen = Math.hypot(dx, dy) * 0.78;
    const angle = Math.atan2(dy, dx);
    const midX = centerX + (xPeak + x1) * 0.5 + 0.012;
    const midY = baseY + toothHeight * 0.5;
    addBox(
      skylightBucket,
      0.024,
      paneLen,
      depthZ * 0.88,
      midX,
      midY,
      centerZ,
      0,
      0,
      -angle + Math.PI / 2,
    );
  }
}

/**
 * Extruded Pitched Gable Roof with clean architectural eaves.
 */
export function addGableRoof(
  bucket: THREE.BufferGeometry[],
  spanX: number,
  ridgeH: number,
  depthZ: number,
  centerX: number,
  baseY: number,
  centerZ: number,
): void {
  const shape = new THREE.Shape();
  shape.moveTo(-spanX / 2, 0);
  shape.lineTo(0, ridgeH);
  shape.lineTo(spanX / 2, 0);
  shape.closePath();

  const extruded = new THREE.ExtrudeGeometry(shape, {
    depth: depthZ,
    bevelEnabled: false,
  });
  pushNormalizedPart(bucket, extruded, centerX, baseY, centerZ - depthZ / 2);
}

/**
 * Extruded Barrel-Vault Hangar / Composite Layup Roof with structural arch ribs.
 */
export function addBarrelVaultRoof(
  roofBucket: THREE.BufferGeometry[],
  ribBucket: THREE.BufferGeometry[],
  spanX: number,
  archH: number,
  depthZ: number,
  centerX: number,
  baseY: number,
  centerZ: number,
  ribCount: number = 4,
): void {
  const shape = new THREE.Shape();
  const halfW = spanX / 2;
  shape.moveTo(-halfW, 0);
  const segs = 12;
  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    const px = -halfW + t * spanX;
    const py = Math.sin(t * Math.PI) * archH;
    shape.lineTo(px, py);
  }
  shape.lineTo(halfW, 0);
  shape.closePath();

  const extruded = new THREE.ExtrudeGeometry(shape, {
    depth: depthZ,
    bevelEnabled: false,
  });
  pushNormalizedPart(roofBucket, extruded, centerX, baseY, centerZ - depthZ / 2);

  // Structural arch ribs along length
  for (let r = 0; r < ribCount; r++) {
    const rz = centerZ - depthZ * 0.42 + (r / Math.max(1, ribCount - 1)) * (depthZ * 0.84);
    const ribShape = new THREE.Shape();
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const px = -halfW - 0.02 + t * (spanX + 0.04);
      const py = Math.sin(t * Math.PI) * (archH + 0.025);
      if (s === 0) ribShape.moveTo(px, py);
      else ribShape.lineTo(px, py);
    }
    for (let s = segs; s >= 0; s--) {
      const t = s / segs;
      const px = -halfW + t * spanX;
      const py = Math.sin(t * Math.PI) * archH;
      ribShape.lineTo(px, py);
    }
    ribShape.closePath();
    const ribGeo = new THREE.ExtrudeGeometry(ribShape, { depth: 0.032, bevelEnabled: false });
    pushNormalizedPart(ribBucket, ribGeo, centerX, baseY, rz - 0.016);
  }
}

/**
 * Stainless Industrial Fermentation / Raw-Material Silo with conical hopper bottom & 4 steel legs.
 */
export function addSiloWithHopper(
  bodyBucket: THREE.BufferGeometry[],
  trussBucket: THREE.BufferGeometry[],
  radius: number,
  cylH: number,
  hopperH: number,
  legClearanceH: number,
  x: number,
  baseY: number,
  z: number,
): void {
  const pts = [
    new THREE.Vector2(0.001, legClearanceH),
    new THREE.Vector2(radius * 0.28, legClearanceH),
    new THREE.Vector2(radius, legClearanceH + hopperH),
    new THREE.Vector2(radius, legClearanceH + hopperH + cylH),
    new THREE.Vector2(radius * 0.82, legClearanceH + hopperH + cylH + radius * 0.26),
    new THREE.Vector2(0.001, legClearanceH + hopperH + cylH + radius * 0.32),
  ];
  const lathe = new THREE.LatheGeometry(pts, 14);
  pushNormalizedPart(bodyBucket, lathe, x, baseY, z);

  // 4 Structural steel support legs + perimeter ring beam
  const legR = radius * 0.82;
  const legTop = legClearanceH + hopperH + 0.04;
  for (let k = 0; k < 4; k++) {
    const ang = (k * Math.PI) / 2 + Math.PI / 4;
    addBox(
      trussBucket,
      0.032,
      legTop,
      0.032,
      x + Math.cos(ang) * legR,
      baseY + legTop * 0.5,
      z + Math.sin(ang) * legR,
    );
  }
}

/**
 * Spherical Cryogenic LOX / CH4 / Gas Horton Sphere with equator ring girder & support columns.
 */
export function addHortonSphere(
  bodyBucket: THREE.BufferGeometry[],
  trussBucket: THREE.BufferGeometry[],
  radius: number,
  x: number,
  baseY: number,
  z: number,
): void {
  const centerY = baseY + radius * 1.28;
  pushNormalizedPart(
    bodyBucket,
    new THREE.SphereGeometry(radius, 16, 12),
    x,
    centerY,
    z,
  );
  // Equatorial ring girder
  addCylinder(trussBucket, radius * 1.07, radius * 1.07, 0.038, 16, x, centerY, z);
  // 4 Tubular support legs
  const legH = centerY - baseY;
  for (let k = 0; k < 4; k++) {
    const ang = (k * Math.PI) / 2 + Math.PI / 4;
    addCylinder(
      trussBucket,
      0.022,
      0.026,
      legH,
      6,
      x + Math.cos(ang) * radius * 0.96,
      baseY + legH * 0.5,
      z + Math.sin(ang) * radius * 0.96,
    );
  }
}

/**
 * Hyperbolic / Flared Mechanical-Draft Cooling Tower Cell with fan shroud collar.
 */
export function addCoolingTowerCell(
  bodyBucket: THREE.BufferGeometry[],
  trussBucket: THREE.BufferGeometry[],
  radius: number,
  h: number,
  x: number,
  baseY: number,
  z: number,
): void {
  const pts = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(radius * 1.05, 0),
    new THREE.Vector2(radius * 0.96, h * 0.35),
    new THREE.Vector2(radius * 0.78, h * 0.72),
    new THREE.Vector2(radius * 0.86, h),
    new THREE.Vector2(radius * 0.68, h),
    new THREE.Vector2(radius * 0.68, h * 0.86),
    new THREE.Vector2(0.001, h * 0.86),
  ];
  pushNormalizedPart(bodyBucket, new THREE.LatheGeometry(pts, 14), x, baseY, z);
  // Intake louver base band
  addCylinder(trussBucket, radius * 1.07, radius * 1.07, 0.04, 12, x, baseY + h * 0.14, z);
}

/**
 * Steerable Parabolic Deep-Space / Gateway Telemetry Dish with tripod feed horn & pedestal.
 */
export function addParabolicDish(
  dishBucket: THREE.BufferGeometry[],
  trussBucket: THREE.BufferGeometry[],
  radius: number,
  pedestalH: number,
  x: number,
  baseY: number,
  z: number,
  tiltRad: number = -0.55,
  yawRad: number = 0.35,
): void {
  // Azimuth pedestal base
  addCylinder(dishBucket, radius * 0.28, radius * 0.38, pedestalH, 10, x, baseY + pedestalH * 0.5, z);

  // Parabolic reflector bowl via LatheGeometry rotated into tilt/yaw
  const depth = radius * 0.36;
  const pts: THREE.Vector2[] = [];
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = Math.max(0.001, t * radius);
    const py = t * t * depth;
    pts.push(new THREE.Vector2(r, py));
  }
  for (let i = steps; i >= 0; i--) {
    const t = i / steps;
    const r = Math.max(0.001, t * radius);
    const py = t * t * depth - 0.035;
    pts.push(new THREE.Vector2(r, py));
  }

  const dishPivotY = baseY + pedestalH + 0.04;
  pushNormalizedPart(
    dishBucket,
    new THREE.LatheGeometry(pts, 16),
    x,
    dishPivotY,
    z,
    tiltRad,
    yawRad,
    0,
  );

  // Feed-horn focal mast along dish normal
  const upVec = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(tiltRad, yawRad, 0));
  const mastLen = radius * 0.72;
  const focalPos = new THREE.Vector3(x, dishPivotY, z).addScaledVector(upVec, mastLen * 0.55);
  addCylinder(
    trussBucket,
    0.018,
    0.024,
    mastLen,
    6,
    focalPos.x,
    focalPos.y,
    focalPos.z,
    tiltRad,
    yawRad,
    0,
  );
  const tipPos = new THREE.Vector3(x, dishPivotY, z).addScaledVector(upVec, mastLen);
  addBox(trussBucket, 0.08, 0.08, 0.08, tipPos.x, tipPos.y, tipPos.z, tiltRad, yawRad, 0);
}

/**
 * Open-Truss Structural Steel Lattice Tower (Orbital Launch Tower / Calibration Mast / Cell Tower).
 * Placed in `fineTruss` (`outline: false`) so 1px `LineSegments2` draws razor-sharp engineering steelwork!
 */
export function addLatticeTower(
  trussBucket: THREE.BufferGeometry[],
  baseW: number,
  topW: number,
  height: number,
  tiers: number,
  x: number,
  baseY: number,
  z: number,
): void {
  const strutT = 0.028;
  for (let t = 0; t < tiers; t++) {
    const f0 = t / tiers;
    const f1 = (t + 1) / tiers;
    const y0 = baseY + f0 * height;
    const y1 = baseY + f1 * height;
    const ym = (y0 + y1) * 0.5;
    const tierH = y1 - y0;
    const w0 = baseW + (topW - baseW) * f0;
    const w1 = baseW + (topW - baseW) * f1;
    const wm = (w0 + w1) * 0.5;
    const hw = wm * 0.5;

    // 4 Corner columns for this tier
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addBox(trussBucket, strutT, tierH * 1.03, strutT, x + sx * hw, ym, z + sz * hw);
      }
    }

    // Horizontal perimeter girts at top of tier
    const hw1 = w1 * 0.5;
    addBox(trussBucket, w1, strutT, strutT, x, y1, z - hw1);
    addBox(trussBucket, w1, strutT, strutT, x, y1, z + hw1);
    addBox(trussBucket, strutT, strutT, w1, x - hw1, y1, z);
    addBox(trussBucket, strutT, strutT, w1, x + hw1, y1, z);

    // Diagonal cross-brace on front & side faces
    const diagLen = Math.hypot(wm, tierH);
    const diagAng = Math.atan2(tierH, wm);
    const dir = t % 2 === 0 ? 1 : -1;
    addBox(
      trussBucket,
      diagLen,
      strutT * 0.85,
      strutT * 0.85,
      x,
      ym,
      z + hw,
      0,
      0,
      dir * diagAng,
    );
    addBox(
      trussBucket,
      strutT * 0.85,
      strutT * 0.85,
      diagLen,
      x + hw,
      ym,
      z,
      dir * (Math.PI / 2 - diagAng),
      0,
      0,
    );
  }
}

/**
 * 3D Industrial Pipe Manifold / Overhead Conveyor Tube along control points.
 */
export function addPipeManifold(
  bucket: THREE.BufferGeometry[],
  points: ReadonlyArray<readonly [number, number, number]>,
  radius: number = 0.032,
): void {
  if (points.length < 2) return;
  const vecs = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const curve = new THREE.CatmullRomCurve3(vecs, false, 'catmullrom', 0.12);
  const segs = Math.max(8, (points.length - 1) * 6);
  const tube = new THREE.TubeGeometry(curve, segs, radius, 7, false);
  pushNormalizedPart(bucket, tube);
}

/**
 * Articulated Isometric Refrigerated Cold-Chain Delivery Truck (Cab + Windshield + Reefer Unit + Box + Wheels).
 */
export function addRefrigeratedTruck(
  buckets: ArchitecturalBuckets,
  x: number,
  baseY: number,
  z: number,
  yawY: number = 0,
  scale: number = 1,
): void {
  const grp = createArchitecturalBuckets();
  const s = scale;

  // Chassis rail
  addBox(grp.fineTruss, 0.54 * s, 0.04 * s, 0.21 * s, 0, 0.055 * s, 0);
  // Insulated refrigerated cargo box (+X rear, -X cab front before yaw)
  addBox(grp.shell, 0.38 * s, 0.22 * s, 0.22 * s, -0.07 * s, 0.18 * s, 0);
  // Side thermal accent stripe on cargo box
  addBox(grp.accent, 0.34 * s, 0.035 * s, 0.228 * s, -0.07 * s, 0.19 * s, 0);
  // Over-cab refrigeration condenser unit
  addBox(grp.secondary, 0.07 * s, 0.065 * s, 0.15 * s, 0.145 * s, 0.245 * s, 0);
  // Truck driver cab
  addBox(grp.secondary, 0.14 * s, 0.165 * s, 0.2 * s, 0.195 * s, 0.15 * s, 0);
  // Windshield band
  addBox(grp.accentSoft, 0.025 * s, 0.065 * s, 0.175 * s, 0.258 * s, 0.182 * s, 0);

  // 3 Axles / 6 Wheels
  for (const wx of [-0.19 * s, -0.09 * s, 0.19 * s]) {
    addCylinder(
      grp.fineTruss,
      0.042 * s,
      0.042 * s,
      0.236 * s,
      8,
      wx,
      0.045 * s,
      0,
      Math.PI / 2,
      0,
      0,
    );
  }

  const transfer = (src: THREE.BufferGeometry[], dst: THREE.BufferGeometry[]) => {
    for (const g of src) {
      pushNormalizedPart(dst, g, x, baseY, z, 0, yawY, 0);
    }
  };
  transfer(grp.shell, buckets.shell);
  transfer(grp.secondary, buckets.secondary);
  transfer(grp.accent, buckets.accent);
  transfer(grp.accentSoft, buckets.accentSoft);
  transfer(grp.fineTruss, buckets.fineTruss);
}

/**
 * Iconic Architectural Rooftop Beverage Cup & Angled Straw Motif for Franchise Retail Terminal.
 */
export function addRooftopBeverageCup(
  buckets: ArchitecturalBuckets,
  x: number,
  baseY: number,
  z: number,
  scale: number = 1,
): void {
  const pts = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.11 * scale, 0),
    new THREE.Vector2(0.155 * scale, 0.32 * scale),
    new THREE.Vector2(0.175 * scale, 0.325 * scale),
    new THREE.Vector2(0.175 * scale, 0.355 * scale),
    new THREE.Vector2(0.145 * scale, 0.36 * scale),
    new THREE.Vector2(0.11 * scale, 0.43 * scale),
    new THREE.Vector2(0.001, 0.45 * scale),
  ];
  pushNormalizedPart(buckets.shell, new THREE.LatheGeometry(pts, 14), x, baseY, z);
  // Signature cup sleeve band
  addCylinder(
    buckets.accent,
    0.148 * scale,
    0.128 * scale,
    0.12 * scale,
    14,
    x,
    baseY + 0.18 * scale,
    z,
  );
  // Angled drinking straw
  addCylinder(
    buckets.warmAccent,
    0.022 * scale,
    0.022 * scale,
    0.26 * scale,
    8,
    x + 0.04 * scale,
    baseY + 0.47 * scale,
    z,
    0,
    0,
    -0.28,
  );
}

/**
 * Twin-Jet Commercial Airliner Silhouette on Airport Concourse Apron (for Aviation/Connectivity Hub).
 */
export function addAirlinerOnApron(
  buckets: ArchitecturalBuckets,
  x: number,
  baseY: number,
  z: number,
  yawY: number = 0,
  scale: number = 1,
): void {
  const grp = createArchitecturalBuckets();
  const s = scale;

  // Fuselage + nosecone
  addCylinder(grp.shell, 0.055 * s, 0.055 * s, 0.62 * s, 10, 0, 0.08 * s, 0, 0, 0, Math.PI / 2);
  addCylinder(grp.shell, 0.008 * s, 0.055 * s, 0.13 * s, 10, 0.37 * s, 0.08 * s, 0, 0, 0, -Math.PI / 2);

  // Swept main wings
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0.08 * s, 0);
  wingShape.lineTo(-0.14 * s, 0.36 * s);
  wingShape.lineTo(-0.21 * s, 0.36 * s);
  wingShape.lineTo(-0.08 * s, 0);
  wingShape.lineTo(-0.21 * s, -0.36 * s);
  wingShape.lineTo(-0.14 * s, -0.36 * s);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.018 * s, bevelEnabled: false });
  pushNormalizedPart(grp.secondary, wingGeo, 0.02 * s, 0.075 * s, 0, Math.PI / 2, 0, 0);

  // Vertical tail stabilizer
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, 0);
  tailShape.lineTo(-0.12 * s, 0);
  tailShape.lineTo(-0.18 * s, 0.16 * s);
  tailShape.lineTo(-0.11 * s, 0.16 * s);
  tailShape.closePath();
  const tailGeo = new THREE.ExtrudeGeometry(tailShape, { depth: 0.016 * s, bevelEnabled: false });
  pushNormalizedPart(grp.accent, tailGeo, -0.2 * s, 0.11 * s, -0.008 * s);

  const transfer = (src: THREE.BufferGeometry[], dst: THREE.BufferGeometry[]) => {
    for (const g of src) {
      pushNormalizedPart(dst, g, x, baseY, z, 0, yawY, 0);
    }
  };
  transfer(grp.shell, buckets.shell);
  transfer(grp.secondary, buckets.secondary);
  transfer(grp.accent, buckets.accent);
}
