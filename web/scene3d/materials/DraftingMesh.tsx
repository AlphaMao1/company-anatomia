import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { ThreeEvent, useThree } from '@react-three/fiber';
import {
  buildAveragedNormalsAttribute,
  createInvertedHullMaterial,
  updateInvertedHullUniforms,
} from './invertedHull.js';
import { buildCreaseLineSegments2 } from './creaseLines.js';
import { createDraftingPaperMaterial } from './draftingPaperMat.js';

export interface DraftingMeshProps {
  readonly geometry: THREE.BufferGeometry;
  readonly position?: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number];
  readonly scale?: readonly [number, number, number] | number;
  readonly fillHex: string;
  readonly outlineHex: string;
  readonly creaseHex: string;
  /** Fine struts/antennas can pass outline={false} so Inverted-Hull doesn't swallow them (A-12) */
  readonly outline?: boolean;
  readonly creases?: boolean;
  readonly creaseAngleDeg?: number;
  readonly outlineThicknessPx?: number;
  readonly hatched?: boolean;
  readonly hatchColorHex?: string;
  readonly opacity?: number;
  readonly onPointerOver?: (e: ThreeEvent<PointerEvent>) => void;
  readonly onPointerMove?: (e: ThreeEvent<PointerEvent>) => void;
  readonly onPointerOut?: (e: ThreeEvent<PointerEvent>) => void;
  readonly onClick?: (e: ThreeEvent<MouseEvent>) => void;
}

/**
 * Unified orthographic ink-line 3D part primitive:
 * Renders matte paper fill + welded-normal Inverted-Hull back-face silhouette + LineSegments2 crease lines.
 */
export const DraftingMesh: React.FC<DraftingMeshProps> = ({
  geometry,
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = 1,
  fillHex,
  outlineHex,
  creaseHex,
  outline = true,
  creases = true,
  creaseAngleDeg = 28,
  outlineThicknessPx = 1.25,
  hatched = false,
  hatchColorHex,
  opacity = 1,
  onPointerOver,
  onPointerMove,
  onPointerOut,
  onClick,
}) => {
  const size = useThree((s) => s.size);

  const preparedGeometry = useMemo(() => {
    const cloned = geometry.clone();
    buildAveragedNormalsAttribute(cloned);
    return cloned;
  }, [geometry]);

  const fillMat = useMemo(
    () =>
      createDraftingPaperMaterial({
        baseColorHex: fillHex,
        hatchColorHex,
        hatched,
        opacity,
      }),
    [fillHex, hatchColorHex, hatched, opacity],
  );

  const hullMat = useMemo(
    () =>
      createInvertedHullMaterial({
        colorHex: outlineHex,
        thicknessCssPx: outlineThicknessPx,
        viewportWidth: size.width,
        viewportHeight: size.height,
        opacity,
      }),
    [outlineHex, outlineThicknessPx, opacity],
  );

  useEffect(() => {
    updateInvertedHullUniforms(
      hullMat,
      outlineHex,
      size.width,
      size.height,
      outlineThicknessPx,
    );
  }, [hullMat, outlineHex, size.width, size.height, outlineThicknessPx]);

  const creaseBundle = useMemo(() => {
    if (!creases) return null;
    return buildCreaseLineSegments2({
      geometry: preparedGeometry,
      colorHex: creaseHex,
      linewidthCssPx: Math.max(0.9, outlineThicknessPx * 0.85),
      thresholdAngleDeg: creaseAngleDeg,
      viewportWidth: size.width,
      viewportHeight: size.height,
      opacity: opacity * 0.82,
    });
  }, [creases, preparedGeometry, creaseHex, outlineThicknessPx, creaseAngleDeg]);

  useEffect(() => {
    if (creaseBundle) {
      creaseBundle.lineMaterial.resolution.set(
        Math.max(1, size.width),
        Math.max(1, size.height),
      );
      creaseBundle.lineMaterial.color.set(creaseHex);
    }
  }, [creaseBundle, size.width, size.height, creaseHex]);

  useEffect(() => {
    return () => {
      preparedGeometry.dispose();
      fillMat.dispose();
      hullMat.dispose();
      creaseBundle?.dispose();
    };
  }, [preparedGeometry, fillMat, hullMat, creaseBundle]);

  const scaleVec: [number, number, number] =
    typeof scale === 'number' ? [scale, scale, scale] : [scale[0], scale[1], scale[2]];

  return (
    <group
      position={[position[0], position[1], position[2]]}
      rotation={[rotation[0], rotation[1], rotation[2]]}
      scale={scaleVec}
    >
      <mesh
        geometry={preparedGeometry}
        material={fillMat}
        onPointerOver={onPointerOver}
        onPointerMove={onPointerMove}
        onPointerOut={onPointerOut}
        onClick={onClick}
      />
      {outline && <mesh geometry={preparedGeometry} material={hullMat} />}
      {creaseBundle && <primitive object={creaseBundle.lineObject} />}
    </group>
  );
};
