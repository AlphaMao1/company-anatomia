import type { Transition } from 'framer-motion';

/**
 * Unified spring physics & 450ms Blueprint Morph timeline constants (frontend-aesthetic-harness & A-11).
 */

export const SPRING_SNAPPY: Transition = {
  type: 'spring',
  stiffness: 440,
  damping: 36,
  mass: 0.85,
};

export const SPRING_MORPH: Transition = {
  type: 'spring',
  stiffness: 320,
  damping: 30,
  mass: 0.95,
};

export const SPRING_DRAWER: Transition = {
  type: 'spring',
  stiffness: 380,
  damping: 34,
  mass: 0.9,
};

export const INSTANT_REDUCED_MOTION: Transition = {
  duration: 0,
};

export const BLUEPRINT_MORPH_TIMELINE = {
  /** 0-220ms: 3D orthographic camera inverse-aligns to 2.5D master pose */
  cameraAlignEndMs: 220,
  /** 220-340ms: 1px engineering blueprint registration grid flashes & dissolves */
  blueprintDissolveEndMs: 340,
  /** 340-450ms: 2.5D cutaway settles at 25% light explode, left rail collapses to 60px, BOM ledger enters */
  totalDurationMs: 450,
  /** Automatic gentle gap reveal on entering S6 */
  entryExplodeRatio: 0.25,
} as const;
