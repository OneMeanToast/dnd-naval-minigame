import { GameState, Hex } from '@/game/types';
import { fromWorld, world } from '@/game/hex';

/**
 * Grand 3D visual scale multiplier per hex.
 * Expands the 3D ocean & archipelago scale (~3.03 world units per hex)
 * for sweeping volcanic straits and monumental island massifs without
 * altering the deterministic rules engine coordinates.
 */
export const SCENE_SCALE = 1.75;

export function sceneWorld(h: Hex): { x: number; z: number } {
  const p = world(h);
  return { x: p.x * SCENE_SCALE, z: p.z * SCENE_SCALE };
}

export function worldToHex(x: number, z: number): Hex {
  return fromWorld(x / SCENE_SCALE, z / SCENE_SCALE);
}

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
  shieldAbsorbed?: number;
  hullDamage?: number;
  createdAt: number;
}

export interface TablePingEvent {
  id: number;
  hex: Hex;
  createdAt: number;
}

export interface ShipHitReaction {
  token: number;
  kind: 'shield' | 'hull' | 'crit';
}

export interface BattlefieldSceneProps {
  s: GameState;
  titleMode?: boolean;
  selectedId: string | null;
  activeWeaponId: string | null;
  hoveredWeaponId: string | null;
  activeAbilityId: string | null;
  interactionMode: InteractionMode;
  hoveredHex: Hex | null;
  onHoverHex: (h: Hex | null) => void;
  onSelectShip: (id: string) => void;
  onHexClick: (h: Hex, shiftKey?: boolean) => void;
  reachablePaths: Map<string, Hex[]>;
  validWeaponTargets: Set<string>;
  validAbilityTargets: Set<string>;
  validTranslationHexes: Set<string>;
  showThreatZones: boolean;
  opRangeOverlay: { hex: Hex; radius: number } | null;
  pings: TablePingEvent[];
  cameraMode: CameraMode;
  reduced: boolean;
  speed: number;
  focusSelected: boolean;
  cinematicTarget: Hex | null;
  cameraRevision: number;
  vfxQueue: CombatEffectEvent[];
  shipPaths: Record<string, { path: Hex[]; stamp: number }>;
  shipHits: Record<string, ShipHitReaction>;
  shipFires: Record<string, number>;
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
  const w1 = Math.sin(x * 0.16 + z * 0.11 + time * 1.15) * 0.15;
  const w2 = Math.cos(x * 0.1 - z * 0.19 + time * 0.88) * 0.11;
  const w3 = Math.sin((x - z) * 0.28 + time * 1.65) * 0.055;
  return w1 + w2 + w3;
}

export function getOceanSlope(x: number, z: number, time: number): { dx: number; dz: number } {
  const eps = 0.35;
  const hL = getOceanHeight(x - eps, z, time);
  const hR = getOceanHeight(x + eps, z, time);
  const hD = getOceanHeight(x, z - eps, time);
  const hU = getOceanHeight(x, z + eps, time);
  return {
    dx: (hR - hL) / (2 * eps),
    dz: (hU - hD) / (2 * eps),
  };
}
