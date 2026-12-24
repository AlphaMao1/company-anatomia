import * as THREE from 'three';

/**
 * Bartosz Ciechanowski-grade technical drafting matte paper material (`NoToneMapping` + sRGB, B-01):
 * - Zero plastic specular highlights;
 * - Crisp directional ink-wash luminance ramp (`0.82 .. 1.02`) so orthographic faces clearly separate;
 * - Built-in screen-space 45° diagonal hatch option (`uHatched = 1.0`) for second-encoding expendable
 *   rocket stages, loss-making store formats, or constrained pools (A-23, B-03).
 */

const DRAFTING_PAPER_VERTEX = /* glsl */ `
  varying vec3 vViewNormal;
  varying vec3 vWorldPos;

  void main() {
    vViewNormal = normalize(normalMatrix * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const DRAFTING_PAPER_FRAGMENT = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uHatchColor;
  uniform float uOpacity;
  uniform float uHatched;

  varying vec3 vViewNormal;
  varying vec3 vWorldPos;

  void main() {
    vec3 n = normalize(vViewNormal);
    vec3 keyDir = normalize(vec3(0.48, 0.76, 0.44));
    vec3 fillDir = normalize(vec3(-0.55, 0.25, 0.65));

    float key = max(0.0, dot(n, keyDir));
    float fill = max(0.0, dot(n, fillDir));
    // Subtle paper drafting ramp without glossy hotspot
    float shade = 0.78 + 0.17 * key + 0.07 * fill;
    vec3 col = clamp(uBaseColor * shade, 0.0, 1.0);

    if (uHatched > 0.5) {
      // Crisp 45-degree screen-space copperplate diagonal hatch
      float stripe = mod(gl_FragCoord.x + gl_FragCoord.y, 8.0);
      if (stripe < 2.2) {
        col = mix(col, uHatchColor, 0.55);
      }
    }

    gl_FragColor = vec4(col, uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface DraftingPaperMatOptions {
  readonly baseColorHex: string;
  readonly hatchColorHex?: string;
  readonly hatched?: boolean;
  readonly opacity?: number;
}

export function createDraftingPaperMaterial(
  options: DraftingPaperMatOptions,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: (options.opacity ?? 1) < 1,
    depthWrite: (options.opacity ?? 1) >= 0.98,
    uniforms: {
      uBaseColor: { value: new THREE.Color(options.baseColorHex) },
      uHatchColor: {
        value: new THREE.Color(options.hatchColorHex ?? '#7F1D1D'),
      },
      uOpacity: { value: options.opacity ?? 1.0 },
      uHatched: { value: options.hatched ? 1.0 : 0.0 },
    },
    vertexShader: DRAFTING_PAPER_VERTEX,
    fragmentShader: DRAFTING_PAPER_FRAGMENT,
  });
}
