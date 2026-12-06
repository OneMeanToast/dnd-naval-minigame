'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { GameState, Hex } from '@/game/types';
import { key } from '@/game/hex';
import { SCENE_SCALE, sceneWorld, seeded01 } from './sceneTypes';
import { getGlowSpriteTexture } from './pbrTextures';

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

function mapAsset(filename: string): string {
  return `${BASE_PATH}/assets/map/${filename}`;
}

type IslandVariantKey =
  | 'harbor_fort'
  | 'volcanic_caldera'
  | 'viaduct_falls'
  | 'ruined_atoll'
  | 'crescent_ridge'
  | 'seastack_crags';

const ISLAND_VARIANTS: readonly IslandVariantKey[] = [
  'harbor_fort',
  'viaduct_falls',
  'volcanic_caldera',
  'crescent_ridge',
  'ruined_atoll',
  'seastack_crags',
];

const ISLAND_FILES: Record<IslandVariantKey, { color: string; height: string }> = {
  harbor_fort: {
    color: mapAsset('island_harbor_fort.webp'),
    height: mapAsset('island_harbor_fort_height.webp'),
  },
  volcanic_caldera: {
    color: mapAsset('island_volcanic_caldera.webp'),
    height: mapAsset('island_volcanic_caldera_height.webp'),
  },
  viaduct_falls: {
    color: mapAsset('island_viaduct_falls.webp'),
    height: mapAsset('island_viaduct_falls_height.webp'),
  },
  ruined_atoll: {
    color: mapAsset('island_ruined_atoll.webp'),
    height: mapAsset('island_ruined_atoll_height.webp'),
  },
  crescent_ridge: {
    color: mapAsset('island_crescent_ridge.webp'),
    height: mapAsset('island_crescent_ridge_height.webp'),
  },
  seastack_crags: {
    color: mapAsset('island_seastack_crags.webp'),
    height: mapAsset('island_seastack_crags_height.webp'),
  },
};

const REEF_FILE = mapAsset('reef_shoal_rocks.webp');
const STORM_FILE = mapAsset('arcane_storm_vortex.webp');

const HEX_NEIGHBOR_DIRS: readonly [number, number][] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

interface HexCluster {
  id: string;
  hexes: Hex[];
  cx: number;
  cz: number;
  width: number;
  depth: number;
  span: number;
  seed: number;
}

function groupHexClusters(hexes: Hex[]): HexCluster[] {
  const byKey = new Map<string, Hex>();
  for (const h of hexes) byKey.set(key(h), h);
  const visited = new Set<string>();
  const clusters: HexCluster[] = [];

  for (const start of hexes) {
    const startKey = key(start);
    if (visited.has(startKey)) continue;
    const queue: Hex[] = [start];
    const members: Hex[] = [];
    visited.add(startKey);

    while (queue.length > 0) {
      const cur = queue.shift()!;
      members.push(cur);
      for (const [dq, dr] of HEX_NEIGHBOR_DIRS) {
        const nk = `${cur.q + dq},${cur.r + dr}`;
        if (!visited.has(nk) && byKey.has(nk)) {
          visited.add(nk);
          queue.push(byKey.get(nk)!);
        }
      }
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let sumX = 0;
    let sumZ = 0;
    for (const m of members) {
      const p = sceneWorld(m);
      sumX += p.x;
      sumZ += p.z;
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }

    const cx = sumX / members.length;
    const cz = sumZ / members.length;
    const pad = 1.95 * SCENE_SCALE;
    const width = maxX - minX + pad;
    const depth = maxZ - minZ + pad;
    const span = Math.max(width, depth);
    const seed = members[0].q * 73 + members[0].r * 139 + members.length * 31;

    clusters.push({
      id: startKey,
      hexes: members,
      cx,
      cz,
      width,
      depth,
      span,
      seed,
    });
  }

  return clusters;
}

/**
 * Hand-painted 2.5D illustrated island massif with gentle tactile bas-relief
 * elevation from its derived heightmap, warm/arcane micro-glow, and crisp
 * grounded contact shadow over the animated ocean shader.
 */
function IllustratedIslandPlate({
  x,
  z,
  sizeX,
  sizeZ,
  reliefHeight,
  variant,
  colorTex,
  heightTex,
  flipX,
  tiltZ,
  reduced,
  isOuterRim,
}: {
  x: number;
  z: number;
  sizeX: number;
  sizeZ: number;
  reliefHeight: number;
  variant: IslandVariantKey;
  colorTex: THREE.Texture;
  heightTex: THREE.Texture;
  flipX: boolean;
  tiltZ: number;
  reduced: boolean;
  isOuterRim?: boolean;
}) {
  const embersRef = useRef<THREE.Points>(null);
  const glowRef = useRef<THREE.Mesh>(null);
  const glowSprite = useMemo(() => getGlowSpriteTexture(), []);

  const emberPositions = useMemo(() => {
    if (variant !== 'volcanic_caldera' || isOuterRim) return null;
    const count = 24;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = seeded01(i * 19 + 3) * Math.PI * 2;
      const r = seeded01(i * 23 + 7) * sizeX * 0.14;
      arr[i * 3] = Math.cos(a) * r;
      arr[i * 3 + 1] = reliefHeight * 0.7 + seeded01(i * 31 + 11) * 2.6;
      arr[i * 3 + 2] = Math.sin(a) * r;
    }
    return arr;
  }, [variant, isOuterRim, sizeX, reliefHeight]);

  useFrame((state, delta) => {
    if (reduced) return;
    const t = state.clock.elapsedTime;
    if (glowRef.current) {
      const pulse = 0.85 + Math.sin(t * 2.4 + x * 0.2) * 0.18;
      glowRef.current.scale.setScalar(pulse);
    }
    if (embersRef.current) {
      const attr = embersRef.current.geometry.attributes.position as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const count = arr.length / 3;
      for (let i = 0; i < count; i++) {
        arr[i * 3 + 1] += delta * (0.45 + (i % 4) * 0.12);
        arr[i * 3] += Math.sin(t * 1.4 + i) * delta * 0.14;
        if (arr[i * 3 + 1] > reliefHeight + 3.2) {
          arr[i * 3 + 1] = reliefHeight * 0.65;
        }
      }
      attr.needsUpdate = true;
    }
  });

  // Subtle dark contact halo beneath the island silhouette so it sits firmly in the sea
  return (
    <group position={[x, 0, z]}>
      {/* Soft deep-water coastal shadow grounding the island into the ocean */}
      <mesh
        position={[0.35, 0.04, 0.45]}
        rotation={[-Math.PI / 2, 0, tiltZ]}
        scale={[flipX ? -1 : 1, 1, 1]}
      >
        <planeGeometry args={[sizeX * 1.03, sizeZ * 1.03]} />
        <meshBasicMaterial
          alphaMap={heightTex}
          color="#020a10"
          transparent
          opacity={isOuterRim ? 0.35 : 0.56}
          depthWrite={false}
        />
      </mesh>

      {/* Main 2.5D hand-painted illustrated island with smooth tactile relief locked flush into sea */}
      <mesh
        position={[0, 0.05, 0]}
        rotation={[-Math.PI / 2, 0, tiltZ]}
        scale={[flipX ? -1 : 1, 1, 1]}
        receiveShadow
      >
        <planeGeometry args={[sizeX, sizeZ, isOuterRim ? 12 : 24, isOuterRim ? 12 : 24]} />
        <meshStandardMaterial
          map={colorTex}
          displacementMap={heightTex}
          displacementScale={reliefHeight}
          displacementBias={-0.08}
          transparent
          alphaTest={0.04}
          roughness={0.86}
          metalness={0.04}
          side={THREE.DoubleSide}
          color={isOuterRim ? '#8fa5b8' : '#ffffff'}
        />
      </mesh>

      {/* Subtle warm molten glow & drifting embers over volcanic caldera islands */}
      {variant === 'volcanic_caldera' && !isOuterRim && (
        <>
          <mesh
            ref={glowRef}
            position={[0, reliefHeight * 0.92 + 0.18, -sizeZ * 0.02]}
            rotation={[-Math.PI / 2, 0, 0]}
          >
            <planeGeometry args={[sizeX * 0.34, sizeZ * 0.34]} />
            <meshBasicMaterial
              map={glowSprite}
              color="#ff7a24"
              transparent
              opacity={0.44}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
          {emberPositions && (
            <points ref={embersRef}>
              <bufferGeometry>
                <bufferAttribute attach="attributes-position" args={[emberPositions, 3]} />
              </bufferGeometry>
              <pointsMaterial
                map={glowSprite}
                color="#ff9d42"
                size={0.42}
                transparent
                opacity={0.82}
                depthWrite={false}
                blending={THREE.AdditiveBlending}
              />
            </points>
          )}
        </>
      )}

      {/* Subtle violet arcane aura over Aeorian runic obelisk islands */}
      {variant === 'ruined_atoll' && !isOuterRim && (
        <mesh
          ref={glowRef}
          position={[
            (flipX ? -1 : 1) * sizeX * 0.16,
            reliefHeight * 0.85 + 0.35,
            -sizeZ * 0.24,
          ]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[sizeX * 0.26, sizeZ * 0.26]} />
          <meshBasicMaterial
            map={glowSprite}
            color="#b778ff"
            transparent
            opacity={0.36}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}
    </group>
  );
}

/**
 * Illustrated luminous turquoise reef shoal cluster nestled flush into the ocean.
 */
function IllustratedReefShoal({
  x,
  z,
  sizeX,
  sizeZ,
  reefTex,
  flipX,
  tiltZ,
}: {
  x: number;
  z: number;
  sizeX: number;
  sizeZ: number;
  reefTex: THREE.Texture;
  flipX: boolean;
  tiltZ: number;
}) {
  return (
    <mesh
      position={[x, 0.14, z]}
      rotation={[-Math.PI / 2, 0, tiltZ]}
      scale={[flipX ? -1 : 1, 1, 1]}
      receiveShadow
    >
      <planeGeometry args={[sizeX, sizeZ, 12, 12]} />
      <meshStandardMaterial
        map={reefTex}
        transparent
        opacity={0.94}
        roughness={0.45}
        metalness={0.08}
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

/**
 * Floating 2.5D parallax swirling violet-gold arcane tempest cloud vortex.
 */
function IllustratedArcaneStorm({
  x,
  z,
  size,
  stormTex,
  reduced,
}: {
  x: number;
  z: number;
  size: number;
  stormTex: THREE.Texture;
  reduced: boolean;
}) {
  const lowerRef = useRef<THREE.Mesh>(null);
  const upperRef = useRef<THREE.Mesh>(null);

  useFrame((state, delta) => {
    if (reduced) return;
    const t = state.clock.elapsedTime;
    if (lowerRef.current) {
      lowerRef.current.rotation.z -= delta * 0.22;
      const mat = lowerRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.72 + Math.sin(t * 2.1 + x) * 0.1;
    }
    if (upperRef.current) {
      upperRef.current.rotation.z += delta * 0.34;
      const mat = upperRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.42 + Math.sin(t * 3.7 + z) * 0.14;
    }
  });

  return (
    <group position={[x, 0, z]}>
      {/* Main swirling storm cloud canopy */}
      <mesh ref={lowerRef} position={[0, 1.35, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[size, size]} />
        <meshBasicMaterial
          map={stormTex}
          transparent
          opacity={0.78}
          depthWrite={false}
        />
      </mesh>
      {/* Upper additive lightning / rune veil for true 2.5D parallax */}
      <mesh ref={upperRef} position={[0, 2.05, 0]} rotation={[-Math.PI / 2, 0, 1.1]}>
        <planeGeometry args={[size * 0.82, size * 0.82]} />
        <meshBasicMaterial
          map={stormTex}
          color="#d8b4ff"
          transparent
          opacity={0.46}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

/**
 * Feathered painterly seafoam current streams painted softly into rough_sea hexes.
 */
function RoughSeaCurrents({
  hexes,
  reduced,
}: {
  hexes: Hex[];
  reduced: boolean;
}) {
  const streamTex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 128);

    const drawRibbon = (yBase: number, amp: number, width: number, alpha: number) => {
      const grad = ctx.createLinearGradient(0, 0, 256, 0);
      grad.addColorStop(0, 'rgba(130, 225, 235, 0)');
      grad.addColorStop(0.22, `rgba(145, 232, 240, ${alpha})`);
      grad.addColorStop(0.55, `rgba(215, 248, 252, ${alpha * 1.15})`);
      grad.addColorStop(0.82, `rgba(120, 215, 228, ${alpha * 0.85})`);
      grad.addColorStop(1, 'rgba(120, 215, 228, 0)');
      ctx.strokeStyle = grad;
      ctx.lineCap = 'round';
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let x = 14; x <= 242; x += 4) {
        const t = (x - 14) / 228;
        const y = yBase + Math.sin(t * Math.PI * 2.2) * amp;
        if (x === 14) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    ctx.filter = 'blur(3.5px)';
    drawRibbon(34, 9, 10, 0.34);
    drawRibbon(64, 11, 13, 0.44);
    drawRibbon(96, 8, 9, 0.3);
    ctx.filter = 'blur(1px)';
    drawRibbon(34, 9, 3, 0.45);
    drawRibbon(64, 11, 4, 0.58);
    drawRibbon(96, 8, 2.8, 0.4);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => {
    return () => {
      streamTex.dispose();
    };
  }, [streamTex]);

  const groupRef = useRef<THREE.Group>(null);

  useFrame((state) => {
    if (!groupRef.current || reduced) return;
    const t = state.clock.elapsedTime;
    groupRef.current.children.forEach((child, idx) => {
      const m = child as THREE.Mesh;
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.55 + Math.sin(t * 2.0 + idx * 1.1) * 0.16;
    });
  });

  if (hexes.length === 0) return null;

  return (
    <group ref={groupRef}>
      {hexes.map((h) => {
        const p = sceneWorld(h);
        const angle = (seeded01(h.q * 17 + h.r * 29) - 0.5) * 0.45 - 0.15;
        return (
          <mesh
            key={key(h)}
            position={[p.x, 0.13, p.z]}
            rotation={[-Math.PI / 2, 0, angle]}
          >
            <planeGeometry args={[2.15 * SCENE_SCALE, 1.55 * SCENE_SCALE]} />
            <meshBasicMaterial
              map={streamTex}
              transparent
              opacity={0.62}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        );
      })}
    </group>
  );
}

/**
 * Flanking compact hand-painted basalt sea-stacks guarding narrow_channel hexes.
 */
function NarrowChannelPillars({
  hexes,
  cragTex,
  cragHeightTex,
}: {
  hexes: Hex[];
  cragTex: THREE.Texture;
  cragHeightTex: THREE.Texture;
}) {
  if (hexes.length === 0) return null;
  const cragSize = 1.65 * SCENE_SCALE;

  return (
    <group>
      {hexes.map((h) => {
        const p = sceneWorld(h);
        return (
          <group key={key(h)} position={[p.x, 0, p.z]}>
            {([-1, 1] as const).map((side) => (
              <mesh
                key={side}
                position={[side * 0.72 * SCENE_SCALE, 0.08, side * 0.36 * SCENE_SCALE]}
                rotation={[-Math.PI / 2, 0, side * 0.12]}
                scale={[side, 1, 1]}
              >
                <planeGeometry args={[cragSize, cragSize, 16, 16]} />
                <meshStandardMaterial
                  map={cragTex}
                  displacementMap={cragHeightTex}
                  displacementScale={0.95}
                  transparent
                  alphaTest={0.05}
                  roughness={0.86}
                  metalness={0.04}
                  side={THREE.DoubleSide}
                />
              </mesh>
            ))}
          </group>
        );
      })}
    </group>
  );
}

/**
 * Eastern Astrolabe Perimeter tactical goal beacons painted cleanly onto the sea chart.
 */
function AstrolabePerimeterBeacons({
  hexes,
  corridorOpen,
  reduced,
}: {
  hexes: Hex[];
  corridorOpen: boolean;
  reduced: boolean;
}) {
  const ref = useRef<THREE.Group>(null);
  const glowSprite = useMemo(() => getGlowSpriteTexture(), []);

  useFrame((state) => {
    if (!ref.current || reduced) return;
    const t = state.clock.elapsedTime;
    ref.current.children.forEach((child, idx) => {
      const s = 1 + Math.sin(t * 2.4 + idx * 0.85) * 0.06;
      child.scale.set(s, 1, s);
    });
  });

  if (hexes.length === 0) return null;

  const ringColor = corridorOpen ? '#ffd876' : '#c084ff';

  return (
    <group ref={ref}>
      {hexes.map((h) => {
        const p = sceneWorld(h);
        return (
          <group key={key(h)} position={[p.x, 0.15, p.z]}>
            <mesh rotation={[-Math.PI / 2, 0, Math.PI / 6]}>
              <ringGeometry args={[0.72 * SCENE_SCALE, 0.86 * SCENE_SCALE, 6]} />
              <meshBasicMaterial
                color={ringColor}
                transparent
                opacity={corridorOpen ? 0.68 : 0.45}
                depthWrite={false}
                blending={THREE.AdditiveBlending}
              />
            </mesh>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
              <planeGeometry args={[2.1 * SCENE_SCALE, 2.1 * SCENE_SCALE]} />
              <meshBasicMaterial
                map={glowSprite}
                color={ringColor}
                transparent
                opacity={corridorOpen ? 0.28 : 0.18}
                depthWrite={false}
                blending={THREE.AdditiveBlending}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/**
 * Illustrated 2.5D Shattered Teeth Battlemap Terrain System:
 * Replaces procedural cones & ribbon waterfalls with cohesive hand-painted
 * dark-fantasy volcanic islands, turquoise shipwreck reefs, and floating
 * arcane storm vortices rendered with subtle tactile 2.5D bas-relief.
 */
export function IllustratedTerrain({
  s,
  corridorOpen,
  reduced,
}: {
  s: GameState;
  corridorOpen: boolean;
  reduced: boolean;
}) {
  const textureUrls = useMemo(
    () => [
      ...ISLAND_VARIANTS.map((v) => ISLAND_FILES[v].color),
      ...ISLAND_VARIANTS.map((v) => ISLAND_FILES[v].height),
      REEF_FILE,
      STORM_FILE,
    ],
    []
  );

  const loaded = useLoader(THREE.TextureLoader, textureUrls);

  const textures = useMemo(() => {
    const colorMap = {} as Record<IslandVariantKey, THREE.Texture>;
    const heightMap = {} as Record<IslandVariantKey, THREE.Texture>;
    const n = ISLAND_VARIANTS.length;

    ISLAND_VARIANTS.forEach((v, i) => {
      const c = loaded[i];
      c.colorSpace = THREE.SRGBColorSpace;
      c.anisotropy = 8;
      c.needsUpdate = true;
      colorMap[v] = c;

      const h = loaded[n + i];
      h.colorSpace = THREE.NoColorSpace;
      h.needsUpdate = true;
      heightMap[v] = h;
    });

    const reefTex = loaded[n * 2];
    reefTex.colorSpace = THREE.SRGBColorSpace;
    reefTex.anisotropy = 8;
    reefTex.needsUpdate = true;

    const stormTex = loaded[n * 2 + 1];
    stormTex.colorSpace = THREE.SRGBColorSpace;
    stormTex.anisotropy = 4;
    stormTex.needsUpdate = true;

    return { colorMap, heightMap, reefTex, stormTex };
  }, [loaded]);

  const {
    islandClusters,
    reefClusters,
    stormHexes,
    roughHexes,
    narrowHexes,
    perimeterHexes,
    batteryHexes,
    outerRimIslands,
  } = useMemo(() => {
    const islandHexes: Hex[] = [];
    const reefHexes: Hex[] = [];
    const storms: Hex[] = [];
    const roughs: Hex[] = [];
    const narrows: Hex[] = [];
    const perims: Hex[] = [];
    const batteries: Hex[] = [];

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (const t of s.terrain) {
      const p = sceneWorld(t.hex);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);

      switch (t.terrain) {
        case 'volcanic_island':
          islandHexes.push(t.hex);
          break;
        case 'reef':
          reefHexes.push(t.hex);
          break;
        case 'arcane_storm':
          storms.push(t.hex);
          break;
        case 'rough_sea':
          roughs.push(t.hex);
          break;
        case 'narrow_channel':
          narrows.push(t.hex);
          break;
        case 'astrolabe_perimeter':
          perims.push(t.hex);
          break;
        case 'coastal_battery':
          batteries.push(t.hex);
          break;
        default:
          break;
      }
    }

    const islands = groupHexClusters(islandHexes);
    const reefs = groupHexClusters(reefHexes);

    // Frame the playable archipelago with scenic distant illustrated volcanic islets
    const midX = (minX + maxX) * 0.5;
    const midZ = (minZ + maxZ) * 0.5;
    const halfW = (maxX - minX) * 0.5;
    const halfD = (maxZ - minZ) * 0.5;

    const rimConfigs: {
      dx: number;
      dz: number;
      size: number;
      variant: IslandVariantKey;
      flipX: boolean;
    }[] = [
      { dx: -halfW - 14, dz: -halfD - 10, size: 17, variant: 'crescent_ridge', flipX: false },
      { dx: -halfW * 0.25, dz: -halfD - 13, size: 19, variant: 'viaduct_falls', flipX: true },
      { dx: halfW * 0.45, dz: -halfD - 12, size: 18, variant: 'volcanic_caldera', flipX: false },
      { dx: -halfW - 15, dz: halfD + 9, size: 16, variant: 'ruined_atoll', flipX: true },
      { dx: halfW * 0.1, dz: halfD + 13, size: 18, variant: 'harbor_fort', flipX: true },
      { dx: halfW * 0.8, dz: halfD + 11, size: 15, variant: 'seastack_crags', flipX: false },
    ];

    const outer = rimConfigs.map((cfg, idx) => ({
      id: `rim-${idx}`,
      x: midX + cfg.dx,
      z: midZ + cfg.dz,
      size: cfg.size,
      variant: cfg.variant,
      flipX: cfg.flipX,
      tiltZ: (seeded01(idx * 37 + 5) - 0.5) * 0.16,
    }));

    return {
      islandClusters: islands,
      reefClusters: reefs,
      stormHexes: storms,
      roughHexes: roughs,
      narrowHexes: narrows,
      perimeterHexes: perims,
      batteryHexes: batteries,
      outerRimIslands: outer,
    };
  }, [s.terrain]);

  return (
    <group>
      {/* Playable Volcanic Island Massifs — each cluster gets a distinct hand-painted illustration */}
      {islandClusters.map((cluster, idx) => {
        // Assign distinct curated variants across the archipelago so neighboring islands look unique
        const variant: IslandVariantKey =
          cluster.hexes.length === 1
            ? idx % 2 === 0
              ? 'harbor_fort'
              : 'viaduct_falls'
            : ISLAND_VARIANTS[idx % ISLAND_VARIANTS.length];

        // Scale cleanly to hug the exact impassable hex footprint without crowding shipping lanes
        const footprint = cluster.span * (cluster.hexes.length === 1 ? 1.34 : 1.18);
        const relief = cluster.hexes.length === 1 ? 0.65 : 0.95;
        const flipX = seeded01(cluster.seed + 11) > 0.5;
        const tiltZ = (seeded01(cluster.seed + 29) - 0.5) * 0.14;

        return (
          <IllustratedIslandPlate
            key={cluster.id}
            x={cluster.cx}
            z={cluster.cz}
            sizeX={footprint}
            sizeZ={footprint}
            reliefHeight={relief}
            variant={variant}
            colorTex={textures.colorMap[variant]}
            heightTex={textures.heightMap[variant]}
            flipX={flipX}
            tiltZ={tiltZ}
            reduced={reduced}
          />
        );
      })}

      {/* Compact rocky sea-stack pedestal grounding every Coastal Battery fortification */}
      {batteryHexes.map((h) => {
        const p = sceneWorld(h);
        const sz = 2.35 * SCENE_SCALE;
        return (
          <IllustratedIslandPlate
            key={`bat-base-${key(h)}`}
            x={p.x}
            z={p.z}
            sizeX={sz}
            sizeZ={sz}
            reliefHeight={0.65}
            variant="seastack_crags"
            colorTex={textures.colorMap.seastack_crags}
            heightTex={textures.heightMap.seastack_crags}
            flipX={h.r % 2 === 0}
            tiltZ={0}
            reduced={reduced}
          />
        );
      })}

      {/* Scenic Outer-Rim Illustrated Archipelago Framing */}
      {outerRimIslands.map((rim) => (
        <IllustratedIslandPlate
          key={rim.id}
          x={rim.x}
          z={rim.z}
          sizeX={rim.size}
          sizeZ={rim.size}
          reliefHeight={1.65}
          variant={rim.variant}
          colorTex={textures.colorMap[rim.variant]}
          heightTex={textures.heightMap[rim.variant]}
          flipX={rim.flipX}
          tiltZ={rim.tiltZ}
          reduced={reduced}
          isOuterRim
        />
      ))}

      {/* Illustrated Turquoise Shipwreck Reef Shoals */}
      {reefClusters.map((rc, idx) => {
        const sx = Math.max(rc.width * 1.28, 3.2 * SCENE_SCALE);
        const sz = Math.max(rc.depth * 1.28, 3.2 * SCENE_SCALE);
        return (
          <IllustratedReefShoal
            key={`reef-${rc.id}`}
            x={rc.cx}
            z={rc.cz}
            sizeX={sx}
            sizeZ={sz}
            reefTex={textures.reefTex}
            flipX={idx % 2 === 1}
            tiltZ={(seeded01(rc.seed + 7) - 0.5) * 0.25}
          />
        );
      })}

      {/* Floating 2.5D Arcane Storm Vortices */}
      {stormHexes.map((h) => {
        const p = sceneWorld(h);
        return (
          <IllustratedArcaneStorm
            key={`storm-${key(h)}`}
            x={p.x}
            z={p.z}
            size={3.45 * SCENE_SCALE}
            stormTex={textures.stormTex}
            reduced={reduced}
          />
        );
      })}

      {/* Clean White-Water Current Ribbons on Rough Sea */}
      <RoughSeaCurrents hexes={roughHexes} reduced={reduced} />

      {/* Flanking Basalt Sea-Stack Guardians on Narrow Channels */}
      <NarrowChannelPillars
        hexes={narrowHexes}
        cragTex={textures.colorMap.seastack_crags}
        cragHeightTex={textures.heightMap.seastack_crags}
      />

      {/* Astrolabe Perimeter Tactical Objective Beacons */}
      <AstrolabePerimeterBeacons
        hexes={perimeterHexes}
        corridorOpen={corridorOpen}
        reduced={reduced}
      />
    </group>
  );
}
