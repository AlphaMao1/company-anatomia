import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { ThreeEvent, useThree } from '@react-three/fiber';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import {
  buildAveragedNormalsAttribute,
  createInvertedHullMaterial,
  updateInvertedHullUniforms,
} from './invertedHull.js';
import { buildCreaseLineSegments2 } from './creaseLines.js';
import {
  createDraftingPaperMaterial,
  DraftingFinish,
} from './draftingPaperMat.js';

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
  /** Calibrated Bartosz technical finish ('paper' | 'machined_steel' | 'anodized' | 'carbon_tps') */
  readonly finish?: DraftingFinish;
  /** Optional sRGB CanvasTexture (e.g. cartographic globe map) shaded with orthographic limb roll-off */
  readonly map?: THREE.Texture | null;
  /** Optional explicit CAD panel seams / weld rings / stringers (`[x1,y1,z1, x2,y2,z2, ...]`) */
  readonly seamPositions?: Float32Array | null;
  readonly seamColorHex?: string;
  readonly seamLinewidthPx?: number;
  readonly seamOpacity?: number;
  readonly onPointerOver?: (e: ThreeEvent<PointerEvent>) => void;
  readonly onPointerMove?: (e: ThreeEvent<PointerEvent>) => void;
  readonly onPointerOut?: (e: ThreeEvent<PointerEvent>) => void;
  readonly onClick?: (e: ThreeEvent<MouseEvent>) => void;
}

/**
 * Unified orthographic ink-line 3D part primitive:
 * Renders matte technical fill + welded-normal Inverted-Hull back-face silhouette + LineSegments2 crease & panel seam lines.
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
  finish = 'paper',
  map = null,
  seamPositions = null,
  seamColorHex,
  seamLinewidthPx = 0.95,
  seamOpacity = 0.78,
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
        finish,
        map,
      }),
    [fillHex, hatchColorHex, hatched, opacity, finish, map],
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
    const b = buildCreaseLineSegments2({
      geometry: preparedGeometry,
      colorHex: creaseHex,
      linewidthCssPx: Math.max(0.9, outlineThicknessPx * 0.85),
      thresholdAngleDeg: creaseAngleDeg,
      viewportWidth: size.width,
      viewportHeight: size.height,
      opacity: opacity * 0.82,
    });
    b.lineObject.raycast = () => {};
    return b;
  }, [creases, preparedGeometry, creaseHex, outlineThicknessPx, creaseAngleDeg]);

  const seamBundle = useMemo(() => {
    if (!seamPositions || seamPositions.length < 6) return null;
    const lineGeo = new LineSegmentsGeometry();
    lineGeo.setPositions(seamPositions);
    const lineMat = new LineMaterial({
      color: new THREE.Color(seamColorHex ?? creaseHex).getHex(),
      linewidth: seamLinewidthPx,
      worldUnits: false,
      transparent: opacity * seamOpacity < 1,
      opacity: opacity * seamOpacity,
      resolution: new THREE.Vector2(
        Math.max(1, size.width),
        Math.max(1, size.height),
      ),
    });
    const lineObj = new LineSegments2(lineGeo, lineMat);
    lineObj.computeLineDistances();
    lineObj.raycast = () => {};
    return {
      lineObj,
      lineGeo,
      lineMat,
      dispose: () => {
        lineGeo.dispose();
        lineMat.dispose();
      },
    };
  }, [seamPositions, seamColorHex, creaseHex, seamLinewidthPx, opacity, seamOpacity]);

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
    if (seamBundle) {
      seamBundle.lineMat.resolution.set(
        Math.max(1, size.width),
        Math.max(1, size.height),
      );
      seamBundle.lineMat.color.set(seamColorHex ?? creaseHex);
    }
  }, [seamBundle, size.width, size.height, seamColorHex, creaseHex]);

  useEffect(() => {
    return () => {
      preparedGeometry.dispose();
      fillMat.dispose();
      hullMat.dispose();
      creaseBundle?.dispose();
      seamBundle?.dispose();
    };
  }, [preparedGeometry, fillMat, hullMat, creaseBundle, seamBundle]);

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
      {outline && <mesh geometry={preparedGeometry} material={hullMat} raycast={() => null} />}
      {creaseBundle && <primitive object={creaseBundle.lineObject} />}
      {seamBundle && <primitive object={seamBundle.lineObj} />}
    </group>
  );
};

export interface TechnicalSeamLinesProps {
  readonly positions: Float32Array;
  readonly colorHex: string;
  readonly linewidthPx?: number;
  readonly opacity?: number;
  readonly dashed?: boolean;
  readonly dashSize?: number;
  readonly gapSize?: number;
  readonly position?: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number];
  readonly scale?: readonly [number, number, number] | number;
}

/**
 * Standalone constant-pixel architectural & CAD seam line primitive (`LineSegments2`, zero outline bloat).
 */
export const TechnicalSeamLines: React.FC<TechnicalSeamLinesProps> = ({
  positions,
  colorHex,
  linewidthPx = 1.0,
  opacity = 0.85,
  dashed = false,
  dashSize = 0.16,
  gapSize = 0.1,
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = 1,
}) => {
  const size = useThree((s) => s.size);

  const bundle = useMemo(() => {
    const lineGeo = new LineSegmentsGeometry();
    const safePositions =
      positions.length >= 6 ? positions : new Float32Array([0, 0, 0, 0, 0, 0]);
    lineGeo.setPositions(safePositions);
    const lineMat = new LineMaterial({
      color: new THREE.Color(colorHex).getHex(),
      linewidth: linewidthPx,
      worldUnits: false,
      dashed,
      dashSize,
      gapSize,
      transparent: opacity < 1,
      opacity,
      resolution: new THREE.Vector2(
        Math.max(1, size.width),
        Math.max(1, size.height),
      ),
    });
    const lineObj = new LineSegments2(lineGeo, lineMat);
    lineObj.computeLineDistances();
    lineObj.raycast = () => {};
    return {
      lineObj,
      dispose: () => {
        lineGeo.dispose();
        lineMat.dispose();
      },
      lineMat,
    };
  }, [positions, colorHex, linewidthPx, opacity, dashed, dashSize, gapSize]);

  useEffect(() => {
    bundle.lineMat.resolution.set(Math.max(1, size.width), Math.max(1, size.height));
    bundle.lineMat.color.set(colorHex);
  }, [bundle, size.width, size.height, colorHex]);

  useEffect(() => {
    return () => bundle.dispose();
  }, [bundle]);

  const scaleVec: [number, number, number] =
    typeof scale === 'number' ? [scale, scale, scale] : [scale[0], scale[1], scale[2]];

  return (
    <group
      position={[position[0], position[1], position[2]]}
      rotation={[rotation[0], rotation[1], rotation[2]]}
      scale={scaleVec}
    >
      <primitive object={bundle.lineObj} />
    </group>
  );
};
