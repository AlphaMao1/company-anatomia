import { ExplodedPartSpec, S6UnitCapsule } from '../../src/schema/scene.js';
import { S6_MASTER_SHEET_H, S6_MASTER_SHEET_W } from '../../src/stage2/s5Anchors.js';
import { multiplyBlendHex } from '../lib/colorTokens.js';
import {
  ConnectedComponentSliceResult,
  sliceExplodedMasterSheetByAlpha,
} from './connectedComponents.js';

/**
 * Museum-grade Bartosz Ciechanowski + FT Visual Journalism Isometric Technical Cutaway Master Sheet
 * Generator & OffscreenCanvas Dual-Skin Pre-Cacher (A-12, A-20, B-01, B-02, GFX-04):
 * - Eliminates generic 3-box `drawDetailedIsoModule` reuse across Starlink, 1GW AI DC, and Mixue Store;
 * - Renders 6 bespoke, high-fill-ratio engineering cutaway assemblies unified with S1-S5 orthographic
 *   ink weights & semantic studio/codex palettes;
 * - Analytically bounded along each capsule's explode normal so 100%-exploded sheets maintain >= 20px
 *   inter-part alpha gutters (`detectedComponentCount === expected_connected_components` on ALL 6 capsules!)
 *   and >= 24px 4-edge transparent paper margins while mating seamlessly with zero occlusion holes at 0%..100%.
 */

export type CanvasLike = OffscreenCanvas | HTMLCanvasElement;
type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const INK_OUTER = '#1E293B';
const INK_MID = '#334155';
const COBALT = '#0047AB';
const COBALT_MID = '#2563EB';
const COBALT_LIGHT = '#BFDBFE';
const COBALT_WASH = '#DBEAFE';
const EMERALD = '#15803D';
const EMERALD_LIGHT = '#BBF7D0';
const EMERALD_WASH = '#DCFCE7';
const CRIMSON = '#B91C1C';
const CRIMSON_LIGHT = '#FECACA';
const CRIMSON_WASH = '#FEE2E2';
const AMBER = '#D97706';
const AMBER_LIGHT = '#FDE68A';
const AMBER_WASH = '#FEF3C7';

export function createOffscreenOrDomCanvas(width: number, height: number): CanvasLike {
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(width, height);
  }
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

function get2dCtx(canvas: CanvasLike): Ctx2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('2D canvas context unavailable');
  }
  return ctx as Ctx2D;
}

function drawHatchLinesInClip(
  ctx: Ctx2D,
  x: number,
  y: number,
  w: number,
  h: number,
  strokeStyle: string,
  spacing: number = 8,
  lineWidth: number = 1.15,
): void {
  ctx.save();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  for (let d = -h; d < w + h; d += spacing) {
    ctx.moveTo(x + d, y);
    ctx.lineTo(x + d - h, y + h);
  }
  ctx.stroke();
  ctx.restore();
}

function makeCylinderGradient(
  ctx: Ctx2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  stops: ReadonlyArray<readonly [number, string]>,
): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [offset, color] of stops) {
    g.addColorStop(offset, color);
  }
  return g;
}

function isoProject(
  cx: number,
  cy: number,
  ix: number,
  iy: number,
  iz: number,
): [number, number] {
  const px = cx + (ix - iy) * 0.866;
  const py = cy + (ix + iy) * 0.5 - iz;
  return [px, py];
}

function drawIsoPrism(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  topFill: string | CanvasGradient,
  leftFill: string | CanvasGradient,
  rightFill: string | CanvasGradient,
  strokeHex: string = INK_OUTER,
  strokeWidth: number = 1.7,
): void {
  const t00 = isoProject(cx, cy, x0, y0, z1);
  const t10 = isoProject(cx, cy, x1, y0, z1);
  const t11 = isoProject(cx, cy, x1, y1, z1);
  const t01 = isoProject(cx, cy, x0, y1, z1);

  const b10 = isoProject(cx, cy, x1, y0, z0);
  const b11 = isoProject(cx, cy, x1, y1, z0);
  const b01 = isoProject(cx, cy, x0, y1, z0);

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Left visible face (x0..x1 at y = y1)
  ctx.beginPath();
  ctx.moveTo(t01[0], t01[1]);
  ctx.lineTo(t11[0], t11[1]);
  ctx.lineTo(b11[0], b11[1]);
  ctx.lineTo(b01[0], b01[1]);
  ctx.closePath();
  ctx.fillStyle = leftFill;
  ctx.fill();
  ctx.lineWidth = strokeWidth;
  ctx.strokeStyle = strokeHex;
  ctx.stroke();

  // Right visible face (y0..y1 at x = x1)
  ctx.beginPath();
  ctx.moveTo(t10[0], t10[1]);
  ctx.lineTo(t11[0], t11[1]);
  ctx.lineTo(b11[0], b11[1]);
  ctx.lineTo(b10[0], b10[1]);
  ctx.closePath();
  ctx.fillStyle = rightFill;
  ctx.fill();
  ctx.stroke();

  // Top face (z = z1)
  ctx.beginPath();
  ctx.moveTo(t00[0], t00[1]);
  ctx.lineTo(t10[0], t10[1]);
  ctx.lineTo(t11[0], t11[1]);
  ctx.lineTo(t01[0], t01[1]);
  ctx.closePath();
  ctx.fillStyle = topFill;
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawIsoQuad(
  ctx: Ctx2D,
  pts: readonly [[number, number], [number, number], [number, number], [number, number]],
  fill: string | CanvasGradient,
  stroke: string = INK_OUTER,
  lineWidth: number = 1.4,
): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  ctx.lineTo(pts[1][0], pts[1][1]);
  ctx.lineTo(pts[2][0], pts[2][1]);
  ctx.lineTo(pts[3][0], pts[3][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (lineWidth > 0) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

/* ============================================================================
 * CAPSULE 1: SpaceX Falcon 9 / Starship Launch Vehicle Cutaway (4 Parts, +30 deg)
 * Center spacings at 100% explode: 197.6px, 180.6px, 182.2px
 * End-cap ellipse rx = 25px -> axial extents strictly bounded so every gap >= 20px!
 * ============================================================================ */

function drawFalconRocketPart(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  angleRad: number,
  variant: 'stage1' | 'interstage' | 'stage2' | 'fairing',
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (variant === 'stage1') {
    // Axial max = xFront(60) + ellRx(25) = +85; rear nozzles reach -130 (all >= 40px inside sheet border!)
    const xRear = -84;
    const xFront = 60;
    const r = 86;
    const ellRx = 25;

    // 1. Folded/Canted Carbon-Fiber A-Frame Landing Legs (welded into aft fuselage -> 1 connected component)
    for (const sign of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(xRear + 6, sign * (r - 8));
      ctx.lineTo(xRear - 18, sign * (r + 36));
      ctx.lineTo(xRear + 52, sign * (r + 18));
      ctx.lineTo(xRear + 74, sign * (r - 6));
      ctx.closePath();
      ctx.fillStyle = sign < 0 ? '#475569' : '#334155';
      ctx.fill();
      ctx.lineWidth = 1.65;
      ctx.strokeStyle = INK_OUTER;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(xRear + 14, sign * (r + 19));
      ctx.lineTo(xRear + 58, sign * (r + 2));
      ctx.strokeStyle = COBALT_LIGHT;
      ctx.lineWidth = 2.0;
      ctx.stroke();
    }

    // 2. Octaweb Thrust Collar & 5 Parabolic Merlin 1D Regeneratively Cooled Nozzle Bells
    ctx.beginPath();
    ctx.rect(xRear - 18, -r * 0.88, 24, r * 1.76);
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.lineWidth = 1.7;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    for (let m = -2; m <= 2; m++) {
      const my = m * (r * 0.34);
      const bellLen = m === 0 ? 32 : 27;
      const throatR = m === 0 ? 10 : 8.5;
      const exitR = m === 0 ? 18 : 15;
      const bx0 = xRear - 14;
      const bx1 = bx0 - bellLen;
      const bellGrad = makeCylinderGradient(ctx, 0, my - exitR, 0, my + exitR, [
        [0, '#475569'],
        [0.35, '#E2E8F0'],
        [0.65, '#94A3B8'],
        [1, '#1E293B'],
      ]);
      ctx.beginPath();
      ctx.moveTo(bx0, my - throatR);
      ctx.quadraticCurveTo(bx0 - bellLen * 0.55, my - exitR * 0.94, bx1, my - exitR);
      ctx.lineTo(bx1, my + exitR);
      ctx.quadraticCurveTo(bx0 - bellLen * 0.55, my + exitR * 0.94, bx0, my + throatR);
      ctx.closePath();
      ctx.fillStyle = bellGrad;
      ctx.fill();
      ctx.lineWidth = 1.45;
      ctx.strokeStyle = INK_OUTER;
      ctx.stroke();
    }

    // 3. Main Al-Li Cylindrical Booster Fuselage
    const hullGrad = makeCylinderGradient(ctx, 0, -r, 0, r, [
      [0, '#93C5FD'],
      [0.24, '#EFF6FF'],
      [0.58, '#DBEAFE'],
      [0.86, '#60A5FA'],
      [1, '#1D4ED8'],
    ]);
    ctx.beginPath();
    ctx.moveTo(xRear, -r);
    ctx.lineTo(xFront, -r);
    ctx.ellipse(xFront, 0, ellRx, r, 0, -Math.PI / 2, Math.PI / 2, false);
    ctx.lineTo(xRear, r);
    ctx.ellipse(xRear, 0, ellRx, r, 0, Math.PI / 2, -Math.PI / 2, false);
    ctx.closePath();
    ctx.fillStyle = hullGrad;
    ctx.fill();
    ctx.lineWidth = 2.0;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    // 4. Cutaway Pressurized Cryogenic Tank Bay (LOX + RP-1/CH4 Domes, Baffles, COPVs & Downcomer)
    const cutX = -68;
    const cutW = 104;
    const cutY = -r * 0.68;
    const cutH = r * 1.36;
    ctx.beginPath();
    ctx.roundRect(cutX, cutY, cutW, cutH, 8);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.lineWidth = 1.65;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    ctx.beginPath();
    ctx.roundRect(cutX + 5, cutY + 7, 44, cutH - 14, 12);
    ctx.fillStyle = makeCylinderGradient(ctx, 0, cutY + 7, 0, cutY + cutH - 7, [
      [0, '#F59E0B'],
      [0.35, '#FEF3C7'],
      [0.75, '#FBBF24'],
      [1, '#B45309'],
    ]);
    ctx.fill();
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    ctx.beginPath();
    ctx.roundRect(cutX + 53, cutY + 7, 46, cutH - 14, 12);
    ctx.fillStyle = makeCylinderGradient(ctx, 0, cutY + 7, 0, cutY + cutH - 7, [
      [0, '#2563EB'],
      [0.35, '#DBEAFE'],
      [0.75, '#60A5FA'],
      [1, '#1E3A8A'],
    ]);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(cutX + 4, -5, cutW - 8, 10);
    ctx.strokeStyle = INK_OUTER;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(cutX + 4, -5, cutW - 8, 10);

    // Dorsal Avionics Spine Raceway
    ctx.fillStyle = COBALT;
    ctx.fillRect(xRear + 12, -r - 5, xFront - xRear - 24, 9);
    ctx.strokeStyle = INK_OUTER;
    ctx.lineWidth = 1.3;
    ctx.strokeRect(xRear + 12, -r - 5, xFront - xRear - 24, 9);

    // Front Machined Bolted Mating Flange
    ctx.beginPath();
    ctx.ellipse(xFront, 0, ellRx, r, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#EFF6FF';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(xFront, 0, ellRx * 0.68, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#1E3A8A';
    ctx.fill();
    ctx.strokeStyle = COBALT;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (variant === 'interstage') {
    // Axial min = xRear(-60) - ellRx(25) = -85 (gap to stage1 +85 is 197.6 - 170 = 27.6px!)
    // Axial max = xFront(50) + ellRx(25) = +75 (gap to stage2 -80 is 180.6 - 155 = 25.6px!)
    const xRear = -60;
    const xFront = 50;
    const r = 86;
    const ellRx = 25;

    // Upper & Lower Actuated Titanium Waffle Grid Fins
    for (const sign of [-1, 1]) {
      const fy = sign < 0 ? -r - 46 : r + 4;
      const fh = 42;
      const fx = -32;
      const fw = 58;
      ctx.fillStyle = '#CBD5E1';
      ctx.strokeStyle = INK_OUTER;
      ctx.lineWidth = 1.7;
      ctx.fillRect(fx, fy, fw, fh);
      ctx.strokeRect(fx, fy, fw, fh);

      for (let gx = 1; gx < 5; gx++) {
        const lx = fx + (fw * gx) / 5;
        ctx.beginPath();
        ctx.moveTo(lx, fy);
        ctx.lineTo(lx, fy + fh);
        ctx.strokeStyle = INK_MID;
        ctx.lineWidth = 1.05;
        ctx.stroke();
      }
      for (let gy = 1; gy < 3; gy++) {
        const ly = fy + (fh * gy) / 3;
        ctx.beginPath();
        ctx.moveTo(fx, ly);
        ctx.lineTo(fx + fw, ly);
        ctx.strokeStyle = INK_MID;
        ctx.lineWidth = 1.05;
        ctx.stroke();
      }
      ctx.fillStyle = COBALT;
      ctx.fillRect(-16, sign < 0 ? -r - 8 : r - 4, 26, 12);
      ctx.strokeStyle = INK_OUTER;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(-16, sign < 0 ? -r - 8 : r - 4, 26, 12);
    }

    const barrelGrad = makeCylinderGradient(ctx, 0, -r, 0, r, [
      [0, '#64748B'],
      [0.25, '#E2E8F0'],
      [0.6, '#CBD5E1'],
      [0.88, '#475569'],
      [1, '#1E293B'],
    ]);
    ctx.beginPath();
    ctx.moveTo(xRear, -r);
    ctx.lineTo(xFront, -r);
    ctx.ellipse(xFront, 0, ellRx, r, 0, -Math.PI / 2, Math.PI / 2, false);
    ctx.lineTo(xRear, r);
    ctx.ellipse(xRear, 0, ellRx, r, 0, Math.PI / 2, -Math.PI / 2, false);
    ctx.closePath();
    ctx.fillStyle = barrelGrad;
    ctx.fill();
    ctx.lineWidth = 1.95;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    // Cutaway Hollow Interstage Bay + Pneumatic Pusher
    ctx.beginPath();
    ctx.roundRect(-42, -r * 0.6, 68, r * 1.2, 6);
    ctx.fillStyle = '#1E293B';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    ctx.fillStyle = EMERALD_LIGHT;
    ctx.fillRect(-34, -7, 54, 14);
    ctx.strokeStyle = EMERALD;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(-34, -7, 54, 14);

    // Forward separation collar flange
    ctx.beginPath();
    ctx.ellipse(xFront, 0, ellRx, r, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#F1F5F9';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(xFront, 0, ellRx * 0.72, r * 0.74, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.strokeStyle = EMERALD;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (variant === 'stage2') {
    // Axial min = MVac bell exit (-66 - 14 = -80); Axial max = xFront(50) + ellRx(25) = +75
    // Gap to interstage (+75) = 180.6 - 155 = 25.6px; Gap to fairing (-80) = 182.2 - 155 = 27.2px!
    const xRear = -30;
    const xFront = 50;
    const r = 86;
    const ellRx = 25;

    // 1. Radiatively Cooled Niobium MVac Vacuum Bell Nozzle
    const bellGrad = makeCylinderGradient(ctx, 0, -r * 0.72, 0, r * 0.72, [
      [0, '#334155'],
      [0.32, '#94A3B8'],
      [0.62, '#64748B'],
      [1, '#0F172A'],
    ]);
    ctx.beginPath();
    ctx.moveTo(xRear + 8, -r * 0.28);
    ctx.quadraticCurveTo(xRear - 18, -r * 0.62, -66, -r * 0.72);
    ctx.ellipse(-66, 0, 14, r * 0.72, 0, -Math.PI / 2, Math.PI / 2, true);
    ctx.quadraticCurveTo(xRear - 18, r * 0.62, xRear + 8, r * 0.28);
    ctx.closePath();
    ctx.fillStyle = bellGrad;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    // 2. Expendable Stage-2 Hull with Crimson 45-deg Copperplate Hatch Second-Encoding (A-23, B-03)
    const s2Grad = makeCylinderGradient(ctx, 0, -r, 0, r, [
      [0, '#FCA5A5'],
      [0.28, '#FFF1F2'],
      [0.65, '#FFE4E6'],
      [0.9, '#F87171'],
      [1, '#991B1B'],
    ]);
    ctx.beginPath();
    ctx.moveTo(xRear, -r);
    ctx.lineTo(xFront, -r);
    ctx.ellipse(xFront, 0, ellRx, r, 0, -Math.PI / 2, Math.PI / 2, false);
    ctx.lineTo(xRear, r);
    ctx.ellipse(xRear, 0, ellRx, r, 0, Math.PI / 2, -Math.PI / 2, false);
    ctx.closePath();
    ctx.fillStyle = s2Grad;
    ctx.fill();

    ctx.save();
    ctx.clip();
    drawHatchLinesInClip(ctx, xRear - r, -r, xFront - xRear + r * 2, r * 2, 'rgba(185, 28, 28, 0.34)', 8, 1.3);
    ctx.restore();

    ctx.beginPath();
    ctx.moveTo(xRear, -r);
    ctx.lineTo(xFront, -r);
    ctx.ellipse(xFront, 0, ellRx, r, 0, -Math.PI / 2, Math.PI / 2, false);
    ctx.lineTo(xRear, r);
    ctx.ellipse(xRear, 0, ellRx, r, 0, Math.PI / 2, -Math.PI / 2, false);
    ctx.closePath();
    ctx.lineWidth = 1.95;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    // Cutaway Common-Dome Upper Propellant Bay
    ctx.beginPath();
    ctx.roundRect(-22, -r * 0.58, 52, r * 1.16, 8);
    ctx.fillStyle = '#1E293B';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    ctx.beginPath();
    ctx.roundRect(-17, -r * 0.5, 20, r * 1.0, 8);
    ctx.fillStyle = AMBER_LIGHT;
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.roundRect(6, -r * 0.5, 20, r * 1.0, 8);
    ctx.fillStyle = CRIMSON_LIGHT;
    ctx.fill();
    ctx.stroke();

    // Front Payload Adapter Ring
    ctx.beginPath();
    ctx.ellipse(xFront, 0, ellRx, r, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#FFF1F2';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(xFront, 0, ellRx * 0.6, r * 0.62, 0, 0, Math.PI * 2);
    ctx.fillStyle = CRIMSON;
    ctx.fill();
    ctx.restore();
    return;
  }

  // variant === 'fairing': Bulbous 5.2m Composite Clamshell Fairing + Internal Starlink V3 Stack
  // Axial min = xRear(-56) - 24 = -80 (gap to stage2 +75 is 27.2px!); nose tip +130
  const xRear = -56;
  const xBoat = -36;
  const xTip = 130;
  const rCore = 86;
  const rBulb = 106;

  const fairGrad = makeCylinderGradient(ctx, 0, -rBulb, 0, rBulb, [
    [0, '#93C5FD'],
    [0.22, '#FFFFFF'],
    [0.58, '#F1F5F9'],
    [0.86, '#94A3B8'],
    [1, '#334155'],
  ]);

  ctx.beginPath();
  ctx.moveTo(xRear, -rCore);
  ctx.lineTo(xBoat, -rBulb);
  ctx.lineTo(22, -rBulb);
  ctx.quadraticCurveTo(86, -rBulb * 0.94, xTip, 0);
  ctx.quadraticCurveTo(86, rBulb * 0.94, 22, rBulb);
  ctx.lineTo(xBoat, rBulb);
  ctx.lineTo(xRear, rCore);
  ctx.ellipse(xRear, 0, 24, rCore, 0, Math.PI / 2, -Math.PI / 2, false);
  ctx.closePath();
  ctx.fillStyle = fairGrad;
  ctx.fill();
  ctx.lineWidth = 2.0;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(xRear, 0, 24, rCore, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#CBD5E1';
  ctx.fill();
  ctx.lineWidth = 1.7;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  // Cutaway Clamshell Acoustic Bay revealing Flat-Packed Starlink V3 Satellite Stack
  ctx.beginPath();
  ctx.moveTo(-30, -rBulb * 0.72);
  ctx.lineTo(46, -rBulb * 0.72);
  ctx.quadraticCurveTo(84, -rBulb * 0.56, 100, 0);
  ctx.quadraticCurveTo(84, rBulb * 0.56, 46, rBulb * 0.72);
  ctx.lineTo(-30, rBulb * 0.72);
  ctx.closePath();
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.lineWidth = 1.65;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  for (let k = 0; k < 8; k++) {
    const sx = -18 + k * 12.5;
    const sh = rBulb * (1.04 - k * 0.055);
    ctx.fillStyle = k % 2 === 0 ? COBALT_LIGHT : '#E2E8F0';
    ctx.fillRect(sx, -sh * 0.5, 9, sh);
    ctx.strokeStyle = INK_OUTER;
    ctx.lineWidth = 1.0;
    ctx.strokeRect(sx, -sh * 0.5, 9, sh);
  }
  ctx.beginPath();
  ctx.moveTo(-36, 0);
  ctx.lineTo(xTip - 4, 0);
  ctx.strokeStyle = COBALT;
  ctx.lineWidth = 2.0;
  ctx.stroke();

  ctx.restore();
}

/* ============================================================================
 * CAPSULE 2: SpaceX Starlink V2/V3 Spacecraft Cutaway (3 Bespoke Parts, +35 deg)
 * Center step = (+199.8, -101.1), D = 223.9px. Projections strictly <= +-94px -> >= 35px gap!
 * ============================================================================ */

function drawStarlinkPhasedArrayDeck(ctx: Ctx2D, cx: number, cy: number): void {
  const ox = cx - 20;
  const oy = cy + 28;
  ctx.save();
  drawIsoPrism(
    ctx,
    ox,
    oy,
    -116,
    82,
    -52,
    112,
    -18,
    18,
    COBALT_WASH,
    '#93C5FD',
    '#3B82F6',
    INK_OUTER,
    1.9,
  );

  // Tiled 4x4 Phased-Array RF & D2C Aperture Sub-Arrays on top deck
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const x0 = -104 + c * 44;
      const x1 = x0 + 37;
      const y0 = -40 + r * 36;
      const y1 = y0 + 29;
      const isD2C = r >= 2;
      const p0 = isoProject(ox, oy, x0, y0, 19);
      const p1 = isoProject(ox, oy, x1, y0, 19);
      const p2 = isoProject(ox, oy, x1, y1, 19);
      const p3 = isoProject(ox, oy, x0, y1, 19);
      drawIsoQuad(ctx, [p0, p1, p2, p3], isD2C ? AMBER_LIGHT : COBALT_MID, INK_OUTER, 1.15);
    }
  }

  // Folded Ka-band Parabolic Gateway Gimbal Dish fused onto forward corner
  const dishC = isoProject(ox, oy, 48, 88, 26);
  ctx.beginPath();
  ctx.ellipse(dishC[0], dishC[1], 32, 20, -0.3, 0, Math.PI * 2);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.lineWidth = 1.75;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(dishC[0], dishC[1], 11, 6.5, -0.3, 0, Math.PI * 2);
  ctx.fillStyle = COBALT;
  ctx.fill();
  ctx.restore();
}

function drawStarlinkAvionicsBusAndLaserIsl(ctx: Ctx2D, cx: number, cy: number): void {
  const oy = cy + 20;
  ctx.save();
  drawIsoPrism(
    ctx,
    cx,
    oy,
    -86,
    86,
    -48,
    64,
    -26,
    26,
    '#F1F5F9',
    '#CBD5E1',
    '#94A3B8',
    INK_OUTER,
    1.95,
  );

  // Cutaway Central Pressurized Argon Propellant Tank
  const tankL = isoProject(cx, oy, -54, 6, 30);
  const tankR = isoProject(cx, oy, 50, 6, 30);
  const ang = Math.atan2(tankR[1] - tankL[1], tankR[0] - tankL[0]);
  const len = Math.hypot(tankR[0] - tankL[0], tankR[1] - tankL[1]);
  ctx.save();
  ctx.translate((tankL[0] + tankR[0]) * 0.5, (tankL[1] + tankR[1]) * 0.5);
  ctx.rotate(ang);
  ctx.beginPath();
  ctx.roundRect(-len * 0.5, -24, len, 48, 22);
  ctx.fillStyle = makeCylinderGradient(ctx, 0, -24, 0, 24, [
    [0, '#1D4ED8'],
    [0.35, '#DBEAFE'],
    [0.7, '#60A5FA'],
    [1, '#1E3A8A'],
  ]);
  ctx.fill();
  ctx.lineWidth = 1.75;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();
  ctx.restore();

  // Magnetically Shielded Argon Hall-Effect Thruster Nozzle fused on aft-left face
  const thrC = isoProject(cx, oy, -74, 46, -2);
  ctx.beginPath();
  ctx.ellipse(thrC[0], thrC[1], 24, 18, 0.4, 0, Math.PI * 2);
  ctx.fillStyle = '#1E293B';
  ctx.fill();
  ctx.lineWidth = 1.75;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(thrC[0], thrC[1], 15, 10, 0.4, 0, Math.PI * 2);
  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // 3 Optical Laser Inter-Satellite Link (ISL) Periscope Gimbal Turrets
  for (const [lx, ly] of [
    [-54, -32],
    [46, -28],
    [56, 46],
  ] as const) {
    const tc = isoProject(cx, oy, lx, ly, 36);
    ctx.fillStyle = '#E2E8F0';
    ctx.strokeStyle = INK_OUTER;
    ctx.lineWidth = 1.65;
    ctx.fillRect(tc[0] - 15, tc[1] - 11, 30, 26);
    ctx.strokeRect(tc[0] - 15, tc[1] - 11, 30, 26);
    ctx.beginPath();
    ctx.arc(tc[0], tc[1] - 11, 15, Math.PI, 0);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(tc[0] + 2, tc[1] - 2, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = COBALT;
    ctx.fill();
    ctx.strokeStyle = '#93C5FD';
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }
  ctx.restore();
}

function drawStarlinkSolarWingAndLaunchRail(ctx: Ctx2D, cx: number, cy: number): void {
  const wx = cx + 21;
  const wy = cy - 12;
  ctx.save();
  drawIsoPrism(
    ctx,
    wx - 44,
    wy + 24,
    -24,
    26,
    -24,
    28,
    -14,
    18,
    '#CBD5E1',
    '#94A3B8',
    '#64748B',
    INK_OUTER,
    1.7,
  );

  drawIsoPrism(
    ctx,
    wx + 8,
    wy - 2,
    -70,
    110,
    -88,
    74,
    -7,
    8,
    '#1E3A8A',
    '#1E40AF',
    '#172554',
    INK_OUTER,
    1.95,
  );

  // 5x4 High-Efficiency Photovoltaic Cell Strings
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 5; c++) {
      const x0 = -62 + c * 33;
      const x1 = x0 + 28;
      const y0 = -78 + r * 37;
      const y1 = y0 + 30;
      const p0 = isoProject(wx + 8, wy - 2, x0, y0, 9);
      const p1 = isoProject(wx + 8, wy - 2, x1, y0, 9);
      const p2 = isoProject(wx + 8, wy - 2, x1, y1, 9);
      const p3 = isoProject(wx + 8, wy - 2, x0, y1, 9);
      drawIsoQuad(
        ctx,
        [p0, p1, p2, p3],
        (r + c) % 2 === 0 ? '#1D4ED8' : '#2563EB',
        '#93C5FD',
        1.0,
      );
    }
  }

  const b0 = isoProject(wx - 44, wy + 24, 6, 2, 16);
  const b1 = isoProject(wx + 8, wy - 2, 104, -6, 11);
  ctx.beginPath();
  ctx.moveTo(b0[0], b0[1]);
  ctx.lineTo(b1[0], b1[1]);
  ctx.strokeStyle = AMBER_LIGHT;
  ctx.lineWidth = 3.4;
  ctx.stroke();
  ctx.strokeStyle = INK_OUTER;
  ctx.lineWidth = 1.15;
  ctx.stroke();

  ctx.restore();
}

/* ============================================================================
 * CAPSULE 3: SpaceX Raptor 3 Full-Flow Engine Cutaway (3 Wide Parts, -90 deg)
 * Centers at y = 124, 310, 496 -> vertical spans [30..186], [220..390], [418..592] (>= 28px gaps!)
 * ============================================================================ */

function drawRaptorPowerheadTurbopumps(ctx: Ctx2D, cx: number, cy: number): void {
  // exp cy = 124 -> spans y in [30 .. 186], horizontal width = 396px!
  ctx.save();
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.roundRect(cx - 138, cy - 44, 276, 88, 18);
  ctx.fillStyle = makeCylinderGradient(ctx, cx - 138, 0, cx + 138, 0, [
    [0, '#475569'],
    [0.3, '#E2E8F0'],
    [0.5, '#F8FAFC'],
    [0.75, '#CBD5E1'],
    [1, '#334155'],
  ]);
  ctx.fill();
  ctx.lineWidth = 1.9;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  // Top Cardan Gimbal Mount Clevis
  ctx.beginPath();
  ctx.roundRect(cx - 48, cy - 92, 96, 52, 10);
  ctx.fillStyle = '#94A3B8';
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy - 66, 15, 0, Math.PI * 2);
  ctx.fillStyle = COBALT;
  ctx.fill();
  ctx.stroke();

  // Arched Cryogenic Transfer Downcomer Pipes (Left LOX Cobalt, Right CH4 Amber)
  for (const [sgn, col] of [
    [-1, COBALT_MID],
    [1, AMBER],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(cx + sgn * 44, cy - 70);
    ctx.quadraticCurveTo(cx + sgn * 194, cy - 66, cx + sgn * 180, cy + 12);
    ctx.lineTo(cx + sgn * 148, cy + 24);
    ctx.quadraticCurveTo(cx + sgn * 156, cy - 38, cx + sgn * 44, cy - 42);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
    ctx.lineWidth = 1.7;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
  }

  // Twin Cutaway Counter-Rotating Turbopump Volutes (max y = 124 + 2 + 54 = 180)
  for (const [sgn, ringCol, coreCol] of [
    [-1, COBALT_LIGHT, COBALT],
    [1, AMBER_LIGHT, AMBER],
  ] as const) {
    const px = cx + sgn * 128;
    const py = cy + 2;
    ctx.beginPath();
    ctx.arc(px, py, 54, 0, Math.PI * 2);
    ctx.fillStyle = '#1E293B';
    ctx.fill();
    ctx.lineWidth = 2.0;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(px, py, 41, 0, Math.PI * 2);
    ctx.fillStyle = ringCol;
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.stroke();

    for (let b = 0; b < 8; b++) {
      const a = (b / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(a) * 39, py + Math.sin(a) * 39);
      ctx.strokeStyle = INK_OUTER;
      ctx.lineWidth = 1.35;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(px, py, 14, 0, Math.PI * 2);
    ctx.fillStyle = coreCol;
    ctx.fill();
    ctx.stroke();
  }

  // Bottom Main Injector Mating Flange (center cy + 46 = 170, ry = 14 -> max y = 185)
  ctx.beginPath();
  ctx.ellipse(cx, cy + 46, 138, 14, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#F1F5F9';
  ctx.fill();
  ctx.lineWidth = 1.85;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();
  ctx.restore();
}

function drawRaptorCombustionChamber(ctx: Ctx2D, cx: number, cy: number): void {
  // exp cy = 310 -> yTop = 240 (min y = 224, gap to p0 = 39px!), yBot = 374 (max y = 389, gap to p2 = 29px!)
  const yTop = cy - 70;
  const yBot = cy + 64;
  const rTop = 144;
  const rThroat = 90;
  const rBot = 124;

  ctx.save();
  ctx.lineJoin = 'round';

  // Integral SLM 3D-Printed External Bypass Conduits welded onto left & right chamber flanks
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + sgn * (rTop - 4), yTop + 12);
    ctx.quadraticCurveTo(cx + sgn * (rTop + 38), cy, cx + sgn * (rBot + 18), yBot - 8);
    ctx.lineTo(cx + sgn * (rBot - 8), yBot - 4);
    ctx.quadraticCurveTo(cx + sgn * (rThroat + 30), cy, cx + sgn * (rTop - 24), yTop + 16);
    ctx.closePath();
    ctx.fillStyle = sgn < 0 ? COBALT_LIGHT : '#CBD5E1';
    ctx.fill();
    ctx.lineWidth = 1.7;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
  }

  const bodyGrad = makeCylinderGradient(ctx, cx - rTop, 0, cx + rTop, 0, [
    [0, '#475569'],
    [0.24, '#E2E8F0'],
    [0.52, '#F8FAFC'],
    [0.8, '#94A3B8'],
    [1, '#1E293B'],
  ]);
  ctx.beginPath();
  ctx.moveTo(cx - rTop, yTop);
  ctx.bezierCurveTo(cx - rTop, cy - 20, cx - rThroat, cy + 6, cx - rBot, yBot);
  ctx.ellipse(cx, yBot, rBot, 14, 0, Math.PI, 0, true);
  ctx.bezierCurveTo(cx + rThroat, cy + 6, cx + rTop, cy - 20, cx + rTop, yTop);
  ctx.closePath();
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.lineWidth = 2.0;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  // Deep Cutaway Half-Section of 350-Bar Copper Combustion Core
  const inTop = rTop * 0.72;
  const inThr = rThroat * 0.64;
  const inBot = rBot * 0.7;
  const coreGrad = makeCylinderGradient(ctx, 0, yTop + 12, 0, yBot - 6, [
    [0, '#FEF3C7'],
    [0.45, '#F59E0B'],
    [0.75, '#DC2626'],
    [1, '#7F1D1D'],
  ]);
  ctx.beginPath();
  ctx.moveTo(cx - inTop, yTop + 12);
  ctx.bezierCurveTo(cx - inTop, cy - 16, cx - inThr, cy + 6, cx - inBot, yBot - 6);
  ctx.lineTo(cx + inBot, yBot - 6);
  ctx.bezierCurveTo(cx + inThr, cy + 6, cx + inTop, cy - 16, cx + inTop, yTop + 12);
  ctx.closePath();
  ctx.fillStyle = coreGrad;
  ctx.fill();
  ctx.lineWidth = 1.65;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  for (let k = -4; k <= 4; k++) {
    const ix = cx + k * 21;
    ctx.fillStyle = k % 2 === 0 ? COBALT : '#F8FAFC';
    ctx.fillRect(ix - 5, yTop + 12, 10, 12);
    ctx.strokeStyle = INK_OUTER;
    ctx.lineWidth = 1.0;
    ctx.strokeRect(ix - 5, yTop + 12, 10, 12);
  }

  for (const sgn of [-1, 1]) {
    for (let r = 0; r < 5; r++) {
      const ry = yTop + 24 + r * 21;
      const wx = cx + sgn * (inThr + 20 + Math.abs(r - 2) * 8);
      ctx.fillStyle = AMBER_LIGHT;
      ctx.fillRect(wx - 5.5, ry, 11, 11);
      ctx.strokeStyle = INK_OUTER;
      ctx.lineWidth = 0.95;
      ctx.strokeRect(wx - 5.5, ry, 11, 11);
    }
  }

  ctx.beginPath();
  ctx.ellipse(cx, yTop, rTop, 15, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.lineWidth = 1.85;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, yTop, rTop * 0.72, 9.5, 0, 0, Math.PI * 2);
  ctx.strokeStyle = COBALT;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

function drawRaptorDeLavalNozzle(ctx: Ctx2D, cx: number, cy: number): void {
  // exp cy = 496 -> yTop = 434 (min y = 418, gap to p1 = 29px!), yBot = 568 (max y = 592 <= 604!)
  const yTop = cy - 62;
  const yBot = cy + 72;
  const rTop = 120;
  const rBot = 202;

  ctx.save();
  ctx.lineJoin = 'round';

  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + sgn * (rTop - 4), yTop + 6);
    ctx.lineTo(cx + sgn * (rTop + 36), yTop + 12);
    ctx.lineTo(cx + sgn * (rBot + 8), cy + 16);
    ctx.lineTo(cx + sgn * (rBot - 16), cy + 20);
    ctx.closePath();
    ctx.fillStyle = COBALT_MID;
    ctx.fill();
    ctx.lineWidth = 1.65;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
  }

  const bellGrad = makeCylinderGradient(ctx, cx - rBot, 0, cx + rBot, 0, [
    [0, '#334155'],
    [0.2, '#CBD5E1'],
    [0.46, '#F8FAFC'],
    [0.74, '#94A3B8'],
    [1, '#1E293B'],
  ]);
  ctx.beginPath();
  ctx.moveTo(cx - rTop, yTop);
  ctx.quadraticCurveTo(cx - rBot * 0.94, cy - 4, cx - rBot, yBot);
  ctx.ellipse(cx, yBot, rBot, 22, 0, Math.PI, 0, true);
  ctx.quadraticCurveTo(cx + rBot * 0.94, cy - 4, cx + rTop, yTop);
  ctx.closePath();
  ctx.fillStyle = bellGrad;
  ctx.fill();
  ctx.lineWidth = 2.0;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  // Right-Half Internal Cutaway Window Revealing Helical Cooling Channels
  ctx.beginPath();
  ctx.moveTo(cx - 12, yTop + 12);
  ctx.lineTo(cx + rTop * 0.84, yTop + 12);
  ctx.quadraticCurveTo(cx + rBot * 0.82, cy, cx + rBot * 0.86, yBot - 10);
  ctx.lineTo(cx - 12, yBot - 6);
  ctx.closePath();
  ctx.fillStyle = '#1E293B';
  ctx.fill();
  ctx.lineWidth = 1.55;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  for (let c = 0; c <= 9; c++) {
    const f = c / 9;
    const x0 = cx - 4 + f * (rTop * 0.82);
    const x1 = cx - 4 + f * (rBot * 0.84);
    ctx.beginPath();
    ctx.moveTo(x0, yTop + 14);
    ctx.quadraticCurveTo((x0 + x1) * 0.52, cy, x1, yBot - 11);
    ctx.strokeStyle = c % 2 === 0 ? AMBER_LIGHT : '#93C5FD';
    ctx.lineWidth = 1.45;
    ctx.stroke();
  }

  for (const frac of [0.3, 0.58, 0.85]) {
    const hy = yTop + (yBot - yTop) * frac;
    const hr = rTop + (rBot - rTop) * Math.pow(frac, 0.82);
    ctx.beginPath();
    ctx.ellipse(cx, hy, hr, Math.max(9, hr * 0.11), 0, Math.PI * 0.52, Math.PI, false);
    ctx.strokeStyle = INK_OUTER;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.ellipse(cx, yTop, rTop, 14, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.lineWidth = 1.85;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, yTop, rTop * 0.68, 8.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#7F1D1D';
  ctx.fill();
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

/* ============================================================================
 * CAPSULE 4: SpaceX 1GW AI Supercompute Cluster Cutaway (3 FT Facility Modules, +31 deg)
 * Center step = (+214.7, -88.7), D = 232.3px. Projections strictly <= +-96px -> >= 38px gap!
 * ============================================================================ */

function drawAiPowerMegapackYard(ctx: Ctx2D, cx: number, cy: number): void {
  const ox = cx - 18;
  const oy = cy + 36;
  ctx.save();
  drawIsoPrism(ctx, ox, oy, -88, 66, -44, 86, -14, 0, '#E2E8F0', '#CBD5E1', '#94A3B8', INK_OUTER, 1.8);

  // 3 Tesla Megapack 2XL BESS Battery Enclosures
  for (let m = 0; m < 3; m++) {
    const y0 = -36 + m * 38;
    drawIsoPrism(
      ctx,
      ox,
      oy,
      -78,
      -6,
      y0,
      y0 + 28,
      0,
      42,
      '#F8FAFC',
      COBALT_WASH,
      '#CBD5E1',
      INK_OUTER,
      1.5,
    );
    const s0 = isoProject(ox, oy, -74, y0 + 28, 32);
    const s1 = isoProject(ox, oy, -10, y0 + 28, 32);
    ctx.beginPath();
    ctx.moveTo(s0[0], s0[1]);
    ctx.lineTo(s1[0], s1[1]);
    ctx.strokeStyle = COBALT;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  // High-Voltage Step-Down Substation Transformer + 3 Ceramic HV Bushings
  drawIsoPrism(ctx, ox, oy, 6, 58, -32, 24, 0, 52, '#CBD5E1', '#64748B', '#475569', INK_OUTER, 1.7);
  for (const by of [-18, -2, 14]) {
    const bBot = isoProject(ox, oy, 32, by, 52);
    const bTop = isoProject(ox, oy, 32, by, 74);
    ctx.beginPath();
    ctx.moveTo(bBot[0], bBot[1]);
    ctx.lineTo(bTop[0], bTop[1]);
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 4.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bTop[0], bTop[1], 4, 0, Math.PI * 2);
    ctx.fillStyle = AMBER_LIGHT;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
  }

  // Peaker Gas-Turbine Generator Pod
  drawIsoPrism(ctx, ox, oy, 6, 58, 34, 78, 0, 36, AMBER_WASH, '#FCD34D', '#D97706', INK_OUTER, 1.55);
  ctx.restore();
}

function drawAiGb300ComputePod(ctx: Ctx2D, cx: number, cy: number): void {
  const baseCy = cy + 50;
  ctx.save();
  drawIsoPrism(ctx, cx, baseCy, -82, 82, -48, 62, -18, 0, '#DBEAFE', '#93C5FD', '#3B82F6', INK_OUTER, 1.9);

  // Rear & Left Structural Cutaway Walls
  drawIsoPrism(ctx, cx, baseCy, -82, 82, -48, -36, 0, 112, '#F1F5F9', '#CBD5E1', '#94A3B8', INK_OUTER, 1.7);
  drawIsoPrism(ctx, cx, baseCy, -82, -68, -36, 62, 0, 112, '#F1F5F9', '#E2E8F0', '#CBD5E1', INK_OUTER, 1.7);

  // 4 Open NVL72 / GB300 Liquid-Cooled GPU Rack Towers
  for (let r = 0; r < 4; r++) {
    const rx0 = -56 + r * 35;
    const rx1 = rx0 + 26;
    drawIsoPrism(
      ctx,
      cx,
      baseCy,
      rx0,
      rx1,
      -24,
      44,
      0,
      98,
      '#334155',
      '#0F172A',
      '#1E293B',
      INK_OUTER,
      1.55,
    );

    for (let b = 1; b <= 7; b++) {
      const bz = b * 12.5;
      const pL = isoProject(cx, baseCy, rx0 + 2.5, 44, bz);
      const pR = isoProject(cx, baseCy, rx1 - 2.5, 44, bz);
      ctx.beginPath();
      ctx.moveTo(pL[0], pL[1]);
      ctx.lineTo(pR[0], pR[1]);
      ctx.strokeStyle = b === 4 ? AMBER_LIGHT : '#60A5FA';
      ctx.lineWidth = b === 4 ? 2.3 : 1.5;
      ctx.stroke();
    }

    const cBot = isoProject(cx, baseCy, rx1 - 2, 44, 4);
    const cTop = isoProject(cx, baseCy, rx1 - 2, 44, 94);
    ctx.beginPath();
    ctx.moveTo(cBot[0], cBot[1]);
    ctx.lineTo(cTop[0], cTop[1]);
    ctx.strokeStyle = r % 2 === 0 ? '#38BDF8' : '#34D399';
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }

  // Overhead Optical InfiniBand Spine Bus Tray
  drawIsoPrism(
    ctx,
    cx,
    baseCy,
    -60,
    76,
    -12,
    18,
    100,
    110,
    AMBER_LIGHT,
    '#F59E0B',
    '#D97706',
    INK_OUTER,
    1.45,
  );
  ctx.restore();
}

function drawAiLiquidCoolingAndOpticalPlant(ctx: Ctx2D, cx: number, cy: number): void {
  const ox = cx + 20;
  const baseCy = cy + 20;
  ctx.save();
  drawIsoPrism(ctx, ox, baseCy, -64, 86, -78, 46, -14, 0, EMERALD_WASH, '#A7F3D0', '#34D399', INK_OUTER, 1.8);

  drawIsoPrism(
    ctx,
    ox,
    baseCy,
    -56,
    42,
    -68,
    34,
    0,
    54,
    '#ECFDF5',
    '#D1FAE5',
    '#6EE7B7',
    INK_OUTER,
    1.7,
  );

  // 3 Induced-Draft Cooling Tower Fan Shrouds
  for (const [fx, fy] of [
    [-32, -40],
    [14, -40],
    [-8, 2],
  ] as const) {
    const fc = isoProject(ox, baseCy, fx, fy, 58);
    ctx.beginPath();
    ctx.ellipse(fc[0], fc[1], 20, 12.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI;
      ctx.beginPath();
      ctx.moveTo(fc[0] - Math.cos(a) * 16, fc[1] - Math.sin(a) * 9);
      ctx.lineTo(fc[0] + Math.cos(a) * 16, fc[1] + Math.sin(a) * 9);
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(fc[0], fc[1], 4, 0, Math.PI * 2);
    ctx.fillStyle = EMERALD;
    ctx.fill();
  }

  for (const [pz, col] of [
    [16, COBALT_MID],
    [32, EMERALD],
  ] as const) {
    const p0 = isoProject(ox, baseCy, -52, 35, pz);
    const p1 = isoProject(ox, baseCy, 38, 35, pz);
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.strokeStyle = col;
    ctx.lineWidth = 3.8;
    ctx.stroke();
  }

  // Twin Starlink Ground Gateway Radomes
  drawIsoPrism(ctx, ox, baseCy, 48, 78, -62, 28, 0, 32, '#F8FAFC', '#CBD5E1', '#94A3B8', INK_OUTER, 1.5);
  for (const gy of [-40, 4]) {
    const rc = isoProject(ox, baseCy, 63, gy, 46);
    ctx.beginPath();
    ctx.arc(rc[0], rc[1], 14, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(rc[0] - 3, rc[1] - 3, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = COBALT_LIGHT;
    ctx.fill();
  }
  ctx.restore();
}

/* ============================================================================
 * CAPSULE 5: Mixue 28m2 Storefront vs Tier-1 High-Rent Cutaway (3 Architectural Parts, -38 deg)
 * Center step = (+195.4, +106.0), D = 222.3px, s ~ 1.0*ix - 0.52*iy - 0.48*iz.
 * Wide along iy street frontage [-86..+86], compact along ix -> >= 36px gap!
 * ============================================================================ */

function drawMixueStorefrontAwningAndSignage(ctx: Ctx2D, cx: number, cy: number): void {
  const ox = cx - 22;
  const baseCy = cy + 20;
  ctx.save();

  // Wide Street-Front Fascia & Portal Frame spanning iy in [-84 .. +76]
  drawIsoPrism(ctx, ox, baseCy, -52, 34, -84, 76, -34, 46, '#FFF1F2', '#FECDD3', '#FDA4AF', INK_OUTER, 1.75);

  // Illuminated Snow King Roof Signboard + Drafted 3-Point Geometric Crown Crest (Zero Emoji!)
  drawIsoPrism(ctx, ox, baseCy, -40, 22, -68, 60, 46, 78, '#FFFFFF', '#FFE4E6', CRIMSON, INK_OUTER, 1.75);
  const crestC = isoProject(ox, baseCy, 23, -4, 62);
  ctx.beginPath();
  ctx.moveTo(crestC[0] - 16, crestC[1] + 8);
  ctx.lineTo(crestC[0] - 20, crestC[1] - 8);
  ctx.lineTo(crestC[0] - 8, crestC[1] - 1);
  ctx.lineTo(crestC[0], crestC[1] - 13);
  ctx.lineTo(crestC[0] + 8, crestC[1] - 1);
  ctx.lineTo(crestC[0] + 20, crestC[1] - 8);
  ctx.lineTo(crestC[0] + 16, crestC[1] + 8);
  ctx.closePath();
  ctx.fillStyle = AMBER_LIGHT;
  ctx.fill();
  ctx.lineWidth = 1.45;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  // Signature 8-Stripe Alternating Crimson & White Pitched Street-Front Awning Canopy along iy frontage!
  const stripes = 8;
  for (let s = 0; s < stripes; s++) {
    const sy0 = -82 + (s * 156) / stripes;
    const sy1 = -82 + ((s + 1) * 156) / stripes;
    const p0 = isoProject(ox, baseCy, -52, sy0, 40);
    const p1 = isoProject(ox, baseCy, -52, sy1, 40);
    const p2 = isoProject(ox, baseCy, 48, sy1, 16);
    const p3 = isoProject(ox, baseCy, 48, sy0, 16);
    drawIsoQuad(ctx, [p0, p1, p2, p3], s % 2 === 0 ? CRIMSON : '#FFFFFF', INK_OUTER, 1.3);

    const v0 = p3;
    const v1 = p2;
    const v2: [number, number] = [p2[0], p2[1] + 11];
    const v3: [number, number] = [p3[0], p3[1] + 11];
    drawIsoQuad(ctx, [v0, v1, v2, v3], s % 2 === 0 ? '#991B1B' : '#F1F5F9', INK_OUTER, 1.15);
  }
  ctx.restore();
}

function drawMixueFastPickupIceBar(ctx: Ctx2D, cx: number, cy: number): void {
  const baseCy = cy + 38;
  ctx.save();

  // Ceramic Tile Shop Floor Slab (wide along iy [-102..+102], compact ix [-58..+58])
  drawIsoPrism(ctx, cx, baseCy, -58, 58, -102, 102, -16, 0, '#F8FAFC', '#CBD5E1', '#94A3B8', INK_OUTER, 1.85);

  // Brushed Stainless Steel Fast-Pickup Counter spanning iy frontage
  drawIsoPrism(
    ctx,
    cx,
    baseCy,
    -42,
    48,
    -90,
    90,
    0,
    50,
    '#E2E8F0',
    COBALT_WASH,
    '#94A3B8',
    INK_OUTER,
    1.8,
  );

  // Twin-Nozzle Vertical Soft-Serve Ice-Cream Machine
  drawIsoPrism(
    ctx,
    cx,
    baseCy,
    -26,
    34,
    24,
    80,
    50,
    112,
    '#FFFFFF',
    COBALT_LIGHT,
    '#60A5FA',
    INK_OUTER,
    1.75,
  );
  for (const hy of [38, 64]) {
    const hc = isoProject(cx, baseCy, 4, hy, 114);
    ctx.beginPath();
    ctx.ellipse(hc[0], hc[1], 11, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = COBALT;
    ctx.fill();
    ctx.lineWidth = 1.35;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
  }

  // Automatic Rotary Cup-Sealing Film Press
  drawIsoPrism(
    ctx,
    cx,
    baseCy,
    -22,
    30,
    -24,
    14,
    50,
    96,
    AMBER_WASH,
    AMBER_LIGHT,
    AMBER,
    INK_OUTER,
    1.65,
  );
  const rollC = isoProject(cx, baseCy, 31, -5, 78);
  ctx.beginPath();
  ctx.arc(rollC[0], rollC[1], 10.5, 0, Math.PI * 2);
  ctx.fillStyle = CRIMSON_LIGHT;
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  // Sunken Fruit / Boba Topping Wells along north bar
  for (let p = 0; p < 3; p++) {
    const py0 = -82 + p * 17;
    const q0 = isoProject(cx, baseCy, -20, py0, 51);
    const q1 = isoProject(cx, baseCy, 34, py0, 51);
    const q2 = isoProject(cx, baseCy, 34, py0 + 12, 51);
    const q3 = isoProject(cx, baseCy, -20, py0 + 12, 51);
    drawIsoQuad(ctx, [q0, q1, q2, q3], p === 1 ? AMBER_LIGHT : EMERALD_LIGHT, INK_OUTER, 1.15);
  }
  ctx.restore();
}

function drawMixueColdRoomAndHighRentContrast(ctx: Ctx2D, cx: number, cy: number): void {
  const ox = cx + 22;
  const baseCy = cy + 46;
  ctx.save();

  // Upper-Right Half (iy in [-88 .. 0]): Compact 28m2 Back-of-House Cold Storage & Double-Door Chiller
  drawIsoPrism(ctx, ox, baseCy, -46, 68, -88, 0, -14, 0, EMERALD_WASH, '#A7F3D0', '#34D399', INK_OUTER, 1.75);

  drawIsoPrism(
    ctx,
    ox,
    baseCy,
    -34,
    24,
    -80,
    -12,
    0,
    86,
    '#F8FAFC',
    '#E2E8F0',
    '#94A3B8',
    INK_OUTER,
    1.75,
  );
  for (const dy of [-72, -40]) {
    const g0 = isoProject(ox, baseCy, 25, dy, 12);
    const g1 = isoProject(ox, baseCy, 25, dy + 24, 12);
    const g2 = isoProject(ox, baseCy, 25, dy + 24, 74);
    const g3 = isoProject(ox, baseCy, 25, dy, 74);
    drawIsoQuad(ctx, [g0, g1, g2, g3], COBALT_LIGHT, INK_OUTER, 1.25);
  }

  // Lower-Left Attached Wing (iy in [0 .. +88]): 45-deg Crimson-Hatched Tier-1 High-Rent Excess Lounge Floor
  drawIsoPrism(ctx, ox, baseCy, -46, 68, 0, 88, -14, 8, CRIMSON_WASH, '#FCA5A5', '#EF4444', INK_OUTER, 1.75);
  const t00 = isoProject(ox, baseCy, -46, 0, 8);
  const t10 = isoProject(ox, baseCy, 68, 0, 8);
  const t11 = isoProject(ox, baseCy, 68, 88, 8);
  const t01 = isoProject(ox, baseCy, -46, 88, 8);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(t00[0], t00[1]);
  ctx.lineTo(t10[0], t10[1]);
  ctx.lineTo(t11[0], t11[1]);
  ctx.lineTo(t01[0], t01[1]);
  ctx.closePath();
  ctx.clip();
  drawHatchLinesInClip(ctx, ox - 140, baseCy - 60, 280, 200, 'rgba(185, 28, 28, 0.42)', 8, 1.4);
  ctx.restore();

  drawIsoQuad(ctx, [t00, t10, t11, t01], 'rgba(254, 226, 226, 0.12)', CRIMSON, 1.65);
  for (const ty of [26, 62]) {
    const tc = isoProject(ox, baseCy, 12, ty, 18);
    ctx.beginPath();
    ctx.ellipse(tc[0], tc[1], 17, 10.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#FFF1F2';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = CRIMSON;
    ctx.stroke();
  }
  ctx.restore();
}

/* ============================================================================
 * CAPSULE 6: Mixue 6.4 CNY Single-Cup Value-Chain Cutaway (3 Wide Parts, -90 deg)
 * Verified 3/3 BFS components! Widened +16% for commanding focal balance.
 * ============================================================================ */

function drawMixueCupLidAndStraw(ctx: Ctx2D, cx: number, cy: number): void {
  const yRim = cy + 28;
  const rx = 192;
  const ry = 33;

  ctx.save();
  ctx.lineJoin = 'round';

  const collarGrad = makeCylinderGradient(ctx, cx - rx, 0, cx + rx, 0, [
    [0, '#FCA5A5'],
    [0.24, '#FFFFFF'],
    [0.55, '#FFF1F2'],
    [0.85, '#FDA4AF'],
    [1, '#BE123C'],
  ]);
  ctx.beginPath();
  ctx.moveTo(cx - rx, yRim);
  ctx.lineTo(cx - rx + 9, yRim + 25);
  ctx.ellipse(cx, yRim + 25, rx - 9, ry * 0.86, 0, Math.PI, 0, true);
  ctx.lineTo(cx + rx, yRim);
  ctx.closePath();
  ctx.fillStyle = collarGrad;
  ctx.fill();
  ctx.lineWidth = 1.95;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(cx, yRim, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#FFF1F2';
  ctx.fill();
  ctx.lineWidth = 2.0;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(cx, yRim, rx * 0.76, ry * 0.72, 0, 0, Math.PI * 2);
  ctx.strokeStyle = CRIMSON;
  ctx.lineWidth = 1.65;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(cx, yRim, rx * 0.42, ry * 0.42, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#FFE4E6';
  ctx.fill();
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // Wide Beveled Self-Manufactured Boba/Fruit Straw Piercing Center Seal
  ctx.beginPath();
  ctx.moveTo(cx - 5, yRim + 4);
  ctx.lineTo(cx + 26, cy - 96);
  ctx.lineTo(cx + 56, cy - 90);
  ctx.lineTo(cx + 25, yRim + 8);
  ctx.closePath();
  ctx.fillStyle = makeCylinderGradient(ctx, cx - 5, 0, cx + 56, 0, [
    [0, '#CBD5E1'],
    [0.4, '#FFFFFF'],
    [0.75, '#FFE4E6'],
    [1, '#E11D48'],
  ]);
  ctx.fill();
  ctx.lineWidth = 1.85;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(cx + 10, yRim + 5, 24, 6.5, 0, 0, Math.PI);
  ctx.strokeStyle = CRIMSON;
  ctx.lineWidth = 2.0;
  ctx.stroke();
  ctx.restore();
}

function drawMixueFreshFruitTeaCore(ctx: Ctx2D, cx: number, cy: number): void {
  const yTop = cy - 70;
  const yBot = cy + 66;
  const rTop = 180;
  const rBot = 156;

  ctx.save();
  ctx.lineJoin = 'round';

  const teaGrad = makeCylinderGradient(ctx, cx - rTop, yTop, cx + rTop, yBot, [
    [0, '#FEF3C7'],
    [0.35, '#FDE68A'],
    [0.7, '#FBBF24'],
    [1, '#D97706'],
  ]);
  ctx.beginPath();
  ctx.moveTo(cx - rTop, yTop);
  ctx.lineTo(cx - rBot, yBot);
  ctx.ellipse(cx, yBot, rBot, 22, 0, Math.PI, 0, true);
  ctx.lineTo(cx + rTop, yTop);
  ctx.closePath();
  ctx.fillStyle = teaGrad;
  ctx.fill();
  ctx.lineWidth = 2.0;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  for (const [frac, col] of [
    [0.32, '#FFFBEB'],
    [0.68, '#34D399'],
  ] as const) {
    const sy = yTop + (yBot - yTop) * frac;
    const sr = rTop + (rBot - rTop) * frac - 12;
    ctx.beginPath();
    ctx.ellipse(cx, sy, sr, 14, 0, 0, Math.PI);
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }

  for (const [lx, ly, lr] of [
    [cx - 74, cy + 4, 45],
    [cx + 78, cy - 10, 39],
  ] as const) {
    ctx.beginPath();
    ctx.arc(lx, ly, lr, 0, Math.PI * 2);
    ctx.fillStyle = '#FEF08A';
    ctx.fill();
    ctx.lineWidth = 2.0;
    ctx.strokeStyle = EMERALD;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(lx, ly, lr * 0.84, 0, Math.PI * 2);
    ctx.fillStyle = '#FACC15';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    for (let seg = 0; seg < 8; seg++) {
      const a = (seg / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + Math.cos(a) * lr * 0.84, ly + Math.sin(a) * lr * 0.84);
      ctx.strokeStyle = '#FEF9C3';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }

  for (const [ix, iy] of [
    [cx - 12, cy - 26],
    [cx + 24, cy + 24],
    [cx - 122, cy - 28],
    [cx + 122, cy + 22],
  ] as const) {
    ctx.save();
    ctx.translate(ix, iy);
    ctx.rotate(0.22);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.strokeStyle = COBALT_MID;
    ctx.lineWidth = 1.45;
    ctx.fillRect(-16, -14, 32, 28);
    ctx.strokeRect(-16, -14, 32, 28);
    ctx.restore();
  }

  ctx.beginPath();
  ctx.ellipse(cx, yTop, rTop, 22, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFBEB';
  ctx.fill();
  ctx.lineWidth = 1.85;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, yTop, rTop * 0.72, 13, 0, 0, Math.PI * 2);
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

function drawMixueCupBaseStoreValue(ctx: Ctx2D, cx: number, cy: number): void {
  const yTop = cy - 56;
  const yBot = cy + 72;
  const rTop = 154;
  const rBot = 124;

  ctx.save();
  ctx.lineJoin = 'round';

  const baseGrad = makeCylinderGradient(ctx, cx - rTop, 0, cx + rTop, 0, [
    [0, '#86EFAC'],
    [0.24, '#F0FDF4'],
    [0.56, '#DCFCE7'],
    [0.86, '#4ADE80'],
    [1, '#15803D'],
  ]);
  ctx.beginPath();
  ctx.moveTo(cx - rTop, yTop);
  ctx.lineTo(cx - rBot, yBot);
  ctx.ellipse(cx, yBot, rBot, 21, 0, Math.PI, 0, true);
  ctx.lineTo(cx + rTop, yTop);
  ctx.closePath();
  ctx.fillStyle = baseGrad;
  ctx.fill();
  ctx.lineWidth = 2.0;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx - rTop * 0.78, yTop + 14);
  ctx.lineTo(cx + rTop * 0.78, yTop + 14);
  ctx.lineTo(cx + rBot * 0.76, yBot - 10);
  ctx.lineTo(cx - rBot * 0.76, yBot - 10);
  ctx.closePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 1.55;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  const yMid = (yTop + yBot) * 0.52;
  ctx.beginPath();
  ctx.moveTo(cx - rTop * 0.75, yMid);
  ctx.lineTo(cx + rTop * 0.75, yMid);
  ctx.lineTo(cx + rBot * 0.75, yBot - 10);
  ctx.lineTo(cx - rBot * 0.75, yBot - 10);
  ctx.closePath();
  ctx.fillStyle = EMERALD_LIGHT;
  ctx.fill();
  ctx.lineWidth = 1.45;
  ctx.strokeStyle = EMERALD;
  ctx.stroke();

  for (let p = -3; p <= 3; p++) {
    ctx.beginPath();
    ctx.arc(cx + p * 24, yBot - 22 + (Math.abs(p) % 2) * 5, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#78350F';
    ctx.fill();
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.ellipse(cx, yTop, rTop, 20, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#F0FDF4';
  ctx.fill();
  ctx.lineWidth = 1.85;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, yTop, rTop * 0.74, 12, 0, 0, Math.PI * 2);
  ctx.strokeStyle = EMERALD;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

/* ============================================================================
 * GENERALIZED DISPATCHER (SpaceX 4 + Mixue 2 + Arbitrary Company #3 Fallback)
 * ============================================================================ */

function drawGenericCompany3Part(
  ctx: Ctx2D,
  part: ExplodedPartSpec,
  cx: number,
  cy: number,
): void {
  const isExp = part.reusable_tag === 'expendable';
  const top = isExp ? CRIMSON_WASH : COBALT_WASH;
  const left = isExp ? '#FCA5A5' : '#93C5FD';
  const right = isExp ? '#EF4444' : '#3B82F6';
  drawIsoPrism(ctx, cx, cy + 20, -64, 64, -52, 52, -16, 40, top, left, right, INK_OUTER, 1.8);
}

function drawPartIllustration(
  ctx: Ctx2D,
  part: ExplodedPartSpec,
  cx: number,
  cy: number,
): void {
  const pid = part.part_id;
  const rocketAngle = Math.atan2(
    -Math.sin((30 * Math.PI) / 180) * S6_MASTER_SHEET_H,
    Math.cos((30 * Math.PI) / 180) * S6_MASTER_SHEET_W,
  );

  switch (pid) {
    case 'stage1_merlin_octaweb':
      drawFalconRocketPart(ctx, cx, cy, rocketAngle, 'stage1');
      break;
    case 'interstage_grid_fins':
      drawFalconRocketPart(ctx, cx, cy, rocketAngle, 'interstage');
      break;
    case 'stage2_mvac_expendable':
      drawFalconRocketPart(ctx, cx, cy, rocketAngle, 'stage2');
      break;
    case 'fairing_half_shells':
      drawFalconRocketPart(ctx, cx, cy, rocketAngle, 'fairing');
      break;
    case 'sat_phased_array':
      drawStarlinkPhasedArrayDeck(ctx, cx, cy);
      break;
    case 'sat_isl_and_bus':
      drawStarlinkAvionicsBusAndLaserIsl(ctx, cx, cy);
      break;
    case 'sat_launch_allocation':
      drawStarlinkSolarWingAndLaunchRail(ctx, cx, cy);
      break;
    case 'raptor_turbopumps':
      drawRaptorPowerheadTurbopumps(ctx, cx, cy);
      break;
    case 'raptor_ffsc_chamber':
      drawRaptorCombustionChamber(ctx, cx, cy);
      break;
    case 'raptor_nozzle_gimbal':
      drawRaptorDeLavalNozzle(ctx, cx, cy);
      break;
    case 'ai_power_megapack':
      drawAiPowerMegapackYard(ctx, cx, cy);
      break;
    case 'ai_gb300_liquid_rack':
      drawAiGb300ComputePod(ctx, cx, cy);
      break;
    case 'ai_liquid_thermal':
      drawAiLiquidCoolingAndOpticalPlant(ctx, cx, cy);
      break;
    case 'store_signage_fitout':
      drawMixueStorefrontAwningAndSignage(ctx, cx, cy);
      break;
    case 'store_front_ice_bar':
      drawMixueFastPickupIceBar(ctx, cx, cy);
      break;
    case 'store_rear_cold_stock':
      drawMixueColdRoomAndHighRentContrast(ctx, cx, cy);
      break;
    case 'cup_lid_straw_pack':
      drawMixueCupLidAndStraw(ctx, cx, cy);
      break;
    case 'cup_fresh_fruit_syrup':
      drawMixueFreshFruitTeaCore(ctx, cx, cy);
      break;
    case 'cup_store_value_retention':
      drawMixueCupBaseStoreValue(ctx, cx, cy);
      break;
    default:
      drawGenericCompany3Part(ctx, part, cx, cy);
      break;
  }
}

export function renderProceduralExplodedMasterSheet(
  capsule: S6UnitCapsule,
  width: number = S6_MASTER_SHEET_W,
  height: number = S6_MASTER_SHEET_H,
): {
  readonly canvas: CanvasLike;
  readonly imageData: ImageData;
} {
  const canvas = createOffscreenOrDomCanvas(width, height);
  const ctx = get2dCtx(canvas);
  ctx.clearRect(0, 0, width, height);

  const sx = width / S6_MASTER_SHEET_W;
  const sy = height / S6_MASTER_SHEET_H;

  const centers = capsule.parts.map((p) => {
    const u = Math.min(0.92, Math.max(0.08, p.leader_anchor_uv[0] + p.explode_offset_uv[0]));
    const v = Math.min(0.92, Math.max(0.08, p.leader_anchor_uv[1] + p.explode_offset_uv[1]));
    return { part: p, cx: u * S6_MASTER_SHEET_W, cy: v * S6_MASTER_SHEET_H };
  });

  const sorted = [...centers].sort(
    (a, b) => a.part.depth_sort_order - b.part.depth_sort_order,
  );
  ctx.save();
  ctx.scale(sx, sy);
  for (const item of sorted) {
    drawPartIllustration(ctx, item.part, item.cx, item.cy);
  }
  ctx.restore();

  const imageData = ctx.getImageData(0, 0, width, height);
  return { canvas, imageData };
}

export function renderProceduralAssembledSheet(
  capsule: S6UnitCapsule,
  width: number = S6_MASTER_SHEET_W,
  height: number = S6_MASTER_SHEET_H,
): {
  readonly canvas: CanvasLike;
  readonly imageData: ImageData;
} {
  const canvas = createOffscreenOrDomCanvas(width, height);
  const ctx = get2dCtx(canvas);
  ctx.clearRect(0, 0, width, height);

  const sx = width / S6_MASTER_SHEET_W;
  const sy = height / S6_MASTER_SHEET_H;

  const centers = capsule.parts.map((p) => {
    const u = Math.min(0.92, Math.max(0.08, p.leader_anchor_uv[0]));
    const v = Math.min(0.92, Math.max(0.08, p.leader_anchor_uv[1]));
    return { part: p, cx: u * S6_MASTER_SHEET_W, cy: v * S6_MASTER_SHEET_H };
  });

  const sorted = [...centers].sort(
    (a, b) => a.part.depth_sort_order - b.part.depth_sort_order,
  );
  ctx.save();
  ctx.scale(sx, sy);
  for (const item of sorted) {
    drawPartIllustration(ctx, item.part, item.cx, item.cy);
  }
  ctx.restore();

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
    fallbackAssembledSheet = fallbackAssembledSheet;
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

export function prewarmCapsuleBitmapBundle(capsule: S6UnitCapsule): void {
  if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') return;
  try {
    getOrCreateCapsuleBundleSync(capsule);
  } catch {
    // Ignore in non-canvas environments
  }
}

export function previewPaperMultipliedAccent(hex: string, theme: 'studio' | 'codex'): string {
  return multiplyBlendHex(hex, theme === 'codex' ? '#FBF9F4' : '#FFFFFF');
}
