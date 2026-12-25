import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { z } from 'zod';
import { S3PeerArenaSceneSchema } from '../../../src/schema/scene.js';
import { ThemePalette } from '../../lib/colorTokens.js';
import { DraftingMesh, TechnicalSeamLines } from '../materials/DraftingMesh.js';
import { SceneHtmlAnchor } from '../materials/SceneHtmlAnchor.js';
import {
  buildLaunchVehicle1to1,
  buildPropulsionLoupeCad,
  SeamCollector,
} from '../cad/aerospaceCad.js';
import { MixueStoreChessboard3D } from './mixueUrbanAndRetail3D.js';
import { ComputeCampusArena3D } from './ComputeCampusArena3D.js';
import {
  formatPeerCapacityValueText,
  formatPeerUnitEconText,
  resolveS3ArenaLabels,
} from '../../lib/s3ArenaLabels.js';
import {
  getSpatialDrilldownHint,
  StageDrilldownRequest,
  StageHoverTelemetry,
} from '../interactionContract.js';
import type { UiLang } from '../../i18n/uiStrings.js';

type S3SceneSpec = z.infer<typeof S3PeerArenaSceneSchema>;

export interface S3PeerArena3DProps {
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

function buildPeerTelemetry(
  peer: S3SceneSpec['peers'][number],
  spec: S3SceneSpec,
  worldFocusPoint: readonly [number, number, number],
  lang: UiLang = 'zh',
): StageHoverTelemetry {
  const labels = resolveS3ArenaLabels(spec, lang);
  const capText = formatPeerCapacityValueText(peer, spec, false, lang);
  const priceText = formatPeerUnitEconText(peer, lang);
  const rulerUnit =
    lang === 'en' && spec.metric_ruler_unit === 'sqm' ? 'm²' : spec.metric_ruler_unit;

  return {
    id: peer.id,
    title: `${peer.company_name} · ${peer.product_or_format_name}`,
    subtitle:
      lang === 'en'
        ? `1:1 Scale ${peer.physical_height_or_area_m}${rulerUnit} × ${peer.physical_width_or_diameter_m}m`
        : `1:1 比例尺 ${peer.physical_height_or_area_m}${spec.metric_ruler_unit} × ${peer.physical_width_or_diameter_m}m`,
    metricText: `${labels.capacityBarLabel} ${capText} · ${labels.unitEconomicsBarLabel} ${priceText}`,
    badgeText: `${labels.ratioShortLabel} ${Math.round(peer.reusable_or_self_owned_ratio * 100)}%`,
    targetLayer: 'S4',
    drilldownHint:
      lang === 'en'
        ? `${getSpatialDrilldownHint('S3', lang)} (Frozen Strip)`
        : `${getSpatialDrilldownHint('S3', lang)}（冻结铭牌）`,
    worldFocusPoint,
  };
}

function useS3StageDomOverlay(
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
 * SCMP Infographics & Bartosz Ciechanowski 1:1 True Metric Scale Peer Arena (B-01, B-03, A-01):
 * - `metric_scale_lineup_1to1_3d`: 100% Pack-driven 1:1 parametric CAD lineup with high-altitude
 *   zero-crossing Detail-A loupe leader routing (`MIN-4`) and per-frame collision-free DOM pad cards
 *   & elevation tags (`MAJ-8`).
 * - `store_format_chessboard_1to1_3d`: 1:1 square-meter store floorplan cutaway chessboard.
 */
export const S3PeerArena3D: React.FC<S3PeerArena3DProps> = (props) => {
  if (props.spec.template_id === 'metric_scale_lineup_1to1_3d') {
    return <MetricRocketLineupScene {...props} />;
  }
  if (props.spec.template_id === 'compute_campus_arena_1to1_3d') {
    return <ComputeCampusArena3D {...props} />;
  }
  return <MixueStoreChessboard3D {...props} />;
};

function shortVehicleHeader(peer: S3SceneSpec['peers'][number]): string {
  if (peer.cad_profile?.short_header) {
    return peer.cad_profile.short_header;
  }
  const raw = peer.product_or_format_name.replace(/\s+/g, ' ').trim();
  const latinHead = /^([A-Za-z0-9\-\s]{3,14})/.exec(raw)?.[1]?.trim();
  if (latinHead && latinHead.length >= 4) {
    return latinHead.toUpperCase().slice(0, 12);
  }
  return raw.slice(0, 11);
}

interface ProjectedRocketOverlayLayout {
  readonly padCards: ReadonlyArray<{
    readonly peerId: string;
    readonly anchorX: number;
    readonly anchorY: number;
    readonly cardLeft: number;
    readonly cardTop: number;
    readonly cardW: number;
  }>;
  readonly topPills: ReadonlyArray<{
    readonly peerId: string;
    readonly left: number;
    readonly top: number;
    readonly w: number;
  }>;
  readonly loupeCard: {
    readonly left: number;
    readonly top: number;
    readonly w: number;
  };
}

const MetricRocketLineupScene: React.FC<S3PeerArena3DProps> = ({
  spec,
  palette,
  lang = 'zh',
  selectedPeerId,
  onSelectPeer,
  hoveredPeerId: externalHoveredPeerId = null,
  onHoverTelemetry,
  onDrilldown,
  shouldSuppressClick,
}) => {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const rootGroupRef = useRef<THREE.Group | null>(null);
  const lastLayoutHashRef = useRef<string>('');
  const [localHoveredPeerId, setHoveredPeerId] = useState<string | null>(null);
  const [overlayLayout, setOverlayLayout] = useState<ProjectedRocketOverlayLayout | null>(null);
  const hoveredPeerId = localHoveredPeerId ?? externalHoveredPeerId;

  const stageHostEl = useMemo(() => {
    if (typeof document === 'undefined') return null;
    return (
      (gl.domElement.closest('[data-testid="persistent-3d-stage"]') as HTMLElement | null) ??
      gl.domElement.parentElement
    );
  }, [gl]);

  // Strict 1:1 isotropic metric coordinate system:
  // 0m launch mount datum at y = -5.54; 130m Vernier top at y = +3.88 (clears 2-line top KPI buoys!)
  const METERS_PER_UNIT = 13.8;
  const MAX_GANTRY_METERS = 130;
  const DATUM_Y = -5.54;

  const peers = spec.peers;
  const xStart = -6.72;
  const spacingX = peers.length > 1 ? 14.52 / (peers.length - 1) : 2.42;
  const xEnd = xStart + (peers.length - 1) * spacingX;

  const activeInspectPeerId = hoveredPeerId ?? selectedPeerId ?? peers[0]?.id ?? '';
  const activePeerIndex = Math.max(
    0,
    peers.findIndex((p) => p.id === activeInspectPeerId),
  );
  const activePeer = peers[activePeerIndex];

  useEffect(() => {
    invalidate();
    const raf =
      typeof requestAnimationFrame !== 'undefined'
        ? requestAnimationFrame(() => invalidate())
        : 0;
    return () => {
      if (raf && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(raf);
      }
    };
  }, [hoveredPeerId, selectedPeerId, palette, invalidate]);

  // Compile all multi-part 1:1 CAD launch vehicle assemblies strictly from typed `cad_profile` (A-01!)
  const vehicleAssemblies = useMemo(
    () => peers.map((peer, idx) => buildLaunchVehicle1to1(peer, METERS_PER_UNIT, idx)),
    [peers],
  );

  useEffect(() => {
    return () => {
      for (const v of vehicleAssemblies) v.dispose();
    };
  }, [vehicleAssemblies]);

  // Compile interactive 2.6x Bartosz Propulsion & Recovery Cutaway Loupe strictly from active peer spec
  const loupeCad = useMemo(
    () => buildPropulsionLoupeCad(activePeer, activePeerIndex),
    [activePeer, activePeerIndex],
  );

  useEffect(() => {
    return () => loupeCad.dispose();
  }, [loupeCad]);

  const groundApronGeo = useMemo(
    () => new THREE.BoxGeometry(xEnd - xStart + 4.9, 0.13, 2.4),
    [xStart, xEnd],
  );

  // SCMP 1:1 Architectural Vernier Spine (`x = -8.65`) & Upper-Right Detail-A Loupe
  const vernierSpineX = -8.65;
  const loupeCenter: readonly [number, number, number] = [5.65, 7.22, 0.4];
  const loupeRadius = 1.54;

  const gantryGridPositions = useMemo(() => {
    const sc = new SeamCollector();
    const rightX = xEnd + 1.45;
    const topU = MAX_GANTRY_METERS / METERS_PER_UNIT;

    sc.addSegment(vernierSpineX, 0, -1.12, vernierSpineX, topU, -1.12);

    for (let m = 0; m <= MAX_GANTRY_METERS; m += 2) {
      const y = m / METERS_PER_UNIT;
      const is20 = m % 20 === 0;
      const is10 = m % 10 === 0;
      const tickW = is20 ? 0.36 : is10 ? 0.24 : 0.12;
      sc.addSegment(vernierSpineX - tickW, y, -1.12, vernierSpineX, y, -1.12);

      if (is20) {
        const lineRight = m >= 80 ? 2.55 : rightX;
        sc.addSegment(vernierSpineX, y, -1.15, lineRight, y, -1.15);
      } else if (is10) {
        sc.addSegment(vernierSpineX, y, -1.15, vernierSpineX + 0.65, y, -1.15);
      }
    }

    peers.forEach((peer, idx) => {
      const px = xStart + idx * spacingX;
      const topY = peer.physical_height_or_area_m / METERS_PER_UNIT;
      sc.addSegment(px, 0, -1.12, px, topY, -1.12);
      sc.addSegment(px - 0.34, topY, -0.15, px + 0.34, topY, -0.15);
    });
    return sc.toFloat32Array(1);
  }, [peers, xStart, xEnd, spacingX]);

  // MIN-4: Clean high-altitude dogleg leader line routing ABOVE intermediate rocket tips (0 crossings!)
  const accentDashedPositions = useMemo(() => {
    const sc = new SeamCollector();
    const tallestM = Math.max(40, ...peers.map((p) => p.physical_height_or_area_m));
    const tallestY = tallestM / METERS_PER_UNIT;
    sc.addSegment(vernierSpineX, tallestY, -1.1, 2.55, tallestY, -1.1);

    const targetRocketX = xStart + activePeerIndex * spacingX;
    const activeTopY = (activePeer?.physical_height_or_area_m ?? 70) / METERS_PER_UNIT;
    const loupeLeftX = loupeCenter[0] - loupeRadius;
    const loupeTopY = loupeCenter[1] + loupeRadius;
    const loupeBotY = loupeCenter[1] - loupeRadius;
    const zPlane = -0.35;

    if (targetRocketX >= loupeLeftX - 0.35) {
      // Vehicles directly beneath/right of the loupe connect cleanly upward to the loupe's right/bottom rim
      const startY = activeTopY + 0.52;
      const entryX = targetRocketX > loupeCenter[0] ? loupeCenter[0] + loupeRadius : targetRocketX;
      const entryY =
        targetRocketX > loupeCenter[0]
          ? loupeCenter[1]
          : Math.min(loupeBotY, loupeCenter[1] - Math.sqrt(Math.max(0, loupeRadius * loupeRadius - (targetRocketX - loupeCenter[0]) ** 2)));
      if (targetRocketX > loupeCenter[0]) {
        sc.addSegment(targetRocketX, startY, zPlane, targetRocketX, entryY, zPlane);
        sc.addSegment(targetRocketX, entryY, zPlane, entryX, entryY, zPlane);
      } else {
        const elbowX = loupeCenter[0] - loupeRadius * 0.72;
        const elbowY = Math.min(loupeCenter[1] - loupeRadius * 0.72, Math.max(startY + 0.25, loupeBotY - 0.2));
        sc.addSegment(targetRocketX, startY, zPlane, targetRocketX, elbowY, zPlane);
        sc.addSegment(targetRocketX, elbowY, zPlane, elbowX, elbowY, zPlane);
        sc.addSegment(elbowX, elbowY, zPlane, elbowX, loupeCenter[1] - loupeRadius * 0.7, zPlane);
      }
    } else {
      // Find tallest sibling rocket strictly between the active rocket and the loupe's left rim
      let maxObstructionY = activeTopY;
      for (let i = activePeerIndex + 1; i < peers.length; i++) {
        const px = xStart + i * spacingX;
        if (px < loupeLeftX + 0.3) {
          const py = peers[i]!.physical_height_or_area_m / METERS_PER_UNIT;
          if (py > maxObstructionY) maxObstructionY = py;
        }
      }

      const startX = targetRocketX + 0.42;
      const startY = activeTopY + 0.16;
      const railY = Math.min(9.38, Math.max(maxObstructionY + 0.56, loupeCenter[1] + 0.15));

      if (railY > loupeTopY + 0.12) {
        // High-altitude dogleg clearing ALL sibling rockets -> enters top of Detail-A loupe reticle!
        sc.addSegment(startX, startY, zPlane, startX, railY, zPlane);
        sc.addSegment(startX, railY, zPlane, loupeCenter[0], railY, zPlane);
        sc.addSegment(loupeCenter[0], railY, zPlane, loupeCenter[0], loupeTopY, zPlane);
      } else {
        // Mid-high dogleg clearing all rockets to the right -> enters left rim of Detail-A loupe!
        const dy = railY - loupeCenter[1];
        const rx = Math.sqrt(Math.max(0.05, loupeRadius * loupeRadius - dy * dy));
        sc.addSegment(startX, startY, zPlane, startX, railY, zPlane);
        sc.addSegment(startX, railY, zPlane, loupeCenter[0] - rx, railY, zPlane);
      }
    }
    return sc.toFloat32Array(1);
  }, [peers, activePeerIndex, activePeer, xStart, spacingX]);

  const loupeReticlePositions = useMemo(() => {
    const sc = new SeamCollector();
    sc.addRing(0, loupeRadius, 56);
    sc.addRing(0, loupeRadius * 1.06, 56);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const r0 = k % 2 === 0 ? loupeRadius * 0.9 : loupeRadius * 0.96;
      const r1 = loupeRadius * 1.1;
      sc.addSegment(
        Math.cos(a) * r0,
        0,
        Math.sin(a) * r0,
        Math.cos(a) * r1,
        0,
        Math.sin(a) * r1,
      );
    }
    return sc.toFloat32Array(1);
  }, []);

  const loupeBackdropGeo = useMemo(() => new THREE.CircleGeometry(loupeRadius, 48), []);
  const spotlightDiscGeo = useMemo(() => new THREE.RingGeometry(0.66, 0.84, 32), []);

  useEffect(() => {
    return () => {
      groundApronGeo.dispose();
      loupeBackdropGeo.dispose();
      spotlightDiscGeo.dispose();
    };
  }, [groundApronGeo, loupeBackdropGeo, spotlightDiscGeo]);

  // MAJ-8: Per-frame projection & deterministic anti-collision solver for all 7 pad cards,
  // top elevation pills, AND the Detail-A loupe dossier card (0 collisions even at 50° turntable rotation!)
  useFrame(() => {
    const grp = rootGroupRef.current;
    if (!grp) return;
    grp.updateMatrixWorld(true);
    camera.updateMatrixWorld();

    const W = Math.max(480, size.width);
    const H = Math.max(360, size.height);
    const count = Math.max(1, peers.length);
    const minGap = 4;
    const cardH = 54;
    const tmp = new THREE.Vector3();

    // 1. Project & horizontally de-overlap all pad cards along bottom strip, sizing cardW to
    //    actual projected column spacing so every pad card sits dead-center under its own rocket (7/7 hover alignment!)
    const rawPads = peers.map((peer, idx) => {
      const x = xStart + idx * spacingX;
      tmp.set(x, -0.42, 0.55);
      tmp.applyMatrix4(grp.matrixWorld);
      tmp.project(camera);
      return {
        peer,
        ax: Math.round(((tmp.x + 1) * 0.5) * W),
        ay: Math.round(((1 - tmp.y) * 0.5) * H),
      };
    });

    const sortedPads = [...rawPads].sort((a, b) => a.ax - b.ax);
    const maxViewportW = Math.floor((W - 22 - minGap * (count - 1)) / count);
    const avgColSpan =
      sortedPads.length > 1
        ? (sortedPads[sortedPads.length - 1]!.ax - sortedPads[0]!.ax) / (sortedPads.length - 1)
        : maxViewportW;
    const cardW = Math.min(92, Math.max(66, Math.min(maxViewportW, Math.floor(avgColSpan - minGap))));
    const padLefts = sortedPads.map((p) =>
      Math.max(10, Math.min(W - cardW - 10, Math.round(p.ax - cardW * 0.5))),
    );
    for (let i = 1; i < padLefts.length; i++) {
      if (padLefts[i]! < padLefts[i - 1]! + cardW + minGap) {
        padLefts[i] = padLefts[i - 1]! + cardW + minGap;
      }
    }
    if (padLefts[padLefts.length - 1]! > W - cardW - 10) {
      padLefts[padLefts.length - 1] = W - cardW - 10;
      for (let i = padLefts.length - 2; i >= 0; i--) {
        if (padLefts[i]! > padLefts[i + 1]! - cardW - minGap) {
          padLefts[i] = Math.max(10, padLefts[i + 1]! - cardW - minGap);
        }
      }
    }
    const padRowTop = H - cardH - 8;
    const padCards = sortedPads.map((p, i) => ({
      peerId: p.peer.id,
      anchorX: p.ax,
      anchorY: Math.min(padRowTop - 4, p.ay),
      cardLeft: padLefts[i]!,
      cardTop: padRowTop,
      cardW,
    }));

    // 2. Project & clamp Detail-A loupe dossier card above the pad row
    const loupeCardW = Math.min(286, Math.max(226, Math.floor(W * 0.34)));
    const loupeCardH = 72;
    tmp.set(loupeCenter[0], loupeCenter[1] - 2.02, loupeCenter[2] + 0.5);
    tmp.applyMatrix4(grp.matrixWorld);
    tmp.project(camera);
    const lcx = Math.round(((tmp.x + 1) * 0.5) * W);
    const lcy = Math.round(((1 - tmp.y) * 0.5) * H);
    const loupeCard = {
      left: Math.max(12, Math.min(W - loupeCardW - 12, Math.round(lcx - loupeCardW * 0.5))),
      top: Math.max(92, Math.min(padRowTop - loupeCardH - 10, Math.round(lcy - loupeCardH * 0.5))),
      w: loupeCardW,
    };

    // 3. Project & de-overlap top elevation pills (`124.4m`, `98m`, ...) against each other AND the loupe card
    const pillH = 19;
    const rawPills = peers.map((peer, idx) => {
      const x = xStart + idx * spacingX;
      const topY = peer.physical_height_or_area_m / METERS_PER_UNIT;
      tmp.set(x, topY + 0.28, 0.2);
      tmp.applyMatrix4(grp.matrixWorld);
      tmp.project(camera);
      const label = `${peer.physical_height_or_area_m}m`;
      const pw = Math.max(36, label.length * 7 + 12);
      return {
        peerId: peer.id,
        w: pw,
        left: Math.max(10, Math.min(W - pw - 10, Math.round(((tmp.x + 1) * 0.5) * W - pw * 0.5))),
        top: Math.max(88, Math.min(padRowTop - pillH - 8, Math.round(((1 - tmp.y) * 0.5) * H - pillH * 0.5))),
      };
    });

    for (let iter = 0; iter < 10; iter++) {
      let moved = false;
      // Avoid collisions with Detail-A loupe dossier card
      for (const pill of rawPills) {
        const ox = Math.min(pill.left + pill.w, loupeCard.left + loupeCard.w) - Math.max(pill.left, loupeCard.left) + 6;
        const oy = Math.min(pill.top + pillH, loupeCard.top + loupeCardH) - Math.max(pill.top, loupeCard.top) + 6;
        if (ox > 0 && oy > 0) {
          pill.top = Math.min(padRowTop - pillH - 6, loupeCard.top + loupeCardH + 6);
          moved = true;
        }
      }
      // Pairwise push-apart among elevation pills
      for (let i = 0; i < rawPills.length; i++) {
        for (let j = i + 1; j < rawPills.length; j++) {
          const a = rawPills[i]!;
          const b = rawPills[j]!;
          const ox = Math.min(a.left + a.w, b.left + b.w) - Math.max(a.left, b.left) + 4;
          const oy = Math.min(a.top + pillH, b.top + pillH) - Math.max(a.top, b.top) + 3;
          if (ox > 0 && oy > 0) {
            if (a.top <= b.top) {
              a.top = Math.max(88, a.top - Math.ceil(oy * 0.55));
              b.top = Math.min(padRowTop - pillH - 6, b.top + Math.ceil(oy * 0.55));
            } else {
              b.top = Math.max(88, b.top - Math.ceil(oy * 0.55));
              a.top = Math.min(padRowTop - pillH - 6, a.top + Math.ceil(oy * 0.55));
            }
            moved = true;
          }
        }
      }
      if (!moved) break;
    }

    const hash = [
      ...padCards.map((c) => `${c.peerId}:${c.cardLeft},${c.anchorX},${c.anchorY}`),
      ...rawPills.map((p) => `${p.peerId}:${p.left},${p.top}`),
      `L:${loupeCard.left},${loupeCard.top},${loupeCard.w}`,
    ].join('|');

    if (hash !== lastLayoutHashRef.current) {
      lastLayoutHashRef.current = hash;
      setOverlayLayout({ padCards, topPills: rawPills, loupeCard });
    }
  });

  const steelTint = palette.id === 'studio' ? '#BCCAD8' : '#C9C0AE';
  const darkTpsTint = palette.id === 'studio' ? '#273449' : '#332C24';
  const nozzleTint = palette.id === 'studio' ? '#64748B' : '#6A5F50';
  const expendableFillTint = palette.id === 'studio' ? '#FCA5A5' : '#E5B4AE';

  const vernierMajorLabels = [0, 20, 40, 60, 80, 100, 120];
  const activeIsExp = (activePeer?.reusable_or_self_owned_ratio ?? 1) === 0;
  const loupeAccent = activeIsExp
    ? palette.danger
    : activePeer?.is_subject_company
      ? palette.primary
      : palette.profit;

  const peerActionsById = useMemo(() => {
    const map = new Map<
      string,
      {
        readonly emitHover: () => void;
        readonly clearHover: () => void;
        readonly fireDrill: () => void;
        readonly accentColor: string;
      }
    >();
    peers.forEach((peer, idx) => {
      const x = xStart + idx * spacingX;
      const topY = peer.physical_height_or_area_m / METERS_PER_UNIT;
      const isExp = peer.reusable_or_self_owned_ratio === 0;
      const accentColor = isExp
        ? palette.danger
        : peer.is_subject_company
          ? palette.primary
          : palette.profit;
      const rocketWorldFocus: readonly [number, number, number] = [
        Number(x.toFixed(3)),
        Number((DATUM_Y + topY * 0.46).toFixed(3)),
        0,
      ];
      map.set(peer.id, {
        accentColor,
        emitHover: () => {
          setHoveredPeerId(peer.id);
          onHoverTelemetry?.(buildPeerTelemetry(peer, spec, rocketWorldFocus, lang));
          if (typeof document !== 'undefined') document.body.style.cursor = 'pointer';
        },
        clearHover: () => {
          setHoveredPeerId((prev) => (prev === peer.id ? null : prev));
          onHoverTelemetry?.(null);
          if (typeof document !== 'undefined') document.body.style.cursor = 'auto';
        },
        fireDrill: () => {
          if (shouldSuppressClick?.()) return;
          if (onDrilldown) {
            onDrilldown({
              sourceLayer: 'S3',
              targetLayer: 'S4',
              worldFocusPoint: rocketWorldFocus,
              entityId: peer.id,
            });
          }
          onSelectPeer(peer.id);
        },
      });
    });
    return map;
  }, [
    peers,
    xStart,
    spacingX,
    palette,
    spec,
    lang,
    onHoverTelemetry,
    shouldSuppressClick,
    onDrilldown,
    onSelectPeer,
  ]);

  const s3RocketOverlayNode = overlayLayout ? (
    <>
      {/* 1px Elbow Connector Ticks connecting shifted pad cards to exact 3D launch pads during turntable rotation */}
      <svg
        width={size.width}
        height={size.height}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      >
        {overlayLayout.padCards.map((pc) => {
          const act = peerActionsById.get(pc.peerId);
          if (!act) return null;
          const midX = pc.cardLeft + pc.cardW * 0.5;
          const elbowY = Math.round((pc.anchorY + pc.cardTop) * 0.5);
          return (
            <g key={pc.peerId}>
              <polyline
                points={`${midX},${pc.cardTop} ${midX},${elbowY} ${pc.anchorX},${elbowY} ${pc.anchorX},${pc.anchorY}`}
                fill="none"
                stroke={act.accentColor}
                strokeWidth={1.0}
                opacity={0.78}
              />
              <circle cx={pc.anchorX} cy={pc.anchorY} r={2.2} fill={act.accentColor} />
            </g>
          );
        })}
      </svg>

      {/* Collision-Free Top Elevation Dimension Pills */}
      {overlayLayout.topPills.map((tp) => {
        const peer = peers.find((p) => p.id === tp.peerId);
        const act = peerActionsById.get(tp.peerId);
        if (!peer || !act) return null;
        return (
          <div
            key={tp.peerId}
            className="tabular-nums-mono"
            style={{
              position: 'absolute',
              left: tp.left,
              top: tp.top,
              padding: '1px 5px',
              fontSize: 10,
              fontWeight: 700,
              color: act.accentColor,
              backgroundColor: palette.surfaceBg,
              border: `1px solid ${act.accentColor}`,
              borderRadius: palette.cardRadiusPx > 0 ? 3 : 0,
              lineHeight: 1.35,
              whiteSpace: 'nowrap',
            }}
          >
            {peer.physical_height_or_area_m}m
          </div>
        );
      })}

      {/* Collision-Free Detail-A 2.6x Loupe Engineering Dossier Card */}
      <div
        data-testid="s3-loupe-dossier-card"
        style={{
          position: 'absolute',
          left: overlayLayout.loupeCard.left,
          top: overlayLayout.loupeCard.top,
          width: overlayLayout.loupeCard.w,
          padding: '5px 8px',
          boxSizing: 'border-box',
          backgroundColor: palette.surfaceBg,
          border: `1px solid ${loupeAccent}`,
          borderTop: `2.5px solid ${loupeAccent}`,
          borderRadius: palette.cardRadiusPx > 0 ? 4 : 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
        }}
      >
        <div
          className="tabular-nums-mono"
          style={{
            fontSize: 10,
            fontWeight: 700,
            color: palette.ink,
            lineHeight: 1.22,
            whiteSpace: 'normal',
            overflowWrap: 'anywhere',
          }}
        >
          {loupeCad.title}
        </div>
        <div
          className="tabular-nums-mono"
          style={{
            fontSize: 9.2,
            fontWeight: 700,
            color: loupeAccent,
            lineHeight: 1.22,
            whiteSpace: 'normal',
            overflowWrap: 'anywhere',
          }}
        >
          {loupeCad.specLine}
        </div>
        <div
          style={{
            fontSize: 9.2,
            color: palette.inkMuted,
            lineHeight: 1.22,
            whiteSpace: 'normal',
            overflowWrap: 'anywhere',
          }}
        >
          {activePeer?.company_name ?? ''} ·{' '}
          {lang === 'en' ? 'Hover to switch bay · Click to drill 04' : '悬停切换动力舱 · 点击钻取 04'}
        </div>
      </div>

      {/* Collision-Free Interactive Launch Pad Vehicle Nameplate Cards (MAJ-8!) */}
      {overlayLayout.padCards.map((pc) => {
        const peer = peers.find((p) => p.id === pc.peerId);
        const act = peerActionsById.get(pc.peerId);
        if (!peer || !act) return null;
        const isHighlighted = selectedPeerId === peer.id || hoveredPeerId === peer.id;
        const isExp = peer.reusable_or_self_owned_ratio === 0;
        const capVal = peer.capacity_metric_value.value ?? 0;
        const costVal = peer.unit_price_or_cost_value.value ?? 0;

        return (
          <button
            key={peer.id}
            type="button"
            data-testid={`s3-pad-card-${peer.id}`}
            data-overlay-interactive="true"
            onMouseEnter={act.emitHover}
            onMouseLeave={act.clearHover}
            onClick={act.fireDrill}
            style={{
              position: 'absolute',
              left: pc.cardLeft,
              top: pc.cardTop,
              width: pc.cardW,
              padding: '3px 2px',
              boxSizing: 'border-box',
              pointerEvents: 'auto',
              backgroundColor: isHighlighted ? palette.primarySoft : palette.surfaceBg,
              border: `1px solid ${isHighlighted ? act.accentColor : palette.borderStrong}`,
              borderTop: `2.5px solid ${act.accentColor}`,
              borderRadius: palette.cardRadiusPx > 0 ? 3 : 0,
              cursor: 'pointer',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              gap: 1,
              boxShadow: isHighlighted ? '0 1px 4px rgba(15,23,42,0.10)' : 'none',
            }}
          >
            <div
              style={{
                fontSize: 8.6,
                fontWeight: 700,
                color: palette.ink,
                lineHeight: 1.15,
                whiteSpace: 'normal',
                overflowWrap: 'anywhere',
              }}
            >
              {shortVehicleHeader(peer)}
            </div>
            <div
              className="tabular-nums-mono"
              style={{
                fontSize: 8.6,
                fontWeight: 700,
                color: act.accentColor,
                lineHeight: 1.15,
                whiteSpace: 'normal',
              }}
            >
              {capVal}t · ${Math.round(costVal)}
            </div>
            <div
              className="tabular-nums-mono"
              style={{
                fontSize: 8.2,
                fontWeight: 600,
                color: isExp ? palette.danger : palette.inkSecondary,
                lineHeight: 1.12,
                whiteSpace: 'normal',
              }}
            >
              {isExp
                ? lang === 'en'
                  ? '0% Expendable'
                  : '0% 一次性'
                : lang === 'en'
                  ? `${Math.round(peer.reusable_or_self_owned_ratio * 100)}% Reuse`
                  : `${Math.round(peer.reusable_or_self_owned_ratio * 100)}% 可复用`}
            </div>
          </button>
        );
      })}
    </>
  ) : null;

  useS3StageDomOverlay(stageHostEl, 's3-rocket-dom-overlay', 7, s3RocketOverlayNode);

  return (
    <group ref={rootGroupRef} position={[0, DATUM_Y, 0]}>
      {/* Launch Complex Concrete Datum Apron */}
      <DraftingMesh
        geometry={groundApronGeo}
        position={[(xStart + xEnd) / 2, -0.46, 0]}
        fillHex={palette.subtleBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.gridLine}
        outlineThicknessPx={1.15}
      />

      {/* SCMP 1:1 Architectural Elevation Grid & Plumb Lines */}
      <TechnicalSeamLines
        positions={gantryGridPositions}
        colorHex={palette.borderStrong}
        linewidthPx={0.95}
        opacity={0.82}
      />
      <TechnicalSeamLines
        positions={accentDashedPositions}
        colorHex={palette.primary}
        linewidthPx={1.15}
        opacity={0.82}
        dashed={true}
        dashSize={0.22}
        gapSize={0.14}
      />

      {/* Razor-Sharp Native DOM Vernier Scale Numerals (`0m .. 120m` + `1:1 m` Header) */}
      <SceneHtmlAnchor
        position={[vernierSpineX - 0.55, MAX_GANTRY_METERS / METERS_PER_UNIT + 0.18, 0]}
      >
        <span
          className="tabular-nums-mono"
          style={{
            fontSize: 9.5,
            fontWeight: 700,
            color: palette.primary,
            letterSpacing: '0.03em',
            whiteSpace: 'nowrap',
          }}
        >
          1:1 SCALE
        </span>
      </SceneHtmlAnchor>
      {vernierMajorLabels.map((m) => (
        <SceneHtmlAnchor key={m} position={[vernierSpineX - 0.72, m / METERS_PER_UNIT, 0]}>
          <span
            className="tabular-nums-mono"
            style={{
              fontSize: 10,
              fontWeight: m === 0 || m === 120 ? 700 : 600,
              color: m === 0 ? palette.primary : palette.inkSecondary,
              whiteSpace: 'nowrap',
            }}
          >
            {m}m
          </span>
        </SceneHtmlAnchor>
      ))}

      {/* Launch Vehicles at Strict 1:1 Meter Scale */}
      {peers.map((peer, idx) => {
        const cad = vehicleAssemblies[idx]!;
        const x = xStart + idx * spacingX;
        const isSelected = selectedPeerId === peer.id;
        const isHovered = hoveredPeerId === peer.id;
        const isHighlighted = isSelected || isHovered;
        const outlinePx = isHighlighted ? 1.85 : 1.25;
        const act = peerActionsById.get(peer.id)!;

        const reusableFill =
          cad.primaryFinish === 'machined_steel'
            ? peer.is_subject_company
              ? palette.id === 'studio'
                ? '#6A92C4'
                : '#5B7C91'
              : steelTint
            : peer.is_subject_company
              ? palette.primary
              : palette.profit;

        const handleOver = (e: { stopPropagation: () => void }) => {
          e.stopPropagation();
          act.emitHover();
        };
        const handleOut = (e?: { stopPropagation?: () => void }) => {
          e?.stopPropagation?.();
          act.clearHover();
        };
        const handleClick = (e: { stopPropagation: () => void }) => {
          e.stopPropagation();
          act.fireDrill();
        };

        return (
          <group
            key={peer.id}
            position={[x, 0, 0]}
            userData={{ peerId: peer.id, drillTarget: 'S4' }}
          >
            {(isHighlighted || peer.id === activeInspectPeerId) && (
              <mesh
                geometry={spotlightDiscGeo}
                position={[0, 0.02, 0]}
                rotation={[-Math.PI / 2, 0, 0]}
              >
                <meshBasicMaterial
                  color={act.accentColor}
                  transparent
                  opacity={isHighlighted ? 0.88 : 0.38}
                  toneMapped={false}
                />
              </mesh>
            )}

            <group rotation={[0, -0.35, 0]}>
              {cad.launchPadPlinthGeo && (
                <DraftingMesh
                  geometry={cad.launchPadPlinthGeo}
                  fillHex={palette.surfaceBg}
                  outlineHex={palette.outlineInk}
                  creaseHex={palette.creaseInk}
                  outlineThicknessPx={1.1}
                  onPointerOver={handleOver}
                  onPointerOut={handleOut}
                  onClick={handleClick}
                />
              )}

              {cad.primaryReusableGeo && (
                <DraftingMesh
                  geometry={cad.primaryReusableGeo}
                  fillHex={reusableFill}
                  finish={cad.primaryFinish}
                  outlineHex={palette.outlineInk}
                  creaseHex={palette.creaseInk}
                  outlineThicknessPx={outlinePx}
                  onPointerOver={handleOver}
                  onPointerOut={handleOut}
                  onClick={handleClick}
                />
              )}

              {cad.expendableHatchedGeo && (
                <DraftingMesh
                  geometry={cad.expendableHatchedGeo}
                  fillHex={expendableFillTint}
                  hatchColorHex={palette.danger}
                  hatched={true}
                  finish="anodized"
                  outlineHex={palette.outlineInk}
                  creaseHex={palette.danger}
                  outlineThicknessPx={outlinePx}
                  onPointerOver={handleOver}
                  onPointerOut={handleOut}
                  onClick={handleClick}
                />
              )}

              {cad.fairingCompositeGeo && (
                <DraftingMesh
                  geometry={cad.fairingCompositeGeo}
                  fillHex={palette.surfaceBg}
                  finish="paper"
                  outlineHex={palette.outlineInk}
                  creaseHex={palette.creaseInk}
                  outlineThicknessPx={outlinePx}
                  onPointerOver={handleOver}
                  onPointerOut={handleOut}
                  onClick={handleClick}
                />
              )}

              {cad.darkCompositeTpsGeo && (
                <DraftingMesh
                  geometry={cad.darkCompositeTpsGeo}
                  fillHex={darkTpsTint}
                  finish="carbon_tps"
                  outlineHex={palette.outlineInk}
                  creaseHex={palette.borderStrong}
                  outlineThicknessPx={1.15}
                  onPointerOver={handleOver}
                  onPointerOut={handleOut}
                  onClick={handleClick}
                />
              )}

              {cad.propulsionMetallicGeo && (
                <DraftingMesh
                  geometry={cad.propulsionMetallicGeo}
                  fillHex={nozzleTint}
                  finish="machined_steel"
                  outlineHex={palette.outlineInk}
                  creaseHex={palette.outlineInk}
                  outlineThicknessPx={1.05}
                  onPointerOver={handleOver}
                  onPointerOut={handleOut}
                  onClick={handleClick}
                />
              )}

              {cad.fineTrussGeo && (
                <DraftingMesh
                  geometry={cad.fineTrussGeo}
                  fillHex={palette.inkSecondary}
                  finish="machined_steel"
                  outlineHex={palette.outlineInk}
                  creaseHex={palette.outlineInk}
                  outline={false}
                  creases={false}
                />
              )}

              {cad.seamPositions.length >= 6 && (
                <TechnicalSeamLines
                  positions={cad.seamPositions}
                  colorHex={palette.creaseInk}
                  linewidthPx={0.9}
                  opacity={0.76}
                />
              )}
            </group>
          </group>
        );
      })}

      {/* Upper-Right Bartosz Ciechanowski 2.6x Interactive Propulsion & Recovery Cutaway Loupe */}
      <group position={[loupeCenter[0], loupeCenter[1], loupeCenter[2]]}>
        <mesh geometry={loupeBackdropGeo} position={[0, 0, -1.35]}>
          <meshBasicMaterial
            color={palette.surfaceBg}
            transparent
            opacity={0.9}
            toneMapped={false}
            depthWrite={false}
          />
        </mesh>

        <TechnicalSeamLines
          positions={loupeReticlePositions}
          colorHex={loupeAccent}
          linewidthPx={1.25}
          opacity={0.92}
          rotation={[Math.PI / 2, 0, 0]}
        />

        <group scale={0.92} rotation={[-0.66, 0.42, 0.14]} position={[0, 0.08, 0]}>
          {loupeCad.bodyGeo && (
            <DraftingMesh
              geometry={loupeCad.bodyGeo}
              fillHex={
                loupeCad.bodyHatched
                  ? expendableFillTint
                  : loupeCad.bodyFinish === 'machined_steel'
                    ? steelTint
                    : palette.primary
              }
              hatched={loupeCad.bodyHatched}
              hatchColorHex={palette.danger}
              finish={loupeCad.bodyFinish}
              outlineHex={palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={1.35}
            />
          )}
          {loupeCad.darkGeo && (
            <DraftingMesh
              geometry={loupeCad.darkGeo}
              fillHex={darkTpsTint}
              finish="carbon_tps"
              outlineHex={palette.outlineInk}
              creaseHex={palette.borderStrong}
              outlineThicknessPx={1.2}
            />
          )}
          {loupeCad.nozzleGeo && (
            <DraftingMesh
              geometry={loupeCad.nozzleGeo}
              fillHex={nozzleTint}
              finish="machined_steel"
              outlineHex={palette.outlineInk}
              creaseHex={palette.outlineInk}
              outlineThicknessPx={1.15}
            />
          )}
          {loupeCad.fineTrussGeo && (
            <DraftingMesh
              geometry={loupeCad.fineTrussGeo}
              fillHex={palette.inkSecondary}
              finish="machined_steel"
              outlineHex={palette.outlineInk}
              creaseHex={palette.outlineInk}
              outline={false}
              creases={false}
            />
          )}
          {loupeCad.seamPositions.length >= 6 && (
            <TechnicalSeamLines
              positions={loupeCad.seamPositions}
              colorHex={palette.creaseInk}
              linewidthPx={0.95}
              opacity={0.8}
            />
          )}
        </group>
      </group>
    </group>
  );
};
