'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { GameState, Hex } from '@/game/types';
import { key } from '@/game/hex';
import { SCENE_SCALE, sceneWorld, seeded01 } from './sceneTypes';
import { getGlowSpriteTexture } from './pbrTextures';
import {
  computeOuterArchipelago,
  ISLAND_VARIANTS,
  IslandVariantKey,
} from './archipelagoLayout';

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

function mapAsset(filename: string): string {
  return `${BASE_PATH}/assets/map/${filename}`;
}

const ISLAND_FILES: Record<
  IslandVariantKey,
  { color: string; height: string; normal: string; emissive: string }
> = {
  harbor_fort: {
    color: mapAsset('island_harbor_fort.webp'),
    height: mapAsset('island_harbor_fort_height.webp'),
    normal: mapAsset('island_harbor_fort_normal.webp'),
    emissive: mapAsset('island_harbor_fort_emissive.webp'),
  },
  volcanic_caldera: {
    color: mapAsset('island_volcanic_caldera.webp'),
    height: mapAsset('island_volcanic_caldera_height.webp'),
    normal: mapAsset('island_volcanic_caldera_normal.webp'),
    emissive: mapAsset('island_volcanic_caldera_emissive.webp'),
  },
  viaduct_falls: {
    color: mapAsset('island_viaduct_falls.webp'),
    height: mapAsset('island_viaduct_falls_height.webp'),
    normal: mapAsset('island_viaduct_falls_normal.webp'),
    emissive: mapAsset('island_viaduct_falls_emissive.webp'),
  },
  ruined_atoll: {
    color: mapAsset('island_ruined_atoll.webp'),
    height: mapAsset('island_ruined_atoll_height.webp'),
    normal: mapAsset('island_ruined_atoll_normal.webp'),
    emissive: mapAsset('island_ruined_atoll_emissive.webp'),
  },
  crescent_ridge: {
    color: mapAsset('island_crescent_ridge.webp'),
    height: mapAsset('island_crescent_ridge_height.webp'),
    normal: mapAsset('island_crescent_ridge_normal.webp'),
    emissive: mapAsset('island_crescent_ridge_emissive.webp'),
  },
  seastack_crags: {
    color: mapAsset('island_seastack_crags.webp'),
    height: mapAsset('island_seastack_crags_height.webp'),
    normal: mapAsset('island_seastack_crags_normal.webp'),
    emissive: mapAsset('island_seastack_crags_emissive.webp'),
  },
  twin_atolls: {
    color: mapAsset('island_twin_atolls.webp'),
    height: mapAsset('island_twin_atolls_height.webp'),
    normal: mapAsset('island_twin_atolls_normal.webp'),
    emissive: mapAsset('island_twin_atolls_emissive.webp'),
  },
  sunken_citadel: {
    color: mapAsset('island_sunken_citadel.webp'),
    height: mapAsset('island_sunken_citadel_height.webp'),
    normal: mapAsset('island_sunken_citadel_normal.webp'),
    emissive: mapAsset('island_sunken_citadel_emissive.webp'),
  },
  jungle_mesa: {
    color: mapAsset('island_jungle_mesa.webp'),
    height: mapAsset('island_jungle_mesa_height.webp'),
    normal: mapAsset('island_jungle_mesa_normal.webp'),
    emissive: mapAsset('island_jungle_mesa_emissive.webp'),
  },
};

const REEF_COLOR = mapAsset('reef_shoal_rocks.webp');
const REEF_NORMAL = mapAsset('reef_shoal_rocks_normal.webp');
const LEVIATHAN_COLOR = mapAsset('shoal_leviathan_bones.webp');
const LEVIATHAN_NORMAL = mapAsset('shoal_leviathan_bones_normal.webp');
const STORM_FILE = mapAsset('arcane_storm_vortex.webp');

const HEX_NEIGHBOR_DIRS: readonly [number, number][] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

const NORMAL_SCALE_HERO = new THREE.Vector2(1.65, 1.65);
const NORMAL_SCALE_OUTER = new THREE.Vector2(1.35, 1.35);
const NORMAL_SCALE_REEF = new THREE.Vector2(1.2, 1.2);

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
 * Hand-painted 2.5D illustrated island massif with feature-aware sculpted relief
 * (recessed turquoise bays & raised cliff ridges), crisp tangent-space normal maps
 * catching real directional sun/Astrolabe light, and HDR emissive lava/torches/runes.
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
  normalTex,
  emissiveTex,
  flipX,
  tiltZ,
  reduced,
  isOuterRim,
  lowTier,
}: {
  x: number;
  z: number;
  sizeX: number;
  sizeZ: number;
  reliefHeight: number;
  variant: IslandVariantKey;
  colorTex: THREE.Texture;
  heightTex: THREE.Texture;
  normalTex: THREE.Texture;
  emissiveTex: THREE.Texture;
  flipX: boolean;
  tiltZ: number;
  reduced: boolean;
  isOuterRim?: boolean;
  lowTier?: boolean;
}) {
  const embersRef = useRef<THREE.Points>(null);
  const glowRef = useRef<THREE.Mesh>(null);
  const glowSprite = useMemo(() => getGlowSpriteTexture(), []);

  const emberPositions = useMemo(() => {
    if (variant !== 'volcanic_caldera' || isOuterRim) return null;
    const count = 26;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = seeded01(i * 19 + 3) * Math.PI * 2;
      const r = seeded01(i * 23 + 7) * sizeX * 0.14;
      arr[i * 3] = Math.cos(a) * r;
      arr[i * 3 + 1] = reliefHeight * 0.72 + seeded01(i * 31 + 11) * 2.8;
      arr[i * 3 + 2] = Math.sin(a) * r;
    }
    return arr;
  }, [variant, isOuterRim, sizeX, reliefHeight]);

  useFrame((state, delta) => {
    if (reduced) return;
    const t = state.clock.elapsedTime;
    if (glowRef.current) {
      const pulse = 0.86 + Math.sin(t * 2.3 + x * 0.2) * 0.16;
      glowRef.current.scale.setScalar(pulse);
    }
    if (embersRef.current) {
      const attr = embersRef.current.geometry.attributes.position as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const count = arr.length / 3;
      for (let i = 0; i < count; i++) {
        arr[i * 3 + 1] += delta * (0.48 + (i % 4) * 0.12);
        arr[i * 3] += Math.sin(t * 1.4 + i) * delta * 0.14;
        if (arr[i * 3 + 1] > reliefHeight + 3.4) {
          arr[i * 3 + 1] = reliefHeight * 0.65;
        }
      }
      attr.needsUpdate = true;
    }
  });

  return (
    <group position={[x, 0, z]}>
      {/* Soft deep-water coastal drop shadow grounding the island into the sea */}
      <mesh
        position={[0.55, 0.03, 0.55]}
        rotation={[-Math.PI / 2, 0, tiltZ]}
        scale={[flipX ? -1 : 1, 1, 1]}
      >
        <planeGeometry args={[sizeX * 1.05, sizeZ * 1.05]} />
        <meshBasicMaterial
          alphaMap={heightTex}
          color="#02090f"
          transparent
          opacity={isOuterRim ? 0.36 : 0.62}
          depthWrite={false}
        />
      </mesh>

      {/* Main 2.5D sculpted PBR illustrated island: recessed lagoons + raised cliff ridges + normal-mapped lighting */}
      <mesh
        position={[0, 0.04, 0]}
        rotation={[-Math.PI / 2, 0, tiltZ]}
        scale={[flipX ? -1 : 1, 1, 1]}
        receiveShadow
      >
        <planeGeometry
          args={[
            sizeX,
            sizeZ,
            isOuterRim ? 8 : lowTier ? 16 : 32,
            isOuterRim ? 8 : lowTier ? 16 : 32,
          ]}
        />
        <meshStandardMaterial
          map={colorTex}
          normalMap={normalTex}
          normalScale={isOuterRim ? NORMAL_SCALE_OUTER : NORMAL_SCALE_HERO}
          displacementMap={heightTex}
          displacementScale={reliefHeight}
          displacementBias={-0.06}
          emissive="#ffffff"
          emissiveMap={emissiveTex}
          emissiveIntensity={isOuterRim ? 1.05 : 1.7}
          transparent
          alphaTest={0.11}
          roughness={0.82}
          metalness={0.06}
          side={THREE.DoubleSide}
          color={isOuterRim ? '#9ab0c4' : '#ffffff'}
        />
      </mesh>

      {/* Soft molten glow & rising ember motes over volcanic caldera */}
      {variant === 'volcanic_caldera' && !isOuterRim && (
        <>
          <mesh
            ref={glowRef}
            position={[0, reliefHeight * 0.72 + 0.25, -sizeZ * 0.02]}
            rotation={[-Math.PI / 2, 0, 0]}
          >
            <planeGeometry args={[sizeX * 0.36, sizeZ * 0.36]} />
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

      {/* Pulsing amethyst arcane aura over Sunken Citadel & Runic Obelisk islands */}
      {(variant === 'sunken_citadel' || variant === 'ruined_atoll') && !isOuterRim && (
        <mesh
          ref={glowRef}
          position={[
            variant === 'sunken_citadel' ? 0 : (flipX ? -1 : 1) * sizeX * 0.16,
            variant === 'sunken_citadel' ? 0.38 : reliefHeight * 0.75 + 0.35,
            variant === 'sunken_citadel' ? 0 : -sizeZ * 0.24,
          ]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[sizeX * 0.34, sizeZ * 0.34]} />
          <meshBasicMaterial
            map={glowSprite}
            color="#b778ff"
            transparent
            opacity={variant === 'sunken_citadel' ? 0.14 : 0.28}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}
    </group>
  );
}

/**
 * Normal-mapped turquoise shipwreck reef & leviathan skeleton shoal nestled into the ocean.
 */
function IllustratedReefShoal({
  x,
  z,
  sizeX,
  sizeZ,
  colorTex,
  normalTex,
  flipX,
  tiltZ,
}: {
  x: number;
  z: number;
  sizeX: number;
  sizeZ: number;
  colorTex: THREE.Texture;
  normalTex: THREE.Texture;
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
        map={colorTex}
        normalMap={normalTex}
        normalScale={NORMAL_SCALE_REEF}
        transparent
        opacity={0.96}
        roughness={0.42}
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
      {/* Truthful 1-hex arcane storm hazard boundary ring */}
      <mesh position={[0, 0.16, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 6]}>
        <ringGeometry args={[0.78 * SCENE_SCALE, 0.91 * SCENE_SCALE, 6]} />
        <meshBasicMaterial
          color="#c788ff"
          transparent
          opacity={0.62}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <mesh ref={lowerRef} position={[0, 1.25, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[size, size]} />
        <meshBasicMaterial
          map={stormTex}
          transparent
          opacity={0.78}
          depthWrite={false}
        />
      </mesh>
      <mesh ref={upperRef} position={[0, 1.9, 0]} rotation={[-Math.PI / 2, 0, 1.1]}>
        <planeGeometry args={[size * 0.78, size * 0.78]} />
        <meshBasicMaterial
          map={stormTex}
          color="#d8b4ff"
          transparent
          opacity={0.44}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

/**
 * Refined directional seafoam swell chevrons painted cleanly inside rough_sea hexes (2 MV cost).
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
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);

    const drawWave = (yBase: number, width: number, alpha: number) => {
      const grad = ctx.createLinearGradient(34, yBase, 222, yBase);
      grad.addColorStop(0, 'rgba(110, 218, 228, 0)');
      grad.addColorStop(0.28, `rgba(130, 226, 236, ${alpha})`);
      grad.addColorStop(0.55, `rgba(210, 248, 252, ${alpha * 1.15})`);
      grad.addColorStop(0.8, `rgba(110, 218, 228, ${alpha * 0.7})`);
      grad.addColorStop(1, 'rgba(110, 218, 228, 0)');
      ctx.strokeStyle = grad;
      ctx.lineCap = 'round';
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let x = 36; x <= 220; x += 4) {
        const t = (x - 36) / 184;
        const y = yBase + Math.sin(t * Math.PI * 3.0) * 7.5;
        if (x === 36) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    ctx.filter = 'blur(1.2px)';
    drawWave(86, 5, 0.38);
    drawWave(128, 6, 0.48);
    drawWave(170, 5, 0.36);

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
      const m = child.children[0] as THREE.Mesh | undefined;
      if (!m) return;
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.48 + Math.sin(t * 2.0 + idx * 1.1) * 0.14;
    });
  });

  if (hexes.length === 0) return null;

  return (
    <group ref={groupRef}>
      {hexes.map((h) => {
        const p = sceneWorld(h);
        const angle = (seeded01(h.q * 17 + h.r * 29) - 0.5) * 0.35 - 0.12;
        return (
          <group key={key(h)} position={[p.x, 0.13, p.z]}>
            <mesh rotation={[-Math.PI / 2, 0, angle]}>
              <planeGeometry args={[1.65 * SCENE_SCALE, 1.65 * SCENE_SCALE]} />
              <meshBasicMaterial
                map={streamTex}
                transparent
                opacity={0.52}
                depthWrite={false}
                blending={THREE.AdditiveBlending}
              />
            </mesh>
            <mesh rotation={[-Math.PI / 2, 0, Math.PI / 6]} position={[0, 0.01, 0]}>
              <ringGeometry args={[0.8 * SCENE_SCALE, 0.87 * SCENE_SCALE, 6]} />
              <meshBasicMaterial
                color="#57d4db"
                transparent
                opacity={0.28}
                depthWrite={false}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/**
 * Flanking compact hand-painted basalt sea-stacks + amber channel markers guarding narrow_channel hexes.
 */
function NarrowChannelPillars({
  hexes,
  cragTex,
  cragHeightTex,
  cragNormalTex,
}: {
  hexes: Hex[];
  cragTex: THREE.Texture;
  cragHeightTex: THREE.Texture;
  cragNormalTex: THREE.Texture;
}) {
  if (hexes.length === 0) return null;
  const cragSize = 1.52 * SCENE_SCALE;

  return (
    <group>
      {hexes.map((h) => {
        const p = sceneWorld(h);
        return (
          <group key={key(h)} position={[p.x, 0, p.z]}>
            {/* Subtle amber hex channel marker showing Line-of-Battle restriction */}
            <mesh position={[0, 0.14, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 6]}>
              <ringGeometry args={[0.78 * SCENE_SCALE, 0.88 * SCENE_SCALE, 6]} />
              <meshBasicMaterial
                color="#eab866"
                transparent
                opacity={0.34}
                depthWrite={false}
              />
            </mesh>
            {([-1, 1] as const).map((side) => (
              <mesh
                key={side}
                position={[side * 0.72 * SCENE_SCALE, 0.05, side * 0.36 * SCENE_SCALE]}
                rotation={[-Math.PI / 2, 0, side * 0.12]}
                scale={[side, 1, 1]}
              >
                <planeGeometry args={[cragSize, cragSize, 14, 14]} />
                <meshStandardMaterial
                  map={cragTex}
                  normalMap={cragNormalTex}
                  normalScale={NORMAL_SCALE_HERO}
                  displacementMap={cragHeightTex}
                  displacementScale={1.35}
                  displacementBias={-0.05}
                  transparent
                  alphaTest={0.11}
                  roughness={0.84}
                  metalness={0.05}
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
 * 9 bespoke hand-painted volcanic islands with multi-map PBR depth (feature-aware
 * sculpted relief heightmaps, tangent-space normal maps, HDR emissive lava/runes),
 * shipwreck & leviathan-bone reefs, swirling arcane storms, and an expansive
 * 18-landmark surrounding outer archipelago.
 */
export function IllustratedTerrain({
  s,
  corridorOpen,
  reduced,
  tactical = false,
  lowTier = false,
}: {
  s: GameState;
  corridorOpen: boolean;
  reduced: boolean;
  tactical?: boolean;
  lowTier?: boolean;
}) {
  const textureUrls = useMemo(
    () => [
      ...ISLAND_VARIANTS.map((v) => ISLAND_FILES[v].color),
      ...ISLAND_VARIANTS.map((v) => ISLAND_FILES[v].height),
      ...ISLAND_VARIANTS.map((v) => ISLAND_FILES[v].normal),
      ...ISLAND_VARIANTS.map((v) => ISLAND_FILES[v].emissive),
      REEF_COLOR,
      REEF_NORMAL,
      LEVIATHAN_COLOR,
      LEVIATHAN_NORMAL,
      STORM_FILE,
    ],
    []
  );

  const loaded = useLoader(THREE.TextureLoader, textureUrls);

  const textures = useMemo(() => {
    const colorMap = {} as Record<IslandVariantKey, THREE.Texture>;
    const heightMap = {} as Record<IslandVariantKey, THREE.Texture>;
    const normalMap = {} as Record<IslandVariantKey, THREE.Texture>;
    const emissiveMap = {} as Record<IslandVariantKey, THREE.Texture>;
    const n = ISLAND_VARIANTS.length;

    ISLAND_VARIANTS.forEach((v, i) => {
      const c = loaded[i];
      c.colorSpace = THREE.SRGBColorSpace;
      c.anisotropy = lowTier ? 2 : 8;
      c.needsUpdate = true;
      colorMap[v] = c;

      const h = loaded[n + i];
      h.colorSpace = THREE.NoColorSpace;
      h.needsUpdate = true;
      heightMap[v] = h;

      const nm = loaded[n * 2 + i];
      nm.colorSpace = THREE.NoColorSpace;
      nm.anisotropy = lowTier ? 1 : 4;
      nm.needsUpdate = true;
      normalMap[v] = nm;

      const em = loaded[n * 3 + i];
      em.colorSpace = THREE.SRGBColorSpace;
      em.needsUpdate = true;
      emissiveMap[v] = em;
    });

    const base = n * 4;
    const reefColor = loaded[base];
    reefColor.colorSpace = THREE.SRGBColorSpace;
    reefColor.anisotropy = lowTier ? 2 : 8;
    reefColor.needsUpdate = true;

    const reefNormal = loaded[base + 1];
    reefNormal.colorSpace = THREE.NoColorSpace;
    reefNormal.needsUpdate = true;

    const leviathanColor = loaded[base + 2];
    leviathanColor.colorSpace = THREE.SRGBColorSpace;
    leviathanColor.anisotropy = lowTier ? 2 : 8;
    leviathanColor.needsUpdate = true;

    const leviathanNormal = loaded[base + 3];
    leviathanNormal.colorSpace = THREE.NoColorSpace;
    leviathanNormal.needsUpdate = true;

    const stormTex = loaded[base + 4];
    stormTex.colorSpace = THREE.SRGBColorSpace;
    stormTex.anisotropy = lowTier ? 1 : 4;
    stormTex.needsUpdate = true;

    return {
      colorMap,
      heightMap,
      normalMap,
      emissiveMap,
      reefColor,
      reefNormal,
      leviathanColor,
      leviathanNormal,
      stormTex,
    };
  }, [loaded, lowTier]);

  const {
    islandClusters,
    reefClusters,
    stormHexes,
    roughHexes,
    narrowHexes,
    perimeterHexes,
    batteryHexes,
    outerLandmarks,
  } = useMemo(() => {
    const islandHexes: Hex[] = [];
    const reefHexes: Hex[] = [];
    const storms: Hex[] = [];
    const roughs: Hex[] = [];
    const narrows: Hex[] = [];
    const perims: Hex[] = [];
    const batteries: Hex[] = [];

    for (const t of s.terrain) {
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
    const { landmarks } = computeOuterArchipelago(s.terrain);

    return {
      islandClusters: islands,
      reefClusters: reefs,
      stormHexes: storms,
      roughHexes: roughs,
      narrowHexes: narrows,
      perimeterHexes: perims,
      batteryHexes: batteries,
      outerLandmarks: landmarks,
    };
  }, [s.terrain]);

  return (
    <group>
      {/* Playable Volcanic Island Massifs — truthful tightened footprints matching blocked hexes */}
      {islandClusters.map((cluster, idx) => {
        const variant: IslandVariantKey =
          cluster.hexes.length === 1
            ? idx % 2 === 0
              ? 'harbor_fort'
              : 'jungle_mesa'
            : ISLAND_VARIANTS[idx % ISLAND_VARIANTS.length];

        const footprint = cluster.span * (cluster.hexes.length === 1 ? 1.18 : 1.08);
        const relief = cluster.hexes.length === 1 ? 1.0 : 1.45;
        const flipX = seeded01(cluster.seed + 11) > 0.5;
        const tiltZ = (seeded01(cluster.seed + 29) - 0.5) * 0.12;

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
            normalTex={textures.normalMap[variant]}
            emissiveTex={textures.emissiveMap[variant]}
            flipX={flipX}
            tiltZ={tiltZ}
            reduced={reduced}
            lowTier={lowTier}
          />
        );
      })}

      {/* Compact rocky sea-stack pedestal grounding every Coastal Battery fortification */}
      {batteryHexes.map((h) => {
        const p = sceneWorld(h);
        const sz = 2.1 * SCENE_SCALE;
        return (
          <IllustratedIslandPlate
            key={`bat-base-${key(h)}`}
            x={p.x}
            z={p.z}
            sizeX={sz}
            sizeZ={sz}
            reliefHeight={0.95}
            variant="seastack_crags"
            colorTex={textures.colorMap.seastack_crags}
            heightTex={textures.heightMap.seastack_crags}
            normalTex={textures.normalMap.seastack_crags}
            emissiveTex={textures.emissiveMap.seastack_crags}
            flipX={h.r % 2 === 0}
            tiltZ={0}
            reduced={reduced}
            lowTier={lowTier}
          />
        );
      })}

      {/* Outer-Archipelago Framing Ring (culled in pure Tactical top-down or software lowTier for crisp chart clarity) */}
      {!tactical &&
        !lowTier &&
        outerLandmarks.map((lm) => {
          if (lm.kind === 'island' && lm.variant) {
            return (
              <IllustratedIslandPlate
                key={lm.id}
                x={lm.x}
                z={lm.z}
                sizeX={lm.size}
                sizeZ={lm.size}
                reliefHeight={lm.reliefHeight}
                variant={lm.variant}
                colorTex={textures.colorMap[lm.variant]}
                heightTex={textures.heightMap[lm.variant]}
                normalTex={textures.normalMap[lm.variant]}
                emissiveTex={textures.emissiveMap[lm.variant]}
                flipX={lm.flipX}
                tiltZ={lm.tiltZ}
                reduced={reduced}
                isOuterRim
                lowTier={lowTier}
              />
            );
          }
          const isLeviathan = lm.kind === 'leviathan';
          return (
            <IllustratedReefShoal
              key={lm.id}
              x={lm.x}
              z={lm.z}
              sizeX={lm.size}
              sizeZ={lm.size}
              colorTex={isLeviathan ? textures.leviathanColor : textures.reefColor}
              normalTex={isLeviathan ? textures.leviathanNormal : textures.reefNormal}
              flipX={lm.flipX}
              tiltZ={lm.tiltZ}
            />
          );
        })}

      {/* Playable Turquoise Shipwreck & Leviathan-Bone Reef Shoals */}
      {reefClusters.map((rc, idx) => {
        const sx = Math.max(rc.width * 1.12, 2.75 * SCENE_SCALE);
        const sz = Math.max(rc.depth * 1.12, 2.75 * SCENE_SCALE);
        const useLeviathan = idx % 2 === 1;
        return (
          <IllustratedReefShoal
            key={`reef-${rc.id}`}
            x={rc.cx}
            z={rc.cz}
            sizeX={sx}
            sizeZ={sz}
            colorTex={useLeviathan ? textures.leviathanColor : textures.reefColor}
            normalTex={useLeviathan ? textures.leviathanNormal : textures.reefNormal}
            flipX={idx % 2 === 1}
            tiltZ={(seeded01(rc.seed + 7) - 0.5) * 0.22}
          />
        );
      })}

      {/* Truthful 1-Hex Arcane Storm Vortices */}
      {stormHexes.map((h) => {
        const p = sceneWorld(h);
        return (
          <IllustratedArcaneStorm
            key={`storm-${key(h)}`}
            x={p.x}
            z={p.z}
            size={1.92 * SCENE_SCALE}
            stormTex={textures.stormTex}
            reduced={reduced}
          />
        );
      })}

      {/* Feathered Seafoam Current Ribbons on Rough Sea */}
      <RoughSeaCurrents hexes={roughHexes} reduced={reduced} />

      {/* Flanking Normal-Mapped Basalt Sea-Stack Guardians on Narrow Channels */}
      <NarrowChannelPillars
        hexes={narrowHexes}
        cragTex={textures.colorMap.seastack_crags}
        cragHeightTex={textures.heightMap.seastack_crags}
        cragNormalTex={textures.normalMap.seastack_crags}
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
