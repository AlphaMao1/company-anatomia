import React, { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { useThree } from '@react-three/fiber';
import { z } from 'zod';
import { S3PeerArenaSceneSchema } from '../../../src/schema/scene.js';
import { ThemePalette } from '../../lib/colorTokens.js';
import { DraftingMesh } from '../materials/DraftingMesh.js';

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
  readonly bindings: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
}

interface UrbanZoneSpec {
  readonly id: 'tier12' | 'tier3_township' | 'overseas_17';
  readonly codeLabel: string;
  readonly titleCn: string;
  readonly subtitleCn: string;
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

  // Double hairline survey frame
  ctx.strokeStyle = palette.borderStrong;
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, W - 36, H - 36);
  ctx.lineWidth = 1.2;
  ctx.strokeRect(28, 28, W - 56, H - 56);

  // Top & Bottom Survey Title Ribbons
  ctx.fillStyle = palette.ink;
  ctx.font = '700 24px "JetBrains Mono", "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    'SCALE 10^7 m · 中国全线级(含30,000乡镇)与海外17国门店渗透地形沙盘',
    48,
    60,
  );
  ctx.textAlign = 'right';
  ctx.fillStyle = palette.primary;
  const totalActive = Math.round(zones.reduce((acc, z) => acc + z.activeStores, 0));
  const totalCeiling = zones.reduce((acc, z) => acc + z.ceiling, 0);
  ctx.fillText(
    `GLOBAL ACTIVE: ${totalActive.toLocaleString()} / SAM ${totalCeiling.toLocaleString()} STORES (${((totalActive / totalCeiling) * 100).toFixed(1)}%)`,
    W - 48,
    60,
  );

  // Per-zone topographic & cartographic graphics
  zones.forEach((zone) => {
    const x0 = wx(zone.xCenter - zone.plateW * 0.5);
    const x1 = wx(zone.xCenter + zone.plateW * 0.5);
    const z0 = wz(-zone.plateD * 0.5 + 0.15);
    const z1 = wz(zone.plateD * 0.5 + 0.15);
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

    if (zone.id === 'tier12') {
      // Metro ring-road concentric transit loops & riverfront arterial band
      ctx.strokeStyle = palette.borderStrong;
      ctx.lineWidth = 2.0;
      for (const rFrac of [0.18, 0.31, 0.44, 0.58]) {
        ctx.beginPath();
        ctx.ellipse(zcx, zcy - 20, zw * rFrac, zh * rFrac * 0.68, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Urban river channel
      ctx.strokeStyle = palette.primarySoft;
      ctx.lineWidth = 18;
      ctx.beginPath();
      ctx.moveTo(x0, zcy + 140);
      ctx.bezierCurveTo(x0 + zw * 0.35, zcy + 60, x0 + zw * 0.65, zcy + 200, x1, zcy + 95);
      ctx.stroke();
    } else if (zone.id === 'tier3_township') {
      // Topographic elevation contour rings + 31-warehouse radial cold-chain spokes
      ctx.strokeStyle = palette.borderStrong;
      ctx.lineWidth = 1.8;
      for (let c = 1; c <= 6; c++) {
        ctx.beginPath();
        ctx.ellipse(
          zcx + Math.sin(c) * 18,
          zcy - 10,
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
        ctx.moveTo(zcx, zcy - 10);
        ctx.lineTo(zcx + Math.cos(ang) * zw * 0.52, zcy - 10 + Math.sin(ang) * zh * 0.45);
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

      // Stylised archipelagic landmass contours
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

      // Maritime shipping dashed routes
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

    // Crisp Front Apron Architectural Titleplate & Penetration Bar
    const penPct = Math.min(199, (zone.activeStores / zone.ceiling) * 100);
    const cardH = 128;
    const cardY = z1 - cardH - 12;
    ctx.fillStyle = palette.surfaceBg;
    ctx.globalAlpha = 0.95;
    ctx.fillRect(x0 + 14, cardY, zw - 28, cardH);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = zone.accentHex;
    ctx.lineWidth = 2.4;
    ctx.strokeRect(x0 + 14, cardY, zw - 28, cardH);

    ctx.fillStyle = zone.accentHex;
    ctx.font = '700 20px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(zone.codeLabel, x0 + 28, cardY + 30);

    ctx.textAlign = 'right';
    ctx.fillText(`${penPct.toFixed(1)}% SAM`, x1 - 28, cardY + 30);

    ctx.textAlign = 'left';
    ctx.fillStyle = palette.ink;
    ctx.font = '700 24px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(zone.titleCn, x0 + 28, cardY + 62);

    ctx.fillStyle = palette.inkSecondary;
    ctx.font = '600 19px "JetBrains Mono", "PingFang SC", sans-serif';
    ctx.fillText(
      `${Math.round(zone.activeStores).toLocaleString()} / ${zone.ceiling.toLocaleString()} 家`,
      x0 + 28,
      cardY + 92,
    );

    // Progress gauge bar
    const barX = x0 + 28;
    const barY = cardY + 104;
    const barW = zw - 56;
    ctx.fillStyle = palette.border;
    ctx.fillRect(barX, barY, barW, 12);
    ctx.fillStyle = zone.accentHex;
    ctx.fillRect(barX, barY, barW * Math.min(1, zone.activeStores / zone.ceiling), 12);
  });

  // Bottom engineering scale ruler
  ctx.fillStyle = palette.inkMuted;
  ctx.font = '600 19px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(
    'FT TOPOGRAPHIC PENETRATION TABLE · SOLID CLUSTERS = ACTIVE NETWORK | LOW FOOTPRINTS = REMAINING SAM HEADROOM',
    48,
    H - 42,
  );

  const tex = new THREE.CanvasTexture(canvas as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a high-DPI sRGB CanvasTexture for an inclined architectural museum lectern placard
 * so zone titles, store counts & penetration gauges read at 100% razor sharpness without
 * grazing-angle floor foreshortening!
 */
function buildZoneLecternPlacardTexture(
  zone: UrbanZoneSpec,
  palette: ThemePalette,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  const W = 640;
  const H = 176;
  const canvas = createCanvas2D(W, H);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) return null;

  ctx.fillStyle = palette.surfaceBg;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = zone.accentHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, W - 6, H - 6);

  // Top accent header bar
  ctx.fillStyle = zone.accentSoftHex;
  ctx.fillRect(6, 6, W - 12, 46);

  const penPct = Math.min(199, (zone.activeStores / zone.ceiling) * 100);
  ctx.fillStyle = zone.accentHex;
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(zone.codeLabel, 20, 37);
  ctx.textAlign = 'right';
  ctx.fillText(`渗透 ${penPct.toFixed(1)}%`, W - 20, 37);

  ctx.textAlign = 'left';
  ctx.fillStyle = palette.ink;
  ctx.font = '700 32px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(zone.titleCn, 20, 92);

  ctx.fillStyle = palette.inkSecondary;
  ctx.font = '700 24px "JetBrains Mono", "PingFang SC", sans-serif';
  ctx.fillText(
    `${Math.round(zone.activeStores).toLocaleString()} / ${zone.ceiling.toLocaleString()} 店`,
    20,
    130,
  );

  // Crisp penetration progress bar
  const bx = 20;
  const by = 146;
  const bw = W - 40;
  ctx.fillStyle = palette.border;
  ctx.fillRect(bx, by, bw, 14);
  ctx.fillStyle = zone.accentHex;
  ctx.fillRect(bx, by, bw * Math.min(1, zone.activeStores / zone.ceiling), 14);

  const tex = new THREE.CanvasTexture(canvas as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export const MixueUrbanTerrain3D: React.FC<MixueUrbanTerrain3DProps> = ({
  bindings,
  palette,
}) => {
  const tier12 = bindings.tier12_store_pillars ?? 25019;
  const tier3 = bindings.tier3_township_store_pillars ?? 34590;
  const overseas = bindings.overseas_store_pillars ?? 4378;

  const zones: readonly UrbanZoneSpec[] = useMemo(
    () => [
      {
        id: 'tier12',
        codeLabel: '01 · TIER 1-2',
        titleCn: '一二线高密商圈',
        subtitleCn: '商圈加密与快取店下沉',
        xCenter: -4.45,
        terraceY: 0.3,
        plateW: 3.9,
        plateD: 7.5,
        activeStores: tier12,
        ceiling: 33000,
        maxH: 2.62,
        accentHex: palette.warning,
        accentSoftHex: palette.warningSoft,
      },
      {
        id: 'tier3_township',
        codeLabel: '02 · 30K TOWNSHIPS',
        titleCn: '三线及3万乡镇腹地',
        subtitleCn: '31仓12h冷链免运费护城河',
        xCenter: 0.0,
        terraceY: 0.44,
        plateW: 4.3,
        plateD: 7.7,
        activeStores: tier3,
        ceiling: 55000,
        maxH: 3.22,
        accentHex: palette.primary,
        accentSoftHex: palette.primarySoft,
      },
      {
        id: 'overseas_17',
        codeLabel: '03 · 17 COUNTRIES',
        titleCn: '东南亚及海外17国',
        subtitleCn: '9国本地化冷链仓配第二曲线',
        xCenter: 4.45,
        terraceY: 0.3,
        plateW: 3.9,
        plateD: 7.5,
        activeStores: overseas,
        ceiling: 16000,
        maxH: 2.48,
        accentHex: palette.profit,
        accentSoftHex: palette.profitSoft,
      },
    ],
    [tier12, tier3, overseas, palette],
  );

  const deckTexture = useMemo(() => buildMixueS1SurveyTexture(zones, palette), [zones, palette]);
  const placardTextures = useMemo(
    () => zones.map((z) => buildZoneLecternPlacardTexture(z, palette)),
    [zones, palette],
  );

  useEffect(() => {
    return () => {
      deckTexture?.dispose();
    };
  }, [deckTexture]);

  useEffect(() => {
    return () => {
      placardTextures.forEach((t) => t?.dispose());
    };
  }, [placardTextures]);

  // Build merged architectural DraftingMesh geometries (ZERO bare meshLambertMaterial bars!)
  const builtGeos = useMemo(() => {
    const baseParts: THREE.BufferGeometry[] = [];
    // Stepped survey datum table + beveled skirt
    addBoxPart(baseParts, 14.1, 0.22, 9.3, 0, 0.08, 0);
    addBoxPart(baseParts, 13.8, 0.16, 9.0, 0, 0.21, 0);

    // Inter-zone cold-chain arterial viaduct bridges connecting central 31-warehouse heartland to Metro & Overseas ports
    addBoxPart(baseParts, 1.1, 0.1, 0.36, -2.35, 0.34, -0.6);
    addBoxPart(baseParts, 1.1, 0.1, 0.36, 2.35, 0.34, -0.6);

    const facadeBodies: THREE.BufferGeometry[] = [];
    const headroomLots: THREE.BufferGeometry[] = [];
    const crownByZone: Record<UrbanZoneSpec['id'], THREE.BufferGeometry[]> = {
      tier12: [],
      tier3_township: [],
      overseas_17: [],
    };
    const samWirePts: number[] = [];

    const pushSeg = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
      samWirePts.push(x0, y0, z0, x1, y1, z1);
    };

    zones.forEach((zone, zi) => {
      // Elevated architectural zone plinth
      addBoxPart(
        baseParts,
        zone.plateW - 0.18,
        zone.terraceY - 0.26 + 0.08,
        zone.plateD - 1.55,
        zone.xCenter,
        0.29 + (zone.terraceY - 0.26) * 0.5,
        -0.55,
      );

      const yFloor = zone.terraceY + 0.07;
      const fillRatio = Math.max(0.03, zone.activeStores / zone.ceiling);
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

      // Live fill-level Vernier ring around the gantry at current active store penetration!
      const fyLive = yFloor + zone.maxH * Math.min(1.05, fillRatio);
      addBoxPart(crownByZone[zone.id], 0.24, 0.11, 0.14, fx0 + 0.12, fyLive, fz1);
      addBoxPart(crownByZone[zone.id], 0.24, 0.11, 0.14, fx1 - 0.12, fyLive, fz1);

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
          // Uncaptured SAM headroom blueprint lot foundation + corner plinth
          addBoxPart(headroomLots, 0.46, 0.08, 0.46, p.px, yFloor + 0.04, p.pz);
          addBoxPart(headroomLots, 0.26, 0.06, 0.26, p.px, yFloor + 0.11, p.pz);
          return;
        }

        if (zone.id === 'tier12') {
          // High-density metro commercial podium + setback office/mall tower + street-level Snow King awning kiosk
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
          // Active retail street-level canopy & rooftop beacon crown
          addBoxPart(
            crownByZone.tier12,
            0.36,
            0.09,
            0.16,
            p.px + 0.02,
            yFloor + 0.18,
            p.pz + 0.22,
          );
          addBoxPart(
            crownByZone.tier12,
            isCenterHub ? 0.34 : 0.25,
            0.11,
            isCenterHub ? 0.34 : 0.25,
            p.px - 0.03,
            yFloor + podiumH + towerH + 0.055,
            p.pz - 0.03,
          );
        } else if (zone.id === 'tier3_township') {
          if (isCenterHub) {
            // Central Shangdao Regional Cold-Chain Logistics Hub + Twin Ingredient Silos
            addBoxPart(facadeBodies, 0.58, 0.72, 0.54, p.px, yFloor + 0.36, p.pz);
            addPitchedRoofPart(crownByZone.tier3_township, 0.62, 0.24, 0.56, p.px, yFloor + 0.72, p.pz);
            addCylPart(crownByZone.tier3_township, 0.12, 0.12, 0.88, 12, p.px - 0.22, yFloor + 0.44, p.pz - 0.18);
            addCylPart(crownByZone.tier3_township, 0.12, 0.12, 0.88, 12, p.px + 0.22, yFloor + 0.44, p.pz - 0.18);
          } else {
            // County & Township commercial high-street shophouse with pitched eaves + active Snow King storefront canopy
            const bodyH = Math.max(0.32, targetH * 0.76);
            addBoxPart(facadeBodies, 0.46, bodyH, 0.44, p.px, yFloor + bodyH * 0.5, p.pz);
            addPitchedRoofPart(
              crownByZone.tier3_township,
              0.5,
              Math.min(0.24, targetH * 0.22),
              0.46,
              p.px,
              yFloor + bodyH,
              p.pz,
            );
            // Street-front fast-pickup kiosk awning
            addBoxPart(crownByZone.tier3_township, 0.38, 0.07, 0.14, p.px, yFloor + 0.17, p.pz + 0.22);
          }
        } else {
          if (isCenterHub) {
            // Overseas localized port cold-chain depot + container crane gantry
            addBoxPart(facadeBodies, 0.56, 0.62, 0.52, p.px, yFloor + 0.31, p.pz);
            addBoxPart(crownByZone.overseas_17, 0.6, 0.1, 0.18, p.px, yFloor + 0.74, p.pz);
            addBoxPart(crownByZone.overseas_17, 0.09, 0.78, 0.09, p.px - 0.22, yFloor + 0.39, p.pz);
            addBoxPart(crownByZone.overseas_17, 0.09, 0.78, 0.09, p.px + 0.22, yFloor + 0.39, p.pz);
          } else {
            // Southeast Asian arcaded shophouse block + tropical cantilevered sun-awning
            const shophouseH = Math.max(0.32, targetH * 0.8);
            addBoxPart(facadeBodies, 0.44, shophouseH, 0.44, p.px, yFloor + shophouseH * 0.5, p.pz);
            addBoxPart(
              crownByZone.overseas_17,
              0.48,
              0.1,
              0.48,
              p.px,
              yFloor + shophouseH + 0.05,
              p.pz,
            );
            addBoxPart(crownByZone.overseas_17, 0.4, 0.07, 0.16, p.px, yFloor + 0.2, p.pz + 0.22);
          }
        }
      });
    });

    const deckPlaneGeo = new THREE.PlaneGeometry(13.8, 9.0);
    deckPlaneGeo.rotateX(-Math.PI / 2);

    const lecternPlaneGeo = new THREE.PlaneGeometry(3.45, 0.95);
    const lecternBackingGeo = normalizeGeoForMerge(new THREE.BoxGeometry(3.52, 1.0, 0.08));

    return {
      baseGeo: mergeBucket(baseParts),
      facadeGeo: mergeBucket(facadeBodies),
      headroomGeo: mergeBucket(headroomLots),
      tier12CrownGeo: mergeBucket(crownByZone.tier12),
      tier3CrownGeo: mergeBucket(crownByZone.tier3_township),
      overseasCrownGeo: mergeBucket(crownByZone.overseas_17),
      deckPlaneGeo,
      lecternPlaneGeo,
      lecternBackingGeo,
      samWireSegments: new Float32Array(samWirePts),
    };
  }, [zones]);

  useEffect(() => {
    return () => {
      builtGeos.baseGeo.dispose();
      builtGeos.facadeGeo.dispose();
      builtGeos.headroomGeo.dispose();
      builtGeos.tier12CrownGeo.dispose();
      builtGeos.tier3CrownGeo.dispose();
      builtGeos.overseasCrownGeo.dispose();
      builtGeos.deckPlaneGeo.dispose();
      builtGeos.lecternPlaneGeo.dispose();
      builtGeos.lecternBackingGeo.dispose();
    };
  }, [builtGeos]);

  return (
    <group position={[0, -1.82, 0]}>
      {/* Stepped Architectural Survey Plinth */}
      <DraftingMesh
        geometry={builtGeos.baseGeo}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.gridLine}
      />

      {/* High-Resolution Orthographic Topographic & Transit Map Blueprint Deck */}
      {deckTexture && (
        <mesh geometry={builtGeos.deckPlaneGeo} position={[0, 0.296, 0]}>
          <meshBasicMaterial map={deckTexture} toneMapped={false} />
        </mesh>
      )}

      {/* Uncaptured Remaining SAM Headroom Blueprint Footprints */}
      <DraftingMesh
        geometry={builtGeos.headroomGeo}
        fillHex={palette.subtleBg}
        outlineHex={palette.borderStrong}
        creaseHex={palette.gridLine}
        outlineThicknessPx={0.95}
      />

      {/* Active Captured Urban & Township Structural Building Facades (Crisp Ink Outlines + Creases!) */}
      <DraftingMesh
        geometry={builtGeos.facadeGeo}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.creaseInk}
        outlineThicknessPx={1.2}
      />

      {/* Semantic Zone Crowns, Storefront Canopies & Cold-Chain Hubs */}
      <DraftingMesh
        geometry={builtGeos.tier12CrownGeo}
        fillHex={palette.warning}
        outlineHex={palette.outlineInk}
        creaseHex={palette.outlineInk}
        outlineThicknessPx={1.15}
      />
      <DraftingMesh
        geometry={builtGeos.tier3CrownGeo}
        fillHex={palette.primary}
        outlineHex={palette.outlineInk}
        creaseHex={palette.outlineInk}
        outlineThicknessPx={1.15}
      />
      <DraftingMesh
        geometry={builtGeos.overseasCrownGeo}
        fillHex={palette.profit}
        outlineHex={palette.outlineInk}
        creaseHex={palette.outlineInk}
        outlineThicknessPx={1.15}
      />

      {/* Crisp Constant-Pixel 3D SAM Capacity Ceiling Survey Gantries */}
      <EngineeringWireSegments
        segmentsFlat={builtGeos.samWireSegments}
        colorHex={palette.inkMuted}
        linewidthPx={1.15}
        opacity={0.78}
      />

      {/* Inclined Architectural Museum Lectern Placards (Zero Grazing Foreshortening!) */}
      {zones.map((z, idx) => {
        const tex = placardTextures[idx];
        if (!tex) return null;
        return (
          <group
            key={z.id}
            position={[z.xCenter, 0.72, 3.55]}
            rotation={[-0.78, 0, 0]}
          >
            <DraftingMesh
              geometry={builtGeos.lecternBackingGeo}
              position={[0, 0, -0.045]}
              fillHex={palette.surfaceBg}
              outlineHex={palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={1.1}
            />
            <mesh geometry={builtGeos.lecternPlaneGeo} position={[0, 0, 0.005]}>
              <meshBasicMaterial map={tex} toneMapped={false} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
};

// ============================================================================
// 2. MIXUE S3: SCMP / FT 1:1 True Metric Cutaway Storefront Floorplans
// ============================================================================

export interface MixueStoreChessboard3DProps {
  readonly spec: S3SceneSpec;
  readonly palette: ThemePalette;
  readonly selectedPeerId: string | null;
  readonly onSelectPeer: (peerId: string | null) => void;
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

/** 1 world unit = 2.52 meters -> generous museum-scale 1:1 floorplans filling ~76% of S3 viewport */
const S3_METERS_PER_UNIT = 2.52;
const S3_BOARD_W_U = 19.2;
const S3_BOARD_D_U = 9.4;

function buildMixueS3FloorplanDeckTexture(
  placements: readonly StorePlacement[],
  palette: ThemePalette,
  selectedPeerId: string | null,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  const W = 2048;
  const H = 1024;
  const canvas = createCanvas2D(W, H);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) return null;

  const wx = (xU: number) => ((xU + S3_BOARD_W_U * 0.5) / S3_BOARD_W_U) * W;
  const wz = (zU: number) => ((zU + S3_BOARD_D_U * 0.5) / S3_BOARD_D_U) * H;
  const pxPerMeterX = W / (S3_BOARD_W_U * S3_METERS_PER_UNIT);
  const pxPerMeterZ = H / (S3_BOARD_D_U * S3_METERS_PER_UNIT);

  ctx.fillStyle = palette.surfaceBg;
  ctx.fillRect(0, 0, W, H);

  // 1m x 1m fine architectural floorplan grid
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  for (let xm = 1; xm < S3_BOARD_W_U * S3_METERS_PER_UNIT; xm += 1) {
    const px = xm * pxPerMeterX;
    ctx.moveTo(px, 24);
    ctx.lineTo(px, H - 24);
  }
  for (let zm = 1; zm < S3_BOARD_D_U * S3_METERS_PER_UNIT; zm += 1) {
    const pz = zm * pxPerMeterZ;
    ctx.moveTo(24, pz);
    ctx.lineTo(W - 24, pz);
  }
  ctx.stroke();

  // 5m x 5m major metric grid
  ctx.strokeStyle = palette.gridLine;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let xm = 5; xm < S3_BOARD_W_U * S3_METERS_PER_UNIT; xm += 5) {
    const px = xm * pxPerMeterX;
    ctx.moveTo(px, 24);
    ctx.lineTo(px, H - 24);
  }
  for (let zm = 5; zm < S3_BOARD_D_U * S3_METERS_PER_UNIT; zm += 5) {
    const pz = zm * pxPerMeterZ;
    ctx.moveTo(24, pz);
    ctx.lineTo(W - 24, pz);
  }
  ctx.stroke();

  // Outer blueprint frame
  ctx.strokeStyle = palette.borderStrong;
  ctx.lineWidth = 3.2;
  ctx.strokeRect(16, 16, W - 32, H - 32);

  // Header Scale Legend Bar
  ctx.fillStyle = palette.ink;
  ctx.font = '700 23px "JetBrains Mono", "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    'SCMP 1:1 ARCHITECTURAL FLOORPLAN SCALE (GRID = 1.0m × 1.0m) · 28㎡ 高效快取档口 vs 165㎡ 商场重租第三空间',
    42,
    54,
  );

  // Visual 5m graphic scale bar in top-right corner
  const bar5mW = 5 * pxPerMeterX;
  const sbX = W - 46 - bar5mW;
  const sbY = 36;
  ctx.fillStyle = palette.outlineInk;
  ctx.fillRect(sbX, sbY, bar5mW * 0.5, 10);
  ctx.strokeStyle = palette.outlineInk;
  ctx.lineWidth = 2;
  ctx.strokeRect(sbX, sbY, bar5mW, 10);
  ctx.font = '700 17px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText('0     2.5m    5.0m (1:1)', W - 46, sbY + 30);

  // Dimension extension lines & front promenade brand titleplates for each store
  placements.forEach((pl) => {
    const xL = wx(pl.cxU - pl.wU * 0.5);
    const xR = wx(pl.cxU + pl.wU * 0.5);
    const zBack = wz(pl.czU - pl.dU * 0.5);
    const zFront = wz(pl.czU + pl.dU * 0.5);
    const isSel = selectedPeerId === pl.peer.id;

    const accent = pl.peer.is_subject_company
      ? palette.primary
      : pl.isHeavyLoss
        ? palette.danger
        : palette.profit;

    // Top frontage width dimension bracket (<-- 4.2m -->)
    const dimY = zBack - 22;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(xL, zBack - 6);
    ctx.lineTo(xL, dimY - 8);
    ctx.moveTo(xR, zBack - 6);
    ctx.lineTo(xR, dimY - 8);
    ctx.moveTo(xL + 4, dimY);
    ctx.lineTo(xR - 4, dimY);
    ctx.stroke();

    ctx.fillStyle = palette.surfaceBg;
    const wText = `${pl.widthM.toFixed(1)}m`;
    ctx.fillRect((xL + xR) * 0.5 - 40, dimY - 13, 80, 24);
    ctx.fillStyle = accent;
    ctx.font = '700 19px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(wText, (xL + xR) * 0.5, dimY + 6);

    // Side depth dimension label (6.7m .. 13.8m)
    const sideX = xR + 18;
    ctx.strokeStyle = palette.inkMuted;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(xR + 4, zBack);
    ctx.lineTo(sideX + 4, zBack);
    ctx.moveTo(xR + 4, zFront);
    ctx.lineTo(sideX + 4, zFront);
    ctx.moveTo(sideX, zBack);
    ctx.lineTo(sideX, zFront);
    ctx.stroke();

    ctx.save();
    ctx.translate(sideX + 16, (zBack + zFront) * 0.5);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = palette.inkSecondary;
    ctx.font = '700 17px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${pl.depthM.toFixed(1)}m`, 0, 0);
    ctx.restore();

    // Front Promenade Architectural Nameplate Card (bold high-legibility SCMP placard)
    const cardW = Math.max(248, xR - xL + 36);
    const cardX = (xL + xR) * 0.5 - cardW * 0.5;
    const cardY = zFront + 22;
    const cardH = 136;

    ctx.fillStyle = isSel ? palette.primarySoft : palette.surfaceBg;
    ctx.fillRect(cardX, cardY, cardW, cardH);
    ctx.strokeStyle = isSel ? palette.primary : accent;
    ctx.lineWidth = isSel ? 4.2 : 2.8;
    ctx.strokeRect(cardX, cardY, cardW, cardH);

    // Top tinted band
    ctx.fillStyle = pl.peer.is_subject_company
      ? palette.primarySoft
      : pl.isHeavyLoss
        ? palette.dangerSoft
        : palette.profitSoft;
    ctx.fillRect(cardX + 3, cardY + 3, cardW - 6, 44);

    // Brand Name + Area Badge
    ctx.fillStyle = accent;
    ctx.font = '700 25px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      `${pl.peer.company_name} · ${pl.areaSqm}㎡`,
      cardX + cardW * 0.5,
      cardY + 35,
    );

    const storesCount = Math.round(pl.peer.capacity_metric_value.value ?? 0).toLocaleString();
    const cupPrice = (pl.peer.unit_price_or_cost_value.value ?? 0).toFixed(1);
    ctx.fillStyle = palette.ink;
    ctx.font = '700 22px "JetBrains Mono", "PingFang SC", sans-serif';
    ctx.fillText(`¥${cupPrice}/杯 · ${storesCount}店`, cardX + cardW * 0.5, cardY + 78);

    ctx.fillStyle = pl.isHeavyLoss ? palette.danger : palette.inkSecondary;
    ctx.font = '700 19px "PingFang SC", "Microsoft YaHei", sans-serif';
    const roleTag = pl.peer.is_subject_company
      ? '自产65% · 零闲置坪效王'
      : pl.isHeavyLoss
        ? '78%座位闲置 · 重租亏损反例'
        : `自产${Math.round(pl.peer.reusable_or_self_owned_ratio * 100)}% · 加盟鲜果茶`;
    ctx.fillText(roleTag, cardX + cardW * 0.5, cardY + 114);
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

export const MixueStoreChessboard3D: React.FC<MixueStoreChessboard3DProps> = ({
  spec,
  palette,
  selectedPeerId,
  onSelectPeer,
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    document.body.style.cursor = hoveredId ? 'pointer' : 'auto';
    return () => {
      document.body.style.cursor = 'auto';
    };
  }, [hoveredId]);

  const placements: readonly StorePlacement[] = useMemo(() => {
    const gapU = 0.86;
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
        isHeavyLoss: areaSqm >= 120,
      };
    });

    const totalSpanU =
      raw.reduce((acc, it) => acc + it.wU, 0) + gapU * Math.max(0, raw.length - 1);
    let cursor = -totalSpanU * 0.5;
    // Align rear building facades along a clean architectural street setback line (`zBack = -2.75u`),
    // while keeping 165 sqm deep mall store centered cleanly on the ruled 1m x 1m site deck!
    const rearDatumZ = -3.15;

    return raw.map((it) => {
      const cxU = cursor + it.wU * 0.5;
      cursor += it.wU + gapU;
      const czU = rearDatumZ + it.dU * 0.5;
      return { ...it, cxU, czU };
    });
  }, [spec.peers]);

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
    () => buildMixueS3FloorplanDeckTexture(placements, palette, selectedPeerId),
    [placements, palette, selectedPeerId],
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

  // Tilted at true 30 deg isometric presentation angle toward S3's [0, 1.2, 18.0] orthographic camera
  // so 1:1 floor areas (28 sqm vs 165 sqm) & cutaway interiors open up in crystal-clear axonometric projection!
  return (
    <group position={[0, -0.82, 0]} rotation={[0.58, -0.22, 0]}>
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
              setHoveredId(peer.id);
            }}
            onPointerOut={(e) => {
              e.stopPropagation();
              setHoveredId((prev) => (prev === peer.id ? null : prev));
            }}
            onClick={(e) => {
              e.stopPropagation();
              onSelectPeer(isSelected ? null : peer.id);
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
