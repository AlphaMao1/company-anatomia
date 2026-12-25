import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { z } from 'zod';
import { S2ValueChainSceneSchema } from '../../../src/schema/scene.js';
import { ThemePalette } from '../../lib/colorTokens.js';
import { DraftingMesh } from '../materials/DraftingMesh.js';
import { LeaderCalloutItem } from '../../components/common/LeaderLineOverlay.js';
import {
  SPATIAL_DRILLDOWN_HINT_BY_LAYER,
  StageDrilldownRequest,
  StageHoverTelemetry,
} from '../interactionContract.js';

type S2SceneSpec = z.infer<typeof S2ValueChainSceneSchema>;

const S2_ROOT_ROT_Y = -0.52;
const S2_ROOT_POS_Y = -0.4;
const Y_AXIS = new THREE.Vector3(0, 1, 0);

export function s2LocalToWorld(
  lx: number,
  ly: number,
  lz: number,
): readonly [number, number, number] {
  const v = new THREE.Vector3(lx, ly, lz).applyAxisAngle(Y_AXIS, S2_ROOT_ROT_Y);
  return [Number(v.x.toFixed(3)), Number((v.y + S2_ROOT_POS_Y).toFixed(3)), Number(v.z.toFixed(3))];
}

export interface S2ValueChain3DProps {
  readonly spec: S2SceneSpec;
  readonly bindings?: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
  readonly hoveredEntityId: string | null;
  readonly onHoverEntity: (id: string | null) => void;
  readonly onProjectedCallouts: (items: readonly LeaderCalloutItem[]) => void;
  readonly animateIdle: boolean;
  readonly onHoverTelemetry?: (telemetry: StageHoverTelemetry | null) => void;
  readonly onDrilldown?: (request: StageDrilldownRequest) => void;
  readonly shouldSuppressClick?: () => boolean;
}

/**
 * FT Visual Journalism-grade Isometric Value Chain (`ft_isometric_supply_chain_3d`, B-02):
 * - Arranges Upstream Suppliers (left terrace) -> Midstream Vertical Core (elevated center hall) ->
 *   Downstream Offtake Customers (right terrace) with true orthographic isometric clarity;
 * - Binds live model metrics (`bindings`) to core hall elevation & flow pulse speed;
 * - Draws tier-1 solid & tier-2 dashed conduits (omitting tier-3 reference-only per contract);
 * - Projects exact 3D building rooftop anchor points to normalized 2D viewport UVs for 1px edge-docked leader lines;
 * - Supports full raycast hover highlight, industrial aiming reticle + telemetry card, and 1-click optical drilldown to S3.
 */
export const S2ValueChain3D: React.FC<S2ValueChain3DProps> = ({
  spec,
  bindings = {},
  palette,
  hoveredEntityId,
  onHoverEntity,
  onProjectedCallouts,
  animateIdle,
  onHoverTelemetry,
  onDrilldown,
  shouldSuppressClick,
}) => {
  // Derive live core hall scale & pulse speed from model bindings (e.g. Mixue goods_gross_margin_pct / SpaceX integrated cost)
  const coreHeightScale = useMemo(() => {
    const vals = Object.values(bindings).filter((v) => Number.isFinite(v) && v > 0);
    if (vals.length === 0) return 1.0;
    const primary = vals[0]!;
    if (primary > 15 && primary <= 100) {
      return Math.min(1.45, Math.max(0.75, 0.55 + (primary / 100) * 1.4));
    }
    return Math.min(1.45, Math.max(0.75, 1.35 - Math.min(0.6, primary * 0.08)));
  }, [bindings]);

  const camera = useThree((s) => s.camera);
  const pulseRef = useRef<number>(0);
  const beadsGroupRef = useRef<THREE.Group | null>(null);
  const lastProjectionHashRef = useRef<string>('');

  const { entityPositions, conduits } = useMemo(() => {
    const up = spec.entities.filter((e) => e.stage === 'upstream');
    const mid = spec.entities.filter((e) => e.stage === 'midstream_core');
    const down = spec.entities.filter((e) => e.stage === 'downstream');

    const posMap = new Map<string, [number, number, number]>();

    const placeColumn = (
      list: typeof spec.entities,
      xCoord: number,
      yBase: number,
      zSpan: number,
    ) => {
      const count = list.length;
      list.forEach((ent, idx) => {
        const z = count === 1 ? 0 : -zSpan / 2 + (idx / (count - 1)) * zSpan;
        posMap.set(ent.id, [xCoord, yBase, z]);
      });
    };

    placeColumn(up, -5.4, 0.45, Math.min(8.6, Math.max(3.6, (up.length - 1) * 1.65)));
    placeColumn(mid, 0.0, 0.85, Math.min(4.8, Math.max(2.2, (mid.length - 1) * 2.6)));
    placeColumn(down, 5.4, 0.45, Math.min(7.2, Math.max(3.2, (down.length - 1) * 2.2)));

    // Build conduits for tier1 & tier2 edges (tier3 benchmark edges never draw lines per schema!)
    const builtConduits = spec.edges
      .filter((edge) => edge.relation_strength !== 'tier3')
      .map((edge) => {
        const from = posMap.get(edge.from_entity_id);
        const to = posMap.get(edge.to_entity_id);
        if (!from || !to) return null;
        return {
          edge,
          from,
          to,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return { entityPositions: posMap, conduits: builtConduits };
  }, [spec]);

  const terraceGeo = useMemo(() => new THREE.BoxGeometry(3.4, 0.28, 9.8), []);
  const coreTerraceGeo = useMemo(() => new THREE.BoxGeometry(3.9, 0.56, 7.2), []);
  const supBuildingGeo = useMemo(() => new THREE.BoxGeometry(1.45, 0.82, 1.05), []);
  const supSiloGeo = useMemo(() => new THREE.CylinderGeometry(0.24, 0.24, 0.95, 16), []);
  const coreHallGeo = useMemo(() => new THREE.BoxGeometry(2.35, 1.35, 1.85), []);
  const coreRoofBayGeo = useMemo(() => new THREE.BoxGeometry(2.15, 0.32, 0.48), []);
  const custTowerGeo = useMemo(() => new THREE.BoxGeometry(1.5, 1.05, 1.15), []);
  const beadGeo = useMemo(() => new THREE.SphereGeometry(0.11, 10, 10), []);

  useEffect(() => {
    return () => {
      terraceGeo.dispose();
      coreTerraceGeo.dispose();
      supBuildingGeo.dispose();
      supSiloGeo.dispose();
      coreHallGeo.dispose();
      coreRoofBayGeo.dispose();
      custTowerGeo.dispose();
      beadGeo.dispose();
    };
  }, [
    terraceGeo,
    coreTerraceGeo,
    supBuildingGeo,
    supSiloGeo,
    coreHallGeo,
    coreRoofBayGeo,
    custTowerGeo,
    beadGeo,
  ]);

  const buildEntityTelemetry = useCallback(
    (ent: S2SceneSpec['entities'][number]): StageHoverTelemetry | null => {
      const pos = entityPositions.get(ent.id);
      if (!pos) return null;
      const centerY = ent.stage === 'midstream_core' ? pos[1] + 0.78 * coreHeightScale : pos[1] + 0.52;
      const stageLabel =
        ent.stage === 'upstream'
          ? '上游具名供应商'
          : ent.stage === 'midstream_core'
            ? '中游垂直整合核心'
            : '下游战略买方客群';
      return {
        id: ent.id,
        title: ent.ticker_or_code ? `${ent.name} (${ent.ticker_or_code})` : ent.name,
        subtitle: `${stageLabel} · ${ent.country_or_region}`,
        metricText: ent.contract_or_share_detail,
        badgeText: `${ent.evidence_confidence.level.toUpperCase()} ${Math.round(
          ent.evidence_confidence.score * 100,
        )}%`,
        targetLayer: 'S3',
        drilldownHint: SPATIAL_DRILLDOWN_HINT_BY_LAYER.S2,
        worldFocusPoint: s2LocalToWorld(pos[0], centerY, pos[2]),
      };
    },
    [entityPositions, coreHeightScale],
  );

  const handleEntityPointerOver = useCallback(
    (e: ThreeEvent<PointerEvent>, ent: S2SceneSpec['entities'][number]) => {
      e.stopPropagation();
      onHoverEntity(ent.id);
      const t = buildEntityTelemetry(ent);
      if (t) onHoverTelemetry?.(t);
    },
    [onHoverEntity, buildEntityTelemetry, onHoverTelemetry],
  );

  const handleEntityPointerOut = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      onHoverEntity(null);
      onHoverTelemetry?.(null);
    },
    [onHoverEntity, onHoverTelemetry],
  );

  const handleEntityClick = useCallback(
    (e: ThreeEvent<MouseEvent>, ent: S2SceneSpec['entities'][number]) => {
      e.stopPropagation();
      if (shouldSuppressClick?.()) return;
      const pos = entityPositions.get(ent.id);
      const focus = pos
        ? s2LocalToWorld(
            pos[0],
            ent.stage === 'midstream_core' ? pos[1] + 0.78 * coreHeightScale : pos[1] + 0.52,
            pos[2],
          )
        : ([
            Number(e.point.x.toFixed(3)),
            Number(e.point.y.toFixed(3)),
            Number(e.point.z.toFixed(3)),
          ] as const);
      onDrilldown?.({
        sourceLayer: 'S2',
        targetLayer: 'S3',
        worldFocusPoint: focus,
        entityId: ent.id,
      });
    },
    [shouldSuppressClick, entityPositions, coreHeightScale, onDrilldown],
  );

  useFrame((_, delta) => {
    if (animateIdle && beadsGroupRef.current) {
      pulseRef.current = (pulseRef.current + delta * (0.35 * coreHeightScale)) % 1;
      const children = beadsGroupRef.current.children;
      conduits.forEach((c, idx) => {
        const child = children[idx];
        if (!child) return;
        const t = (pulseRef.current + idx * 0.17) % 1;
        const x = c.from[0] + (c.to[0] - c.from[0]) * t;
        const y = c.from[1] + (c.to[1] - c.from[1]) * t + Math.sin(t * Math.PI) * 0.35 + 0.3;
        const z = c.from[2] + (c.to[2] - c.from[2]) * t;
        child.position.set(x, y, z);
      });
    }

    // Project 3D anchors to normalized [0,1]×[0,1] viewport space for crisp 1px leader lines
    const tmpVec = new THREE.Vector3();
    const projected: LeaderCalloutItem[] = [];
    for (const ent of spec.entities) {
      const pos = entityPositions.get(ent.id);
      if (!pos) continue;
      const roofOffset = ent.stage === 'midstream_core' ? 1.45 * coreHeightScale : 0.95;
      const worldAnchor = s2LocalToWorld(pos[0], pos[1] + roofOffset, pos[2]);
      tmpVec.set(worldAnchor[0], worldAnchor[1], worldAnchor[2]);
      tmpVec.project(camera);
      const u = (tmpVec.x + 1) * 0.5;
      const v = (1 - tmpVec.y) * 0.5;
      projected.push({
        id: ent.id,
        title: ent.ticker_or_code ? `${ent.name} (${ent.ticker_or_code})` : ent.name,
        subtitle: `${ent.country_or_region} · ${ent.role_summary}`,
        metricBadge: `${Math.round(ent.evidence_confidence.score * 100)}%`,
        anchorUv: [u, v],
        dockSide: ent.leader_line_dock_side,
        active: hoveredEntityId === ent.id,
        dimmed: hoveredEntityId !== null && hoveredEntityId !== ent.id,
        accentColor:
          ent.stage === 'midstream_core'
            ? palette.primary
            : ent.stage === 'downstream'
              ? palette.profit
              : palette.inkSecondary,
      });
    }

    const hash = projected
      .map((p) => `${p.id}:${p.anchorUv[0].toFixed(3)},${p.anchorUv[1].toFixed(3)}:${p.active}`)
      .join('|');
    if (hash !== lastProjectionHashRef.current) {
      lastProjectionHashRef.current = hash;
      onProjectedCallouts(projected);
    }
  });

  const coreEntFallback = useMemo(
    () => spec.entities.find((e) => e.stage === 'midstream_core') ?? spec.entities[0],
    [spec.entities],
  );
  const upEntFallback = useMemo(
    () => spec.entities.find((e) => e.stage === 'upstream') ?? coreEntFallback,
    [spec.entities, coreEntFallback],
  );
  const downEntFallback = useMemo(
    () => spec.entities.find((e) => e.stage === 'downstream') ?? coreEntFallback,
    [spec.entities, coreEntFallback],
  );

  return (
    <group rotation={[0, S2_ROOT_ROT_Y, 0]} position={[0, S2_ROOT_POS_Y, 0]}>
      {/* Three Isometric Value-Chain Terraces */}
      <DraftingMesh
        geometry={terraceGeo}
        position={[-5.4, 0.14, 0]}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.gridLine}
        onPointerOver={(e) => upEntFallback && handleEntityPointerOver(e, upEntFallback)}
        onPointerOut={handleEntityPointerOut}
        onClick={(e) => upEntFallback && handleEntityClick(e, upEntFallback)}
      />
      <DraftingMesh
        geometry={coreTerraceGeo}
        position={[0, 0.28, 0]}
        fillHex={palette.primarySoft}
        outlineHex={palette.primary}
        creaseHex={palette.primary}
        onPointerOver={(e) => coreEntFallback && handleEntityPointerOver(e, coreEntFallback)}
        onPointerOut={handleEntityPointerOut}
        onClick={(e) => coreEntFallback && handleEntityClick(e, coreEntFallback)}
      />
      <DraftingMesh
        geometry={terraceGeo}
        position={[5.4, 0.14, 0]}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.gridLine}
        onPointerOver={(e) => downEntFallback && handleEntityPointerOver(e, downEntFallback)}
        onPointerOut={handleEntityPointerOut}
        onClick={(e) => downEntFallback && handleEntityClick(e, downEntFallback)}
      />

      {/* Entity Architectural Modules */}
      {spec.entities.map((ent) => {
        const pos = entityPositions.get(ent.id);
        if (!pos) return null;
        const isHovered = hoveredEntityId === ent.id;

        if (ent.stage === 'midstream_core') {
          const hallH = 1.35 * coreHeightScale;
          return (
            <group
              key={ent.id}
              position={pos}
              onPointerOver={(e) => handleEntityPointerOver(e, ent)}
              onPointerOut={handleEntityPointerOut}
              onClick={(e) => handleEntityClick(e, ent)}
            >
              <DraftingMesh
                geometry={coreHallGeo}
                position={[0, hallH * 0.5, 0]}
                scale={[1, coreHeightScale, 1]}
                fillHex={isHovered ? palette.primary : palette.surfaceBg}
                outlineHex={isHovered ? palette.primary : palette.outlineInk}
                creaseHex={palette.primary}
                outlineThicknessPx={isHovered ? 2.0 : 1.5}
              />
              {[-0.52, 0, 0.52].map((rz, ri) => (
                <DraftingMesh
                  key={ri}
                  geometry={coreRoofBayGeo}
                  position={[0, hallH + 0.16, rz]}
                  fillHex={isHovered ? palette.warning : palette.primary}
                  outlineHex={palette.outlineInk}
                  creaseHex={palette.creaseInk}
                  outline={false}
                />
              ))}
            </group>
          );
        }

        if (ent.stage === 'upstream') {
          return (
            <group
              key={ent.id}
              position={pos}
              onPointerOver={(e) => handleEntityPointerOver(e, ent)}
              onPointerOut={handleEntityPointerOut}
              onClick={(e) => handleEntityClick(e, ent)}
            >
              <DraftingMesh
                geometry={supBuildingGeo}
                position={[0, 0.41, 0]}
                fillHex={isHovered ? palette.primarySoft : palette.subtleBg}
                outlineHex={isHovered ? palette.primary : palette.outlineInk}
                creaseHex={palette.creaseInk}
                outlineThicknessPx={isHovered ? 1.9 : 1.25}
              />
              <DraftingMesh
                geometry={supSiloGeo}
                position={[-0.42, 0.62, 0.25]}
                fillHex={isHovered ? palette.primarySoft : palette.surfaceBg}
                outlineHex={palette.outlineInk}
                creaseHex={palette.creaseInk}
                outline={false}
              />
            </group>
          );
        }

        return (
          <group
            key={ent.id}
            position={pos}
            onPointerOver={(e) => handleEntityPointerOver(e, ent)}
            onPointerOut={handleEntityPointerOut}
            onClick={(e) => handleEntityClick(e, ent)}
          >
            <DraftingMesh
              geometry={custTowerGeo}
              position={[0, 0.52, 0]}
              fillHex={isHovered ? palette.profitSoft : palette.surfaceBg}
              outlineHex={isHovered ? palette.profit : palette.outlineInk}
              creaseHex={palette.profit}
              outlineThicknessPx={isHovered ? 1.9 : 1.25}
            />
          </group>
        );
      })}

      {/* Supply & Offtake Conduit Beams */}
      {conduits.map(({ edge, from, to }) => {
        const start = new THREE.Vector3(from[0], from[1] + 0.36, from[2]);
        const end = new THREE.Vector3(to[0], to[1] + 0.36, to[2]);
        const mid = start.clone().lerp(end, 0.5);
        const dir = end.clone().sub(start);
        const len = dir.length();
        const quat = new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          dir.clone().normalize(),
        );
        const eul = new THREE.Euler().setFromQuaternion(quat);
        const isTier1 = edge.relation_strength === 'tier1';
        const isCustomer = edge.relation_type === 'customer_offtake';
        const linkedEnt =
          spec.entities.find(
            (x) => x.id === (isCustomer ? edge.to_entity_id : edge.from_entity_id),
          ) ?? coreEntFallback;

        return (
          <mesh
            key={edge.id}
            position={[mid.x, mid.y, mid.z]}
            rotation={[eul.x, eul.y, eul.z]}
            onPointerOver={(e) => linkedEnt && handleEntityPointerOver(e, linkedEnt)}
            onPointerOut={handleEntityPointerOut}
            onClick={(e) => linkedEnt && handleEntityClick(e, linkedEnt)}
          >
            <cylinderGeometry args={[isTier1 ? 0.052 : 0.032, isTier1 ? 0.052 : 0.032, len, 8]} />
            <meshBasicMaterial
              color={isCustomer ? palette.profit : palette.primary}
              transparent
              opacity={isTier1 ? 0.72 : 0.42}
            />
          </mesh>
        );
      })}

      {/* Animated Material & Capital Flow Pulse Beads */}
      <group ref={beadsGroupRef}>
        {conduits.map(({ edge }) => (
          <mesh key={edge.id} geometry={beadGeo}>
            <meshBasicMaterial
              color={
                edge.relation_type === 'customer_offtake'
                  ? palette.profit
                  : palette.primary
              }
            />
          </mesh>
        ))}
      </group>
    </group>
  );
};
