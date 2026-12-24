/**
 * Dual-skin semantic color tokens & CIE76 ΔE verification utilities (A-12, A-20):
 * - studio: Modern Blueprint / Studio White (`#F8FAFC` / `#FFFFFF` / `#0047AB` / `#15803D` / `#DC2626` / `#D97706`)
 * - codex: Da Vinci Codex Manuscript (`#F5F1E8` / `#FBF9F4` / `#1D4E68` / `#1F6350` / `#B42318` / `#9A6B2F`)
 */

export type ThemeId = 'studio' | 'codex';

export interface ThemePalette {
  readonly id: ThemeId;
  readonly label: string;
  readonly canvasBg: string;
  readonly surfaceBg: string;
  readonly sidebarBg: string;
  readonly subtleBg: string;
  readonly border: string;
  readonly borderStrong: string;
  readonly ink: string;
  readonly inkSecondary: string;
  readonly inkMuted: string;
  readonly primary: string;
  readonly primarySoft: string;
  readonly profit: string;
  readonly profitSoft: string;
  readonly danger: string;
  readonly dangerSoft: string;
  readonly warning: string;
  readonly warningSoft: string;
  readonly outlineInk: string;
  readonly creaseInk: string;
  readonly gridLine: string;
  readonly matteHighlight: string;
  readonly matteShadow: string;
  readonly cardRadiusPx: number;
  readonly showHatchAndVitruvian: boolean;
}

export const THEME_PALETTES: Readonly<Record<ThemeId, ThemePalette>> = {
  studio: {
    id: 'studio',
    label: '现代蓝白',
    canvasBg: '#F8FAFC',
    surfaceBg: '#FFFFFF',
    sidebarBg: '#FFFFFF',
    subtleBg: '#F1F5F9',
    border: '#E2E8F0',
    borderStrong: '#CBD5E1',
    ink: '#0F172A',
    inkSecondary: '#334155',
    inkMuted: '#64748B',
    primary: '#0047AB',
    primarySoft: '#DBEAFE',
    profit: '#15803D',
    profitSoft: '#DCFCE7',
    danger: '#DC2626',
    dangerSoft: '#FEE2E2',
    warning: '#D97706',
    warningSoft: '#FEF3C7',
    outlineInk: '#1E293B',
    creaseInk: '#475569',
    gridLine: '#CBD5E1',
    matteHighlight: '#F8FAFC',
    matteShadow: '#CBD5E1',
    cardRadiusPx: 12,
    showHatchAndVitruvian: false,
  },
  codex: {
    id: 'codex',
    label: '典籍手稿',
    canvasBg: '#F5F1E8',
    surfaceBg: '#FBF9F4',
    sidebarBg: '#EDE7DA',
    subtleBg: '#EAE3D2',
    border: '#C8BEA8',
    borderStrong: '#A6987E',
    ink: '#1E1B16',
    inkSecondary: '#3D372E',
    inkMuted: '#6B6254',
    primary: '#1D4E68',
    primarySoft: '#DCE6EC',
    profit: '#1F6350',
    profitSoft: '#D7E8E2',
    danger: '#B42318',
    dangerSoft: '#F3DCD9',
    warning: '#9A6B2F',
    warningSoft: '#EFE4D1',
    outlineInk: '#26211A',
    creaseInk: '#594F41',
    gridLine: '#C8BEA8',
    matteHighlight: '#FBF9F4',
    matteShadow: '#D7CEBC',
    cardRadiusPx: 0,
    showHatchAndVitruvian: true,
  },
};

export function hexToRgbTuple(hex: string): readonly [number, number, number] {
  const clean = hex.replace(/^#/, '').trim();
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function rgbTupleToHex(rgb: readonly [number, number, number]): string {
  const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clampByte(rgb[0]), clampByte(rgb[1]), clampByte(rgb[2])]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/**
 * Simulates OffscreenCanvas multiply composite of an sRGB color over a paper background.
 */
export function multiplyBlendHex(fgHex: string, paperHex: string): string {
  const fg = hexToRgbTuple(fgHex);
  const bg = hexToRgbTuple(paperHex);
  return rgbTupleToHex([
    (fg[0] * bg[0]) / 255,
    (fg[1] * bg[1]) / 255,
    (fg[2] * bg[2]) / 255,
  ]);
}

function srgbToLab(rgb: readonly [number, number, number]): readonly [number, number, number] {
  const lin = rgb.map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  const r = lin[0]!;
  const g = lin[1]!;
  const b = lin[2]!;
  // D65 XYZ
  const x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
  const y = (r * 0.2126729 + g * 0.7151522 + b * 0.072175) / 1.0;
  const z = (r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/**
 * Computes CIE76 ΔE*ab between two hex colors (used by A-20 dual-skin multiply cache verification:
 * studio ΔE <= 2, codex ΔE <= 6).
 */
export function computeCieDeltaE(hexA: string, hexB: string): number {
  const a = srgbToLab(hexToRgbTuple(hexA));
  const b = srgbToLab(hexToRgbTuple(hexB));
  const dl = a[0] - b[0];
  const da = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dl * dl + da * da + db * db);
}
