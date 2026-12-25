import * as THREE from 'three';

/**
 * Bartosz Ciechanowski & SCMP-grade technical illustration shader (`NoToneMapping` + sRGB, B-01, B-03):
 * - Zero plastic Phong specular highlights;
 * - Three-point architectural lighting + orthographic cylindrical ridge lift + silhouette rim roll-off
 *   + downward cavity/under-skirt ambient occlusion so curved rockets, fairings, engine bells, and trusses
 *   read with unmistakable 3D mechanical volume;
 * - Four calibrated technical finishes:
 *   0 = 'paper' (editorial drafting matte)
 *   1 = 'machined_steel' (304L stainless steel / propulsion nozzles with subtle axial brushed sheen)
 *   2 = 'anodized' (cobalt/emerald structural alloy with crisp curvature separation)
 *   3 = 'carbon_tps' (windward hexagonal TPS heat-shield / carbon-composite interstage & legs)
 * - Anti-aliased screen-space 45-degree copperplate diagonal engraving (`uHatched = 1.0`) for
 *   second-encoding expendable rocket stages and loss-making formats (A-23, B-03).
 */

export type DraftingFinish = 'paper' | 'machined_steel' | 'anodized' | 'carbon_tps';

const FINISH_CODE: Readonly<Record<DraftingFinish, number>> = {
  paper: 0.0,
  machined_steel: 1.0,
  anodized: 2.0,
  carbon_tps: 3.0,
};

const DRAFTING_PAPER_VERTEX = /* glsl */ `
  varying vec3 vViewNormal;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;

  void main() {
    vec4 instPos = vec4(position, 1.0);
    vec3 instNormal = normal;
    #ifdef USE_INSTANCING
      instPos = instanceMatrix * instPos;
      instNormal = mat3(instanceMatrix) * instNormal;
    #endif
    vViewNormal = normalize(normalMatrix * instNormal);
    vLocalPos = position;
    vec4 wp = modelMatrix * instPos;
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const DRAFTING_PAPER_FRAGMENT = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uHatchColor;
  uniform float uOpacity;
  uniform float uHatched;
  uniform float uFinish;

  varying vec3 vViewNormal;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;

  void main() {
    vec3 n = normalize(vViewNormal);
    vec3 keyDir = normalize(vec3(0.52, 0.70, 0.49));
    vec3 fillDir = normalize(vec3(-0.62, 0.24, 0.56));
    vec3 backRimDir = normalize(vec3(-0.35, -0.45, 0.25));

    float key = max(0.0, dot(n, keyDir));
    float fill = max(0.0, dot(n, fillDir));
    float underCavity = max(0.0, -n.y);
    float topLift = max(0.0, n.y);

    // Orthographic cylindrical curvature: n.z is 1 at camera-facing ridge, 0 at silhouette limb
    float facing = clamp(abs(n.z), 0.0, 1.0);
    float rimRoll = 1.0 - facing;

    // Base architectural drafting shade (calibrated 0.64 .. 1.06 studio range per GFX-02)
    float shade = 0.69 + 0.25 * key + 0.09 * fill + 0.05 * topLift - 0.15 * underCavity - 0.12 * pow(rimRoll, 2.0);

    // Brushed stainless-steel / nozzle metallic cylinder band (matte technical illustration, never glossy plastic)
    if (uFinish > 0.5 && uFinish < 1.5) {
      vec2 horizN = normalize(vec2(n.x, n.z) + vec2(1e-5, 1e-5));
      float cylinderRidge = max(0.0, dot(horizN, normalize(vec2(0.46, 0.89))));
      float brushedBand = pow(cylinderRidge, 4.0) * (1.0 - 0.45 * abs(n.y));
      float darkCoreBand = pow(max(0.0, dot(horizN, normalize(vec2(-0.78, 0.62)))), 3.0) * 0.12;
      shade = shade + 0.14 * brushedBand - darkCoreBand;
    } else if (uFinish >= 1.5 && uFinish < 2.5) {
      // Anodized precision aerospace alloy: stronger cylindrical core-shadow & crisp ridge separation
      float ridge = pow(max(0.0, dot(n, normalize(vec3(0.38, 0.45, 0.81)))), 3.0);
      shade = shade + 0.09 * ridge - 0.04 * pow(rimRoll, 1.6);
    } else if (uFinish >= 2.5) {
      // Carbon composite / hexagonal TPS heat-shield: crisp rim grazing light so dark surfaces separate clearly
      float edgeDefine = smoothstep(0.35, 0.92, rimRoll) * 0.14 + 0.08 * pow(key, 2.0);
      float backBounce = max(0.0, dot(n, backRimDir)) * 0.06;
      shade = 0.78 + 0.22 * key + edgeDefine + backBounce - 0.10 * underCavity;
    }

    vec3 col = clamp(uBaseColor * shade, 0.0, 1.0);

    // Subtle cool/warm technical highlight tint on brushed steel ridges
    if (uFinish > 0.5 && uFinish < 1.5 && shade > 1.0) {
      col = clamp(mix(col, vec3(0.97, 0.98, 1.0), min(0.28, (shade - 1.0) * 1.4)), 0.0, 1.0);
    }

    if (uHatched > 0.5) {
      // Anti-aliased 45-degree 8px-pitch copperplate diagonal hatch unified across S3/S4/S6
      float diagCoord = (gl_FragCoord.x + gl_FragCoord.y) / 8.0;
      float diagDist = abs(fract(diagCoord) - 0.5) * 8.0;
      float primaryLine = 1.0 - smoothstep(0.80, 1.60, diagDist);

      float crossCoord = (gl_FragCoord.x - gl_FragCoord.y) / 24.0;
      float crossDist = abs(fract(crossCoord) - 0.5) * 24.0;
      float crossTick = (1.0 - smoothstep(0.45, 1.15, crossDist)) * 0.24;

      float hatchMask = clamp(primaryLine * 0.64 + crossTick, 0.0, 0.78);
      col = mix(col, uHatchColor, hatchMask);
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
  readonly finish?: DraftingFinish;
  readonly map?: THREE.Texture | null;
}

const TEXTURED_DRAFTING_VERTEX = /* glsl */ `
  varying vec3 vViewNormal;
  varying vec2 vUv;

  void main() {
    vViewNormal = normalize(normalMatrix * normal);
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const TEXTURED_DRAFTING_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uOpacity;
  varying vec3 vViewNormal;
  varying vec2 vUv;

  void main() {
    vec3 n = normalize(vViewNormal);
    vec3 keyDir = normalize(vec3(0.54, 0.62, 0.57));
    vec3 fillDir = normalize(vec3(-0.60, 0.25, 0.55));
    float key = max(0.0, dot(n, keyDir));
    float fill = max(0.0, dot(n, fillDir));
    float rimRoll = 1.0 - clamp(abs(n.z), 0.0, 1.0);

    vec4 texel = texture2D(uMap, vUv);
    // Subtle cartographic day/terminator & spherical limb roll-off
    float shade = 0.80 + 0.19 * key + 0.06 * fill - 0.13 * pow(rimRoll, 2.2);
    vec3 col = clamp(texel.rgb * shade, 0.0, 1.0);

    gl_FragColor = vec4(col, uOpacity * texel.a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createDraftingPaperMaterial(
  options: DraftingPaperMatOptions,
): THREE.ShaderMaterial {
  if (options.map) {
    return new THREE.ShaderMaterial({
      transparent: (options.opacity ?? 1) < 1,
      depthWrite: (options.opacity ?? 1) >= 0.98,
      uniforms: {
        uMap: { value: options.map },
        uOpacity: { value: options.opacity ?? 1.0 },
      },
      vertexShader: TEXTURED_DRAFTING_VERTEX,
      fragmentShader: TEXTURED_DRAFTING_FRAGMENT,
    });
  }

  const finishCode = FINISH_CODE[options.finish ?? 'paper'];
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
      uFinish: { value: finishCode },
    },
    vertexShader: DRAFTING_PAPER_VERTEX,
    fragmentShader: DRAFTING_PAPER_FRAGMENT,
  });
}
