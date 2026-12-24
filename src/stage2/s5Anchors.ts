import { Vec3 } from './blueprintMorph.js';

/**
 * Single Source of Truth for S5 3D World Anchor Positions (keyed strictly by `anchor_part_id`, B1)
 * and S6 2.5D Viewport Sub-Rectangle Geometry shared between the 3D OrthographicCamera solver
 * and the 2.5D Exploded Cutaway Engine (A-11, A-20).
 */

export const S5_ROOT_ROTATION_Y = -0.46;
export const S5_ROOT_OFFSET_Y = -0.6;

/**
 * Exact Three.js Euler(0, S5_ROOT_ROTATION_Y, 0) + translate(0, S5_ROOT_OFFSET_Y, 0) transform.
 */
export function s5LocalToWorld(local: Vec3): Vec3 {
  const c = Math.cos(S5_ROOT_ROTATION_Y);
  const s = Math.sin(S5_ROOT_ROTATION_Y);
  const x = local[0] * c + local[2] * s;
  const y = local[1] + S5_ROOT_OFFSET_Y;
  const z = -local[0] * s + local[2] * c;
  return [Number(x.toFixed(4)), Number(y.toFixed(4)), Number(z.toFixed(4))];
}

const S5_LOCAL_ANCHORS_BY_PART_ID: Readonly<Record<string, Vec3>> = {
  // SpaceX (fleet_turnaround_and_vintage_pool_3d)
  stage1_merlin_octaweb: [-3.4, 1.1, 1.1],
  sat_phased_array: [1.4, 1.6, -1.4],
  raptor_ffsc_chamber: [-3.4, 0.85, -1.5],
  ai_gb300_liquid_rack: [4.1, 1.9, 0.7],
  // Mixue (city_tier_expansion_grid_3d)
  store_front_ice_bar: [-3.4, 1.15, 0.6],
  cup_fresh_fruit_syrup: [1.8, 1.45, -1.1],
};

/**
 * Resolves the S5 local-space 3D anchor strictly from `anchor_part_id` (zero index hardcoding!).
 */
export function getS5HotspotLocalAnchor(
  anchorPartId: string,
  fallbackIndex: number = 0,
  totalCount: number = 1,
): Vec3 {
  const hit = S5_LOCAL_ANCHORS_BY_PART_ID[anchorPartId];
  if (hit) return hit;
  const x = totalCount <= 1 ? 0 : -3.2 + (fallbackIndex / (totalCount - 1)) * 6.4;
  return [x, 1.2, 0];
}

/**
 * Resolves the S5 world-space 3D anchor for a given `anchor_part_id`.
 */
export function getS5HotspotWorldAnchor(
  anchorPartId: string,
  fallbackIndex: number = 0,
  totalCount: number = 1,
): Vec3 {
  return s5LocalToWorld(getS5HotspotLocalAnchor(anchorPartId, fallbackIndex, totalCount));
}

export interface NormalizedViewportRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * Shared S6 drawing-pane normalized rectangle inside the center canvas area, reserving the left
 * safe lane for 1px leader callouts so the 3D Match-Cut end-frame and 2.5D cutaway sheet share
 * the exact same screen sub-rectangle (B1).
 */
export function computeS6DrawingNormalizedRect(
  canvasWidthPx: number,
  canvasHeightPx: number,
): NormalizedViewportRect {
  const w = Math.max(360, canvasWidthPx);
  const h = Math.max(320, canvasHeightPx);
  const leftSafeLane = Math.max(198, Math.min(220, Math.floor(w * 0.35)));
  const rightPad = 18;
  const topPad = 24;
  const bottomPad = 18;
  const availW = Math.max(160, w - leftSafeLane - rightPad);
  const availH = Math.max(160, h - topPad - bottomPad);
  return {
    x: leftSafeLane / w,
    y: topPad / h,
    w: availW / w,
    h: availH / h,
  };
}
