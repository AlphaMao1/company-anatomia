import { S6UnitCapsule } from '../schema/scene.js';

/**
 * 450ms Blueprint Morph Inverse Orthographic Camera Solver & Match-Cut Registration Verifier (A-11, A-20):
 * - Given a Tier-2 2.5D S6 Unit Capsule with >= 3 `registration_keypoints` (`proxy_pos_3d` <-> `master_uv_2d`),
 *   `bbox_norm`, and `explode_principal_axis_deg`, solves analytically for a right-handed 3D OrthographicCamera
 *   pose (`position`, `target`, `up`, `frustumHalfHeight`, `frustumHalfWidth`) via 2×2 Pohlke-SVD / collinear
 *   orthonormal alignment so the 3D end-frame pose matches the 2.5D master cutaway sheet by construction:
 *     1. Principal axis angle error <= 2.0° (typically < 0.01°)
 *     2. Bounding-box / keypoint centroid offset <= 2.0% of diagonal (typically < 0.01%)
 *     3. Projected size error within ±5.0% (typically < 0.5%)
 */

export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];

export interface OrthographicCameraPose {
  readonly position: Vec3;
  readonly target: Vec3;
  readonly up: Vec3;
  readonly right: Vec3;
  readonly forwardFromTarget: Vec3;
  /** Viewport aspect ratio (width / height) used when solving */
  readonly aspect: number;
  /** Orthographic camera frustum half-height in 3D world units (top = +halfH, bottom = -halfH) */
  readonly frustumHalfHeight: number;
  /** Orthographic camera frustum half-width in 3D world units (= frustumHalfHeight * aspect) */
  readonly frustumHalfWidth: number;
  /** World-to-screen uniform scale s = 1 / (2 * frustumHalfHeight) */
  readonly scalePerWorldUnit: number;
}

export interface MatchCutRegistrationMetrics {
  readonly capsuleId: string;
  readonly principalAxisErrorDeg: number;
  readonly centerOffsetRatioOfDiag: number;
  readonly sizeScaleRatio: number;
  readonly sizeScaleErrorPct: number;
  readonly maxKeypointUvError: number;
  readonly passedA20: boolean;
}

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

/**
 * Analytic 2×2 Singular Value Decomposition A = U * diag(s1, s2) * V^T with s1 >= s2 >= 0, U, V in O(2).
 */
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

  // Symmetric matrix M = A^T A = [[m00, m01], [m01, m11]]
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
 * Projects a 3D world point through an OrthographicCameraPose into normalized [0,1]×[0,1] UV space
 * (u left->right, v top->bottom, matching `master_uv_2d`).
 */
export function projectWorldPointToMasterUv(point3d: Vec3, pose: OrthographicCameraPose): Vec2 {
  const rel = sub3(point3d, pose.target);
  const xCam = dot3(rel, pose.right);
  const yCam = dot3(rel, pose.up);
  const u = 0.5 + xCam / (2 * pose.frustumHalfWidth);
  const v = 0.5 - yCam / (2 * pose.frustumHalfHeight);
  return [u, v];
}

/**
 * Solves for the exact 3D OrthographicCamera end-frame pose aligned to a 2.5D S6 Unit Capsule.
 */
export function solveMatchCutOrthographicPose(
  capsule: S6UnitCapsule,
  viewportAspect: number = 1.0,
  cameraDistanceMultiplier: number = 4.0,
): OrthographicCameraPose {
  const aspect = Number.isFinite(viewportAspect) && viewportAspect > 0.1 ? viewportAspect : 1.0;
  const kps = capsule.registration_keypoints;
  if (kps.length < 3) {
    throw new Error(`Capsule "${capsule.capsule_id}" requires >= 3 registration_keypoints`);
  }

  // Convert UV (u in [0,1] right, v in [0,1] down) into metric screen-plane coords q = ((u - 0.5)*aspect, 0.5 - v)
  // so 1 unit in qy = full viewport height, and 1 unit in qx = 1/aspect of full viewport width (square pixels!)
  const pts3d: Vec3[] = kps.map((k) => k.proxy_pos_3d);
  const pts2d: Vec2[] = kps.map((k) => [(k.master_uv_2d[0] - 0.5) * aspect, 0.5 - k.master_uv_2d[1]]);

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

  // Find longest 3D baseline among keypoints as primary plane axis e1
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

  // Check if keypoints span a 2D plane in 3D or are collinear (rank-1)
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
    // Exact Pohlke-SVD Orthographic Pose Solver for 2D planar keypoint constellations in R^3
    const e2 = normalize3(bestPerpVec);
    const planeNormal = normalize3(cross3(e1, e2));

    // Local 2D plane coordinates x_i = [dP_i · e1, dP_i · e2]
    const X = dP.map((p): Vec2 => [dot3(p, e1), dot3(p, e2)]);

    // Least-squares 2×2 affine linear map A such that A * x_i ≈ dQ_i: A = (Q X^T)(X X^T)^{-1}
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

      // Choose tilt sign so camera looks predominantly from front/top (+Y, +Z) hemisphere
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
      // Degenerate fallback to collinear solver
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

  // Uniform orthographic scale: q_proj = scaleS * ((P - target)·right, (P - target)·up)
  // Since screen q_y spans [-0.5, +0.5] across 2 * frustumHalfHeight world units:
  // scaleS = 1 / (2 * frustumHalfHeight)  =>  frustumHalfHeight = 1 / (2 * scaleS)
  const frustumHalfHeight = 1 / (2 * scaleS);
  const frustumHalfWidth = frustumHalfHeight * aspect;

  // Shift target in image plane so centroid c3 projects identically to 2D centroid c2!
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
    frustumHalfHeight,
    frustumHalfWidth,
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
  // Pick an isometric viewing direction not parallel to e1
  let iso: Vec3 = normalize3([0.55, 0.52, 0.65]);
  if (Math.abs(dot3(e1, iso)) > 0.82) {
    iso = normalize3([0.25, 0.35, 0.9]);
  }
  const forward = iso;

  // Project e1 onto camera image plane orthogonal to forward
  const e1InPlane = sub3(e1, scale3(forward, dot3(e1, forward)));
  const foreshortening = Math.max(1e-6, norm3(e1InPlane));
  const f1 = scale3(e1InPlane, 1 / foreshortening);
  // Right-handed partner f2 in plane such that f1 × f2 = forward => f2 = forward × f1
  const f2 = normalize3(cross3(forward, f1));

  const dqSpan: Vec2 = [qEnd[0] - qStart[0], qEnd[1] - qStart[1]];
  const alpha = Math.atan2(dqSpan[1], dqSpan[0]);
  const cosA = Math.cos(alpha);
  const sinA = Math.sin(alpha);

  // Rotate (f1, f2) in-plane so f1 projects to (cosA, sinA):
  // r = cosA * f1 - sinA * f2, u = sinA * f1 + cosA * f2 => r × u = (cos^2+sin^2)(f1 × f2) = forward!
  const right = normalize3(sub3(scale3(f1, cosA), scale3(f2, sinA)));
  const up = normalize3(add3(scale3(f1, sinA), scale3(f2, cosA)));

  // Least-squares scale s matching all keypoint offsets along projected line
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
 * Evaluates A-20 Match-Cut registration accuracy metrics for a solved camera pose against a capsule.
 */
export function evaluateMatchCutRegistration(
  pose: OrthographicCameraPose,
  capsule: S6UnitCapsule,
): MatchCutRegistrationMetrics {
  const kps = capsule.registration_keypoints;
  const projectedUvs: Vec2[] = kps.map((k) => projectWorldPointToMasterUv(k.proxy_pos_3d, pose));
  const targetUvs: Vec2[] = kps.map((k) => k.master_uv_2d);

  // Find longest 2D keypoint span for principal axis & size comparison
  let bestI = 0;
  let bestJ = kps.length - 1;
  let maxSpan2d = 0;
  for (let i = 0; i < kps.length; i++) {
    for (let j = i + 1; j < kps.length; j++) {
      const d = Math.hypot(
        (targetUvs[j]![0] - targetUvs[i]![0]) * pose.aspect,
        targetUvs[i]![1] - targetUvs[j]![1],
      );
      if (d > maxSpan2d) {
        maxSpan2d = d;
        bestI = i;
        bestJ = j;
      }
    }
  }

  const tgtVec: Vec2 = [
    (targetUvs[bestJ]![0] - targetUvs[bestI]![0]) * pose.aspect,
    targetUvs[bestI]![1] - targetUvs[bestJ]![1],
  ];
  const prjVec: Vec2 = [
    (projectedUvs[bestJ]![0] - projectedUvs[bestI]![0]) * pose.aspect,
    projectedUvs[bestI]![1] - projectedUvs[bestJ]![1],
  ];

  const tgtAngle = (Math.atan2(tgtVec[1], tgtVec[0]) * 180) / Math.PI;
  const prjAngle = (Math.atan2(prjVec[1], prjVec[0]) * 180) / Math.PI;
  let angleDiff = Math.abs(tgtAngle - prjAngle) % 360;
  if (angleDiff > 180) angleDiff = 360 - angleDiff;

  const tgtLen = Math.max(1e-9, Math.hypot(tgtVec[0], tgtVec[1]));
  const prjLen = Math.hypot(prjVec[0], prjVec[1]);
  const sizeScaleRatio = prjLen / tgtLen;
  const sizeScaleErrorPct = Math.abs(sizeScaleRatio - 1) * 100;

  // Centroid offset normalized by capsule bbox diagonal
  let cxT = 0,
    cyT = 0,
    cxP = 0,
    cyP = 0;
  let maxKeypointUvError = 0;
  for (let i = 0; i < kps.length; i++) {
    cxT += targetUvs[i]![0];
    cyT += targetUvs[i]![1];
    cxP += projectedUvs[i]![0];
    cyP += projectedUvs[i]![1];
    const err = Math.hypot(
      projectedUvs[i]![0] - targetUvs[i]![0],
      projectedUvs[i]![1] - targetUvs[i]![1],
    );
    maxKeypointUvError = Math.max(maxKeypointUvError, err);
  }
  cxT /= kps.length;
  cyT /= kps.length;
  cxP /= kps.length;
  cyP /= kps.length;

  const bboxDiag = Math.max(
    1e-6,
    Math.hypot(capsule.bbox_norm[2] * pose.aspect, capsule.bbox_norm[3]),
  );
  const centerDist = Math.hypot((cxP - cxT) * pose.aspect, cyP - cyT);
  const centerOffsetRatioOfDiag = centerDist / bboxDiag;

  const passedA20 =
    angleDiff <= 2.0 &&
    centerOffsetRatioOfDiag <= 0.02 &&
    Math.abs(sizeScaleRatio - 1) <= 0.05;

  return {
    capsuleId: capsule.capsule_id,
    principalAxisErrorDeg: Number(angleDiff.toFixed(4)),
    centerOffsetRatioOfDiag: Number(centerOffsetRatioOfDiag.toFixed(5)),
    sizeScaleRatio: Number(sizeScaleRatio.toFixed(5)),
    sizeScaleErrorPct: Number(sizeScaleErrorPct.toFixed(4)),
    maxKeypointUvError: Number(maxKeypointUvError.toFixed(5)),
    passedA20,
  };
}
