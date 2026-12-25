import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { z } from 'zod';
import { S2ValueChainSceneSchema } from '../../../src/schema/scene.js';
import { ThemePalette } from '../../lib/colorTokens.js';
import { DraftingMesh } from '../materials/DraftingMesh.js';
import { LeaderCalloutItem } from '../../components/common/LeaderLineOverlay.js';
import {
  PlacedArchitecturalSite,
  compileS2ArchitecturalBoard,
} from './s2/conduitRouter.js';
import { createS2BlueprintDeckTexture } from './s2/blueprintDeckTexture.js';

type S2SceneSpec = z.infer<typeof S2ValueChainSceneSchema>;

export interface S2HoverTelemetryPayload {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly metricText: string;
  readonly badgeText?: string;
  readonly targetLayer: 'S3';
  readonly drilldownHint: string;
  readonly worldFocusPoint: readonly [number, number, number];
}

export interface S2DrilldownPayload {
  readonly sourceLayer: 'S2';
  readonly targetLayer: 'S3';
  readonly worldFocusPoint?: readonly [number, number, number];
  readonly entityId?: string;
}

export interface S2ValueChain3DProps {
  readonly spec: S2SceneSpec;
  readonly bindings?: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
  readonly hoveredEntityId: string | null;
  readonly onHoverEntity: (id: string | null) => void;
  readonly onProjectedCallouts: (items: readonly LeaderCalloutItem[]) => void;
  readonly animateIdle: boolean;
  readonly onSelectEntity?: (id: string) => void;
  readonly onHoverTelemetry?: (telemetry: S2HoverTelemetryPayload | null) => void;
  readonly onDrilldown?: (request: S2DrilldownPayload) => void;
  readonly shouldSuppressClick?: () => boolean;
}

const BOARD_YAW_RAD = -0.34;
const BOARD_SCALE = 1.02;
const BOARD_ORIGIN: readonly [number, number, number] = [0, -0.78, 0.24];

/**
 * FT Visual Journalism-grade Isometric Supply-Chain & Architectural Cutaway System (`ft_isometric_supply_chain_3d`, B-02, B-01):
 * - ZERO toy primitive blocks: compiles every supply-chain entity into a multi-part isometric architectural
 *   cutaway complex via `archetypeTaxonomy` + `industrialComplexes`;
 * - Combines a 2048×1280 high-resolution FT Blueprint Site-Plan Ground Deck (`y=0`, engraved zone cartouches,
 *   survey coordinate grid, directional viaduct chevrons, dual-skin `studio`/`codex` rendering) with three
 *   stepped 3D architectural plinths, steel pipe-rack viaducts, and `relation_strength × evidence_confidence` conduits;
 * - Projects exact dock-tailored 3D architectural anchor points into zero-crossing 4-side edge-docked 1px leader lines.
 */
export const S2ValueChain3D: React.FC<S2ValueChain3DProps> = ({
  spec,
  bindings = {},
  palette,
  hoveredEntityId,
  onHoverEntity,
  onProjectedCallouts,
  animateIdle,
  onSelectEntity,
  onHoverTelemetry,
  onDrilldown,
  shouldSuppressClick,
}) => {
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);

  const [pinnedEntityId, setPinnedEntityId] = useState<string | null>(null);
  const activeEntityId = hoveredEntityId ?? pinnedEntityId;

  useEffect(() => {
    setPinnedEntityId(null);
  }, [spec]);

  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined') {
        document.body.style.cursor = 'auto';
      }
    };
  }, []);

  // Derive live core vertical-integration elevation & pulse tempo from sandbox bindings
  const coreHeightScale = useMemo(() => {
    const outBenchmark = spec.margin_capture_comparison.outsourced_unit_cost.value ?? 1;
    const integratedVal = bindings['integrated_unit_cost'];
    const marginPct = bindings['goods_gross_margin_pct'];

    if (typeof integratedVal === 'number' && Number.isFinite(integratedVal) && outBenchmark > 1e-6) {
      const ratio = Math.min(1.15, Math.max(0.05, integratedVal / outBenchmark));
      return Math.min(1.22, Math.max(0.88, 1.15 - ratio * 0.28));
    }
    if (typeof marginPct === 'number' && Number.isFinite(marginPct)) {
      const normPct = marginPct > 1 ? marginPct / 100 : marginPct;
      return Math.min(1.22, Math.max(0.88, 0.78 + normPct * 0.9));
    }
    const vals = Object.values(bindings).filter((v) => Number.isFinite(v) && v > 0);
    if (vals.length === 0) return 1.0;
    const primary = vals[0]!;
    if (primary > 15 && primary <= 100) {
      return Math.min(1.22, Math.max(0.88, 0.72 + (primary / 100) * 0.95));
    }
    return Math.min(1.22, Math.max(0.88, 1.16 - Math.min(0.3, primary * 0.05)));
  }, [bindings, spec.margin_capture_comparison.outsourced_unit_cost.value]);

  const board = useMemo(() => compileS2ArchitecturalBoard(spec), [spec]);

  useEffect(() => {
    return () => {
      board.dispose();
    };
  }, [board]);

  // High-res 2048×1280 FT Blueprint Site-Plan Ground Deck Texture (dual-skin Studio/Codex)
  const blueprintDeckTex = useMemo(
    () => createS2BlueprintDeckTexture(palette),
    [palette],
  );

  useEffect(() => {
    return () => {
      blueprintDeckTex?.dispose();
    };
  }, [blueprintDeckTex]);

  const deckPlaneGeo = useMemo(() => new THREE.PlaneGeometry(13.8, 9.1), []);
  const carrierBodyGeo = useMemo(() => new THREE.BoxGeometry(0.17, 0.07, 0.09), []);
  const hitUnitBoxGeo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);

  useEffect(() => {
    return () => {
      deckPlaneGeo.dispose();
      carrierBodyGeo.dispose();
      hitUnitBoxGeo.dispose();
    };
  }, [deckPlaneGeo, carrierBodyGeo, hitUnitBoxGeo]);

  // Gentle 22fps demand-invalidation pulse driver when animateIdle is active (keeps frameloop="demand" invariant!)
  useEffect(() => {
    if (!animateIdle) return undefined;
    const timer = window.setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        invalidate();
      }
    }, 45);
    return () => window.clearInterval(timer);
  }, [animateIdle, invalidate]);

  useEffect(() => {
    invalidate();
  }, [activeEntityId, palette, coreHeightScale, blueprintDeckTex, invalidate]);

  const boardGroupRef = useRef<THREE.Group | null>(null);
  const carriersGroupRef = useRef<THREE.Group | null>(null);
  const pulsePhaseRef = useRef<number>(0.24);
  const lastProjectionHashRef = useRef<string>('');

  const connectedEdgeIds = useMemo(() => {
    if (!activeEntityId) return null;
    const set = new Set<string>();
    for (const c of board.conduits) {
      if (
        c.edge.from_entity_id === activeEntityId ||
        c.edge.to_entity_id === activeEntityId
      ) {
        set.add(c.edge.id);
      }
    }
    return set;
  }, [activeEntityId, board.conduits]);

  const totalCarrierSlots = useMemo(
    () =>
      board.conduits.flatMap((c, cIdx) =>
        Array.from({ length: c.carrierCount }, (_, k) => ({
          key: `${c.edge.id}_carrier_${k}`,
          conduitIndex: cIdx,
          slotOffset: k / c.carrierCount,
          conduit: c,
        })),
      ),
    [board.conduits],
  );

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
    if (animateIdle) {
      const clampedDt = Math.min(0.08, delta > 0 ? delta : 0.042);
      pulsePhaseRef.current = (pulsePhaseRef.current + clampedDt * 0.22 * coreHeightScale) % 1;
    }

    if (carriersGroupRef.current) {
      const children = carriersGroupRef.current.children;
      const tmpTangent = new THREE.Vector3();
      const xAxis = new THREE.Vector3(1, 0, 0);
      const tmpQuat = new THREE.Quaternion();

      totalCarrierSlots.forEach((slot, idx) => {
        const mesh = children[idx];
        if (!mesh) return;
        const basePhase = animateIdle ? pulsePhaseRef.current : 0.26;
        const t = (basePhase + slot.slotOffset + slot.conduitIndex * 0.137) % 1;
        const pt = slot.conduit.curve.getPointAt(t);
        slot.conduit.curve.getTangentAt(t, tmpTangent);
        if (tmpTangent.lengthSq() > 1e-6) {
          tmpTangent.normalize();
          tmpQuat.setFromUnitVectors(xAxis, tmpTangent);
          mesh.quaternion.copy(tmpQuat);
        }
        mesh.position.set(pt.x, pt.y + 0.025, pt.z);
      });
    }

    const grp = boardGroupRef.current;
    if (!grp) return;
    grp.updateMatrixWorld(false);

    const tmpVec = new THREE.Vector3();
    const projected: LeaderCalloutItem[] = [];

    for (const site of board.sites) {
      const ent = site.entity;
      const isCore = ent.stage === 'midstream_core';
      const yScale = isCore ? site.scale * coreHeightScale : site.scale;

      tmpVec.set(
        site.position[0] + site.calloutAnchorLocal[0] * site.scale,
        site.position[1] + site.calloutAnchorLocal[1] * yScale,
        site.position[2] + site.calloutAnchorLocal[2] * site.scale,
      );
      tmpVec.applyMatrix4(grp.matrixWorld);
      tmpVec.project(camera);

      const u = (tmpVec.x + 1) * 0.5;
      const v = (1 - tmpVec.y) * 0.5;
      const isHighlighted = activeEntityId === ent.id;
      const isRelated =
        activeEntityId !== null &&
        !isHighlighted &&
        board.conduits.some(
          (c) =>
            (c.edge.from_entity_id === activeEntityId && c.edge.to_entity_id === ent.id) ||
            (c.edge.to_entity_id === activeEntityId && c.edge.from_entity_id === ent.id),
        );

      projected.push({
        id: ent.id,
        title: ent.ticker_or_code ? `${ent.name} (${ent.ticker_or_code})` : ent.name,
        subtitle: `${ent.country_or_region} · ${ent.role_summary}`,
        metricBadge: `${Math.round(ent.evidence_confidence.score * 100)}%`,
        anchorUv: [u, v],
        dockSide: ent.leader_line_dock_side,
        active: isHighlighted,
        dimmed: activeEntityId !== null && !isHighlighted && !isRelated,
        accentColor:
          ent.stage === 'midstream_core'
            ? palette.primary
            : ent.stage === 'downstream'
              ? palette.profit
              : palette.inkSecondary,
      });
    }

    const hash = projected
      .map(
        (p) =>
          `${p.id}:${p.anchorUv[0].toFixed(3)},${p.anchorUv[1].toFixed(3)}:${p.active}:${p.dimmed}`,
      )
      .join('|');
    if (hash !== lastProjectionHashRef.current) {
      lastProjectionHashRef.current = hash;
      onProjectedCallouts(projected);
    }
  });

  const computeSiteWorldFocus = useCallback(
    (site: PlacedArchitecturalSite): readonly [number, number, number] => {
      const v = new THREE.Vector3(
        site.position[0] * BOARD_SCALE,
        (site.position[1] + 0.55) * BOARD_SCALE,
        site.position[2] * BOARD_SCALE,
      );
      v.applyAxisAngle(new THREE.Vector3(0, 1, 0), BOARD_YAW_RAD);
      v.add(new THREE.Vector3(BOARD_ORIGIN[0], BOARD_ORIGIN[1], BOARD_ORIGIN[2]));
      return [Number(v.x.toFixed(3)), Number(v.y.toFixed(3)), Number(v.z.toFixed(3))];
    },
    [],
  );

  const handleSitePointerOver = useCallback(
    (e: ThreeEvent<PointerEvent>, site: PlacedArchitecturalSite) => {
      e.stopPropagation();
      if (typeof document !== 'undefined') {
        document.body.style.cursor = 'pointer';
      }
      const ent = site.entity;
      onHoverEntity(ent.id);
      onHoverTelemetry?.({
        id: ent.id,
        title: ent.ticker_or_code ? `${ent.name} (${ent.ticker_or_code})` : ent.name,
        subtitle: `${ent.country_or_region} · ${ent.role_summary}`,
        metricText: ent.contract_or_share_detail,
        badgeText: `${ent.evidence_confidence.level.toUpperCase()} ${Math.round(
          ent.evidence_confidence.score * 100,
        )}%`,
        targetLayer: 'S3',
        drilldownHint: '点击钻取 → 03 同业对比',
        worldFocusPoint: computeSiteWorldFocus(site),
      });
    },
    [onHoverEntity, onHoverTelemetry, computeSiteWorldFocus],
  );

  const handleSitePointerOut = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      if (typeof document !== 'undefined') {
        document.body.style.cursor = 'auto';
      }
      onHoverEntity(null);
      onHoverTelemetry?.(null);
    },
    [onHoverEntity, onHoverTelemetry],
  );

  const handleSiteClick = useCallback(
    (e: ThreeEvent<MouseEvent>, site: PlacedArchitecturalSite) => {
      if (shouldSuppressClick?.()) return;
      if (onDrilldown) {
        e.stopPropagation();
        onDrilldown({
          sourceLayer: 'S2',
          targetLayer: 'S3',
          worldFocusPoint: computeSiteWorldFocus(site),
          entityId: site.entity.id,
        });
        return;
      }
      setPinnedEntityId((prev) => (prev === site.entity.id ? null : site.entity.id));
      onSelectEntity?.(site.entity.id);
    },
    [shouldSuppressClick, onDrilldown, computeSiteWorldFocus, onSelectEntity],
  );

  const cutawayShadowHex = palette.id === 'codex' ? '#D4C9B4' : '#CBD5E1';
  const secondaryRoofHex = palette.id === 'codex' ? '#E2D9C5' : '#E2E8F0';

  return (
    <group
      ref={boardGroupRef}
      rotation={[0, BOARD_YAW_RAD, 0]}
      position={[BOARD_ORIGIN[0], BOARD_ORIGIN[1], BOARD_ORIGIN[2]]}
      scale={BOARD_SCALE}
    >
      {/* 0. High-Res FT Editorial Blueprint Site-Plan Ground Deck (y = 0.005) */}
      {blueprintDeckTex && (
        <mesh
          geometry={deckPlaneGeo}
          position={[0, 0.005, 0.14]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <meshBasicMaterial map={blueprintDeckTex} transparent depthWrite={false} />
        </mesh>
      )}

      {/* 1. Three Stepped Architectural Zone Plinths */}
      {board.upstreamPlinthSecondaryGeo && (
        <DraftingMesh
          geometry={board.upstreamPlinthSecondaryGeo}
          fillHex={secondaryRoofHex}
          outlineHex={palette.outlineInk}
          creaseHex={palette.borderStrong}
          outlineThicknessPx={1.1}
        />
      )}
      {board.upstreamPlinthShellGeo && (
        <DraftingMesh
          geometry={board.upstreamPlinthShellGeo}
          fillHex={palette.surfaceBg}
          outlineHex={palette.outlineInk}
          creaseHex={palette.gridLine}
          outlineThicknessPx={1.2}
        />
      )}

      {board.corePlinthAccentGeo && (
        <DraftingMesh
          geometry={board.corePlinthAccentGeo}
          fillHex={palette.primarySoft}
          outlineHex={palette.primary}
          creaseHex={palette.primary}
          outlineThicknessPx={1.25}
        />
      )}
      {board.corePlinthShellGeo && (
        <DraftingMesh
          geometry={board.corePlinthShellGeo}
          fillHex={palette.surfaceBg}
          outlineHex={palette.primary}
          creaseHex={palette.primary}
          outlineThicknessPx={1.4}
        />
      )}

      {board.downstreamPlinthSecondaryGeo && (
        <DraftingMesh
          geometry={board.downstreamPlinthSecondaryGeo}
          fillHex={secondaryRoofHex}
          outlineHex={palette.outlineInk}
          creaseHex={palette.borderStrong}
          outlineThicknessPx={1.1}
        />
      )}
      {board.downstreamPlinthShellGeo && (
        <DraftingMesh
          geometry={board.downstreamPlinthShellGeo}
          fillHex={palette.surfaceBg}
          outlineHex={palette.outlineInk}
          creaseHex={palette.profit}
          outlineThicknessPx={1.2}
        />
      )}

      {/* Isometric Blueprint Datum Coordinate Grid & Survey Crosshairs on Plinth Decks */}
      <lineSegments geometry={board.blueprintGridLinesGeo}>
        <lineBasicMaterial
          color={palette.borderStrong}
          transparent
          opacity={palette.id === 'codex' ? 0.52 : 0.46}
        />
      </lineSegments>

      {/* Inter-Zone Pipe-Rack Viaduct Trestles & Automated Core Conveyor Skybridge */}
      {board.skybridgeDeckGeo && (
        <DraftingMesh
          geometry={board.skybridgeDeckGeo}
          fillHex={palette.primarySoft}
          outlineHex={palette.primary}
          creaseHex={palette.primary}
          outlineThicknessPx={1.1}
        />
      )}
      {board.trestleAndSkybridgeTrussGeo && (
        <DraftingMesh
          geometry={board.trestleAndSkybridgeTrussGeo}
          fillHex={palette.creaseInk}
          outlineHex={palette.outlineInk}
          creaseHex={palette.creaseInk}
          outline={false}
          creaseAngleDeg={22}
        />
      )}

      {/* 2. Multi-Part Architectural Cutaway Complexes */}
      {board.sites.map((site) => (
        <ArchitecturalSiteComplexView
          key={site.entity.id}
          site={site}
          palette={palette}
          secondaryRoofHex={secondaryRoofHex}
          cutawayShadowHex={cutawayShadowHex}
          coreHeightScale={coreHeightScale}
          isActive={activeEntityId === site.entity.id}
          isDimmed={
            activeEntityId !== null &&
            activeEntityId !== site.entity.id &&
            !board.conduits.some(
              (c) =>
                (c.edge.from_entity_id === activeEntityId &&
                  c.edge.to_entity_id === site.entity.id) ||
                (c.edge.to_entity_id === activeEntityId &&
                  c.edge.from_entity_id === site.entity.id),
            )
          }
          hitUnitBoxGeo={hitUnitBoxGeo}
          onPointerOver={handleSitePointerOver}
          onPointerOut={handleSitePointerOut}
          onClick={handleSiteClick}
        />
      ))}

      {/* 3. Orthogonal-Isometric Supply & Offtake Conduit Arteries (`relation_strength × evidence_confidence`) */}
      {board.conduits.map((c) => {
        const isConnected = connectedEdgeIds ? connectedEdgeIds.has(c.edge.id) : false;
        const isDimmed = connectedEdgeIds !== null && !isConnected;
        const baseColor = c.isCustomerOfftake ? palette.profit : palette.primary;
        const opacity = isDimmed
          ? 0.16
          : isConnected
            ? 0.96
            : c.isTier1
              ? 0.8
              : 0.65;

        return (
          <mesh key={c.edge.id} geometry={c.tubeGeo}>
            <meshBasicMaterial color={baseColor} transparent opacity={opacity} />
          </mesh>
        );
      })}

      {/* 4. Tangentially-Oriented Directional Logistics & Capital Flow Carriers */}
      <group ref={carriersGroupRef}>
        {totalCarrierSlots.map((slot) => {
          const isConnected = connectedEdgeIds
            ? connectedEdgeIds.has(slot.conduit.edge.id)
            : false;
          const isDimmed = connectedEdgeIds !== null && !isConnected;
          const color = slot.conduit.isCustomerOfftake ? palette.profit : palette.primary;
          return (
            <mesh
              key={slot.key}
              geometry={carrierBodyGeo}
              scale={isConnected ? 1.25 : 1.0}
            >
              <meshBasicMaterial
                color={color}
                transparent={isDimmed}
                opacity={isDimmed ? 0.18 : 1.0}
              />
            </mesh>
          );
        })}
      </group>
    </group>
  );
};

interface ArchitecturalSiteComplexViewProps {
  readonly site: PlacedArchitecturalSite;
  readonly palette: ThemePalette;
  readonly secondaryRoofHex: string;
  readonly cutawayShadowHex: string;
  readonly coreHeightScale: number;
  readonly isActive: boolean;
  readonly isDimmed: boolean;
  readonly hitUnitBoxGeo: THREE.BufferGeometry;
  readonly onPointerOver: (e: ThreeEvent<PointerEvent>, site: PlacedArchitecturalSite) => void;
  readonly onPointerOut: (e: ThreeEvent<PointerEvent>) => void;
  readonly onClick: (e: ThreeEvent<MouseEvent>, site: PlacedArchitecturalSite) => void;
}

const ArchitecturalSiteComplexView: React.FC<ArchitecturalSiteComplexViewProps> = ({
  site,
  palette,
  secondaryRoofHex,
  cutawayShadowHex,
  coreHeightScale,
  isActive,
  isDimmed,
  hitUnitBoxGeo,
  onPointerOver,
  onPointerOut,
  onClick,
}) => {
  const { entity, complex, position, scale } = site;
  const isCore = entity.stage === 'midstream_core';
  const isDownstream = entity.stage === 'downstream';

  const yScale = isCore ? scale * coreHeightScale : scale;
  const stageAccent = isDownstream ? palette.profit : palette.primary;
  const stageAccentSoft = isDownstream ? palette.profitSoft : palette.primarySoft;
  const outlineColor = isActive
    ? stageAccent
    : isCore
      ? palette.primary
      : palette.outlineInk;
  const outlineWidth = isActive ? 1.85 : isCore ? 1.35 : 1.18;
  const partOpacity = isDimmed ? 0.42 : 1.0;
  const shellFill = isActive ? stageAccentSoft : palette.surfaceBg;

  const [hw, hh, hd] = complex.hitBoxSize;

  return (
    <group
      position={[position[0], position[1], position[2]]}
      scale={[scale, yScale, scale]}
    >
      <mesh
        geometry={hitUnitBoxGeo}
        position={[0, hh * 0.5, 0]}
        scale={[hw, hh, hd]}
        onPointerOver={(e) => onPointerOver(e, site)}
        onPointerOut={onPointerOut}
        onClick={(e) => onClick(e, site)}
      >
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {complex.shellGeo && (
        <DraftingMesh
          geometry={complex.shellGeo}
          fillHex={shellFill}
          outlineHex={outlineColor}
          creaseHex={isCore ? palette.primary : palette.creaseInk}
          outlineThicknessPx={outlineWidth}
          opacity={partOpacity}
        />
      )}

      {complex.secondaryGeo && (
        <DraftingMesh
          geometry={complex.secondaryGeo}
          fillHex={secondaryRoofHex}
          outlineHex={outlineColor}
          creaseHex={palette.creaseInk}
          outlineThicknessPx={outlineWidth * 0.9}
          opacity={partOpacity}
        />
      )}

      {complex.cutawayGeo && (
        <DraftingMesh
          geometry={complex.cutawayGeo}
          fillHex={cutawayShadowHex}
          outlineHex={outlineColor}
          creaseHex={palette.creaseInk}
          outline={false}
          opacity={partOpacity}
        />
      )}

      {complex.accentGeo && (
        <DraftingMesh
          geometry={complex.accentGeo}
          fillHex={stageAccent}
          outlineHex={outlineColor}
          creaseHex={palette.outlineInk}
          outline={false}
          opacity={partOpacity}
        />
      )}

      {complex.accentSoftGeo && (
        <DraftingMesh
          geometry={complex.accentSoftGeo}
          fillHex={stageAccentSoft}
          outlineHex={outlineColor}
          creaseHex={stageAccent}
          outline={false}
          opacity={partOpacity}
        />
      )}

      {complex.warmAccentGeo && (
        <DraftingMesh
          geometry={complex.warmAccentGeo}
          fillHex={palette.warning}
          outlineHex={outlineColor}
          creaseHex={palette.outlineInk}
          outline={false}
          opacity={partOpacity}
        />
      )}

      {complex.fineTrussGeo && (
        <DraftingMesh
          geometry={complex.fineTrussGeo}
          fillHex={palette.creaseInk}
          outlineHex={outlineColor}
          creaseHex={isActive ? stageAccent : palette.outlineInk}
          outline={false}
          creaseAngleDeg={20}
          opacity={partOpacity}
        />
      )}
    </group>
  );
};
