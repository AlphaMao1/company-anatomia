import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { ThreeEvent } from '@react-three/fiber';
import { z } from 'zod';
import { S3PeerArenaSceneSchema } from '../../../src/schema/scene.js';
import { ThemePalette } from '../../lib/colorTokens.js';
import { DraftingMesh } from '../materials/DraftingMesh.js';
import { formatFiniteNumber, formatMoneyInScale } from '../../lib/formatters.js';
import {
  SPATIAL_DRILLDOWN_HINT_BY_LAYER,
  StageDrilldownRequest,
  StageHoverTelemetry,
} from '../interactionContract.js';

type S3SceneSpec = z.infer<typeof S3PeerArenaSceneSchema>;

const Y_AXIS = new THREE.Vector3(0, 1, 0);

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
 * SCMP Infographics-grade 1:1 True Metric Scale Peer Arena (B-03):
 * - `metric_scale_lineup_1to1_3d`: 7 global rockets rendered at strict 1:1 meter elevation & diameter
 *   against a 0m..130m engineering vernier backdrop, dual-encoding reusable (solid cobalt/emerald) vs
 *   expendable (crimson 45° diagonal hatch) hardware stages and `outline: false` lattice fins/legs;
 * - `store_format_chessboard_1to1_3d`: 5 HKEX tea brands rendered at strict 1:1 square-meter store
 *   floorplans (`area / width = depth`), exposing why 28㎡ compact pickup crushes 165㎡ rigid-rent lounges;
 * - Clicking any rocket/store assembly triggers optical camera push-in, freezes S3 nameplate bitmap, and enters S4.
 */
export const S3PeerArena3D: React.FC<S3PeerArena3DProps> = (props) => {
  if (props.spec.template_id === 'metric_scale_lineup_1to1_3d') {
    return <MetricRocketLineupScene {...props} />;
  }
  return <StoreFormatChessboardScene {...props} />;
};

const MetricRocketLineupScene: React.FC<S3PeerArena3DProps> = ({
  spec,
  palette,
  selectedPeerId,
  onSelectPeer,
  hoveredPeerId = null,
  onHoverTelemetry,
  onDrilldown,
  shouldSuppressClick,
}) => {
  const METERS_PER_UNIT = 11.6;
  const ROOT_POS_Y = -5.8;
  const ROOT_ROT_Y = -0.18;
  const peers = spec.peers;
  const spacingX = 2.65;
  const totalWidth = (peers.length - 1) * spacingX;

  const padSlabGeo = useMemo(
    () => new THREE.BoxGeometry(totalWidth + 4.4, 0.22, 3.2),
    [totalWidth],
  );
  const rulerBarGeo = useMemo(
    () => new THREE.BoxGeometry(totalWidth + 4.0, 0.035, 0.035),
    [totalWidth],
  );
  const unitCylGeo = useMemo(() => new THREE.CylinderGeometry(0.5, 0.5, 1, 24), []);
  const noseConeGeo = useMemo(() => new THREE.ConeGeometry(0.5, 1, 24), []);
  const legStrutGeo = useMemo(() => new THREE.BoxGeometry(0.04, 0.65, 0.04), []);

  useEffect(() => {
    return () => {
      padSlabGeo.dispose();
      rulerBarGeo.dispose();
      unitCylGeo.dispose();
      noseConeGeo.dispose();
      legStrutGeo.dispose();
    };
  }, [padSlabGeo, rulerBarGeo, unitCylGeo, noseConeGeo, legStrutGeo]);

  const elevationTicksMeters = [25, 50, 75, 100, 125];

  const toWorld = (lx: number, ly: number, lz: number): readonly [number, number, number] => {
    const v = new THREE.Vector3(lx, ly, lz).applyAxisAngle(Y_AXIS, ROOT_ROT_Y);
    return [Number(v.x.toFixed(3)), Number((v.y + ROOT_POS_Y).toFixed(3)), Number(v.z.toFixed(3))];
  };

  return (
    <group position={[0, ROOT_POS_Y, 0]} rotation={[0, ROOT_ROT_Y, 0]}>
      {/* Ground Launch Datum Slab */}
      <DraftingMesh
        geometry={padSlabGeo}
        position={[0, -0.11, 0]}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.gridLine}
      />

      {/* Metric Vernier Elevation Grid Bars (outline:false crisp hairlines) */}
      {elevationTicksMeters.map((m) => (
        <DraftingMesh
          key={m}
          geometry={rulerBarGeo}
          position={[0, m / METERS_PER_UNIT, -1.35]}
          fillHex={palette.gridLine}
          outlineHex={palette.gridLine}
          creaseHex={palette.gridLine}
          outline={false}
          creases={false}
          opacity={0.75}
        />
      ))}

      {/* 1:1 True Metric Rocket Assemblies */}
      {peers.map((peer, idx) => {
        const x = -totalWidth / 2 + idx * spacingX;
        const totalH = peer.physical_height_or_area_m / METERS_PER_UNIT;
        const isMultiCore =
          peer.physical_width_or_diameter_m > 10.5 && peer.physical_height_or_area_m < 85;
        const coreDiam = isMultiCore
          ? (3.7 / METERS_PER_UNIT) * 1.45
          : Math.max(0.38, (peer.physical_width_or_diameter_m / METERS_PER_UNIT) * 1.35);

        const noseH = totalH * 0.17;
        const bodyH = totalH - noseH;
        const reuseRatio = peer.reusable_or_self_owned_ratio;
        const reusableBodyH = reuseRatio > 0 ? Math.max(0.2, bodyH * Math.min(1, reuseRatio)) : 0;
        const expendableBodyH = Math.max(0, bodyH - reusableBodyH);
        const isHighlighted = hoveredPeerId === peer.id || selectedPeerId === peer.id;

        const reusableColor = peer.is_subject_company ? palette.primary : palette.profit;
        const expendableColor = palette.danger;
        const worldAnchor = toWorld(x, totalH * 0.52, 0);

        const handleOver = (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          onHoverTelemetry?.(buildPeerTelemetry(peer, spec.metric_ruler_unit, worldAnchor));
        };
        const handleOut = (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          onHoverTelemetry?.(null);
        };
        const handleClick = (e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          if (shouldSuppressClick?.()) return;
          onSelectPeer(peer.id);
          onDrilldown?.({
            sourceLayer: 'S3',
            targetLayer: 'S4',
            worldFocusPoint: worldAnchor,
            entityId: peer.id,
          });
        };

        return (
          <group
            key={peer.id}
            position={[x, 0, 0]}
            onPointerOver={handleOver}
            onPointerOut={handleOut}
            onClick={handleClick}
          >
            {/* Stage 1 Booster (Solid Reusable OR Hatched Expendable if reuseRatio === 0) */}
            {reusableBodyH > 0 ? (
              <DraftingMesh
                geometry={unitCylGeo}
                position={[0, reusableBodyH / 2, 0]}
                scale={[coreDiam, reusableBodyH, coreDiam]}
                fillHex={isHighlighted ? palette.warning : reusableColor}
                outlineHex={palette.outlineInk}
                creaseHex={palette.creaseInk}
                outlineThicknessPx={isHighlighted ? 2.0 : 1.25}
              />
            ) : (
              <DraftingMesh
                geometry={unitCylGeo}
                position={[0, bodyH / 2, 0]}
                scale={[coreDiam, bodyH, coreDiam]}
                fillHex={expendableColor}
                hatchColorHex={palette.outlineInk}
                hatched={true}
                outlineHex={palette.outlineInk}
                creaseHex={palette.creaseInk}
                outlineThicknessPx={isHighlighted ? 2.0 : 1.25}
              />
            )}

            {/* Triple-Core Side Boosters for Falcon Heavy */}
            {isMultiCore &&
              [-coreDiam * 1.05, coreDiam * 1.05].map((dx, bi) => (
                <DraftingMesh
                  key={bi}
                  geometry={unitCylGeo}
                  position={[dx, (reusableBodyH * 0.86) / 2, 0]}
                  scale={[coreDiam * 0.92, reusableBodyH * 0.86, coreDiam * 0.92]}
                  fillHex={isHighlighted ? palette.warning : reusableColor}
                  outlineHex={palette.outlineInk}
                  creaseHex={palette.creaseInk}
                  outlineThicknessPx={isHighlighted ? 1.85 : 1.25}
                />
              ))}

            {/* Upper Expendable Stage (Crimson Hatched Second-Encoding when < 100% reusable) */}
            {reuseRatio > 0 && expendableBodyH > 0.08 && (
              <DraftingMesh
                geometry={unitCylGeo}
                position={[0, reusableBodyH + expendableBodyH / 2, 0]}
                scale={[coreDiam * 0.96, expendableBodyH, coreDiam * 0.96]}
                fillHex={expendableColor}
                hatchColorHex={palette.outlineInk}
                hatched={true}
                outlineHex={palette.outlineInk}
                creaseHex={palette.creaseInk}
                outlineThicknessPx={isHighlighted ? 1.85 : 1.25}
              />
            )}

            {/* Payload Fairing Nose Cone */}
            <DraftingMesh
              geometry={noseConeGeo}
              position={[0, bodyH + noseH / 2, 0]}
              scale={[coreDiam * 1.02, noseH, coreDiam * 1.02]}
              fillHex={reuseRatio >= 0.65 ? palette.surfaceBg : expendableColor}
              hatched={reuseRatio === 0}
              outlineHex={palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={isHighlighted ? 1.9 : 1.25}
            />

            {/* Fine Landing Legs / Struts with explicit outline={false} per A-12 */}
            {reuseRatio > 0 &&
              [-1, 1].map((side) => (
                <DraftingMesh
                  key={side}
                  geometry={legStrutGeo}
                  position={[side * (coreDiam * 0.58), 0.28, 0]}
                  rotation={[0, 0, -side * 0.42]}
                  fillHex={palette.outlineInk}
                  outlineHex={palette.outlineInk}
                  creaseHex={palette.outlineInk}
                  outline={false}
                  creases={false}
                />
              ))}
          </group>
        );
      })}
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
    const v = new THREE.Vector3(lx, ly, lz).applyAxisAngle(Y_AXIS, ROOT_ROT_Y);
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
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverTelemetry?.(buildPeerTelemetry(peer, spec.metric_ruler_unit, worldAnchor));
            }}
            onPointerOut={(e) => {
              e.stopPropagation();
              onHoverTelemetry?.(null);
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (shouldSuppressClick?.()) return;
              onSelectPeer(peer.id);
              onDrilldown?.({
                sourceLayer: 'S3',
                targetLayer: 'S4',
                worldFocusPoint: worldAnchor,
                entityId: peer.id,
              });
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
