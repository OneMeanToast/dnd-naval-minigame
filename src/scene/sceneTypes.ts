import { GameState, Hex } from '@/game/types';

export type InteractionMode = 'select' | 'move' | 'weapon' | 'ability';

export type CameraMode = 'cinematic' | 'tactical';

export interface CombatEffectEvent {
  id: number;
  kind:
    | 'volley'
    | 'aether_lance'
    | 'disruption_pulse'
    | 'ward_screen'
    | 'brace'
    | 'storm_veil'
    | 'repair'
    | 'emergency_translation';
  from: Hex;
  to: Hex;
  fromFacing: number;
  weaponArc?: 'port' | 'starboard' | 'bow' | 'all';
  hit?: boolean;
  critical?: boolean;
  damageText?: string;
  destroyed?: boolean;
  createdAt: number;
}

export interface BattlefieldSceneProps {
  s: GameState;
  titleMode?: boolean;
  selectedId: string | null;
  activeWeaponId: string | null;
  activeAbilityId: string | null;
  interactionMode: InteractionMode;
  hoveredHex: Hex | null;
  onHoverHex: (h: Hex | null) => void;
  onSelectShip: (id: string) => void;
  onHexClick: (h: Hex) => void;
  reachablePaths: Map<string, Hex[]>;
  validWeaponTargets: Set<string>;
  validAbilityTargets: Set<string>;
  validTranslationHexes: Set<string>;
  cameraMode: CameraMode;
  reduced: boolean;
  speed: number;
  focusSelected: boolean;
  cameraRevision: number;
  vfxQueue: CombatEffectEvent[];
  shipPaths: Record<string, { path: Hex[]; stamp: number }>;
  showPlates: boolean;
}

/** Deterministic hash in [0, 1) for procedural terrain variation. */
export function seeded01(seed: number): number {
  let x = (seed ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/**
 * Analytical ocean height function mirroring OceanShader.tsx vertex waves
 * so ships naturally pitch, roll, and heave on the real sea surface.
 */
export function getOceanHeight(x: number, z: number, time: number): number {
  const w1 = Math.sin(x * 0.24 + z * 0.16 + time * 1.15) * 0.12;
  const w2 = Math.cos(x * 0.15 - z * 0.28 + time * 0.88) * 0.09;
  const w3 = Math.sin((x - z) * 0.42 + time * 1.65) * 0.045;
  return w1 + w2 + w3;
}

export function getOceanSlope(x: number, z: number, time: number): { dx: number; dz: number } {
  const eps = 0.25;
  const hL = getOceanHeight(x - eps, z, time);
  const hR = getOceanHeight(x + eps, z, time);
  const hD = getOceanHeight(x, z - eps, time);
  const hU = getOceanHeight(x, z + eps, time);
  return {
    dx: (hR - hL) / (2 * eps),
    dz: (hU - hD) / (2 * eps),
  };
}
