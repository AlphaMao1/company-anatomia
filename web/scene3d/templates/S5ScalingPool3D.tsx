import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { z } from 'zod';
import { S5ScalingSceneSchema } from '../../../src/schema/scene.js';
import {
  getS5HotspotLocalAnchor,
  S5_ROOT_OFFSET_Y,
  S5_ROOT_ROTATION_Y,
  s5LocalToWorld,
} from '../../../src/stage2/s5Anchors.js';
import { ThemePalette } from '../../lib/colorTokens.js';
import { DraftingMesh } from '../materials/DraftingMesh.js';
import {
  resolveNearestS5Hotspot,
  SPATIAL_DRILLDOWN_HINT_BY_LAYER,
  StageHoverTelemetry,
} from '../interactionContract.js';

type S5SceneSpec = z.infer<typeof S5ScalingSceneSchema>;

export interface ProjectedDrilldownHotspot {
  readonly hotspotId: string;
  readonly label: string;
  readonly targetCapsuleId: string;
  readonly uv: readonly [number, number];
}

export interface S5ScalingPool3DProps {
  readonly spec: S5SceneSpec;
  readonly bindings: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
  readonly animateIdle: boolean;
  readonly hoveredHotspotId: string | null;
  readonly onHoverHotspot: (id: string | null) => void;
  readonly onTriggerDrilldown: (capsuleId: string) => void;
  readonly onProjectedHotspots: (hotspots: readonly ProjectedDrilldownHotspot[]) => void;
  readonly onHoverTelemetry?: (telemetry: StageHoverTelemetry | null) => void;
  readonly shouldSuppressClick?: () => boolean;
}

/**
 * Bartosz Ciechanowski-grade Mechanical Turnaround Loop & Multi-Asset `vintage()` Cohort Pools (B-01):
 * - `fleet_turnaround_and_vintage_pool_3d`: Closed orbital booster turnaround track + 3-asset `vintage()`
 *   depreciation cohort reservoirs (Satellites / AI GPU / Space Facilities);
 * - `city_tier_expansion_grid_3d`: Lagged payback store-opening flywheel gear + 6-Factory / 31+9 Cold-Chain
 *   `vintage()` cohort reservoirs;
 * - Clicking ANY 3D assembly (turnaround loop, rotating tokens, vintage cohort pools, or hotspot beacons)
 *   triggers the exact 450ms Blueprint Morph (`triggerBlueprintMorphToS6`) for the matching S6 capsule!
 */
export const S5ScalingPool3D: React.FC<S5ScalingPool3DProps> = ({
  spec,
  bindings,
  palette,
  animateIdle,
  hoveredHotspotId,
  onHoverHotspot,
  onTriggerDrilldown,
  onProjectedHotspots,
  onHoverTelemetry,
  shouldSuppressClick,
}) => {
  const camera = useThree((s) => s.camera);
  const wheelRef = useRef<THREE.Group | null>(null);
  const lastHashRef = useRef<string>('');

  const isAerospace = spec.template_id === 'fleet_turnaround_and_vintage_pool_3d';

  const cadenceSpeed = useMemo(() => {
    if (isAerospace) {
      const launches = bindings.annual_total_launches ?? 185;
      return Math.max(0.15, Math.min(1.8, launches / 180));
    }
    const mult = bindings.flywheel_open_mult ?? 1.0;
    return Math.max(0.12, Math.min(1.6, mult * 0.65));
  }, [isAerospace, bindings]);

  // Deterministic 3D anchor coordinates keyed strictly by `hs.anchor_part_id` (shared with blueprintMorph, B1!)
  const hotspotAnchors3D = useMemo(() => {
    const map = new Map<string, [number, number, number]>();
    const count = spec.drilldown_hotspots.length;
    spec.drilldown_hotspots.forEach((hs, idx) => {
      const anchor = getS5HotspotLocalAnchor(hs.anchor_part_id, idx, count);
      map.set(hs.hotspot_id, [anchor[0], anchor[1], anchor[2]]);
    });
    return map;
  }, [spec.drilldown_hotspots]);

  useFrame((_, delta) => {
    if (animateIdle && !hoveredHotspotId && wheelRef.current) {
      wheelRef.current.rotation.y += delta * cadenceSpeed;
    }

    const tmp = new THREE.Vector3();
    const out: ProjectedDrilldownHotspot[] = [];
    for (const hs of spec.drilldown_hotspots) {
      const p3 = hotspotAnchors3D.get(hs.hotspot_id);
      if (!p3) continue;
      const worldP = s5LocalToWorld(p3);
      tmp.set(worldP[0], worldP[1], worldP[2]);
      tmp.project(camera);
      out.push({
        hotspotId: hs.hotspot_id,
        label: hs.label,
        targetCapsuleId: hs.target_s6_capsule_id,
        uv: [(tmp.x + 1) * 0.5, (1 - tmp.y) * 0.5],
      });
    }

    const hash = out
      .map((o) => `${o.hotspotId}:${o.uv[0].toFixed(3)},${o.uv[1].toFixed(3)}`)
      .join('|');
    if (hash !== lastHashRef.current) {
      lastHashRef.current = hash;
      onProjectedHotspots(out);
    }
  });

  const basePlateGeo = useMemo(() => new THREE.BoxGeometry(12.6, 0.3, 7.6), []);
  const ringTrackGeo = useMemo(() => new THREE.TorusGeometry(2.35, 0.12, 12, 48), []);
  const tokenCylGeo = useMemo(() => new THREE.CylinderGeometry(0.18, 0.22, 1.05, 16), []);
  const poolBasinGeo = useMemo(() => new THREE.BoxGeometry(2.1, 0.22, 2.1), []);
  const cohortSlabGeo = useMemo(() => new THREE.BoxGeometry(1.75, 1.0, 1.75), []);
  const beaconGeo = useMemo(() => new THREE.OctahedronGeometry(0.24, 0), []);

  useEffect(() => {
    return () => {
      basePlateGeo.dispose();
      ringTrackGeo.dispose();
      tokenCylGeo.dispose();
      poolBasinGeo.dispose();
      cohortSlabGeo.dispose();
      beaconGeo.dispose();
    };
  }, [basePlateGeo, ringTrackGeo, tokenCylGeo, poolBasinGeo, cohortSlabGeo, beaconGeo]);

  // Compute live vintage() D&A pool heights & metric descriptions
  const pools = useMemo(() => {
    if (isAerospace) {
      const satDa = bindings.satellite_vintage_da_b ?? 3.8;
      const gpuDa = bindings.gpu_vintage_da_b ?? 8.2;
      const facDa = bindings.space_facilities_vintage_da_b ?? 1.6;
      return [
        {
          id: 'sat',
          title: '在轨卫星群 vintage() 折旧池',
          metricText: `年度折旧 $${satDa.toFixed(2)}B/年`,
          x: 1.4,
          z: -1.4,
          h: Math.min(4.2, Math.max(0.35, satDa * 0.26)),
          color: palette.primary,
        },
        {
          id: 'gpu',
          title: 'Colossus AI 算力集群 vintage() 折旧池',
          metricText: `年度折旧 $${gpuDa.toFixed(2)}B/年`,
          x: 4.1,
          z: 0.7,
          h: Math.min(4.6, Math.max(0.4, gpuDa * 0.18)),
          color: palette.warning,
        },
        {
          id: 'fac',
          title: '发射工位与工厂基础设施折旧池',
          metricText: `年度折旧 $${facDa.toFixed(2)}B/年`,
          x: 1.5,
          z: 1.9,
          h: Math.min(3.4, Math.max(0.3, facDa * 0.45)),
          color: palette.profit,
        },
      ];
    }
    const facYi = bindings.factory_vintage_da_yi ?? 4.6;
    const coldYi = bindings.cold_chain_vintage_da_yi ?? 2.1;
    return [
      {
        id: 'daka_factories',
        title: '大咖国际六大基地 vintage() 折旧池',
        metricText: `年度折旧 ${facYi.toFixed(2)} 亿元/年`,
        x: 1.8,
        z: -1.1,
        h: Math.min(4.0, Math.max(0.45, facYi * 0.34)),
        color: palette.primary,
      },
      {
        id: 'shangdao_coldchain',
        title: '上岛 31+9 国冷链仓网 vintage() 折旧池',
        metricText: `年度折旧 ${coldYi.toFixed(2)} 亿元/年`,
        x: 4.1,
        z: 1.0,
        h: Math.min(3.6, Math.max(0.35, coldYi * 0.45)),
        color: palette.profit,
      },
    ];
  }, [isAerospace, bindings, palette]);

  const tokenCount = useMemo(() => {
    if (isAerospace) {
      return Math.max(3, Math.min(16, Math.round((bindings.active_fleet_boosters ?? 22) / 2.5)));
    }
    return Math.max(4, Math.min(16, Math.round((bindings.global_active_stores ?? 64000) / 6500)));
  }, [isAerospace, bindings]);

  const flywheelMetricText = useMemo(() => {
    if (isAerospace) {
      const fleet = Math.round(bindings.active_fleet_boosters ?? 22);
      const launches = Math.round(bindings.annual_total_launches ?? 185);
      return `活跃助推器 ${fleet} 枚 · 年周转 ${launches} 发/年`;
    }
    const stores = Math.round(bindings.global_active_stores ?? 64000);
    const mult = (bindings.flywheel_open_mult ?? 1.0).toFixed(2);
    return `全球在营 ${stores.toLocaleString()} 家 · 滞后飞轮倍率 ${mult}x`;
  }, [isAerospace, bindings]);

  const emitHotspotTelemetry = useCallback(
    (
      hs: S5SceneSpec['drilldown_hotspots'][number],
      subtitleText: string,
      metricText: string,
      customWorldAnchor?: readonly [number, number, number],
    ) => {
      const localAnchor = hotspotAnchors3D.get(hs.hotspot_id) ?? [0, 1.2, 0];
      const worldAnchor = customWorldAnchor ?? s5LocalToWorld(localAnchor);
      onHoverHotspot(hs.hotspot_id);
      onHoverTelemetry?.({
        id: hs.hotspot_id,
        title: hs.label,
        subtitle: subtitleText,
        metricText,
        badgeText: '450ms Blueprint Morph',
        targetLayer: 'S6',
        targetCapsuleId: hs.target_s6_capsule_id,
        drilldownHint: `${SPATIAL_DRILLDOWN_HINT_BY_LAYER.S5} (${hs.label})`,
        worldFocusPoint: worldAnchor,
      });
    },
    [hotspotAnchors3D, onHoverHotspot, onHoverTelemetry],
  );

  const clearHover = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      onHoverHotspot(null);
      onHoverTelemetry?.(null);
    },
    [onHoverHotspot, onHoverTelemetry],
  );

  const triggerCapsuleClick = useCallback(
    (e: ThreeEvent<MouseEvent>, capsuleId: string) => {
      e.stopPropagation();
      if (shouldSuppressClick?.()) return;
      onTriggerDrilldown(capsuleId);
    },
    [shouldSuppressClick, onTriggerDrilldown],
  );

  // Resolve primary flywheel hotspot (closest to [-3.4, 1.0, 0.8]) and secondary flywheel hotspot ([-3.4, 1.0, -1.2])
  const primaryWheelHotspot = useMemo(
    () =>
      resolveNearestS5Hotspot(s5LocalToWorld([-3.4, 1.1, 1.0]), spec.drilldown_hotspots) ??
      spec.drilldown_hotspots[0]!,
    [spec.drilldown_hotspots],
  );
  const secondaryWheelHotspot = useMemo(
    () =>
      resolveNearestS5Hotspot(s5LocalToWorld([-3.4, 0.9, -1.4]), spec.drilldown_hotspots) ??
      primaryWheelHotspot,
    [spec.drilldown_hotspots, primaryWheelHotspot],
  );

  const isWheelHighlighted =
    hoveredHotspotId === primaryWheelHotspot?.hotspot_id ||
    hoveredHotspotId === secondaryWheelHotspot?.hotspot_id;

  return (
    <group position={[0, S5_ROOT_OFFSET_Y, 0]} rotation={[0, S5_ROOT_ROTATION_Y, 0]}>
      {/* Unified Drafting Datum Base (clicking base resolves nearest S5 hotspot in 3D space) */}
      <DraftingMesh
        geometry={basePlateGeo}
        position={[0, -0.15, 0]}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.gridLine}
        onClick={(e) => {
          const hitHs = resolveNearestS5Hotspot(
            [e.point.x, e.point.y, e.point.z],
            spec.drilldown_hotspots,
          );
          if (hitHs) triggerCapsuleClick(e, hitHs.target_s6_capsule_id);
        }}
      />

      {/* Left Mechanical Turnaround / Lagged Expansion Flywheel Ring */}
      <group position={[-3.4, 0.32, 0]}>
        <DraftingMesh
          geometry={ringTrackGeo}
          rotation={[Math.PI / 2, 0, 0]}
          fillHex={isWheelHighlighted ? palette.primarySoft : palette.subtleBg}
          outlineHex={isWheelHighlighted ? palette.primary : palette.outlineInk}
          creaseHex={palette.creaseInk}
          outlineThicknessPx={isWheelHighlighted ? 1.9 : 1.25}
          onPointerOver={(e) => {
            e.stopPropagation();
            if (primaryWheelHotspot) {
              emitHotspotTelemetry(
                primaryWheelHotspot,
                isAerospace ? '发射-回收-翻修机械周转闭环' : '滞后回本驱动开店扩张飞轮',
                flywheelMetricText,
              );
            }
          }}
          onPointerOut={clearHover}
          onClick={(e) => {
            const hitHs =
              resolveNearestS5Hotspot([e.point.x, e.point.y, e.point.z], spec.drilldown_hotspots) ??
              primaryWheelHotspot;
            if (hitHs) triggerCapsuleClick(e, hitHs.target_s6_capsule_id);
          }}
        />

        <group ref={wheelRef}>
          {Array.from({ length: tokenCount }).map((_, ti) => {
            const ang = (ti / tokenCount) * Math.PI * 2;
            const rx = Math.cos(ang) * 2.35;
            const rz = Math.sin(ang) * 2.35;
            const tokenHs = rz >= 0 ? primaryWheelHotspot : secondaryWheelHotspot;
            const isTokHi = Boolean(tokenHs && hoveredHotspotId === tokenHs.hotspot_id);

            return (
              <DraftingMesh
                key={ti}
                geometry={tokenCylGeo}
                position={[rx, 0.55, rz]}
                scale={isAerospace ? [1, 1, 1] : [1.3, 0.65, 1.3]}
                fillHex={
                  isTokHi
                    ? palette.warning
                    : ti % 3 === 0
                      ? palette.primary
                      : palette.profit
                }
                outlineHex={palette.outlineInk}
                creaseHex={palette.creaseInk}
                outlineThicknessPx={isTokHi ? 1.9 : 1.25}
                onPointerOver={(e) => {
                  e.stopPropagation();
                  if (tokenHs) {
                    emitHotspotTelemetry(
                      tokenHs,
                      isAerospace ? `在役周转单元 #${ti + 1}` : `门店扩张批次 #${ti + 1}`,
                      flywheelMetricText,
                    );
                  }
                }}
                onPointerOut={clearHover}
                onClick={(e) => {
                  if (tokenHs) triggerCapsuleClick(e, tokenHs.target_s6_capsule_id);
                }}
              />
            );
          })}
        </group>
      </group>

      {/* Right Multi-Asset vintage() Depreciation Cohort Reservoirs */}
      {pools.map((p) => {
        const poolWorldPos = s5LocalToWorld([p.x, 0.22 + p.h * 0.65, p.z]);
        const matchedHs =
          resolveNearestS5Hotspot(poolWorldPos, spec.drilldown_hotspots) ??
          spec.drilldown_hotspots[0];
        const isPoolHi = Boolean(matchedHs && hoveredHotspotId === matchedHs.hotspot_id);

        return (
          <group
            key={p.id}
            position={[p.x, 0, p.z]}
            onPointerOver={(e) => {
              e.stopPropagation();
              if (matchedHs) {
                emitHotspotTelemetry(matchedHs, p.title, p.metricText, poolWorldPos);
              }
            }}
            onPointerOut={clearHover}
            onClick={(e) => {
              if (matchedHs) triggerCapsuleClick(e, matchedHs.target_s6_capsule_id);
            }}
          >
            <DraftingMesh
              geometry={poolBasinGeo}
              position={[0, 0.11, 0]}
              fillHex={isPoolHi ? palette.primarySoft : palette.subtleBg}
              outlineHex={isPoolHi ? palette.primary : palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={isPoolHi ? 1.85 : 1.25}
            />
            <DraftingMesh
              geometry={cohortSlabGeo}
              position={[0, 0.22 + p.h / 2, 0]}
              scale={[1, p.h, 1]}
              fillHex={p.color}
              outlineHex={palette.outlineInk}
              creaseHex={palette.creaseInk}
              outlineThicknessPx={isPoolHi ? 2.0 : 1.25}
            />
          </group>
        );
      })}

      {/* Interactive S6 Drilldown Hotspot Beacons */}
      {spec.drilldown_hotspots.map((hs) => {
        const pos = hotspotAnchors3D.get(hs.hotspot_id);
        if (!pos) return null;
        const isHi = hoveredHotspotId === hs.hotspot_id;
        return (
          <DraftingMesh
            key={hs.hotspot_id}
            geometry={beaconGeo}
            position={pos}
            scale={isHi ? 1.35 : 1.0}
            fillHex={isHi ? palette.warning : palette.primary}
            outlineHex={palette.outlineInk}
            creaseHex={palette.outlineInk}
            outlineThicknessPx={isHi ? 1.9 : 1.25}
            onPointerOver={(e) => {
              e.stopPropagation();
              emitHotspotTelemetry(hs, '单点爆炸剖面配准锚点', flywheelMetricText);
            }}
            onPointerOut={clearHover}
            onClick={(e) => triggerCapsuleClick(e, hs.target_s6_capsule_id)}
          />
        );
      })}
    </group>
  );
};
