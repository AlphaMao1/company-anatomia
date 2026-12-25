import { StandardLayerId } from '../schema/meta.js';
import { Vec3 } from './blueprintMorph.js';
import { getS5HotspotWorldAnchor } from './s5Anchors.js';

/**
 * Spatial Drilldown, Reverse Esc Layer Stack, Drag-Turntable & Hover Telemetry Contract (A-05, A-11, A-20, A-21):
 * - Pure deterministic browser-safe math & state transitions (zero `node:*`, zero company-slug hardcoding);
 * - Distinguishes turntable orbit drag (`pointer travel > 5px`) from click-to-drilldown (`<= 5px`);
 * - Preserves bit-identical default camera pose when turntable delta is `(0, 0)` so S5 -> S6 `< 0.01px`
 *   Match-Cut registration remains 100% invariant.
 */

export const SPATIAL_LAYER_CHAIN: readonly StandardLayerId[] = [
  'S1',
  'S2',
  'S3',
  'S4',
  'S5',
  'S6',
];

/** Pointer travel <= 5px is treated as an intentional click; > 5px engages turntable drag and suppresses click drilldown */
export const DRAG_CLICK_THRESHOLD_PX = 5;

/** Optical camera push-in duration (ms) for S1->S2, S2->S3, and S3->S4 cross-layer transitions (360-420ms spec window) */
export const OPTICAL_DRILLDOWN_DURATION_MS = 380;

export const TURNTABLE_ISOMETRIC_MAX_AZIMUTH_RAD = 0.92;
export const TURNTABLE_GLOBE_MAX_AZIMUTH_RAD = 1.55;
/** Tighter ±22° azimuth clamp on S3 1:1 lineup so adjacent pads/nameplates never cross or collide (MAJ-8) */
export const TURNTABLE_S3_LINEUP_MAX_AZIMUTH_RAD = 0.38;
/** Post-layer-switch click cooldown so rapid multi-clicks spanning a transition never skip intermediate layers (MIN-3) */
export const POST_LAYER_SWITCH_CLICK_COOLDOWN_MS = 260;
export const TURNTABLE_MIN_ELEVATION_DELTA_RAD = -0.34;
export const TURNTABLE_MAX_ELEVATION_DELTA_RAD = 0.48;
export const TURNTABLE_ELEVATION_FLOOR_RAD = 0.06;
export const TURNTABLE_ELEVATION_CEIL_RAD = 1.24;

export const SPATIAL_DRILLDOWN_HINT_BY_LAYER: Readonly<
  Record<'S1' | 'S2' | 'S3' | 'S4' | 'S5', string>
> = {
  S1: '点击钻取 → 02 产业链条',
  S2: '点击钻取 → 03 同业对比',
  S3: '点击钻取 → 04 公司财务',
  S4: '点击钻取 → 05 规模运转',
  S5: '点击钻取 → 06 单点模型',
};

export const SPATIAL_DRILLDOWN_HINT_BY_LAYER_EN: Readonly<
  Record<'S1' | 'S2' | 'S3' | 'S4' | 'S5', string>
> = {
  S1: 'Click to drill -> 02 Value Chain',
  S2: 'Click to drill -> 03 Peer Arena',
  S3: 'Click to drill -> 04 Financial Ledger',
  S4: 'Click to drill -> 05 Scaling & Pools',
  S5: 'Click to drill -> 06 Unit Model',
};

export function getSpatialDrilldownHint(
  layer: 'S1' | 'S2' | 'S3' | 'S4' | 'S5',
  lang: 'zh' | 'en' = 'zh',
): string {
  return lang === 'en'
    ? SPATIAL_DRILLDOWN_HINT_BY_LAYER_EN[layer]
    : SPATIAL_DRILLDOWN_HINT_BY_LAYER[layer];
}

export interface StageHoverTelemetry {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly metricText: string;
  readonly badgeText?: string;
  readonly targetLayer: StandardLayerId;
  readonly targetCapsuleId?: string;
  readonly drilldownHint: string;
  readonly worldFocusPoint: Vec3;
}

export interface StageDrilldownRequest {
  readonly sourceLayer: 'S1' | 'S2' | 'S3' | 'S5';
  readonly targetLayer: 'S2' | 'S3' | 'S4' | 'S6';
  readonly worldFocusPoint?: Vec3;
  readonly entityId?: string;
  readonly targetCapsuleId?: string;
}

export function getNextDrilldownLayer(layer: StandardLayerId): StandardLayerId | null {
  const idx = SPATIAL_LAYER_CHAIN.indexOf(layer);
  if (idx < 0 || idx >= SPATIAL_LAYER_CHAIN.length - 1) {
    return null;
  }
  return SPATIAL_LAYER_CHAIN[idx + 1] ?? null;
}

export function getEscapeStepBackLayer(
  activeLayer: StandardLayerId,
  lastSpatialLayer?: StandardLayerId | null,
): StandardLayerId | null {
  if (activeLayer === 'VALUATION') {
    if (lastSpatialLayer && lastSpatialLayer !== 'VALUATION') {
      return lastSpatialLayer;
    }
    return 'S6';
  }
  const idx = SPATIAL_LAYER_CHAIN.indexOf(activeLayer);
  if (idx <= 0) {
    return null;
  }
  return SPATIAL_LAYER_CHAIN[idx - 1] ?? null;
}

export function isPointerTravelDrag(maxTravelPx: number): boolean {
  return Number.isFinite(maxTravelPx) && maxTravelPx > DRAG_CLICK_THRESHOLD_PX;
}

export function clampTurntableAngles(
  azimuthRad: number,
  elevationRad: number,
  options?: { readonly allowWideGlobeOrbit?: boolean; readonly maxAzimuthRad?: number },
): { readonly azimuthRad: number; readonly elevationRad: number } {
  const maxAz =
    typeof options?.maxAzimuthRad === 'number' && Number.isFinite(options.maxAzimuthRad)
      ? Math.max(0.05, options.maxAzimuthRad)
      : options?.allowWideGlobeOrbit
        ? TURNTABLE_GLOBE_MAX_AZIMUTH_RAD
        : TURNTABLE_ISOMETRIC_MAX_AZIMUTH_RAD;
  const az = Math.max(-maxAz, Math.min(maxAz, Number.isFinite(azimuthRad) ? azimuthRad : 0));
  const el = Math.max(
    TURNTABLE_MIN_ELEVATION_DELTA_RAD,
    Math.min(
      TURNTABLE_MAX_ELEVATION_DELTA_RAD,
      Number.isFinite(elevationRad) ? elevationRad : 0,
    ),
  );
  return { azimuthRad: az, elevationRad: el };
}

export function isTurntableRotated(
  azimuthRad: number,
  elevationRad: number,
  pinchZoomFactor: number = 1.0,
): boolean {
  return (
    Math.abs(azimuthRad) > 0.008 ||
    Math.abs(elevationRad) > 0.008 ||
    Math.abs(pinchZoomFactor - 1.0) > 0.01
  );
}

/**
 * Computes the orbited OrthographicCamera world position around `defaultTarget`.
 * Guarantees exact identity (`returns defaultPos`) when `azimuthDeltaRad === 0 && elevationDeltaRad === 0`.
 */
export function computeTurntableCameraPosition(
  defaultPos: Vec3,
  defaultTarget: Vec3,
  azimuthDeltaRad: number,
  elevationDeltaRad: number,
): Vec3 {
  if (Math.abs(azimuthDeltaRad) <= 1e-9 && Math.abs(elevationDeltaRad) <= 1e-9) {
    return defaultPos;
  }
  const ox = defaultPos[0] - defaultTarget[0];
  const oy = defaultPos[1] - defaultTarget[1];
  const oz = defaultPos[2] - defaultTarget[2];
  const radius = Math.hypot(ox, oy, oz);
  if (radius <= 1e-6) {
    return defaultPos;
  }
  const baseElevation = Math.asin(Math.max(-1, Math.min(1, oy / radius)));
  const baseAzimuth = Math.atan2(ox, oz);

  const nextAzimuth = baseAzimuth - azimuthDeltaRad;
  const nextElevation = Math.max(
    TURNTABLE_ELEVATION_FLOOR_RAD,
    Math.min(TURNTABLE_ELEVATION_CEIL_RAD, baseElevation + elevationDeltaRad),
  );

  const horiz = radius * Math.cos(nextElevation);
  return [
    defaultTarget[0] + horiz * Math.sin(nextAzimuth),
    defaultTarget[1] + radius * Math.sin(nextElevation),
    defaultTarget[2] + horiz * Math.cos(nextAzimuth),
  ];
}

/**
 * Smooth cubic-out optical push-in camera pose toward `focusPoint` (`t` in `[0, 1]`).
 */
export function interpolateOpticalPushIn(
  startPos: Vec3,
  startTarget: Vec3,
  startZoom: number,
  focusPoint: Vec3,
  progress01: number,
  zoomMultiplier: number = 1.66,
): {
  readonly position: Vec3;
  readonly target: Vec3;
  readonly zoom: number;
  readonly ease: number;
} {
  const clampedT = Math.max(0, Math.min(1, progress01));
  const ease = 1 - Math.pow(1 - clampedT, 3);

  const endTarget: Vec3 = [
    startTarget[0] + (focusPoint[0] - startTarget[0]) * 0.64,
    startTarget[1] + (focusPoint[1] - startTarget[1]) * 0.64,
    startTarget[2] + (focusPoint[2] - startTarget[2]) * 0.64,
  ];
  const viewOffset: Vec3 = [
    startPos[0] - startTarget[0],
    startPos[1] - startTarget[1],
    startPos[2] - startTarget[2],
  ];
  const target: Vec3 = [
    startTarget[0] + (endTarget[0] - startTarget[0]) * ease,
    startTarget[1] + (endTarget[1] - startTarget[1]) * ease,
    startTarget[2] + (endTarget[2] - startTarget[2]) * ease,
  ];
  const position: Vec3 = [
    target[0] + viewOffset[0],
    target[1] + viewOffset[1],
    target[2] + viewOffset[2],
  ];
  const zoom = startZoom * (1 + (zoomMultiplier - 1) * ease);

  return { position, target, zoom, ease };
}

/**
 * Resolves the closest S5 drilldown hotspot to an arbitrary 3D world-space hit point on S5
 * so clicking ANY 3D assembly (turnaround loop, tokens, vintage cohort pools, or beacons)
 * deterministically triggers the 450ms Blueprint Morph into its matching S6 capsule.
 */
export function resolveNearestS5Hotspot<
  T extends {
    readonly hotspot_id: string;
    readonly target_s6_capsule_id: string;
    readonly anchor_part_id: string;
    readonly label: string;
  },
>(worldPoint: Vec3, hotspots: readonly T[]): T | null {
  if (hotspots.length === 0) return null;
  let best: T = hotspots[0]!;
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < hotspots.length; i++) {
    const hs = hotspots[i]!;
    const anchor = getS5HotspotWorldAnchor(hs.anchor_part_id, i, hotspots.length);
    const dx = worldPoint[0] - anchor[0];
    const dy = worldPoint[1] - anchor[1];
    const dz = worldPoint[2] - anchor[2];
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      best = hs;
    }
  }
  return best;
}
