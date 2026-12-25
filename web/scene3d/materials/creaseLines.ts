import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';

/**
 * Constant-pixel-width internal crease line generator using `LineSegments2 + LineMaterial` (A-12, B-01).
 */

export interface CreaseLineOptions {
  readonly geometry: THREE.BufferGeometry;
  readonly colorHex: string;
  readonly linewidthCssPx?: number;
  readonly thresholdAngleDeg?: number;
  readonly viewportWidth?: number;
  readonly viewportHeight?: number;
  readonly opacity?: number;
}

export function buildCreaseLineSegments2(options: CreaseLineOptions): {
  readonly lineObject: LineSegments2;
  readonly lineGeometry: LineSegmentsGeometry;
  readonly lineMaterial: LineMaterial;
  readonly dispose: () => void;
} {
  const edges = new THREE.EdgesGeometry(
    options.geometry,
    options.thresholdAngleDeg ?? 28,
  );
  const posAttr = edges.getAttribute('position');
  const positions =
    posAttr && posAttr.array instanceof Float32Array
      ? posAttr.array
      : new Float32Array(0);

  const lineGeometry = new LineSegmentsGeometry();
  if (positions.length >= 6) {
    lineGeometry.setPositions(positions);
  } else {
    // Degenerate zero-length segment when smooth sphere has 0 sharp edges
    lineGeometry.setPositions(new Float32Array([0, 0, 0, 0, 0, 0]));
  }
  edges.dispose();

  const lineMaterial = new LineMaterial({
    color: new THREE.Color(options.colorHex).getHex(),
    linewidth: options.linewidthCssPx ?? 1.05,
    worldUnits: false,
    transparent: (options.opacity ?? 0.85) < 1,
    opacity: options.opacity ?? 0.85,
    resolution: new THREE.Vector2(
      Math.max(1, options.viewportWidth ?? 1024),
      Math.max(1, options.viewportHeight ?? 600),
    ),
  });

  const lineObject = new LineSegments2(lineGeometry, lineMaterial);
  lineObject.computeLineDistances();

  return {
    lineObject,
    lineGeometry,
    lineMaterial,
    dispose: () => {
      lineGeometry.dispose();
      lineMaterial.dispose();
    },
  };
}
