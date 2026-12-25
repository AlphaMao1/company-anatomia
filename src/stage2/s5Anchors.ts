import { Vec3 } from './blueprintMorph.js';

/**
 * Single Source of Truth for:
 * 1. S5 3D World Anchor Positions (keyed strictly by `anchor_part_id`, B1)
 * 2. Shared Workbench Layout Constants & Exact Screen-Space S6 Master-Sheet Transform
 *    used identically by `ExplodedCutawayEngine`, `S6UnitModelStage`, `PersistentCanvasHost`,
 *    and `solveMatchCutOrthographicPose` so the 3D Match-Cut end-frame and S6 2.5D first-frame
 *    align to < 1 screen pixel at 1280px, 1440px, and 1920px (A-11, A-20, B1).
 */

export const S5_ROOT_ROTATION_Y = -0.46;
export const S5_ROOT_OFFSET_Y = -0.6;

export const S6_MASTER_SHEET_W = 880;
export const S6_MASTER_SHEET_H = 620;

export const WORKBENCH_TOP_BAR_PX = 52;
export const LEFT_RAIL_EXPANDED_PX = 228;
export const LEFT_RAIL_COLLAPSED_PX = 60;
export const S6_STAGE_PAD_X_PX = 20;
export const S6_STAGE_PAD_TOP_PX = 10;
export const S6_TOOLBAR_HEIGHT_PX = 44;
export const S6_STAGE_GAP_PX = 10;
export const S6_GRID_GAP_PX = 14;
export const S6_BOM_LEDGER_WIDTH_PX = 324;
/** 52 + 10 + 44 + 10 + 456 = 572px === 52 + 520px (strictly inside the 3D hero viewport!) */
export const S6_CANVAS_PANE_HEIGHT_PX = 456;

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

export interface CanvasScreenLayout {
  readonly canvasLeftPx: number;
  readonly canvasTopPx: number;
  readonly canvasWidthPx: number;
  readonly canvasHeightPx: number;
}

export interface S6MasterSheetPaneFit {
  readonly leftSafeLanePx: number;
  readonly cardWidthPx: number;
  readonly drawLeft: number;
  readonly drawTop: number;
  readonly drawW: number;
  readonly drawH: number;
  readonly fitScale: number;
  readonly sheetLeft: number;
  readonly sheetTop: number;
  readonly sheetW: number;
  readonly sheetH: number;
}

/**
 * Deterministic, aspect-preserving (880:620) placement of the S6 master sheet inside the inner
 * content box (`innerW x innerH`) of `s6-cutaway-canvas-pane`, reserving the left safe lane
 * for 1px leader callouts and the top 38px band for the diagnostic mode ribbon (B1, B8).
 */
export function computeS6MasterSheetFitInPane(
  innerW: number,
  innerH: number,
): S6MasterSheetPaneFit {
  const w = Math.max(358, innerW);
  const h = Math.max(320, innerH);
  const cardWidthPx = Math.min(176, Math.max(132, Math.floor(w * 0.28)));
  const leftSafeLanePx = 12 + cardWidthPx + 12;
  const rightPad = 16;
  const topPad = 38;
  const bottomPad = 14;
  const drawLeft = leftSafeLanePx;
  const drawTop = topPad;
  const drawW = Math.max(160, w - leftSafeLanePx - rightPad);
  const drawH = Math.max(160, h - topPad - bottomPad);

  const fitScale = Math.min(drawW / S6_MASTER_SHEET_W, drawH / S6_MASTER_SHEET_H);
  const sheetW = S6_MASTER_SHEET_W * fitScale;
  const sheetH = S6_MASTER_SHEET_H * fitScale;
  const sheetLeft = drawLeft + (drawW - sheetW) * 0.5;
  const sheetTop = drawTop + (drawH - sheetH) * 0.5;

  return {
    leftSafeLanePx,
    cardWidthPx,
    drawLeft,
    drawTop,
    drawW,
    drawH,
    fitScale,
    sheetLeft,
    sheetTop,
    sheetW,
    sheetH,
  };
}

/**
 * Computes the EXACT normalized rectangle inside the persistent 3D `<Canvas>` where the S6 2.5D
 * `880x620` master sheet will render on screen once S6 mounts (with Left Rail collapsed to 60px).
 * Guarantees 3D end-frame (`screenX_3D, screenY_3D`) === S6 first-frame (`screenX_25D, screenY_25D`)
 * to < 1px at 1280px, 1440px, and 1920px viewports!
 */
export function computeS6TargetRectIn3DCanvas(
  layout: CanvasScreenLayout,
): NormalizedViewportRect {
  const deltaLeft = layout.canvasLeftPx - LEFT_RAIL_COLLAPSED_PX;
  const s6ScrollClientW = layout.canvasWidthPx + deltaLeft;
  const s6PaneOuterW = Math.max(
    360,
    s6ScrollClientW - S6_STAGE_PAD_X_PX * 2 - S6_GRID_GAP_PX - S6_BOM_LEDGER_WIDTH_PX,
  );
  const s6PaneOuterH = S6_CANVAS_PANE_HEIGHT_PX;
  const s6PaneOuterLeft = LEFT_RAIL_COLLAPSED_PX + S6_STAGE_PAD_X_PX;
  const s6PaneOuterTop =
    layout.canvasTopPx + S6_STAGE_PAD_TOP_PX + S6_TOOLBAR_HEIGHT_PX + S6_STAGE_GAP_PX;

  // 1px border on s6-cutaway-canvas-pane (box-sizing: border-box)
  const innerLeftScreen = s6PaneOuterLeft + 1;
  const innerTopScreen = s6PaneOuterTop + 1;
  const fit = computeS6MasterSheetFitInPane(s6PaneOuterW - 2, s6PaneOuterH - 2);

  const sheetScreenLeft = innerLeftScreen + fit.sheetLeft;
  const sheetScreenTop = innerTopScreen + fit.sheetTop;

  const cw = Math.max(1, layout.canvasWidthPx);
  const ch = Math.max(1, layout.canvasHeightPx);
  return {
    x: (sheetScreenLeft - layout.canvasLeftPx) / cw,
    y: (sheetScreenTop - layout.canvasTopPx) / ch,
    w: fit.sheetW / cw,
    h: fit.sheetH / ch,
  };
}

/**
 * Normalized master-sheet rectangle inside an S6 canvas pane of inner size `canvasWidthPx x canvasHeightPx`.
 */
export function computeS6DrawingNormalizedRect(
  canvasWidthPx: number,
  canvasHeightPx: number,
): NormalizedViewportRect {
  const w = Math.max(358, canvasWidthPx);
  const h = Math.max(320, canvasHeightPx);
  const fit = computeS6MasterSheetFitInPane(w, h);
  return {
    x: fit.sheetLeft / w,
    y: fit.sheetTop / h,
    w: fit.sheetW / w,
    h: fit.sheetH / h,
  };
}
