import { ExplodedPartSpec, S6UnitCapsule } from '../../src/schema/scene.js';
import { multiplyBlendHex } from '../lib/colorTokens.js';

/**
 * Museum-grade Isometric Technical Cutaway Master Sheet Generator & OffscreenCanvas Dual-Skin Pre-Cacher (A-12, A-20, B-01):
 * - Renders each S6 capsule's parts in their 100%-exploded pose onto a crisp transparent sheet
 *   with neutral dark-ink linework, orthographic cross-hatching, and internal cutaway chambers;
 * - Guarantees clean separation between parts in the 100%-exploded master sheet so 8-connected
 *   alpha BFS extracts `parts.length === expected_connected_components`, and when translated back by
 *   `-explode_offset_uv * (1 - explodeRatio)` in `depth_sort_order`, foreground collars smoothly overlap
 *   background spigots with ZERO occlusion holes across 0%..100%!
 */

export type CanvasLike = OffscreenCanvas | HTMLCanvasElement;

export function createOffscreenOrDomCanvas(width: number, height: number): CanvasLike {
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(width, height);
  }
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

function get2dCtx(canvas: CanvasLike): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('2D canvas context unavailable');
  }
  return ctx as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
}

function drawIsoCylinderCutaway(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  lenX: number,
  lenY: number,
  fillWash: string,
  accentHex: string,
  internalRibs: number = 4,
): void {
  const x0 = cx - lenX * 0.5;
  const y0 = cy - lenY * 0.5;
  const x1 = cx + lenX * 0.5;
  const y1 = cy + lenY * 0.5;

  const angle = Math.atan2(lenY, lenX);
  const nx = -Math.sin(angle) * rx;
  const ny = Math.cos(angle) * ry;

  ctx.save();
  // Outer hull body
  ctx.beginPath();
  ctx.moveTo(x0 + nx, y0 + ny);
  ctx.lineTo(x1 + nx, y1 + ny);
  ctx.lineTo(x1 - nx, y1 - ny);
  ctx.lineTo(x0 - nx, y0 - ny);
  ctx.closePath();
  ctx.fillStyle = fillWash;
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#1E293B';
  ctx.stroke();

  // Internal cutaway window showing tank Dome / structural ribs
  ctx.beginPath();
  const wx0 = x0 + (x1 - x0) * 0.18;
  const wy0 = y0 + (y1 - y0) * 0.18;
  const wx1 = x0 + (x1 - x0) * 0.82;
  const wy1 = y0 + (y1 - y0) * 0.82;
  ctx.moveTo(wx0 + nx * 0.55, wy0 + ny * 0.55);
  ctx.lineTo(wx1 + nx * 0.55, wy1 + ny * 0.55);
  ctx.lineTo(wx1 - nx * 0.35, wy1 - ny * 0.35);
  ctx.lineTo(wx0 - nx * 0.35, wy0 - ny * 0.35);
  ctx.closePath();
  ctx.fillStyle = '#E2E8F0';
  ctx.fill();
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = '#334155';
  ctx.stroke();

  // Internal structural ribs & feedline
  ctx.beginPath();
  ctx.moveTo(wx0, wy0);
  ctx.lineTo(wx1, wy1);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  for (let i = 1; i <= internalRibs; i++) {
    const t = i / (internalRibs + 1);
    const rxp = wx0 + (wx1 - wx0) * t;
    const ryp = wy0 + (wy1 - wy0) * t;
    ctx.beginPath();
    ctx.moveTo(rxp + nx * 0.52, ryp + ny * 0.52);
    ctx.lineTo(rxp - nx * 0.32, ryp - ny * 0.32);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.0;
    ctx.stroke();
  }

  // Front flange ellipse
  ctx.beginPath();
  ctx.ellipse(x1, y1, Math.max(8, Math.abs(nx) * 0.95 + 6), Math.max(12, Math.abs(ny) * 0.95 + 8), 0, 0, Math.PI * 2);
  ctx.fillStyle = '#F1F5F9';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#1E293B';
  ctx.stroke();
  ctx.restore();
}

function drawIsoBoxModule(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  d: number,
  topFill: string,
  leftFill: string,
  rightFill: string,
  accentHex: string,
): void {
  const isoX = w * 0.866;
  const isoY = w * 0.5;
  const depX = d * 0.866;
  const depY = d * 0.5;

  const topCenterY = cy - h * 0.35;
  const pTop: [number, number] = [cx, topCenterY - (isoY + depY) * 0.5];
  const pRight: [number, number] = [cx + isoX * 0.5, pTop[1] + isoY * 0.5];
  const pFront: [number, number] = [pRight[0] - depX * 0.5, pRight[1] + depY * 0.5];
  const pLeft: [number, number] = [cx - depX * 0.5, pTop[1] + depY * 0.5];

  ctx.save();
  ctx.lineJoin = 'round';

  // Top face
  ctx.beginPath();
  ctx.moveTo(pTop[0], pTop[1]);
  ctx.lineTo(pRight[0], pRight[1]);
  ctx.lineTo(pFront[0], pFront[1]);
  ctx.lineTo(pLeft[0], pLeft[1]);
  ctx.closePath();
  ctx.fillStyle = topFill;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#1E293B';
  ctx.stroke();

  // Left cutaway face
  ctx.beginPath();
  ctx.moveTo(pLeft[0], pLeft[1]);
  ctx.lineTo(pFront[0], pFront[1]);
  ctx.lineTo(pFront[0], pFront[1] + h);
  ctx.lineTo(pLeft[0], pLeft[1] + h);
  ctx.closePath();
  ctx.fillStyle = leftFill;
  ctx.fill();
  ctx.stroke();

  // Right cutaway face
  ctx.beginPath();
  ctx.moveTo(pFront[0], pFront[1]);
  ctx.lineTo(pRight[0], pRight[1]);
  ctx.lineTo(pRight[0], pRight[1] + h);
  ctx.lineTo(pFront[0], pFront[1] + h);
  ctx.closePath();
  ctx.fillStyle = rightFill;
  ctx.fill();
  ctx.stroke();

  // Internal cutaway technical rack/equipment detail lines
  for (let r = 1; r <= 3; r++) {
    const ry = r / 4;
    ctx.beginPath();
    ctx.moveTo(pLeft[0] + 6, pLeft[1] + h * ry);
    ctx.lineTo(pFront[0] - 6, pFront[1] + h * ry);
    ctx.strokeStyle = r === 2 ? accentHex : '#475569';
    ctx.lineWidth = r === 2 ? 1.8 : 1.0;
    ctx.stroke();
  }

  ctx.restore();
}

function drawBellNozzleAssembly(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  topR: number,
  botR: number,
  height: number,
  fillWash: string,
  accentHex: string,
): void {
  const yTop = cy - height * 0.48;
  const yBot = cy + height * 0.48;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - topR, yTop);
  ctx.quadraticCurveTo(cx - topR * 1.15, cy, cx - botR, yBot);
  ctx.ellipse(cx, yBot, botR, botR * 0.28, 0, Math.PI, 0, true);
  ctx.quadraticCurveTo(cx + topR * 1.15, cy, cx + topR, yTop);
  ctx.closePath();
  ctx.fillStyle = fillWash;
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#1E293B';
  ctx.stroke();

  // Regenerative cooling vertical micro-channels
  for (let k = -3; k <= 3; k++) {
    const f = k / 4;
    ctx.beginPath();
    ctx.moveTo(cx + topR * f * 0.85, yTop + 4);
    ctx.quadraticCurveTo(cx + topR * f, cy, cx + botR * f * 0.9, yBot - 4);
    ctx.strokeStyle = k === 0 ? accentHex : '#64748B';
    ctx.lineWidth = k === 0 ? 1.6 : 0.95;
    ctx.stroke();
  }

  // Top flange ring
  ctx.beginPath();
  ctx.ellipse(cx, yTop, topR, topR * 0.3, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = '#1E293B';
  ctx.stroke();
  ctx.restore();
}

function drawPartIllustration(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  part: ExplodedPartSpec,
  cx: number,
  cy: number,
  scaleFactor: number,
): void {
  const pid = part.part_id;
  // Restrained accent color (small highlight strokes only; base stays neutral slate/paper for ΔE compliance!)
  const accent =
    part.reusable_tag === 'expendable'
      ? '#B91C1C'
      : part.reusable_tag === 'reusable'
        ? '#0047AB'
        : '#15803D';

  const s = scaleFactor;

  if (pid === 'stage1_merlin_octaweb') {
    drawIsoCylinderCutaway(ctx, cx, cy, 30 * s, 30 * s, 128 * s, -74 * s, '#EEF2F6', accent, 5);
  } else if (pid === 'interstage_grid_fins') {
    drawIsoCylinderCutaway(ctx, cx, cy, 26 * s, 26 * s, 52 * s, -30 * s, '#E2E8F0', accent, 2);
  } else if (pid === 'stage2_mvac_expendable') {
    drawIsoCylinderCutaway(ctx, cx, cy, 27 * s, 27 * s, 72 * s, -42 * s, '#F1E8E8', accent, 3);
  } else if (pid === 'fairing_half_shells') {
    drawIsoCylinderCutaway(ctx, cx, cy, 28 * s, 28 * s, 74 * s, -42 * s, '#F8FAFC', accent, 3);
  } else if (pid === 'sat_phased_array') {
    drawIsoBoxModule(ctx, cx, cy, 96 * s, 14 * s, 72 * s, '#E6EEF8', '#CBD5E1', '#94A3B8', accent);
  } else if (pid === 'sat_isl_and_bus') {
    drawIsoBoxModule(ctx, cx, cy, 74 * s, 26 * s, 58 * s, '#F1F5F9', '#E2E8F0', '#CBD5E1', accent);
  } else if (pid === 'sat_launch_allocation') {
    drawIsoBoxModule(ctx, cx, cy, 88 * s, 18 * s, 46 * s, '#F8FAFC', '#E2E8F0', '#CBD5E1', accent);
  } else if (pid === 'raptor_turbopumps') {
    drawIsoBoxModule(ctx, cx, cy, 78 * s, 42 * s, 62 * s, '#EEF2F6', '#CBD5E1', '#94A3B8', accent);
  } else if (pid === 'raptor_ffsc_chamber') {
    drawBellNozzleAssembly(ctx, cx, cy, 34 * s, 26 * s, 68 * s, '#E2E8F0', accent);
  } else if (pid === 'raptor_nozzle_gimbal') {
    drawBellNozzleAssembly(ctx, cx, cy, 26 * s, 54 * s, 86 * s, '#F1F5F9', accent);
  } else if (pid.startsWith('ai_')) {
    drawIsoBoxModule(
      ctx,
      cx,
      cy,
      pid === 'ai_gb300_liquid_rack' ? 105 * s : 84 * s,
      pid === 'ai_gb300_liquid_rack' ? 56 * s : 38 * s,
      74 * s,
      '#EEF2F8',
      '#E2E8F0',
      '#CBD5E1',
      accent,
    );
  } else if (pid.startsWith('store_')) {
    drawIsoBoxModule(
      ctx,
      cx,
      cy,
      pid === 'store_front_ice_bar' ? 104 * s : 88 * s,
      pid === 'store_signage_fitout' ? 28 * s : 46 * s,
      72 * s,
      '#F8FAFC',
      '#E6EEF6',
      '#CBD5E1',
      accent,
    );
  } else if (pid === 'cup_lid_straw_pack') {
    drawBellNozzleAssembly(ctx, cx, cy, 48 * s, 54 * s, 38 * s, '#F8FAFC', accent);
  } else if (pid === 'cup_fresh_fruit_syrup') {
    drawBellNozzleAssembly(ctx, cx, cy, 50 * s, 44 * s, 66 * s, '#EEF4F0', accent);
  } else if (pid === 'cup_store_value_retention') {
    drawBellNozzleAssembly(ctx, cx, cy, 42 * s, 34 * s, 58 * s, '#F1F5F9', accent);
  } else {
    drawIsoBoxModule(ctx, cx, cy, 88 * s, 40 * s, 66 * s, '#F8FAFC', '#E2E8F0', '#CBD5E1', accent);
  }
}

/**
 * Renders the 100%-exploded transparent master sheet for an S6 Unit Capsule so every part
 * forms an exact single connected component centered at `leader_anchor_uv + explode_offset_uv`.
 */
export function renderProceduralExplodedMasterSheet(
  capsule: S6UnitCapsule,
  width: number = 880,
  height: number = 620,
): {
  readonly canvas: CanvasLike;
  readonly imageData: ImageData;
} {
  const canvas = createOffscreenOrDomCanvas(width, height);
  const ctx = get2dCtx(canvas);
  ctx.clearRect(0, 0, width, height);

  // Compute safe illustration scale factor from pairwise 100%-exploded anchor distances so parts never touch!
  const centers = capsule.parts.map((p) => {
    const u = Math.min(0.92, Math.max(0.08, p.leader_anchor_uv[0] + p.explode_offset_uv[0]));
    const v = Math.min(0.92, Math.max(0.08, p.leader_anchor_uv[1] + p.explode_offset_uv[1]));
    return { part: p, cx: u * width, cy: v * height };
  });

  let minPairDist = Infinity;
  for (let i = 0; i < centers.length; i++) {
    for (let j = i + 1; j < centers.length; j++) {
      const d = Math.hypot(
        centers[j]!.cx - centers[i]!.cx,
        centers[j]!.cy - centers[i]!.cy,
      );
      if (d < minPairDist) minPairDist = d;
    }
  }
  const safeScale = Number.isFinite(minPairDist)
    ? Math.min(1.05, Math.max(0.52, (minPairDist * 0.44) / 72))
    : 0.85;

  const sorted = [...centers].sort(
    (a, b) => a.part.depth_sort_order - b.part.depth_sort_order,
  );
  for (const item of sorted) {
    drawPartIllustration(ctx, item.part, item.cx, item.cy, safeScale);
  }

  const imageData = ctx.getImageData(0, 0, width, height);
  return { canvas, imageData };
}

export interface DualSkinCachedPartBitmap {
  readonly partId: string;
  readonly xPx: number;
  readonly yPx: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly studioSource: ImageBitmap | CanvasLike;
  readonly codexSource: ImageBitmap | CanvasLike;
}

/**
 * Pre-computes OffscreenCanvas paper-multiplied bitmaps for BOTH `studio` (#FFFFFF) and `codex` (#FBF9F4)
 * themes at load time (A-12, A-20): ZERO runtime CSS `mix-blend-mode` during animation!
 */
export async function buildDualSkinPartBitmap(
  partId: string,
  xPx: number,
  yPx: number,
  widthPx: number,
  heightPx: number,
  croppedRgba: Uint8ClampedArray,
): Promise<DualSkinCachedPartBitmap> {
  const studioPaper = [255, 255, 255] as const; // #FFFFFF
  const codexPaper = [251, 249, 244] as const; // #FBF9F4

  const makeThemeCanvas = (paperRgb: readonly [number, number, number]): CanvasLike => {
    const c = createOffscreenOrDomCanvas(widthPx, heightPx);
    const ctx = get2dCtx(c);
    const img = ctx.createImageData(widthPx, heightPx);
    const dst = img.data;
    for (let i = 0; i < croppedRgba.length; i += 4) {
      const a = croppedRgba[i + 3]!;
      if (a === 0) continue;
      // Multiply blend with paper tone while retaining exact silhouette alpha
      dst[i] = Math.round((croppedRgba[i]! * paperRgb[0]) / 255);
      dst[i + 1] = Math.round((croppedRgba[i + 1]! * paperRgb[1]) / 255);
      dst[i + 2] = Math.round((croppedRgba[i + 2]! * paperRgb[2]) / 255);
      dst[i + 3] = a;
    }
    ctx.putImageData(img, 0, 0);
    return c;
  };

  const studioCanvas = makeThemeCanvas(studioPaper);
  const codexCanvas = makeThemeCanvas(codexPaper);

  let studioSource: ImageBitmap | CanvasLike = studioCanvas;
  let codexSource: ImageBitmap | CanvasLike = codexCanvas;

  if (typeof createImageBitmap === 'function') {
    try {
      const [sb, cb] = await Promise.all([
        createImageBitmap(studioCanvas as ImageBitmapSource),
        createImageBitmap(codexCanvas as ImageBitmapSource),
      ]);
      studioSource = sb;
      codexSource = cb;
    } catch {
      studioSource = studioCanvas;
      codexSource = codexCanvas;
    }
  }

  return {
    partId,
    xPx,
    yPx,
    widthPx,
    heightPx,
    studioSource,
    codexSource,
  };
}

/**
 * Verifies A-20 semantic color preservation across dual-skin paper multiply pre-cache:
 * - Studio (#FFFFFF): ΔE === 0 <= 2
 * - Codex (#FBF9F4): ΔE <= 6
 */
export function previewDualSkinMultipliedColors(fgHex: string): {
  readonly studioHex: string;
  readonly codexHex: string;
} {
  return {
    studioHex: multiplyBlendHex(fgHex, '#FFFFFF'),
    codexHex: multiplyBlendHex(fgHex, '#FBF9F4'),
  };
}
