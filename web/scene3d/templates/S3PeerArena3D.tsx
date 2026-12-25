import React, { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { ThreeEvent, useThree } from '@react-three/fiber';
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
import { formatFiniteNumber, formatMoneyInScale } from '../../lib/formatters.js';
import {
  SPATIAL_DRILLDOWN_HINT_BY_LAYER,
  StageDrilldownRequest,
  StageHoverTelemetry,
} from '../interactionContract.js';

type S3SceneSpec = z.infer<typeof S3PeerArenaSceneSchema>;

const S3_Y_AXIS = new THREE.Vector3(0, 1, 0);

export interface S3PeerArena3DProps {
  readonly spec: S3SceneSpec;
  readonly palette: ThemePalette;
  readonly selectedPeerId: string | null;
  readonly onSelectPeer: (peerId: string | null) => void;
  readonly hoveredPeerId?: string | null;
  readonly onHoverTelemetry?: (telemetry: StageHoverTelemetry | null) => void;
  readonly onDrilldown?: (request: StageDrilldownRequest) => void;
  readonly shouldSuppressClick?: () => boolean;
}

function buildPeerTelemetry(
  peer: S3SceneSpec['peers'][number],
  rulerUnit: string,
  worldFocusPoint: readonly [number, number, number],
): StageHoverTelemetry {
  const isRocket = rulerUnit === 'm';
  const capVal = peer.capacity_metric_value.value ?? 0;
  const priceVal = peer.unit_price_or_cost_value.value ?? 0;
  const capText = `${formatFiniteNumber(capVal, capVal >= 100 ? 0 : 1)} ${
    peer.capacity_metric_value.unit === '1' ? '家门店' : peer.capacity_metric_value.unit
  }`;
  const priceText = peer.unit_price_or_cost_value.currency
    ? formatMoneyInScale(
        priceVal,
        peer.unit_price_or_cost_value.scale,
        peer.unit_price_or_cost_value.currency,
        1,
      )
    : `$${formatFiniteNumber(priceVal, 0)}/${peer.unit_price_or_cost_value.unit.replace('USD/', '')}`;

  return {
    id: peer.id,
    title: `${peer.company_name} · ${peer.product_or_format_name}`,
    subtitle: `1:1 比例尺 ${peer.physical_height_or_area_m}${rulerUnit} × ${peer.physical_width_or_diameter_m}m`,
    metricText: `${isRocket ? 'LEO 运力' : '全球规模'} ${capText} · ${isRocket ? '入轨成本' : '主力杯价'} ${priceText}`,
    badgeText: `${isRocket ? '复用率' : '自产率'} ${Math.round(peer.reusable_or_self_owned_ratio * 100)}%`,
    targetLayer: 'S4',
    drilldownHint: `${SPATIAL_DRILLDOWN_HINT_BY_LAYER.S3}（冻结铭牌）`,
    worldFocusPoint,
  };
}

/**
 * SCMP Infographics & Bartosz Ciechanowski 1:1 True Metric Scale Peer Arena (B-01, B-03):
 * - `metric_scale_lineup_1to1_3d`: 7 global launch vehicles rendered as authentic multi-part 1:1
 *   parametric CAD assemblies (true mathematical tangent-ogive fairings, 33-Raptor / 27-Merlin /
 *   7-BE-4 parabolic de Laval nozzle clusters, forward/aft aero flaps, open-cell waffle grid fins,
 *   hot-stage V-trusses, folded carbon A-frame landing legs, strap-on GEM-63XL SRBs, tapered Neutron
 *   carbon hull + 18m Electron scale companion) against an architectural 0m..130m Vernier Elevation
 *   Gantry + interactive 2.6x Bartosz Propulsion & Recovery Cutaway Loupe with razor-sharp native DOM labels.
 * - `store_format_chessboard_1to1_3d`: 5 HKEX tea brands rendered at 1:1 square-meter store floorplans.
 */
export const S3PeerArena3D: React.FC<S3PeerArena3DProps> = (props) => {
  if (props.spec.template_id === 'metric_scale_lineup_1to1_3d') {
    return <MetricRocketLineupScene {...props} />;
  }
  return <StoreFormatChessboardScene {...props} />;
};

function shortVehicleHeader(peerId: string, fallbackName: string): string {
  switch (peerId) {
    case 'peer_starship_v3':
      return 'STARSHIP V3';
    case 'peer_new_glenn':
      return 'NEW GLENN';
    case 'peer_falcon_heavy':
      return 'FALCON HEAVY';
    case 'peer_falcon_9':
      return 'FALCON 9 B5';
    case 'peer_zhuque_3':
      return '朱雀三号 ZQ-3';
    case 'peer_vulcan':
      return 'VULCAN VC4';
    case 'peer_rocket_lab':
      return 'NEUTRON+18m';
    default:
      return fallbackName.slice(0, 12);
  }
}

const MetricRocketLineupScene: React.FC<S3PeerArena3DProps> = ({
  spec,
  palette,
  selectedPeerId,
  onSelectPeer,
  hoveredPeerId: externalHoveredPeerId = null,
  onHoverTelemetry,
  onDrilldown,
  shouldSuppressClick,
}) => {
  const invalidate = useThree((s) => s.invalidate);
  const [localHoveredPeerId, setHoveredPeerId] = useState<string | null>(null);
  const hoveredPeerId = localHoveredPeerId ?? externalHoveredPeerId;

  // Strict 1:1 isotropic metric coordinate system:
  // 0m launch mount datum at y = -5.54; 130m Vernier top at y = +3.88 (clears 2-line top KPI buoys by 44px!)
  const METERS_PER_UNIT = 13.8;
  const MAX_GANTRY_METERS = 130;
  const DATUM_Y = -5.54;

  const peers = spec.peers;
  const xStart = -6.72;
  const spacingX = 2.42;
  const xEnd = xStart + (peers.length - 1) * spacingX;

  const activeInspectPeerId = hoveredPeerId ?? selectedPeerId ?? peers[0]?.id ?? 'peer_starship_v3';
  const activePeerIndex = Math.max(
    0,
    peers.findIndex((p) => p.id === activeInspectPeerId),
  );
  const activePeer = peers[activePeerIndex];

  useEffect(() => {
    invalidate();
    const raf = typeof requestAnimationFrame !== 'undefined'
      ? requestAnimationFrame(() => invalidate())
      : 0;
    return () => {
      if (raf && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(raf);
      }
    };
  }, [hoveredPeerId, selectedPeerId, palette, invalidate]);

  // Compile all 7 multi-part 1:1 CAD launch vehicle assemblies
  const vehicleAssemblies = useMemo(
    () => peers.map((peer) => buildLaunchVehicle1to1(peer, METERS_PER_UNIT)),
    [peers],
  );

  useEffect(() => {
    return () => {
      for (const v of vehicleAssemblies) v.dispose();
    };
  }, [vehicleAssemblies]);

  // Compile interactive 2.6x Bartosz Propulsion & Recovery Cutaway Loupe for active/hovered vehicle
  const loupeCad = useMemo(
    () => buildPropulsionLoupeCad(activeInspectPeerId),
    [activeInspectPeerId],
  );

  useEffect(() => {
    return () => loupeCad.dispose();
  }, [loupeCad]);

  const groundApronGeo = useMemo(
    () => new THREE.BoxGeometry(xEnd - xStart + 4.9, 0.13, 2.4),
    [xStart, xEnd],
  );

  // SCMP 1:1 Architectural Vernier Spine (`x = -8.65`), 2m minor ticks, 10m medium ticks & 20m full horizontal rules
  const vernierSpineX = -8.65;
  const loupeCenter: readonly [number, number, number] = [5.65, 7.22, 0.4];
  const loupeRadius = 1.54;

  const gantryGridPositions = useMemo(() => {
    const sc = new SeamCollector();
    const rightX = xEnd + 1.45;
    const topU = MAX_GANTRY_METERS / METERS_PER_UNIT;

    // Vertical vernier ruler spine
    sc.addSegment(vernierSpineX, 0, -1.12, vernierSpineX, topU, -1.12);

    // 2m vernier graduation ticks along left spine (`0m .. 130m`)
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

    // Vertical plumb centerlines behind each rocket pad up to its nosecone tip + T-bar elevation cap
    peers.forEach((peer, idx) => {
      const px = xStart + idx * spacingX;
      const topY = peer.physical_height_or_area_m / METERS_PER_UNIT;
      sc.addSegment(px, 0, -1.12, px, topY, -1.12);
      sc.addSegment(px - 0.34, topY, -0.15, px + 0.34, topY, -0.15);
    });
    return sc.toFloat32Array(1);
  }, [peers, xStart, xEnd]);

  const accentDashedPositions = useMemo(() => {
    const sc = new SeamCollector();
    const starshipY = 124.4 / METERS_PER_UNIT;
    sc.addSegment(vernierSpineX, starshipY, -1.1, 2.55, starshipY, -1.1);

    // Leader line from active rocket propulsion skirt (`y = 0.32u`) up to the 2.6x Loupe reticle
    const targetRocketX = xStart + activePeerIndex * spacingX;
    const dx = targetRocketX - loupeCenter[0];
    const dy = 0.32 - loupeCenter[1];
    const dist = Math.max(1e-3, Math.hypot(dx, dy));
    const rimX = loupeCenter[0] + (dx / dist) * loupeRadius;
    const rimY = loupeCenter[1] + (dy / dist) * loupeRadius;
    sc.addSegment(targetRocketX, 0.32, 0.25, rimX, rimY, 0.25);
    return sc.toFloat32Array(1);
  }, [activePeerIndex, xStart]);

  const loupeReticlePositions = useMemo(() => {
    const sc = new SeamCollector();
    sc.addRing(0, loupeRadius, 56);
    sc.addRing(0, loupeRadius * 1.06, 56);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const r0 = k % 2 === 0 ? loupeRadius * 0.90 : loupeRadius * 0.96;
      const r1 = loupeRadius * 1.10;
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

  return (
    <group position={[0, DATUM_Y, 0]}>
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
        <SceneHtmlAnchor
          key={m}
          position={[vernierSpineX - 0.72, m / METERS_PER_UNIT, 0]}
        >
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

      {/* 7 Global Launch Vehicles at Strict 1:1 Meter Scale */}
      {peers.map((peer, idx) => {
        const cad = vehicleAssemblies[idx]!;
        const x = xStart + idx * spacingX;
        const topY = peer.physical_height_or_area_m / METERS_PER_UNIT;
        const isSelected = selectedPeerId === peer.id;
        const isHovered = hoveredPeerId === peer.id;
        const isHighlighted = isSelected || isHovered;
        const isExp = peer.reusable_or_self_owned_ratio === 0;
        const outlinePx = isHighlighted ? 1.85 : 1.25;

        const accentColor = isExp
          ? palette.danger
          : peer.is_subject_company
            ? palette.primary
            : palette.profit;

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

        const capVal = peer.capacity_metric_value.value ?? 0;
        const costVal = peer.unit_price_or_cost_value.value ?? 0;
        const rocketWorldFocus: readonly [number, number, number] = [
          Number(x.toFixed(3)),
          Number((DATUM_Y + topY * 0.46).toFixed(3)),
          0,
        ];

        const emitRocketHover = () => {
          setHoveredPeerId(peer.id);
          onHoverTelemetry?.(buildPeerTelemetry(peer, spec.metric_ruler_unit, rocketWorldFocus));
          if (typeof document !== 'undefined') {
            document.body.style.cursor = 'pointer';
          }
        };

        const clearRocketHover = () => {
          setHoveredPeerId((prev) => (prev === peer.id ? null : prev));
          onHoverTelemetry?.(null);
          if (typeof document !== 'undefined') {
            document.body.style.cursor = 'auto';
          }
        };

        const fireRocketDrilldown = () => {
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
        };

        const handleOver = (e: { stopPropagation: () => void }) => {
          e.stopPropagation();
          emitRocketHover();
        };
        const handleOut = (e?: { stopPropagation?: () => void }) => {
          e?.stopPropagation?.();
          clearRocketHover();
        };
        const handleClick = (e: { stopPropagation: () => void }) => {
          e.stopPropagation();
          fireRocketDrilldown();
        };

        return (
          <group key={peer.id} position={[x, 0, 0]}>
            {/* Active Selection / Hover Pad Spotlight Ring */}
            {(isHighlighted || peer.id === activeInspectPeerId) && (
              <mesh
                geometry={spotlightDiscGeo}
                position={[0, 0.02, 0]}
                rotation={[-Math.PI / 2, 0, 0]}
              >
                <meshBasicMaterial
                  color={accentColor}
                  transparent
                  opacity={isHighlighted ? 0.88 : 0.38}
                  toneMapped={false}
                />
              </mesh>
            )}

            {/* 3/4 Architectural Turntable Presentation (-20 deg yaw reveals flaps, SRBs, TPS split & 3-core depth) */}
            <group rotation={[0, -0.35, 0]}>
              {/* Launch Pad Flame-Trench Plinth & Hold-Down Mount */}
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

              {/* Primary Reusable Booster / Stainless Hull */}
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

              {/* Expendable Upper Stages / Vulcan Core & Centaur (45-deg Engraved Red Hatching per B-03/A-23) */}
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

              {/* Composite Payload Fairings & Side-Booster Nosecones */}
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

              {/* Dark Carbon-Fiber Interstages, Folded A-Frame Legs & Starship Windward Hexagonal TPS Tiles */}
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

              {/* Parabolic de Laval Rocket Engine Bell Clusters & Waffle Grid Fin Frames */}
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

              {/* Fine Vented Hot-Stage V-Trusses, Waffle Vanes, Cross-Struts & Mechazilla Gantry (outline:false per A-12) */}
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

              {/* Explicit Constant-Pixel CAD Tank Weld Rings, Stringers, Raceways & Clamshell Seams */}
              {cad.seamPositions.length >= 6 && (
                <TechnicalSeamLines
                  positions={cad.seamPositions}
                  colorHex={palette.creaseInk}
                  linewidthPx={0.9}
                  opacity={0.76}
                />
              )}
            </group>

            {/* Razor-Sharp Native DOM Top Elevation Dimension Pill (`124.4m`, `98m`, ...) */}
            <SceneHtmlAnchor position={[0, topY + 0.28, 0.3]}>
              <div
                className="tabular-nums-mono"
                style={{
                  padding: '1px 5px',
                  fontSize: 10,
                  fontWeight: 700,
                  color: accentColor,
                  backgroundColor: palette.surfaceBg,
                  border: `1px solid ${accentColor}`,
                  borderRadius: palette.cardRadiusPx > 0 ? 3 : 0,
                  lineHeight: 1.35,
                  whiteSpace: 'nowrap',
                }}
              >
                {peer.physical_height_or_area_m}m
              </div>
            </SceneHtmlAnchor>

            {/* Razor-Sharp Native DOM Launch Pad Vehicle Nameplate & Unit Cost Card */}
            <SceneHtmlAnchor position={[0, -1.04, 0.6]} interactive={true}>
              <button
                type="button"
                data-testid={`s3-pad-card-${peer.id}`}
                onMouseEnter={emitRocketHover}
                onMouseLeave={clearRocketHover}
                onClick={fireRocketDrilldown}
                style={{
                  width: 81,
                  padding: '3px 2px 3px',
                  backgroundColor: isHighlighted ? palette.primarySoft : palette.surfaceBg,
                  border: `1px solid ${isHighlighted ? accentColor : palette.borderStrong}`,
                  borderTop: `2.5px solid ${accentColor}`,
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
                    fontSize: 9,
                    fontWeight: 700,
                    color: palette.ink,
                    lineHeight: 1.15,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {shortVehicleHeader(peer.id, peer.product_or_format_name)}
                </div>
                <div
                  className="tabular-nums-mono"
                  style={{
                    fontSize: 9,
                    fontWeight: 700,
                    color: accentColor,
                    lineHeight: 1.15,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {capVal}t · ${Math.round(costVal)}
                </div>
                <div
                  className="tabular-nums-mono"
                  style={{
                    fontSize: 8.5,
                    fontWeight: 600,
                    color: isExp ? palette.danger : palette.inkSecondary,
                    lineHeight: 1.1,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {isExp
                    ? '0% 一次性报废'
                    : `${Math.round(peer.reusable_or_self_owned_ratio * 100)}% 可复用`}
                </div>
              </button>
            </SceneHtmlAnchor>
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

        {/* Deep Upward Isometric Cutaway Angle (-38 deg pitch) Exposing Full Multi-Engine Bell Cluster! */}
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

        {/* Razor-Sharp Native DOM Loupe Engineering Dossier Card */}
        <SceneHtmlAnchor position={[0, -2.02, 0.5]}>
          <div
            style={{
              width: 288,
              padding: '5px 8px',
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
                fontSize: 10.5,
                fontWeight: 700,
                color: palette.ink,
                lineHeight: 1.2,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {loupeCad.title}
            </div>
            <div
              className="tabular-nums-mono"
              style={{
                fontSize: 9.5,
                fontWeight: 700,
                color: loupeAccent,
                lineHeight: 1.2,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {loupeCad.specLine}
            </div>
            <div
              style={{
                fontSize: 9.5,
                color: palette.inkMuted,
                lineHeight: 1.2,
                whiteSpace: 'nowrap',
              }}
            >
              {activePeer?.company_name ?? 'SpaceX'} · 悬停切换 2.6x 动力舱 · 点击钻取 04 公司财务
            </div>
          </div>
        </SceneHtmlAnchor>
      </group>
    </group>
  );
};

const StoreFormatChessboardScene: React.FC<S3PeerArena3DProps> = ({
  spec,
  palette,
  selectedPeerId,
  onSelectPeer,
  hoveredPeerId = null,
  onHoverTelemetry,
  onDrilldown,
  shouldSuppressClick,
}) => {
  // 1 world unit = 2.5 meters -> 28 sqm (4.2m x 6.67m) vs 165 sqm (12m x 13.75m) true 1:1 floor area!
  const METERS_PER_UNIT = 2.5;
  const ROOT_POS_Y = -0.8;
  const ROOT_ROT_Y = -0.52;
  const floorGeo = useMemo(() => new THREE.BoxGeometry(1, 0.18, 1), []);
  const wallBackGeo = useMemo(() => new THREE.BoxGeometry(1, 1.1, 0.08), []);
  const counterGeo = useMemo(() => new THREE.BoxGeometry(1, 0.46, 0.36), []);

  useEffect(() => {
    return () => {
      floorGeo.dispose();
      wallBackGeo.dispose();
      counterGeo.dispose();
    };
  }, [floorGeo, wallBackGeo, counterGeo]);

  // Compute non-overlapping horizontal X offsets proportional to each store's actual frontage width
  const placements = useMemo(() => {
    const gap = 1.15;
    const items = spec.peers.map((peer) => {
      const w = peer.physical_width_or_diameter_m / METERS_PER_UNIT;
      const depthM = peer.physical_height_or_area_m / peer.physical_width_or_diameter_m;
      const d = depthM / METERS_PER_UNIT;
      return { peer, w, d };
    });
    const totalW =
      items.reduce((acc, it) => acc + it.w, 0) + gap * Math.max(0, items.length - 1);
    let cursor = -totalW / 2;
    return items.map((it) => {
      const cx = cursor + it.w / 2;
      cursor += it.w + gap;
      return { ...it, cx };
    });
  }, [spec.peers]);

  const toWorld = (lx: number, ly: number, lz: number): readonly [number, number, number] => {
    const v = new THREE.Vector3(lx, ly, lz).applyAxisAngle(S3_Y_AXIS, ROOT_ROT_Y);
    return [Number(v.x.toFixed(3)), Number((v.y + ROOT_POS_Y).toFixed(3)), Number(v.z.toFixed(3))];
  };

  return (
    <group position={[0, ROOT_POS_Y, 0]} rotation={[0, ROOT_ROT_Y, 0]}>
      {placements.map(({ peer, w, d, cx }) => {
        const isHighlighted = hoveredPeerId === peer.id || selectedPeerId === peer.id;
        const isHeavyLossExample = peer.physical_height_or_area_m >= 120;
        const worldAnchor = toWorld(cx, 0.55, 0);

        return (
          <group
            key={peer.id}
            position={[cx, 0, 0]}
            onPointerOver={(e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation();
              onHoverTelemetry?.(buildPeerTelemetry(peer, spec.metric_ruler_unit, worldAnchor));
            }}
            onPointerOut={(e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation();
              onHoverTelemetry?.(null);
            }}
            onClick={(e: ThreeEvent<MouseEvent>) => {
              e.stopPropagation();
              if (shouldSuppressClick?.()) return;
              if (onDrilldown) {
                onDrilldown({
                  sourceLayer: 'S3',
                  targetLayer: 'S4',
                  worldFocusPoint: worldAnchor,
                  entityId: peer.id,
                });
              }
              onSelectPeer(peer.id);
            }}
          >
            {/* 1:1 Floor Slab (Hatched crimson for heavy fixed-rent third-space negative example) */}
            <DraftingMesh
              geometry={floorGeo}
              position={[0, 0.09, 0]}
              scale={[w, 1, d]}
              fillHex={
                isHighlighted
                  ? palette.primarySoft
                  : peer.is_subject_company
                    ? palette.primarySoft
                    : isHeavyLossExample
                      ? palette.danger
                      : palette.surfaceBg
              }
              hatched={isHeavyLossExample}
              hatchColorHex={palette.outlineInk}
              outlineHex={isHighlighted ? palette.primary : palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={isHighlighted ? 2.0 : 1.25}
            />

            {/* Cutaway Rear Fascia Wall */}
            <DraftingMesh
              geometry={wallBackGeo}
              position={[0, 0.64, -d / 2 + 0.04]}
              scale={[w, 1, 1]}
              fillHex={
                isHighlighted
                  ? palette.primary
                  : peer.is_subject_company
                    ? palette.primary
                    : palette.subtleBg
              }
              outlineHex={palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={isHighlighted ? 1.85 : 1.25}
            />

            {/* Beverage Preparation Bar & Ice Machine Module */}
            <DraftingMesh
              geometry={counterGeo}
              position={[0, 0.41, d * 0.18]}
              scale={[Math.min(w * 0.78, 2.2), 1, 1]}
              fillHex={peer.is_subject_company ? palette.profit : palette.warning}
              outlineHex={palette.outlineInk}
              creaseHex={palette.creaseInk}
            />
          </group>
        );
      })}
    </group>
  );
};
