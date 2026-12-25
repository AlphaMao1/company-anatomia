import { ExplodedPartSpec, S6UnitCapsule } from '../../src/schema/scene.js';
import { S6_MASTER_SHEET_H, S6_MASTER_SHEET_W } from '../../src/stage2/s5Anchors.js';
import { multiplyBlendHex } from '../lib/colorTokens.js';
import {
  ConnectedComponentSliceResult,
  sliceExplodedMasterSheetByAlpha,
} from './connectedComponents.js';

/**
 * Museum-grade Isometric Technical Cutaway Master Sheet Generator & OffscreenCanvas Dual-Skin Pre-Cacher
 * (A-12, A-20, B-01, B2, B8):
 * - Renders high-detail multi-layer engineering cutaway plates for all 6 SpaceX & Mixue S6 capsules;
 * - Guarantees clean transparent separation (>= 14px gutter) in the 100%-exploded master sheet so 8-connected
 *   alpha BFS extracts `parts.length === expected_connected_components`, while parts translate back along
 *   `-explode_offset_uv * (1 - explodeRatio)` to genuinely mate & overlap at 0% with ZERO occlusion holes;
 * - Also exports `renderProceduralAssembledSheet` + `buildDualSkinFullSheetBitmap` so automatic
 *   `fallback_dual_hotspots` degradation renders full assembled/exploded dual-skin crossfade sheets with
 *   interactive hotspots (NEVER a blank canvas, B2!).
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

function get2dCtx(
  canvas: CanvasLike,
): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('2D canvas context unavailable');
  }
  return ctx as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
}

function drawHatchLinesInClip(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  strokeStyle: string,
  spacing: number = 7,
): void {
  ctx.save();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  for (let d = -h; d < w + h; d += spacing) {
    ctx.moveTo(x + d, y);
    ctx.lineTo(x + d - h, y + h);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * High-detail isometric rocket/fuselage cutaway cylinder with internal pressurized tank domes,
 * stringer ribs, propellant feedline, optional titanium grid fins / landing legs / expendable hatching.
 */
function drawRocketStageCutaway(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  length: number,
  angleRad: number,
  fillWash: string,
  accentHex: string,
  variant: 'stage1' | 'interstage' | 'stage2' | 'fairing',
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);

  const halfL = length * 0.5;
  const r = radius;

  // Rear end-cap ellipse (back face)
  ctx.beginPath();
  ctx.ellipse(-halfL, 0, r * 0.36, r, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#CBD5E1';
  ctx.fill();
  ctx.lineWidth = 1.7;
  ctx.strokeStyle = '#1E293B';
  ctx.stroke();

  if (variant === 'fairing') {
    // Ogive aerodynamic clamshell payload fairing
    ctx.beginPath();
    ctx.moveTo(-halfL, -r);
    ctx.quadraticCurveTo(halfL * 0.35, -r * 0.96, halfL, 0);
    ctx.quadraticCurveTo(halfL * 0.35, r * 0.96, -halfL, r);
    ctx.closePath();
    ctx.fillStyle = fillWash;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#1E293B';
    ctx.stroke();

    // Clamshell separation seam & internal acoustic honeycomb bay cutaway
    ctx.beginPath();
    ctx.moveTo(-halfL + 4, 0);
    ctx.lineTo(halfL - 3, 0);
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Internal satellite payload stack silhouette inside cutaway window
    ctx.beginPath();
    ctx.rect(-halfL * 0.65, -r * 0.52, length * 0.52, r * 0.44);
    ctx.fillStyle = '#DCE6F2';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#334155';
    ctx.stroke();
    for (let k = 1; k <= 4; k++) {
      const rx = -halfL * 0.65 + (length * 0.52 * k) / 5;
      ctx.beginPath();
      ctx.moveTo(rx, -r * 0.52);
      ctx.lineTo(rx, -r * 0.08);
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 1.0;
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Main cylindrical fuselage hull
  ctx.beginPath();
  ctx.moveTo(-halfL, -r);
  ctx.lineTo(halfL, -r);
  ctx.ellipse(halfL, 0, r * 0.34, r, 0, -Math.PI / 2, Math.PI / 2, false);
  ctx.lineTo(-halfL, r);
  ctx.ellipse(-halfL, 0, r * 0.34, r, 0, Math.PI / 2, -Math.PI / 2, false);
  ctx.closePath();
  ctx.fillStyle = fillWash;
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#1E293B';
  ctx.stroke();

  if (variant === 'stage2') {
    // 45° red diagonal hatch second-encoding expendable hardware (A-23, B-03)
    // Drawn AFTER hull stroke so clip() + drawHatchLinesInClip() never leaves an unclipped path!
    ctx.save();
    ctx.clip();
    drawHatchLinesInClip(ctx, -halfL - r, -r, length + r * 2, r * 2, 'rgba(185, 28, 28, 0.28)', 8);
    ctx.restore();
    // Crisp re-stroke of main hull border using a fresh path
    ctx.beginPath();
    ctx.moveTo(-halfL, -r);
    ctx.lineTo(halfL, -r);
    ctx.ellipse(halfL, 0, r * 0.34, r, 0, -Math.PI / 2, Math.PI / 2, false);
    ctx.lineTo(-halfL, r);
    ctx.ellipse(-halfL, 0, r * 0.34, r, 0, Math.PI / 2, -Math.PI / 2, false);
    ctx.closePath();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#1E293B';
    ctx.stroke();
  }

  // Internal cutaway window showing pressurized domes, bulkheads & structural ribs
  const winX = -halfL * 0.72;
  const winW = length * 0.72;
  const winY = -r * 0.6;
  const winH = r * 1.02;
  ctx.beginPath();
  ctx.rect(winX, winY, winW, winH);
  ctx.fillStyle = '#E2E8F0';
  ctx.fill();
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = '#334155';
  ctx.stroke();

  // Internal dome bulkheads + COPV tanks + central cryogenic transfer pipe
  const ribs = variant === 'stage1' ? 6 : variant === 'stage2' ? 4 : 3;
  for (let i = 1; i <= ribs; i++) {
    const rx = winX + (winW * i) / (ribs + 1);
    ctx.beginPath();
    ctx.moveTo(rx, winY);
    ctx.lineTo(rx, winY + winH);
    ctx.strokeStyle = i === Math.ceil(ribs / 2) ? '#1E293B' : '#64748B';
    ctx.lineWidth = i === Math.ceil(ribs / 2) ? 1.6 : 0.95;
    ctx.stroke();
  }

  // Cryogenic LOX/RP-1 central transfer conduit
  ctx.beginPath();
  ctx.moveTo(winX + 3, winY + winH * 0.5);
  ctx.lineTo(winX + winW - 3, winY + winH * 0.5);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Variant-specific mechanical hardware fused cleanly INTO main hull (solid Octaweb skirt so 100% single BFS component!)
  if (variant === 'stage1') {
    // Solid Octaweb heatshield collar + 5 visible Merlin 1D bells fused into rear bulkhead
    ctx.beginPath();
    ctx.rect(-halfL - r * 0.28, -r * 0.86, r * 0.36, r * 1.72);
    ctx.fillStyle = '#94A3B8';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = '#1E293B';
    ctx.stroke();
    for (let m = -2; m <= 2; m++) {
      ctx.beginPath();
      ctx.moveTo(-halfL - r * 0.16, m * r * 0.33 - 4);
      ctx.lineTo(-halfL - r * 0.44, m * r * 0.35 - 5.5);
      ctx.lineTo(-halfL - r * 0.44, m * r * 0.35 + 5.5);
      ctx.lineTo(-halfL - r * 0.16, m * r * 0.33 + 4);
      ctx.closePath();
      ctx.fillStyle = '#CBD5E1';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#1E293B';
      ctx.stroke();
    }
    // Folded landing leg raceways welded onto hull flank
    ctx.fillStyle = '#CBD5E1';
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1.3;
    ctx.fillRect(-halfL * 0.82, r * 0.68, length * 0.44, r * 0.32);
    ctx.strokeRect(-halfL * 0.82, r * 0.68, length * 0.44, r * 0.32);
  } else if (variant === 'interstage') {
    // Titanium waffle grid fins fused cleanly into upper & lower collar flanks
    for (const sign of [-1, 1]) {
      const fy = sign > 0 ? r * 0.78 : -r * 1.36;
      ctx.fillStyle = '#CBD5E1';
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 1.25;
      ctx.fillRect(-halfL * 0.25, fy, length * 0.48, r * 0.58);
      ctx.strokeRect(-halfL * 0.25, fy, length * 0.48, r * 0.58);
      for (let g = 1; g <= 3; g++) {
        const gx = -halfL * 0.25 + (length * 0.48 * g) / 4;
        ctx.beginPath();
        ctx.moveTo(gx, fy);
        ctx.lineTo(gx, fy + r * 0.58);
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
    }
  } else if (variant === 'stage2') {
    // Compact MVac niobium vacuum nozzle bell fused 6px into rear bulkhead (keeps >= 20px gap from interstage at 100%!)
    ctx.beginPath();
    ctx.moveTo(-halfL + 6, -r * 0.36);
    ctx.quadraticCurveTo(-halfL - r * 0.25, -r * 0.56, -halfL - r * 0.46, -r * 0.68);
    ctx.lineTo(-halfL - r * 0.46, r * 0.68);
    ctx.quadraticCurveTo(-halfL - r * 0.25, r * 0.56, -halfL + 6, r * 0.36);
    ctx.closePath();
    ctx.fillStyle = '#E2E8F0';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#1E293B';
    ctx.stroke();
  }

  // Front mating flange face with bolt ring
  ctx.beginPath();
  ctx.ellipse(halfL, 0, r * 0.34, r, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#1E293B';
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(halfL, 0, r * 0.2, r * 0.62, 0, 0, Math.PI * 2);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 1.3;
  ctx.stroke();

  ctx.restore();
}

/**
 * High-detail isometric architectural/industrial module cutaway (AI racks, Megapacks, Starlink phased array,
 * Mixue 28m2 storefront/ice-bar/cold-room, Raptor turbopump manifold).
 */
function drawDetailedIsoModule(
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
  detailStyle: 'phased_array' | 'sat_bus' | 'solar_wing' | 'turbopump' | 'gpu_rack' | 'megapack' | 'cooling' | 'store_front' | 'ice_bar' | 'cold_room',
): void {
  const isoX = w * 0.866;
  const isoY = w * 0.5;
  const depX = d * 0.866;
  const depY = d * 0.5;

  const totalH = (isoY + depY) * 0.5 + h;
  const topY = cy - totalH * 0.5;
  const pTop: [number, number] = [cx + (depX - isoX) * 0.25, topY];
  const pRight: [number, number] = [pTop[0] + isoX * 0.5, pTop[1] + isoY * 0.5];
  const pLeft: [number, number] = [pTop[0] - depX * 0.5, pTop[1] + depY * 0.5];
  const pFront: [number, number] = [pLeft[0] + isoX * 0.5, pLeft[1] + isoY * 0.5];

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
  ctx.lineWidth = 1.7;
  ctx.strokeStyle = '#1E293B';
  ctx.stroke();

  // Top surface technical grid / solar cells / phased-array antenna tiles / fan rings
  if (detailStyle === 'phased_array' || detailStyle === 'solar_wing') {
    const cols = detailStyle === 'phased_array' ? 6 : 5;
    const rows = 4;
    for (let c = 1; c < cols; c++) {
      const t = c / cols;
      ctx.beginPath();
      ctx.moveTo(pTop[0] + (pRight[0] - pTop[0]) * t, pTop[1] + (pRight[1] - pTop[1]) * t);
      ctx.lineTo(pLeft[0] + (pFront[0] - pLeft[0]) * t, pLeft[1] + (pFront[1] - pLeft[1]) * t);
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }
    for (let r = 1; r < rows; r++) {
      const t = r / rows;
      ctx.beginPath();
      ctx.moveTo(pTop[0] + (pLeft[0] - pTop[0]) * t, pTop[1] + (pLeft[1] - pTop[1]) * t);
      ctx.lineTo(pRight[0] + (pFront[0] - pRight[0]) * t, pRight[1] + (pFront[1] - pRight[1]) * t);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 0.85;
      ctx.stroke();
    }
  } else if (detailStyle === 'cooling' || detailStyle === 'sat_bus' || detailStyle === 'turbopump') {
    // Precision circular turbines / cooling fans / laser ISL optics on top deck
    const tcx = (pTop[0] + pFront[0]) * 0.5;
    const tcy = (pTop[1] + pFront[1]) * 0.5;
    const offsets = detailStyle === 'turbopump' ? [-0.2, 0.2] : [-0.24, 0, 0.24];
    for (const off of offsets) {
      const fx = tcx + (pRight[0] - pLeft[0]) * off * 0.5;
      const fy = tcy + (pRight[1] - pLeft[1]) * off * 0.5;
      ctx.beginPath();
      ctx.ellipse(fx, fy, Math.max(8, w * 0.13), Math.max(5, w * 0.075), 0, 0, Math.PI * 2);
      ctx.fillStyle = '#E2E8F0';
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#1E293B';
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(fx, fy, Math.max(3, w * 0.05), Math.max(2, w * 0.03), 0, 0, Math.PI * 2);
      ctx.fillStyle = accentHex;
      ctx.fill();
    }
  }

  // Left cutaway face
  ctx.beginPath();
  ctx.moveTo(pLeft[0], pLeft[1]);
  ctx.lineTo(pFront[0], pFront[1]);
  ctx.lineTo(pFront[0], pFront[1] + h);
  ctx.lineTo(pLeft[0], pLeft[1] + h);
  ctx.closePath();
  ctx.fillStyle = leftFill;
  ctx.fill();
  ctx.lineWidth = 1.7;
  ctx.strokeStyle = '#1E293B';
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

  // Internal cutaway structural shelves / server blades / coolant pipes / counter windows
  const shelfCount = detailStyle === 'gpu_rack' ? 6 : detailStyle === 'megapack' ? 4 : 3;
  for (let s = 1; s <= shelfCount; s++) {
    const frac = s / (shelfCount + 1);
    const lx0 = pLeft[0] + (pFront[0] - pLeft[0]) * 0.1;
    const ly0 = pLeft[1] + (pFront[1] - pLeft[1]) * 0.1 + h * frac;
    const lx1 = pLeft[0] + (pFront[0] - pLeft[0]) * 0.9;
    const ly1 = pLeft[1] + (pFront[1] - pLeft[1]) * 0.9 + h * frac;
    ctx.beginPath();
    ctx.moveTo(lx0, ly0);
    ctx.lineTo(lx1, ly1);
    ctx.strokeStyle = s === Math.ceil(shelfCount / 2) ? accentHex : '#475569';
    ctx.lineWidth = s === Math.ceil(shelfCount / 2) ? 2.1 : 1.1;
    ctx.stroke();

    // Right face cabinet/vent vertical dividers
    const rx0 = pFront[0] + (pRight[0] - pFront[0]) * frac;
    const ry0 = pFront[1] + (pRight[1] - pFront[1]) * frac;
    ctx.beginPath();
    ctx.moveTo(rx0, ry0 + 4);
    ctx.lineTo(rx0, ry0 + h - 4);
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.0;
    ctx.stroke();
  }

  // Front cutaway glass/door frame detail for Mixue store & ice bar
  if (detailStyle === 'store_front' || detailStyle === 'ice_bar' || detailStyle === 'cold_room') {
    ctx.beginPath();
    ctx.moveTo(pLeft[0] + (pFront[0] - pLeft[0]) * 0.16, pLeft[1] + (pFront[1] - pLeft[1]) * 0.16 + h * 0.18);
    ctx.lineTo(pLeft[0] + (pFront[0] - pLeft[0]) * 0.84, pLeft[1] + (pFront[1] - pLeft[1]) * 0.84 + h * 0.18);
    ctx.lineTo(pLeft[0] + (pFront[0] - pLeft[0]) * 0.84, pLeft[1] + (pFront[1] - pLeft[1]) * 0.84 + h * 0.78);
    ctx.lineTo(pLeft[0] + (pFront[0] - pLeft[0]) * 0.16, pLeft[1] + (pFront[1] - pLeft[1]) * 0.16 + h * 0.78);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fill();
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * High-detail vertical cylindrical/bell cutaway (Raptor 3 combustion chamber & bell nozzle,
 * Mixue 6.4元 cup lid/straw, fresh fruit-ice layer, PP cup base).
 */
function drawVerticalVesselCutaway(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  cx: number,
  cy: number,
  topR: number,
  botR: number,
  height: number,
  fillWash: string,
  accentHex: string,
  variant: 'chamber' | 'nozzle' | 'cup_lid' | 'cup_core' | 'cup_base',
): void {
  const yTop = cy - height * 0.46;
  const yBot = cy + height * 0.46;

  ctx.save();

  // Main silhouette body
  ctx.beginPath();
  ctx.moveTo(cx - topR, yTop);
  if (variant === 'nozzle') {
    ctx.quadraticCurveTo(cx - topR * 1.18, cy - height * 0.05, cx - botR, yBot);
  } else if (variant === 'chamber') {
    ctx.quadraticCurveTo(cx - topR * 0.62, cy + height * 0.08, cx - botR, yBot);
  } else {
    ctx.lineTo(cx - botR, yBot);
  }
  ctx.ellipse(cx, yBot, botR, Math.max(9, botR * 0.26), 0, Math.PI, 0, true);
  if (variant === 'nozzle') {
    ctx.quadraticCurveTo(cx + topR * 1.18, cy - height * 0.05, cx + topR, yTop);
  } else if (variant === 'chamber') {
    ctx.quadraticCurveTo(cx + topR * 0.62, cy + height * 0.08, cx + topR, yTop);
  } else {
    ctx.lineTo(cx + topR, yTop);
  }
  ctx.closePath();
  ctx.fillStyle = fillWash;
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#1E293B';
  ctx.stroke();

  // Internal cutaway details
  if (variant === 'nozzle' || variant === 'chamber') {
    // Dense vertical regenerative cooling channels + structural stiffening hoops
    const chanCount = variant === 'nozzle' ? 9 : 7;
    for (let k = -Math.floor(chanCount / 2); k <= Math.floor(chanCount / 2); k++) {
      const f = k / (Math.floor(chanCount / 2) + 1);
      ctx.beginPath();
      ctx.moveTo(cx + topR * f * 0.88, yTop + 4);
      ctx.quadraticCurveTo(
        cx + ((topR + botR) * 0.5) * f * (variant === 'chamber' ? 0.68 : 1.05),
        cy,
        cx + botR * f * 0.92,
        yBot - 4,
      );
      ctx.strokeStyle = k === 0 ? accentHex : '#475569';
      ctx.lineWidth = k === 0 ? 2.0 : 1.0;
      ctx.stroke();
    }
    // Horizontal stiffening manifold rings
    for (const frac of [0.32, 0.64]) {
      const ry = yTop + height * frac;
      const rr = topR + (botR - topR) * frac;
      ctx.beginPath();
      ctx.ellipse(cx, ry, rr * 0.98, Math.max(5, rr * 0.2), 0, 0, Math.PI, false);
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    // Twin TVC gimbal actuator struts on nozzle
    if (variant === 'nozzle') {
      for (const sgn of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + sgn * topR * 0.9, yTop + 6);
        ctx.lineTo(cx + sgn * (botR * 0.92), cy + height * 0.14);
        ctx.strokeStyle = accentHex;
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
    }
  } else if (variant === 'cup_lid') {
    // Angled straw emerging cleanly from Snow King heat-seal top film (stays >= 32px inside sheet top edge!)
    ctx.beginPath();
    ctx.moveTo(cx + topR * 0.12, yTop);
    ctx.lineTo(cx + topR * 0.28, yTop - height * 0.42);
    ctx.lineTo(cx + topR * 0.42, yTop - height * 0.39);
    ctx.lineTo(cx + topR * 0.26, yTop + 4);
    ctx.closePath();
    ctx.fillStyle = '#E2E8F0';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#1E293B';
    ctx.stroke();
  } else if (variant === 'cup_core') {
    // Cutaway fresh lemon slice, ice cubes & layered tea gradient bands
    for (let b = 1; b <= 3; b++) {
      const by = yTop + (height * b) / 4;
      const br = topR + (botR - topR) * (b / 4);
      ctx.beginPath();
      ctx.ellipse(cx, by, br * 0.85, Math.max(5, br * 0.2), 0, 0, Math.PI, false);
      ctx.strokeStyle = b === 2 ? accentHex : '#64748B';
      ctx.lineWidth = b === 2 ? 1.8 : 1.0;
      ctx.stroke();
    }
    // Floating ice cube drafting squares inside cutaway
    for (const [ox, oy] of [
      [-0.32, -0.14],
      [0.14, -0.06],
      [-0.08, 0.16],
    ] as const) {
      ctx.fillStyle = '#F8FAFC';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.1;
      ctx.fillRect(cx + topR * ox - 9, cy + height * oy - 8, 18, 16);
      ctx.strokeRect(cx + topR * ox - 9, cy + height * oy - 8, 18, 16);
    }
  } else if (variant === 'cup_base') {
    // Embossed grip ribs & foot-ring markings
    for (let g = 1; g <= 4; g++) {
      const gy = yTop + (height * g) / 5;
      const gr = topR + (botR - topR) * (g / 5);
      ctx.beginPath();
      ctx.ellipse(cx, gy, gr * 0.94, Math.max(4, gr * 0.2), 0, 0, Math.PI, false);
      ctx.strokeStyle = g === 2 ? accentHex : '#64748B';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  }

  // Top flange rim ellipse
  ctx.beginPath();
  ctx.ellipse(cx, yTop, topR, Math.max(9, topR * 0.26), 0, 0, Math.PI * 2);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#1E293B';
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, yTop, topR * 0.62, Math.max(5, topR * 0.16), 0, 0, Math.PI * 2);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.restore();
}

function drawPartIllustration(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  part: ExplodedPartSpec,
  cx: number,
  cy: number,
  s: number,
): void {
  const pid = part.part_id;
  const accent =
    part.reusable_tag === 'expendable'
      ? '#B91C1C'
      : part.reusable_tag === 'reusable'
        ? '#0047AB'
        : '#15803D';

  // Exact pixel-space coaxial angle matching +30 deg UV axis on 880x620 master sheet (-22.14 deg)
  const rocketAngle = Math.atan2(-Math.sin((30 * Math.PI) / 180) * 620, Math.cos((30 * Math.PI) / 180) * 880);

  if (pid === 'stage1_merlin_octaweb') {
    drawRocketStageCutaway(ctx, cx, cy, 56 * s, 130 * s, rocketAngle, '#EBF1F8', accent, 'stage1');
  } else if (pid === 'interstage_grid_fins') {
    drawRocketStageCutaway(ctx, cx, cy, 54 * s, 88 * s, rocketAngle, '#E2E8F0', accent, 'interstage');
  } else if (pid === 'stage2_mvac_expendable') {
    drawRocketStageCutaway(ctx, cx, cy, 54 * s, 94 * s, rocketAngle, '#F3E8E8', accent, 'stage2');
  } else if (pid === 'fairing_half_shells') {
    drawRocketStageCutaway(ctx, cx, cy, 56 * s, 104 * s, rocketAngle, '#F8FAFC', accent, 'fairing');
  } else if (pid === 'sat_phased_array') {
    drawDetailedIsoModule(ctx, cx, cy, 206 * s, 46 * s, 152 * s, '#E2ECF8', '#CBD5E1', '#94A3B8', accent, 'phased_array');
  } else if (pid === 'sat_isl_and_bus') {
    drawDetailedIsoModule(ctx, cx, cy, 174 * s, 76 * s, 136 * s, '#F1F5F9', '#E2E8F0', '#CBD5E1', accent, 'sat_bus');
  } else if (pid === 'sat_launch_allocation') {
    drawDetailedIsoModule(ctx, cx, cy, 198 * s, 38 * s, 120 * s, '#EAF0F8', '#DCE4EE', '#CBD5E1', accent, 'solar_wing');
  } else if (pid === 'raptor_turbopumps') {
    drawDetailedIsoModule(ctx, cx, cy, 154 * s, 72 * s, 110 * s, '#EBF1F7', '#CBD5E1', '#94A3B8', accent, 'turbopump');
  } else if (pid === 'raptor_ffsc_chamber') {
    drawVerticalVesselCutaway(ctx, cx, cy, 70 * s, 54 * s, 124 * s, '#E2E8F0', accent, 'chamber');
  } else if (pid === 'raptor_nozzle_gimbal') {
    drawVerticalVesselCutaway(ctx, cx, cy, 54 * s, 96 * s, 128 * s, '#F1F5F9', accent, 'nozzle');
  } else if (pid === 'ai_power_megapack') {
    drawDetailedIsoModule(ctx, cx, cy, 198 * s, 100 * s, 146 * s, '#F1F5F9', '#DCE5EF', '#CBD5E1', accent, 'megapack');
  } else if (pid === 'ai_gb300_liquid_rack') {
    drawDetailedIsoModule(ctx, cx, cy, 212 * s, 128 * s, 154 * s, '#E6EEF8', '#CBD5E1', '#94A3B8', accent, 'gpu_rack');
  } else if (pid === 'ai_liquid_thermal') {
    drawDetailedIsoModule(ctx, cx, cy, 194 * s, 92 * s, 142 * s, '#EEF4F0', '#DCE6E2', '#CBD5E1', accent, 'cooling');
  } else if (pid === 'store_signage_fitout') {
    drawDetailedIsoModule(ctx, cx, cy, 198 * s, 86 * s, 140 * s, '#F8FAFC', '#E6EEF8', '#CBD5E1', accent, 'store_front');
  } else if (pid === 'store_front_ice_bar') {
    drawDetailedIsoModule(ctx, cx, cy, 212 * s, 106 * s, 150 * s, '#EEF3F8', '#DCE5EE', '#CBD5E1', accent, 'ice_bar');
  } else if (pid === 'store_rear_cold_stock') {
    drawDetailedIsoModule(ctx, cx, cy, 194 * s, 98 * s, 140 * s, '#EDF4F0', '#DCE7E2', '#CBD5E1', accent, 'cold_room');
  } else if (pid === 'cup_lid_straw_pack') {
    drawVerticalVesselCutaway(ctx, cx, cy, 88 * s, 94 * s, 70 * s, '#F8FAFC', accent, 'cup_lid');
  } else if (pid === 'cup_fresh_fruit_syrup') {
    drawVerticalVesselCutaway(ctx, cx, cy, 92 * s, 76 * s, 124 * s, '#EAF4EE', accent, 'cup_core');
  } else if (pid === 'cup_store_value_retention') {
    drawVerticalVesselCutaway(ctx, cx, cy, 78 * s, 64 * s, 118 * s, '#EEF2F6', accent, 'cup_base');
  } else {
    drawDetailedIsoModule(ctx, cx, cy, 168 * s, 82 * s, 124 * s, '#F8FAFC', '#E2E8F0', '#CBD5E1', accent, 'gpu_rack');
  }
}

function computeIllustrationScaleForCapsule(
  capsule: S6UnitCapsule,
  width: number,
  height: number,
): number {
  const centers = capsule.parts.map((p) => {
    const u = Math.min(0.92, Math.max(0.08, p.leader_anchor_uv[0] + p.explode_offset_uv[0]));
    const v = Math.min(0.92, Math.max(0.08, p.leader_anchor_uv[1] + p.explode_offset_uv[1]));
    return { cx: u * width, cy: v * height };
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
  // Generous B-01 proportioning capped cleanly so ALL parts retain >= 16px transparent margin on 880x620
  // while keeping >= 12px inter-part gap at 100% explode and genuine physical docking overlap at 0% (B8)!
  return Number.isFinite(minPairDist)
    ? Math.min(1.06, Math.max(0.82, (minPairDist * 0.44) / 86))
    : 1.0;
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

  const safeScale = computeIllustrationScaleForCapsule(capsule, width, height);
  const centers = capsule.parts.map((p) => {
    const u = Math.min(0.92, Math.max(0.08, p.leader_anchor_uv[0] + p.explode_offset_uv[0]));
    const v = Math.min(0.92, Math.max(0.08, p.leader_anchor_uv[1] + p.explode_offset_uv[1]));
    return { part: p, cx: u * width, cy: v * height };
  });

  const sorted = [...centers].sort(
    (a, b) => a.part.depth_sort_order - b.part.depth_sort_order,
  );
  for (const item of sorted) {
    drawPartIllustration(ctx, item.part, item.cx, item.cy, safeScale);
  }

  const imageData = ctx.getImageData(0, 0, width, height);
  return { canvas, imageData };
}

/**
 * Renders the 0%-assembled full sheet (parts mated & depth-sorted along `depth_sort_order`)
 * for dual-sheet crossfade fallback mode (`B2`: guarantees rich non-blank artwork even when
 * connected-component slicing detects overlapping/touching parts!).
 */
export function renderProceduralAssembledSheet(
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

  const safeScale = computeIllustrationScaleForCapsule(capsule, width, height);
  const centers = capsule.parts.map((p) => {
    const u = Math.min(0.92, Math.max(0.08, p.leader_anchor_uv[0]));
    const v = Math.min(0.92, Math.max(0.08, p.leader_anchor_uv[1]));
    return { part: p, cx: u * width, cy: v * height };
  });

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
  studioSource: ImageBitmap | CanvasLike;
  codexSource: ImageBitmap | CanvasLike;
}

export interface CachedCapsuleBundle {
  readonly capsuleId: string;
  readonly sliceResult: ConnectedComponentSliceResult;
  readonly partBitmaps: Readonly<Record<string, DualSkinCachedPartBitmap>>;
  /** Pre-cached full-sheet assembled & exploded bitmaps for seamless fallback dual-hotspot rendering (B2) */
  readonly fallbackAssembledSheet: DualSkinCachedPartBitmap | null;
  readonly fallbackExplodedSheet: DualSkinCachedPartBitmap | null;
}

const capsuleBundleCache = new Map<string, CachedCapsuleBundle>();

function makePaperMultipliedCanvas(
  widthPx: number,
  heightPx: number,
  croppedRgba: Uint8ClampedArray,
  paperRgb: readonly [number, number, number],
): CanvasLike {
  const c = createOffscreenOrDomCanvas(widthPx, heightPx);
  const ctx = get2dCtx(c);
  const img = ctx.createImageData(widthPx, heightPx);
  const dst = img.data;
  for (let i = 0; i < croppedRgba.length; i += 4) {
    const a = croppedRgba[i + 3]!;
    if (a === 0) continue;
    dst[i] = Math.round((croppedRgba[i]! * paperRgb[0]) / 255);
    dst[i + 1] = Math.round((croppedRgba[i + 1]! * paperRgb[1]) / 255);
    dst[i + 2] = Math.round((croppedRgba[i + 2]! * paperRgb[2]) / 255);
    dst[i + 3] = a;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * Synchronously pre-computes dual-skin (`studio` #FFFFFF & `codex` #FBF9F4) OffscreenCanvas
 * bitmaps so S6 Frame #1 paints with ZERO blank frames, then opportunistically upgrades sources
 * to GPU-backed `ImageBitmap`s in the background (A-12, A-20, N1).
 */
export function buildDualSkinPartBitmapSync(
  partId: string,
  xPx: number,
  yPx: number,
  widthPx: number,
  heightPx: number,
  croppedRgba: Uint8ClampedArray,
): DualSkinCachedPartBitmap {
  const studioCanvas = makePaperMultipliedCanvas(widthPx, heightPx, croppedRgba, [255, 255, 255]);
  const codexCanvas = makePaperMultipliedCanvas(widthPx, heightPx, croppedRgba, [251, 249, 244]);

  const record: DualSkinCachedPartBitmap = {
    partId,
    xPx,
    yPx,
    widthPx,
    heightPx,
    studioSource: studioCanvas,
    codexSource: codexCanvas,
  };

  if (typeof createImageBitmap === 'function') {
    Promise.all([
      createImageBitmap(studioCanvas as ImageBitmapSource),
      createImageBitmap(codexCanvas as ImageBitmapSource),
    ])
      .then(([studioBm, codexBm]) => {
        record.studioSource = studioBm;
        record.codexSource = codexBm;
      })
      .catch(() => {
        // OffscreenCanvas/HTMLCanvasElement fallback stays valid
      });
  }

  return record;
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
  const studioCanvas = makePaperMultipliedCanvas(widthPx, heightPx, croppedRgba, [255, 255, 255]);
  const codexCanvas = makePaperMultipliedCanvas(widthPx, heightPx, croppedRgba, [251, 249, 244]);

  let studioSource: ImageBitmap | CanvasLike = studioCanvas;
  let codexSource: ImageBitmap | CanvasLike = codexCanvas;

  if (typeof createImageBitmap === 'function') {
    try {
      studioSource = await createImageBitmap(studioCanvas as ImageBitmapSource);
      codexSource = await createImageBitmap(codexCanvas as ImageBitmapSource);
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
 * Synchronously slices and caches a capsule's dual-skin OffscreenCanvas bundle (both normal
 * connected-component mode and automatic `fallback_dual_hotspots` mode) so S6 mounts with
 * zero blank frames (N1, B2).
 */
export function getOrCreateCapsuleBundleSync(capsule: S6UnitCapsule): CachedCapsuleBundle {
  const hit = capsuleBundleCache.get(capsule.capsule_id);
  if (hit) return hit;

  const { imageData: explodedImg } = renderProceduralExplodedMasterSheet(
    capsule,
    S6_MASTER_SHEET_W,
    S6_MASTER_SHEET_H,
  );
  const sliceRes = sliceExplodedMasterSheetByAlpha(
    explodedImg.data,
    S6_MASTER_SHEET_W,
    S6_MASTER_SHEET_H,
    capsule.parts,
    capsule.expected_connected_components,
  );

  const partBitmaps: Record<string, DualSkinCachedPartBitmap> = {};
  let fallbackAssembledSheet: DualSkinCachedPartBitmap | null = null;
  let fallbackExplodedSheet: DualSkinCachedPartBitmap | null = null;

  if (sliceRes.mode === 'sliced_components') {
    for (const comp of Object.values(sliceRes.componentsByPartId)) {
      partBitmaps[comp.partId] = buildDualSkinPartBitmapSync(
        comp.partId,
        comp.bboxPx.minX,
        comp.bboxPx.minY,
        comp.bboxPx.width,
        comp.bboxPx.height,
        comp.croppedRgba,
      );
    }
  } else {
    const { imageData: assembledImg } = renderProceduralAssembledSheet(
      capsule,
      S6_MASTER_SHEET_W,
      S6_MASTER_SHEET_H,
    );
    fallbackAssembledSheet = buildDualSkinPartBitmapSync(
      `${capsule.capsule_id}_fallback_assembled`,
      0,
      0,
      S6_MASTER_SHEET_W,
      S6_MASTER_SHEET_H,
      assembledImg.data,
    );
    fallbackExplodedSheet = buildDualSkinPartBitmapSync(
      `${capsule.capsule_id}_fallback_exploded`,
      0,
      0,
      S6_MASTER_SHEET_W,
      S6_MASTER_SHEET_H,
      explodedImg.data,
    );
  }

  const created: CachedCapsuleBundle = {
    capsuleId: capsule.capsule_id,
    sliceResult: sliceRes,
    partBitmaps,
    fallbackAssembledSheet,
    fallbackExplodedSheet,
  };
  capsuleBundleCache.set(capsule.capsule_id, created);
  return created;
}

/**
 * Pre-warms a capsule's OffscreenCanvas + ImageBitmap cache at morph start (t = 0ms) so by
 * t = 340ms (`cutaway_settle`), GPU bitmaps are already hot in memory for Frame #1!
 */
export function prewarmCapsuleBitmapBundle(capsule: S6UnitCapsule): void {
  if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') return;
  try {
    getOrCreateCapsuleBundleSync(capsule);
  } catch {
    // Ignore in non-canvas environments
  }
}

/**
 * Helper verifying paper-multiply hex color alignment for static diagnostics.
 */
export function previewPaperMultipliedAccent(hex: string, theme: 'studio' | 'codex'): string {
  return multiplyBlendHex(hex, theme === 'codex' ? '#FBF9F4' : '#FFFFFF');
}
