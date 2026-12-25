import * as THREE from 'three';

/**
 * Inverted-Hull constant-CSS-pixel outline system with averaged position-welded normals (A-12, B-01):
 * 1. `buildAveragedNormalsAttribute(geometry)`: welds shared vertex positions and averages their face/vertex
 *    normals into custom attribute `aAvgNormal` so 90° hard-edge corners NEVER split or gap when extruded!
 * 2. Clip-space extrusion shader offsets back-facing vertices by `uThicknessPx * 2.0 / uResolution * gl_Position.w`
 *    so outline stroke remains strictly constant in CSS pixels across all orthographic zoom levels.
 * 3. Supports per-part `outline: false` switch on fine struts/antennas so thin parts are never swallowed.
 */

export function buildAveragedNormalsAttribute(
  geometry: THREE.BufferGeometry,
  weldEpsilon: number = 1e-4,
): THREE.BufferGeometry {
  if (geometry.getAttribute('aAvgNormal')) {
    return geometry;
  }

  if (!geometry.getAttribute('normal')) {
    geometry.computeVertexNormals();
  }

  const posAttr = geometry.getAttribute('position');
  const normAttr = geometry.getAttribute('normal');
  if (!posAttr || !normAttr) return geometry;

  const invEps = 1 / Math.max(1e-7, weldEpsilon);
  const accum = new Map<string, [number, number, number]>();
  const count = posAttr.count;
  const keys = new Array<string>(count);

  for (let i = 0; i < count; i++) {
    const qx = Math.round(posAttr.getX(i) * invEps);
    const qy = Math.round(posAttr.getY(i) * invEps);
    const qz = Math.round(posAttr.getZ(i) * invEps);
    const key = `${qx},${qy},${qz}`;
    keys[i] = key;

    const nx = normAttr.getX(i);
    const ny = normAttr.getY(i);
    const nz = normAttr.getZ(i);

    const bucket = accum.get(key);
    if (bucket) {
      bucket[0] += nx;
      bucket[1] += ny;
      bucket[2] += nz;
    } else {
      accum.set(key, [nx, ny, nz]);
    }
  }

  // Normalize each welded normal bucket
  for (const bucket of accum.values()) {
    const len = Math.hypot(bucket[0], bucket[1], bucket[2]);
    if (len > 1e-9) {
      bucket[0] /= len;
      bucket[1] /= len;
      bucket[2] /= len;
    } else {
      bucket[0] = 0;
      bucket[1] = 1;
      bucket[2] = 0;
    }
  }

  const avgArray = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const b = accum.get(keys[i]!)!;
    avgArray[i * 3] = b[0];
    avgArray[i * 3 + 1] = b[1];
    avgArray[i * 3 + 2] = b[2];
  }

  geometry.setAttribute('aAvgNormal', new THREE.BufferAttribute(avgArray, 3));
  return geometry;
}

const INVERTED_HULL_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aAvgNormal;
  uniform float uThicknessPx;
  uniform vec2 uResolution;

  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vec4 clipPos = projectionMatrix * mvPos;

    vec3 viewNormal = normalize(normalMatrix * aAvgNormal);
    vec4 clipNormal = projectionMatrix * vec4(viewNormal, 0.0);

    vec2 ndcDir = clipNormal.xy;
    float ndcLen = length(ndcDir);
    if (ndcLen > 1e-5) {
      ndcDir /= ndcLen;
    } else {
      ndcDir = vec2(0.0, 0.0);
    }

    vec2 safeRes = max(uResolution, vec2(1.0, 1.0));
    vec2 pixelOffsetNdc = ndcDir * (uThicknessPx * 2.0 / safeRes);
    clipPos.xy += pixelOffsetNdc * clipPos.w;
    // Slight depth bias prevents z-fighting on coplanar silhouettes
    clipPos.z += 0.00015 * clipPos.w;

    gl_Position = clipPos;
  }
`;

const INVERTED_HULL_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uOutlineColor;
  uniform float uOpacity;

  void main() {
    gl_FragColor = vec4(uOutlineColor, uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface InvertedHullMaterialOptions {
  readonly colorHex: string;
  readonly thicknessCssPx?: number;
  readonly viewportWidth?: number;
  readonly viewportHeight?: number;
  readonly opacity?: number;
}

export function createInvertedHullMaterial(
  options: InvertedHullMaterialOptions,
): THREE.ShaderMaterial {
  const color = new THREE.Color(options.colorHex);
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: (options.opacity ?? 1) < 1,
    depthWrite: true,
    depthTest: true,
    uniforms: {
      uOutlineColor: { value: color },
      uThicknessPx: { value: options.thicknessCssPx ?? 1.25 },
      uResolution: {
        value: new THREE.Vector2(
          options.viewportWidth ?? 1024,
          options.viewportHeight ?? 600,
        ),
      },
      uOpacity: { value: options.opacity ?? 1.0 },
    },
    vertexShader: INVERTED_HULL_VERTEX_SHADER,
    fragmentShader: INVERTED_HULL_FRAGMENT_SHADER,
  });
}

export function updateInvertedHullUniforms(
  mat: THREE.ShaderMaterial,
  colorHex: string,
  widthCssPx: number,
  heightCssPx: number,
  thicknessCssPx: number = 1.25,
): void {
  if (mat.uniforms.uOutlineColor) {
    (mat.uniforms.uOutlineColor.value as THREE.Color).set(colorHex);
  }
  if (mat.uniforms.uThicknessPx) {
    mat.uniforms.uThicknessPx.value = thicknessCssPx;
  }
  if (mat.uniforms.uResolution) {
    (mat.uniforms.uResolution.value as THREE.Vector2).set(
      Math.max(1, widthCssPx),
      Math.max(1, heightCssPx),
    );
  }
}
