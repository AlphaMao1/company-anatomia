import * as THREE from 'three';
import { ThemePalette } from '../../lib/colorTokens.js';

/**
 * High-DPI supersampled offscreen Canvas2D -> `THREE.CanvasTexture` generator for:
 * 1. SCMP architectural vernier elevation labels, vehicle pad nameplates, and engineering detail titles
 *    (zero network font requests, razor-sharp tabular numerals inside the single persistent WebGL context);
 * 2. Precision orthographic cartographic Earth globe map (continental coastlines, stippled/hatched
 *    landmasses, 15-degree latitude/longitude graticule, equatorial & orbital datum circles).
 */

const MONO_FONT = '"JetBrains Mono", Consolas, "Courier New", monospace';
const SANS_FONT = 'Inter, "PingFang SC", "Microsoft YaHei", sans-serif';

function wrapCanvasTexture(canvas: HTMLCanvasElement, repeatX: boolean = false): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.wrapS = repeatX ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export interface ArchitecturalBadgeOptions {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly title: string;
  readonly subtitle?: string;
  readonly metaLine?: string;
  readonly accentHex: string;
  readonly palette: ThemePalette;
  readonly align?: 'left' | 'center' | 'right';
  readonly active?: boolean;
  readonly hatchedBadgeText?: string;
}

export function createArchitecturalBadgeTexture(
  opts: ArchitecturalBadgeOptions,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const dpr = 3;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(opts.widthPx * dpr);
  canvas.height = Math.round(opts.heightPx * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(dpr, dpr);
  const w = opts.widthPx;
  const h = opts.heightPx;

  // Architectural drafting card plate
  ctx.fillStyle = opts.active ? opts.palette.primarySoft : opts.palette.surfaceBg;
  ctx.globalAlpha = 0.94;
  ctx.fillRect(1, 1, w - 2, h - 2);
  ctx.globalAlpha = 1.0;

  ctx.strokeStyle = opts.active ? opts.accentHex : opts.palette.borderStrong;
  ctx.lineWidth = opts.active ? 1.8 : 1.1;
  ctx.strokeRect(1, 1, w - 2, h - 2);

  // Top accent bar
  ctx.fillStyle = opts.accentHex;
  ctx.fillRect(1, 1, w - 2, 3.2);

  const tx = opts.align === 'center' ? w / 2 : opts.align === 'right' ? w - 8 : 8;
  ctx.textAlign = opts.align ?? 'center';
  ctx.textBaseline = 'top';

  ctx.fillStyle = opts.palette.ink;
  ctx.font = `700 12.5px ${SANS_FONT}`;
  ctx.fillText(opts.title, tx, 7, w - 14);

  if (opts.subtitle) {
    ctx.fillStyle = opts.accentHex;
    ctx.font = `700 11.5px ${MONO_FONT}`;
    ctx.fillText(opts.subtitle, tx, 23, w - 14);
  }

  if (opts.metaLine) {
    ctx.fillStyle = opts.palette.inkSecondary;
    ctx.font = `600 10.5px ${MONO_FONT}`;
    ctx.fillText(opts.metaLine, tx, 38, w - 14);
  }

  if (opts.hatchedBadgeText) {
    ctx.fillStyle = opts.palette.danger;
    ctx.font = `700 9.5px ${MONO_FONT}`;
    ctx.fillText(opts.hatchedBadgeText, tx, h - 13, w - 14);
  }

  return wrapCanvasTexture(canvas, false);
}

/**
 * Generates a crisp vertical SCMP metric vernier scale strip (`0m` .. `130m`, 10m major + 2m minor ticks).
 */
export function createVernierScaleStripTexture(
  maxMeters: number,
  palette: ThemePalette,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const dpr = 3;
  const w = 88;
  const h = 560;
  const canvas = document.createElement('canvas');
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const padTop = 18;
  const padBottom = 16;
  const usableH = h - padTop - padBottom;
  const yForM = (m: number) => padTop + usableH * (1 - m / maxMeters);

  // Subtle architectural ruler spine
  ctx.fillStyle = palette.surfaceBg;
  ctx.globalAlpha = 0.82;
  ctx.fillRect(4, 4, w - 8, h - 8);
  ctx.globalAlpha = 1.0;

  ctx.strokeStyle = palette.borderStrong;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(w - 10, padTop);
  ctx.lineTo(w - 10, h - padBottom);
  ctx.stroke();

  // Header unit tag
  ctx.fillStyle = palette.primary;
  ctx.font = `700 10.5px ${MONO_FONT}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillText('1:1 METRIC', w - 14, 3);

  for (let m = 0; m <= maxMeters; m += 2) {
    const y = yForM(m);
    const isMajor20 = m % 20 === 0;
    const isMajor10 = m % 10 === 0;
    const tickLen = isMajor20 ? 15 : isMajor10 ? 10 : 5;

    ctx.strokeStyle = isMajor10 ? palette.ink : palette.inkMuted;
    ctx.lineWidth = isMajor20 ? 1.5 : isMajor10 ? 1.1 : 0.75;
    ctx.beginPath();
    ctx.moveTo(w - 10 - tickLen, y);
    ctx.lineTo(w - 10, y);
    ctx.stroke();

    if (isMajor20 || m === 130) {
      ctx.fillStyle = m === 0 ? palette.primary : palette.ink;
      ctx.font = `700 12px ${MONO_FONT}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${m}m`, w - 28, y);
    } else if (isMajor10) {
      ctx.fillStyle = palette.inkSecondary;
      ctx.font = `600 10px ${MONO_FONT}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${m}`, w - 23, y);
    }
  }

  return wrapCanvasTexture(canvas, false);
}

/**
 * Generates a small crisp dimension pill (e.g. `124.4m`, `98.0m`, `STARSHIP V3 DETAIL`) for 3D orthographic callouts.
 */
export function createDimensionPillTexture(
  label: string,
  accentHex: string,
  palette: ThemePalette,
  widthPx: number = 76,
  heightPx: number = 22,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const dpr = 3;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(widthPx * dpr);
  canvas.height = Math.round(heightPx * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(dpr, dpr);
  ctx.fillStyle = palette.surfaceBg;
  ctx.globalAlpha = 0.94;
  ctx.fillRect(1, 1, widthPx - 2, heightPx - 2);
  ctx.globalAlpha = 1.0;

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 1.3;
  ctx.strokeRect(1, 1, widthPx - 2, heightPx - 2);

  ctx.fillStyle = accentHex;
  ctx.font = `700 11.5px ${MONO_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, widthPx / 2, heightPx / 2 + 0.5, widthPx - 8);

  return wrapCanvasTexture(canvas, false);
}

/**
 * Simplified accurate equirectangular continental coastline polygons (`[lonDeg, latDeg]`)
 * for SCMP / Bartosz precision cartographic Earth globe rendering (zero external GeoJSON fetch!).
 */
const CONTINENT_POLYGONS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  // North & Central America
  [
    [-166, 65], [-162, 59], [-152, 60], [-140, 60], [-130, 54], [-124, 48],
    [-124, 40], [-118, 33], [-110, 24], [-105, 20], [-95, 16], [-84, 10],
    [-78, 8], [-82, 15], [-88, 21], [-90, 21], [-97, 26], [-90, 30],
    [-82, 25], [-80, 26], [-81, 31], [-75, 36], [-70, 42], [-66, 45],
    [-60, 47], [-55, 52], [-63, 59], [-76, 62], [-82, 55], [-92, 58],
    [-94, 65], [-83, 69], [-96, 72], [-118, 70], [-138, 70], [-157, 71],
  ],
  // Greenland
  [
    [-44, 60], [-52, 65], [-55, 72], [-68, 77], [-56, 82], [-30, 83],
    [-18, 77], [-22, 70], [-36, 65],
  ],
  // South America
  [
    [-78, 9], [-74, 11], [-62, 10], [-50, 1], [-35, -6], [-38, -14],
    [-40, -22], [-48, -26], [-53, -34], [-62, -39], [-66, -47], [-68, -54],
    [-74, -52], [-73, -42], [-71, -30], [-70, -18], [-77, -11], [-81, -4],
    [-78, 3],
  ],
  // Europe & Scandinavia
  [
    [-9, 37], [-9, 43], [-2, 44], [-4, 48], [2, 51], [8, 54],
    [10, 58], [5, 61], [14, 68], [26, 71], [32, 69], [30, 60],
    [22, 60], [19, 55], [14, 54], [24, 56], [28, 46], [29, 41],
    [23, 38], [20, 40], [16, 45], [18, 40], [15, 38], [12, 42],
    [9, 44], [4, 43], [0, 39], [-5, 36],
  ],
  // Great Britain & Ireland
  [
    [-6, 50], [-5, 55], [-3, 58], [0, 57], [1, 52], [-2, 50.5],
  ],
  // Africa
  [
    [-17, 15], [-16, 22], [-10, 30], [-6, 36], [10, 37], [12, 33],
    [24, 32], [32, 31], [38, 22], [43, 12], [51, 12], [49, 4],
    [41, -2], [40, -11], [35, -20], [32, -29], [26, -34], [18, -34],
    [15, -24], [12, -14], [9, -2], [8, 4], [1, 6], [-8, 5], [-14, 10],
  ],
  // Madagascar
  [
    [44, -25], [44, -17], [49, -12], [50, -18], [47, -25],
  ],
  // Asia & Middle East & India
  [
    [28, 41], [36, 37], [35, 31], [43, 13], [54, 17], [59, 23],
    [50, 29], [56, 27], [67, 24], [73, 18], [77, 8], [81, 15],
    [88, 22], [92, 21], [97, 15], [100, 6], [104, 2], [103, 12],
    [109, 13], [107, 20], [114, 22], [121, 25], [122, 31], [120, 37],
    [125, 39], [129, 35], [130, 42], [136, 46], [141, 53], [138, 58],
    [152, 60], [160, 54], [163, 60], [178, 65], [170, 70], [142, 73],
    [115, 74], [104, 77], [84, 73], [69, 71], [56, 69], [42, 67],
    [32, 69], [30, 58], [38, 47], [29, 45],
  ],
  // Japan Archipelago
  [
    [131, 32], [135, 34], [140, 36], [141, 41], [144, 43], [141, 45],
    [139, 39], [135, 36], [130, 33],
  ],
  // Sumatra / Borneo / Java (SE Asia)
  [
    [96, 5], [104, -3], [106, -6], [101, -4], [95, 3],
  ],
  [
    [109, 1], [116, 6], [118, 1], [115, -4], [110, -3],
  ],
  // Australia
  [
    [114, -22], [122, -17], [130, -12], [136, -13], [139, -17], [142, -11],
    [146, -18], [153, -26], [151, -34], [146, -38], [138, -35], [131, -32],
    [122, -34], [115, -34], [113, -26],
  ],
  // New Zealand
  [
    [167, -46], [172, -41], [177, -38], [175, -42], [170, -46],
  ],
  // Antarctica
  [
    [-180, -89], [-180, -73], [-120, -74], [-65, -66], [-58, -64],
    [-40, -76], [0, -70], [45, -67], [90, -66], [140, -67], [172, -72],
    [180, -74], [180, -89],
  ],
];

/**
 * Generates a high-resolution `2048x1024` Bartosz/SCMP technical cartographic globe texture:
 * crisp paper-tinted ocean, stippled/hatched continental landmasses with bold 1px coastal ink outline,
 * 15-degree latitude/longitude graticule grid, and equatorial/tropical dashed technical markers.
 */
export function createCartographicEarthTexture(
  palette: ThemePalette,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const W = 2048;
  const H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const lonToX = (lon: number) => ((lon + 180) / 360) * W;
  const latToY = (lat: number) => ((90 - lat) / 180) * H;

  // 1. Ocean architectural blueprint wash (crisp contrast against bright landmasses)
  ctx.fillStyle = palette.id === 'studio' ? '#DCE8F5' : '#DFD5BE';
  ctx.fillRect(0, 0, W, H);

  // 2. Subtle ocean bathymetric graticule (every 15 degrees)
  ctx.strokeStyle = palette.id === 'studio' ? '#B8CCE2' : '#C2B598';
  ctx.lineWidth = 1.4;
  for (let lon = -165; lon <= 180; lon += 15) {
    const x = lonToX(lon);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    if (lat === 0) continue;
    const y = latToY(lat);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // 3. Diagonal copperplate hatch pattern for continental landmasses
  const patCanvas = document.createElement('canvas');
  patCanvas.width = 12;
  patCanvas.height = 12;
  const pctx = patCanvas.getContext('2d');
  if (pctx) {
    pctx.fillStyle = palette.surfaceBg;
    pctx.fillRect(0, 0, 12, 12);
    pctx.strokeStyle = palette.id === 'studio' ? '#C7D7EB' : '#CFC3A8';
    pctx.lineWidth = 1.1;
    pctx.beginPath();
    pctx.moveTo(0, 12);
    pctx.lineTo(12, 0);
    pctx.stroke();
  }
  const landPattern = ctx.createPattern(patCanvas, 'repeat');

  // 4. Draw continental polygons with crisp coastal ink border
  ctx.fillStyle = landPattern ?? palette.surfaceBg;
  ctx.strokeStyle = palette.outlineInk;
  ctx.lineWidth = 2.1;
  ctx.lineJoin = 'round';

  for (const poly of CONTINENT_POLYGONS) {
    if (poly.length < 3) continue;
    ctx.beginPath();
    poly.forEach(([lon, lat], idx) => {
      const x = lonToX(lon);
      const y = latToY(lat);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // 5. Equator & 53-degree Starlink inclination band guides
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = 1.8;
  ctx.setLineDash([10, 7]);
  const yEq = latToY(0);
  ctx.beginPath();
  ctx.moveTo(0, yEq);
  ctx.lineTo(W, yEq);
  ctx.stroke();

  ctx.strokeStyle = palette.profit;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 6]);
  for (const incLat of [53, -53]) {
    const yInc = latToY(incLat);
    ctx.beginPath();
    ctx.moveTo(0, yInc);
    ctx.lineTo(W, yInc);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  return wrapCanvasTexture(canvas, true);
}
