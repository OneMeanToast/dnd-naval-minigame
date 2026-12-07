import { GameState } from '@/game/types';
import { SCENE_SCALE, sceneWorld, seeded01 } from './sceneTypes';

export type IslandVariantKey =
  | 'harbor_fort'
  | 'volcanic_caldera'
  | 'viaduct_falls'
  | 'ruined_atoll'
  | 'crescent_ridge'
  | 'seastack_crags'
  | 'twin_atolls'
  | 'sunken_citadel'
  | 'jungle_mesa';

export const ISLAND_VARIANTS: readonly IslandVariantKey[] = [
  'harbor_fort',
  'viaduct_falls',
  'volcanic_caldera',
  'sunken_citadel',
  'jungle_mesa',
  'crescent_ridge',
  'twin_atolls',
  'ruined_atoll',
  'seastack_crags',
];

export interface OuterLandmark {
  id: string;
  kind: 'island' | 'reef' | 'leviathan';
  x: number;
  z: number;
  size: number;
  shoalRadius: number;
  variant?: IslandVariantKey;
  flipX: boolean;
  tiltZ: number;
  reliefHeight: number;
}

/**
 * Computes the expansive surrounding Shattered Teeth outer archipelago ring
 * (islands, sea-stack chains, shipwreck reefs, and leviathan bone shoals)
 * so both IllustratedTerrain and OceanShader's O(1) shoal map share exact coordinates.
 */
export function computeOuterArchipelago(terrain: GameState['terrain']): {
  landmarks: OuterLandmark[];
  mapBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const t of terrain) {
    const p = sceneWorld(t.hex);
    minX = Math.min(minX, p.x - 1.1 * SCENE_SCALE);
    maxX = Math.max(maxX, p.x + 1.1 * SCENE_SCALE);
    minZ = Math.min(minZ, p.z - 1.1 * SCENE_SCALE);
    maxZ = Math.max(maxZ, p.z + 1.1 * SCENE_SCALE);
  }

  const midX = (minX + maxX) * 0.5;
  const midZ = (minZ + maxZ) * 0.5;
  const halfW = (maxX - minX) * 0.5;
  const halfD = (maxZ - minZ) * 0.5;

  const specs: {
    kind: 'island' | 'reef' | 'leviathan';
    dx: number;
    dz: number;
    size: number;
    variant?: IslandVariantKey;
    flipX: boolean;
  }[] = [
    // Northern sweeping volcanic mountain chain & hidden citadels
    { kind: 'island', dx: -halfW - 14, dz: -halfD - 11, size: 19, variant: 'crescent_ridge', flipX: false },
    { kind: 'island', dx: -halfW * 0.52, dz: -halfD - 15, size: 22, variant: 'jungle_mesa', flipX: false },
    { kind: 'leviathan', dx: -halfW * 0.08, dz: -halfD - 10, size: 15, flipX: false },
    { kind: 'island', dx: halfW * 0.34, dz: -halfD - 14, size: 21, variant: 'viaduct_falls', flipX: true },
    { kind: 'island', dx: halfW * 0.86, dz: -halfD - 11, size: 19, variant: 'volcanic_caldera', flipX: false },
    { kind: 'island', dx: halfW + 18, dz: -halfD - 15, size: 18, variant: 'seastack_crags', flipX: true },

    // Western flanking archipelago & Kryn approach islets
    { kind: 'island', dx: -halfW - 18, dz: -halfD * 0.38, size: 20, variant: 'twin_atolls', flipX: false },
    { kind: 'reef', dx: -halfW - 11, dz: halfD * 0.08, size: 13, flipX: true },
    { kind: 'island', dx: -halfW - 17, dz: halfD * 0.58, size: 19, variant: 'harbor_fort', flipX: true },
    { kind: 'island', dx: -halfW - 14, dz: halfD + 12, size: 18, variant: 'ruined_atoll', flipX: false },

    // Southern sprawling volcanic shelf & leviathan graveyard
    { kind: 'island', dx: -halfW * 0.55, dz: halfD + 14, size: 20, variant: 'sunken_citadel', flipX: false },
    { kind: 'leviathan', dx: -halfW * 0.05, dz: halfD + 11, size: 16, flipX: true },
    { kind: 'island', dx: halfW * 0.42, dz: halfD + 14, size: 21, variant: 'twin_atolls', flipX: true },
    { kind: 'island', dx: halfW * 0.92, dz: halfD + 12, size: 17, variant: 'seastack_crags', flipX: false },
    { kind: 'island', dx: halfW + 16, dz: halfD + 15, size: 19, variant: 'jungle_mesa', flipX: true },

    // Far outer deep-horizon silhouettes for grand ocean expanse
    { kind: 'island', dx: -halfW * 0.85, dz: -halfD - 32, size: 26, variant: 'volcanic_caldera', flipX: true },
    { kind: 'island', dx: halfW * 0.12, dz: -halfD - 34, size: 28, variant: 'crescent_ridge', flipX: true },
    { kind: 'island', dx: halfW * 0.95, dz: -halfD - 31, size: 24, variant: 'sunken_citadel', flipX: false },
  ];

  const landmarks: OuterLandmark[] = specs.map((spec, idx) => ({
    id: `outer-${idx}`,
    kind: spec.kind,
    x: midX + spec.dx,
    z: midZ + spec.dz,
    size: spec.size,
    shoalRadius: spec.size * (spec.kind === 'island' ? 0.34 : 0.38),
    variant: spec.variant,
    flipX: spec.flipX,
    tiltZ: (seeded01(idx * 41 + 9) - 0.5) * 0.14,
    reliefHeight: spec.kind === 'island' ? 1.45 : 0.3,
  }));

  return {
    landmarks,
    mapBounds: { minX, maxX, minZ, maxZ },
  };
}
