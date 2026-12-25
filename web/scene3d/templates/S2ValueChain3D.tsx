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
import { getSpatialDrilldownHint } from '../interactionContract.js';
import type { UiLang } from '../../i18n/uiStrings.js';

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
  readonly lang?: UiLang;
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
const S2_Y_AXIS = new THREE.Vector3(0, 1, 0);

export function s2LocalToWorld(
  lx: number,
  ly: number,
  lz: number,
): readonly [number, number, number] {
  const v = new THREE.Vector3(lx * BOARD_SCALE, ly * BOARD_SCALE, lz * BOARD_SCALE).applyAxisAngle(
    S2_Y_AXIS,
    BOARD_YAW_RAD,
  );
  return [
    Number((v.x + BOARD_ORIGIN[0]).toFixed(3)),
    Number((v.y + BOARD_ORIGIN[1]).toFixed(3)),
    Number((v.z + BOARD_ORIGIN[2]).toFixed(3)),
  ];
}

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
  lang = 'zh',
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
  const frameloop = useThree((s) => s.frameloop);
  const allowCarrierMotion = animateIdle && frameloop === 'always';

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

  // High-res 2048×1280 FT Blueprint Site-Plan Ground Deck Texture (dual-skin Studio/Codex + Pack stage_band_labels, MIN-7)
  const blueprintDeckTex = useMemo(
    () => createS2BlueprintDeckTexture(palette, spec.stage_band_labels, lang),
    [palette, spec.stage_band_labels, lang],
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

  // Freeze logistics carriers deterministically at phase=0 on demand frameloop (A-22 pixel determinism, MIN-1!)
  useEffect(() => {
    invalidate();
  }, [activeEntityId, palette, coreHeightScale, blueprintDeckTex, invalidate]);

  const boardGroupRef = useRef<THREE.Group | null>(null);
  const carriersGroupRef = useRef<THREE.Group | null>(null);
  const pulsePhaseRef = useRef<number>(0);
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

  useFrame((_, delta) => {
    if (allowCarrierMotion) {
      const clampedDt = Math.min(0.08, delta > 0 ? delta : 0.042);
      pulsePhaseRef.current = (pulsePhaseRef.current + clampedDt * 0.22 * coreHeightScale) % 1;
    } else {
      pulsePhaseRef.current = 0;
    }

    if (carriersGroupRef.current) {
      const children = carriersGroupRef.current.children;
      const tmpTangent = new THREE.Vector3();
      const xAxis = new THREE.Vector3(1, 0, 0);
      const tmpQuat = new THREE.Quaternion();

      totalCarrierSlots.forEach((slot, idx) => {
        const mesh = children[idx];
        if (!mesh) return;
        const basePhase = allowCarrierMotion ? pulsePhaseRef.current : 0;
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
        drilldownHint: getSpatialDrilldownHint('S2', lang),
        worldFocusPoint: computeSiteWorldFocus(site),
      });
    },
    [onHoverEntity, onHoverTelemetry, computeSiteWorldFocus, lang],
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

  // Resolve nearest site in board-local XZ for plinth/deck/conduit hits so S2 hover NEVER falls back to generic catch-all (MAJ-4)
  const resolveNearestSiteForWorldPoint = useCallback(
    (
      worldPt: THREE.Vector3,
      stageFilter?: 'upstream' | 'midstream_core' | 'downstream',
    ): PlacedArchitecturalSite | undefined => {
      const grp = boardGroupRef.current;
      const candidates = stageFilter
        ? board.sites.filter((s) => s.entity.stage === stageFilter)
        : board.sites;
      if (candidates.length === 0) return board.sites[0];
      if (!grp) return candidates[0];
      const lp = grp.worldToLocal(worldPt.clone());
      let best = candidates[0]!;
      let bestD2 = Infinity;
      for (const s of candidates) {
        const dx = lp.x - s.position[0];
        const dz = lp.z - s.position[2];
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = s;
        }
      }
      return best;
    },
    [board.sites],
  );

  const siteByIdMap = useMemo(() => {
    const m = new Map<string, PlacedArchitecturalSite>();
    for (const s of board.sites) m.set(s.entity.id, s);
    return m;
  }, [board.sites]);

  const makeZoneSurfaceHandlers = (
    stageFilter?: 'upstream' | 'midstream_core' | 'downstream',
  ) => ({
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      const site = resolveNearestSiteForWorldPoint(e.point, stageFilter);
      if (site) handleSitePointerOver(e, site);
    },
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      const site = resolveNearestSiteForWorldPoint(e.point, stageFilter);
      if (site) handleSitePointerOver(e, site);
    },
    onPointerOut: handleSitePointerOut,
    onClick: (e: ThreeEvent<MouseEvent>) => {
      const site = resolveNearestSiteForWorldPoint(e.point, stageFilter);
      if (site) handleSiteClick(e, site);
    },
  });

  const cutawayShadowHex = palette.id === 'codex' ? '#D4C9B4' : '#CBD5E1';
  const secondaryRoofHex = palette.id === 'codex' ? '#E2D9C5' : '#E2E8F0';

  return (
    <group
      ref={boardGroupRef}
      rotation={[0, BOARD_YAW_RAD, 0]}
      position={[BOARD_ORIGIN[0], BOARD_ORIGIN[1], BOARD_ORIGIN[2]]}
      scale={BOARD_SCALE}
      {...makeZoneSurfaceHandlers()}
    >
      {/* 0. High-Res FT Editorial Blueprint Site-Plan Ground Deck (y = 0.005) */}
      {blueprintDeckTex && (
        <mesh
          geometry={deckPlaneGeo}
          position={[0, 0.005, 0.14]}
          rotation={[-Math.PI / 2, 0, 0]}
          {...makeZoneSurfaceHandlers()}
        >
          <meshBasicMaterial map={blueprintDeckTex} transparent depthWrite={false} />
        </mesh>
      )}

      {/* 1. Three Stepped Architectural Zone Plinths (entity-aware hover/click, MAJ-4) */}
      {board.upstreamPlinthSecondaryGeo && (
        <DraftingMesh
          geometry={board.upstreamPlinthSecondaryGeo}
          fillHex={secondaryRoofHex}
          outlineHex={palette.outlineInk}
          creaseHex={palette.borderStrong}
          outlineThicknessPx={1.1}
          {...makeZoneSurfaceHandlers('upstream')}
        />
      )}
      {board.upstreamPlinthShellGeo && (
        <DraftingMesh
          geometry={board.upstreamPlinthShellGeo}
          fillHex={palette.surfaceBg}
          outlineHex={palette.outlineInk}
          creaseHex={palette.gridLine}
          outlineThicknessPx={1.2}
          {...makeZoneSurfaceHandlers('upstream')}
        />
      )}

      {board.corePlinthAccentGeo && (
        <DraftingMesh
          geometry={board.corePlinthAccentGeo}
          fillHex={palette.primarySoft}
          outlineHex={palette.primary}
          creaseHex={palette.primary}
          outlineThicknessPx={1.25}
          {...makeZoneSurfaceHandlers('midstream_core')}
        />
      )}
      {board.corePlinthShellGeo && (
        <DraftingMesh
          geometry={board.corePlinthShellGeo}
          fillHex={palette.surfaceBg}
          outlineHex={palette.primary}
          creaseHex={palette.primary}
          outlineThicknessPx={1.4}
          {...makeZoneSurfaceHandlers('midstream_core')}
        />
      )}

      {board.downstreamPlinthSecondaryGeo && (
        <DraftingMesh
          geometry={board.downstreamPlinthSecondaryGeo}
          fillHex={secondaryRoofHex}
          outlineHex={palette.outlineInk}
          creaseHex={palette.borderStrong}
          outlineThicknessPx={1.1}
          {...makeZoneSurfaceHandlers('downstream')}
        />
      )}
      {board.downstreamPlinthShellGeo && (
        <DraftingMesh
          geometry={board.downstreamPlinthShellGeo}
          fillHex={palette.surfaceBg}
          outlineHex={palette.outlineInk}
          creaseHex={palette.profit}
          outlineThicknessPx={1.2}
          {...makeZoneSurfaceHandlers('downstream')}
        />
      )}

      {/* Isometric Blueprint Datum Coordinate Grid & Survey Crosshairs on Plinth Decks (non-raycast so clicks/hovers hit entities!) */}
      <lineSegments geometry={board.blueprintGridLinesGeo} raycast={() => null}>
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
          {...makeZoneSurfaceHandlers('midstream_core')}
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
          {...makeZoneSurfaceHandlers()}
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
        const conduitSite =
          siteByIdMap.get(c.isCustomerOfftake ? c.edge.to_entity_id : c.edge.from_entity_id) ??
          siteByIdMap.get(c.edge.from_entity_id);

        return (
          <mesh
            key={c.edge.id}
            geometry={c.tubeGeo}
            userData={
              conduitSite
                ? { entityId: conduitSite.entity.id, drillTarget: 'S3' }
                : undefined
            }
            onPointerOver={(e) => {
              if (conduitSite) handleSitePointerOver(e, conduitSite);
            }}
            onPointerOut={handleSitePointerOut}
            onClick={(e) => {
              if (conduitSite) handleSiteClick(e, conduitSite);
            }}
          >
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
          const carrierSite =
            siteByIdMap.get(
              slot.conduit.isCustomerOfftake
                ? slot.conduit.edge.to_entity_id
                : slot.conduit.edge.from_entity_id,
            ) ?? siteByIdMap.get(slot.conduit.edge.from_entity_id);
          return (
            <mesh
              key={slot.key}
              geometry={carrierBodyGeo}
              scale={isConnected ? 1.25 : 1.0}
              onPointerOver={(e) => {
                if (carrierSite) handleSitePointerOver(e, carrierSite);
              }}
              onPointerOut={handleSitePointerOut}
              onClick={(e) => {
                if (carrierSite) handleSiteClick(e, carrierSite);
              }}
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
  const partEvents = {
    onPointerOver: (e: ThreeEvent<PointerEvent>) => onPointerOver(e, site),
    onPointerOut,
    onClick: (e: ThreeEvent<MouseEvent>) => onClick(e, site),
  };

  return (
    <group
      position={[position[0], position[1], position[2]]}
      scale={[scale, yScale, scale]}
      userData={{ entityId: entity.id, drillTarget: 'S3', stage: entity.stage }}
    >
      <mesh
        geometry={hitUnitBoxGeo}
        position={[0, hh * 0.5, 0]}
        scale={[hw, hh, hd]}
        userData={{ entityId: entity.id, drillTarget: 'S3', stage: entity.stage }}
        {...partEvents}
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
          {...partEvents}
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
          {...partEvents}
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
          {...partEvents}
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
          {...partEvents}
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
          {...partEvents}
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
          {...partEvents}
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
          {...partEvents}
        />
      )}
    </group>
  );
};
