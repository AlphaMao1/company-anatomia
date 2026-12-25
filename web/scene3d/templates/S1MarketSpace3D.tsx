import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ThreeEvent, useFrame } from '@react-three/fiber';
import { S1MarketSceneSchema } from '../../../src/schema/scene.js';
import { z } from 'zod';
import { ThemePalette } from '../../lib/colorTokens.js';
import { DraftingMesh, TechnicalSeamLines } from '../materials/DraftingMesh.js';
import { createDraftingPaperMaterial } from '../materials/draftingPaperMat.js';
import { createCartographicEarthTexture } from '../materials/architecturalPlate.js';
import { SceneHtmlAnchor } from '../materials/SceneHtmlAnchor.js';
import {
  buildOrbitingStarlinkInstanceCad,
  buildStarlinkV3HeroCad,
  placePart,
  safeMergeCadParts,
  SeamCollector,
} from '../cad/aerospaceCad.js';
import {
  SPATIAL_DRILLDOWN_HINT_BY_LAYER,
  StageDrilldownRequest,
  StageHoverTelemetry,
} from '../interactionContract.js';

type S1SceneSpec = z.infer<typeof S1MarketSceneSchema>;

const S1_Y_AXIS = new THREE.Vector3(0, 1, 0);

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
  const shouldSpinRoot =
    animateIdle &&
    !hoveredId &&
    Boolean(spec.template_params.continuous_idle_rotation) &&
    spec.template_id !== 'orbital_globe_shells_3d' &&
    spec.template_id !== 'city_tier_density_terrain_3d';

  useFrame((_, delta) => {
    if (!shouldSpinRoot || !rootRef.current) {
      return;
    }
    rootRef.current.rotation.y += delta * 0.14;
  });

  const fireDrill = useCallback(
    (
      e: ThreeEvent<MouseEvent>,
      entityId: string,
      fallbackFocus?: readonly [number, number, number],
    ) => {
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
      <OrbitalGlobeShellsScene
        spec={spec}
        bindings={bindings}
        palette={palette}
        animateIdle={
          animateIdle && !hoveredId && Boolean(spec.template_params.continuous_idle_rotation)
        }
        hoveredId={hoveredId}
        onHoverTelemetry={onHoverTelemetry}
        onFireDrill={fireDrill}
      />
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

/**
 * Bartosz Ciechanowski & SCMP Precision Cartographic Earth + Broadside Winged Starlink V3 Constellation
 * + Foreground 1:25 Scale Starlink V3 Spacecraft Mechanical Hero Assembly (B-01, A-12, A-19).
 */
const OrbitalGlobeShellsScene: React.FC<{
  readonly spec: S1SceneSpec;
  readonly bindings: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
  readonly animateIdle: boolean;
  readonly hoveredId: string | null;
  readonly onHoverTelemetry?: (telemetry: StageHoverTelemetry | null) => void;
  readonly onFireDrill: (
    e: ThreeEvent<MouseEvent>,
    entityId: string,
    fallbackFocus?: readonly [number, number, number],
  ) => void;
}> = ({
  spec,
  bindings,
  palette,
  animateIdle,
  hoveredId,
  onHoverTelemetry,
  onFireDrill,
}) => {
  const satCountRaw = bindings.leo_satellite_cloud_density ?? 9500;
  const subsM = bindings.subscriber_beam_coverage_m ?? 13.6;

  // Map 1,000..45,000 active satellites to 36..84 high-contrast broadside winged spacecraft instances
  // so every single orbiting satellite reads unmistakably as a twin-wing spacecraft without clutter!
  const activeInstances = Math.max(36, Math.min(84, Math.round(satCountRaw / 210)));
  const beamCount = Math.max(6, Math.min(16, Math.round(subsM / 2.4)));

  const globeSpinRef = useRef<THREE.Group | null>(null);
  const constellationSpinRef = useRef<THREE.Group | null>(null);
  const heroHoverRef = useRef<THREE.Group | null>(null);

  useFrame((state, delta) => {
    if (!animateIdle) return;
    if (globeSpinRef.current) {
      globeSpinRef.current.rotation.y += delta * 0.11;
    }
    if (constellationSpinRef.current) {
      constellationSpinRef.current.rotation.y += delta * 0.16;
    }
    if (heroHoverRef.current) {
      const t = state.clock.getElapsedTime();
      heroHoverRef.current.rotation.y = -0.64 + Math.sin(t * 0.55) * 0.08;
    }
  });

  const EARTH_R = 2.66;
  const VLEO_R = 3.34; // 340 km shell
  const LEO_R = 3.86; // 550 km shell
  const GLOBE_CENTER: readonly [number, number, number] = [-3.05, -0.78, 0];
  const HERO_CENTER: readonly [number, number, number] = [4.38, -0.45, 1.2];

  // 1. Cartographic Earth Globe & Continental Gateway Radome Stations
  const sphereGeo = useMemo(() => new THREE.SphereGeometry(EARTH_R, 48, 36), []);
  const earthTex = useMemo(() => createCartographicEarthTexture(palette), [palette]);

  const gatewayStationsGeo = useMemo(() => {
    const coords: Array<[number, number]> = [
      [-98, 38],
      [-120, 46],
      [-74, 41],
      [-47, -23],
      [8, 50],
      [139, 36],
      [151, -33],
      [-70, -33],
      [18, -33],
    ];
    const parts: THREE.BufferGeometry[] = [];
    for (const [lonDeg, latDeg] of coords) {
      const lat = (latDeg * Math.PI) / 180;
      const lon = ((lonDeg + 180) * Math.PI) / 180;
      const nx = -Math.cos(lat) * Math.cos(lon);
      const ny = Math.sin(lat);
      const nz = Math.cos(lat) * Math.sin(lon);
      const normal = new THREE.Vector3(nx, ny, nz).normalize();
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
      const eul = new THREE.Euler().setFromQuaternion(quat);
      const pos = normal.clone().multiplyScalar(EARTH_R + 0.02);

      parts.push(
        placePart(new THREE.CylinderGeometry(0.085, 0.105, 0.055, 10), {
          pos: [pos.x, pos.y, pos.z],
          rot: [eul.x, eul.y, eul.z],
        }),
      );
      parts.push(
        placePart(new THREE.SphereGeometry(0.058, 10, 8), {
          pos: [pos.x + normal.x * 0.04, pos.y + normal.y * 0.04, pos.z + normal.z * 0.04],
        }),
      );
    }
    const merged = safeMergeCadParts(parts)!;
    for (const p of parts) p.dispose();
    return merged;
  }, []);

  // 2. Astronomical Armillary Geodesic Caliper Rings & Walker-Delta Orbital Plane Guides
  const armillarySeamPositions = useMemo(() => {
    const sc = new SeamCollector();
    sc.addRing(0, EARTH_R + 0.24, 72);
    for (let d = 0; d < 36; d++) {
      const a = (d / 36) * Math.PI * 2;
      const r0 = EARTH_R + 0.2;
      const r1 = d % 3 === 0 ? EARTH_R + 0.34 : EARTH_R + 0.28;
      sc.addSegment(Math.cos(a) * r0, 0, Math.sin(a) * r0, Math.cos(a) * r1, 0, Math.sin(a) * r1);
    }
    sc.addSegment(0, -(EARTH_R + 0.46), 0, 0, EARTH_R + 0.46, 0);
    sc.addRing(EARTH_R + 0.4, 0.12, 16);
    sc.addRing(-(EARTH_R + 0.4), 0.12, 16);
    return sc.toFloat32Array(1);
  }, []);

  const orbitalRingsPositions = useMemo(() => {
    const sc = new SeamCollector();
    const planes = 6;
    const segs = 64;
    for (let p = 0; p < planes; p++) {
      const raan = (p / planes) * Math.PI * 2;
      const inc = ((p % 2 === 0 ? 53 : 43) * Math.PI) / 180;
      const rad = p % 2 === 0 ? LEO_R : VLEO_R;
      const cosR = Math.cos(raan);
      const sinR = Math.sin(raan);

      for (let s = 0; s < segs; s++) {
        const a0 = (s / segs) * Math.PI * 2;
        const a1 = ((s + 1) / segs) * Math.PI * 2;
        const pt = (ang: number): [number, number, number] => {
          const xo = rad * Math.cos(ang);
          const yo = rad * Math.sin(ang) * Math.sin(inc);
          const zo = rad * Math.sin(ang) * Math.cos(inc);
          return [xo * cosR - zo * sinR, yo, xo * sinR + zo * cosR];
        };
        const p0 = pt(a0);
        const p1 = pt(a1);
        sc.addSegment(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]);
      }
    }
    return sc.toFloat32Array(1);
  }, []);

  // 3. Articulated Dual-Material Instanced Broadside Winged Starlink V3 Constellation!
  const orbitSatCad = useMemo(() => buildOrbitingStarlinkInstanceCad(), []);
  const satBusMat = useMemo(
    () =>
      createDraftingPaperMaterial({
        baseColorHex: palette.id === 'studio' ? '#1E293B' : '#2C241B',
        finish: 'carbon_tps',
      }),
    [palette],
  );
  const satWingsMat = useMemo(
    () =>
      createDraftingPaperMaterial({
        baseColorHex: palette.primary,
        finish: 'anodized',
      }),
    [palette],
  );

  const busInstRef = useRef<THREE.InstancedMesh | null>(null);
  const wingsInstRef = useRef<THREE.InstancedMesh | null>(null);

  const { satTransforms, laserMeshPositions } = useMemo(() => {
    const planes = 6;
    const perPlane = Math.max(1, Math.ceil(activeInstances / planes));
    const transforms: THREE.Matrix4[] = [];
    const positionsBySlot = new Map<string, [number, number, number]>();

    const dummy = new THREE.Object3D();
    for (let i = 0; i < activeInstances; i++) {
      const planeIdx = i % planes;
      const inPlaneIdx = Math.floor(i / planes);
      const raan = (planeIdx / planes) * Math.PI * 2;
      const isInner = planeIdx % 2 === 1;
      const inc = ((isInner ? 43 : 53) * Math.PI) / 180;
      const anomaly = (inPlaneIdx / perPlane) * Math.PI * 2 + planeIdx * 0.42;
      const radius = isInner ? VLEO_R : LEO_R;

      const xOrb = radius * Math.cos(anomaly);
      const yOrb = radius * Math.sin(anomaly) * Math.sin(inc);
      const zOrb = radius * Math.sin(anomaly) * Math.cos(inc);

      const cosR = Math.cos(raan);
      const sinR = Math.sin(raan);
      const wx = xOrb * cosR - zOrb * sinR;
      const wz = xOrb * sinR + zOrb * cosR;

      dummy.position.set(wx, yOrb, wz);
      // Point local +Z radially toward Earth center so local +/-X twin solar wings spread broadside to orbit!
      dummy.lookAt(0, 0, 0);
      dummy.rotateZ(0.28 + (planeIdx % 3) * 0.22);
      dummy.updateMatrix();
      transforms.push(dummy.matrix.clone());
      positionsBySlot.set(`${planeIdx}:${inPlaneIdx}`, [wx, yOrb, wz]);
    }

    const laserSc = new SeamCollector();
    for (let p = 0; p < planes; p++) {
      for (let k = 0; k < perPlane; k++) {
        const cur = positionsBySlot.get(`${p}:${k}`);
        const nextInPlane = positionsBySlot.get(`${p}:${(k + 1) % perPlane}`);
        if (cur && nextInPlane) {
          laserSc.addSegment(cur[0], cur[1], cur[2], nextInPlane[0], nextInPlane[1], nextInPlane[2]);
        }
        const nextPlane = (p + 2) % planes;
        if (k % 3 === 0) {
          const neighbor = positionsBySlot.get(`${nextPlane}:${k}`);
          if (cur && neighbor) {
            laserSc.addSegment(cur[0], cur[1], cur[2], neighbor[0], neighbor[1], neighbor[2]);
          }
        }
      }
    }

    return {
      satTransforms: transforms,
      laserMeshPositions: laserSc.toFloat32Array(1),
    };
  }, [activeInstances]);

  useEffect(() => {
    const busMesh = busInstRef.current;
    const wingsMesh = wingsInstRef.current;
    if (!busMesh || !wingsMesh) return;
    satTransforms.forEach((mat, idx) => {
      busMesh.setMatrixAt(idx, mat);
      wingsMesh.setMatrixAt(idx, mat);
    });
    busMesh.count = satTransforms.length;
    wingsMesh.count = satTransforms.length;
    busMesh.instanceMatrix.needsUpdate = true;
    wingsMesh.instanceMatrix.needsUpdate = true;
  }, [satTransforms, palette]);

  // Downlink Ku/Ka/D2C Coverage Cones
  const beamConeGeo = useMemo(() => new THREE.ConeGeometry(0.24, 1.02, 12, 1, true), []);
  const beams = useMemo(() => {
    const list: Array<{ pos: [number, number, number]; rot: [number, number, number] }> = [];
    for (let b = 0; b < beamCount; b++) {
      const theta = (b / beamCount) * Math.PI * 2;
      const lat = ((b % 5) - 2) * 0.34;
      const rMid = 3.2;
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

  // 4. Foreground 1:25 Scale Bartosz Starlink V3 Spacecraft Hero Inspection Model!
  const heroSatCad = useMemo(() => buildStarlinkV3HeroCad(), []);

  // 1px pointer leader stems connecting the 3 subsystem tags directly to their 3D Hero anchor points
  const heroSubsystemLeaderStems = useMemo(() => {
    const sc = new SeamCollector();
    // 4x OISL Laser Turret stem
    sc.addSegment(-1.28, 0.88, 0.75, -0.58, 0.42, 0.35);
    // Twin ROSA Solar Array stem
    sc.addSegment(1.52, -0.12, 0.75, 0.92, 0.25, 0.35);
    // 1 Tbps Phased Array + D2C LTE stem
    sc.addSegment(0.55, -1.62, 0.75, 0.22, -0.35, 0.45);
    return sc.toFloat32Array(1);
  }, []);
  const heroLaserRays = useMemo(() => {
    const sc = new SeamCollector();
    sc.addSegment(-0.64, 0.18, 0.36, -1.85, 0.42, 0.88);
    sc.addSegment(0.64, 0.18, 0.36, 1.85, 0.42, 0.88);
    sc.addSegment(-0.64, 0.18, -0.36, -1.85, 0.42, -0.88);
    sc.addSegment(0.64, 0.18, -0.36, 1.85, 0.42, -0.88);
    return sc.toFloat32Array(1);
  }, []);

  const heroFrameAndCalloutLines = useMemo(() => {
    const sc = new SeamCollector();
    // Zoom callout bracket connecting 550km LEO shell right rim to Foreground Hero Inspection Frame
    sc.addSegment(0.76, 0.55, 0.5, 1.38, 1.52, 0.8);
    sc.addSegment(1.38, 1.52, 0.8, 1.78, 1.52, 0.8);
    sc.addSegment(0.76, -1.48, 0.5, 1.38, -2.52, 0.8);
    sc.addSegment(1.38, -2.52, 0.8, 1.78, -2.52, 0.8);

    const xL = 1.78;
    const xR = 7.25;
    const yB = -2.55;
    const yT = 2.15;
    const c = 0.42;
    sc.addSegment(xL, yT - c, 0.8, xL, yT, 0.8);
    sc.addSegment(xL, yT, 0.8, xL + c, yT, 0.8);
    sc.addSegment(xR - c, yT, 0.8, xR, yT, 0.8);
    sc.addSegment(xR, yT, 0.8, xR, yT - c, 0.8);
    sc.addSegment(xL, yB + c, 0.8, xL, yB, 0.8);
    sc.addSegment(xL, yB, 0.8, xL + c, yB, 0.8);
    sc.addSegment(xR - c, yB, 0.8, xR, yB, 0.8);
    sc.addSegment(xR, yB, 0.8, xR, yB + c, 0.8);

    return sc.toFloat32Array(1);
  }, []);

  useEffect(() => {
    return () => {
      sphereGeo.dispose();
      gatewayStationsGeo.dispose();
      orbitSatCad.dispose();
      satBusMat.dispose();
      satWingsMat.dispose();
      beamConeGeo.dispose();
      heroSatCad.dispose();
    };
  }, [
    sphereGeo,
    gatewayStationsGeo,
    orbitSatCad,
    satBusMat,
    satWingsMat,
    beamConeGeo,
    heroSatCad,
  ]);

  useEffect(() => {
    return () => {
      earthTex?.dispose();
    };
  }, [earthTex]);

  const steelBusTint = palette.id === 'studio' ? '#CFD9E5' : '#D5CCB9';
  const darkArrayTint = palette.id === 'studio' ? '#1E293B' : '#2C261E';
  const isEarthHi = hoveredId === 's1_earth_core';
  const isConstellationHi = hoveredId === 's1_leo_constellation';
  const isHeroHi = hoveredId === 's1_starlink_v3_hero';

  const emitEarthHover = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    onHoverTelemetry?.({
      id: 's1_earth_core',
      title: '全球轨道覆盖边界与 9 大洲际信关站',
      subtitle: spec.five_axis_boundary.geography,
      metricText: `在轨 ${Math.round(satCountRaw).toLocaleString()} 颗星 · 覆盖 ${subsM.toFixed(2)}M 活跃户`,
      badgeText: 'SAM/SOM 五轴边界',
      targetLayer: 'S2',
      drilldownHint: SPATIAL_DRILLDOWN_HINT_BY_LAYER.S1,
      worldFocusPoint: [GLOBE_CENTER[0], GLOBE_CENTER[1] + 0.35, GLOBE_CENTER[2]],
    });
  };

  const emitConstellationHover = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    onHoverTelemetry?.({
      id: 's1_leo_constellation',
      title: 'Walker-Delta 340 / 550 km 双壳层星座',
      subtitle: spec.template_params.primary_scale_label,
      metricText: `${Math.round(satCountRaw).toLocaleString()} 颗在轨活跃星 · OISL 星间硅光激光组网`,
      badgeText: '53° / 43° 轨道倾角',
      targetLayer: 'S2',
      drilldownHint: SPATIAL_DRILLDOWN_HINT_BY_LAYER.S1,
      worldFocusPoint: [
        Number(e.point.x.toFixed(3)),
        Number(e.point.y.toFixed(3)),
        Number(e.point.z.toFixed(3)),
      ],
    });
  };

  const emitHeroHover = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    onHoverTelemetry?.({
      id: 's1_starlink_v3_hero',
      title: 'Starlink V3 旗舰卫星总成 (1:25 机械剖视)',
      subtitle: '双翼卷展 ROSA 太阳翼 + 1 Tbps 相控阵 + 4× OISL 激光 + D2C',
      metricText: `整星 ~2,000 kg · 支撑 ${subsM.toFixed(2)} 百万有效活跃户`,
      badgeText: '1:25 HERO',
      targetLayer: 'S2',
      drilldownHint: SPATIAL_DRILLDOWN_HINT_BY_LAYER.S1,
      worldFocusPoint: [HERO_CENTER[0] + 0.14, HERO_CENTER[1] + 0.22, HERO_CENTER[2]],
    });
  };

  const clearS1Hover = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    onHoverTelemetry?.(null);
  };

  return (
    <group>
      {/* =====================================================================
          LEFT STAGE: PRECISION CARTOGRAPHIC EARTH + BROADSIDE WINGED LEO SHELLS
         ===================================================================== */}
      <group position={[GLOBE_CENTER[0], GLOBE_CENTER[1], GLOBE_CENTER[2]]}>
        <group rotation={[0, 0, -0.408]}>
          <TechnicalSeamLines
            positions={armillarySeamPositions}
            colorHex={palette.inkMuted}
            linewidthPx={1.0}
            opacity={0.75}
          />

          <group ref={globeSpinRef} rotation={[0, -1.65, 0]}>
            <DraftingMesh
              geometry={sphereGeo}
              fillHex={palette.subtleBg}
              map={earthTex}
              outlineHex={isEarthHi ? palette.primary : palette.outlineInk}
              creaseHex={palette.gridLine}
              creases={false}
              outlineThicknessPx={isEarthHi ? 2.0 : 1.45}
              onPointerOver={emitEarthHover}
              onPointerOut={clearS1Hover}
              onClick={(e) =>
                onFireDrill(e, 's1_earth_core', [
                  GLOBE_CENTER[0],
                  GLOBE_CENTER[1] + 0.35,
                  GLOBE_CENTER[2],
                ])
              }
            />
            <DraftingMesh
              geometry={gatewayStationsGeo}
              fillHex={palette.warning}
              finish="anodized"
              outlineHex={palette.outlineInk}
              creaseHex={palette.outlineInk}
              outlineThicknessPx={1.0}
              creases={false}
              onPointerOver={emitEarthHover}
              onPointerOut={clearS1Hover}
              onClick={(e) =>
                onFireDrill(e, 's1_earth_core', [
                  GLOBE_CENTER[0],
                  GLOBE_CENTER[1] + 0.35,
                  GLOBE_CENTER[2],
                ])
              }
            />
          </group>
        </group>

        <group ref={constellationSpinRef}>
          <TechnicalSeamLines
            positions={orbitalRingsPositions}
            colorHex={palette.primary}
            linewidthPx={0.95}
            opacity={0.34}
          />

          <TechnicalSeamLines
            positions={laserMeshPositions}
            colorHex={palette.profit}
            linewidthPx={0.95}
            opacity={0.48}
            dashed={true}
            dashSize={0.14}
            gapSize={0.1}
          />

          {/* Articulated Broadside Starlink V3 Pass 1: High-Contrast Carbon/Milled Chassis */}
          <instancedMesh
            ref={busInstRef}
            args={[orbitSatCad.busGeo, undefined, 140]}
            material={satBusMat}
            frustumCulled={false}
            onPointerOver={emitConstellationHover}
            onPointerOut={clearS1Hover}
            onClick={(e) => onFireDrill(e, 's1_leo_constellation')}
          />
          {/* Articulated Broadside Starlink V3 Pass 2: Deployed Twin Cobalt Solar Wings */}
          <instancedMesh
            ref={wingsInstRef}
            args={[orbitSatCad.wingsGeo, undefined, 140]}
            material={satWingsMat}
            frustumCulled={false}
            onPointerOver={emitConstellationHover}
            onPointerOut={clearS1Hover}
            onClick={(e) => onFireDrill(e, 's1_leo_constellation')}
          />

          {beams.map((bm, bi) => (
            <mesh
              key={bi}
              geometry={beamConeGeo}
              position={bm.pos}
              rotation={bm.rot}
              onPointerOver={emitConstellationHover}
              onPointerOut={clearS1Hover}
              onClick={(e) => onFireDrill(e, 's1_leo_constellation')}
            >
              <meshBasicMaterial
                color={palette.profit}
                transparent
                opacity={isConstellationHi ? 0.3 : 0.16}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>
          ))}
        </group>

        {/* Razor-Sharp Native DOM Walker-Delta Orbital Shell Caption (clears bottom drafting bar) */}
        <SceneHtmlAnchor position={[0, -4.02, 1.0]}>
          <div
            className="tabular-nums-mono"
            style={{
              padding: '2px 9px',
              fontSize: 10,
              fontWeight: 700,
              color: palette.profit,
              backgroundColor: palette.surfaceBg,
              border: `1px solid ${palette.profit}`,
              borderRadius: palette.cardRadiusPx > 0 ? 3 : 0,
              whiteSpace: 'nowrap',
            }}
          >
            WALKER-DELTA 340 / 550 km LEO SHELLS · 53° / 43° INCLINATION
          </div>
        </SceneHtmlAnchor>
      </group>

      {/* =====================================================================
          ARCHITECTURAL ZOOM CALLOUT & FOREGROUND 1:25 STARLINK V3 HERO
         ===================================================================== */}
      <TechnicalSeamLines
        positions={heroFrameAndCalloutLines}
        colorHex={palette.primary}
        linewidthPx={1.15}
        opacity={0.8}
        dashed={true}
        dashSize={0.18}
        gapSize={0.11}
      />

      <SceneHtmlAnchor position={[HERO_CENTER[0] + 0.14, 1.82, 1.5]}>
        <div
          className="tabular-nums-mono"
          style={{
            padding: '2px 8px',
            fontSize: 10,
            fontWeight: 700,
            color: palette.primary,
            backgroundColor: palette.surfaceBg,
            border: `1px solid ${palette.primary}`,
            borderRadius: palette.cardRadiusPx > 0 ? 3 : 0,
            whiteSpace: 'nowrap',
          }}
        >
          DETAIL · STARLINK V3 TWIN-ROSA &amp; D2C PHASED ARRAY (1:25)
        </div>
      </SceneHtmlAnchor>

      <group position={[HERO_CENTER[0], HERO_CENTER[1], HERO_CENTER[2]]}>
        <group
          ref={heroHoverRef}
          scale={1.12}
          rotation={[0.52, -0.64, -0.22]}
          position={[0.14, 0.22, 0]}
          onPointerOver={emitHeroHover}
          onPointerOut={clearS1Hover}
          onClick={(e) =>
            onFireDrill(e, 's1_starlink_v3_hero', [
              HERO_CENTER[0] + 0.14,
              HERO_CENTER[1] + 0.22,
              HERO_CENTER[2],
            ])
          }
        >
          {/* 1. Billet-Milled Flat Chassis Bus, Dorsal Argon Tanks & Hall Ion Thruster */}
          <DraftingMesh
            geometry={heroSatCad.chassisMetallicGeo}
            fillHex={steelBusTint}
            finish="machined_steel"
            outlineHex={isHeroHi ? palette.primary : palette.outlineInk}
            creaseHex={palette.creaseInk}
            outlineThicknessPx={isHeroHi ? 1.85 : 1.35}
          />

          {/* 2. Dual Ku/Ka Phased-Array Panels + Cantilevered D2C LTE Array + 4 OISL Laser Turrets */}
          <DraftingMesh
            geometry={heroSatCad.phasedArrayAndOpticsGeo}
            fillHex={darkArrayTint}
            finish="carbon_tps"
            outlineHex={isHeroHi ? palette.primary : palette.outlineInk}
            creaseHex={palette.borderStrong}
            outlineThicknessPx={isHeroHi ? 1.75 : 1.25}
          />

          {/* 3. Towering Deployed Twin Roll-Out Solar Array (ROSA) Photovoltaic Wings */}
          <DraftingMesh
            geometry={heroSatCad.solarWingBlanketGeo}
            fillHex={palette.primary}
            finish="anodized"
            outlineHex={isHeroHi ? palette.warning : palette.outlineInk}
            creaseHex={palette.primarySoft}
            outlineThicknessPx={isHeroHi ? 1.85 : 1.3}
          />

          {/* 4. Fine V-Yoke Deployment Hinge Trusses & Mast Booms (outline:false per A-12) */}
          <DraftingMesh
            geometry={heroSatCad.fineBoomTrussGeo}
            fillHex={palette.inkSecondary}
            finish="machined_steel"
            outlineHex={palette.outlineInk}
            creaseHex={palette.outlineInk}
            outline={false}
            creases={false}
          />

          {/* 5. Crisp Photovoltaic Cell Matrix & Phased-Array Aperture Rulings */}
          <TechnicalSeamLines
            positions={heroSatCad.seamPositions}
            colorHex={palette.primarySoft}
            linewidthPx={0.95}
            opacity={0.84}
          />

          {/* 6. 4 Optical Inter-Satellite Laser Link (OISL) Vector Beams from Corner Turrets */}
          <TechnicalSeamLines
            positions={heroLaserRays}
            colorHex={palette.profit}
            linewidthPx={1.25}
            opacity={0.88}
            dashed={true}
            dashSize={0.14}
            gapSize={0.09}
          />
        </group>

        {/* Crisp 1px Leader Stems Pointing Each Subsystem Tag to Its Exact 3D Mechanical Part */}
        <TechnicalSeamLines
          positions={heroSubsystemLeaderStems}
          colorHex={palette.inkMuted}
          linewidthPx={1.0}
          opacity={0.78}
        />

        {/* Subsystem Micro-Callout Tags cleanly positioned outside the 3D Solar Wings (Zero Overlap) */}
        <SceneHtmlAnchor position={[-1.72, 0.92, 0.8]}>
          <div
            style={{
              padding: '2px 6px',
              fontSize: 9.5,
              fontWeight: 600,
              color: palette.inkSecondary,
              backgroundColor: palette.surfaceBg,
              border: `1px solid ${palette.borderStrong}`,
              borderRadius: palette.cardRadiusPx > 0 ? 3 : 0,
              whiteSpace: 'nowrap',
            }}
          >
            4× OISL 硅光星间激光终端
          </div>
        </SceneHtmlAnchor>

        <SceneHtmlAnchor position={[2.08, -0.18, 0.8]}>
          <div
            style={{
              padding: '2px 6px',
              fontSize: 9.5,
              fontWeight: 600,
              color: palette.primary,
              backgroundColor: palette.surfaceBg,
              border: `1px solid ${palette.borderStrong}`,
              borderRadius: palette.cardRadiusPx > 0 ? 3 : 0,
              whiteSpace: 'nowrap',
            }}
          >
            双翼卷展 ROSA 太阳翼阵列
          </div>
        </SceneHtmlAnchor>

        <SceneHtmlAnchor position={[0.85, -1.82, 0.8]}>
          <div
            style={{
              padding: '2px 6px',
              fontSize: 9.5,
              fontWeight: 600,
              color: palette.inkSecondary,
              backgroundColor: palette.surfaceBg,
              border: `1px solid ${palette.borderStrong}`,
              borderRadius: palette.cardRadiusPx > 0 ? 3 : 0,
              whiteSpace: 'nowrap',
            }}
          >
            1 Tbps 相控阵 + D2C 手机直连 + 氩电推
          </div>
        </SceneHtmlAnchor>

        {/* Razor-Sharp Native DOM Engineering Telemetry Dossier Card */}
        <SceneHtmlAnchor position={[0.14, -3.05, 0.9]}>
          <div
            style={{
              width: 268,
              padding: '5px 9px',
              backgroundColor: palette.surfaceBg,
              border: `1px solid ${palette.primary}`,
              borderTop: `2.5px solid ${palette.primary}`,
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
              }}
            >
              STARLINK V3 SPACECRAFT · ~2,000 kg
            </div>
            <div
              className="tabular-nums-mono"
              style={{
                fontSize: 9.5,
                fontWeight: 700,
                color: palette.primary,
                lineHeight: 1.2,
                whiteSpace: 'nowrap',
              }}
            >
              在轨活跃星: {Math.round(satCountRaw).toLocaleString('en-US')} 颗 · 覆盖 {subsM.toFixed(2)}M 户
            </div>
            <div
              style={{
                fontSize: 9.5,
                color: palette.inkMuted,
                lineHeight: 1.2,
                whiteSpace: 'nowrap',
              }}
            >
              沙盘联动：随右屏订阅户与发射频次滑块实时更新密度
            </div>
          </div>
        </SceneHtmlAnchor>
      </group>
    </group>
  );
};

import { MixueUrbanTerrain3D } from './mixueUrbanAndRetail3D.js';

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
}> = ({ spec, bindings, palette, hoveredId, onHoverTelemetry, onFireDrill }) => {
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
  const totalCells = cols * rows;

  useEffect(() => {
    const mesh = instRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    let idx = 0;

    zones.forEach((zone, zi) => {
      const fillRatio = Math.min(1.15, Math.max(0.05, zone.activeStores / zone.ceiling));
      const litCells = Math.max(2, Math.min(totalCells, Math.round(totalCells * Math.min(1, fillRatio))));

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
          dummy.scale.set(1, h, 1);
          dummy.updateMatrix();
          mesh.setMatrixAt(idx, dummy.matrix);

          if (!isLit) {
            color.set(palette.border);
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
  }, [zones, palette, totalCells]);

  useEffect(() => {
    return () => {
      baseSlabGeo.dispose();
      zonePlateGeo.dispose();
      ceilingFrameGeo.dispose();
      pillarGeo.dispose();
    };
  }, [baseSlabGeo, zonePlateGeo, ceilingFrameGeo, pillarGeo]);

  const toWorld = (lx: number, ly: number, lz: number): readonly [number, number, number] => {
    const v = new THREE.Vector3(lx, ly - 1.2, lz).applyAxisAngle(S1_Y_AXIS, -0.58);
    return [Number(v.x.toFixed(3)), Number(v.y.toFixed(3)), Number(v.z.toFixed(3))];
  };

  const emitZoneHover = (zIdx: number, e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const z = zones[Math.max(0, Math.min(zones.length - 1, zIdx))]!;
    onHoverTelemetry?.({
      id: z.id,
      title: z.title,
      subtitle: z.subtitle,
      metricText: `在营 ${Math.round(z.activeStores).toLocaleString()} 家 / 上限 ${z.ceiling.toLocaleString()} 家`,
      badgeText: `渗透率 ${((z.activeStores / z.ceiling) * 100).toFixed(1)}%`,
      targetLayer: 'S2',
      drilldownHint: SPATIAL_DRILLDOWN_HINT_BY_LAYER.S1,
      worldFocusPoint: toWorld(z.xCenter, 1.45, 0),
    });
  };

  return (
    <group position={[0, -1.2, 0]}>
      <DraftingMesh
        geometry={baseSlabGeo}
        position={[0, 0, 0]}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.creaseInk}
        onPointerOver={(e) => emitZoneHover(1, e)}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHoverTelemetry?.(null);
        }}
        onClick={(e) => onFireDrill(e, 's1_terrain_base', toWorld(0, 0.8, 0))}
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
              outlineThicknessPx={isHi ? 1.85 : 1.25}
              onPointerOver={(e) => emitZoneHover(zi, e)}
              onPointerOut={(e) => {
                e.stopPropagation();
                onHoverTelemetry?.(null);
              }}
              onClick={(e) => onFireDrill(e, z.id, toWorld(z.xCenter, 1.45, 0))}
            />
            <DraftingMesh
              geometry={ceilingFrameGeo}
              position={[z.xCenter, 0.36 + z.maxH / 2, 0]}
              scale={[1, z.maxH / 4.2, 1]}
              fillHex={palette.surfaceBg}
              outlineHex={palette.gridLine}
              creaseHex={palette.gridLine}
              outline={false}
              opacity={0.08}
              onPointerOver={(e) => emitZoneHover(zi, e)}
              onPointerOut={(e) => {
                e.stopPropagation();
                onHoverTelemetry?.(null);
              }}
              onClick={(e) => onFireDrill(e, z.id, toWorld(z.xCenter, 1.45, 0))}
            />
          </React.Fragment>
        );
      })}

      <instancedMesh
        ref={instRef}
        args={[pillarGeo, undefined, 240]}
        frustumCulled={false}
        onPointerOver={(e) => emitZoneHover(Math.floor((e.instanceId ?? 0) / totalCells), e)}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHoverTelemetry?.(null);
        }}
        onClick={(e) => {
          const zIdx = Math.max(
            0,
            Math.min(zones.length - 1, Math.floor((e.instanceId ?? 0) / totalCells)),
          );
          onFireDrill(e, zones[zIdx]!.id, toWorld(zones[zIdx]!.xCenter, 1.45, 0));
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
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverTelemetry?.({
                id: podId,
                title: `算力拓扑节点 #${idx + 1}`,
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
