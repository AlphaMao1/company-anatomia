import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { z } from 'zod';
import { S5ScalingSceneSchema } from '../../../src/schema/scene.js';
import { ThemePalette } from '../../lib/colorTokens.js';
import { DraftingMesh } from '../materials/DraftingMesh.js';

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
}

/**
 * Bartosz Ciechanowski-grade Mechanical Turnaround Loop & Multi-Asset `vintage()` Cohort Pools (B-01):
 * - `fleet_turnaround_and_vintage_pool_3d`: Closed orbital booster turnaround track + 3-asset `vintage()`
 *   depreciation cohort reservoirs (Satellites / AI GPU / Space Facilities);
 * - `city_tier_expansion_grid_3d`: Lagged payback store-opening flywheel gear + 6-Factory / 31+9 Cold-Chain
 *   `vintage()` cohort reservoirs;
 * - Projects interactive S6 drilldown hotspots to 2D viewport UVs for the 4-corner industrial aiming reticle
 *   and 1-click 450ms Blueprint Morph transition!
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

  // Deterministic 3D anchor coordinates for each drilldown hotspot
  const hotspotAnchors3D = useMemo(() => {
    const map = new Map<string, [number, number, number]>();
    const count = spec.drilldown_hotspots.length;
    const presetCoords: Array<[number, number, number]> = isAerospace
      ? [
          [-3.8, 1.1, 1.2], // Booster turnaround ring
          [1.4, 1.8, -1.2], // Satellite vintage pool
          [-3.8, 0.4, -1.8], // Raptor bay
          [4.2, 2.1, 0.8], // 1GW Colossus GPU pool
        ]
      : [
          [-3.2, 1.25, 0.6], // Store format flywheel
          [2.8, 1.45, 0.4], // Single cup & factory pool
        ];

    spec.drilldown_hotspots.forEach((hs, idx) => {
      const fallback: [number, number, number] = [
        -3.5 + (idx / Math.max(1, count - 1)) * 7.0,
        1.2,
        0,
      ];
      map.set(hs.hotspot_id, presetCoords[idx] ?? fallback);
    });
    return map;
  }, [spec.drilldown_hotspots, isAerospace]);

  useFrame((_, delta) => {
    if (animateIdle && wheelRef.current) {
      wheelRef.current.rotation.y += delta * cadenceSpeed;
    }

    const tmp = new THREE.Vector3();
    const out: ProjectedDrilldownHotspot[] = [];
    for (const hs of spec.drilldown_hotspots) {
      const p3 = hotspotAnchors3D.get(hs.hotspot_id);
      if (!p3) continue;
      tmp.set(p3[0], p3[1], p3[2]);
      // Apply root group transform (rotation Y = -0.46, position Y = -0.6)
      tmp.applyEuler(new THREE.Euler(0, -0.46, 0));
      tmp.y -= 0.6;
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

  // Compute live vintage() D&A pool heights
  const pools = useMemo(() => {
    if (isAerospace) {
      const satDa = bindings.satellite_vintage_da_b ?? 3.8;
      const gpuDa = bindings.gpu_vintage_da_b ?? 8.2;
      const facDa = bindings.space_facilities_vintage_da_b ?? 1.6;
      return [
        { id: 'sat', x: 1.4, z: -1.4, h: Math.min(4.2, Math.max(0.35, satDa * 0.26)), color: palette.primary },
        { id: 'gpu', x: 4.1, z: 0.7, h: Math.min(4.6, Math.max(0.4, gpuDa * 0.18)), color: palette.warning },
        { id: 'fac', x: 1.5, z: 1.9, h: Math.min(3.4, Math.max(0.3, facDa * 0.45)), color: palette.profit },
      ];
    }
    const facYi = bindings.factory_vintage_da_yi ?? 4.6;
    const coldYi = bindings.cold_chain_vintage_da_yi ?? 2.1;
    return [
      { id: 'daka_factories', x: 1.8, z: -1.1, h: Math.min(4.0, Math.max(0.45, facYi * 0.34)), color: palette.primary },
      { id: 'shangdao_coldchain', x: 4.1, z: 1.0, h: Math.min(3.6, Math.max(0.35, coldYi * 0.45)), color: palette.profit },
    ];
  }, [isAerospace, bindings, palette]);

  const tokenCount = useMemo(() => {
    if (isAerospace) {
      return Math.max(3, Math.min(16, Math.round((bindings.active_fleet_boosters ?? 22) / 2.5)));
    }
    return Math.max(4, Math.min(16, Math.round((bindings.global_active_stores ?? 64000) / 6500)));
  }, [isAerospace, bindings]);

  return (
    <group position={[0, -0.6, 0]} rotation={[0, -0.46, 0]}>
      {/* Unified Drafting Datum Base */}
      <DraftingMesh
        geometry={basePlateGeo}
        position={[0, -0.15, 0]}
        fillHex={palette.surfaceBg}
        outlineHex={palette.outlineInk}
        creaseHex={palette.gridLine}
      />

      {/* Left Mechanical Turnaround / Lagged Expansion Flywheel Ring */}
      <group position={[-3.4, 0.32, 0]}>
        <DraftingMesh
          geometry={ringTrackGeo}
          rotation={[Math.PI / 2, 0, 0]}
          fillHex={palette.subtleBg}
          outlineHex={palette.outlineInk}
          creaseHex={palette.creaseInk}
        />

        <group ref={wheelRef}>
          {Array.from({ length: tokenCount }).map((_, ti) => {
            const ang = (ti / tokenCount) * Math.PI * 2;
            const rx = Math.cos(ang) * 2.35;
            const rz = Math.sin(ang) * 2.35;
            return (
              <DraftingMesh
                key={ti}
                geometry={tokenCylGeo}
                position={[rx, 0.55, rz]}
                scale={isAerospace ? [1, 1, 1] : [1.3, 0.65, 1.3]}
                fillHex={ti % 3 === 0 ? palette.primary : palette.profit}
                outlineHex={palette.outlineInk}
                creaseHex={palette.creaseInk}
              />
            );
          })}
        </group>
      </group>

      {/* Right Multi-Asset vintage() Depreciation Cohort Reservoirs */}
      {pools.map((p) => (
        <group key={p.id} position={[p.x, 0, p.z]}>
          <DraftingMesh
            geometry={poolBasinGeo}
            position={[0, 0.11, 0]}
            fillHex={palette.subtleBg}
            outlineHex={palette.outlineInk}
            creaseHex={palette.creaseInk}
          />
          <DraftingMesh
            geometry={cohortSlabGeo}
            position={[0, 0.22 + p.h / 2, 0]}
            scale={[1, p.h, 1]}
            fillHex={p.color}
            outlineHex={palette.outlineInk}
            creaseHex={palette.creaseInk}
          />
        </group>
      ))}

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
            onPointerOver={() => onHoverHotspot(hs.hotspot_id)}
            onPointerOut={() => onHoverHotspot(null)}
            onClick={(e) => {
              e.stopPropagation();
              onTriggerDrilldown(hs.target_s6_capsule_id);
            }}
          />
        );
      })}
    </group>
  );
};
