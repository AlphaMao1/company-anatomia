import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { useFrame, useThree } from '@react-three/fiber';
import { z } from 'zod';
import { S1MarketSceneSchema, S3PeerArenaSceneSchema } from '../../../src/schema/scene.js';
import { ThemePalette } from '../../lib/colorTokens.js';
import { DraftingMesh } from '../materials/DraftingMesh.js';
import {
  formatPeerCapacityValueText,
  formatPeerUnitEconText,
  isNegativeBenchmarkPeer,
  resolveS3ArenaLabels,
} from '../../lib/s3ArenaLabels.js';
import {
  getSpatialDrilldownHint,
  StageDrilldownRequest,
  StageHoverTelemetry,
} from '../interactionContract.js';
import type { UiLang } from '../../i18n/uiStrings.js';

type S1SceneSpec = z.infer<typeof S1MarketSceneSchema>;
type S3SceneSpec = z.infer<typeof S3PeerArenaSceneSchema>;

/**
 * Normalizes any indexed or non-indexed BufferGeometry so `mergeGeometries` always succeeds
 * cleanly with consistent `position` + `normal` attributes.
 */
function normalizeGeoForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIdx = geo.index ? geo.toNonIndexed() : geo.clone();
  nonIdx.computeVertexNormals();
  for (const key of Object.keys(nonIdx.attributes)) {
    if (key !== 'position' && key !== 'normal') {
      nonIdx.deleteAttribute(key);
    }
  }
  return nonIdx;
}

function addBoxPart(
  bucket: THREE.BufferGeometry[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx: number = 0,
  ry: number = 0,
  rz: number = 0,
): void {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx !== 0 || ry !== 0 || rz !== 0) {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
    g.applyMatrix4(m);
  }
  g.translate(x, y, z);
  bucket.push(normalizeGeoForMerge(g));
  g.dispose();
}

function addCylPart(
  bucket: THREE.BufferGeometry[],
  rTop: number,
  rBot: number,
  h: number,
  radialSegs: number,
  x: number,
  y: number,
  z: number,
  rx: number = 0,
  ry: number = 0,
  rz: number = 0,
): void {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, radialSegs);
  if (rx !== 0 || ry !== 0 || rz !== 0) {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
    g.applyMatrix4(m);
  }
  g.translate(x, y, z);
  bucket.push(normalizeGeoForMerge(g));
  g.dispose();
}

function addPitchedRoofPart(
  bucket: THREE.BufferGeometry[],
  widthX: number,
  ridgeH: number,
  depthZ: number,
  x: number,
  yBase: number,
  z: number,
): void {
  const shape = new THREE.Shape();
  shape.moveTo(-widthX * 0.5, 0);
  shape.lineTo(widthX * 0.5, 0);
  shape.lineTo(0, ridgeH);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: depthZ,
    bevelEnabled: false,
  });
  g.translate(x, yBase, z - depthZ * 0.5);
  bucket.push(normalizeGeoForMerge(g));
  g.dispose();
}

function mergeBucket(bucket: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (bucket.length === 0) {
    return normalizeGeoForMerge(new THREE.BoxGeometry(0.001, 0.001, 0.001));
  }
  const merged = mergeGeometries(bucket, false);
  for (const b of bucket) {
    b.dispose();
  }
  return merged ?? normalizeGeoForMerge(new THREE.BoxGeometry(0.001, 0.001, 0.001));
}

function createCanvas2D(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
}

/**
 * Safely renders razor-sharp native DOM overlays onto `[data-testid="persistent-3d-stage"]`
 * via a dedicated `react-dom/client` root (never returning DOM elements into R3F's Three.js reconciler!).
 */
function useStageDomOverlay(
  stageHostEl: HTMLElement | null,
  testId: string,
  zIndex: number,
  content: React.ReactNode,
): void {
  const rootRef = useRef<Root | null>(null);

  useLayoutEffect(() => {
    if (!stageHostEl || typeof document === 'undefined') return undefined;
    const hostDiv = document.createElement('div');
    hostDiv.setAttribute('data-testid', testId);
    hostDiv.style.position = 'absolute';
    hostDiv.style.inset = '0';
    hostDiv.style.pointerEvents = 'none';
    hostDiv.style.zIndex = String(zIndex);
    stageHostEl.appendChild(hostDiv);
    const root = createRoot(hostDiv);
    rootRef.current = root;
    return () => {
      rootRef.current = null;
      queueMicrotask(() => {
        try {
          root.unmount();
        } catch {}
        hostDiv.remove();
      });
    };
  }, [stageHostEl, testId, zIndex]);

  useLayoutEffect(() => {
    rootRef.current?.render(<>{content}</>);
  });
}

/**
 * Helper component for crisp constant-pixel 3D engineering datum wireframes (SAM capacity envelopes,
 * metric dimension gantries) using `LineSegments2 + LineMaterial`.
 */
const EngineeringWireSegments: React.FC<{
  readonly segmentsFlat: Float32Array;
  readonly colorHex: string;
  readonly linewidthPx?: number;
  readonly opacity?: number;
}> = ({ segmentsFlat, colorHex, linewidthPx = 1.15, opacity = 0.88 }) => {
  const size = useThree((s) => s.size);

  const bundle = useMemo(() => {
    const geo = new LineSegmentsGeometry();
    geo.setPositions(
      segmentsFlat.length >= 6 ? segmentsFlat : new Float32Array([0, 0, 0, 0, 0, 0]),
    );
    const mat = new LineMaterial({
      color: new THREE.Color(colorHex).getHex(),
      linewidth: linewidthPx,
      worldUnits: false,
      transparent: opacity < 1,
      opacity,
      resolution: new THREE.Vector2(Math.max(1, size.width), Math.max(1, size.height)),
    });
    const obj = new LineSegments2(geo, mat);
    obj.computeLineDistances();
    obj.raycast = () => {};
    return { geo, mat, obj };
  }, [segmentsFlat, linewidthPx, opacity]);

  useEffect(() => {
    bundle.mat.color.set(colorHex);
    bundle.mat.resolution.set(Math.max(1, size.width), Math.max(1, size.height));
  }, [bundle, colorHex, size.width, size.height]);

  useEffect(() => {
    return () => {
      bundle.geo.dispose();
      bundle.mat.dispose();
    };
  }, [bundle]);

  return <primitive object={bundle.obj} />;
};

// ============================================================================
// 1. MIXUE S1: FT Hybrid 2.5D-in-3D Stepped Topographic Urban & Township Network
// ============================================================================

export interface MixueUrbanTerrain3DProps {
  readonly spec?: S1SceneSpec;
  readonly bindings: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
  readonly lang?: UiLang;
  readonly hoveredId?: string | null;
  readonly onHoverTelemetry?: (telemetry: StageHoverTelemetry | null) => void;
  readonly onDrilldown?: (request: StageDrilldownRequest) => void;
  readonly shouldSuppressClick?: () => boolean;
}

type TerrainArchetype = 'metro_towers' | 'township_shophouses' | 'overseas_archipelago';

interface UrbanZoneSpec {
  readonly id: string;
  readonly codeLabel: string;
  readonly titleCn: string;
  readonly subtitleCn: string;
  readonly unitLabel: string;
  readonly terrainArchetype: TerrainArchetype;
  readonly xCenter: number;
  readonly terraceY: number;
  readonly plateW: number;
  readonly plateD: number;
  readonly activeStores: number;
  readonly ceiling: number;
  readonly maxH: number;
  readonly accentHex: string;
  readonly accentSoftHex: string;
}

function buildMixueS1SurveyTexture(
  zones: readonly UrbanZoneSpec[],
  palette: ThemePalette,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  const W = 2048;
  const H = 1344;
  const canvas = createCanvas2D(W, H);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) return null;

  // World deck spans 13.8u x 9.0u -> map world (x in [-6.9, 6.9], z in [-4.5, 4.5]) to canvas [0..W, 0..H]
  const worldW = 13.8;
  const worldD = 9.0;
  const wx = (x: number) => ((x + worldW * 0.5) / worldW) * W;
  const wz = (z: number) => ((z + worldD * 0.5) / worldD) * H;

  ctx.fillStyle = palette.surfaceBg;
  ctx.fillRect(0, 0, W, H);

  // Outer engineering border & survey grid
  ctx.strokeStyle = palette.gridLine;
  ctx.lineWidth = 1.2;
  const stepPx = W / 28;
  ctx.beginPath();
  for (let gx = stepPx; gx < W; gx += stepPx) {
    ctx.moveTo(gx, 24);
    ctx.lineTo(gx, H - 24);
  }
  for (let gy = stepPx; gy < H; gy += stepPx) {
    ctx.moveTo(24, gy);
    ctx.lineTo(W - 24, gy);
  }
  ctx.stroke();

  // Codex Vitruvian survey compass arcs
  if (palette.showHatchAndVitruvian) {
    ctx.save();
    ctx.strokeStyle = palette.borderStrong;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(W * 0.5, H * 0.5, H * 0.44, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Double hairline survey frame (PURE VECTOR CARTOGRAPHY — ZERO ground text to prevent 3D mesh occlusion!)
  ctx.strokeStyle = palette.borderStrong;
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, W - 36, H - 36);
  ctx.lineWidth = 1.2;
  ctx.strokeRect(28, 28, W - 56, H - 56);

  // Per-zone topographic & cartographic graphics (pure clean rulings, zero occluded text)
  zones.forEach((zone) => {
    const x0 = wx(zone.xCenter - zone.plateW * 0.5);
    const x1 = wx(zone.xCenter + zone.plateW * 0.5);
    const z0 = wz(-zone.plateD * 0.5 - 0.1);
    const z1 = wz(zone.plateD * 0.5 - 0.1);
    const zw = x1 - x0;
    const zh = z1 - z0;
    const zcx = (x0 + x1) * 0.5;
    const zcy = (z0 + z1) * 0.5;

    ctx.save();
    ctx.fillStyle = palette.subtleBg;
    ctx.fillRect(x0, z0, zw, zh);
    ctx.strokeStyle = zone.accentHex;
    ctx.lineWidth = 2.6;
    ctx.strokeRect(x0, z0, zw, zh);

    // Clip topographic lines inside zone plate
    ctx.beginPath();
    ctx.rect(x0 + 4, z0 + 4, zw - 8, zh - 8);
    ctx.clip();

    if (zone.terrainArchetype === 'metro_towers') {
      // Metro ring-road concentric transit loops & riverfront arterial band
      ctx.strokeStyle = palette.borderStrong;
      ctx.lineWidth = 2.0;
      for (const rFrac of [0.18, 0.31, 0.44, 0.58]) {
        ctx.beginPath();
        ctx.ellipse(zcx, zcy, zw * rFrac, zh * rFrac * 0.68, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Urban river channel
      ctx.strokeStyle = palette.primarySoft;
      ctx.lineWidth = 18;
      ctx.beginPath();
      ctx.moveTo(x0, zcy + 140);
      ctx.bezierCurveTo(x0 + zw * 0.35, zcy + 60, x0 + zw * 0.65, zcy + 200, x1, zcy + 95);
      ctx.stroke();
    } else if (zone.terrainArchetype === 'township_shophouses') {
      // Topographic elevation contour rings + radial regional distribution spokes
      ctx.strokeStyle = palette.borderStrong;
      ctx.lineWidth = 1.8;
      for (let c = 1; c <= 6; c++) {
        ctx.beginPath();
        ctx.ellipse(
          zcx + Math.sin(c) * 18,
          zcy,
          zw * (0.12 + c * 0.085),
          zh * (0.09 + c * 0.068),
          0.18 * c,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
      }
      ctx.strokeStyle = zone.accentHex;
      ctx.globalAlpha = 0.28;
      ctx.setLineDash([8, 6]);
      ctx.lineWidth = 2.2;
      for (let sp = 0; sp < 8; sp++) {
        const ang = (sp / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(zcx, zcy);
        ctx.lineTo(zcx + Math.cos(ang) * zw * 0.52, zcy + Math.sin(ang) * zh * 0.45);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    } else {
      // Southeast Asia & 17-Country archipelagic coastlines + maritime cold-chain lanes
      ctx.fillStyle = palette.primarySoft;
      ctx.globalAlpha = 0.42;
      ctx.fillRect(x0, z0, zw, zh);
      ctx.globalAlpha = 1;

      ctx.fillStyle = palette.surfaceBg;
      ctx.strokeStyle = palette.outlineInk;
      ctx.lineWidth = 2.0;
      const islands: ReadonlyArray<readonly [number, number, number, number, number]> = [
        [zcx - 95, zcy - 170, 120, 76, -0.25],
        [zcx + 75, zcy - 65, 112, 68, 0.32],
        [zcx - 60, zcy + 65, 136, 82, 0.14],
        [zcx + 95, zcy + 175, 96, 56, -0.18],
      ];
      for (const [ix, iy, rx, ry, rot] of islands) {
        ctx.beginPath();
        ctx.ellipse(ix, iy, rx, ry, rot, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      ctx.strokeStyle = zone.accentHex;
      ctx.setLineDash([10, 7]);
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x0 + 40, z0 + 130);
      ctx.lineTo(zcx + 75, zcy - 65);
      ctx.lineTo(zcx - 60, zcy + 65);
      ctx.lineTo(zcx + 95, zcy + 175);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  });

  const tex = new THREE.CanvasTexture(canvas as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

interface ProjectedZonePlaque {
  readonly id: UrbanZoneSpec['id'];
  readonly anchorX: number;
  readonly anchorY: number;
  readonly cardLeft: number;
  readonly cardTop: number;
  readonly cardW: number;
}

export const MixueUrbanTerrain3D: React.FC<MixueUrbanTerrain3DProps> = ({
  spec,
  bindings,
  palette,
  lang = 'zh',
  hoveredId = null,
  onHoverTelemetry,
  onDrilldown,
  shouldSuppressClick,
}) => {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const innerRef = useRef<THREE.Group | null>(null);
  const swayTimeRef = useRef<number>(0);
  const lastPlaqueHashRef = useRef<string>('');
  const [plaques, setPlaques] = useState<readonly ProjectedZonePlaque[]>([]);

  const stageHostEl = useMemo(() => {
    if (typeof document === 'undefined') return null;
    return (gl.domElement.closest('[data-testid="persistent-3d-stage"]') as HTMLElement | null) ?? gl.domElement.parentElement;
  }, [gl]);

  // 100% Pack-driven terrain zones (A-01 zero hardcoded company zone strings or static ceilings!)
  const zones: readonly UrbanZoneSpec[] = useMemo(() => {
    const toneColors = (tone: 'amber' | 'cobalt' | 'emerald') => {
      if (tone === 'amber') return { accentHex: palette.warning, accentSoftHex: palette.warningSoft };
      if (tone === 'emerald') return { accentHex: palette.profit, accentSoftHex: palette.profitSoft };
      return { accentHex: palette.primary, accentSoftHex: palette.primarySoft };
    };
    const archetypeCycle: readonly TerrainArchetype[] = [
      'metro_towers',
      'township_shophouses',
      'overseas_archipelago',
    ];
    const toneCycle: ReadonlyArray<'amber' | 'cobalt' | 'emerald'> = ['amber', 'cobalt', 'emerald'];

    const configured = spec?.terrain_zones;
    const rawEntries =
      configured && configured.length > 0
        ? configured.map((tz, idx) => {
            const activeVal = bindings[tz.stores_visual_prop];
            const ceilingVal = bindings[tz.ceiling_visual_prop];
            const activeStores =
              typeof activeVal === 'number' && Number.isFinite(activeVal) ? Math.max(0, activeVal) : 0;
            const ceiling =
              typeof ceilingVal === 'number' && Number.isFinite(ceilingVal) && ceilingVal > 0
                ? ceilingVal
                : Math.max(1, activeStores);
            return {
              id: tz.zone_id,
              codeLabel: tz.code_label ?? `0${idx + 1} · ZONE ${idx + 1}`,
              titleCn: tz.title,
              subtitleCn: tz.subtitle,
              unitLabel: tz.unit_label ?? '家',
              terrainArchetype: tz.terrain_archetype ?? archetypeCycle[idx % archetypeCycle.length]!,
              tone: tz.accent_tone,
              activeStores,
              ceiling,
            };
          })
        : (() => {
            // Generic Company #3 synthesis directly from visual_bindings (zero Mixue constants!)
            const vbs = spec?.visual_bindings ?? [];
            const activeBindings = vbs.filter((b) => !/ceiling|cap|limit/i.test(b.visual_prop));
            const ceilingBindings = vbs.filter((b) => /ceiling|cap|limit/i.test(b.visual_prop));
            const count = Math.max(1, Math.min(3, activeBindings.length || 3));
            return Array.from({ length: count }, (_, idx) => {
              const ab = activeBindings[idx];
              const cb = ceilingBindings[idx];
              const activeStores = ab && Number.isFinite(bindings[ab.visual_prop])
                ? Math.max(0, bindings[ab.visual_prop]!)
                : 1000 * (idx + 1);
              const ceiling = cb && Number.isFinite(bindings[cb.visual_prop]) && bindings[cb.visual_prop]! > 0
                ? bindings[cb.visual_prop]!
                : Math.max(activeStores * 1.4, 1500);
              return {
                id: ab?.visual_prop ?? `zone_${idx + 1}`,
                codeLabel: `0${idx + 1} · TIER ${idx + 1}`,
                titleCn: ab?.visual_prop ?? `区域网格 ${idx + 1}`,
                subtitleCn: spec?.template_params.primary_scale_label ?? '区域密度网络',
                unitLabel: ab?.unit_display ?? '家',
                terrainArchetype: archetypeCycle[idx % archetypeCycle.length]!,
                tone: toneCycle[idx % toneCycle.length]!,
                activeStores,
                ceiling,
              };
            });
          })();

    const count = rawEntries.length;
    const maxCeiling = Math.max(1, ...rawEntries.map((e) => e.ceiling));
    const totalDeckUsable = 12.6;
    const slotW = totalDeckUsable / Math.max(1, count);

    return rawEntries.map((entry, idx) => {
      const isCenter = count === 3 && idx === 1;
      const xCenter =
        count === 3
          ? idx === 0
            ? -4.45
            : idx === 1
              ? 0.0
              : 4.45
          : -totalDeckUsable * 0.5 + slotW * (idx + 0.5);
      const plateW = count === 3 ? (isCenter ? 4.3 : 3.9) : Math.min(4.3, slotW - 0.35);
      const plateD = isCenter ? 7.7 : 7.5;
      const terraceY = isCenter ? 0.44 : 0.3;
      // Dynamically resize 3D SAM ceiling gantry height proportionally to live ceiling driver!
      const ceilingNorm = Math.max(0.18, Math.min(1.0, entry.ceiling / maxCeiling));
      const maxH = Number((1.28 + ceilingNorm * 1.84).toFixed(3));
      const { accentHex, accentSoftHex } = toneColors(entry.tone);

      return {
        id: entry.id,
        codeLabel: entry.codeLabel,
        titleCn: entry.titleCn,
        subtitleCn: entry.subtitleCn,
        unitLabel: entry.unitLabel,
        terrainArchetype: entry.terrainArchetype,
        xCenter,
        terraceY,
        plateW,
        plateD,
        activeStores: entry.activeStores,
        ceiling: entry.ceiling,
        maxH,
        accentHex,
        accentSoftHex,
      };
    });
  }, [spec, bindings, palette]);

  const deckTexture = useMemo(() => buildMixueS1SurveyTexture(zones, palette), [zones, palette]);

  useEffect(() => {
    return () => {
      deckTexture?.dispose();
    };
  }, [deckTexture]);

  // Fix #15-1: Prevent directional Mixue S1 survey table from spinning 180-deg backwards over time!
  // Counter-cancels parent's unbounded globe spin and applies a gentle +-1.1 deg architectural sway,
  // plus projects front-apron 3D anchors to razor-sharp native DOM plaques!
  useFrame((_, delta) => {
    const g = innerRef.current;
    if (!g) return;
    const BASE_ISO_Y = -0.58;
    const parentRotY = g.parent ? g.parent.rotation.y : BASE_ISO_Y;
    if (Math.abs(parentRotY - BASE_ISO_Y) > 1e-5) {
      swayTimeRef.current += delta;
      g.rotation.y = BASE_ISO_Y - parentRotY + Math.sin(swayTimeRef.current * 0.65) * 0.019;
    } else {
      g.rotation.y = 0;
    }
    g.updateMatrixWorld(true);

    const W = Math.max(480, size.width);
    const H = Math.max(360, size.height);
    const cardW = Math.min(208, Math.max(168, Math.floor((W - 64) / 3.4)));
    const cardH = 68;
    const tmp = new THREE.Vector3();

    camera.updateMatrixWorld();
    const raw = zones.map((z) => {
      tmp.set(z.xCenter, 0.32, 3.15);
      tmp.applyMatrix4(g.matrixWorld);
      tmp.project(camera);
      const ax = Math.round(((tmp.x + 1) * 0.5) * W);
      const ay = Math.round(((1 - tmp.y) * 0.5) * H);
      return { z, ax, ay };
    });

    // Place plaques cleanly below the front plinth edge with guaranteed horizontal separation
    const sorted = [...raw].sort((a, b) => a.ax - b.ax);
    const minGap = 12;
    const lefts = sorted.map((it) =>
      Math.max(14, Math.min(W - cardW - 14, Math.round(it.ax - cardW * 0.5))),
    );
    for (let i = 1; i < lefts.length; i++) {
      if (lefts[i]! < lefts[i - 1]! + cardW + minGap) {
        lefts[i] = lefts[i - 1]! + cardW + minGap;
      }
    }
    if (lefts[lefts.length - 1]! > W - cardW - 14) {
      lefts[lefts.length - 1] = W - cardW - 14;
      for (let i = lefts.length - 2; i >= 0; i--) {
        if (lefts[i]! > lefts[i + 1]! - cardW - minGap) {
          lefts[i] = Math.max(14, lefts[i + 1]! - cardW - minGap);
        }
      }
    }

    const next: ProjectedZonePlaque[] = sorted.map((it, idx) => ({
      id: it.z.id,
      anchorX: it.ax,
      anchorY: it.ay,
      cardLeft: lefts[idx]!,
      cardTop: Math.min(H - cardH - 10, Math.max(it.ay + 14, H - cardH - 18)),
      cardW,
    }));

    const hash = next.map((p) => `${p.id}:${p.anchorX},${p.anchorY},${p.cardLeft},${p.cardTop}`).join('|');
    if (hash !== lastPlaqueHashRef.current) {
      lastPlaqueHashRef.current = hash;
      setPlaques(next);
    }
  });

  // Build per-zone merged architectural DraftingMesh geometries so EVERY building facade, plinth,
  // headroom lot, AND roof crown emits exact zone telemetry on hover (MAJ-4)!
  const builtGeos = useMemo(() => {
    const baseParts: THREE.BufferGeometry[] = [];
    // Stepped survey datum table + beveled skirt
    addBoxPart(baseParts, 14.1, 0.22, 9.3, 0, 0.08, 0);
    addBoxPart(baseParts, 13.8, 0.16, 9.0, 0, 0.21, 0);

    // Inter-zone arterial viaduct bridges
    if (zones.length >= 2) {
      for (let zi = 0; zi < zones.length - 1; zi++) {
        const midX = (zones[zi]!.xCenter + zones[zi + 1]!.xCenter) * 0.5;
        addBoxPart(baseParts, 1.1, 0.1, 0.36, midX, 0.34, -0.6);
      }
    }

    const samWirePts: number[] = [];
    const pushSeg = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
      samWirePts.push(x0, y0, z0, x1, y1, z1);
    };

    const perZone = zones.map((zone, zi) => {
      const plinthParts: THREE.BufferGeometry[] = [];
      const facadeBodies: THREE.BufferGeometry[] = [];
      const headroomLots: THREE.BufferGeometry[] = [];
      const crownParts: THREE.BufferGeometry[] = [];

      // Elevated architectural zone plinth
      addBoxPart(
        plinthParts,
        zone.plateW - 0.18,
        zone.terraceY - 0.26 + 0.08,
        zone.plateD - 1.55,
        zone.xCenter,
        0.29 + (zone.terraceY - 0.26) * 0.5,
        -0.55,
      );

      const yFloor = zone.terraceY + 0.07;
      const fillRatio = Math.max(0.03, zone.activeStores / Math.max(1, zone.ceiling));
      const clampedFill = Math.min(1.0, fillRatio);

      // Build crisp 3D SAM capacity envelope gantry frame around the urban parcel field
      const fx0 = zone.xCenter - (zone.plateW * 0.5 - 0.18);
      const fx1 = zone.xCenter + (zone.plateW * 0.5 - 0.18);
      const fz0 = -3.45;
      const fz1 = 2.25;
      const fyTop = yFloor + zone.maxH;

      // 4 vertical corner survey posts + top SAM ceiling datum rectangle
      for (const cx of [fx0, fx1]) {
        for (const cz of [fz0, fz1]) {
          pushSeg(cx, yFloor, cz, cx, fyTop, cz);
        }
      }
      pushSeg(fx0, fyTop, fz0, fx1, fyTop, fz0);
      pushSeg(fx1, fyTop, fz0, fx1, fyTop, fz1);
      pushSeg(fx1, fyTop, fz1, fx0, fyTop, fz1);
      pushSeg(fx0, fyTop, fz1, fx0, fyTop, fz0);

      // 50% mid-capacity survey tick marks on front & side posts
      const fyMid = yFloor + zone.maxH * 0.5;
      pushSeg(fx0, fyMid, fz1, fx0 + 0.26, fyMid, fz1);
      pushSeg(fx1 - 0.26, fyMid, fz1, fx1, fyMid, fz1);

      // Live fill-level Vernier clips around the gantry at current active penetration
      const fyLive = yFloor + zone.maxH * Math.min(1.05, fillRatio);
      addBoxPart(crownParts, 0.24, 0.11, 0.14, fx0 + 0.12, fyLive, fz1);
      addBoxPart(crownParts, 0.24, 0.11, 0.14, fx1 - 0.12, fyLive, fz1);

      // Parcel field: 5 cols x 8 rows = 40 parcels ordered radially from the regional supply hub
      const cols = 5;
      const rows = 8;
      const parcels: Array<{ r: number; c: number; px: number; pz: number; dist: number }> = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const px = zone.xCenter - (cols - 1) * 0.33 + c * 0.66;
          const pz = -3.05 + r * 0.68;
          const dist = Math.hypot((c - 2) * 0.85, (r - 3.2) * 0.72);
          parcels.push({ r, c, px, pz, dist });
        }
      }
      parcels.sort((a, b) => a.dist - b.dist);

      const litCount = Math.max(2, Math.min(parcels.length, Math.round(parcels.length * clampedFill)));

      parcels.forEach((p, rank) => {
        const isCenterHub = rank === 0;
        const isCaptured = rank < litCount;
        const skylineProfile = Math.max(0.32, 1.0 - p.dist * 0.145 + 0.14 * Math.cos(p.r * 1.3 + p.c + zi));
        const targetH = zone.maxH * (0.42 + 0.56 * clampedFill) * skylineProfile;

        if (!isCaptured) {
          addBoxPart(headroomLots, 0.46, 0.08, 0.46, p.px, yFloor + 0.04, p.pz);
          addBoxPart(headroomLots, 0.26, 0.06, 0.26, p.px, yFloor + 0.11, p.pz);
          return;
        }

        if (zone.terrainArchetype === 'metro_towers') {
          const podiumH = Math.min(0.46, targetH * 0.32);
          const towerH = Math.max(0.34, targetH - podiumH);
          addBoxPart(facadeBodies, 0.48, podiumH, 0.48, p.px, yFloor + podiumH * 0.5, p.pz);
          addBoxPart(
            facadeBodies,
            isCenterHub ? 0.38 : 0.31,
            towerH,
            isCenterHub ? 0.38 : 0.31,
            p.px - 0.03,
            yFloor + podiumH + towerH * 0.5,
            p.pz - 0.03,
          );
          addBoxPart(crownParts, 0.36, 0.09, 0.16, p.px + 0.02, yFloor + 0.18, p.pz + 0.22);
          addBoxPart(
            crownParts,
            isCenterHub ? 0.34 : 0.25,
            0.11,
            isCenterHub ? 0.34 : 0.25,
            p.px - 0.03,
            yFloor + podiumH + towerH + 0.055,
            p.pz - 0.03,
          );
        } else if (zone.terrainArchetype === 'township_shophouses') {
          if (isCenterHub) {
            addBoxPart(facadeBodies, 0.58, 0.72, 0.54, p.px, yFloor + 0.36, p.pz);
            addPitchedRoofPart(crownParts, 0.62, 0.24, 0.56, p.px, yFloor + 0.72, p.pz);
            addCylPart(crownParts, 0.12, 0.12, 0.88, 12, p.px - 0.22, yFloor + 0.44, p.pz - 0.18);
            addCylPart(crownParts, 0.12, 0.12, 0.88, 12, p.px + 0.22, yFloor + 0.44, p.pz - 0.18);
          } else {
            const bodyH = Math.max(0.32, targetH * 0.76);
            addBoxPart(facadeBodies, 0.46, bodyH, 0.44, p.px, yFloor + bodyH * 0.5, p.pz);
            addPitchedRoofPart(
              crownParts,
              0.5,
              Math.min(0.24, targetH * 0.22),
              0.46,
              p.px,
              yFloor + bodyH,
              p.pz,
            );
            addBoxPart(crownParts, 0.38, 0.07, 0.14, p.px, yFloor + 0.17, p.pz + 0.22);
          }
        } else {
          if (isCenterHub) {
            addBoxPart(facadeBodies, 0.56, 0.62, 0.52, p.px, yFloor + 0.31, p.pz);
            addBoxPart(crownParts, 0.6, 0.1, 0.18, p.px, yFloor + 0.74, p.pz);
            addBoxPart(crownParts, 0.09, 0.78, 0.09, p.px - 0.22, yFloor + 0.39, p.pz);
            addBoxPart(crownParts, 0.09, 0.78, 0.09, p.px + 0.22, yFloor + 0.39, p.pz);
          } else {
            const shophouseH = Math.max(0.32, targetH * 0.8);
            addBoxPart(facadeBodies, 0.44, shophouseH, 0.44, p.px, yFloor + shophouseH * 0.5, p.pz);
            addBoxPart(crownParts, 0.48, 0.1, 0.48, p.px, yFloor + shophouseH + 0.05, p.pz);
            addBoxPart(crownParts, 0.4, 0.07, 0.16, p.px, yFloor + 0.2, p.pz + 0.22);
          }
        }
      });

      return {
        zone,
        plinthGeo: mergeBucket(plinthParts),
        facadeGeo: mergeBucket(facadeBodies),
        headroomGeo: mergeBucket(headroomLots),
        crownGeo: mergeBucket(crownParts),
      };
    });

    const deckPlaneGeo = new THREE.PlaneGeometry(13.8, 9.0);
    deckPlaneGeo.rotateX(-Math.PI / 2);

    return {
      baseGeo: mergeBucket(baseParts),
      perZone,
      deckPlaneGeo,
      samWireSegments: new Float32Array(samWirePts),
    };
  }, [zones]);

  useEffect(() => {
    return () => {
      builtGeos.baseGeo.dispose();
      builtGeos.perZone.forEach((z) => {
        z.plinthGeo.dispose();
        z.facadeGeo.dispose();
        z.headroomGeo.dispose();
        z.crownGeo.dispose();
      });
      builtGeos.deckPlaneGeo.dispose();
    };
  }, [builtGeos]);

  const emitMixueZoneHover = (zone: UrbanZoneSpec) => {
    const penPct = ((zone.activeStores / Math.max(1, zone.ceiling)) * 100).toFixed(1);
    const v = new THREE.Vector3(zone.xCenter, 0.4, 0).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      -0.58,
    );
    onHoverTelemetry?.({
      id: `s1_zone_${zone.id}`,
      title: zone.titleCn,
      subtitle: zone.subtitleCn,
      metricText:
        lang === 'en'
          ? `Active ${Math.round(zone.activeStores).toLocaleString()} ${zone.unitLabel} / SAM Cap ${Math.round(zone.ceiling).toLocaleString()} ${zone.unitLabel}`
          : `在营 ${Math.round(zone.activeStores).toLocaleString()} ${zone.unitLabel} / SAM 上限 ${Math.round(zone.ceiling).toLocaleString()} ${zone.unitLabel}`,
      badgeText: lang === 'en' ? `Penetration ${penPct}%` : `渗透率 ${penPct}%`,
      targetLayer: 'S2',
      drilldownHint: getSpatialDrilldownHint('S1', lang),
      worldFocusPoint: [Number(v.x.toFixed(3)), Number(v.y.toFixed(3)), Number(v.z.toFixed(3))],
    });
  };

  const resolveNearestZoneForWorldPoint = (worldPt: THREE.Vector3): UrbanZoneSpec | undefined => {
    const g = innerRef.current;
    if (!g || zones.length === 0) return zones[0];
    const localPt = g.worldToLocal(worldPt.clone());
    let best = zones[0]!;
    let bestDist = Infinity;
    for (const z of zones) {
      const d = Math.abs(localPt.x - z.xCenter);
      if (d < bestDist) {
        bestDist = d;
        best = z;
      }
    }
    return best;
  };

  const fireMixueZoneDrill = (zone: UrbanZoneSpec) => {
    if (shouldSuppressClick?.()) return;
    const v = new THREE.Vector3(zone.xCenter, 0.4, 0).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      -0.58,
    );
    onDrilldown?.({
      sourceLayer: 'S1',
      targetLayer: 'S2',
      worldFocusPoint: [Number(v.x.toFixed(3)), Number(v.y.toFixed(3)), Number(v.z.toFixed(3))],
      entityId: `s1_zone_${zone.id}`,
    });
  };

  const s1OverlayNode =
    plaques.length > 0 ? (
      <>
        <svg
          width={size.width}
          height={size.height}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        >
          {plaques.map((p) => {
            const zone = zones.find((z) => z.id === p.id);
            if (!zone) return null;
            const cardMidX = p.cardLeft + p.cardW * 0.5;
            const elbowY = Math.round((p.anchorY + p.cardTop) * 0.5);
            return (
              <g key={p.id}>
                <polyline
                  points={`${cardMidX},${p.cardTop} ${cardMidX},${elbowY} ${p.anchorX},${elbowY} ${p.anchorX},${p.anchorY}`}
                  fill="none"
                  stroke={zone.accentHex}
                  strokeWidth={1.15}
                />
                <circle cx={p.anchorX} cy={p.anchorY} r={2.6} fill={zone.accentHex} />
              </g>
            );
          })}
        </svg>

        {plaques.map((p) => {
          const zone = zones.find((z) => z.id === p.id);
          if (!zone) return null;
          const penPct = Math.min(199, (zone.activeStores / zone.ceiling) * 100);
          const isZoneHi = hoveredId === `s1_zone_${zone.id}`;
          return (
            <div
              key={p.id}
              data-testid={`mixue-s1-plaque-${p.id}`}
              data-overlay-interactive="true"
              onMouseEnter={() => emitMixueZoneHover(zone)}
              onMouseLeave={() => onHoverTelemetry?.(null)}
              onClick={() => fireMixueZoneDrill(zone)}
              style={{
                position: 'absolute',
                left: p.cardLeft,
                top: p.cardTop,
                width: p.cardW,
                padding: '5px 9px 6px',
                boxSizing: 'border-box',
                pointerEvents: 'auto',
                cursor: 'pointer',
                backgroundColor: isZoneHi
                  ? 'var(--prussian-soft)'
                  : 'color-mix(in srgb, var(--surface) 95%, transparent)',
                border: `1px solid ${zone.accentHex}`,
                borderTop: `2.5px solid ${zone.accentHex}`,
                borderRadius: 'var(--radius-control)',
                display: 'flex',
                flexDirection: 'column',
                gap: 3,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 4,
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink)' }}>
                  {zone.titleCn}
                </span>
                <span
                  className="tabular-nums-mono"
                  style={{ fontSize: 11.5, fontWeight: 700, color: zone.accentHex }}
                >
                  {penPct.toFixed(1)}%
                </span>
              </div>
              <div
                className="tabular-nums-mono"
                style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-secondary)' }}
              >
                {Math.round(zone.activeStores).toLocaleString()} / {Math.round(zone.ceiling).toLocaleString()} {zone.unitLabel}
              </div>
              <div
                style={{
                  height: 4,
                  backgroundColor: 'var(--border)',
                  borderRadius: 2,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${Math.min(100, penPct)}%`,
                    height: '100%',
                    backgroundColor: zone.accentHex,
                  }}
                />
              </div>
            </div>
          );
        })}
      </>
    ) : null;

  useStageDomOverlay(stageHostEl, 'mixue-s1-dom-plaques', 7, s1OverlayNode);

  return (
    <group ref={innerRef} position={[0, -1.92, 0]}>
      {/* Stepped Architectural Survey Plinth (resolves nearest zone on hover/click, MAJ-4) */}
      <DraftingMesh
        geometry={builtGeos.baseGeo}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.gridLine}
        onPointerOver={(e) => {
          e.stopPropagation();
          const z = resolveNearestZoneForWorldPoint(e.point);
          if (z) emitMixueZoneHover(z);
        }}
        onPointerMove={(e) => {
          e.stopPropagation();
          const z = resolveNearestZoneForWorldPoint(e.point);
          if (z) emitMixueZoneHover(z);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHoverTelemetry?.(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          const z = resolveNearestZoneForWorldPoint(e.point);
          if (z) fireMixueZoneDrill(z);
        }}
      />

      {/* High-Resolution Orthographic Topographic & Transit Map Blueprint Deck */}
      {deckTexture && (
        <mesh
          geometry={builtGeos.deckPlaneGeo}
          position={[0, 0.296, 0]}
          onPointerOver={(e) => {
            e.stopPropagation();
            const z = resolveNearestZoneForWorldPoint(e.point);
            if (z) emitMixueZoneHover(z);
          }}
          onPointerMove={(e) => {
            e.stopPropagation();
            const z = resolveNearestZoneForWorldPoint(e.point);
            if (z) emitMixueZoneHover(z);
          }}
          onPointerOut={(e) => {
            e.stopPropagation();
            onHoverTelemetry?.(null);
          }}
          onClick={(e) => {
            e.stopPropagation();
            const z = resolveNearestZoneForWorldPoint(e.point);
            if (z) fireMixueZoneDrill(z);
          }}
        >
          <meshBasicMaterial map={deckTexture} toneMapped={false} />
        </mesh>
      )}

      {/* Per-Zone Plinths, Headroom Lots, Building Facades & Semantic Crowns — ALL tagged with zone telemetry (MAJ-4)! */}
      {builtGeos.perZone.map(({ zone, plinthGeo, headroomGeo, facadeGeo, crownGeo }) => {
        const isZoneHi = hoveredId === `s1_zone_${zone.id}`;
        const onZoneOver = (e: { stopPropagation: () => void }) => {
          e.stopPropagation();
          emitMixueZoneHover(zone);
        };
        const onZoneOut = (e: { stopPropagation: () => void }) => {
          e.stopPropagation();
          onHoverTelemetry?.(null);
        };
        const onZoneClick = (e: { stopPropagation: () => void }) => {
          e.stopPropagation();
          fireMixueZoneDrill(zone);
        };
        return (
          <group
            key={zone.id}
            userData={{ zoneId: zone.id, drillTarget: 'S2' }}
          >
            <DraftingMesh
              geometry={plinthGeo}
              fillHex={palette.surfaceBg}
              outlineHex={isZoneHi ? zone.accentHex : palette.outlineInk}
              creaseHex={palette.gridLine}
              outlineThicknessPx={isZoneHi ? 1.45 : 1.15}
              onPointerOver={onZoneOver}
              onPointerOut={onZoneOut}
              onClick={onZoneClick}
            />
            <DraftingMesh
              geometry={headroomGeo}
              fillHex={palette.subtleBg}
              outlineHex={isZoneHi ? zone.accentHex : palette.borderStrong}
              creaseHex={palette.gridLine}
              outlineThicknessPx={0.95}
              onPointerOver={onZoneOver}
              onPointerOut={onZoneOut}
              onClick={onZoneClick}
            />
            <DraftingMesh
              geometry={facadeGeo}
              fillHex={palette.surfaceBg}
              outlineHex={isZoneHi ? zone.accentHex : palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={isZoneHi ? 1.55 : 1.2}
              onPointerOver={onZoneOver}
              onPointerOut={onZoneOut}
              onClick={onZoneClick}
            />
            <DraftingMesh
              geometry={crownGeo}
              fillHex={zone.accentHex}
              outlineHex={palette.outlineInk}
              creaseHex={palette.outlineInk}
              outlineThicknessPx={isZoneHi ? 1.85 : 1.15}
              onPointerOver={onZoneOver}
              onPointerOut={onZoneOut}
              onClick={onZoneClick}
            />
          </group>
        );
      })}

      {/* Crisp Constant-Pixel 3D SAM Capacity Ceiling Survey Gantries */}
      <EngineeringWireSegments
        segmentsFlat={builtGeos.samWireSegments}
        colorHex={palette.inkMuted}
        linewidthPx={1.15}
        opacity={0.78}
      />
    </group>
  );
};

// ============================================================================
// 2. MIXUE S3: SCMP / FT 1:1 True Metric Cutaway Storefront Floorplans
// ============================================================================

export interface MixueStoreChessboard3DProps {
  readonly spec: S3SceneSpec;
  readonly palette: ThemePalette;
  readonly lang?: UiLang;
  readonly selectedPeerId: string | null;
  readonly onSelectPeer: (peerId: string | null) => void;
  readonly hoveredPeerId?: string | null;
  readonly onHoverTelemetry?: (telemetry: StageHoverTelemetry | null) => void;
  readonly onDrilldown?: (request: StageDrilldownRequest) => void;
  readonly shouldSuppressClick?: () => boolean;
}

interface StorePlacement {
  readonly peer: S3SceneSpec['peers'][number];
  readonly widthM: number;
  readonly depthM: number;
  readonly areaSqm: number;
  readonly wU: number;
  readonly dU: number;
  readonly cxU: number;
  readonly czU: number;
  readonly isHeavyLoss: boolean;
}

/** 1 world unit = 2.62 meters -> true 1:1 floorplans with clean breathing room above native DOM plaques */
const S3_METERS_PER_UNIT = 2.62;
const S3_BOARD_W_U = 18.6;
const S3_BOARD_D_U = 7.8;

function buildMixueS3FloorplanDeckTexture(
  placements: readonly StorePlacement[],
  palette: ThemePalette,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  const W = 2048;
  const H = 860;
  const canvas = createCanvas2D(W, H);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) return null;

  const wx = (xU: number) => ((xU + S3_BOARD_W_U * 0.5) / S3_BOARD_W_U) * W;
  const wz = (zU: number) => ((zU + S3_BOARD_D_U * 0.5) / S3_BOARD_D_U) * H;
  const pxPerMeterX = W / (S3_BOARD_W_U * S3_METERS_PER_UNIT);
  const pxPerMeterZ = H / (S3_BOARD_D_U * S3_METERS_PER_UNIT);

  ctx.fillStyle = palette.surfaceBg;
  ctx.fillRect(0, 0, W, H);

  // 1m x 1m fine architectural floorplan grid (PURE RULED DRAFTING GRID — ZERO floor text!)
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (let xm = 1; xm < S3_BOARD_W_U * S3_METERS_PER_UNIT; xm += 1) {
    const px = xm * pxPerMeterX;
    ctx.moveTo(px, 20);
    ctx.lineTo(px, H - 20);
  }
  for (let zm = 1; zm < S3_BOARD_D_U * S3_METERS_PER_UNIT; zm += 1) {
    const pz = zm * pxPerMeterZ;
    ctx.moveTo(20, pz);
    ctx.lineTo(W - 20, pz);
  }
  ctx.stroke();

  // 5m x 5m major metric grid
  ctx.strokeStyle = palette.gridLine;
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  for (let xm = 5; xm < S3_BOARD_W_U * S3_METERS_PER_UNIT; xm += 5) {
    const px = xm * pxPerMeterX;
    ctx.moveTo(px, 20);
    ctx.lineTo(px, H - 20);
  }
  for (let zm = 5; zm < S3_BOARD_D_U * S3_METERS_PER_UNIT; zm += 5) {
    const pz = zm * pxPerMeterZ;
    ctx.moveTo(20, pz);
    ctx.lineTo(W - 20, pz);
  }
  ctx.stroke();

  // Outer double blueprint frame
  ctx.strokeStyle = palette.borderStrong;
  ctx.lineWidth = 3.2;
  ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.lineWidth = 1.2;
  ctx.strokeRect(24, 24, W - 48, H - 48);

  // Clean architectural dimension tick brackets around each store footprint (zero occluded text!)
  placements.forEach((pl) => {
    const xL = wx(pl.cxU - pl.wU * 0.5);
    const xR = wx(pl.cxU + pl.wU * 0.5);
    const zBack = wz(pl.czU - pl.dU * 0.5);
    const zFront = wz(pl.czU + pl.dU * 0.5);
    const accent = pl.peer.is_subject_company
      ? palette.primary
      : pl.isHeavyLoss
        ? palette.danger
        : palette.profit;

    // Frontage & depth architectural extension hairlines
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(xL, zFront + 6);
    ctx.lineTo(xL, zFront + 24);
    ctx.moveTo(xR, zFront + 6);
    ctx.lineTo(xR, zFront + 24);
    ctx.moveTo(xL, zFront + 16);
    ctx.lineTo(xR, zFront + 16);

    ctx.moveTo(xR + 6, zBack);
    ctx.lineTo(xR + 22, zBack);
    ctx.moveTo(xR + 6, zFront);
    ctx.lineTo(xR + 22, zFront);
    ctx.moveTo(xR + 14, zBack);
    ctx.lineTo(xR + 14, zFront);
    ctx.stroke();
  });

  const tex = new THREE.CanvasTexture(canvas as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

interface CutawayStoreMeshes {
  readonly slabGeo: THREE.BufferGeometry;
  readonly wallsGeo: THREE.BufferGeometry;
  readonly equipmentGeo: THREE.BufferGeometry;
  readonly accentGeo: THREE.BufferGeometry;
  readonly dispose: () => void;
}

function buildCutawayStoreInteriorGeometries(pl: StorePlacement): CutawayStoreMeshes {
  const { wU, dU, peer, isHeavyLoss } = pl;
  const slabParts: THREE.BufferGeometry[] = [];
  const wallParts: THREE.BufferGeometry[] = [];
  const equipParts: THREE.BufferGeometry[] = [];
  const accentParts: THREE.BufferGeometry[] = [];

  const wallT = 0.075;
  const wallH = 0.96; // ~2.83m true architectural ceiling height
  const lowCutH = 0.26; // cutaway right/front datum height
  const zBack = -dU * 0.5;
  const zFront = dU * 0.5;
  const xLeft = -wU * 0.5;
  const xRight = wU * 0.5;

  // 1. 1:1 Floor Slab
  addBoxPart(slabParts, wU, 0.12, dU, 0, 0.06, 0);

  // 2. Architectural Cutaway Perimeter & Partition Walls (Full rear + left wall, stepped cutaway right wall)
  addBoxPart(wallParts, wU, wallH, wallT, 0, 0.12 + wallH * 0.5, zBack + wallT * 0.5);
  addBoxPart(wallParts, wallT, wallH, dU, xLeft + wallT * 0.5, 0.12 + wallH * 0.5, 0);
  // Stepped cutaway right wall: full height at rear 30%, waist-cut at front 70% so interior is 100% open to view!
  addBoxPart(
    wallParts,
    wallT,
    wallH,
    dU * 0.3,
    xRight - wallT * 0.5,
    0.12 + wallH * 0.5,
    zBack + dU * 0.15,
  );
  addBoxPart(
    wallParts,
    wallT,
    lowCutH,
    dU * 0.7,
    xRight - wallT * 0.5,
    0.12 + lowCutH * 0.5,
    zBack + dU * 0.65,
  );
  // Front corner structural pilasters supporting the storefront fascia signboard
  addBoxPart(wallParts, 0.1, wallH, 0.1, xLeft + 0.06, 0.12 + wallH * 0.5, zFront - 0.06);
  addBoxPart(wallParts, 0.1, wallH * 0.88, 0.1, xRight - 0.06, 0.12 + wallH * 0.44, zFront - 0.06);

  if (peer.is_subject_company) {
    // MIXUE 28 sqm High-Density Fast-Pickup Storefront:
    // A. Signature cantilevered Snow King fascia signboard + pitched multi-ribbed street canopy
    addBoxPart(accentParts, wU + 0.06, 0.28, 0.14, 0, 0.12 + wallH - 0.06, zFront - 0.02);
    addBoxPart(
      accentParts,
      wU + 0.08,
      0.07,
      0.46,
      0,
      0.12 + wallH - 0.22,
      zFront + 0.18,
      0.24,
      0,
      0,
    );
    // Awning ribs
    for (let rb = -2; rb <= 2; rb++) {
      addBoxPart(
        wallParts,
        0.05,
        0.08,
        0.44,
        rb * (wU * 0.2),
        0.12 + wallH - 0.2,
        zFront + 0.18,
        0.24,
        0,
        0,
      );
    }

    // B. Front Dual-Window Fast-Pickup Service Counter + Cup Sealer + Twin-Spout Soft-Serve Ice-Cream Machine
    const barZ = zFront - 0.34;
    addBoxPart(equipParts, wU * 0.82, 0.36, 0.34, 0.04, 0.3, barZ);
    // Twin-spout soft-serve ice cream machine (left of front bar)
    addBoxPart(accentParts, 0.28, 0.42, 0.26, xLeft + 0.34, 0.69, barZ);
    addCylPart(wallParts, 0.04, 0.04, 0.14, 8, xLeft + 0.3, 0.94, barZ + 0.05);
    addCylPart(wallParts, 0.04, 0.04, 0.14, 8, xLeft + 0.39, 0.94, barZ + 0.05);
    // Automatic cup sealer & POS terminal (center-right of front bar)
    addBoxPart(accentParts, 0.22, 0.3, 0.22, 0.12, 0.63, barZ);
    addBoxPart(wallParts, 0.2, 0.18, 0.14, xRight - 0.28, 0.57, barZ + 0.04, -0.35, 0, 0);

    // C. Mid-zone Stainless Tea Shaker Bench & Modular Commercial Ice Maker
    addBoxPart(equipParts, 0.32, 0.58, dU * 0.38, xLeft + 0.24, 0.41, -0.05);
    addBoxPart(equipParts, wU * 0.48, 0.36, 0.28, 0.16, 0.3, -0.05);
    // 4 syrup/tea dispensers on prep counter
    for (let k = 0; k < 3; k++) {
      addCylPart(accentParts, 0.06, 0.06, 0.24, 10, 0.02 + k * 0.15, 0.6, -0.05);
    }

    // D. Rear Partitioned Daka 65% Self-Supply Walk-in Cold Room & Ingredient Shelving (Zero wasted seating!)
    const coldZ = zBack + dU * 0.22;
    addBoxPart(wallParts, wU * 0.88, 0.66, 0.06, 0, 0.45, zBack + dU * 0.36);
    addBoxPart(accentParts, wU * 0.42, 0.68, dU * 0.26, xLeft + wU * 0.28, 0.46, coldZ);
    addBoxPart(equipParts, wU * 0.36, 0.56, dU * 0.24, xRight - wU * 0.25, 0.4, coldZ);
  } else if (isHeavyLoss) {
    // NAYUKI 165 sqm Heavy-Rent Mall Third-Space Lounge (Negative Cost-Structure Example):
    // A. Mall glass curtain-wall header & recessed lounge signboard
    addBoxPart(accentParts, wU, 0.24, 0.14, 0, 0.12 + wallH - 0.08, zFront - 0.04);
    for (let m = -3; m <= 3; m++) {
      addBoxPart(wallParts, 0.05, lowCutH + 0.18, 0.06, m * (wU / 7), 0.12 + (lowCutH + 0.18) * 0.5, zFront - 0.03);
    }

    // B. Rear-left Beverage Bar + Central Glass Bakery Display Island (~22% of floor area)
    addBoxPart(equipParts, wU * 0.56, 0.38, 0.42, xLeft + wU * 0.32, 0.31, zBack + 0.68);
    addBoxPart(equipParts, 0.42, 0.66, 1.35, xLeft + 0.32, 0.45, zBack + 1.05);
    // Bakery showcase island
    addBoxPart(wallParts, wU * 0.38, 0.36, 0.52, xLeft + wU * 0.34, 0.3, -0.35);
    addBoxPart(accentParts, wU * 0.36, 0.16, 0.48, xLeft + wU * 0.34, 0.56, -0.35);

    // C. Sprawling Low-Turnover Third-Space Lounge Seating (~78% of expensive mall floor area!)
    // 3x3 grid of cafe tables + chairs + perimeter banquette sofas
    for (let tr = 0; tr < 3; tr++) {
      for (let tc = 0; tc < 3; tc++) {
        const tx = -0.15 + tc * 0.96;
        const tz = -0.95 + tr * 1.05;
        // Cafe table pedestal + tabletop
        addCylPart(accentParts, 0.22, 0.22, 0.05, 12, tx, 0.38, tz);
        addCylPart(wallParts, 0.04, 0.08, 0.24, 8, tx, 0.24, tz);
        // Pair of lounge chairs flanking each table
        addBoxPart(equipParts, 0.18, 0.22, 0.18, tx - 0.31, 0.23, tz);
        addBoxPart(equipParts, 0.18, 0.22, 0.18, tx + 0.31, 0.23, tz);
      }
    }
    // Perimeter upholstered banquette sofa bench along back-right & front lounge zone
    addBoxPart(accentParts, wU * 0.34, 0.3, 0.34, xRight - wU * 0.22, 0.27, zBack + 0.32);
    addBoxPart(accentParts, 0.32, 0.28, dU * 0.52, xLeft + 0.28, 0.26, zFront - dU * 0.32);
  } else {
    // MID-TIER FRANCHISE PEERS (Guming 42 sqm / Chabaidao 38 sqm / Auntea Jenny 40 sqm):
    // Storefront fascia header + takeaway rider pickup shelf
    addBoxPart(accentParts, wU + 0.04, 0.24, 0.14, 0, 0.12 + wallH - 0.08, zFront - 0.03);
    addBoxPart(equipParts, wU * 0.78, 0.36, 0.34, -0.05, 0.3, zFront - 0.38);
    // Fresh-fruit prep & blender L-bench
    addBoxPart(equipParts, 0.34, 0.38, dU * 0.48, xLeft + 0.26, 0.31, -0.08);
    for (let b = 0; b < 3; b++) {
      addCylPart(accentParts, 0.055, 0.065, 0.22, 8, xLeft + 0.26, 0.61, -0.45 + b * 0.34);
    }
    // Rear cold-chain fruit storage room
    addBoxPart(wallParts, wU * 0.86, 0.62, 0.06, 0, 0.43, zBack + dU * 0.3);
    addBoxPart(accentParts, wU * 0.46, 0.64, dU * 0.22, xLeft + wU * 0.28, 0.44, zBack + dU * 0.16);
    // 2 small customer waiting stools along right cutaway wall
    addCylPart(equipParts, 0.1, 0.1, 0.22, 10, xRight - 0.24, 0.23, 0.22);
    addCylPart(equipParts, 0.1, 0.1, 0.22, 10, xRight - 0.24, 0.23, 0.62);
  }

  const slabGeo = mergeBucket(slabParts);
  const wallsGeo = mergeBucket(wallParts);
  const equipmentGeo = mergeBucket(equipParts);
  const accentGeo = mergeBucket(accentParts);

  return {
    slabGeo,
    wallsGeo,
    equipmentGeo,
    accentGeo,
    dispose: () => {
      slabGeo.dispose();
      wallsGeo.dispose();
      equipmentGeo.dispose();
      accentGeo.dispose();
    },
  };
}

interface ProjectedStorePlaque {
  readonly peerId: string;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly cardLeft: number;
  readonly cardTop: number;
  readonly cardW: number;
}

export const MixueStoreChessboard3D: React.FC<MixueStoreChessboard3DProps> = ({
  spec,
  palette,
  lang = 'zh',
  selectedPeerId,
  onSelectPeer,
  onHoverTelemetry,
  onDrilldown,
  shouldSuppressClick,
}) => {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const boardGroupRef = useRef<THREE.Group | null>(null);
  const lastPlaqueHashRef = useRef<string>('');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [storePlaques, setStorePlaques] = useState<readonly ProjectedStorePlaque[]>([]);

  const stageHostEl = useMemo(() => {
    if (typeof document === 'undefined') return null;
    return (gl.domElement.closest('[data-testid="persistent-3d-stage"]') as HTMLElement | null) ?? gl.domElement.parentElement;
  }, [gl]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    document.body.style.cursor = hoveredId ? 'pointer' : 'auto';
    return () => {
      document.body.style.cursor = 'auto';
    };
  }, [hoveredId]);

  const labels = useMemo(() => resolveS3ArenaLabels(spec, lang), [spec, lang]);

  const placements: readonly StorePlacement[] = useMemo(() => {
    const gapU = 0.84;
    const raw = spec.peers.map((peer) => {
      const areaSqm = peer.physical_height_or_area_m;
      const widthM = peer.physical_width_or_diameter_m;
      const depthM = areaSqm / Math.max(0.5, widthM);
      const wU = widthM / S3_METERS_PER_UNIT;
      const dU = depthM / S3_METERS_PER_UNIT;
      return {
        peer,
        widthM,
        depthM,
        areaSqm,
        wU,
        dU,
        isHeavyLoss: isNegativeBenchmarkPeer(peer, spec),
      };
    });

    const totalSpanU =
      raw.reduce((acc, it) => acc + it.wU, 0) + gapU * Math.max(0, raw.length - 1);
    let cursor = -totalSpanU * 0.5;
    const rearDatumZ = -2.85;

    return raw.map((it) => {
      const cxU = cursor + it.wU * 0.5;
      cursor += it.wU + gapU;
      const czU = rearDatumZ + it.dU * 0.5;
      return { ...it, cxU, czU };
    });
  }, [spec]);

  const boardAssets = useMemo(() => {
    const plinthParts: THREE.BufferGeometry[] = [];
    addBoxPart(plinthParts, S3_BOARD_W_U + 0.34, 0.24, S3_BOARD_D_U + 0.34, 0, -0.14, 0);
    const boardPlinthGeo = mergeBucket(plinthParts);

    const deckPlaneGeo = new THREE.PlaneGeometry(S3_BOARD_W_U, S3_BOARD_D_U);
    deckPlaneGeo.rotateX(-Math.PI / 2);

    const stores = placements.map((pl) => ({
      placement: pl,
      meshes: buildCutawayStoreInteriorGeometries(pl),
    }));

    return {
      boardPlinthGeo,
      deckPlaneGeo,
      stores,
    };
  }, [placements]);

  const deckTexture = useMemo(
    () => buildMixueS3FloorplanDeckTexture(placements, palette),
    [placements, palette],
  );

  useEffect(() => {
    return () => {
      boardAssets.boardPlinthGeo.dispose();
      boardAssets.deckPlaneGeo.dispose();
      boardAssets.stores.forEach((s) => s.meshes.dispose());
    };
  }, [boardAssets]);

  useEffect(() => {
    return () => {
      deckTexture?.dispose();
    };
  }, [deckTexture]);

  // Project each 3D storefront front-plinth anchor into crisp native DOM plaques with 0px overlap!
  useFrame(() => {
    const g = boardGroupRef.current;
    if (!g) return;
    g.updateMatrixWorld(true);

    const W = Math.max(480, size.width);
    const H = Math.max(360, size.height);
    const count = Math.max(1, placements.length);
    const minGap = 8;
    const cardW = Math.min(158, Math.max(120, Math.floor((W - 28 - minGap * (count - 1)) / count)));
    const cardH = 74;
    const tmp = new THREE.Vector3();

    camera.updateMatrixWorld();
    const raw = placements.map((pl) => {
      tmp.set(pl.cxU, 0.08, pl.czU + pl.dU * 0.5 + 0.08);
      tmp.applyMatrix4(g.matrixWorld);
      tmp.project(camera);
      return {
        pl,
        ax: Math.round(((tmp.x + 1) * 0.5) * W),
        ay: Math.round(((1 - tmp.y) * 0.5) * H),
      };
    });

    const sorted = [...raw].sort((a, b) => a.ax - b.ax);
    const lefts = sorted.map((r) =>
      Math.max(12, Math.min(W - cardW - 12, Math.round(r.ax - cardW * 0.5))),
    );
    for (let i = 1; i < lefts.length; i++) {
      if (lefts[i]! < lefts[i - 1]! + cardW + minGap) {
        lefts[i] = lefts[i - 1]! + cardW + minGap;
      }
    }
    if (lefts[lefts.length - 1]! > W - cardW - 12) {
      lefts[lefts.length - 1] = W - cardW - 12;
      for (let i = lefts.length - 2; i >= 0; i--) {
        if (lefts[i]! > lefts[i + 1]! - cardW - minGap) {
          lefts[i] = Math.max(12, lefts[i + 1]! - cardW - minGap);
        }
      }
    }

    const rowTop = H - cardH - 10;
    const next: ProjectedStorePlaque[] = sorted.map((r, idx) => ({
      peerId: r.pl.peer.id,
      anchorX: r.ax,
      anchorY: r.ay,
      cardLeft: lefts[idx]!,
      cardTop: rowTop,
      cardW,
    }));

    const hash = next.map((p) => `${p.peerId}:${p.anchorX},${p.anchorY},${p.cardLeft}`).join('|');
    if (hash !== lastPlaqueHashRef.current) {
      lastPlaqueHashRef.current = hash;
      setStorePlaques(next);
    }
  });

  const computeStoreWorldAnchor = (pl: StorePlacement): readonly [number, number, number] => {
    const v = new THREE.Vector3(pl.cxU, 0.45, pl.czU);
    v.applyEuler(new THREE.Euler(0.56, -0.2, 0));
    v.y -= 0.35;
    return [Number(v.x.toFixed(3)), Number(v.y.toFixed(3)), Number(v.z.toFixed(3))];
  };

  const emitStoreHover = (pl: StorePlacement) => {
    setHoveredId(pl.peer.id);
    const capText = formatPeerCapacityValueText(pl.peer, spec, false, lang);
    const unitText = formatPeerUnitEconText(pl.peer, lang);
    onHoverTelemetry?.({
      id: pl.peer.id,
      title: `${pl.peer.company_name} · ${pl.peer.product_or_format_name}`,
      subtitle:
        lang === 'en'
          ? `1:1 Scale ${pl.areaSqm}m² (${pl.widthM.toFixed(1)}m × ${pl.depthM.toFixed(1)}m)`
          : `1:1 比例尺 ${pl.areaSqm}㎡ (${pl.widthM.toFixed(1)}m × ${pl.depthM.toFixed(1)}m)`,
      metricText: `${labels.capacityBarLabel} ${capText} · ${labels.unitEconomicsBarLabel} ${unitText}`,
      badgeText: `${labels.ratioShortLabel} ${Math.round(pl.peer.reusable_or_self_owned_ratio * 100)}%`,
      targetLayer: 'S4',
      drilldownHint:
        lang === 'en'
          ? `${getSpatialDrilldownHint('S3', lang)} (Frozen Strip)`
          : `${getSpatialDrilldownHint('S3', lang)}（冻结铭牌）`,
      worldFocusPoint: computeStoreWorldAnchor(pl),
    });
  };

  const clearStoreHover = (peerId: string) => {
    setHoveredId((prev) => (prev === peerId ? null : prev));
    onHoverTelemetry?.(null);
  };

  const fireStoreDrill = (pl: StorePlacement) => {
    if (shouldSuppressClick?.()) return;
    if (onDrilldown) {
      onDrilldown({
        sourceLayer: 'S3',
        targetLayer: 'S4',
        worldFocusPoint: computeStoreWorldAnchor(pl),
        entityId: pl.peer.id,
      });
    }
    onSelectPeer(pl.peer.id);
  };

  const s3OverlayNode =
    storePlaques.length > 0 ? (
      <>
        <div
          className="tabular-nums-mono"
          style={{
            position: 'absolute',
            right: 18,
            top: 140,
            padding: '3px 9px',
            fontSize: 11,
            fontWeight: 600,
            color: 'var(--ink-secondary)',
            backgroundColor: 'color-mix(in srgb, var(--surface) 94%, transparent)',
            border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-pill)',
          }}
        >
          {lang === 'en'
            ? 'SCMP 1:1 Architectural Floorplan Scale · Minor 1.0m × 1.0m · Major 5.0m × 5.0m'
            : 'SCMP 1:1 建筑平面比例尺 · 细格 1.0m × 1.0m · 粗格 5.0m × 5.0m'}
        </div>

        <svg
          width={size.width}
          height={size.height}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        >
          {storePlaques.map((sp) => {
            const pl = placements.find((x) => x.peer.id === sp.peerId);
            if (!pl) return null;
            const accent = pl.peer.is_subject_company
              ? palette.primary
              : pl.isHeavyLoss
                ? palette.danger
                : palette.profit;
            const isHi = selectedPeerId === sp.peerId || hoveredId === sp.peerId;
            const cardMidX = sp.cardLeft + sp.cardW * 0.5;
            const elbowY = Math.round((sp.anchorY + sp.cardTop) * 0.55);
            return (
              <g key={sp.peerId}>
                <polyline
                  points={`${cardMidX},${sp.cardTop} ${cardMidX},${elbowY} ${sp.anchorX},${elbowY} ${sp.anchorX},${sp.anchorY}`}
                  fill="none"
                  stroke={accent}
                  strokeWidth={isHi ? 1.6 : 1.1}
                />
                <circle cx={sp.anchorX} cy={sp.anchorY} r={2.6} fill={accent} />
              </g>
            );
          })}
        </svg>

        {storePlaques.map((sp) => {
          const pl = placements.find((x) => x.peer.id === sp.peerId);
          if (!pl) return null;
          const { peer, areaSqm, widthM, depthM, isHeavyLoss } = pl;
          const accent = peer.is_subject_company
            ? palette.primary
            : isHeavyLoss
              ? palette.danger
              : palette.profit;
          const isHi = selectedPeerId === sp.peerId || hoveredId === sp.peerId;
          const capCompact = formatPeerCapacityValueText(peer, spec, true, lang);
          const unitCompact = formatPeerUnitEconText(peer, lang);
          const negLabel = spec.arena_labels
            ? labels.negativeBenchmarkBadge
            : lang === 'en'
              ? 'Heavy-Rent Loss'
              : '重租亏损反例';

          return (
            <div
              key={sp.peerId}
              data-testid={`mixue-s3-plaque-${sp.peerId}`}
              data-overlay-interactive="true"
              onMouseEnter={() => emitStoreHover(pl)}
              onMouseLeave={() => clearStoreHover(peer.id)}
              onClick={() => fireStoreDrill(pl)}
              style={{
                position: 'absolute',
                left: sp.cardLeft,
                top: sp.cardTop,
                width: sp.cardW,
                padding: '5px 7px',
                boxSizing: 'border-box',
                pointerEvents: 'auto',
                cursor: 'pointer',
                backgroundColor: isHi
                  ? 'var(--prussian-soft)'
                  : 'color-mix(in srgb, var(--surface) 95%, transparent)',
                border: `1px solid ${isHi ? accent : 'var(--border-strong)'}`,
                borderTop: `2.5px solid ${accent}`,
                borderRadius: 'var(--radius-control)',
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 4,
                }}
              >
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    color: 'var(--ink)',
                    lineHeight: 1.2,
                    whiteSpace: 'normal',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {peer.company_name}
                </span>
                <span
                  className="tabular-nums-mono"
                  style={{ fontSize: 11, fontWeight: 700, color: accent, flexShrink: 0 }}
                >
                  {areaSqm}
                  {lang === 'en' ? 'm²' : '㎡'}
                </span>
              </div>
              <div
                className="tabular-nums-mono"
                style={{ fontSize: 10, fontWeight: 600, color: 'var(--ink-secondary)' }}
              >
                {widthM.toFixed(1)}×{depthM.toFixed(1)}m · {unitCompact}
              </div>
              <div
                className="tabular-nums-mono"
                style={{
                  fontSize: 9.5,
                  fontWeight: 600,
                  lineHeight: 1.2,
                  color: isHeavyLoss ? 'var(--danger)' : 'var(--ink-muted)',
                  whiteSpace: 'normal',
                  overflowWrap: 'anywhere',
                }}
              >
                {isHeavyLoss
                  ? `${capCompact} · ${negLabel}`
                  : `${capCompact} · ${labels.ratioShortLabel}${lang === 'en' ? ' ' : ''}${Math.round(peer.reusable_or_self_owned_ratio * 100)}%`}
              </div>
            </div>
          );
        })}
      </>
    ) : null;

  useStageDomOverlay(stageHostEl, 'mixue-s3-dom-plaques', 7, s3OverlayNode);

  return (
    <group ref={boardGroupRef} position={[0, -0.35, 0]} rotation={[0.56, -0.2, 0]}>
      {/* Architectural Drafting Presentation Board Plinth */}
      <DraftingMesh
        geometry={boardAssets.boardPlinthGeo}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.gridLine}
      />

      {/* SCMP 1m x 1m Metric Grid, Dimension Callouts & Brand Architectural Nameplates */}
      {deckTexture && (
        <mesh geometry={boardAssets.deckPlaneGeo} position={[0, -0.012, 0]}>
          <meshBasicMaterial map={deckTexture} toneMapped={false} />
        </mesh>
      )}

      {/* 1:1 True Metric Cutaway Storefront Floorplans */}
      {boardAssets.stores.map(({ placement, meshes }) => {
        const { peer, cxU, czU, isHeavyLoss } = placement;
        const isSelected = selectedPeerId === peer.id;
        const isHovered = hoveredId === peer.id;
        const outlinePx = isSelected ? 1.85 : isHovered ? 1.55 : 1.2;

        const slabFill = peer.is_subject_company
          ? palette.primarySoft
          : isHeavyLoss
            ? palette.dangerSoft
            : palette.subtleBg;

        const accentFill = peer.is_subject_company
          ? palette.primary
          : isHeavyLoss
            ? palette.danger
            : palette.profit;

        const equipFill = peer.is_subject_company
          ? palette.profit
          : isHeavyLoss
            ? palette.subtleBg
            : palette.warning;

        return (
          <group
            key={peer.id}
            position={[cxU, 0, czU]}
            onPointerOver={(e) => {
              e.stopPropagation();
              emitStoreHover(placement);
            }}
            onPointerOut={(e) => {
              e.stopPropagation();
              clearStoreHover(peer.id);
            }}
            onClick={(e) => {
              e.stopPropagation();
              fireStoreDrill(placement);
            }}
          >
            {/* 1:1 Floor Slab (45-deg crimson hatch on 165 sqm heavy-rent third-space negative benchmark) */}
            <DraftingMesh
              geometry={meshes.slabGeo}
              fillHex={slabFill}
              hatched={isHeavyLoss}
              hatchColorHex={palette.danger}
              outlineHex={palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={outlinePx}
            />

            {/* Cutaway Structural Walls & Framing */}
            <DraftingMesh
              geometry={meshes.wallsGeo}
              fillHex={palette.surfaceBg}
              outlineHex={palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={outlinePx}
            />

            {/* Interior Ice-Bars, Shaker Counters, Coolers / Lounge Chairs */}
            <DraftingMesh
              geometry={meshes.equipmentGeo}
              fillHex={equipFill}
              outlineHex={palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={1.1}
            />

            {/* Storefront Awnings, Signboards, Soft-Serve Machines & Walk-in Cold Storage / Dead Lounge Tables */}
            <DraftingMesh
              geometry={meshes.accentGeo}
              fillHex={accentFill}
              hatched={isHeavyLoss}
              hatchColorHex={palette.outlineInk}
              outlineHex={palette.outlineInk}
              creaseHex={palette.outlineInk}
              outlineThicknessPx={1.15}
            />
          </group>
        );
      })}
    </group>
  );
};
