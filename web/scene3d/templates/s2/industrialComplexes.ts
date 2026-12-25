import * as THREE from 'three';
import { S2ArchitecturalArchetypeId } from './archetypeTaxonomy.js';
import {
  ArchitecturalBuckets,
  addAirlinerOnApron,
  addArchitecturalPodium,
  addBarrelVaultRoof,
  addBox,
  addCoolingTowerCell,
  addCylinder,
  addGableRoof,
  addHortonSphere,
  addLatticeTower,
  addParabolicDish,
  addPipeManifold,
  addRefrigeratedTruck,
  addRooftopBeverageCup,
  addSawtoothRoof,
  addSiloWithHopper,
  createArchitecturalBuckets,
  mergeBucket,
} from './architecturalPrimitives.js';

export interface CompiledArchitecturalComplex {
  readonly archetype: S2ArchitecturalArchetypeId;
  readonly shellGeo: THREE.BufferGeometry | null;
  readonly secondaryGeo: THREE.BufferGeometry | null;
  readonly cutawayGeo: THREE.BufferGeometry | null;
  readonly accentGeo: THREE.BufferGeometry | null;
  readonly accentSoftGeo: THREE.BufferGeometry | null;
  readonly warmAccentGeo: THREE.BufferGeometry | null;
  readonly fineTrussGeo: THREE.BufferGeometry | null;
  /** Local rooftop anchor for crisp 1px edge-docked leader line target reticle */
  readonly roofAnchorLocal: readonly [number, number, number];
  /** Local conduit manifold ports so pipes/conveyors dock cleanly at architectural walls */
  readonly eastPortLocal: readonly [number, number, number];
  readonly westPortLocal: readonly [number, number, number];
  readonly northPortLocal: readonly [number, number, number];
  readonly southPortLocal: readonly [number, number, number];
  /** Bounding dimensions `[w, h, d]` for responsive raycast hit volume */
  readonly hitBoxSize: readonly [number, number, number];
  readonly dispose: () => void;
}

function finalizeComplex(
  archetype: S2ArchitecturalArchetypeId,
  b: ArchitecturalBuckets,
  meta: Omit<
    CompiledArchitecturalComplex,
    | 'archetype'
    | 'shellGeo'
    | 'secondaryGeo'
    | 'cutawayGeo'
    | 'accentGeo'
    | 'accentSoftGeo'
    | 'warmAccentGeo'
    | 'fineTrussGeo'
    | 'dispose'
  >,
): CompiledArchitecturalComplex {
  const shellGeo = mergeBucket(b.shell);
  const secondaryGeo = mergeBucket(b.secondary);
  const cutawayGeo = mergeBucket(b.cutaway);
  const accentGeo = mergeBucket(b.accent);
  const accentSoftGeo = mergeBucket(b.accentSoft);
  const warmAccentGeo = mergeBucket(b.warmAccent);
  const fineTrussGeo = mergeBucket(b.fineTruss);

  return {
    archetype,
    shellGeo,
    secondaryGeo,
    cutawayGeo,
    accentGeo,
    accentSoftGeo,
    warmAccentGeo,
    fineTrussGeo,
    ...meta,
    dispose: () => {
      shellGeo?.dispose();
      secondaryGeo?.dispose();
      cutawayGeo?.dispose();
      accentGeo?.dispose();
      accentSoftGeo?.dispose();
      warmAccentGeo?.dispose();
      fineTrussGeo?.dispose();
    },
  };
}

/**
 * Builds one of the 15 multi-part FT Visual Journalism isometric cutaway complexes.
 * ZERO single-box/single-cylinder primitives: every archetype features distinct structural
 * roofs, cutaway interiors, mechanical plant equipment, and manifold terminals.
 */
export function buildArchitecturalComplex(
  archetype: S2ArchitecturalArchetypeId,
): CompiledArchitecturalComplex {
  const b = createArchitecturalBuckets();

  switch (archetype) {
    // 1. RF / BiCMOS Semiconductor Cleanroom Fab (Sawtooth skylights + Class-1 wafer bay cutaway + HVAC chillers)
    case 'semiconductor_cleanroom_fab': {
      addArchitecturalPodium(b, 1.56, 1.16, 0.09);
      // Back & left cleanroom structural envelope (leaving front-right corner open as cutaway!)
      addBox(b.shell, 0.96, 0.56, 0.94, -0.22, 0.37, 0.0);
      addBox(b.shell, 0.52, 0.56, 0.44, 0.46, 0.37, -0.25);
      // Recessed Class-1 cleanroom floor & wafer lithography pods inside cutaway window
      addBox(b.cutaway, 0.54, 0.06, 0.48, 0.44, 0.12, 0.21);
      addBox(b.cutaway, 0.52, 0.44, 0.04, 0.44, 0.34, -0.02);
      for (const [wx, wz] of [
        [0.32, 0.13],
        [0.54, 0.13],
        [0.32, 0.32],
        [0.54, 0.32],
      ] as const) {
        addBox(b.accent, 0.14, 0.2, 0.12, wx, 0.25, wz);
        addBox(b.accentSoft, 0.1, 0.05, 0.08, wx, 0.37, wz);
      }
      // 4-Bay North-light sawtooth skylight roof over main cleanroom
      addSawtoothRoof(b.secondary, b.accent, 0.94, 4, 0.19, 0.92, -0.22, 0.65, 0.0);
      // Sub-fab utility & scrubber bay on rear-right roof
      for (const cz of [-0.36, -0.24, -0.12]) {
        addCylinder(b.secondary, 0.075, 0.075, 0.16, 10, 0.48, 0.73, cz);
      }
      addCylinder(b.shell, 0.045, 0.055, 0.42, 10, -0.58, 0.84, -0.34);
      addCylinder(b.shell, 0.045, 0.055, 0.36, 10, -0.44, 0.81, -0.34);
      addPipeManifold(
        b.fineTruss,
        [
          [-0.58, 0.7, -0.22],
          [0.05, 0.7, -0.22],
          [0.46, 0.7, -0.22],
        ],
        0.022,
      );
      return finalizeComplex(archetype, b, {
        roofAnchorLocal: [-0.15, 0.88, -0.05],
        eastPortLocal: [0.76, 0.24, 0.0],
        westPortLocal: [-0.76, 0.24, 0.0],
        northPortLocal: [0.0, 0.24, -0.56],
        southPortLocal: [0.0, 0.24, 0.56],
        hitBoxSize: [1.62, 1.05, 1.22],
      });
    }

    // 2. Aerospace Carbon-Composite & Pressurized Autoclave Cure Facility
    case 'composite_autoclave_plant': {
      addArchitecturalPodium(b, 1.58, 1.16, 0.09);
      // Barrel-vault composite layup hall
      addBox(b.shell, 0.96, 0.46, 0.86, -0.22, 0.32, -0.04);
      addBarrelVaultRoof(b.secondary, b.fineTruss, 1.0, 0.24, 0.9, -0.22, 0.55, -0.04, 5);
      // Horizontal strip glazing on front facade
      addBox(b.accentSoft, 0.78, 0.11, 0.03, -0.22, 0.38, 0.39);
      // Protruding horizontal pressurized cure autoclave vessel + bolted pressure door + rail cradle
      addCylinder(
        b.secondary,
        0.21,
        0.21,
        0.58,
        14,
        0.34,
        0.31,
        0.04,
        0,
        0,
        Math.PI / 2,
      );
      addCylinder(
        b.accent,
        0.235,
        0.235,
        0.045,
        14,
        0.61,
        0.31,
        0.04,
        0,
        0,
        Math.PI / 2,
      );
      // Autoclave rail tracks & curved composite fairing shell on cure dolly
      addBox(b.cutaway, 0.36, 0.03, 0.26, 0.52, 0.105, 0.34);
      addBarrelVaultRoof(b.accent, b.fineTruss, 0.22, 0.11, 0.28, 0.52, 0.13, 0.34, 2);
      // Twin vertical resin/hardener silos
      addSiloWithHopper(b.shell, b.fineTruss, 0.11, 0.36, 0.09, 0.11, 0.46, 0.09, -0.34);
      addSiloWithHopper(b.shell, b.fineTruss, 0.1, 0.32, 0.08, 0.11, 0.22, 0.09, -0.36);
      return finalizeComplex(archetype, b, {
        roofAnchorLocal: [-0.18, 0.84, -0.04],
        eastPortLocal: [0.78, 0.24, 0.02],
        westPortLocal: [-0.78, 0.24, 0.0],
        northPortLocal: [0.0, 0.24, -0.56],
        southPortLocal: [0.0, 0.24, 0.56],
        hitBoxSize: [1.64, 0.98, 1.22],
      });
    }

    // 3. Metallurgic Superalloy Foundry & Horton Sphere Tank Farm
    case 'metallurgic_foundry_tankfarm': {
      addArchitecturalPodium(b, 1.6, 1.18, 0.09);
      // Stepped clerestory electric-arc furnace hall
      addBox(b.shell, 0.88, 0.58, 0.78, -0.28, 0.38, -0.08);
      // Raised roof monitor vent ridge
      addBox(b.secondary, 0.64, 0.18, 0.32, -0.28, 0.76, -0.08);
      addGableRoof(b.secondary, 0.7, 0.1, 0.36, -0.28, 0.85, -0.08);
      // Cutaway molten tap alcove with warm ochre furnace core
      addBox(b.cutaway, 0.36, 0.3, 0.18, -0.26, 0.24, 0.26);
      addCylinder(b.warmAccent, 0.11, 0.13, 0.22, 10, -0.26, 0.22, 0.24);
      // Twin cryogenic / argon Horton spheres + pipe manifold
      addHortonSphere(b.shell, b.fineTruss, 0.19, 0.35, 0.09, -0.22);
      addHortonSphere(b.shell, b.fineTruss, 0.16, 0.52, 0.09, 0.18);
      addPipeManifold(
        b.fineTruss,
        [
          [-0.05, 0.44, -0.18],
          [0.35, 0.54, -0.22],
          [0.52, 0.48, 0.18],
        ],
        0.022,
      );
      // Tall lattice flare / off-gas stack
      addLatticeTower(b.fineTruss, 0.18, 0.09, 0.88, 4, 0.12, 0.09, -0.4);
      addCylinder(b.warmAccent, 0.026, 0.036, 0.94, 8, 0.12, 0.56, -0.4);
      // Rolled superalloy coil yard in front-left
      for (const cx of [-0.56, -0.4, -0.24]) {
        addCylinder(b.accent, 0.065, 0.065, 0.14, 10, cx, 0.16, 0.42, 0, 0, Math.PI / 2);
      }
      return finalizeComplex(archetype, b, {
        roofAnchorLocal: [-0.12, 0.98, -0.14],
        eastPortLocal: [0.78, 0.24, 0.02],
        westPortLocal: [-0.78, 0.24, 0.0],
        northPortLocal: [0.0, 0.24, -0.58],
        southPortLocal: [0.0, 0.24, 0.58],
        hitBoxSize: [1.66, 1.12, 1.24],
      });
    }

    // 4. Precision RF Connector / Smart IoT Hardware SMT Manufacturing Park
    case 'precision_electronics_smt': {
      addArchitecturalPodium(b, 1.56, 1.16, 0.09);
      // L-shaped multi-story precision SMT manufacturing & R&D complex
      addBox(b.shell, 1.18, 0.54, 0.46, -0.08, 0.36, -0.24);
      addBox(b.shell, 0.48, 0.66, 0.88, -0.43, 0.42, -0.03);
      // Horizontal ribbon windows (multi-floor architectural articulation)
      addBox(b.accentSoft, 1.06, 0.08, 0.03, -0.08, 0.46, 0.0);
      addBox(b.accentSoft, 1.06, 0.08, 0.03, -0.08, 0.28, 0.0);
      addBox(b.accent, 0.03, 0.1, 0.74, -0.18, 0.54, 0.0);
      // Recessed open courtyard cutaway showing automated SMT pick-and-place line
      addBox(b.cutaway, 0.74, 0.06, 0.46, 0.22, 0.12, 0.22);
      for (const sx of [0.02, 0.22, 0.42]) {
        addBox(b.accent, 0.14, 0.14, 0.22, sx, 0.21, 0.22);
      }
      addSawtoothRoof(b.secondary, b.accent, 0.7, 3, 0.14, 0.42, 0.16, 0.63, -0.24);
      // Rooftop HVAC chiller skid & telemetry dome
      addBox(b.secondary, 0.26, 0.11, 0.24, -0.43, 0.8, -0.22);
      pushSphereDome(b.accent, 0.12, -0.43, 0.75, 0.18);
      return finalizeComplex(archetype, b, {
        roofAnchorLocal: [-0.24, 0.86, -0.12],
        eastPortLocal: [0.76, 0.24, 0.04],
        westPortLocal: [-0.76, 0.24, 0.0],
        northPortLocal: [0.0, 0.24, -0.56],
        southPortLocal: [0.0, 0.24, 0.56],
        hitBoxSize: [1.62, 0.98, 1.22],
      });
    }

    // 5. High-Silica Thermal Fiber Melting Furnace, Tunnel Kiln & Hopper Silo Battery
    case 'chemical_fiber_kiln_plant': {
      addArchitecturalPodium(b, 1.58, 1.16, 0.09);
      // Tall vertical glass-melting furnace tower
      addBox(b.shell, 0.44, 0.78, 0.46, -0.44, 0.48, -0.14);
      addGableRoof(b.secondary, 0.48, 0.12, 0.5, -0.44, 0.87, -0.14);
      // Long horizontal annealing & fiber-drawing tunnel kiln with external structural buckstay ribs
      addBox(b.shell, 0.92, 0.36, 0.42, 0.2, 0.27, -0.14);
      for (let r = 0; r < 5; r++) {
        const rx = -0.16 + r * 0.18;
        addBox(b.fineTruss, 0.03, 0.41, 0.47, rx, 0.28, -0.14);
      }
      // Warm kiln core window cutaway
      addBox(b.warmAccent, 0.62, 0.09, 0.04, 0.22, 0.27, 0.07);
      // 3 Conical-hopper raw quartz/silica silos + top feed bridge
      for (const sx of [-0.36, -0.08, 0.2]) {
        addSiloWithHopper(b.secondary, b.fineTruss, 0.115, 0.36, 0.1, 0.11, sx, 0.09, 0.32);
      }
      addBox(b.fineTruss, 0.72, 0.045, 0.08, -0.08, 0.7, 0.32);
      // Baghouse dust-filtration collector + tall flue stack
      addBox(b.secondary, 0.28, 0.38, 0.3, 0.52, 0.28, 0.3);
      addCylinder(b.shell, 0.042, 0.058, 0.88, 10, -0.58, 0.53, -0.38);
      return finalizeComplex(archetype, b, {
        roofAnchorLocal: [-0.32, 0.96, -0.14],
        eastPortLocal: [0.77, 0.24, 0.0],
        westPortLocal: [-0.77, 0.24, 0.0],
        northPortLocal: [0.0, 0.24, -0.56],
        southPortLocal: [0.0, 0.24, 0.56],
        hitBoxSize: [1.64, 1.06, 1.22],
      });
    }

    // 6. Microwave / Direct-to-Cell Antenna Lab, Geodesic Radome & Lattice Calibration Mast
    case 'rf_antenna_anechoic_lab': {
      addArchitecturalPodium(b, 1.56, 1.16, 0.09);
      // Stepped RF electronics assembly & anechoic chamber hall
      addBox(b.shell, 0.94, 0.48, 0.82, -0.2, 0.33, 0.04);
      addBox(b.cutaway, 0.42, 0.26, 0.14, -0.16, 0.22, 0.4);
      addBox(b.accentSoft, 0.76, 0.1, 0.03, -0.2, 0.44, 0.46);
      // Faceted geodesic RF anechoic radome on circular collar
      addCylinder(b.secondary, 0.23, 0.25, 0.1, 12, -0.22, 0.62, -0.02);
      pushGeodesicRadome(b.shell, 0.24, -0.22, 0.74, -0.02);
      // Tall open-lattice microwave calibration mast + directional drum antennas
      addLatticeTower(b.fineTruss, 0.24, 0.11, 0.92, 4, 0.44, 0.09, -0.18);
      addCylinder(b.accent, 0.09, 0.09, 0.06, 10, 0.52, 0.82, -0.18, 0, 0, Math.PI / 2);
      addCylinder(b.accent, 0.075, 0.075, 0.05, 10, 0.51, 0.62, -0.12, 0, 0.3, Math.PI / 2);
      // Ground satellite dish calibration target
      addParabolicDish(b.secondary, b.fineTruss, 0.18, 0.14, 0.44, 0.09, 0.28, -0.5, -0.35);
      return finalizeComplex(archetype, b, {
        roofAnchorLocal: [-0.08, 0.98, -0.06],
        eastPortLocal: [0.76, 0.24, 0.04],
        westPortLocal: [-0.76, 0.24, 0.04],
        northPortLocal: [0.0, 0.24, -0.56],
        southPortLocal: [0.0, 0.24, 0.56],
        hitBoxSize: [1.62, 1.08, 1.22],
      });
    }

    // 7. Agricultural Orchard Terraces, Primary Washing Pavilion & Raw Sugar/Bean Silos (Mixue Upstream)
    case 'agri_orchard_washing_pavilion': {
      addArchitecturalPodium(b, 1.84, 1.38, 0.09);
      // 3 Stepped contour agricultural orchard terraces on left half
      addBox(b.secondary, 0.94, 0.1, 1.16, -0.36, 0.14, 0.0);
      addBox(b.accentSoft, 0.76, 0.1, 1.0, -0.44, 0.24, -0.05);
      addBox(b.secondary, 0.56, 0.1, 0.82, -0.52, 0.34, -0.1);
      // Rows of faceted citrus / tea tree canopies with warm lemon/coffee fruit highlights
      const treeSpots: ReadonlyArray<readonly [number, number, number, boolean]> = [
        [-0.64, 0.39, -0.32, true],
        [-0.44, 0.39, -0.32, false],
        [-0.64, 0.39, -0.06, false],
        [-0.44, 0.39, -0.06, true],
        [-0.58, 0.29, 0.22, true],
        [-0.32, 0.29, 0.22, false],
        [-0.14, 0.19, 0.38, true],
        [-0.38, 0.19, 0.44, false],
      ];
      for (const [tx, ty, tz, hasCitrus] of treeSpots) {
        addCylinder(b.fineTruss, 0.02, 0.026, 0.1, 6, tx, ty + 0.05, tz);
        pushGeodesicRadome(
          hasCitrus ? b.warmAccent : b.accent,
          0.105,
          tx,
          ty + 0.14,
          tz,
        );
      }
      // Open-frame pitched-roof Primary Washing & Grading Cutaway Pavilion on right half
      addBox(b.cutaway, 0.68, 0.06, 0.66, 0.38, 0.12, 0.22);
      for (const px of [0.1, 0.66]) {
        for (const pz of [-0.06, 0.5]) {
          addBox(b.shell, 0.05, 0.38, 0.05, px, 0.31, pz);
        }
      }
      addGableRoof(b.shell, 0.76, 0.22, 0.74, 0.38, 0.5, 0.22);
      // Internal fruit washing & grading conveyor line inside pavilion
      addBox(b.accent, 0.46, 0.11, 0.18, 0.38, 0.2, 0.22);
      // Twin raw cane-sugar / coffee storage silos at rear-right
      addSiloWithHopper(b.shell, b.fineTruss, 0.13, 0.42, 0.1, 0.12, 0.28, 0.09, -0.38);
      addSiloWithHopper(b.shell, b.fineTruss, 0.13, 0.42, 0.1, 0.12, 0.58, 0.09, -0.38);
      return finalizeComplex(archetype, b, {
        roofAnchorLocal: [0.12, 0.78, -0.02],
        eastPortLocal: [0.9, 0.24, 0.1],
        westPortLocal: [-0.9, 0.24, 0.0],
        northPortLocal: [0.0, 0.24, -0.66],
        southPortLocal: [0.0, 0.24, 0.66],
        hitBoxSize: [1.9, 0.96, 1.44],
      });
    }

    // 8. SpaceX Vertically-Integrated Core Campus: High-Bay Megabay + Starfactory + Cryo Spheres + Mechazilla Tower!
    case 'aerospace_megabay_campus': {
      addArchitecturalPodium(b, 2.54, 2.46, 0.12);

      // ZONE A (Back-Left): Towering High-Bay Megabay Vertical Integration Tower with Open Hangar Cutaway!
      // Left, Right & Back structural walls leaving Front (+Z) wide open to expose internal Starship stack!
      addBox(b.shell, 0.12, 1.42, 0.86, -0.98, 0.83, -0.56);
      addBox(b.shell, 0.12, 1.42, 0.86, -0.22, 0.83, -0.56);
      addBox(b.shell, 0.88, 1.42, 0.12, -0.6, 0.83, -0.94);
      addBox(b.secondary, 0.92, 0.14, 0.9, -0.6, 1.61, -0.56);
      // Clerestory upper window bands & exterior structural buttress ribs
      addBox(b.accentSoft, 0.94, 0.16, 0.92, -0.6, 1.42, -0.56);
      for (const rz of [-0.82, -0.56, -0.3]) {
        addBox(b.fineTruss, 0.96, 1.38, 0.03, -0.6, 0.82, rz);
      }
      // Megabay Cutaway Interior: Recessed assembly bay floor + vertical Starship stack + Yellow Gantry Crane!
      addBox(b.cutaway, 0.66, 0.06, 0.74, -0.6, 0.15, -0.52);
      addCylinder(b.accent, 0.11, 0.12, 0.88, 14, -0.6, 0.62, -0.54);
      addCylinder(b.shell, 0.008, 0.11, 0.24, 14, -0.6, 1.18, -0.54);
      // Overhead Yellow/Ochre Bridge Gantry Crane inside Megabay top
      addBox(b.warmAccent, 0.68, 0.075, 0.1, -0.6, 1.38, -0.44);

      // ZONE B (Center-Front): Starfactory 5-Bay Sawtooth Mass-Production Hall with Roof Cutaway!
      addBox(b.shell, 1.54, 0.52, 1.06, -0.26, 0.38, 0.54);
      // Cutaway opening in center of Starfactory exposing 3 parallel booster/Starlink production lines
      addBox(b.cutaway, 0.86, 0.08, 0.58, -0.22, 0.61, 0.58);
      for (const lz of [0.4, 0.58, 0.76]) {
        addCylinder(
          b.accent,
          0.048,
          0.048,
          0.66,
          10,
          -0.22,
          0.68,
          lz,
          0,
          0,
          Math.PI / 2,
        );
      }
      // 5-Bay Sawtooth Roof along rear half of Starfactory
      addSawtoothRoof(b.secondary, b.accent, 1.5, 5, 0.21, 0.44, -0.26, 0.64, 0.22);

      // ZONE C (Back-Right): Orbital Launch Integration Tower ("Mechazilla") + Chopsticks + Launch Mount!
      addCylinder(b.secondary, 0.28, 0.34, 0.24, 12, 0.76, 0.24, -0.52);
      addLatticeTower(b.fineTruss, 0.28, 0.22, 1.62, 6, 0.56, 0.12, -0.74);
      // Cantilevered "Chopstick" catch arms extending forward to cradle orbital vehicle on mount!
      addBox(b.warmAccent, 0.055, 0.06, 0.46, 0.66, 1.24, -0.54);
      addBox(b.warmAccent, 0.055, 0.06, 0.46, 0.86, 1.24, -0.54);
      // Orbital vehicle staged on launch mount
      addCylinder(b.shell, 0.095, 0.105, 0.92, 14, 0.76, 0.82, -0.52);
      addCylinder(b.accent, 0.008, 0.095, 0.24, 14, 0.76, 1.4, -0.52);

      // ZONE D (Front-Right): Cryogenic LOX / CH4 Horton Sphere Tank Farm & Cryo Pipe Rack
      addHortonSphere(b.shell, b.fineTruss, 0.18, 0.78, 0.12, 0.28);
      addHortonSphere(b.shell, b.fineTruss, 0.16, 0.96, 0.12, 0.66);
      addCylinder(
        b.secondary,
        0.1,
        0.1,
        0.44,
        12,
        0.74,
        0.24,
        0.86,
        0,
        0,
        Math.PI / 2,
      );
      addPipeManifold(
        b.fineTruss,
        [
          [0.78, 0.44, 0.28],
          [0.78, 0.44, -0.26],
          [0.76, 0.34, -0.52],
        ],
        0.026,
      );

      return finalizeComplex(archetype, b, {
        roofAnchorLocal: [-0.36, 1.72, -0.35],
        eastPortLocal: [1.24, 0.3, 0.0],
        westPortLocal: [-1.24, 0.3, 0.0],
        northPortLocal: [0.0, 0.3, -1.2],
        southPortLocal: [0.0, 0.3, 1.2],
        hitBoxSize: [2.6, 1.88, 2.52],
      });
    }

    // 9. Mixue Core #1: Da咖 6-Base Smart Beverage Mega-Factory (Sawtooth Halls + 6 Stainless Silos + Catwalk)
    case 'smart_beverage_megafactory': {
      addArchitecturalPodium(b, 2.38, 1.56, 0.11);

      // Main 5-Bay Sawtooth Smart Extraction & Aseptic Filling Hall (left & center)
      addBox(b.shell, 1.42, 0.56, 0.74, -0.36, 0.39, -0.28);
      addSawtoothRoof(b.secondary, b.accent, 1.38, 5, 0.22, 0.7, -0.36, 0.67, -0.28);

      // Large Front Architectural Cutaway into Automated Syrup/Tea Bottling & Cup-Molding Hall!
      addBox(b.cutaway, 1.38, 0.07, 0.58, -0.36, 0.145, 0.36);
      addBox(b.shell, 0.1, 0.46, 0.58, -1.02, 0.34, 0.36);
      // Automated stainless pasteurization kettles & high-speed bottling lines inside cutaway
      for (const kx of [-0.78, -0.54]) {
        addCylinder(b.accent, 0.085, 0.085, 0.24, 12, kx, 0.29, 0.34);
      }
      addBox(b.accent, 0.58, 0.11, 0.14, -0.06, 0.23, 0.32);
      addBox(b.warmAccent, 0.48, 0.09, 0.12, -0.06, 0.22, 0.5);

      // Iconic Battery of 6 Tall Stainless Fermentation / Liquid-Sugar / Dairy Silos (2×3 Grid on Right)
      const siloX = [0.56, 0.9];
      const siloZ = [-0.44, -0.02, 0.4];
      for (const sx of siloX) {
        for (const sz of siloZ) {
          addSiloWithHopper(b.shell, b.fineTruss, 0.14, 0.56, 0.12, 0.14, sx, 0.11, sz);
          // Stainless quality band around silo barrel
          addCylinder(b.accent, 0.144, 0.144, 0.065, 14, sx, 0.62, sz);
        }
      }
      // Overhead structural steel catwalk & stainless pipe manifold bridging all 6 silos into main factory!
      addBox(b.fineTruss, 0.46, 0.04, 0.96, 0.73, 0.96, -0.02);
      addPipeManifold(
        b.fineTruss,
        [
          [0.73, 0.88, 0.4],
          [0.73, 0.88, -0.34],
          [0.24, 0.82, -0.34],
        ],
        0.026,
      );

      return finalizeComplex(archetype, b, {
        roofAnchorLocal: [-0.05, 1.02, -0.18],
        eastPortLocal: [1.16, 0.28, 0.0],
        westPortLocal: [-1.16, 0.28, -0.06],
        northPortLocal: [0.0, 0.28, -0.76],
        southPortLocal: [0.0, 0.42, 0.76],
        hitBoxSize: [2.44, 1.18, 1.62],
      });
    }

    // 10. Mixue Core #2: Shangdao 31+9 Smart Cold-Chain Logistics Hub (AS/RS Rack Cutaway + Condensers + 3 Reefer Trucks!)
    case 'cold_chain_logistics_hub': {
      addArchitecturalPodium(b, 2.38, 1.56, 0.11);

      // High-Bay Insulated AS/RS Automated Cold-Storage Warehouse (Back & Left Structural Envelope)
      addBox(b.shell, 1.44, 0.74, 0.88, -0.36, 0.48, -0.22);
      // Corner Architectural Cutaway (Right-Front of warehouse) revealing 3-tier cold pallet racking!
      addBox(b.shell, 0.62, 0.74, 0.36, 0.66, 0.48, -0.48);
      addBox(b.cutaway, 0.62, 0.08, 0.54, 0.64, 0.15, -0.03);
      for (const tierY of [0.24, 0.42, 0.6]) {
        addBox(b.fineTruss, 0.54, 0.026, 0.42, 0.64, tierY, -0.04);
        for (const px of [0.46, 0.64, 0.82]) {
          addBox(b.accent, 0.12, 0.1, 0.16, px, tierY + 0.065, -0.12);
          addBox(b.accentSoft, 0.12, 0.1, 0.16, px, tierY + 0.065, 0.07);
        }
      }

      // Heavy Rooftop Ammonia/CO2 Refrigeration Condenser & Evaporative Chiller Plant
      for (const cx of [-0.82, -0.5, -0.18, 0.14]) {
        addCoolingTowerCell(b.secondary, b.fineTruss, 0.12, 0.22, cx, 0.85, -0.28);
      }
      addPipeManifold(
        b.accent,
        [
          [-0.86, 0.9, -0.06],
          [0.2, 0.9, -0.06],
          [0.58, 0.9, -0.42],
        ],
        0.025,
      );

      // Multi-Bay Refrigerated Loading Dock Apron + Dock Shelters + 3 Articulated Reefer Box Trucks!
      addBox(b.secondary, 1.4, 0.06, 0.5, -0.36, 0.14, 0.48);
      for (const dx of [-0.86, -0.48, -0.1, 0.24]) {
        addBox(b.accent, 0.18, 0.24, 0.06, dx, 0.29, 0.23);
      }
      // 3 Refrigerated delivery trucks backed into docks & dispatching toward stores
      addRefrigeratedTruck(b, -0.86, 0.17, 0.46, -Math.PI / 2, 0.72);
      addRefrigeratedTruck(b, -0.48, 0.17, 0.48, -Math.PI / 2, 0.72);
      addRefrigeratedTruck(b, 0.36, 0.14, 0.52, -0.18, 0.76);

      return finalizeComplex(archetype, b, {
        roofAnchorLocal: [-0.22, 1.1, -0.22],
        eastPortLocal: [1.16, 0.28, 0.08],
        westPortLocal: [-1.16, 0.28, 0.0],
        northPortLocal: [0.0, 0.42, -0.76],
        southPortLocal: [0.0, 0.28, 0.76],
        hitBoxSize: [2.44, 1.22, 1.62],
      });
    }

    // 11. Sovereign Spaceport Command & Deep-Space Parabolic Tracking Complex (NASA & USSF / Starshield)
    case 'launch_command_tracking_complex': {
      addArchitecturalPodium(b, 1.76, 1.24, 0.09);
      // Stepped Cantilevered Mission Control & Starshield Operations Building
      addBox(b.shell, 0.88, 0.42, 0.68, -0.34, 0.3, -0.14);
      addBox(b.secondary, 0.96, 0.24, 0.56, -0.3, 0.63, -0.1);
      // Panoramic angled Mission Control observation visor window
      addBox(b.accent, 0.84, 0.11, 0.04, -0.3, 0.63, 0.19);
      addBox(b.accentSoft, 0.74, 0.11, 0.04, -0.34, 0.34, 0.21);
      // Large Steerable Parabolic Deep-Space Tracking Dish on right pad
      addParabolicDish(b.shell, b.fineTruss, 0.36, 0.34, 0.44, 0.09, -0.12, -0.62, -0.45);
      // Twin Starshield Encrypted Phased-Array Radome Spheres in foreground
      pushGeodesicRadome(b.secondary, 0.16, -0.48, 0.19, 0.36);
      pushGeodesicRadome(b.secondary, 0.14, -0.1, 0.18, 0.38);
      return finalizeComplex(archetype, b, {
        roofAnchorLocal: [0.05, 0.88, -0.12],
        eastPortLocal: [0.86, 0.24, 0.0],
        westPortLocal: [-0.86, 0.24, 0.0],
        northPortLocal: [0.0, 0.24, -0.6],
        southPortLocal: [0.0, 0.24, 0.6],
        hitBoxSize: [1.82, 1.04, 1.3],
      });
    }

    // 12. FT "Inside the AI Data Centre Boom" 1GW Liquid-Cooled AI Supercompute Pod + Cooling Towers + HV Substation!
    case 'ai_supercompute_datacenter_1gw': {
      addArchitecturalPodium(b, 1.86, 1.32, 0.09);

      // Twin Parallel Modular Server Halls with Open Cutaway Roof Exposing Liquid-Cooled GPU Rack Rows!
      addBox(b.shell, 1.08, 0.48, 0.42, -0.28, 0.33, -0.34);
      // Front hall built as cutaway tray exposing 6 dense rows of GPU supercompute racks!
      addBox(b.shell, 1.08, 0.22, 0.46, -0.28, 0.2, 0.2);
      addBox(b.cutaway, 1.0, 0.08, 0.38, -0.28, 0.31, 0.2);
      for (let r = 0; r < 5; r++) {
        const rx = -0.64 + r * 0.18;
        addBox(b.accent, 0.1, 0.2, 0.3, rx, 0.41, 0.2);
      }
      // Rear hall rooftop liquid-to-air dry coolers + overhead coolant header bridge
      for (const dx of [-0.64, -0.4, -0.16, 0.08]) {
        addBox(b.accentSoft, 0.18, 0.08, 0.28, dx, 0.61, -0.34);
      }

      // Dedicated 6-Cell Cylindrical Mechanical-Draft Cooling Tower Bank (Right-Rear)
      for (const cx of [0.46, 0.72]) {
        for (const cz of [-0.4, -0.14, 0.12]) {
          addCoolingTowerCell(b.secondary, b.fineTruss, 0.105, 0.26, cx, 0.09, cz);
        }
      }
      addPipeManifold(
        b.fineTruss,
        [
          [0.34, 0.26, -0.14],
          [0.18, 0.26, -0.14],
          [0.18, 0.36, 0.18],
        ],
        0.024,
      );

      // 500kV High-Voltage Electrical Substation Yard (Front-Right: Transformers + H-Frame Transmission Gantry!)
      addBox(b.cutaway, 0.52, 0.04, 0.36, 0.58, 0.11, 0.42);
      for (const tx of [0.44, 0.7]) {
        addBox(b.secondary, 0.16, 0.18, 0.16, tx, 0.21, 0.42);
        addCylinder(b.warmAccent, 0.018, 0.024, 0.12, 6, tx - 0.03, 0.35, 0.42);
        addCylinder(b.warmAccent, 0.018, 0.024, 0.12, 6, tx + 0.03, 0.35, 0.42);
      }
      // H-Frame steel HV transmission gantry
      addBox(b.fineTruss, 0.03, 0.52, 0.03, 0.4, 0.36, 0.56);
      addBox(b.fineTruss, 0.03, 0.52, 0.03, 0.76, 0.36, 0.56);
      addBox(b.fineTruss, 0.44, 0.03, 0.03, 0.58, 0.58, 0.56);

      return finalizeComplex(archetype, b, {
        roofAnchorLocal: [-0.14, 0.72, -0.08],
        eastPortLocal: [0.91, 0.24, 0.0],
        westPortLocal: [-0.91, 0.24, 0.0],
        northPortLocal: [0.0, 0.24, -0.64],
        southPortLocal: [0.0, 0.24, 0.64],
        hitBoxSize: [1.92, 0.92, 1.38],
      });
    }

    // 13. Global Aviation Concourse, D2C Cellular Mast & Starlink Gateway Radome Hub
    case 'global_gateway_aviation_terminal': {
      addArchitecturalPodium(b, 1.82, 1.26, 0.09);
      // Curved Airfoil-Roof Airport Terminal Concourse + Glazed Curtain Wall
      addBox(b.shell, 1.02, 0.36, 0.42, -0.26, 0.27, -0.26);
      addBarrelVaultRoof(b.secondary, b.fineTruss, 1.12, 0.15, 0.52, -0.26, 0.45, -0.26, 5);
      addBox(b.accentSoft, 0.94, 0.18, 0.04, -0.26, 0.28, -0.04);
      // Air-Traffic Control Tower
      addCylinder(b.shell, 0.065, 0.085, 0.62, 10, -0.66, 0.4, -0.34);
      addCylinder(b.accent, 0.13, 0.1, 0.14, 10, -0.66, 0.76, -0.34);
      // Parked Commercial Twin-Jet Airliner equipped with inflight terminal on front apron!
      addBox(b.cutaway, 1.02, 0.025, 0.52, -0.22, 0.1, 0.3);
      addAirlinerOnApron(b, -0.2, 0.11, 0.3, 0.42, 0.92);
      // Direct-to-Cell (D2C) MNO Cellular Lattice Tower + 3 Sector Panels (Right-Rear)
      addLatticeTower(b.fineTruss, 0.2, 0.08, 0.88, 4, 0.54, 0.09, -0.28);
      addBox(b.accent, 0.16, 0.11, 0.16, 0.54, 0.92, -0.28);
      // 3 Ground Gateway Phased-Array Radome Pods (Front-Right)
      for (const [gx, gz] of [
        [0.44, 0.2],
        [0.68, 0.2],
        [0.56, 0.42],
      ] as const) {
        pushGeodesicRadome(b.shell, 0.105, gx, 0.15, gz);
      }
      return finalizeComplex(archetype, b, {
        roofAnchorLocal: [-0.15, 0.88, -0.24],
        eastPortLocal: [0.89, 0.24, 0.0],
        westPortLocal: [-0.89, 0.24, 0.0],
        northPortLocal: [0.0, 0.24, -0.61],
        southPortLocal: [0.0, 0.24, 0.61],
        hitBoxSize: [1.88, 1.06, 1.32],
      });
    }

    // 14. Franchise Streetfront Fast-Pickup Retail Pavilion Cluster (Cutaway Bar + Striped Awning + Rooftop Cup!)
    case 'franchise_streetfront_pavilion': {
      addArchitecturalPodium(b, 1.88, 1.38, 0.09);

      // Primary 28㎡ Cutaway Flagship Streetfront Kiosk Pavilion (Left-Center)
      // Back wall, Left wall & Partial roof leaving Front (+Z) & Right corner open as architectural cutaway!
      addBox(b.shell, 1.02, 0.62, 0.1, -0.26, 0.4, -0.38);
      addBox(b.shell, 0.1, 0.62, 0.78, -0.72, 0.4, -0.04);
      addBox(b.secondary, 1.06, 0.09, 0.52, -0.26, 0.75, -0.18);
      // Recessed store interior floor + stainless front fast-pickup ice/sealer counter + rear cold refrigerators!
      addBox(b.cutaway, 0.9, 0.05, 0.72, -0.22, 0.115, 0.0);
      // Front customer order & cup-sealer bar counter
      addBox(b.accent, 0.78, 0.22, 0.16, -0.2, 0.24, 0.22);
      // Ice maker, soft-serve machine & automatic sealer on counter
      addBox(b.shell, 0.15, 0.18, 0.13, -0.44, 0.42, 0.22);
      addBox(b.warmAccent, 0.13, 0.16, 0.12, -0.2, 0.41, 0.22);
      addBox(b.accentSoft, 0.12, 0.14, 0.12, 0.02, 0.4, 0.22);
      // Rear stainless cold-storage upright cabinets against back wall
      for (const rx of [-0.52, -0.26, 0.0]) {
        addBox(b.secondary, 0.2, 0.44, 0.16, rx, 0.35, -0.24);
      }

      // Signature Cantilevered Striped Storefront Awning projecting over pickup counter!
      for (let s = 0; s < 5; s++) {
        const sx = -0.58 + s * 0.19;
        addBox(
          s % 2 === 0 ? b.accent : b.shell,
          0.185,
          0.045,
          0.32,
          sx,
          0.66,
          0.18,
          0.26,
          0,
          0,
        );
      }

      // Iconic Architectural 3D Rooftop Beverage Cup & Straw Landmark Sign!
      addRooftopBeverageCup(b, -0.34, 0.8, -0.18, 1.08);

      // Companion Compact Township Corner Kiosk on Right (communicating 63,951-store network replication!)
      addBox(b.shell, 0.52, 0.46, 0.54, 0.56, 0.32, -0.06);
      addBox(b.accent, 0.56, 0.08, 0.2, 0.56, 0.52, 0.24, 0.22, 0, 0);
      addBox(b.accentSoft, 0.38, 0.18, 0.04, 0.56, 0.32, 0.22);
      addRooftopBeverageCup(b, 0.56, 0.55, -0.06, 0.65);

      return finalizeComplex(archetype, b, {
        roofAnchorLocal: [-0.26, 1.18, -0.14],
        eastPortLocal: [0.92, 0.24, 0.0],
        westPortLocal: [-0.92, 0.24, 0.0],
        northPortLocal: [0.0, 0.24, -0.66],
        southPortLocal: [0.0, 0.24, 0.66],
        hitBoxSize: [1.94, 1.32, 1.44],
      });
    }

    // 15. Dual-Brand Second-Curve Pavilion: Lucky Cup Coffee Roastery Bar & Fulu Fresh Craft-Beer Taproom!
    case 'dual_brand_coffee_taproom_pavilion': {
      addArchitecturalPodium(b, 1.88, 1.38, 0.09);

      // Shared Rear Cold-Chain & Syrup/Bean Receiving Bay linking both brands
      addBox(b.secondary, 1.56, 0.36, 0.34, 0.0, 0.27, -0.38);

      // LEFT WING: Lucky Cup Fresh-Ground Coffee Roastery Kiosk
      addBox(b.shell, 0.72, 0.52, 0.62, -0.44, 0.35, 0.08);
      // Asymmetric mono-pitch espresso canopy roof + coffee roaster cyclone flue
      addBox(b.accent, 0.8, 0.07, 0.72, -0.44, 0.65, 0.1, 0.12, 0, 0.08);
      addCylinder(b.secondary, 0.055, 0.075, 0.32, 10, -0.62, 0.78, -0.08);
      // Cutaway front coffee counter & espresso group machine
      addBox(b.cutaway, 0.54, 0.24, 0.16, -0.44, 0.24, 0.34);
      addBox(b.warmAccent, 0.22, 0.14, 0.1, -0.44, 0.34, 0.34);

      // RIGHT WING: Fulu Community Fresh Craft-Beer Taproom (Gable Pavilion + 3 Copper/Stainless Micro-Brew Tanks!)
      addBox(b.shell, 0.74, 0.5, 0.1, 0.44, 0.34, -0.18);
      addBox(b.shell, 0.1, 0.5, 0.64, 0.76, 0.34, 0.1);
      addGableRoof(b.secondary, 0.82, 0.22, 0.72, 0.44, 0.59, 0.08);
      // Open taproom cutaway exposing 3 gleaming craft-beer bright fermentation tanks & draft tap bar!
      addBox(b.cutaway, 0.62, 0.05, 0.56, 0.4, 0.115, 0.12);
      for (const bx of [0.22, 0.42, 0.62]) {
        addSiloWithHopper(b.warmAccent, b.fineTruss, 0.075, 0.24, 0.05, 0.06, bx, 0.14, 0.02);
      }
      addBox(b.accent, 0.52, 0.18, 0.12, 0.4, 0.22, 0.32);

      return finalizeComplex(archetype, b, {
        roofAnchorLocal: [0.0, 0.86, -0.04],
        eastPortLocal: [0.92, 0.24, 0.0],
        westPortLocal: [-0.92, 0.24, 0.0],
        northPortLocal: [0.0, 0.24, -0.66],
        southPortLocal: [0.0, 0.24, 0.66],
        hitBoxSize: [1.94, 1.02, 1.44],
      });
    }
  }
}

function pushSphereDome(
  bucket: THREE.BufferGeometry[],
  radius: number,
  x: number,
  baseY: number,
  z: number,
): void {
  const dome = new THREE.SphereGeometry(radius, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
  // Center dome base cleanly on baseY (guard .toNonIndexed() for MIN-6)
  const nonIndexed = dome.index ? dome.toNonIndexed() : dome.clone();
  dome.dispose();
  nonIndexed.translate(x, baseY, z);
  for (const attrName of Object.keys(nonIndexed.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal') {
      nonIndexed.deleteAttribute(attrName);
    }
  }
  nonIndexed.computeVertexNormals();
  bucket.push(nonIndexed);
}

function pushGeodesicRadome(
  bucket: THREE.BufferGeometry[],
  radius: number,
  x: number,
  centerY: number,
  z: number,
): void {
  const geo = new THREE.IcosahedronGeometry(radius, 1);
  // IcosahedronGeometry is already non-indexed in Three.js; guard prevents console warning spam (MIN-6)
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  geo.dispose();
  nonIndexed.translate(x, centerY, z);
  for (const attrName of Object.keys(nonIndexed.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal') {
      nonIndexed.deleteAttribute(attrName);
    }
  }
  nonIndexed.computeVertexNormals();
  bucket.push(nonIndexed);
}
