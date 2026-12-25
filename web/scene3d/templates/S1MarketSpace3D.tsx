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

import { MixueUrbanTerrain3D } from './mixueUrbanAndRetail3D.js';

const CityTierDensityTerrainScene: React.FC<{
  readonly bindings: Readonly<Record<string, number>>;
  readonly palette: ThemePalette;
}> = ({ bindings, palette }) => (
  <MixueUrbanTerrain3D bindings={bindings} palette={palette} />
);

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
