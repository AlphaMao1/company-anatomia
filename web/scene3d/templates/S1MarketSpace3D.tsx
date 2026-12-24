import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { S1MarketSceneSchema } from '../../../src/schema/scene.js';
import { z } from 'zod';
import { ThemePalette } from '../../lib/colorTokens.js';
import { DraftingMesh } from '../materials/DraftingMesh.js';

type S1SceneSpec = z.infer<typeof S1MarketSceneSchema>;

export interface S1MarketSpace3DProps {
  readonly spec: S1SceneSpec;
  readonly bindings: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
  readonly animateIdle: boolean;
}

export const S1MarketSpace3D: React.FC<S1MarketSpace3DProps> = ({
  spec,
  bindings,
  palette,
  animateIdle,
}) => {
  const rootRef = useRef<THREE.Group | null>(null);

  useFrame((_, delta) => {
    if (!animateIdle || !spec.template_params.continuous_idle_rotation || !rootRef.current) {
      return;
    }
    rootRef.current.rotation.y += delta * 0.14;
  });

  if (spec.template_id === 'orbital_globe_shells_3d') {
    return (
      <group ref={rootRef}>
        <OrbitalGlobeShellsScene bindings={bindings} palette={palette} />
      </group>
    );
  }

  if (spec.template_id === 'city_tier_density_terrain_3d') {
    return (
      <group ref={rootRef} rotation={[0, -0.58, 0]}>
        <CityTierDensityTerrainScene bindings={bindings} palette={palette} />
      </group>
    );
  }

  return (
    <group ref={rootRef} rotation={[0, -0.6, 0]}>
      <ComputeGridTopologyScene bindings={bindings} palette={palette} />
    </group>
  );
};

const OrbitalGlobeShellsScene: React.FC<{
  readonly bindings: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
}> = ({ bindings, palette }) => {
  const satCountRaw = bindings.leo_satellite_cloud_density ?? 9500;
  const subsM = bindings.subscriber_beam_coverage_m ?? 13.6;

  // Map 1,000..45,000 active satellites cleanly to 80..900 crisp instanced flat-panel satellites
  const activeInstances = Math.max(48, Math.min(900, Math.round(satCountRaw / 36)));
  const beamCount = Math.max(6, Math.min(28, Math.round(subsM / 1.6)));

  const sphereGeo = useMemo(() => new THREE.SphereGeometry(3.5, 32, 24), []);
  const polarCapGeo = useMemo(() => new THREE.CylinderGeometry(1.9, 2.2, 0.16, 24), []);
  const shellInnerGeo = useMemo(() => new THREE.TorusGeometry(4.45, 0.025, 8, 96), []);
  const shellOuterGeo = useMemo(() => new THREE.TorusGeometry(5.25, 0.022, 8, 110), []);
  const satBodyGeo = useMemo(() => new THREE.BoxGeometry(0.16, 0.035, 0.09), []);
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

  return (
    <group>
      {/* Drafting Matte Earth Core */}
      <DraftingMesh
        geometry={sphereGeo}
        fillHex={palette.subtleBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.gridLine}
        creases={false}
        outlineThicknessPx={1.35}
      />
      <DraftingMesh
        geometry={polarCapGeo}
        position={[0, 3.36, 0]}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.creaseInk}
        outline={false}
      />

      {/* Walker-Delta 340km & 550km Orbital Altitude Shells (outline:false thin technical rings) */}
      {orbitalInclinations.map((rot, idx) => (
        <React.Fragment key={idx}>
          <DraftingMesh
            geometry={shellInnerGeo}
            rotation={rot}
            fillHex={palette.primary}
            outlineHex={palette.primary}
            creaseHex={palette.primary}
            outline={false}
            creases={false}
            opacity={0.55}
          />
          <DraftingMesh
            geometry={shellOuterGeo}
            rotation={[rot[0] * 0.82, rot[1] + 0.4, rot[2]]}
            fillHex={palette.inkMuted}
            outlineHex={palette.inkMuted}
            creaseHex={palette.inkMuted}
            outline={false}
            creases={false}
            opacity={0.38}
          />
        </React.Fragment>
      ))}

      {/* Instanced Active LEO Satellite Constellation */}
      <instancedMesh
        ref={instMeshRef}
        args={[satBodyGeo, undefined, 900]}
        frustumCulled={false}
      >
        <meshBasicMaterial color={palette.primary} />
      </instancedMesh>

      {/* Subscriber Downlink Coverage Cones */}
      {beams.map((bm, bi) => (
        <mesh key={bi} geometry={beamConeGeo} position={bm.pos} rotation={bm.rot}>
          <meshBasicMaterial
            color={palette.profit}
            transparent
            opacity={0.18}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
};

const CityTierDensityTerrainScene: React.FC<{
  readonly bindings: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
}> = ({ bindings, palette }) => {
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
        id: 'tier12',
        xCenter: -4.0,
        activeStores: tier12,
        ceiling: 33000,
        maxH: 3.4,
      },
      {
        id: 'tier3_township',
        xCenter: 0.0,
        activeStores: tier3,
        ceiling: 55000,
        maxH: 4.1,
      },
      {
        id: 'overseas_17',
        xCenter: 4.0,
        activeStores: overseas,
        ceiling: 16000,
        maxH: 2.9,
      },
    ],
    [tier12, tier3, overseas],
  );

  useEffect(() => {
    const mesh = instRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    let idx = 0;

    zones.forEach((zone, zi) => {
      const fillRatio = Math.min(1.15, Math.max(0.05, zone.activeStores / zone.ceiling));
      const cols = 6;
      const rows = 11;
      const totalCells = cols * rows;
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
  }, [zones, palette]);

  useEffect(() => {
    return () => {
      baseSlabGeo.dispose();
      zonePlateGeo.dispose();
      ceilingFrameGeo.dispose();
      pillarGeo.dispose();
    };
  }, [baseSlabGeo, zonePlateGeo, ceilingFrameGeo, pillarGeo]);

  return (
    <group position={[0, -1.2, 0]}>
      {/* Isometric Survey Datum Base */}
      <DraftingMesh
        geometry={baseSlabGeo}
        position={[0, 0, 0]}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.creaseInk}
      />

      {zones.map((z) => (
        <React.Fragment key={z.id}>
          <DraftingMesh
            geometry={zonePlateGeo}
            position={[z.xCenter, 0.24, 0]}
            fillHex={palette.subtleBg}
            outlineHex={palette.outlineInk}
            creaseHex={palette.gridLine}
          />
          {/* Transparent Wireframe SAM Capacity Envelope */}
          <DraftingMesh
            geometry={ceilingFrameGeo}
            position={[z.xCenter, 0.36 + z.maxH / 2, 0]}
            scale={[1, z.maxH / 4.2, 1]}
            fillHex={palette.surfaceBg}
            outlineHex={palette.gridLine}
            creaseHex={palette.gridLine}
            outline={false}
            opacity={0.08}
          />
        </React.Fragment>
      ))}

      <instancedMesh
        ref={instRef}
        args={[pillarGeo, undefined, 240]}
        frustumCulled={false}
      >
        <meshLambertMaterial />
      </instancedMesh>
    </group>
  );
};

const ComputeGridTopologyScene: React.FC<{
  readonly bindings: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
}> = ({ palette }) => {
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
      />
      {pods.map((pos, idx) => (
        <DraftingMesh
          key={idx}
          geometry={podGeo}
          position={pos}
          fillHex={idx === 4 ? palette.primary : palette.subtleBg}
          outlineHex={palette.outlineInk}
          creaseHex={palette.creaseInk}
        />
      ))}
    </group>
  );
};
