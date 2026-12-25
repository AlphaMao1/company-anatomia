import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ThreeEvent, useFrame } from '@react-three/fiber';
import { S1MarketSceneSchema } from '../../../src/schema/scene.js';
import { z } from 'zod';
import { ThemePalette } from '../../lib/colorTokens.js';
import { DraftingMesh } from '../materials/DraftingMesh.js';
import {
  SPATIAL_DRILLDOWN_HINT_BY_LAYER,
  StageDrilldownRequest,
  StageHoverTelemetry,
} from '../interactionContract.js';

type S1SceneSpec = z.infer<typeof S1MarketSceneSchema>;

export interface S1MarketSpace3DProps {
  readonly spec: S1SceneSpec;
  readonly bindings: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
  readonly animateIdle: boolean;
  readonly hoveredId?: string | null;
  readonly onHoverTelemetry?: (telemetry: StageHoverTelemetry | null) => void;
  readonly onDrilldown?: (request: StageDrilldownRequest) => void;
  readonly shouldSuppressClick?: () => boolean;
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);

export const S1MarketSpace3D: React.FC<S1MarketSpace3DProps> = ({
  spec,
  bindings,
  palette,
  animateIdle,
  hoveredId = null,
  onHoverTelemetry,
  onDrilldown,
  shouldSuppressClick,
}) => {
  const rootRef = useRef<THREE.Group | null>(null);

  // Pause idle rotation while user is actively inspecting/hovering a 3D sub-assembly
  useFrame((_, delta) => {
    if (
      !animateIdle ||
      Boolean(hoveredId) ||
      !spec.template_params.continuous_idle_rotation ||
      !rootRef.current
    ) {
      return;
    }
    rootRef.current.rotation.y += delta * 0.14;
  });

  const fireDrill = useCallback(
    (e: ThreeEvent<MouseEvent>, entityId: string, fallbackFocus?: readonly [number, number, number]) => {
      e.stopPropagation();
      if (shouldSuppressClick?.()) return;
      const focus: readonly [number, number, number] = fallbackFocus ?? [
        Number(e.point.x.toFixed(3)),
        Number(e.point.y.toFixed(3)),
        Number(e.point.z.toFixed(3)),
      ];
      onDrilldown?.({
        sourceLayer: 'S1',
        targetLayer: 'S2',
        worldFocusPoint: focus,
        entityId,
      });
    },
    [onDrilldown, shouldSuppressClick],
  );

  if (spec.template_id === 'orbital_globe_shells_3d') {
    return (
      <group ref={rootRef}>
        <OrbitalGlobeShellsScene
          spec={spec}
          bindings={bindings}
          palette={palette}
          hoveredId={hoveredId}
          onHoverTelemetry={onHoverTelemetry}
          onFireDrill={fireDrill}
        />
      </group>
    );
  }

  if (spec.template_id === 'city_tier_density_terrain_3d') {
    return (
      <group ref={rootRef} rotation={[0, -0.58, 0]}>
        <CityTierDensityTerrainScene
          spec={spec}
          bindings={bindings}
          palette={palette}
          hoveredId={hoveredId}
          onHoverTelemetry={onHoverTelemetry}
          onFireDrill={fireDrill}
          getRootRotationY={() => rootRef.current?.rotation.y ?? -0.58}
        />
      </group>
    );
  }

  return (
    <group ref={rootRef} rotation={[0, -0.6, 0]}>
      <ComputeGridTopologyScene
        spec={spec}
        bindings={bindings}
        palette={palette}
        hoveredId={hoveredId}
        onHoverTelemetry={onHoverTelemetry}
        onFireDrill={fireDrill}
      />
    </group>
  );
};

const OrbitalGlobeShellsScene: React.FC<{
  readonly spec: S1SceneSpec;
  readonly bindings: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
  readonly hoveredId: string | null;
  readonly onHoverTelemetry?: (telemetry: StageHoverTelemetry | null) => void;
  readonly onFireDrill: (
    e: ThreeEvent<MouseEvent>,
    entityId: string,
    fallbackFocus?: readonly [number, number, number],
  ) => void;
}> = ({ spec, bindings, palette, hoveredId, onHoverTelemetry, onFireDrill }) => {
  const satCountRaw = bindings.leo_satellite_cloud_density ?? 9500;
  const subsM = bindings.subscriber_beam_coverage_m ?? 13.6;

  // Map 1,000..45,000 active satellites cleanly to 80..900 crisp instanced flat-panel satellites
  const activeInstances = Math.max(48, Math.min(900, Math.round(satCountRaw / 36)));
  const beamCount = Math.max(6, Math.min(28, Math.round(subsM / 1.6)));

  const sphereGeo = useMemo(() => new THREE.SphereGeometry(3.5, 32, 24), []);
  const polarCapGeo = useMemo(() => new THREE.CylinderGeometry(1.9, 2.2, 0.16, 24), []);
  const shellInnerGeo = useMemo(() => new THREE.TorusGeometry(4.45, 0.032, 8, 96), []);
  const shellOuterGeo = useMemo(() => new THREE.TorusGeometry(5.25, 0.028, 8, 110), []);
  const satBodyGeo = useMemo(() => new THREE.BoxGeometry(0.18, 0.045, 0.11), []);
  const beamConeGeo = useMemo(() => new THREE.ConeGeometry(0.28, 1.35, 12, 1, true), []);

  const instMeshRef = useRef<THREE.InstancedMesh | null>(null);

  useEffect(() => {
    const mesh = instMeshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const planes = 12;
    for (let i = 0; i < activeInstances; i++) {
      const planeIdx = i % planes;
      const inPlaneIdx = Math.floor(i / planes);
      const perPlane = Math.max(1, Math.ceil(activeInstances / planes));
      const raan = (planeIdx / planes) * Math.PI * 2;
      const inc = (i % 3 === 0 ? 43 : 53) * (Math.PI / 180);
      const anomaly = (inPlaneIdx / perPlane) * Math.PI * 2 + planeIdx * 0.27;
      const radius = i % 3 === 0 ? 4.48 : 5.22;

      const xOrb = radius * Math.cos(anomaly);
      const yOrb = radius * Math.sin(anomaly) * Math.sin(inc);
      const zOrb = radius * Math.sin(anomaly) * Math.cos(inc);

      const cosR = Math.cos(raan);
      const sinR = Math.sin(raan);
      const wx = xOrb * cosR - zOrb * sinR;
      const wz = xOrb * sinR + zOrb * cosR;

      dummy.position.set(wx, yOrb, wz);
      dummy.lookAt(0, 0, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.count = activeInstances;
    mesh.instanceMatrix.needsUpdate = true;
  }, [activeInstances]);

  useEffect(() => {
    return () => {
      sphereGeo.dispose();
      polarCapGeo.dispose();
      shellInnerGeo.dispose();
      shellOuterGeo.dispose();
      satBodyGeo.dispose();
      beamConeGeo.dispose();
    };
  }, [sphereGeo, polarCapGeo, shellInnerGeo, shellOuterGeo, satBodyGeo, beamConeGeo]);

  const orbitalInclinations: ReadonlyArray<readonly [number, number, number]> = [
    [0.92, 0.0, 0.0],
    [0.92, 1.05, 0.52],
    [0.92, 2.1, -0.52],
    [-0.75, 0.6, 0.8],
    [0.0, 0.0, 0.0],
  ];

  const beams = useMemo(() => {
    const list: Array<{ pos: [number, number, number]; rot: [number, number, number] }> = [];
    for (let b = 0; b < beamCount; b++) {
      const theta = (b / beamCount) * Math.PI * 2;
      const lat = ((b % 5) - 2) * 0.34;
      const rMid = 4.15;
      const px = rMid * Math.cos(lat) * Math.cos(theta);
      const py = rMid * Math.sin(lat);
      const pz = rMid * Math.cos(lat) * Math.sin(theta);
      const dir = new THREE.Vector3(-px, -py, -pz).normalize();
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const eul = new THREE.Euler().setFromQuaternion(quat);
      list.push({ pos: [px, py, pz], rot: [eul.x, eul.y, eul.z] });
    }
    return list;
  }, [beamCount]);

  const isEarthHi = hoveredId === 's1_earth_core';
  const isOrbitHi = hoveredId === 's1_leo_constellation';
  const isBeamHi = hoveredId === 's1_downlink_beams';

  const emitEarthHover = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    onHoverTelemetry?.({
      id: 's1_earth_core',
      title: '全球可触达轨道与连接市场边界',
      subtitle: spec.five_axis_boundary.geography,
      metricText: `${Math.round(satCountRaw).toLocaleString()} 颗在轨活跃星 · ${subsM.toFixed(2)}M 活跃用户`,
      badgeText: 'SAM/SOM 五轴约束',
      targetLayer: 'S2',
      drilldownHint: SPATIAL_DRILLDOWN_HINT_BY_LAYER.S1,
      worldFocusPoint: [0, 0.35, 0],
    });
  };

  const emitOrbitHover = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    onHoverTelemetry?.({
      id: 's1_leo_constellation',
      title: 'LEO 近地轨道星座壳层 (340–570 km)',
      subtitle: spec.template_params.primary_scale_label,
      metricText: `${Math.round(satCountRaw).toLocaleString()} 颗在轨活跃星 (Walker-Delta 多倾角层)`,
      badgeText: '频谱与轨道物理容量',
      targetLayer: 'S2',
      drilldownHint: SPATIAL_DRILLDOWN_HINT_BY_LAYER.S1,
      worldFocusPoint: [
        Number(e.point.x.toFixed(3)),
        Number(e.point.y.toFixed(3)),
        Number(e.point.z.toFixed(3)),
      ],
    });
  };

  const emitBeamHover = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    onHoverTelemetry?.({
      id: 's1_downlink_beams',
      title: 'Ku/Ka/E 相控阵用户下行波束锥',
      subtitle: spec.five_axis_boundary.customer_segment,
      metricText: `${subsM.toFixed(2)} 百万有效活跃户 (${beamCount} 束主覆盖簇)`,
      badgeText: '终端与直连需求捕获',
      targetLayer: 'S2',
      drilldownHint: SPATIAL_DRILLDOWN_HINT_BY_LAYER.S1,
      worldFocusPoint: [
        Number(e.point.x.toFixed(3)),
        Number(e.point.y.toFixed(3)),
        Number(e.point.z.toFixed(3)),
      ],
    });
  };

  return (
    <group>
      {/* Drafting Matte Earth Core */}
      <DraftingMesh
        geometry={sphereGeo}
        fillHex={isEarthHi ? palette.primarySoft : palette.subtleBg}
        outlineHex={isEarthHi ? palette.primary : palette.outlineInk}
        creaseHex={palette.gridLine}
        creases={false}
        outlineThicknessPx={isEarthHi ? 1.95 : 1.35}
        onPointerOver={emitEarthHover}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHoverTelemetry?.(null);
        }}
        onClick={(e) => onFireDrill(e, 's1_earth_core', [0, 0.35, 0])}
      />
      <DraftingMesh
        geometry={polarCapGeo}
        position={[0, 3.36, 0]}
        fillHex={isEarthHi ? palette.primarySoft : palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.creaseInk}
        outline={false}
        onPointerOver={emitEarthHover}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHoverTelemetry?.(null);
        }}
        onClick={(e) => onFireDrill(e, 's1_earth_core', [0, 2.2, 0])}
      />

      {/* Walker-Delta 340km & 550km Orbital Altitude Shells (outline:false thin technical rings) */}
      {orbitalInclinations.map((rot, idx) => (
        <React.Fragment key={idx}>
          <DraftingMesh
            geometry={shellInnerGeo}
            rotation={rot}
            fillHex={isOrbitHi ? palette.warning : palette.primary}
            outlineHex={palette.primary}
            creaseHex={palette.primary}
            outline={false}
            creases={false}
            opacity={isOrbitHi ? 0.88 : 0.55}
            onPointerOver={emitOrbitHover}
            onPointerOut={(e) => {
              e.stopPropagation();
              onHoverTelemetry?.(null);
            }}
            onClick={(e) => onFireDrill(e, 's1_leo_constellation')}
          />
          <DraftingMesh
            geometry={shellOuterGeo}
            rotation={[rot[0] * 0.82, rot[1] + 0.4, rot[2]]}
            fillHex={isOrbitHi ? palette.primary : palette.inkMuted}
            outlineHex={palette.inkMuted}
            creaseHex={palette.inkMuted}
            outline={false}
            creases={false}
            opacity={isOrbitHi ? 0.72 : 0.38}
            onPointerOver={emitOrbitHover}
            onPointerOut={(e) => {
              e.stopPropagation();
              onHoverTelemetry?.(null);
            }}
            onClick={(e) => onFireDrill(e, 's1_leo_constellation')}
          />
        </React.Fragment>
      ))}

      {/* Instanced Active LEO Satellite Constellation */}
      <instancedMesh
        ref={instMeshRef}
        args={[satBodyGeo, undefined, 900]}
        frustumCulled={false}
        onPointerOver={emitOrbitHover}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHoverTelemetry?.(null);
        }}
        onClick={(e) => onFireDrill(e, 's1_leo_constellation')}
      >
        <meshBasicMaterial color={isOrbitHi ? palette.warning : palette.primary} />
      </instancedMesh>

      {/* Subscriber Downlink Coverage Cones */}
      {beams.map((bm, bi) => (
        <mesh
          key={bi}
          geometry={beamConeGeo}
          position={bm.pos}
          rotation={bm.rot}
          onPointerOver={emitBeamHover}
          onPointerOut={(e) => {
            e.stopPropagation();
            onHoverTelemetry?.(null);
          }}
          onClick={(e) => onFireDrill(e, 's1_downlink_beams')}
        >
          <meshBasicMaterial
            color={palette.profit}
            transparent
            opacity={isBeamHi ? 0.36 : 0.18}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
};

const CityTierDensityTerrainScene: React.FC<{
  readonly spec: S1SceneSpec;
  readonly bindings: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
  readonly hoveredId: string | null;
  readonly onHoverTelemetry?: (telemetry: StageHoverTelemetry | null) => void;
  readonly onFireDrill: (
    e: ThreeEvent<MouseEvent>,
    entityId: string,
    fallbackFocus?: readonly [number, number, number],
  ) => void;
  readonly getRootRotationY: () => number;
}> = ({
  spec,
  bindings,
  palette,
  hoveredId,
  onHoverTelemetry,
  onFireDrill,
  getRootRotationY,
}) => {
  const tier12 = bindings.tier12_store_pillars ?? 25019;
  const tier3 = bindings.tier3_township_store_pillars ?? 34590;
  const overseas = bindings.overseas_store_pillars ?? 4378;

  const baseSlabGeo = useMemo(() => new THREE.BoxGeometry(12.4, 0.36, 8.6), []);
  const zonePlateGeo = useMemo(() => new THREE.BoxGeometry(3.6, 0.24, 7.4), []);
  const ceilingFrameGeo = useMemo(() => new THREE.BoxGeometry(3.4, 4.2, 7.0), []);
  const pillarGeo = useMemo(() => new THREE.BoxGeometry(0.32, 1.0, 0.32), []);

  const instRef = useRef<THREE.InstancedMesh | null>(null);

  const zones = useMemo(
    () => [
      {
        id: 's1_zone_tier12',
        title: '一二线高密城市商圈网格',
        subtitle: '商圈最小保护距离与加密分流边界',
        xCenter: -4.0,
        activeStores: tier12,
        ceiling: 33000,
        maxH: 3.4,
      },
      {
        id: 's1_zone_tier3_township',
        title: '三线及 30,000 乡镇下沉腹地网格',
        subtitle: '31 仓冷链免基础物流费日配半径覆盖',
        xCenter: 0.0,
        activeStores: tier3,
        ceiling: 55000,
        maxH: 4.1,
      },
      {
        id: 's1_zone_overseas_17',
        title: '海外 17 国本地化增量市场网格',
        subtitle: '东南亚 / 日韩澳 / 美洲 9 国本地冷链建仓',
        xCenter: 4.0,
        activeStores: overseas,
        ceiling: 16000,
        maxH: 2.9,
      },
    ],
    [tier12, tier3, overseas],
  );

  const cols = 6;
  const rows = 11;
  const cellsPerZone = cols * rows;

  useEffect(() => {
    const mesh = instRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    let idx = 0;

    zones.forEach((zone, zi) => {
      const fillRatio = Math.min(1.15, Math.max(0.05, zone.activeStores / zone.ceiling));
      const litCells = Math.max(
        2,
        Math.min(cellsPerZone, Math.round(cellsPerZone * Math.min(1, fillRatio))),
      );
      const isZoneHi = hoveredId === zone.id;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cellOrdinal = r * cols + c;
          const isLit = cellOrdinal < litCells;
          const wave = 0.72 + 0.28 * Math.sin(r * 0.65 + c * 0.8 + zi);
          const h = isLit
            ? Math.max(0.28, zone.maxH * Math.min(1.05, fillRatio) * wave)
            : 0.14;

          const px = zone.xCenter - 1.25 + c * 0.5;
          const pz = -3.0 + r * 0.6;
          dummy.position.set(px, 0.3 + h / 2, pz);
          dummy.scale.set(isZoneHi ? 1.08 : 1, h, isZoneHi ? 1.08 : 1);
          dummy.updateMatrix();
          mesh.setMatrixAt(idx, dummy.matrix);

          if (!isLit) {
            color.set(isZoneHi ? palette.primarySoft : palette.border);
          } else if (zi === 1) {
            color.set(palette.primary);
          } else if (zi === 2) {
            color.set(palette.profit);
          } else {
            color.set(palette.warning);
          }
          mesh.setColorAt(idx, color);
          idx++;
        }
      }
    });

    mesh.count = idx;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [zones, palette, hoveredId, cellsPerZone]);

  useEffect(() => {
    return () => {
      baseSlabGeo.dispose();
      zonePlateGeo.dispose();
      ceilingFrameGeo.dispose();
      pillarGeo.dispose();
    };
  }, [baseSlabGeo, zonePlateGeo, ceilingFrameGeo, pillarGeo]);

  const toWorldPoint = (lx: number, ly: number, lz: number): readonly [number, number, number] => {
    const v = new THREE.Vector3(lx, ly - 1.2, lz).applyAxisAngle(Y_AXIS, getRootRotationY());
    return [Number(v.x.toFixed(3)), Number(v.y.toFixed(3)), Number(v.z.toFixed(3))];
  };

  const emitZoneHover = (zoneIdx: number, e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const z = zones[Math.max(0, Math.min(zones.length - 1, zoneIdx))]!;
    const penPct = ((z.activeStores / z.ceiling) * 100).toFixed(1);
    onHoverTelemetry?.({
      id: z.id,
      title: z.title,
      subtitle: z.subtitle,
      metricText: `在营 ${Math.round(z.activeStores).toLocaleString()} 家 / 容量上限 ${z.ceiling.toLocaleString()} 家`,
      badgeText: `渗透率 ${penPct}%`,
      targetLayer: 'S2',
      drilldownHint: SPATIAL_DRILLDOWN_HINT_BY_LAYER.S1,
      worldFocusPoint: toWorldPoint(z.xCenter, 1.45, 0),
    });
  };

  const totalStores = Math.round(tier12 + tier3 + overseas);
  const totalCeiling = zones.reduce((s, z) => s + z.ceiling, 0);
  const isBaseHi = hoveredId === 's1_terrain_base';

  return (
    <group position={[0, -1.2, 0]}>
      {/* Isometric Survey Datum Base */}
      <DraftingMesh
        geometry={baseSlabGeo}
        position={[0, 0, 0]}
        fillHex={isBaseHi ? palette.primarySoft : palette.surfaceBg}
        outlineHex={isBaseHi ? palette.primary : palette.outlineInk}
        creaseHex={palette.creaseInk}
        outlineThicknessPx={isBaseHi ? 1.85 : 1.25}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHoverTelemetry?.({
            id: 's1_terrain_base',
            title: '全球五级城市与海外容量底盘',
            subtitle: spec.template_params.primary_scale_label,
            metricText: `全球合计 ${totalStores.toLocaleString()} 家 / SAM 上限 ${totalCeiling.toLocaleString()} 家`,
            badgeText: `总渗透 ${((totalStores / totalCeiling) * 100).toFixed(1)}%`,
            targetLayer: 'S2',
            drilldownHint: SPATIAL_DRILLDOWN_HINT_BY_LAYER.S1,
            worldFocusPoint: toWorldPoint(0, 0.8, 0),
          });
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHoverTelemetry?.(null);
        }}
        onClick={(e) => onFireDrill(e, 's1_terrain_base', toWorldPoint(0, 0.8, 0))}
      />

      {zones.map((z, zi) => {
        const isHi = hoveredId === z.id;
        return (
          <React.Fragment key={z.id}>
            <DraftingMesh
              geometry={zonePlateGeo}
              position={[z.xCenter, 0.24, 0]}
              fillHex={isHi ? palette.primarySoft : palette.subtleBg}
              outlineHex={isHi ? palette.primary : palette.outlineInk}
              creaseHex={palette.gridLine}
              outlineThicknessPx={isHi ? 1.9 : 1.25}
              onPointerOver={(e) => emitZoneHover(zi, e)}
              onPointerOut={(e) => {
                e.stopPropagation();
                onHoverTelemetry?.(null);
              }}
              onClick={(e) => onFireDrill(e, z.id, toWorldPoint(z.xCenter, 1.45, 0))}
            />
            {/* Transparent Wireframe SAM Capacity Envelope */}
            <DraftingMesh
              geometry={ceilingFrameGeo}
              position={[z.xCenter, 0.36 + z.maxH / 2, 0]}
              scale={[1, z.maxH / 4.2, 1]}
              fillHex={palette.surfaceBg}
              outlineHex={isHi ? palette.primary : palette.gridLine}
              creaseHex={isHi ? palette.primary : palette.gridLine}
              outline={false}
              opacity={isHi ? 0.16 : 0.08}
              onPointerOver={(e) => emitZoneHover(zi, e)}
              onPointerOut={(e) => {
                e.stopPropagation();
                onHoverTelemetry?.(null);
              }}
              onClick={(e) => onFireDrill(e, z.id, toWorldPoint(z.xCenter, 1.45, 0))}
            />
          </React.Fragment>
        );
      })}

      <instancedMesh
        ref={instRef}
        args={[pillarGeo, undefined, 240]}
        frustumCulled={false}
        onPointerOver={(e) => {
          const zIdx = Math.floor((e.instanceId ?? 0) / cellsPerZone);
          emitZoneHover(zIdx, e);
        }}
        onPointerMove={(e) => {
          const zIdx = Math.floor((e.instanceId ?? 0) / cellsPerZone);
          const targetId = zones[Math.max(0, Math.min(zones.length - 1, zIdx))]?.id;
          if (targetId && targetId !== hoveredId) {
            emitZoneHover(zIdx, e);
          }
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHoverTelemetry?.(null);
        }}
        onClick={(e) => {
          const zIdx = Math.max(
            0,
            Math.min(zones.length - 1, Math.floor((e.instanceId ?? 0) / cellsPerZone)),
          );
          const z = zones[zIdx]!;
          onFireDrill(e, z.id, toWorldPoint(z.xCenter, 1.45, 0));
        }}
      >
        <meshLambertMaterial />
      </instancedMesh>
    </group>
  );
};

const ComputeGridTopologyScene: React.FC<{
  readonly spec: S1SceneSpec;
  readonly bindings: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
  readonly hoveredId: string | null;
  readonly onHoverTelemetry?: (telemetry: StageHoverTelemetry | null) => void;
  readonly onFireDrill: (
    e: ThreeEvent<MouseEvent>,
    entityId: string,
    fallbackFocus?: readonly [number, number, number],
  ) => void;
}> = ({ spec, palette, hoveredId, onHoverTelemetry, onFireDrill }) => {
  const baseGeo = useMemo(() => new THREE.BoxGeometry(9, 0.3, 9), []);
  const podGeo = useMemo(() => new THREE.BoxGeometry(1.4, 1.8, 1.4), []);

  useEffect(() => {
    return () => {
      baseGeo.dispose();
      podGeo.dispose();
    };
  }, [baseGeo, podGeo]);

  const pods: Array<[number, number, number]> = [];
  for (let gx = -1; gx <= 1; gx++) {
    for (let gz = -1; gz <= 1; gz++) {
      pods.push([gx * 2.4, 1.05, gz * 2.4]);
    }
  }

  return (
    <group position={[0, -0.8, 0]}>
      <DraftingMesh
        geometry={baseGeo}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.creaseInk}
        onClick={(e) => onFireDrill(e, 's1_compute_base')}
      />
      {pods.map((pos, idx) => {
        const podId = `s1_pod_${idx}`;
        const isHi = hoveredId === podId;
        return (
          <DraftingMesh
            key={idx}
            geometry={podGeo}
            position={pos}
            fillHex={isHi ? palette.warning : idx === 4 ? palette.primary : palette.subtleBg}
            outlineHex={palette.outlineInk}
            creaseHex={palette.creaseInk}
            outlineThicknessPx={isHi ? 1.9 : 1.25}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverTelemetry?.({
                id: podId,
                title: `算力拓扑集群节点 #${idx + 1}`,
                subtitle: spec.template_params.primary_scale_label,
                metricText: spec.five_axis_boundary.unit_basis,
                targetLayer: 'S2',
                drilldownHint: SPATIAL_DRILLDOWN_HINT_BY_LAYER.S1,
                worldFocusPoint: [
                  Number(e.point.x.toFixed(3)),
                  Number(e.point.y.toFixed(3)),
                  Number(e.point.z.toFixed(3)),
                ],
              });
            }}
            onPointerOut={(e) => {
              e.stopPropagation();
              onHoverTelemetry?.(null);
            }}
            onClick={(e) => onFireDrill(e, podId)}
          />
        );
      })}
    </group>
  );
};
