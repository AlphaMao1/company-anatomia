import { S6UnitCapsule } from '../schema/scene.js';
import { NormalizedViewportRect } from './s5Anchors.js';

/**
 * 450ms Blueprint Morph Inverse Orthographic Camera Solver & Non-Tautological Registration Verifier (A-11, A-20, B1):
 * - Solves analytically for a right-handed 3D OrthographicCamera pose (`position`, `target`, `up`,
 *   `frustumHalfHeight`, `frustumHalfWidth`, `appZoom`) whose end-frame aligns the S5 3D world-space
 *   `registration_keypoints` onto the exact S6 2.5D target screen sub-rectangle;
 * - Evaluates A-20 registration STRICTLY non-tautologically using the real clamped App OrthographicCamera
 *   projection (`zoom = clamp(viewportHeight / (2 * frustumHalfHeight), 12, 160)`) against INDEPENDENT
 *   capsule metadata:
 *     1. Projected 3D principal axis angle (in canonical UV space) vs `capsule.explode_principal_axis_deg` <= 2.0°
 *     2. Max per-keypoint reprojection error `maxKeypointUvError` <= 0.02 (2% of screen) & all keypoints on-screen
 *     3. Projected centroid vs `master_uv_2d` centroid <= 2.0% of bbox diagonal AND consistent with `bbox_norm` center
 *     4. Projected span ratio vs `master_uv_2d` span within [0.95, 1.05] (±5%)
 *     5. Optional S5 world hotspot anchor projects strictly inside [0.06, 0.94]×[0.06, 0.94] (never off-screen!).
 */

export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];

export const APP_ORTHO_ZOOM_MIN = 12;
export const APP_ORTHO_ZOOM_MAX = 160;
export const DEFAULT_STAGE_HEIGHT_PX = 520;

export interface OrthographicCameraPose {
  readonly position: Vec3;
  readonly target: Vec3;
  readonly up: Vec3;
  readonly right: Vec3;
  readonly forwardFromTarget: Vec3;
  /** Viewport aspect ratio (width / height) used when solving */
  readonly aspect: number;
  /** Reference viewport height in CSS pixels used for App OrthographicCamera zoom equivalence */
  readonly viewportHeightPx: number;
  /** Target normalized screen sub-rectangle [x, y, w, h] where master_uv_2d maps */
  readonly targetViewportRect: NormalizedViewportRect;
  /** Orthographic camera frustum half-height in 3D world units (top = +halfH, bottom = -halfH) */
  readonly frustumHalfHeight: number;
  /** Orthographic camera frustum half-width in 3D world units (= frustumHalfHeight * aspect) */
  readonly frustumHalfWidth: number;
  /** Actual clamped drei OrthographicCamera zoom (`clamp(viewportHeightPx / (2 * halfH), 12, 160)`) */
  readonly appZoom: number;
  /** World-to-screen uniform scale s = 1 / (2 * frustumHalfHeight) */
  readonly scalePerWorldUnit: number;
}

export interface MatchCutRegistrationMetrics {
  readonly capsuleId: string;
  readonly principalAxisErrorDeg: number;
  readonly centerOffsetRatioOfDiag: number;
  readonly bboxCenterDriftRatio: number;
  readonly sizeScaleRatio: number;
  readonly sizeScaleErrorPct: number;
  readonly maxKeypointUvError: number;
  readonly anchorOnScreen: boolean;
  readonly zoomClamped: boolean;
  readonly passedA20: boolean;
}

export const FULL_VIEWPORT_RECT: NormalizedViewportRect = { x: 0, y: 0, w: 1, h: 1 };

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scale3(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function norm3(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

function normalize3(a: Vec3, fallback: Vec3 = [0, 0, 1]): Vec3 {
  const n = norm3(a);
  return n > 1e-12 ? [a[0] / n, a[1] / n, a[2] / n] : fallback;
}

export function mapMasterUvToViewportUv(
  masterUv: Vec2,
  rect: NormalizedViewportRect = FULL_VIEWPORT_RECT,
): Vec2 {
  return [rect.x + masterUv[0] * rect.w, rect.y + masterUv[1] * rect.h];
}

export function mapViewportUvToMasterUv(
  viewportUv: Vec2,
  rect: NormalizedViewportRect = FULL_VIEWPORT_RECT,
): Vec2 {
  return [
    (viewportUv[0] - rect.x) / Math.max(1e-6, rect.w),
    (viewportUv[1] - rect.y) / Math.max(1e-6, rect.h),
  ];
}

function svd2x2(A: readonly [readonly [number, number], readonly [number, number]]): {
  readonly U: readonly [readonly [number, number], readonly [number, number]];
  readonly s1: number;
  readonly s2: number;
  readonly V: readonly [readonly [number, number], readonly [number, number]];
} {
  const a = A[0][0];
  const b = A[0][1];
  const c = A[1][0];
  const d = A[1][1];

  const m00 = a * a + c * c;
  const m01 = a * b + c * d;
  const m11 = b * b + d * d;

  const phi = 0.5 * Math.atan2(2 * m01, m00 - m11);
  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);

  let v1: Vec2 = [cosP, sinP];
  let v2: Vec2 = [-sinP, cosP];

  let l1 = m00 * cosP * cosP + 2 * m01 * cosP * sinP + m11 * sinP * sinP;
  let l2 = m00 * sinP * sinP - 2 * m01 * cosP * sinP + m11 * cosP * cosP;

  if (l2 > l1) {
    const tmpL = l1;
    l1 = l2;
    l2 = tmpL;
    const tmpV = v1;
    v1 = v2;
    v2 = [-tmpV[0], -tmpV[1]];
  }

  const s1 = Math.sqrt(Math.max(0, l1));
  const s2 = Math.sqrt(Math.max(0, l2));

  let u1: Vec2;
  if (s1 > 1e-12) {
    const av1: Vec2 = [a * v1[0] + b * v1[1], c * v1[0] + d * v1[1]];
    u1 = [av1[0] / s1, av1[1] / s1];
  } else {
    u1 = [1, 0];
  }

  let u2: Vec2;
  if (s2 > 1e-12) {
    const av2: Vec2 = [a * v2[0] + b * v2[1], c * v2[0] + d * v2[1]];
    u2 = [av2[0] / s2, av2[1] / s2];
  } else {
    u2 = [-u1[1], u1[0]];
  }

  return {
    U: [
      [u1[0], u2[0]],
      [u1[1], u2[1]],
    ],
    s1,
    s2,
    V: [
      [v1[0], v2[0]],
      [v1[1], v2[1]],
    ],
  };
}

/**
 * Projects a 3D world point through the EXACT clamped App `THREE.OrthographicCamera` projection
 * (`left = -W/2, right = +W/2, top = +H/2, bottom = -H/2, zoom = appZoom`) into full-viewport [0,1]×[0,1] UV space.
 */
export function projectWorldPointToViewportUv(point3d: Vec3, pose: OrthographicCameraPose): Vec2 {
  const rel = sub3(point3d, pose.target);
  const xCam = dot3(rel, pose.right);
  const yCam = dot3(rel, pose.up);
  // Effective frustum half-extents under clamped drei OrthographicCamera zoom:
  // ndcX = (2 * zoom / W) * xCam = xCam / (W / (2 * zoom)), where W = H * aspect
  const effHalfH = pose.viewportHeightPx / (2 * pose.appZoom);
  const effHalfW = effHalfH * pose.aspect;
  const u = 0.5 + xCam / (2 * effHalfW);
  const v = 0.5 - yCam / (2 * effHalfH);
  return [u, v];
}

/**
 * Projects a 3D world point into the capsule's normalized [0,1]×[0,1] master-sheet UV coordinates.
 */
export function projectWorldPointToMasterUv(point3d: Vec3, pose: OrthographicCameraPose): Vec2 {
  const vpUv = projectWorldPointToViewportUv(point3d, pose);
  return mapViewportUvToMasterUv(vpUv, pose.targetViewportRect);
}

/**
 * Solves for the 3D OrthographicCamera end-frame pose aligned to a 2.5D S6 Unit Capsule.
 * Optionally maps `master_uv_2d` into a screen sub-rectangle `targetViewportRect` (such as the S6 drawing pane
 * right of the left-locked leader lane) so the 3D end-frame lands pixel-for-pixel on the S6 cutaway area!
 */
export function solveMatchCutOrthographicPose(
  capsule: S6UnitCapsule,
  viewportAspect: number = 1.0,
  cameraDistanceMultiplier: number = 4.0,
  options?: {
    readonly viewportHeightPx?: number;
    readonly targetViewportRect?: NormalizedViewportRect;
  },
): OrthographicCameraPose {
  const aspect = Number.isFinite(viewportAspect) && viewportAspect > 0.1 ? viewportAspect : 1.0;
  const viewportHeightPx = options?.viewportHeightPx ?? DEFAULT_STAGE_HEIGHT_PX;
  const targetRect = options?.targetViewportRect ?? FULL_VIEWPORT_RECT;
  const kps = capsule.registration_keypoints;
  if (kps.length < 3) {
    throw new Error(`Capsule "${capsule.capsule_id}" requires >= 3 registration_keypoints`);
  }

  // Map master_uv_2d into target viewport UV, then convert to metric screen-plane coords q = ((u - 0.5)*aspect, 0.5 - v)
  const pts3d: Vec3[] = kps.map((k) => k.proxy_pos_3d);
  const pts2d: Vec2[] = kps.map((k) => {
    const [uVp, vVp] = mapMasterUvToViewportUv(k.master_uv_2d, targetRect);
    return [(uVp - 0.5) * aspect, 0.5 - vVp];
  });

  const n = kps.length;
  let c3: Vec3 = [0, 0, 0];
  let c2: Vec2 = [0, 0];
  for (let i = 0; i < n; i++) {
    c3 = add3(c3, pts3d[i]!);
    c2 = [c2[0] + pts2d[i]![0], c2[1] + pts2d[i]![1]];
  }
  c3 = scale3(c3, 1 / n);
  c2 = [c2[0] / n, c2[1] / n];

  const dP: Vec3[] = pts3d.map((p) => sub3(p, c3));
  const dQ: Vec2[] = pts2d.map((q) => [q[0] - c2[0], q[1] - c2[1]]);

  let bestI = 0;
  let bestJ = kps.length - 1;
  let maxDist3d = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dist = norm3(sub3(pts3d[j]!, pts3d[i]!));
      if (dist > maxDist3d) {
        maxDist3d = dist;
        bestI = i;
        bestJ = j;
      }
    }
  }

  const primarySpan3d = sub3(pts3d[bestJ]!, pts3d[bestI]!);
  const e1 = normalize3(primarySpan3d, [1, 0, 0]);

  let maxPerpNorm = 0;
  let bestPerpVec: Vec3 = [0, 1, 0];
  for (let i = 0; i < n; i++) {
    const parallel = scale3(e1, dot3(dP[i]!, e1));
    const perp = sub3(dP[i]!, parallel);
    const pn = norm3(perp);
    if (pn > maxPerpNorm) {
      maxPerpNorm = pn;
      bestPerpVec = perp;
    }
  }

  let right: Vec3;
  let up: Vec3;
  let forward: Vec3;
  let scaleS: number;

  const isPlanarRank2 = maxDist3d > 1e-6 && maxPerpNorm / maxDist3d > 0.04;

  if (isPlanarRank2) {
    const e2 = normalize3(bestPerpVec);
    const planeNormal = normalize3(cross3(e1, e2));
    const X = dP.map((p): Vec2 => [dot3(p, e1), dot3(p, e2)]);

    let xx00 = 0,
      xx01 = 0,
      xx11 = 0;
    let qx00 = 0,
      qx01 = 0,
      qx10 = 0,
      qx11 = 0;
    for (let i = 0; i < n; i++) {
      const x0 = X[i]![0];
      const x1 = X[i]![1];
      const q0 = dQ[i]![0];
      const q1 = dQ[i]![1];
      xx00 += x0 * x0;
      xx01 += x0 * x1;
      xx11 += x1 * x1;
      qx00 += q0 * x0;
      qx01 += q0 * x1;
      qx10 += q1 * x0;
      qx11 += q1 * x1;
    }
    const detXX = xx00 * xx11 - xx01 * xx01;

    if (Math.abs(detXX) > 1e-12) {
      const inv00 = xx11 / detXX;
      const inv01 = -xx01 / detXX;
      const inv11 = xx00 / detXX;

      const A: readonly [readonly [number, number], readonly [number, number]] = [
        [qx00 * inv00 + qx01 * inv01, qx00 * inv01 + qx01 * inv11],
        [qx10 * inv00 + qx11 * inv01, qx10 * inv01 + qx11 * inv11],
      ];

      const { U, s1, s2, V } = svd2x2(A);
      scaleS = Math.max(1e-5, s1);

      const v1_3d = normalize3(add3(scale3(e1, V[0][0]), scale3(e2, V[1][0])));
      const v2_3d = normalize3(add3(scale3(e1, V[0][1]), scale3(e2, V[1][1])));

      const cosTilt = Math.min(1, Math.max(0, s2 / scaleS));
      const sinTilt = Math.sqrt(Math.max(0, 1 - cosTilt * cosTilt));

      const b1 = v1_3d;
      const b2Plus = normalize3(add3(scale3(v2_3d, cosTilt), scale3(planeNormal, sinTilt)));
      const b2Minus = normalize3(add3(scale3(v2_3d, cosTilt), scale3(planeNormal, -sinTilt)));

      const buildBasis = (b2Cand: Vec3) => {
        const r = normalize3(add3(scale3(b1, U[0][0]), scale3(b2Cand, U[0][1])));
        const u = normalize3(add3(scale3(b1, U[1][0]), scale3(b2Cand, U[1][1])));
        const w = normalize3(cross3(r, u));
        return { r, u, w };
      };

      const candPlus = buildBasis(b2Plus);
      const candMinus = buildBasis(b2Minus);
      const scoreHemisphere = (w: Vec3) => w[2] * 1.1 + w[1] * 0.9 + w[0] * 0.4;
      const chosen =
        scoreHemisphere(candPlus.w) >= scoreHemisphere(candMinus.w) ? candPlus : candMinus;

      right = chosen.r;
      up = chosen.u;
      forward = chosen.w;
    } else {
      const fallback = solveCollinearBasis(e1, dP, dQ, pts2d[bestI]!, pts2d[bestJ]!);
      right = fallback.right;
      up = fallback.up;
      forward = fallback.forward;
      scaleS = fallback.scaleS;
    }
  } else {
    const col = solveCollinearBasis(e1, dP, dQ, pts2d[bestI]!, pts2d[bestJ]!);
    right = col.right;
    up = col.up;
    forward = col.forward;
    scaleS = col.scaleS;
  }

  const frustumHalfHeight = 1 / (2 * scaleS);
  const frustumHalfWidth = frustumHalfHeight * aspect;
  const rawZoom = viewportHeightPx / (2 * Math.max(1e-5, frustumHalfHeight));
  const appZoom = Math.max(APP_ORTHO_ZOOM_MIN, Math.min(APP_ORTHO_ZOOM_MAX, rawZoom));

  const target = sub3(
    sub3(c3, scale3(right, c2[0] / scaleS)),
    scale3(up, c2[1] / scaleS),
  );

  const camDist = Math.max(10, frustumHalfHeight * cameraDistanceMultiplier * 2);
  const position = add3(target, scale3(forward, camDist));

  return {
    position,
    target,
    up,
    right,
    forwardFromTarget: forward,
    aspect,
    viewportHeightPx,
    targetViewportRect: targetRect,
    frustumHalfHeight,
    frustumHalfWidth,
    appZoom,
    scalePerWorldUnit: scaleS,
  };
}

function solveCollinearBasis(
  e1: Vec3,
  dP: readonly Vec3[],
  dQ: readonly Vec2[],
  qStart: Vec2,
  qEnd: Vec2,
): {
  readonly right: Vec3;
  readonly up: Vec3;
  readonly forward: Vec3;
  readonly scaleS: number;
} {
  let iso: Vec3 = normalize3([0.55, 0.52, 0.65]);
  if (Math.abs(dot3(e1, iso)) > 0.82) {
    iso = normalize3([0.25, 0.35, 0.9]);
  }
  const forward = iso;

  const e1InPlane = sub3(e1, scale3(forward, dot3(e1, forward)));
  const foreshortening = Math.max(1e-6, norm3(e1InPlane));
  const f1 = scale3(e1InPlane, 1 / foreshortening);
  const f2 = normalize3(cross3(forward, f1));

  const dqSpan: Vec2 = [qEnd[0] - qStart[0], qEnd[1] - qStart[1]];
  const alpha = Math.atan2(dqSpan[1], dqSpan[0]);
  const cosA = Math.cos(alpha);
  const sinA = Math.sin(alpha);

  const right = normalize3(sub3(scale3(f1, cosA), scale3(f2, sinA)));
  const up = normalize3(add3(scale3(f1, sinA), scale3(f2, cosA)));

  let num = 0;
  let den = 0;
  for (let i = 0; i < dP.length; i++) {
    const tx = dot3(dP[i]!, right);
    const ty = dot3(dP[i]!, up);
    num += dQ[i]![0] * tx + dQ[i]![1] * ty;
    den += tx * tx + ty * ty;
  }
  const scaleS = den > 1e-10 ? Math.max(1e-5, num / den) : 0.05;

  return { right, up, forward, scaleS };
}

/**
 * Angle difference between two undirected axes in degrees (modulo 180°, result in [0, 90]).
 */
export function axisAngleDiffMod180Deg(aDeg: number, bDeg: number): number {
  let diff = Math.abs(aDeg - bDeg) % 180;
  if (diff > 90) diff = 180 - diff;
  return diff;
}

/**
 * Non-tautological A-20 Match-Cut Registration Verifier (B1):
 * Projects keypoints via the real clamped App OrthographicCamera formula and checks 5 independent gates:
 * 1. Projected 3D principal axis (in canonical master-UV space) vs `capsule.explode_principal_axis_deg` <= 2.0°
 * 2. Max per-keypoint reprojection error <= 0.02 (and every keypoint on-screen inside [0.02, 0.98])
 * 3. Centroid offset vs target keypoint centroid <= 2.0% of bbox diagonal AND vs `bbox_norm` center <= 12%
 * 4. Projected span ratio vs target span within [0.95, 1.05] (±5%)
 * 5. Optional S5 world hotspot anchor projects strictly on-screen inside [0.06, 0.94]×[0.06, 0.94]
 */
export function evaluateMatchCutRegistration(
  pose: OrthographicCameraPose,
  capsule: S6UnitCapsule,
  options?: {
    readonly s5AnchorWorldPos?: Vec3;
  },
): MatchCutRegistrationMetrics {
  const kps = capsule.registration_keypoints;
  const projectedViewportUvs: Vec2[] = kps.map((k) =>
    projectWorldPointToViewportUv(k.proxy_pos_3d, pose),
  );
  const projectedMasterUvs: Vec2[] = projectedViewportUvs.map((uv) =>
    mapViewportUvToMasterUv(uv, pose.targetViewportRect),
  );
  const targetMasterUvs: Vec2[] = kps.map((k) => k.master_uv_2d);

  // Identify principal 3D span among keypoints
  let bestI = 0;
  let bestJ = kps.length - 1;
  let maxSpan3d = 0;
  for (let i = 0; i < kps.length; i++) {
    for (let j = i + 1; j < kps.length; j++) {
      const d = norm3(sub3(kps[j]!.proxy_pos_3d, kps[i]!.proxy_pos_3d));
      if (d > maxSpan3d) {
        maxSpan3d = d;
        bestI = i;
        bestJ = j;
      }
    }
  }

  // Gate 1 (Non-Tautological!): compare projected 3D principal axis in canonical UV space
  // DIRECTLY against the independently declared `capsule.explode_principal_axis_deg`!
  const prjUvVec: Vec2 = [
    projectedMasterUvs[bestJ]![0] - projectedMasterUvs[bestI]![0],
    projectedMasterUvs[bestI]![1] - projectedMasterUvs[bestJ]![1],
  ];
  const tgtUvVec: Vec2 = [
    targetMasterUvs[bestJ]![0] - targetMasterUvs[bestI]![0],
    targetMasterUvs[bestI]![1] - targetMasterUvs[bestJ]![1],
  ];
  const prjAxisAngleDeg = (Math.atan2(prjUvVec[1], prjUvVec[0]) * 180) / Math.PI;
  const angleVsCapsuleAxis = axisAngleDiffMod180Deg(
    prjAxisAngleDeg,
    capsule.explode_principal_axis_deg,
  );
  const tgtAxisAngleDeg = (Math.atan2(tgtUvVec[1], tgtUvVec[0]) * 180) / Math.PI;
  const angleVsTargetKp = axisAngleDiffMod180Deg(prjAxisAngleDeg, tgtAxisAngleDeg);
  const principalAxisErrorDeg = Math.max(angleVsCapsuleAxis, angleVsTargetKp);

  // Gate 2 & 3: Span ratio + per-keypoint UV error + on-screen bounds
  const tgtLen = Math.max(
    1e-9,
    Math.hypot(tgtUvVec[0] * pose.aspect, tgtUvVec[1]),
  );
  const prjLen = Math.hypot(prjUvVec[0] * pose.aspect, prjUvVec[1]);
  const sizeScaleRatio = prjLen / tgtLen;
  const sizeScaleErrorPct = Math.abs(sizeScaleRatio - 1) * 100;

  let cxT = 0,
    cyT = 0,
    cxP = 0,
    cyP = 0;
  let maxKeypointUvError = 0;
  let allKeypointsInBounds = true;

  for (let i = 0; i < kps.length; i++) {
    const pM = projectedMasterUvs[i]!;
    const tM = targetMasterUvs[i]!;
    const pV = projectedViewportUvs[i]!;
    cxT += tM[0];
    cyT += tM[1];
    cxP += pM[0];
    cyP += pM[1];

    const err = Math.hypot(pM[0] - tM[0], pM[1] - tM[1]);
    maxKeypointUvError = Math.max(maxKeypointUvError, err);
    if (pV[0] < 0.02 || pV[0] > 0.98 || pV[1] < 0.02 || pV[1] > 0.98) {
      allKeypointsInBounds = false;
    }
  }
  cxT /= kps.length;
  cyT /= kps.length;
  cxP /= kps.length;
  cyP /= kps.length;

  const bboxDiag = Math.max(
    1e-6,
    Math.hypot(capsule.bbox_norm[2], capsule.bbox_norm[3]),
  );
  const centerDist = Math.hypot(cxP - cxT, cyP - cyT);
  const centerOffsetRatioOfDiag = centerDist / bboxDiag;

  // Independent consistency check against `bbox_norm` center (random keypoints fail this!)
  const bboxCx = capsule.bbox_norm[0] + capsule.bbox_norm[2] * 0.5;
  const bboxCy = capsule.bbox_norm[1] + capsule.bbox_norm[3] * 0.5;
  const bboxCenterDriftRatio = Math.hypot(cxP - bboxCx, cyP - bboxCy) / bboxDiag;

  // Check whether App camera zoom hit clamping limits
  const unclampedZoom = pose.viewportHeightPx / (2 * Math.max(1e-5, pose.frustumHalfHeight));
  const zoomClamped =
    unclampedZoom < APP_ORTHO_ZOOM_MIN - 1e-6 || unclampedZoom > APP_ORTHO_ZOOM_MAX + 1e-6;

  // Gate 5: S5 anchor world position stays cleanly on-screen in end-frame
  let anchorOnScreen = allKeypointsInBounds;
  if (options?.s5AnchorWorldPos) {
    const [au, av] = projectWorldPointToViewportUv(options.s5AnchorWorldPos, pose);
    if (au < 0.06 || au > 0.94 || av < 0.06 || av > 0.94) {
      anchorOnScreen = false;
    }
  }

  const passedA20 =
    principalAxisErrorDeg <= 2.0 &&
    centerOffsetRatioOfDiag <= 0.02 &&
    bboxCenterDriftRatio <= 0.12 &&
    Math.abs(sizeScaleRatio - 1) <= 0.05 &&
    maxKeypointUvError <= 0.02 &&
    anchorOnScreen;

  return {
    capsuleId: capsule.capsule_id,
    principalAxisErrorDeg: Number(principalAxisErrorDeg.toFixed(4)),
    centerOffsetRatioOfDiag: Number(centerOffsetRatioOfDiag.toFixed(5)),
    bboxCenterDriftRatio: Number(bboxCenterDriftRatio.toFixed(5)),
    sizeScaleRatio: Number(sizeScaleRatio.toFixed(5)),
    sizeScaleErrorPct: Number(sizeScaleErrorPct.toFixed(4)),
    maxKeypointUvError: Number(maxKeypointUvError.toFixed(5)),
    anchorOnScreen,
    zoomClamped,
    passedA20,
  };
}
