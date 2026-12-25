import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { useFrame, useThree } from '@react-three/fiber';
import { z } from 'zod';
import { S1MarketSceneSchema } from '../../../src/schema/scene.js';
import { ThemePalette } from '../../lib/colorTokens.js';
import { DraftingMesh } from '../materials/DraftingMesh.js';
import {
  getSpatialDrilldownHint,
  StageDrilldownRequest,
  StageHoverTelemetry,
} from '../interactionContract.js';
import type { UiLang } from '../../i18n/uiStrings.js';

type S1SceneSpec = z.infer<typeof S1MarketSceneSchema>;

export interface ComputeGridTopology3DProps {
  readonly spec: S1SceneSpec;
  readonly bindings: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
  readonly lang?: UiLang;
  readonly hoveredId?: string | null;
  readonly onHoverTelemetry?: (telemetry: StageHoverTelemetry | null) => void;
  readonly onDrilldown?: (request: StageDrilldownRequest) => void;
  readonly shouldSuppressClick?: () => boolean;
}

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

export function formatClusterMetricNumber(val: number): string {
  if (!Number.isFinite(val)) return '0';
  const rounded1 = Number(val.toFixed(1));
  if (Math.abs(val) >= 200 || Number.isInteger(rounded1)) {
    return Math.round(val).toLocaleString('en-US');
  }
  return rounded1.toLocaleString('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

function useGridDomOverlay(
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

const GridWireSegments: React.FC<{
  readonly segmentsFlat: Float32Array;
  readonly colorHex: string;
  readonly linewidthPx?: number;
  readonly opacity?: number;
  readonly dashed?: boolean;
}> = ({ segmentsFlat, colorHex, linewidthPx = 1.15, opacity = 0.85, dashed = false }) => {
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
      dashed,
      dashSize: 0.22,
      gapSize: 0.12,
      transparent: opacity < 1,
      opacity,
      resolution: new THREE.Vector2(Math.max(1, size.width), Math.max(1, size.height)),
    });
    const obj = new LineSegments2(geo, mat);
    obj.computeLineDistances();
    obj.raycast = () => {};
    return { geo, mat, obj };
  }, [segmentsFlat, linewidthPx, opacity, dashed]);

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

type ClusterRole = 'supercompute_hub' | 'core_exchange_mesh' | 'global_edge_grid';

interface ComputeClusterSpec {
  readonly id: string;
  readonly codeLabel: string;
  readonly titleCn: string;
  readonly subtitleCn: string;
  readonly unitLabel: string;
  readonly role: ClusterRole;
  readonly xCenter: number;
  readonly terraceY: number;
  readonly plateW: number;
  readonly plateD: number;
  readonly activeVal: number;
  readonly ceilingVal: number;
  readonly maxH: number;
  readonly accentHex: string;
  readonly accentSoftHex: string;
}

function buildComputeGridDeckTexture(
  clusters: readonly ComputeClusterSpec[],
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

  const worldW = 13.8;
  const worldD = 9.0;
  const wx = (x: number) => ((x + worldW * 0.5) / worldW) * W;
  const wz = (z: number) => ((z + worldD * 0.5) / worldD) * H;

  ctx.fillStyle = palette.surfaceBg;
  ctx.fillRect(0, 0, W, H);

  // Fine engineering survey grid (PURE SCHEMATIC CARTOGRAPHY — ZERO occluded ground text!)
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

  // Double engineering survey border
  ctx.strokeStyle = palette.borderStrong;
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, W - 36, H - 36);
  ctx.lineWidth = 1.2;
  ctx.strokeRect(28, 28, W - 56, H - 56);

  // Inter-region optical trunk routing traces along rear and front corridors
  if (clusters.length >= 2) {
    const xFirst = wx(clusters[0]!.xCenter);
    const xLast = wx(clusters[clusters.length - 1]!.xCenter);
    const zTrunkRear = wz(-3.68);
    const zTrunkFront = wz(2.62);
    ctx.save();
    ctx.strokeStyle = palette.primary;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(xFirst, zTrunkRear);
    ctx.lineTo(xLast, zTrunkRear);
    ctx.stroke();
    ctx.setLineDash([12, 8]);
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(xFirst, zTrunkFront);
    ctx.lineTo(xLast, zTrunkFront);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Per-cluster schematic pad blueprint graphics
  clusters.forEach((cl) => {
    const x0 = wx(cl.xCenter - cl.plateW * 0.5);
    const x1 = wx(cl.xCenter + cl.plateW * 0.5);
    const z0 = wz(-cl.plateD * 0.5 - 0.1);
    const z1 = wz(cl.plateD * 0.5 - 0.1);
    const zw = x1 - x0;
    const zh = z1 - z0;
    const zcx = (x0 + x1) * 0.5;
    const zcy = (z0 + z1) * 0.5;

    ctx.save();
    ctx.fillStyle = palette.subtleBg;
    ctx.fillRect(x0, z0, zw, zh);
    ctx.strokeStyle = cl.accentHex;
    ctx.lineWidth = 2.6;
    ctx.strokeRect(x0, z0, zw, zh);

    ctx.beginPath();
    ctx.rect(x0 + 4, z0 + 4, zw - 8, zh - 8);
    ctx.clip();

    // Orthogonal high-voltage power bus & liquid-cooling distribution trace grid
    ctx.strokeStyle = palette.borderStrong;
    ctx.lineWidth = 1.6;
    for (let k = 1; k <= 5; k++) {
      const yy = z0 + (zh * k) / 6;
      ctx.beginPath();
      ctx.moveTo(x0 + 18, yy);
      ctx.lineTo(x1 - 18, yy);
      ctx.stroke();
    }

    if (cl.role === 'supercompute_hub') {
      // High-voltage substation concentric power rings + 220kV feeder corridors
      ctx.strokeStyle = cl.accentHex;
      ctx.globalAlpha = 0.32;
      ctx.lineWidth = 2.2;
      for (const rFrac of [0.16, 0.28, 0.42]) {
        ctx.beginPath();
        ctx.ellipse(zcx, zcy - 30, zw * rFrac, zh * rFrac * 0.58, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (cl.role === 'core_exchange_mesh') {
      // Radial low-latency transaction / inference mesh spokes
      ctx.strokeStyle = cl.accentHex;
      ctx.globalAlpha = 0.28;
      ctx.setLineDash([8, 6]);
      ctx.lineWidth = 2.2;
      for (let sp = 0; sp < 8; sp++) {
        const ang = (sp / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(zcx, zcy - 20);
        ctx.lineTo(zcx + Math.cos(ang) * zw * 0.48, zcy - 20 + Math.sin(ang) * zh * 0.42);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    } else {
      // Multi-region overseas edge node rings + submarine optical fiber arcs
      ctx.fillStyle = palette.primarySoft;
      ctx.globalAlpha = 0.34;
      ctx.fillRect(x0, z0, zw, zh);
      ctx.globalAlpha = 1;

      const nodes: ReadonlyArray<readonly [number, number, number]> = [
        [zcx - 85, zcy - 140, 68],
        [zcx + 75, zcy - 35, 62],
        [zcx - 55, zcy + 95, 72],
        [zcx + 80, zcy + 175, 52],
      ];
      ctx.fillStyle = palette.surfaceBg;
      ctx.strokeStyle = palette.outlineInk;
      ctx.lineWidth = 1.9;
      for (const [nx, ny, nr] of nodes) {
        ctx.beginPath();
        ctx.arc(nx, ny, nr, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.strokeStyle = cl.accentHex;
      ctx.setLineDash([10, 6]);
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(nodes[0]![0], nodes[0]![1]);
      for (let ni = 1; ni < nodes.length; ni++) {
        ctx.lineTo(nodes[ni]![0], nodes[ni]![1]);
      }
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

interface ProjectedClusterPlaque {
  readonly id: string;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly cardLeft: number;
  readonly cardTop: number;
  readonly cardW: number;
}

/**
 * Museum-Grade Bartosz Ciechanowski x SCMP Isometric Multi-Region AI Supercompute & Fiber Backbone Grid
 * (`compute_grid_topology_3d` — B-01, A-01, A-16):
 * - 100% Pack-driven from `spec.terrain_zones` (or synthesized cleanly from `spec.visual_bindings`);
 * - Stepped survey plinth + 3 regional compute/platform clusters with multi-part merged `DraftingMesh`
 *   liquid-cooled server halls, dry-cooler condenser fans, 220kV substation transformers, headroom pads,
 *   inter-region optical trunk lines, 3D SAM power-envelope gantries & projected DOM plaques!
 */
export const ComputeGridTopology3D: React.FC<ComputeGridTopology3DProps> = ({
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
  const [plaques, setPlaques] = useState<readonly ProjectedClusterPlaque[]>([]);

  const stageHostEl = useMemo(() => {
    if (typeof document === 'undefined') return null;
    return (
      (gl.domElement.closest('[data-testid="persistent-3d-stage"]') as HTMLElement | null) ??
      gl.domElement.parentElement
    );
  }, [gl]);

  const clusters: readonly ComputeClusterSpec[] = useMemo(() => {
    const toneColors = (tone: 'amber' | 'cobalt' | 'emerald') => {
      if (tone === 'amber') return { accentHex: palette.warning, accentSoftHex: palette.warningSoft };
      if (tone === 'emerald') return { accentHex: palette.profit, accentSoftHex: palette.profitSoft };
      return { accentHex: palette.primary, accentSoftHex: palette.primarySoft };
    };
    const roleCycle: readonly ClusterRole[] = [
      'supercompute_hub',
      'core_exchange_mesh',
      'global_edge_grid',
    ];
    const toneCycle: ReadonlyArray<'amber' | 'cobalt' | 'emerald'> = ['amber', 'cobalt', 'emerald'];
    const mapTerrainToRole = (arch: string | undefined, idx: number): ClusterRole => {
      if (arch === 'metro_towers') return 'supercompute_hub';
      if (arch === 'township_shophouses') return 'core_exchange_mesh';
      if (arch === 'overseas_archipelago') return 'global_edge_grid';
      return roleCycle[idx % roleCycle.length]!;
    };

    const configured = spec.terrain_zones;
    const rawEntries =
      configured && configured.length > 0
        ? configured.map((tz, idx) => {
            const activeRaw = bindings[tz.stores_visual_prop];
            const ceilingRaw = bindings[tz.ceiling_visual_prop];
            const activeVal =
              typeof activeRaw === 'number' && Number.isFinite(activeRaw) ? Math.max(0, activeRaw) : 0;
            const ceilingVal =
              typeof ceilingRaw === 'number' && Number.isFinite(ceilingRaw) && ceilingRaw > 0
                ? ceilingRaw
                : Math.max(1, activeVal);
            return {
              id: tz.zone_id,
              codeLabel: tz.code_label ?? `0${idx + 1} · CLUSTER ${idx + 1}`,
              titleCn: tz.title,
              subtitleCn: tz.subtitle,
              unitLabel: tz.unit_label ?? 'MW',
              role: mapTerrainToRole(tz.terrain_archetype, idx),
              tone: tz.accent_tone,
              activeVal,
              ceilingVal,
            };
          })
        : (() => {
            const vbs = spec.visual_bindings;
            const activeBinds = vbs.filter((b) => !/ceiling|cap|limit/i.test(b.visual_prop));
            const ceilBinds = vbs.filter((b) => /ceiling|cap|limit/i.test(b.visual_prop));
            const count = Math.max(2, Math.min(3, activeBinds.length || 3));
            const defaultTitles = ['主算力中心集群', '区域核心计算网', '边缘与出海节点'];
            return Array.from({ length: count }, (_, idx) => {
              const ab = activeBinds[idx % Math.max(1, activeBinds.length)];
              const cb = ceilBinds[idx % Math.max(1, ceilBinds.length)];
              const baseAct = ab && Number.isFinite(bindings[ab.visual_prop])
                ? Math.max(0, bindings[ab.visual_prop]!)
                : 1200 * (idx + 1);
              const activeVal = activeBinds.length >= count ? baseAct : baseAct * [0.46, 0.34, 0.2][idx % 3]!;
              const baseCeil = cb && Number.isFinite(bindings[cb.visual_prop]) && bindings[cb.visual_prop]! > 0
                ? bindings[cb.visual_prop]!
                : Math.max(activeVal * 1.5, 1800);
              const ceilingVal = ceilBinds.length >= count ? baseCeil : baseCeil * [0.46, 0.34, 0.2][idx % 3]!;
              return {
                id: ab && activeBinds.length >= count ? ab.visual_prop : `cluster_${idx + 1}`,
                codeLabel: `0${idx + 1} · GRID ${idx + 1}`,
                titleCn: defaultTitles[idx] ?? `算力集群 ${idx + 1}`,
                subtitleCn: spec.template_params.primary_scale_label,
                unitLabel: ab?.unit_display ?? '单元',
                role: roleCycle[idx % roleCycle.length]!,
                tone: toneCycle[idx % toneCycle.length]!,
                activeVal,
                ceilingVal,
              };
            });
          })();

    const count = rawEntries.length;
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
      const terraceY = isCenter ? 0.44 : 0.32;
      const fillRatio = Math.max(0.1, Math.min(1.0, entry.activeVal / Math.max(1e-6, entry.ceilingVal)));
      const maxH = Number((isCenter ? 2.45 : 2.15 + fillRatio * 0.42).toFixed(3));
      const { accentHex, accentSoftHex } = toneColors(entry.tone);

      return {
        id: entry.id,
        codeLabel: entry.codeLabel,
        titleCn: entry.titleCn,
        subtitleCn: entry.subtitleCn,
        unitLabel: entry.unitLabel,
        role: entry.role,
        xCenter,
        terraceY,
        plateW,
        plateD,
        activeVal: entry.activeVal,
        ceilingVal: entry.ceilingVal,
        maxH,
        accentHex,
        accentSoftHex,
      };
    });
  }, [spec, bindings, palette]);

  const deckTexture = useMemo(() => buildComputeGridDeckTexture(clusters, palette), [clusters, palette]);

  useEffect(() => {
    return () => {
      deckTexture?.dispose();
    };
  }, [deckTexture]);

  // Directional lock + subtle ±1.1° architectural breathing sway + live per-frame DOM plaque projection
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
    const cardW = Math.min(218, Math.max(170, Math.floor((W - 60) / Math.max(2.6, clusters.length + 0.35))));
    const cardH = 68;
    const tmp = new THREE.Vector3();

    camera.updateMatrixWorld();
    const raw = clusters.map((cl) => {
      tmp.set(cl.xCenter, 0.34, 3.15);
      tmp.applyMatrix4(g.matrixWorld);
      tmp.project(camera);
      return {
        cl,
        ax: Math.round(((tmp.x + 1) * 0.5) * W),
        ay: Math.round(((1 - tmp.y) * 0.5) * H),
      };
    });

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

    const next: ProjectedClusterPlaque[] = sorted.map((it, idx) => ({
      id: it.cl.id,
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

  // Build merged multi-part Bartosz isometric industrial geometries per cluster!
  const builtGeos = useMemo(() => {
    const baseParts: THREE.BufferGeometry[] = [];
    // Stepped drafting plinth + beveled skirt
    addBoxPart(baseParts, 14.1, 0.22, 9.3, 0, 0.08, 0);
    addBoxPart(baseParts, 13.8, 0.16, 9.0, 0, 0.21, 0);

    // Inter-region elevated optical fiber backbone viaduct bridges
    const trunkPts: number[] = [];
    const samWirePts: number[] = [];
    const pushSam = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
      samWirePts.push(x0, y0, z0, x1, y1, z1);
    };
    const pushTrunk = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
      trunkPts.push(x0, y0, z0, x1, y1, z1);
    };

    if (clusters.length >= 2) {
      for (let zi = 0; zi < clusters.length - 1; zi++) {
        const leftC = clusters[zi]!;
        const rightC = clusters[zi + 1]!;
        const midX = (leftC.xCenter + rightC.xCenter) * 0.5;
        // Elevated twin optical cable bridge decks
        addBoxPart(baseParts, 1.25, 0.12, 0.34, midX, 0.42, -1.6);
        addBoxPart(baseParts, 1.25, 0.12, 0.28, midX, 0.42, 0.65);

        // Arching high-speed inter-region optical fiber trunk splines (3-segment catenary bridge)
        const y0 = Math.max(leftC.terraceY, rightC.terraceY) + 0.62;
        const yPeak = y0 + 0.58;
        const xA = leftC.xCenter + leftC.plateW * 0.36;
        const xB = rightC.xCenter - rightC.plateW * 0.36;
        for (const zOff of [-1.6, 0.65]) {
          pushTrunk(xA, y0, zOff, midX - 0.35, yPeak, zOff);
          pushTrunk(midX - 0.35, yPeak, zOff, midX + 0.35, yPeak, zOff);
          pushTrunk(midX + 0.35, yPeak, zOff, xB, y0, zOff);
        }
      }
    }

    const perCluster = clusters.map((cl, zi) => {
      const plinthParts: THREE.BufferGeometry[] = [];
      const hallBodies: THREE.BufferGeometry[] = [];
      const headroomPads: THREE.BufferGeometry[] = [];
      const coolingAndAccent: THREE.BufferGeometry[] = [];

      // Elevated regional cluster terrace plinth
      addBoxPart(
        plinthParts,
        cl.plateW - 0.18,
        cl.terraceY - 0.26 + 0.08,
        cl.plateD - 1.55,
        cl.xCenter,
        0.29 + (cl.terraceY - 0.26) * 0.5,
        -0.55,
      );

      const yFloor = cl.terraceY + 0.07;
      const fillRatio = Math.max(0.05, cl.activeVal / Math.max(1e-6, cl.ceilingVal));
      const clampedFill = Math.min(1.0, fillRatio);

      // 3D SAM Power-Envelope Gantry Frame around cluster
      const fx0 = cl.xCenter - (cl.plateW * 0.5 - 0.18);
      const fx1 = cl.xCenter + (cl.plateW * 0.5 - 0.18);
      const fz0 = -3.45;
      const fz1 = 2.25;
      const fyTop = yFloor + cl.maxH;

      for (const cx of [fx0, fx1]) {
        for (const cz of [fz0, fz1]) {
          pushSam(cx, yFloor, cz, cx, fyTop, cz);
        }
      }
      pushSam(fx0, fyTop, fz0, fx1, fyTop, fz0);
      pushSam(fx1, fyTop, fz0, fx1, fyTop, fz1);
      pushSam(fx1, fyTop, fz1, fx0, fyTop, fz1);
      pushSam(fx0, fyTop, fz1, fx0, fyTop, fz0);

      // 50% capacity tick marks + live fill-level Vernier clips
      const fyMid = yFloor + cl.maxH * 0.5;
      pushSam(fx0, fyMid, fz1, fx0 + 0.28, fyMid, fz1);
      pushSam(fx1 - 0.28, fyMid, fz1, fx1, fyMid, fz1);

      const fyLive = yFloor + cl.maxH * Math.min(1.05, fillRatio);
      addBoxPart(coolingAndAccent, 0.24, 0.11, 0.14, fx0 + 0.12, fyLive, fz1);
      addBoxPart(coolingAndAccent, 0.24, 0.11, 0.14, fx1 - 0.12, fyLive, fz1);

      // Build distinct architectural compute/infrastructure blocks per cluster role!
      if (cl.role === 'supercompute_hub') {
        // CLUSTER A: Liquid-Cooled AI Supercompute Halls + Dry-Cooler Roof Fans + 220kV Substation Yard
        const hallCols = 2;
        const hallRows = 4;
        const totalBays = hallCols * hallRows;
        const activeBays = Math.max(2, Math.min(totalBays, Math.round(totalBays * Math.max(0.25, clampedFill))));

        let bayIdx = 0;
        for (let r = 0; r < hallRows; r++) {
          for (let c = 0; c < hallCols; c++) {
            const bx = cl.xCenter + (c === 0 ? -0.82 : 0.82);
            const bz = -2.65 + r * 1.18;
            if (bayIdx < activeBays) {
              const bayH = cl.maxH * (0.38 + 0.36 * clampedFill) * (r < 2 ? 1.06 : 0.88);
              // Main GPU Server Hall Shell
              addBoxPart(hallBodies, 1.32, bayH, 0.86, bx, yFloor + bayH * 0.5, bz);
              // Rooftop Dry-Cooler Plinth + 3 Cylindrical Liquid-Cooling Axial Fan Shrouds
              addBoxPart(coolingAndAccent, 1.18, 0.1, 0.62, bx, yFloor + bayH + 0.05, bz);
              for (let fi = -1; fi <= 1; fi++) {
                addCylPart(coolingAndAccent, 0.13, 0.14, 0.14, 12, bx + fi * 0.36, yFloor + bayH + 0.17, bz);
              }
              // Vertical coolant manifold pipe on front gable
              addBoxPart(coolingAndAccent, 0.12, bayH * 0.84, 0.12, bx + 0.54, yFloor + bayH * 0.42, bz + 0.45);
            } else {
              // Reserved SAM Expansion Pad (headroom bay)
              addBoxPart(headroomPads, 1.28, 0.1, 0.82, bx, yFloor + 0.05, bz);
              addBoxPart(headroomPads, 0.44, 0.07, 0.34, bx - 0.3, yFloor + 0.135, bz);
              addBoxPart(headroomPads, 0.44, 0.07, 0.34, bx + 0.3, yFloor + 0.135, bz);
            }
            bayIdx++;
          }
        }

        // Front High-Voltage 220kV Substation Transformer Yard (powering the AI compute halls)
        const subZ = 1.65;
        for (const sx of [cl.xCenter - 0.95, cl.xCenter + 0.95]) {
          addBoxPart(hallBodies, 0.78, 0.42, 0.58, sx, yFloor + 0.21, subZ);
          for (let bi = -1; bi <= 1; bi++) {
            addCylPart(coolingAndAccent, 0.04, 0.055, 0.28, 8, sx + bi * 0.18, yFloor + 0.56, subZ);
          }
          // High-voltage gantry crossbar
          addBoxPart(hallBodies, 0.06, 0.68, 0.06, sx - 0.34, yFloor + 0.34, subZ - 0.36);
          addBoxPart(hallBodies, 0.06, 0.68, 0.06, sx + 0.34, yFloor + 0.34, subZ - 0.36);
          addBoxPart(coolingAndAccent, 0.78, 0.06, 0.06, sx, yFloor + 0.68, subZ - 0.36);
        }
      } else if (cl.role === 'core_exchange_mesh') {
        // CLUSTER B: Central Twin-Tier Core Platform Exchange Hub + Surrounding Regional Node Pods
        const hubH = cl.maxH * (0.58 + 0.3 * clampedFill);
        // Central Core Exchange Pavilion (tiered stepped datacenter + optical spine bridge)
        addBoxPart(hallBodies, 1.72, hubH * 0.54, 1.48, cl.xCenter, yFloor + hubH * 0.27, -0.6);
        addBoxPart(hallBodies, 1.18, hubH * 0.46, 1.02, cl.xCenter, yFloor + hubH * 0.77, -0.6);
        addBoxPart(coolingAndAccent, 1.24, 0.12, 1.08, cl.xCenter, yFloor + hubH + 0.06, -0.6);
        // Twin vertical fiber core riser towers flanking the central hub
        addCylPart(coolingAndAccent, 0.16, 0.18, hubH + 0.36, 14, cl.xCenter - 0.74, yFloor + (hubH + 0.36) * 0.5, -0.6);
        addCylPart(coolingAndAccent, 0.16, 0.18, hubH + 0.36, 14, cl.xCenter + 0.74, yFloor + (hubH + 0.36) * 0.5, -0.6);

        // 12 surrounding regional transaction / inference compute pods scaled to live penetration!
        const ringPositions: ReadonlyArray<readonly [number, number]> = [
          [-1.38, -2.58], [-0.46, -2.58], [0.46, -2.58], [1.38, -2.58],
          [-1.46, -1.25], [1.46, -1.25],
          [-1.46, 0.18], [1.46, 0.18],
          [-1.38, 1.46], [-0.46, 1.46], [0.46, 1.46], [1.38, 1.46],
        ];
        const activePods = Math.max(3, Math.min(ringPositions.length, Math.round(ringPositions.length * clampedFill)));
        ringPositions.forEach(([dx, dz], pIdx) => {
          const px = cl.xCenter + dx;
          if (pIdx < activePods) {
            const podH = cl.maxH * (0.28 + 0.28 * clampedFill) * (0.85 + 0.25 * Math.cos(pIdx * 1.4 + zi));
            addBoxPart(hallBodies, 0.68, podH, 0.66, px, yFloor + podH * 0.5, dz);
            addBoxPart(coolingAndAccent, 0.58, 0.09, 0.54, px, yFloor + podH + 0.045, dz);
            addCylPart(coolingAndAccent, 0.11, 0.12, 0.1, 10, px, yFloor + podH + 0.13, dz);
          } else {
            addBoxPart(headroomPads, 0.64, 0.09, 0.62, px, yFloor + 0.045, dz);
            addBoxPart(headroomPads, 0.34, 0.06, 0.34, px, yFloor + 0.12, dz);
          }
        });
      } else {
        // CLUSTER C: Multi-Node Overseas Edge Compute & Cross-Border Gateway Archipelago
        const edgeNodes: ReadonlyArray<readonly [number, number, number, number]> = [
          [-0.92, -2.35, 1.38, 1.08],
          [0.86, -1.78, 1.24, 0.96],
          [-0.78, -0.58, 1.44, 1.04],
          [0.92, 0.16, 1.32, 0.98],
          [-0.86, 1.32, 1.26, 0.94],
          [0.82, 1.48, 1.18, 0.88],
        ];
        const activeNodes = Math.max(2, Math.min(edgeNodes.length, Math.round(edgeNodes.length * Math.max(0.3, clampedFill))));
        edgeNodes.forEach(([dx, dz, nw, nd], nIdx) => {
          const nx = cl.xCenter + dx;
          if (nIdx < activeNodes) {
            const nodeH = cl.maxH * (0.34 + 0.36 * clampedFill) * (1.0 - nIdx * 0.055);
            // Stepped regional edge campus plinth + modular server block + gateway tower
            addBoxPart(plinthParts, nw + 0.14, 0.12, nd + 0.14, nx, yFloor + 0.06, dz);
            addBoxPart(hallBodies, nw * 0.84, nodeH, nd * 0.78, nx, yFloor + 0.12 + nodeH * 0.5, dz);
            addBoxPart(coolingAndAccent, nw * 0.74, 0.09, nd * 0.62, nx, yFloor + 0.12 + nodeH + 0.045, dz);
            // Rooftop satellite/optical gateway mast
            addCylPart(coolingAndAccent, 0.04, 0.06, 0.34, 8, nx + nw * 0.24, yFloor + 0.12 + nodeH + 0.22, dz - nd * 0.14);
            addCylPart(hallBodies, 0.18, 0.04, 0.08, 12, nx + nw * 0.24, yFloor + 0.12 + nodeH + 0.4, dz - nd * 0.14, 0.35, 0, 0);
          } else {
            addBoxPart(headroomPads, nw * 0.84, 0.1, nd * 0.78, nx, yFloor + 0.05, dz);
            addBoxPart(headroomPads, nw * 0.42, 0.07, nd * 0.4, nx, yFloor + 0.135, dz);
          }
        });
      }

      return {
        cluster: cl,
        plinthGeo: mergeBucket(plinthParts),
        hallGeo: mergeBucket(hallBodies),
        headroomGeo: mergeBucket(headroomPads),
        accentGeo: mergeBucket(coolingAndAccent),
      };
    });

    const deckPlaneGeo = new THREE.PlaneGeometry(13.8, 9.0);
    deckPlaneGeo.rotateX(-Math.PI / 2);

    return {
      baseGeo: mergeBucket(baseParts),
      perCluster,
      deckPlaneGeo,
      samWireSegments: new Float32Array(samWirePts),
      trunkWireSegments: new Float32Array(trunkPts),
    };
  }, [clusters]);

  useEffect(() => {
    return () => {
      builtGeos.baseGeo.dispose();
      builtGeos.perCluster.forEach((z) => {
        z.plinthGeo.dispose();
        z.hallGeo.dispose();
        z.headroomGeo.dispose();
        z.accentGeo.dispose();
      });
      builtGeos.deckPlaneGeo.dispose();
    };
  }, [builtGeos]);

  const emitClusterHover = (cl: ComputeClusterSpec) => {
    const penPct = ((cl.activeVal / Math.max(1e-6, cl.ceilingVal)) * 100).toFixed(1);
    const v = new THREE.Vector3(cl.xCenter, 0.45, 0).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      -0.58,
    );
    onHoverTelemetry?.({
      id: `s1_zone_${cl.id}`,
      title: cl.titleCn,
      subtitle: cl.subtitleCn,
      metricText:
        lang === 'en'
          ? `Active ${formatClusterMetricNumber(cl.activeVal)} ${cl.unitLabel} / SAM Cap ${formatClusterMetricNumber(cl.ceilingVal)} ${cl.unitLabel}`
          : `当前 ${formatClusterMetricNumber(cl.activeVal)} ${cl.unitLabel} / SAM 上限 ${formatClusterMetricNumber(cl.ceilingVal)} ${cl.unitLabel}`,
      badgeText: lang === 'en' ? `Penetration ${penPct}%` : `渗透率 ${penPct}%`,
      targetLayer: 'S2',
      drilldownHint: getSpatialDrilldownHint('S1', lang),
      worldFocusPoint: [Number(v.x.toFixed(3)), Number(v.y.toFixed(3)), Number(v.z.toFixed(3))],
    });
  };

  const resolveNearestCluster = (worldPt: THREE.Vector3): ComputeClusterSpec | undefined => {
    const g = innerRef.current;
    if (!g || clusters.length === 0) return clusters[0];
    const localPt = g.worldToLocal(worldPt.clone());
    let best = clusters[0]!;
    let bestDist = Infinity;
    for (const cl of clusters) {
      const d = Math.abs(localPt.x - cl.xCenter);
      if (d < bestDist) {
        bestDist = d;
        best = cl;
      }
    }
    return best;
  };

  const fireClusterDrill = (cl: ComputeClusterSpec) => {
    if (shouldSuppressClick?.()) return;
    const v = new THREE.Vector3(cl.xCenter, 0.45, 0).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      -0.58,
    );
    onDrilldown?.({
      sourceLayer: 'S1',
      targetLayer: 'S2',
      worldFocusPoint: [Number(v.x.toFixed(3)), Number(v.y.toFixed(3)), Number(v.z.toFixed(3))],
      entityId: `s1_zone_${cl.id}`,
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
            const cl = clusters.find((z) => z.id === p.id);
            if (!cl) return null;
            const cardMidX = p.cardLeft + p.cardW * 0.5;
            const elbowY = Math.round((p.anchorY + p.cardTop) * 0.5);
            return (
              <g key={p.id}>
                <polyline
                  points={`${cardMidX},${p.cardTop} ${cardMidX},${elbowY} ${p.anchorX},${elbowY} ${p.anchorX},${p.anchorY}`}
                  fill="none"
                  stroke={cl.accentHex}
                  strokeWidth={1.15}
                />
                <circle cx={p.anchorX} cy={p.anchorY} r={2.6} fill={cl.accentHex} />
              </g>
            );
          })}
        </svg>

        {plaques.map((p) => {
          const cl = clusters.find((z) => z.id === p.id);
          if (!cl) return null;
          const penPct = Math.min(199, (cl.activeVal / Math.max(1e-6, cl.ceilingVal)) * 100);
          const isZoneHi = hoveredId === `s1_zone_${cl.id}`;
          return (
            <div
              key={p.id}
              data-testid={`compute-s1-plaque-${p.id}`}
              data-overlay-interactive="true"
              onMouseEnter={() => emitClusterHover(cl)}
              onMouseLeave={() => onHoverTelemetry?.(null)}
              onClick={() => fireClusterDrill(cl)}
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
                border: `1px solid ${cl.accentHex}`,
                borderTop: `2.5px solid ${cl.accentHex}`,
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
                <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--ink)' }}>
                  {cl.titleCn}
                </span>
                <span
                  className="tabular-nums-mono"
                  style={{ fontSize: 11.5, fontWeight: 700, color: cl.accentHex, flexShrink: 0 }}
                >
                  {penPct.toFixed(1)}%
                </span>
              </div>
              <div
                className="tabular-nums-mono"
                style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-secondary)' }}
              >
                {formatClusterMetricNumber(cl.activeVal)} / {formatClusterMetricNumber(cl.ceilingVal)} {cl.unitLabel}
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
                    backgroundColor: cl.accentHex,
                  }}
                />
              </div>
            </div>
          );
        })}
      </>
    ) : null;

  useGridDomOverlay(stageHostEl, 'compute-s1-dom-plaques', 7, s1OverlayNode);

  return (
    <group ref={innerRef} position={[0, -1.92, 0]}>
      {/* Stepped Engineering Survey Plinth */}
      <DraftingMesh
        geometry={builtGeos.baseGeo}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.gridLine}
        onPointerOver={(e) => {
          e.stopPropagation();
          const cl = resolveNearestCluster(e.point);
          if (cl) emitClusterHover(cl);
        }}
        onPointerMove={(e) => {
          e.stopPropagation();
          const cl = resolveNearestCluster(e.point);
          if (cl) emitClusterHover(cl);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHoverTelemetry?.(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          const cl = resolveNearestCluster(e.point);
          if (cl) fireClusterDrill(cl);
        }}
      />

      {/* High-Resolution Orthographic Optical Backbone & Power Grid Deck */}
      {deckTexture && (
        <mesh
          geometry={builtGeos.deckPlaneGeo}
          position={[0, 0.296, 0]}
          onPointerOver={(e) => {
            e.stopPropagation();
            const cl = resolveNearestCluster(e.point);
            if (cl) emitClusterHover(cl);
          }}
          onPointerMove={(e) => {
            e.stopPropagation();
            const cl = resolveNearestCluster(e.point);
            if (cl) emitClusterHover(cl);
          }}
          onPointerOut={(e) => {
            e.stopPropagation();
            onHoverTelemetry?.(null);
          }}
          onClick={(e) => {
            e.stopPropagation();
            const cl = resolveNearestCluster(e.point);
            if (cl) fireClusterDrill(cl);
          }}
        >
          <meshBasicMaterial map={deckTexture} toneMapped={false} />
        </mesh>
      )}

      {/* Per-Cluster Multi-Part Industrial Drafting Meshes */}
      {builtGeos.perCluster.map(({ cluster, plinthGeo, headroomGeo, hallGeo, accentGeo }) => {
        const isZoneHi = hoveredId === `s1_zone_${cluster.id}`;
        const onZoneOver = (e: { stopPropagation: () => void }) => {
          e.stopPropagation();
          emitClusterHover(cluster);
        };
        const onZoneOut = (e: { stopPropagation: () => void }) => {
          e.stopPropagation();
          onHoverTelemetry?.(null);
        };
        const onZoneClick = (e: { stopPropagation: () => void }) => {
          e.stopPropagation();
          fireClusterDrill(cluster);
        };
        return (
          <group key={cluster.id} userData={{ zoneId: cluster.id, drillTarget: 'S2' }}>
            <DraftingMesh
              geometry={plinthGeo}
              fillHex={palette.surfaceBg}
              outlineHex={isZoneHi ? cluster.accentHex : palette.outlineInk}
              creaseHex={palette.gridLine}
              outlineThicknessPx={isZoneHi ? 1.45 : 1.15}
              onPointerOver={onZoneOver}
              onPointerOut={onZoneOut}
              onClick={onZoneClick}
            />
            <DraftingMesh
              geometry={headroomGeo}
              fillHex={palette.subtleBg}
              outlineHex={isZoneHi ? cluster.accentHex : palette.borderStrong}
              creaseHex={palette.gridLine}
              outlineThicknessPx={0.95}
              onPointerOver={onZoneOver}
              onPointerOut={onZoneOut}
              onClick={onZoneClick}
            />
            <DraftingMesh
              geometry={hallGeo}
              fillHex={palette.surfaceBg}
              outlineHex={isZoneHi ? cluster.accentHex : palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={isZoneHi ? 1.55 : 1.2}
              onPointerOver={onZoneOver}
              onPointerOut={onZoneOut}
              onClick={onZoneClick}
            />
            <DraftingMesh
              geometry={accentGeo}
              fillHex={cluster.accentHex}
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

      {/* 3D SAM Power-Envelope Capacity Survey Gantries */}
      <GridWireSegments
        segmentsFlat={builtGeos.samWireSegments}
        colorHex={palette.inkMuted}
        linewidthPx={1.15}
        opacity={0.78}
      />

      {/* Inter-Region High-Speed Optical Fiber Backbone Trunk Lines */}
      {builtGeos.trunkWireSegments.length >= 6 && (
        <GridWireSegments
          segmentsFlat={builtGeos.trunkWireSegments}
          colorHex={palette.primary}
          linewidthPx={1.45}
          opacity={0.85}
          dashed={true}
        />
      )}
    </group>
  );
};
