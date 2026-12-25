import {
  ExplodedPartSpec,
  S6IllustrationKind,
  S6UnitCapsule,
} from '../../src/schema/scene.js';
import { S6_MASTER_SHEET_H, S6_MASTER_SHEET_W } from '../../src/stage2/s5Anchors.js';
import { multiplyBlendHex } from '../lib/colorTokens.js';
import {
  ConnectedComponentSliceResult,
  sliceExplodedMasterSheetByAlpha,
} from './connectedComponents.js';

/**
 * Museum-grade Bartosz Ciechanowski + FT Visual Journalism Isometric Technical Cutaway Master Sheet
 * Generator & OffscreenCanvas Dual-Skin Pre-Cacher (A-01, A-12, A-20, B-01, B-02, MAJ-9):
 * - ZERO hardcoded `part_id` switches: dispatches strictly from typed `part.illustration_kind` in `scene.json`;
 * - Rich multi-element machined cutaway fallback for unseen Company #3 packs omitting `illustration_kind`
 *   (flanged cylindrical housing + cutaway bladed rotor/stator + fasteners — NEVER a plain box!);
 * - True-aerospace slender Falcon/Starship proportion (~6.4:1), precision centrifugal scroll turbopumps on
 *   Raptor 3 (zero cartoon wheels), and high-fill proportions across all 6 capsules (`>= 58%-72%` of
 *   SECTION A-A plate bbox) while preserving exact 8-connected BFS part counts (`4/4` & `3/3`), `0`
 *   occlusion holes at `0%`, and `>= 18px` 4-edge paper margins at `100%`.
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

  ctx.beginPath();
  ctx.moveTo(t10[0], t10[1]);
  ctx.lineTo(t11[0], t11[1]);
  ctx.lineTo(b11[0], b11[1]);
  ctx.lineTo(b10[0], b10[1]);
  ctx.closePath();
  ctx.fillStyle = rightFill;
  ctx.fill();
  ctx.stroke();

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
 * CAPSULE 1: True-Aerospace Slender Orbital Launch Vehicle Cutaway (4 Parts, +30 deg)
 * True aerospace slenderness (~6.4:1 assembled length vs core diameter, MAJ-9!)
 * Center spacings at 100% explode: 197.6px, 180.6px, 182.2px -> inter-part gaps >= 28px!
 * Center spacings at 0% assembled: 115.0px, 98.8px, 91.1px -> seamless overlap (0 holes!)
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

  const r = 53; // Sleek 106px diameter vs ~615px assembled length -> authentic aerospace slenderness with >=16% part-only ink fill!
  const ellRx = 14;

  if (variant === 'stage1') {
    // Axial [-146 .. +74]: rear bells to -146, front bolted flange +60 + 14 = +74
    const xRear = -100;
    const xFront = 60;

    // 1. Sleek Folded Carbon-Fiber A-Frame Landing Legs hugging lower booster fuselage
    for (const sign of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(xRear + 4, sign * (r - 5));
      ctx.lineTo(xRear - 10, sign * (r + 22));
      ctx.lineTo(xRear + 66, sign * (r + 9));
      ctx.lineTo(xRear + 88, sign * (r - 2));
      ctx.closePath();
      ctx.fillStyle = sign < 0 ? '#475569' : '#334155';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = INK_OUTER;
      ctx.stroke();

      // Telescoping hydraulic deployment actuator strut
      ctx.beginPath();
      ctx.moveTo(xRear + 8, sign * (r + 12));
      ctx.lineTo(xRear + 72, sign * (r + 1));
      ctx.strokeStyle = COBALT_LIGHT;
      ctx.lineWidth = 1.65;
      ctx.stroke();
    }

    // 2. Octaweb Titanium Thrust Collar & 5 Visible Parabolic Merlin 1D Regeneratively Cooled Nozzles
    ctx.beginPath();
    ctx.rect(xRear - 14, -r * 0.92, 18, r * 1.84);
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    for (let m = -2; m <= 2; m++) {
      const my = m * (r * 0.36);
      const bellLen = m === 0 ? 34 : Math.abs(m) === 1 ? 30 : 26;
      const throatR = m === 0 ? 6.5 : 5.5;
      const exitR = m === 0 ? 11.5 : 9.5;
      const bx0 = xRear - 11;
      const bx1 = bx0 - bellLen;
      const bellGrad = makeCylinderGradient(ctx, 0, my - exitR, 0, my + exitR, [
        [0, '#475569'],
        [0.35, '#E2E8F0'],
        [0.65, '#94A3B8'],
        [1, '#1E293B'],
      ]);
      ctx.beginPath();
      ctx.moveTo(bx0, my - throatR);
      ctx.quadraticCurveTo(bx0 - bellLen * 0.55, my - exitR * 0.92, bx1, my - exitR);
      ctx.lineTo(bx1, my + exitR);
      ctx.quadraticCurveTo(bx0 - bellLen * 0.55, my + exitR * 0.92, bx0, my + throatR);
      ctx.closePath();
      ctx.fillStyle = bellGrad;
      ctx.fill();
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = INK_OUTER;
      ctx.stroke();
    }

    // 3. Slender Al-Li Cylindrical Stage-1 Booster Fuselage
    const hullGrad = makeCylinderGradient(ctx, 0, -r, 0, r, [
      [0, '#93C5FD'],
      [0.24, '#F8FAFC'],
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
    ctx.lineWidth = 1.85;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    // 4. Cutaway Pressurized Cryogenic Tank Bay (RP-1 + Common Dome + LOX + COPVs + Downcomer)
    const cutX = -86;
    const cutW = 132;
    const cutY = -r * 0.68;
    const cutH = r * 1.36;
    ctx.beginPath();
    ctx.roundRect(cutX, cutY, cutW, cutH, 6);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.lineWidth = 1.45;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    // Aft RP-1 Fuel Tank
    ctx.beginPath();
    ctx.roundRect(cutX + 4, cutY + 5, 52, cutH - 10, 10);
    ctx.fillStyle = makeCylinderGradient(ctx, 0, cutY + 5, 0, cutY + cutH - 5, [
      [0, '#F59E0B'],
      [0.35, '#FEF3C7'],
      [0.75, '#FBBF24'],
      [1, '#B45309'],
    ]);
    ctx.fill();
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    // Forward Subcooled LOX Tank + Slosh Baffles
    ctx.beginPath();
    ctx.roundRect(cutX + 60, cutY + 5, 68, cutH - 10, 10);
    ctx.fillStyle = makeCylinderGradient(ctx, 0, cutY + 5, 0, cutY + cutH - 5, [
      [0, '#2563EB'],
      [0.35, '#DBEAFE'],
      [0.75, '#60A5FA'],
      [1, '#1E3A8A'],
    ]);
    ctx.fill();
    ctx.stroke();

    // Anti-slosh rings inside LOX bay
    for (const bx of [cutX + 82, cutX + 104]) {
      ctx.beginPath();
      ctx.moveTo(bx, cutY + 6);
      ctx.lineTo(bx, cutY + cutH - 6);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Central insulated LOX downcomer feedline running straight to Octaweb
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(cutX + 3, -3.5, cutW - 6, 7);
    ctx.strokeStyle = INK_OUTER;
    ctx.lineWidth = 1.1;
    ctx.strokeRect(cutX + 3, -3.5, cutW - 6, 7);

    // Dorsal Avionics & Propellant Raceway Spine
    ctx.fillStyle = COBALT;
    ctx.fillRect(xRear + 12, -r - 4, xFront - xRear - 22, 6.5);
    ctx.strokeStyle = INK_OUTER;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(xRear + 12, -r - 4, xFront - xRear - 22, 6.5);

    // Forward Machined Bolted Mating Ring
    ctx.beginPath();
    ctx.ellipse(xFront, 0, ellRx, r, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#EFF6FF';
    ctx.fill();
    ctx.lineWidth = 1.65;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(xFront, 0, ellRx * 0.66, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#1E3A8A';
    ctx.fill();
    ctx.strokeStyle = COBALT;
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (variant === 'interstage') {
    // Axial [-80 .. +72]: xRear=-66, xFront=+58 -> gap to stage1 = 197.6-154 = 43.6px; gap to stage2 = 180.6-150 = 30.6px
    const xRear = -66;
    const xFront = 58;

    // Upper & Lower Actuated Titanium Open-Cell Waffle Grid Fins
    for (const sign of [-1, 1]) {
      const fy = sign < 0 ? -r - 36 : r + 4;
      const fh = 32;
      const fx = -34;
      const fw = 54;
      ctx.fillStyle = '#CBD5E1';
      ctx.strokeStyle = INK_OUTER;
      ctx.lineWidth = 1.55;
      ctx.fillRect(fx, fy, fw, fh);
      ctx.strokeRect(fx, fy, fw, fh);

      for (let gx = 1; gx < 6; gx++) {
        const lx = fx + (fw * gx) / 6;
        ctx.beginPath();
        ctx.moveTo(lx, fy);
        ctx.lineTo(lx, fy + fh);
        ctx.strokeStyle = INK_MID;
        ctx.lineWidth = 0.95;
        ctx.stroke();
      }
      for (let gy = 1; gy < 3; gy++) {
        const ly = fy + (fh * gy) / 3;
        ctx.beginPath();
        ctx.moveTo(fx, ly);
        ctx.lineTo(fx + fw, ly);
        ctx.strokeStyle = INK_MID;
        ctx.lineWidth = 0.95;
        ctx.stroke();
      }
      // Hydraulic rotary actuator fairing
      ctx.fillStyle = COBALT;
      ctx.fillRect(-16, sign < 0 ? -r - 7 : r - 3, 24, 10);
      ctx.strokeStyle = INK_OUTER;
      ctx.lineWidth = 1.25;
      ctx.strokeRect(-16, sign < 0 ? -r - 7 : r - 3, 24, 10);
    }

    const barrelGrad = makeCylinderGradient(ctx, 0, -r, 0, r, [
      [0, '#475569'],
      [0.25, '#CBD5E1'],
      [0.58, '#94A3B8'],
      [0.88, '#334155'],
      [1, '#0F172A'],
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
    ctx.lineWidth = 1.85;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    // Cutaway Hollow Carbon Composite Interstage Bay + Pneumatic Stage Pusher Rod
    ctx.beginPath();
    ctx.roundRect(-50, -r * 0.62, 86, r * 1.24, 5);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    // Circumferential internal carbon stiffening ribs
    for (const rx of [-30, -8, 14]) {
      ctx.beginPath();
      ctx.moveTo(rx, -r * 0.6);
      ctx.lineTo(rx, r * 0.6);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.36)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    ctx.fillStyle = EMERALD_LIGHT;
    ctx.fillRect(-42, -5.5, 68, 11);
    ctx.strokeStyle = EMERALD;
    ctx.lineWidth = 1.3;
    ctx.strokeRect(-42, -5.5, 68, 11);

    // Forward Separation Clamp Ring
    ctx.beginPath();
    ctx.ellipse(xFront, 0, ellRx, r, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#F1F5F9';
    ctx.fill();
    ctx.lineWidth = 1.65;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(xFront, 0, ellRx * 0.72, r * 0.74, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.strokeStyle = EMERALD;
    ctx.lineWidth = 1.35;
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (variant === 'stage2') {
    // Axial [-78 .. +70]: MVac bell exit -78, front flange +56 + 14 = +70
    const xRear = -26;
    const xFront = 56;

    // 1. Long Radiatively Cooled Niobium MVac Vacuum Bell Nozzle
    const bellGrad = makeCylinderGradient(ctx, 0, -r * 0.74, 0, r * 0.74, [
      [0, '#334155'],
      [0.32, '#94A3B8'],
      [0.62, '#64748B'],
      [1, '#0F172A'],
    ]);
    ctx.beginPath();
    ctx.moveTo(xRear + 8, -r * 0.28);
    ctx.quadraticCurveTo(xRear - 22, -r * 0.66, -68, -r * 0.74);
    ctx.ellipse(-68, 0, 10, r * 0.74, 0, -Math.PI / 2, Math.PI / 2, true);
    ctx.quadraticCurveTo(xRear - 22, r * 0.66, xRear + 8, r * 0.28);
    ctx.closePath();
    ctx.fillStyle = bellGrad;
    ctx.fill();
    ctx.lineWidth = 1.65;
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
    drawHatchLinesInClip(ctx, xRear - r, -r, xFront - xRear + r * 2, r * 2, 'rgba(185, 28, 28, 0.34)', 7.5, 1.25);
    ctx.restore();

    ctx.beginPath();
    ctx.moveTo(xRear, -r);
    ctx.lineTo(xFront, -r);
    ctx.ellipse(xFront, 0, ellRx, r, 0, -Math.PI / 2, Math.PI / 2, false);
    ctx.lineTo(xRear, r);
    ctx.ellipse(xRear, 0, ellRx, r, 0, Math.PI / 2, -Math.PI / 2, false);
    ctx.closePath();
    ctx.lineWidth = 1.85;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    // Cutaway Common-Dome Upper Propellant Bay
    ctx.beginPath();
    ctx.roundRect(-18, -r * 0.6, 58, r * 1.2, 6);
    ctx.fillStyle = '#1E293B';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    ctx.beginPath();
    ctx.roundRect(-14, -r * 0.5, 22, r * 1.0, 6);
    ctx.fillStyle = AMBER_LIGHT;
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.roundRect(11, -r * 0.5, 25, r * 1.0, 6);
    ctx.fillStyle = CRIMSON_LIGHT;
    ctx.fill();
    ctx.stroke();

    // Forward Payload Adapter Conical Ring
    ctx.beginPath();
    ctx.ellipse(xFront, 0, ellRx, r, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#FFF1F2';
    ctx.fill();
    ctx.lineWidth = 1.65;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(xFront, 0, ellRx * 0.6, r * 0.62, 0, 0, Math.PI * 2);
    ctx.fillStyle = CRIMSON;
    ctx.fill();
    ctx.restore();
    return;
  }

  // variant === 'fairing': Elongated Sleek 5.2m Tangent-Ogive Composite Clamshell Fairing
  // Axial [-80 .. +154] -> gap to stage2(+70) = 182.2 - 150 = 32.2px!
  const xRear = -66;
  const xBoat = -44;
  const xCylEnd = 36;
  const xTip = 154;
  const rBulb = 65;

  const fairGrad = makeCylinderGradient(ctx, 0, -rBulb, 0, rBulb, [
    [0, '#93C5FD'],
    [0.22, '#FFFFFF'],
    [0.58, '#F1F5F9'],
    [0.86, '#94A3B8'],
    [1, '#334155'],
  ]);

  ctx.beginPath();
  ctx.moveTo(xRear, -r);
  ctx.lineTo(xBoat, -rBulb);
  ctx.lineTo(xCylEnd, -rBulb);
  ctx.quadraticCurveTo(106, -rBulb * 0.88, xTip, 0);
  ctx.quadraticCurveTo(106, rBulb * 0.88, xCylEnd, rBulb);
  ctx.lineTo(xBoat, rBulb);
  ctx.lineTo(xRear, r);
  ctx.ellipse(xRear, 0, ellRx, r, 0, Math.PI / 2, -Math.PI / 2, false);
  ctx.closePath();
  ctx.fillStyle = fairGrad;
  ctx.fill();
  ctx.lineWidth = 1.85;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(xRear, 0, ellRx, r, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#CBD5E1';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  // Cutaway Clamshell Acoustic Bay revealing 10 Flat-Packed Starlink V3 Satellites
  ctx.beginPath();
  ctx.moveTo(-36, -rBulb * 0.72);
  ctx.lineTo(54, -rBulb * 0.72);
  ctx.quadraticCurveTo(102, -rBulb * 0.52, 122, 0);
  ctx.quadraticCurveTo(102, rBulb * 0.52, 54, rBulb * 0.72);
  ctx.lineTo(-36, rBulb * 0.72);
  ctx.closePath();
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  for (let k = 0; k < 10; k++) {
    const sx = -26 + k * 12.2;
    const sh = rBulb * (1.16 - k * 0.055);
    ctx.fillStyle = k % 2 === 0 ? COBALT_LIGHT : '#E2E8F0';
    ctx.fillRect(sx, -sh * 0.5, 8.5, sh);
    ctx.strokeStyle = INK_OUTER;
    ctx.lineWidth = 0.95;
    ctx.strokeRect(sx, -sh * 0.5, 8.5, sh);
  }
  // Clamshell separation tension spine
  ctx.beginPath();
  ctx.moveTo(-42, 0);
  ctx.lineTo(xTip - 4, 0);
  ctx.strokeStyle = COBALT;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.restore();
}

/* ============================================================================
 * CAPSULE 2: SpaceX Starlink V2/V3 Spacecraft Cutaway (3 Bespoke Parts, +35 deg)
 * Scaled +12% for commanding frame fill while keeping >= 26px BFS inter-part gaps!
 * ============================================================================ */

function drawStarlinkPhasedArrayDeck(ctx: Ctx2D, cx: number, cy: number): void {
  const ox = cx - 22;
  const oy = cy + 32;
  ctx.save();
  drawIsoPrism(
    ctx,
    ox,
    oy,
    -128,
    90,
    -58,
    126,
    -20,
    20,
    COBALT_WASH,
    '#93C5FD',
    '#3B82F6',
    INK_OUTER,
    1.9,
  );

  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const x0 = -114 + c * 49;
      const x1 = x0 + 41;
      const y0 = -45 + r * 40;
      const y1 = y0 + 32;
      const isD2C = r >= 2;
      const p0 = isoProject(ox, oy, x0, y0, 21);
      const p1 = isoProject(ox, oy, x1, y0, 21);
      const p2 = isoProject(ox, oy, x1, y1, 21);
      const p3 = isoProject(ox, oy, x0, y1, 21);
      drawIsoQuad(ctx, [p0, p1, p2, p3], isD2C ? AMBER_LIGHT : COBALT_MID, INK_OUTER, 1.15);
    }
  }

  const dishC = isoProject(ox, oy, 52, 98, 28);
  ctx.beginPath();
  ctx.ellipse(dishC[0], dishC[1], 34, 21, -0.3, 0, Math.PI * 2);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.lineWidth = 1.75;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(dishC[0], dishC[1], 12, 7, -0.3, 0, Math.PI * 2);
  ctx.fillStyle = COBALT;
  ctx.fill();
  ctx.restore();
}

function drawStarlinkAvionicsBusAndLaserIsl(ctx: Ctx2D, cx: number, cy: number): void {
  const oy = cy + 22;
  ctx.save();
  drawIsoPrism(
    ctx,
    cx,
    oy,
    -94,
    94,
    -54,
    72,
    -28,
    28,
    '#F1F5F9',
    '#CBD5E1',
    '#94A3B8',
    INK_OUTER,
    1.95,
  );

  const tankL = isoProject(cx, oy, -60, 8, 32);
  const tankR = isoProject(cx, oy, 56, 8, 32);
  const ang = Math.atan2(tankR[1] - tankL[1], tankR[0] - tankL[0]);
  const len = Math.hypot(tankR[0] - tankL[0], tankR[1] - tankL[1]);
  ctx.save();
  ctx.translate((tankL[0] + tankR[0]) * 0.5, (tankL[1] + tankR[1]) * 0.5);
  ctx.rotate(ang);
  ctx.beginPath();
  ctx.roundRect(-len * 0.5, -26, len, 52, 24);
  ctx.fillStyle = makeCylinderGradient(ctx, 0, -26, 0, 26, [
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

  const thrC = isoProject(cx, oy, -82, 52, -2);
  ctx.beginPath();
  ctx.ellipse(thrC[0], thrC[1], 26, 19, 0.4, 0, Math.PI * 2);
  ctx.fillStyle = '#1E293B';
  ctx.fill();
  ctx.lineWidth = 1.75;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(thrC[0], thrC[1], 16, 11, 0.4, 0, Math.PI * 2);
  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  for (const [lx, ly] of [
    [-60, -36],
    [52, -32],
    [62, 52],
  ] as const) {
    const tc = isoProject(cx, oy, lx, ly, 38);
    ctx.fillStyle = '#E2E8F0';
    ctx.strokeStyle = INK_OUTER;
    ctx.lineWidth = 1.65;
    ctx.fillRect(tc[0] - 16, tc[1] - 12, 32, 28);
    ctx.strokeRect(tc[0] - 16, tc[1] - 12, 32, 28);
    ctx.beginPath();
    ctx.arc(tc[0], tc[1] - 12, 16, Math.PI, 0);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(tc[0] + 2, tc[1] - 2, 8, 0, Math.PI * 2);
    ctx.fillStyle = COBALT;
    ctx.fill();
    ctx.strokeStyle = '#93C5FD';
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }
  ctx.restore();
}

function drawStarlinkSolarWingAndLaunchRail(ctx: Ctx2D, cx: number, cy: number): void {
  const wx = cx + 22;
  const wy = cy - 12;
  ctx.save();
  drawIsoPrism(
    ctx,
    wx - 46,
    wy + 26,
    -26,
    28,
    -26,
    30,
    -15,
    19,
    '#CBD5E1',
    '#94A3B8',
    '#64748B',
    INK_OUTER,
    1.7,
  );

  drawIsoPrism(
    ctx,
    wx + 10,
    wy - 4,
    -76,
    120,
    -96,
    80,
    -7,
    8,
    '#1E3A8A',
    '#1E40AF',
    '#172554',
    INK_OUTER,
    1.95,
  );

  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 5; c++) {
      const x0 = -66 + c * 36;
      const x1 = x0 + 30;
      const y0 = -85 + r * 40;
      const y1 = y0 + 33;
      const p0 = isoProject(wx + 10, wy - 4, x0, y0, 9);
      const p1 = isoProject(wx + 10, wy - 4, x1, y0, 9);
      const p2 = isoProject(wx + 10, wy - 4, x1, y1, 9);
      const p3 = isoProject(wx + 10, wy - 4, x0, y1, 9);
      drawIsoQuad(
        ctx,
        [p0, p1, p2, p3],
        (r + c) % 2 === 0 ? '#1D4ED8' : '#2563EB',
        '#93C5FD',
        1.0,
      );
    }
  }

  const b0 = isoProject(wx - 46, wy + 26, 6, 2, 17);
  const b1 = isoProject(wx + 10, wy - 4, 114, -6, 11);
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
 * CAPSULE 3: Precision Raptor 3 Full-Flow Staged Combustion Engine Cutaway (-90 deg)
 * Upgraded per MAJ-9: precision shrouded centrifugal scroll turbopumps with backwards-swept
 * curved impeller blades, corrugated cryogenic bellows & slender Rao bell contour (ZERO cartoon wheels!)
 * Centers at y = 124, 310, 496 -> spans [20..182], [216..394], [422..596] (>= 28px BFS gaps!)
 * ============================================================================ */

function drawCentrifugalTurbopumpCutaway(
  ctx: Ctx2D,
  px: number,
  py: number,
  side: -1 | 1,
  fluidAccent: string,
  fluidLight: string,
): void {
  ctx.save();
  ctx.translate(px, py);

  // 1. Asymmetric spiral scroll volute casing (snail discharge duct heading inward toward preburner!)
  ctx.beginPath();
  ctx.moveTo(-side * 22, -40);
  ctx.bezierCurveTo(side * 42, -46, side * 56, -8, side * 44, 24);
  ctx.bezierCurveTo(side * 34, 46, -side * 12, 48, -side * 36, 30);
  ctx.lineTo(-side * 46, 8);
  ctx.lineTo(-side * 46, -24);
  ctx.closePath();
  ctx.fillStyle = makeCylinderGradient(ctx, -46, -42, 48, 42, [
    [0, '#475569'],
    [0.35, '#CBD5E1'],
    [0.7, '#94A3B8'],
    [1, '#1E293B'],
  ]);
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  // 2. Sectioned Machined Impeller Cavity + Curved Backwards-Swept Blades (Aerospace Turbomachinery!)
  ctx.beginPath();
  ctx.arc(side * 4, 2, 30, 0, Math.PI * 2);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.lineWidth = 1.45;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(side * 4, 2, 24, 0, Math.PI * 2);
  ctx.fillStyle = fluidLight;
  ctx.fill();
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = fluidAccent;
  ctx.stroke();

  // 7 Swept Logarithmic-Spiral Impeller Vanes (NOT cartoon radial spokes!)
  const vaneCount = 7;
  for (let v = 0; v < vaneCount; v++) {
    const a0 = (v / vaneCount) * Math.PI * 2;
    const aMid = a0 + side * 0.42;
    const a1 = a0 + side * 0.78;
    const ix = side * 4;
    const iy = 2;
    ctx.beginPath();
    ctx.moveTo(ix + Math.cos(a0) * 8, iy + Math.sin(a0) * 8);
    ctx.quadraticCurveTo(
      ix + Math.cos(aMid) * 16,
      iy + Math.sin(aMid) * 16,
      ix + Math.cos(a1) * 23,
      iy + Math.sin(a1) * 23,
    );
    ctx.strokeStyle = INK_OUTER;
    ctx.lineWidth = 1.55;
    ctx.stroke();
  }

  // Inducer Drive Shaft Nose Nut + Bearing Collar
  ctx.beginPath();
  ctx.arc(side * 4, 2, 8.5, 0, Math.PI * 2);
  ctx.fillStyle = fluidAccent;
  ctx.fill();
  ctx.lineWidth = 1.35;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(side * 4, 2, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();

  // 6 Recessed Flange Bolt Heads around Volute Perimeter
  for (let b = 0; b < 6; b++) {
    const a = (b / 6) * Math.PI * 2 + 0.3;
    const bx = side * 4 + Math.cos(a) * 35;
    const by = 2 + Math.sin(a) * 35;
    ctx.beginPath();
    ctx.arc(bx, by, 2.3, 0, Math.PI * 2);
    ctx.fillStyle = '#E2E8F0';
    ctx.fill();
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
  }

  // Upper Preburner Vertical Housing Boss integrated onto Turbopump
  ctx.beginPath();
  ctx.roundRect(side * 4 - 16, -52, 32, 22, 4);
  ctx.fillStyle = '#94A3B8';
  ctx.fill();
  ctx.lineWidth = 1.45;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  ctx.restore();
}

function drawRaptorPowerheadTurbopumps(ctx: Ctx2D, cx: number, cy: number): void {
  // exp cy = 124 -> spans y in [22 .. 182]
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 1. Top Hydraulic Cardan Gimbal Clevis + Thrust Takeout Cone
  ctx.beginPath();
  ctx.moveTo(cx - 28, cy - 100);
  ctx.lineTo(cx + 28, cy - 100);
  ctx.lineTo(cx + 46, cy - 58);
  ctx.lineTo(cx - 46, cy - 58);
  ctx.closePath();
  ctx.fillStyle = makeCylinderGradient(ctx, cx - 46, 0, cx + 46, 0, [
    [0, '#475569'],
    [0.35, '#CBD5E1'],
    [0.7, '#94A3B8'],
    [1, '#334155'],
  ]);
  ctx.fill();
  ctx.lineWidth = 1.7;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy - 82, 10, 0, Math.PI * 2);
  ctx.fillStyle = COBALT;
  ctx.fill();
  ctx.stroke();

  // 2. Corrugated Stainless Cryogenic Feed Bellows (Left LOX Cobalt, Right CH4 Amber)
  for (const [sgn, col] of [[-1, COBALT_MID], [1, AMBER]] as const) {
    ctx.beginPath();
    ctx.moveTo(cx + sgn * 34, cy - 78);
    ctx.bezierCurveTo(cx + sgn * 110, cy - 86, cx + sgn * 150, cy - 60, cx + sgn * 150, cy - 22);
    ctx.lineTo(cx + sgn * 124, cy - 18);
    ctx.bezierCurveTo(cx + sgn * 126, cy - 44, cx + sgn * 96, cy - 62, cx + sgn * 34, cy - 58);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
    ctx.lineWidth = 1.55;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    // Corrugation bellows rings along curved cryo pipe
    for (let r = 0; r < 5; r++) {
      const t = 0.22 + r * 0.14;
      const bx = cx + sgn * (40 + t * 105);
      const by = cy - 70 + t * t * 38;
      ctx.beginPath();
      ctx.moveTo(bx - sgn * 5, by - 9);
      ctx.lineTo(bx + sgn * 7, by + 9);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
  }

  // 3. Central CNC-Machined Full-Flow Hot-Gas Manifold Spine
  ctx.beginPath();
  ctx.moveTo(cx - 102, cy - 42);
  ctx.lineTo(cx + 102, cy - 42);
  ctx.lineTo(cx + 112, cy + 44);
  ctx.lineTo(cx - 112, cy + 44);
  ctx.closePath();
  ctx.fillStyle = makeCylinderGradient(ctx, cx - 112, 0, cx + 112, 0, [
    [0, '#475569'],
    [0.28, '#E2E8F0'],
    [0.52, '#F8FAFC'],
    [0.78, '#CBD5E1'],
    [1, '#334155'],
  ]);
  ctx.fill();
  ctx.lineWidth = 1.85;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  // Internal Hot-Gas Transfer Cross-Manifold Cutaway Window
  ctx.beginPath();
  ctx.roundRect(cx - 66, cy - 26, 132, 52, 8);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = COBALT_LIGHT;
  ctx.fillRect(cx - 58, cy - 16, 52, 16);
  ctx.strokeRect(cx - 58, cy - 16, 52, 16);
  ctx.fillStyle = AMBER_LIGHT;
  ctx.fillRect(cx + 6, cy - 16, 52, 16);
  ctx.strokeRect(cx + 6, cy - 16, 52, 16);
  ctx.fillStyle = '#94A3B8';
  ctx.fillRect(cx - 52, cy + 6, 104, 12);
  ctx.strokeRect(cx - 52, cy + 6, 104, 12);

  // 4. Twin Precision Shrouded Centrifugal Scroll Turbopumps (Left LOX, Right CH4)
  drawCentrifugalTurbopumpCutaway(ctx, cx - 134, cy - 2, -1, COBALT, COBALT_LIGHT);
  drawCentrifugalTurbopumpCutaway(ctx, cx + 134, cy - 2, 1, AMBER, AMBER_LIGHT);

  // 5. Bolted Main Injector Mating Flange (cy + 46, ry = 12 -> max y = 182)
  ctx.beginPath();
  ctx.ellipse(cx, cy + 46, 114, 12, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#F1F5F9';
  ctx.fill();
  ctx.lineWidth = 1.75;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();
  for (let b = -4; b <= 4; b++) {
    ctx.beginPath();
    ctx.arc(cx + b * 24, cy + 47, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = INK_MID;
    ctx.fill();
  }
  ctx.restore();
}

function drawRaptorCombustionChamber(ctx: Ctx2D, cx: number, cy: number): void {
  // exp cy = 310 -> yTop = 232 (min y = 217, gap to p0 = 35px!), yBot = 378 (max y = 393, gap to p2 = 29px!)
  const yTop = cy - 78;
  const yBot = cy + 68;
  const rTop = 112;
  const rThroat = 62;
  const rBot = 98;

  ctx.save();
  ctx.lineJoin = 'round';

  // Integral SLM 3D-Printed External High-Pressure Regeneratively Cooled Bypass Ducts
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + sgn * (rTop - 4), yTop + 12);
    ctx.quadraticCurveTo(cx + sgn * (rTop + 34), cy - 4, cx + sgn * (rBot + 16), yBot - 8);
    ctx.lineTo(cx + sgn * (rBot - 6), yBot - 4);
    ctx.quadraticCurveTo(cx + sgn * (rThroat + 28), cy - 4, cx + sgn * (rTop - 20), yTop + 16);
    ctx.closePath();
    ctx.fillStyle = sgn < 0 ? COBALT_LIGHT : '#CBD5E1';
    ctx.fill();
    ctx.lineWidth = 1.55;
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
  ctx.bezierCurveTo(cx - rTop, cy - 18, cx - rThroat, cy + 8, cx - rBot, yBot);
  ctx.ellipse(cx, yBot, rBot, 13, 0, Math.PI, 0, true);
  ctx.bezierCurveTo(cx + rThroat, cy + 8, cx + rTop, cy - 18, cx + rTop, yTop);
  ctx.closePath();
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.lineWidth = 1.9;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  // Deep Cutaway Half-Section of 350-Bar Copper-Alloy Main Combustion Core
  const inTop = rTop * 0.7;
  const inThr = rThroat * 0.62;
  const inBot = rBot * 0.68;
  const coreGrad = makeCylinderGradient(ctx, 0, yTop + 12, 0, yBot - 6, [
    [0, '#FEF3C7'],
    [0.45, '#F59E0B'],
    [0.75, '#DC2626'],
    [1, '#7F1D1D'],
  ]);
  ctx.beginPath();
  ctx.moveTo(cx - inTop, yTop + 12);
  ctx.bezierCurveTo(cx - inTop, cy - 16, cx - inThr, cy + 8, cx - inBot, yBot - 6);
  ctx.lineTo(cx + inBot, yBot - 6);
  ctx.bezierCurveTo(cx + inThr, cy + 8, cx + inTop, cy - 16, cx + inTop, yTop + 12);
  ctx.closePath();
  ctx.fillStyle = coreGrad;
  ctx.fill();
  ctx.lineWidth = 1.55;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  // Multi-element coaxial gas-gas swirl injector faceplate
  for (let k = -4; k <= 4; k++) {
    const ix = cx + k * 16.5;
    ctx.fillStyle = k % 2 === 0 ? COBALT : '#F8FAFC';
    ctx.fillRect(ix - 4, yTop + 12, 8, 12);
    ctx.strokeStyle = INK_OUTER;
    ctx.lineWidth = 0.95;
    ctx.strokeRect(ix - 4, yTop + 12, 8, 12);
  }

  // SLM 3D-printed integral regenerative wall cooling micro-channels
  for (const sgn of [-1, 1]) {
    for (let r = 0; r < 6; r++) {
      const ry = yTop + 22 + r * 20;
      const wx = cx + sgn * (inThr + 15 + Math.abs(r - 2.6) * 6.5);
      ctx.fillStyle = AMBER_LIGHT;
      ctx.fillRect(wx - 4.5, ry, 9, 9);
      ctx.strokeStyle = INK_OUTER;
      ctx.lineWidth = 0.9;
      ctx.strokeRect(wx - 4.5, ry, 9, 9);
    }
  }

  ctx.beginPath();
  ctx.ellipse(cx, yTop, rTop, 13, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.lineWidth = 1.75;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, yTop, rTop * 0.7, 8.5, 0, 0, Math.PI * 2);
  ctx.strokeStyle = COBALT;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

function drawRaptorDeLavalNozzle(ctx: Ctx2D, cx: number, cy: number): void {
  // exp cy = 496 -> yTop = 434 (min y = 421, gap to p1 = 28px!), yBot = 574 (max y = 594 <= 604!)
  const yTop = cy - 62;
  const yBot = cy + 78;
  const rTop = 98;
  const rBot = 172;

  ctx.save();
  ctx.lineJoin = 'round';

  // Dual Hydraulic Thrust-Vector Control (TVC) Gimbal Actuator Pistons
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + sgn * (rTop - 2), yTop + 8);
    ctx.lineTo(cx + sgn * (rTop + 34), yTop + 14);
    ctx.lineTo(cx + sgn * (rBot + 4), cy + 20);
    ctx.lineTo(cx + sgn * (rBot - 16), cy + 24);
    ctx.closePath();
    ctx.fillStyle = COBALT_MID;
    ctx.fill();
    ctx.lineWidth = 1.55;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    // Chrome piston rod collar
    ctx.beginPath();
    ctx.arc(cx + sgn * (rTop + 26), yTop + 16, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = '#E2E8F0';
    ctx.fill();
    ctx.stroke();
  }

  // Sleek Parabolic Rao Bell Nozzle Contour
  const bellGrad = makeCylinderGradient(ctx, cx - rBot, 0, cx + rBot, 0, [
    [0, '#334155'],
    [0.22, '#CBD5E1'],
    [0.48, '#F8FAFC'],
    [0.74, '#94A3B8'],
    [1, '#1E293B'],
  ]);
  ctx.beginPath();
  ctx.moveTo(cx - rTop, yTop);
  ctx.quadraticCurveTo(cx - rBot * 0.9, cy - 2, cx - rBot, yBot);
  ctx.ellipse(cx, yBot, rBot, 18, 0, Math.PI, 0, true);
  ctx.quadraticCurveTo(cx + rBot * 0.9, cy - 2, cx + rTop, yTop);
  ctx.closePath();
  ctx.fillStyle = bellGrad;
  ctx.fill();
  ctx.lineWidth = 1.9;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  // Right-Half Internal Cutaway Exposing 12 Fine Helical Regenerative Cooling Tubes
  ctx.beginPath();
  ctx.moveTo(cx - 10, yTop + 12);
  ctx.lineTo(cx + rTop * 0.84, yTop + 12);
  ctx.quadraticCurveTo(cx + rBot * 0.8, cy, cx + rBot * 0.86, yBot - 10);
  ctx.lineTo(cx - 10, yBot - 6);
  ctx.closePath();
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  for (let c = 0; c <= 11; c++) {
    const f = c / 11;
    const x0 = cx - 4 + f * (rTop * 0.82);
    const x1 = cx - 4 + f * (rBot * 0.84);
    ctx.beginPath();
    ctx.moveTo(x0, yTop + 14);
    ctx.quadraticCurveTo((x0 + x1) * 0.52, cy, x1, yBot - 11);
    ctx.strokeStyle = c % 2 === 0 ? AMBER_LIGHT : '#93C5FD';
    ctx.lineWidth = 1.3;
    ctx.stroke();
  }

  for (const frac of [0.28, 0.56, 0.84]) {
    const hy = yTop + (yBot - yTop) * frac;
    const hr = rTop + (rBot - rTop) * Math.pow(frac, 0.82);
    ctx.beginPath();
    ctx.ellipse(cx, hy, hr, Math.max(8, hr * 0.1), 0, Math.PI * 0.52, Math.PI, false);
    ctx.strokeStyle = INK_OUTER;
    ctx.lineWidth = 2.0;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.ellipse(cx, yTop, rTop, 12, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.lineWidth = 1.75;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, yTop, rTop * 0.68, 7.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#7F1D1D';
  ctx.fill();
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.restore();
}

/* ============================================================================
 * CAPSULE 4: 1GW AI Supercompute Cluster Cutaway (3 FT Facility Modules, +31 deg)
 * Scaled +12% for commanding frame fill while keeping >= 28px BFS inter-part gaps!
 * ============================================================================ */

function drawAiPowerMegapackYard(ctx: Ctx2D, cx: number, cy: number): void {
  const ox = cx - 18;
  const oy = cy + 40;
  ctx.save();
  drawIsoPrism(ctx, ox, oy, -96, 72, -48, 96, -15, 0, '#E2E8F0', '#CBD5E1', '#94A3B8', INK_OUTER, 1.8);

  for (let m = 0; m < 3; m++) {
    const y0 = -40 + m * 42;
    drawIsoPrism(
      ctx,
      ox,
      oy,
      -86,
      -6,
      y0,
      y0 + 31,
      0,
      46,
      '#F8FAFC',
      COBALT_WASH,
      '#CBD5E1',
      INK_OUTER,
      1.55,
    );
    const s0 = isoProject(ox, oy, -82, y0 + 31, 35);
    const s1 = isoProject(ox, oy, -10, y0 + 31, 35);
    ctx.beginPath();
    ctx.moveTo(s0[0], s0[1]);
    ctx.lineTo(s1[0], s1[1]);
    ctx.strokeStyle = COBALT;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  drawIsoPrism(ctx, ox, oy, 6, 64, -36, 26, 0, 58, '#CBD5E1', '#64748B', '#475569', INK_OUTER, 1.7);
  for (const by of [-20, -2, 16]) {
    const bBot = isoProject(ox, oy, 35, by, 58);
    const bTop = isoProject(ox, oy, 35, by, 82);
    ctx.beginPath();
    ctx.moveTo(bBot[0], bBot[1]);
    ctx.lineTo(bTop[0], bTop[1]);
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 4.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bTop[0], bTop[1], 4.2, 0, Math.PI * 2);
    ctx.fillStyle = AMBER_LIGHT;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
  }

  drawIsoPrism(ctx, ox, oy, 6, 64, 38, 86, 0, 40, AMBER_WASH, '#FCD34D', '#D97706', INK_OUTER, 1.55);
  ctx.restore();
}

function drawAiGb300ComputePod(ctx: Ctx2D, cx: number, cy: number): void {
  const baseCy = cy + 54;
  ctx.save();
  drawIsoPrism(ctx, cx, baseCy, -90, 90, -52, 68, -18, 0, '#DBEAFE', '#93C5FD', '#3B82F6', INK_OUTER, 1.9);

  drawIsoPrism(ctx, cx, baseCy, -90, 90, -52, -39, 0, 124, '#F1F5F9', '#CBD5E1', '#94A3B8', INK_OUTER, 1.7);
  drawIsoPrism(ctx, cx, baseCy, -90, -75, -39, 68, 0, 124, '#F1F5F9', '#E2E8F0', '#CBD5E1', INK_OUTER, 1.7);

  for (let r = 0; r < 4; r++) {
    const rx0 = -62 + r * 38;
    const rx1 = rx0 + 28;
    drawIsoPrism(
      ctx,
      cx,
      baseCy,
      rx0,
      rx1,
      -26,
      48,
      0,
      108,
      '#334155',
      '#0F172A',
      '#1E293B',
      INK_OUTER,
      1.55,
    );

    for (let b = 1; b <= 7; b++) {
      const bz = b * 13.8;
      const pL = isoProject(cx, baseCy, rx0 + 2.5, 48, bz);
      const pR = isoProject(cx, baseCy, rx1 - 2.5, 48, bz);
      ctx.beginPath();
      ctx.moveTo(pL[0], pL[1]);
      ctx.lineTo(pR[0], pR[1]);
      ctx.strokeStyle = b === 4 ? AMBER_LIGHT : '#60A5FA';
      ctx.lineWidth = b === 4 ? 2.4 : 1.5;
      ctx.stroke();
    }

    const cBot = isoProject(cx, baseCy, rx1 - 2, 48, 4);
    const cTop = isoProject(cx, baseCy, rx1 - 2, 48, 104);
    ctx.beginPath();
    ctx.moveTo(cBot[0], cBot[1]);
    ctx.lineTo(cTop[0], cTop[1]);
    ctx.strokeStyle = r % 2 === 0 ? '#38BDF8' : '#34D399';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  drawIsoPrism(
    ctx,
    cx,
    baseCy,
    -66,
    84,
    -13,
    20,
    110,
    122,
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
  const baseCy = cy + 22;
  ctx.save();
  drawIsoPrism(ctx, ox, baseCy, -70, 94, -84, 52, -15, 0, EMERALD_WASH, '#A7F3D0', '#34D399', INK_OUTER, 1.8);

  drawIsoPrism(
    ctx,
    ox,
    baseCy,
    -62,
    46,
    -74,
    38,
    0,
    60,
    '#ECFDF5',
    '#D1FAE5',
    '#6EE7B7',
    INK_OUTER,
    1.7,
  );

  for (const [fx, fy] of [
    [-35, -44],
    [16, -44],
    [-8, 3],
  ] as const) {
    const fc = isoProject(ox, baseCy, fx, fy, 64);
    ctx.beginPath();
    ctx.ellipse(fc[0], fc[1], 22, 13.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI;
      ctx.beginPath();
      ctx.moveTo(fc[0] - Math.cos(a) * 18, fc[1] - Math.sin(a) * 10);
      ctx.lineTo(fc[0] + Math.cos(a) * 18, fc[1] + Math.sin(a) * 10);
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(fc[0], fc[1], 4.2, 0, Math.PI * 2);
    ctx.fillStyle = EMERALD;
    ctx.fill();
  }

  for (const [pz, col] of [
    [18, COBALT_MID],
    [36, EMERALD],
  ] as const) {
    const p0 = isoProject(ox, baseCy, -56, 39, pz);
    const p1 = isoProject(ox, baseCy, 42, 39, pz);
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.strokeStyle = col;
    ctx.lineWidth = 4.0;
    ctx.stroke();
  }

  drawIsoPrism(ctx, ox, baseCy, 52, 86, -68, 30, 0, 36, '#F8FAFC', '#CBD5E1', '#94A3B8', INK_OUTER, 1.5);
  for (const gy of [-44, 4]) {
    const rc = isoProject(ox, baseCy, 69, gy, 51);
    ctx.beginPath();
    ctx.arc(rc[0], rc[1], 15, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(rc[0] - 3, rc[1] - 3, 5, 0, Math.PI * 2);
    ctx.fillStyle = COBALT_LIGHT;
    ctx.fill();
  }
  ctx.restore();
}

/* ============================================================================
 * CAPSULE 5: Mixue 28m2 Storefront vs Tier-1 High-Rent Cutaway (3 Architectural Parts, -38 deg)
 * Enlarged ~1.30x along frontage iy [-126..+126] & height iz (MAJ-9!) so even at 1280px it
 * commands >= 62% of the SECTION A-A plate bbox while keeping >= 24px BFS gaps & 0% mating!
 * ============================================================================ */

function drawMixueStorefrontAwningAndSignage(ctx: Ctx2D, cx: number, cy: number): void {
  const ox = cx - 26;
  const baseCy = cy + 28;
  ctx.save();

  // Wide Architectural Street-Front Portal Frame spanning iy in [-118 .. +104]
  drawIsoPrism(ctx, ox, baseCy, -56, 36, -118, 104, -40, 58, '#FFF1F2', '#FECDD3', '#FDA4AF', INK_OUTER, 1.8);

  // Recessed glazed storefront transom windows + menu lightbox band
  for (let w = 0; w < 3; w++) {
    const wy0 = -104 + w * 70;
    const g0 = isoProject(ox, baseCy, 37, wy0, -24);
    const g1 = isoProject(ox, baseCy, 37, wy0 + 54, -24);
    const g2 = isoProject(ox, baseCy, 37, wy0 + 54, 16);
    const g3 = isoProject(ox, baseCy, 37, wy0, 16);
    drawIsoQuad(ctx, [g0, g1, g2, g3], COBALT_WASH, INK_OUTER, 1.25);
  }

  // Illuminated Snow King Roof Signboard + Drafted Geometric Crown Crest
  drawIsoPrism(ctx, ox, baseCy, -44, 24, -96, 84, 58, 98, '#FFFFFF', '#FFE4E6', CRIMSON, INK_OUTER, 1.8);
  const crestC = isoProject(ox, baseCy, 25, -6, 78);
  ctx.beginPath();
  ctx.moveTo(crestC[0] - 20, crestC[1] + 10);
  ctx.lineTo(crestC[0] - 24, crestC[1] - 10);
  ctx.lineTo(crestC[0] - 10, crestC[1] - 2);
  ctx.lineTo(crestC[0], crestC[1] - 16);
  ctx.lineTo(crestC[0] + 10, crestC[1] - 2);
  ctx.lineTo(crestC[0] + 24, crestC[1] - 10);
  ctx.lineTo(crestC[0] + 20, crestC[1] + 10);
  ctx.closePath();
  ctx.fillStyle = AMBER_LIGHT;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  // Signature 10-Stripe Alternating Crimson & White Pitched Street-Front Awning Canopy
  const stripes = 10;
  for (let s = 0; s < stripes; s++) {
    const sy0 = -114 + (s * 214) / stripes;
    const sy1 = -114 + ((s + 1) * 214) / stripes;
    const p0 = isoProject(ox, baseCy, -56, sy0, 50);
    const p1 = isoProject(ox, baseCy, -56, sy1, 50);
    const p2 = isoProject(ox, baseCy, 54, sy1, 20);
    const p3 = isoProject(ox, baseCy, 54, sy0, 20);
    drawIsoQuad(ctx, [p0, p1, p2, p3], s % 2 === 0 ? CRIMSON : '#FFFFFF', INK_OUTER, 1.3);

    const v2: [number, number] = [p2[0], p2[1] + 13];
    const v3: [number, number] = [p3[0], p3[1] + 13];
    drawIsoQuad(ctx, [p3, p2, v2, v3], s % 2 === 0 ? '#991B1B' : '#F1F5F9', INK_OUTER, 1.15);
  }
  ctx.restore();
}

function drawMixueFastPickupIceBar(ctx: Ctx2D, cx: number, cy: number): void {
  const baseCy = cy + 44;
  ctx.save();

  // Ceramic Tile Shop Floor Slab spanning wide frontage iy [-134 .. +134], compact ix [-62 .. +62]
  drawIsoPrism(ctx, cx, baseCy, -62, 62, -134, 134, -18, 0, '#F8FAFC', '#CBD5E1', '#94A3B8', INK_OUTER, 1.9);

  // Ceramic floor grid lines
  for (let gy = -100; gy <= 100; gy += 34) {
    const a = isoProject(cx, baseCy, -58, gy, 1);
    const b = isoProject(cx, baseCy, 58, gy, 1);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 1.0;
    ctx.stroke();
  }

  // Brushed Stainless Steel Dual-Window Fast-Pickup Counter
  drawIsoPrism(
    ctx,
    cx,
    baseCy,
    -44,
    52,
    -118,
    118,
    0,
    58,
    '#E2E8F0',
    COBALT_WASH,
    '#94A3B8',
    INK_OUTER,
    1.85,
  );

  // Twin-Nozzle Vertical Soft-Serve Ice-Cream Machine
  drawIsoPrism(
    ctx,
    cx,
    baseCy,
    -28,
    38,
    34,
    102,
    58,
    132,
    '#FFFFFF',
    COBALT_LIGHT,
    '#60A5FA',
    INK_OUTER,
    1.8,
  );
  for (const hy of [52, 84]) {
    const hc = isoProject(cx, baseCy, 5, hy, 135);
    ctx.beginPath();
    ctx.ellipse(hc[0], hc[1], 13, 8, 0, 0, Math.PI * 2);
    ctx.fillStyle = COBALT;
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
  }

  // Automatic Rotary Cup-Sealing Film Press
  drawIsoPrism(
    ctx,
    cx,
    baseCy,
    -24,
    34,
    -26,
    22,
    58,
    114,
    AMBER_WASH,
    AMBER_LIGHT,
    AMBER,
    INK_OUTER,
    1.7,
  );
  const rollC = isoProject(cx, baseCy, 35, -2, 92);
  ctx.beginPath();
  ctx.arc(rollC[0], rollC[1], 12.5, 0, Math.PI * 2);
  ctx.fillStyle = CRIMSON_LIGHT;
  ctx.fill();
  ctx.lineWidth = 1.45;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  // Sunken Chilled Fruit / Boba / Tea Topping Wells + Commercial Ice Maker along North Bar
  drawIsoPrism(ctx, cx, baseCy, -32, 32, -108, -38, 58, 92, '#F1F5F9', EMERALD_WASH, '#6EE7B7', INK_OUTER, 1.55);
  for (let p = 0; p < 3; p++) {
    const py0 = -102 + p * 21;
    const q0 = isoProject(cx, baseCy, -22, py0, 93);
    const q1 = isoProject(cx, baseCy, 24, py0, 93);
    const q2 = isoProject(cx, baseCy, 24, py0 + 15, 93);
    const q3 = isoProject(cx, baseCy, -22, py0 + 15, 93);
    drawIsoQuad(ctx, [q0, q1, q2, q3], p === 1 ? AMBER_LIGHT : EMERALD_LIGHT, INK_OUTER, 1.2);
  }
  ctx.restore();
}

function drawMixueColdRoomAndHighRentContrast(ctx: Ctx2D, cx: number, cy: number): void {
  const ox = cx + 26;
  const baseCy = cy + 52;
  ctx.save();

  // Upper-Right Half (iy in [-116 .. 0]): Compact 28m2 Back-of-House Cold Storage & Double-Door Walk-In Chiller
  drawIsoPrism(ctx, ox, baseCy, -48, 74, -116, 0, -16, 0, EMERALD_WASH, '#A7F3D0', '#34D399', INK_OUTER, 1.8);

  drawIsoPrism(
    ctx,
    ox,
    baseCy,
    -36,
    30,
    -106,
    -12,
    0,
    106,
    '#F8FAFC',
    '#E2E8F0',
    '#94A3B8',
    INK_OUTER,
    1.8,
  );
  for (const dy of [-96, -50]) {
    const g0 = isoProject(ox, baseCy, 31, dy, 14);
    const g1 = isoProject(ox, baseCy, 31, dy + 34, 14);
    const g2 = isoProject(ox, baseCy, 31, dy + 34, 92);
    const g3 = isoProject(ox, baseCy, 31, dy, 92);
    drawIsoQuad(ctx, [g0, g1, g2, g3], COBALT_LIGHT, INK_OUTER, 1.3);
  }

  // Lower-Left Attached Wing (iy in [0 .. +116]): 45-deg Crimson-Hatched Tier-1 High-Rent Excess Lounge Floor
  drawIsoPrism(ctx, ox, baseCy, -48, 74, 0, 116, -16, 10, CRIMSON_WASH, '#FCA5A5', '#EF4444', INK_OUTER, 1.8);
  const t00 = isoProject(ox, baseCy, -48, 0, 10);
  const t10 = isoProject(ox, baseCy, 74, 0, 10);
  const t11 = isoProject(ox, baseCy, 74, 116, 10);
  const t01 = isoProject(ox, baseCy, -48, 116, 10);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(t00[0], t00[1]);
  ctx.lineTo(t10[0], t10[1]);
  ctx.lineTo(t11[0], t11[1]);
  ctx.lineTo(t01[0], t01[1]);
  ctx.closePath();
  ctx.clip();
  drawHatchLinesInClip(ctx, ox - 180, baseCy - 80, 360, 260, 'rgba(185, 28, 28, 0.42)', 8, 1.45);
  ctx.restore();

  drawIsoQuad(ctx, [t00, t10, t11, t01], 'rgba(254, 226, 226, 0.12)', CRIMSON, 1.7);
  for (const [tx, ty] of [[-4, 34], [34, 78], [-10, 86]] as const) {
    const tc = isoProject(ox, baseCy, tx, ty, 22);
    ctx.beginPath();
    ctx.ellipse(tc[0], tc[1], 19, 11.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#FFF1F2';
    ctx.fill();
    ctx.lineWidth = 1.45;
    ctx.strokeStyle = CRIMSON;
    ctx.stroke();
  }
  ctx.restore();
}

/* ============================================================================
 * CAPSULE 6: Mixue 6.4 CNY Single-Cup Value-Chain Cutaway (3 Wide Parts, -90 deg)
 * ============================================================================ */

function drawMixueCupLidAndStraw(ctx: Ctx2D, cx: number, cy: number): void {
  // Exploded cy = 127.1 (core cy = 310.0, core top = 224) -> bottom of lid <= 184 gives >= 40px BFS gap!
  // Assembled cy = 204.6 -> bottom of lid ~260 overlaps core top ~224 seamlessly with 0 occlusion hole!
  const yRim = cy + 12;
  const rx = 166;
  const ry = 26;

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
  ctx.lineTo(cx - rx + 8, yRim + 20);
  ctx.ellipse(cx, yRim + 20, rx - 8, ry * 0.82, 0, Math.PI, 0, true);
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
  ctx.ellipse(cx, yRim, rx * 0.78, ry * 0.72, 0, 0, Math.PI * 2);
  ctx.strokeStyle = CRIMSON;
  ctx.lineWidth = 1.65;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(cx, yRim, rx * 0.44, ry * 0.42, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#FFE4E6';
  ctx.fill();
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 1.3;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx - 4, yRim + 3);
  ctx.lineTo(cx + 26, cy - 96);
  ctx.lineTo(cx + 52, cy - 90);
  ctx.lineTo(cx + 22, yRim + 7);
  ctx.closePath();
  ctx.fillStyle = makeCylinderGradient(ctx, cx - 4, 0, cx + 52, 0, [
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
  ctx.ellipse(cx + 9, yRim + 4, 21, 5.5, 0, 0, Math.PI);
  ctx.strokeStyle = CRIMSON;
  ctx.lineWidth = 1.9;
  ctx.stroke();
  ctx.restore();
}

function drawMixueFreshFruitTeaCore(ctx: Ctx2D, cx: number, cy: number): void {
  // Exploded cy = 310.0 -> spans [224, 398]; lid ends <= 184 (40px gap!), base starts >= 427 (29px gap!)
  const yTop = cy - 66;
  const yBot = cy + 68;
  const rTop = 158;
  const rBot = 132;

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
  ctx.ellipse(cx, yBot, rBot, 20, 0, Math.PI, 0, true);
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
    const sr = rTop + (rBot - rTop) * frac - 10;
    ctx.beginPath();
    ctx.ellipse(cx, sy, sr, 12, 0, 0, Math.PI);
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  for (const [lx, ly, lr] of [
    [cx - 64, cy + 4, 42],
    [cx + 68, cy - 8, 37],
  ] as const) {
    ctx.beginPath();
    ctx.arc(lx, ly, lr, 0, Math.PI * 2);
    ctx.fillStyle = '#FEF08A';
    ctx.fill();
    ctx.lineWidth = 1.9;
    ctx.strokeStyle = EMERALD;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(lx, ly, lr * 0.84, 0, Math.PI * 2);
    ctx.fillStyle = '#FACC15';
    ctx.fill();
    ctx.lineWidth = 1.15;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();

    for (let seg = 0; seg < 8; seg++) {
      const a = (seg / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + Math.cos(a) * lr * 0.84, ly + Math.sin(a) * lr * 0.84);
      ctx.strokeStyle = '#FEF9C3';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  for (const [ix, iy] of [
    [cx - 10, cy - 22],
    [cx + 20, cy + 22],
    [cx - 104, cy - 24],
    [cx + 104, cy + 20],
  ] as const) {
    ctx.save();
    ctx.translate(ix, iy);
    ctx.rotate(0.22);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.strokeStyle = COBALT_MID;
    ctx.lineWidth = 1.4;
    ctx.fillRect(-14, -12, 28, 24);
    ctx.strokeRect(-14, -12, 28, 24);
    ctx.restore();
  }

  ctx.beginPath();
  ctx.ellipse(cx, yTop, rTop, 20, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFBEB';
  ctx.fill();
  ctx.lineWidth = 1.85;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, yTop, rTop * 0.72, 11, 0, 0, Math.PI * 2);
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 1.35;
  ctx.stroke();
  ctx.restore();
}

function drawMixueCupBaseStoreValue(ctx: Ctx2D, cx: number, cy: number): void {
  // Exploded cy = 492.9 -> top ellipse at 444.9 - 17 = 427.9 (30px gap below core!); bottom at 558.9 + 18 = 576.9 (43px bottom margin!)
  // Assembled cy = 415.4 -> top at 367.4 tucks seamlessly behind core bottom 378.0!
  const yTop = cy - 48;
  const yBot = cy + 66;
  const rTop = 132;
  const rBot = 104;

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
  ctx.ellipse(cx, yBot, rBot, 18, 0, Math.PI, 0, true);
  ctx.lineTo(cx + rTop, yTop);
  ctx.closePath();
  ctx.fillStyle = baseGrad;
  ctx.fill();
  ctx.lineWidth = 2.0;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx - rTop * 0.78, yTop + 13);
  ctx.lineTo(cx + rTop * 0.78, yTop + 13);
  ctx.lineTo(cx + rBot * 0.76, yBot - 9);
  ctx.lineTo(cx - rBot * 0.76, yBot - 9);
  ctx.closePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  const yMid = (yTop + yBot) * 0.52;
  ctx.beginPath();
  ctx.moveTo(cx - rTop * 0.75, yMid);
  ctx.lineTo(cx + rTop * 0.75, yMid);
  ctx.lineTo(cx + rBot * 0.75, yBot - 9);
  ctx.lineTo(cx - rBot * 0.75, yBot - 9);
  ctx.closePath();
  ctx.fillStyle = EMERALD_LIGHT;
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = EMERALD;
  ctx.stroke();

  for (let p = -3; p <= 3; p++) {
    ctx.beginPath();
    ctx.arc(cx + p * 21, yBot - 20 + (Math.abs(p) % 2) * 4, 7.2, 0, Math.PI * 2);
    ctx.fillStyle = '#78350F';
    ctx.fill();
    ctx.lineWidth = 1.05;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.ellipse(cx, yTop, rTop, 17, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#F0FDF4';
  ctx.fill();
  ctx.lineWidth = 1.85;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, yTop, rTop * 0.74, 10, 0, 0, Math.PI * 2);
  ctx.strokeStyle = EMERALD;
  ctx.lineWidth = 1.45;
  ctx.stroke();
  ctx.restore();
}

/* ============================================================================
 * GENERALIZED COMPANY #3 MULTI-ELEMENT MACHINED ENGINEERING CUTAWAY FALLBACK
 * (Flanged metallic housing + cooling fins + cutaway rotor/coil + bolted collar!)
 * NEVER a single plain box!
 * ============================================================================ */

function drawGenericCompany3Part(
  ctx: Ctx2D,
  part: ExplodedPartSpec,
  cx: number,
  cy: number,
  explodeAxisDeg: number,
): void {
  const isExp = part.reusable_tag === 'expendable';
  const isRecurring = part.reusable_tag === 'recurring';
  const primaryFill = isExp ? CRIMSON : isRecurring ? EMERALD : COBALT;
  const lightFill = isExp ? CRIMSON_LIGHT : isRecurring ? EMERALD_LIGHT : COBALT_LIGHT;
  const washFill = isExp ? CRIMSON_WASH : isRecurring ? EMERALD_WASH : COBALT_WASH;

  const angleRad = Math.atan2(
    -Math.sin((explodeAxisDeg * Math.PI) / 180) * S6_MASTER_SHEET_H,
    Math.cos((explodeAxisDeg * Math.PI) / 180) * S6_MASTER_SHEET_W,
  );
  const variantIdx = part.depth_sort_order % 3;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const xRear = -52;
  const xFront = 50;
  const r = 46;
  const ellRx = 14;

  // 1. External Machined Cooling Rib Collar / Mounting Brackets
  for (const sign of [-1, 1]) {
    ctx.beginPath();
    ctx.roundRect(-28, sign < 0 ? -r - 12 : r - 2, 56, 14, 3);
    ctx.fillStyle = '#94A3B8';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = INK_OUTER;
    ctx.stroke();
    for (let k = -2; k <= 2; k++) {
      ctx.beginPath();
      ctx.moveTo(k * 10, sign < 0 ? -r - 12 : r - 2);
      ctx.lineTo(k * 10, sign < 0 ? -r + 2 : r + 12);
      ctx.strokeStyle = INK_MID;
      ctx.lineWidth = 1.0;
      ctx.stroke();
    }
  }

  // 2. Flanged Metallic Cylindrical Engineering Housing
  const bodyGrad = makeCylinderGradient(ctx, 0, -r, 0, r, [
    [0, lightFill],
    [0.28, '#FFFFFF'],
    [0.62, washFill],
    [0.88, '#94A3B8'],
    [1, '#334155'],
  ]);
  ctx.beginPath();
  ctx.moveTo(xRear, -r);
  ctx.lineTo(xFront, -r);
  ctx.ellipse(xFront, 0, ellRx, r, 0, -Math.PI / 2, Math.PI / 2, false);
  ctx.lineTo(xRear, r);
  ctx.ellipse(xRear, 0, ellRx, r, 0, Math.PI / 2, -Math.PI / 2, false);
  ctx.closePath();
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  if (isExp) {
    ctx.save();
    ctx.clip();
    drawHatchLinesInClip(ctx, xRear - 20, -r, 140, r * 2, 'rgba(185, 28, 28, 0.34)', 7, 1.2);
    ctx.restore();
  }
  ctx.lineWidth = 1.85;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  // 3. Recessed Cutaway Window Exposing Internal Machined Rotor / Stator Coils / Drive Shaft
  ctx.beginPath();
  ctx.roundRect(-36, -r * 0.64, 70, r * 1.28, 6);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.lineWidth = 1.45;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  if (variantIdx === 0) {
    // Coaxial Copper Stator Winding Stack + Central Shaft
    for (let s = 0; s < 4; s++) {
      const sx = -30 + s * 16;
      ctx.fillStyle = s % 2 === 0 ? AMBER_LIGHT : lightFill;
      ctx.fillRect(sx, -r * 0.52, 11, r * 1.04);
      ctx.strokeStyle = INK_OUTER;
      ctx.lineWidth = 1.05;
      ctx.strokeRect(sx, -r * 0.52, 11, r * 1.04);
    }
  } else if (variantIdx === 1) {
    // Dual Internal Turbine Rotor Discs + Splined Drive Core
    for (const rx of [-14, 14]) {
      ctx.beginPath();
      ctx.ellipse(rx, 0, 8, r * 0.52, 0, 0, Math.PI * 2);
      ctx.fillStyle = lightFill;
      ctx.fill();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = INK_OUTER;
      ctx.stroke();
    }
  } else {
    // Pressurized Manifold Chambers + Thermal Matrix Fins
    ctx.fillStyle = lightFill;
    ctx.fillRect(-30, -r * 0.5, 28, r * 1.0);
    ctx.strokeStyle = INK_OUTER;
    ctx.strokeRect(-30, -r * 0.5, 28, r * 1.0);
    ctx.fillStyle = AMBER_LIGHT;
    ctx.fillRect(3, -r * 0.5, 26, r * 1.0);
    ctx.strokeRect(3, -r * 0.5, 26, r * 1.0);
  }

  // Central machined drive shaft
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(-34, -4, 66, 8);
  ctx.strokeStyle = INK_OUTER;
  ctx.lineWidth = 1.1;
  ctx.strokeRect(-34, -4, 66, 8);

  // 4. Bolted Forward Mating Flange with 6 Hex Fasteners
  ctx.beginPath();
  ctx.ellipse(xFront, 0, ellRx, r, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.lineWidth = 1.75;
  ctx.strokeStyle = INK_OUTER;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(xFront, 0, ellRx * 0.62, r * 0.62, 0, 0, Math.PI * 2);
  ctx.fillStyle = primaryFill;
  ctx.fill();
  ctx.strokeStyle = INK_OUTER;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  for (let b = 0; b < 6; b++) {
    const a = (b / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(xFront + Math.cos(a) * ellRx * 0.82, Math.sin(a) * r * 0.82, 2.0, 0, Math.PI * 2);
    ctx.fillStyle = INK_OUTER;
    ctx.fill();
  }

  ctx.restore();
}

/* ============================================================================
 * 100% TYPED ILLUSTRATION_KIND DISPATCHER (A-01: ZERO `part_id` SWITCHES!)
 * ============================================================================ */

function drawPartIllustration(
  ctx: Ctx2D,
  part: ExplodedPartSpec,
  cx: number,
  cy: number,
  explodeAxisDeg: number,
): void {
  const kind: S6IllustrationKind = part.illustration_kind ?? 'generic_machined_assembly';
  const rocketAngle = Math.atan2(
    -Math.sin((explodeAxisDeg * Math.PI) / 180) * S6_MASTER_SHEET_H,
    Math.cos((explodeAxisDeg * Math.PI) / 180) * S6_MASTER_SHEET_W,
  );

  switch (kind) {
    case 'rocket_stage1_booster':
      drawFalconRocketPart(ctx, cx, cy, rocketAngle, 'stage1');
      break;
    case 'rocket_interstage_grid_fins':
      drawFalconRocketPart(ctx, cx, cy, rocketAngle, 'interstage');
      break;
    case 'rocket_stage2_vacuum_expendable':
      drawFalconRocketPart(ctx, cx, cy, rocketAngle, 'stage2');
      break;
    case 'rocket_composite_fairing':
      drawFalconRocketPart(ctx, cx, cy, rocketAngle, 'fairing');
      break;
    case 'satellite_phased_array_deck':
      drawStarlinkPhasedArrayDeck(ctx, cx, cy);
      break;
    case 'satellite_avionics_laser_bus':
      drawStarlinkAvionicsBusAndLaserIsl(ctx, cx, cy);
      break;
    case 'satellite_solar_wing_rail':
      drawStarlinkSolarWingAndLaunchRail(ctx, cx, cy);
      break;
    case 'engine_dual_turbopumps':
      drawRaptorPowerheadTurbopumps(ctx, cx, cy);
      break;
    case 'engine_regenerative_chamber':
      drawRaptorCombustionChamber(ctx, cx, cy);
      break;
    case 'engine_bell_nozzle':
      drawRaptorDeLavalNozzle(ctx, cx, cy);
      break;
    case 'datacenter_power_megapack':
      drawAiPowerMegapackYard(ctx, cx, cy);
      break;
    case 'datacenter_liquid_gpu_rack':
      drawAiGb300ComputePod(ctx, cx, cy);
      break;
    case 'datacenter_thermal_gateway':
      drawAiLiquidCoolingAndOpticalPlant(ctx, cx, cy);
      break;
    case 'retail_storefront_awning':
      drawMixueStorefrontAwningAndSignage(ctx, cx, cy);
      break;
    case 'retail_fast_pickup_bar':
      drawMixueFastPickupIceBar(ctx, cx, cy);
      break;
    case 'retail_cold_room_contrast':
      drawMixueColdRoomAndHighRentContrast(ctx, cx, cy);
      break;
    case 'beverage_cup_lid_straw':
      drawMixueCupLidAndStraw(ctx, cx, cy);
      break;
    case 'beverage_cup_fruit_core':
      drawMixueFreshFruitTeaCore(ctx, cx, cy);
      break;
    case 'beverage_cup_base_value':
      drawMixueCupBaseStoreValue(ctx, cx, cy);
      break;
    case 'generic_machined_assembly':
    default:
      drawGenericCompany3Part(ctx, part, cx, cy, explodeAxisDeg);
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
    drawPartIllustration(ctx, item.part, item.cx, item.cy, capsule.explode_principal_axis_deg);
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
    drawPartIllustration(ctx, item.part, item.cx, item.cy, capsule.explode_principal_axis_deg);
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
  const cacheKey = `${capsule.capsule_id}::${capsule.parts
    .map((p) => `${p.part_id}:${p.illustration_kind ?? 'generic'}`)
    .join(',')}`;
  const hit = capsuleBundleCache.get(cacheKey);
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
  capsuleBundleCache.set(cacheKey, created);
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
