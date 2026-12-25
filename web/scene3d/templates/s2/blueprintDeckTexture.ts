import * as THREE from 'three';
import { ThemePalette } from '../../../lib/colorTokens.js';

/**
 * Generates a high-resolution (2048×1280) FT Visual Journalism / Architectural Blueprint Ground Sheet
 * mapped onto the y=0 datum plane beneath the three stepped architectural plinths (B-02, A-12):
 * - Crisp major/minor architectural coordinate grid, corner registration marks, and subtle topographic contours;
 * - Three pre-foreshortened (1.75× vertical aspect compensation for 25.3° orthographic elevation) zone title
 *   cartouches along the front apron so zone headers read razor-sharp in isometric projection;
 * - Inter-zone directional flow chevrons & dual-skin (`studio` vs `codex`) sRGB typography/hatching.
 */
export interface S2StageBandLabels {
  readonly upstream: string;
  readonly midstream: string;
  readonly downstream: string;
}

export function createS2BlueprintDeckTexture(
  palette: ThemePalette,
  stageBandLabels?: S2StageBandLabels,
  lang: 'zh' | 'en' = 'zh',
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;

  const W = 2048;
  const H = 1360;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, W, H);

  const isCodex = palette.id === 'codex';
  const fontHeading = isCodex
    ? '"Noto Serif SC", "Songti SC", Georgia, serif'
    : 'Inter, "PingFang SC", "Microsoft YaHei", sans-serif';
  const fontMono = '"JetBrains Mono", Consolas, monospace';

  const padX = 76;
  const padY = 64;
  const innerW = W - padX * 2;
  const innerH = H - padY * 2;

  // Soft board background tint inside frame
  ctx.fillStyle = isCodex ? 'rgba(237, 231, 218, 0.52)' : 'rgba(241, 245, 249, 0.56)';
  ctx.fillRect(padX, padY, innerW, innerH);

  // Minor 48px grid
  ctx.strokeStyle = isCodex ? 'rgba(166, 152, 126, 0.2)' : 'rgba(148, 163, 184, 0.2)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = padX; x <= W - padX; x += 48) {
    ctx.moveTo(x, padY);
    ctx.lineTo(x, H - padY);
  }
  for (let y = padY; y <= H - padY; y += 48) {
    ctx.moveTo(padX, y);
    ctx.lineTo(W - padX, y);
  }
  ctx.stroke();

  // Major 192px grid
  ctx.strokeStyle = isCodex ? 'rgba(166, 152, 126, 0.36)' : 'rgba(148, 163, 184, 0.34)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let x = padX; x <= W - padX; x += 192) {
    ctx.moveTo(x, padY);
    ctx.lineTo(x, H - padY);
  }
  for (let y = padY; y <= H - padY; y += 192) {
    ctx.moveTo(padX, y);
    ctx.lineTo(W - padX, y);
  }
  ctx.stroke();

  if (isCodex) {
    ctx.save();
    ctx.strokeStyle = 'rgba(154, 107, 47, 0.2)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 6]);
    for (const r of [390, 540, 700]) {
      ctx.beginPath();
      ctx.arc(W / 2, H / 2 - 30, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Outer precision drafting border + L-bracket corner registration ticks
  ctx.strokeStyle = isCodex ? 'rgba(158, 144, 118, 0.7)' : 'rgba(148, 163, 184, 0.6)';
  ctx.lineWidth = 2.2;
  ctx.strokeRect(padX, padY, innerW, innerH);

  ctx.strokeStyle = palette.outlineInk;
  ctx.lineWidth = 3.5;
  const cornerLen = 32;
  for (const [cx, cy, dx, dy] of [
    [padX, padY, 1, 1],
    [W - padX, padY, -1, 1],
    [padX, H - padY, 1, -1],
    [W - padX, H - padY, -1, -1],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * cornerLen, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy * cornerLen);
    ctx.stroke();
  }

  // World deck is 13.8u wide × 9.1u deep
  const pxPerUnitX = W / 13.8;
  const pxPerUnitZ = H / 9.1;
  const toCanvasX = (xw: number) => W / 2 + xw * pxPerUnitX;
  const toCanvasY = (zw: number) => H / 2 + zw * pxPerUnitZ;

  // Highlighted Vertical-Integration Core Blueprint Zone Frame
  const coreLeft = toCanvasX(-1.64);
  const coreRight = toCanvasX(1.64);
  const coreTop = toCanvasY(-2.85);
  const coreBot = toCanvasY(2.85);
  ctx.save();
  ctx.fillStyle = isCodex ? 'rgba(29, 78, 104, 0.08)' : 'rgba(0, 71, 171, 0.065)';
  ctx.fillRect(coreLeft, coreTop, coreRight - coreLeft, coreBot - coreTop);
  ctx.strokeStyle = palette.primary;
  ctx.lineWidth = 2.8;
  ctx.setLineDash([12, 8]);
  ctx.strokeRect(coreLeft, coreTop, coreRight - coreLeft, coreBot - coreTop);
  ctx.restore();

  // Inter-zone directional logistics flow chevrons (>>>) in the two viaduct corridors
  for (const corridorXw of [-1.76, 1.76]) {
    const cx = toCanvasX(corridorXw);
    const arrowColor = corridorXw < 0 ? palette.primary : palette.profit;
    ctx.save();
    ctx.strokeStyle = arrowColor;
    ctx.globalAlpha = 0.62;
    ctx.lineWidth = 3.6;
    for (const zw of [-1.6, 0.0, 1.6]) {
      const cy = toCanvasY(zw);
      for (const dx of [-18, 2, 22]) {
        ctx.beginPath();
        ctx.moveTo(cx + dx - 10, cy - 15);
        ctx.lineTo(cx + dx + 5, cy);
        ctx.lineTo(cx + dx - 10, cy + 15);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 3. Pre-Foreshortened (1.65× Y) Architectural Zone Title Cartouches along Front Datum Apron (z = +3.58)
  const cartoucheY = toCanvasY(3.54);
  const zones: ReadonlyArray<{
    xw: number;
    code: string;
    title: string;
    accent: string;
    fill: string;
  }> = [
    {
      xw: -3.52,
      code: '01 · UPSTREAM',
      title: stageBandLabels?.upstream ?? (lang === 'en' ? 'Upstream Raw & Core Supply' : '上游原料与核心供给'),
      accent: palette.inkSecondary,
      fill: palette.surfaceBg,
    },
    {
      xw: 0.42,
      code: '02 · VERTICAL CORE',
      title: stageBandLabels?.midstream ?? (lang === 'en' ? 'Vertically Integrated Core' : '垂直整合智造中枢'),
      accent: palette.primary,
      fill: palette.primarySoft,
    },
    {
      xw: 3.52,
      code: '03 · DOWNSTREAM',
      title: stageBandLabels?.downstream ?? (lang === 'en' ? 'Downstream Delivery & Offtake' : '下游交付与终端变现'),
      accent: palette.profit,
      fill: palette.surfaceBg,
    },
  ];

  for (const z of zones) {
    const cx = toCanvasX(z.xw);
    const bw = 420;
    const bh = 138;
    const bx = cx - bw / 2;
    const by = cartoucheY - bh / 2;

    ctx.save();
    ctx.fillStyle = z.fill;
    ctx.strokeStyle = z.accent;
    ctx.lineWidth = 3.2;
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeRect(bx, by, bw, bh);

    ctx.fillStyle = z.accent;
    ctx.fillRect(bx, by, bw, 13);

    // Pre-compensate vertical foreshortening by 1.55× so isometric ground text reads crisp & proportioned!
    ctx.save();
    ctx.translate(cx, by + 44);
    ctx.scale(1, 1.5);
    ctx.fillStyle = z.accent;
    ctx.font = `700 21px ${fontMono}`;
    ctx.textAlign = 'center';
    ctx.fillText(z.code, 0, 0);
    ctx.restore();

    ctx.save();
    ctx.translate(cx, by + 104);
    ctx.scale(1, 1.58);
    ctx.fillStyle = palette.ink;
    ctx.font = `700 31px ${fontHeading}`;
    ctx.textAlign = 'center';
    ctx.fillText(z.title, 0, 0, bw - 26);
    ctx.restore();

    ctx.restore();
  }

  // Top-left blueprint datum spec stamp (1.5× vertical pre-compensation)
  ctx.save();
  ctx.translate(padX + 24, padY + 46);
  ctx.scale(1, 1.5);
  ctx.fillStyle = palette.inkSecondary;
  ctx.font = `700 20px ${fontMono}`;
  ctx.textAlign = 'left';
  ctx.fillText(
    'FT ISO-30° VALUE-CHAIN CUTAWAY   |   SOLID: TIER-1 DIRECT   ·   SEGMENTED: TIER-2 CERTIFIED',
    0,
    0,
  );
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}
