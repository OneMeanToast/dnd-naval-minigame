'use client';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GameState, Hex } from '@/game/types';
import { key, world } from '@/game/hex';
import { seeded01 } from './sceneTypes';
import { getBasaltRockTexture } from './proceduralTextures';

/** Sculpted craggy basalt rock geometry using deterministic radial vertex displacement. */
function useCraggyRockGeo(
  radius: number,
  height: number,
  seed: number
): THREE.BufferGeometry {
  return useMemo(() => {
    const geo = new THREE.CylinderGeometry(radius * 0.12, radius, height, 10, 5, false);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const angle = Math.atan2(vz, vx);
      const heightNorm = (vy + height * 0.5) / height; // 0 at base, 1 at tip
      const ridge =
        Math.sin(angle * 3 + seed * 4.1) * 0.22 +
        Math.cos(angle * 5 - heightNorm * 4.5 + seed * 7.3) * 0.14;
      const terrace = Math.sin(heightNorm * Math.PI * 3.0) * 0.08;
      const radialScale = 1 + (ridge + terrace) * (1 - heightNorm * 0.45);
      // Slight leaning pinnacle offset
      const leanX = heightNorm * (seeded01(seed + 11) - 0.5) * 0.28;
      const leanZ = heightNorm * (seeded01(seed + 19) - 0.5) * 0.28;
      pos.setXYZ(i, vx * radialScale + leanX, vy, vz * radialScale + leanZ);
    }
    geo.computeVertexNormals();
    return geo;
  }, [radius, height, seed]);
}

function VolcanicIsland({
  x,
  z,
  seed,
  reduced,
}: {
  x: number;
  z: number;
  seed: number;
  reduced: boolean;
}) {
  const magmaMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const waterfallRef = useRef<THREE.MeshBasicMaterial>(null);
  const basaltTex = useMemo(() => getBasaltRockTexture(), []);

  const hasRuin = seeded01(seed + 13) > 0.45;
  const hasWaterfall = seeded01(seed + 29) > 0.3;
  const hasMagma = seeded01(seed + 41) > 0.35;
  const rotY = seeded01(seed + 7) * Math.PI * 2;
  const peakHeight = 1.9 + seeded01(seed + 3) * 1.15;

  const mainSpireGeo = useCraggyRockGeo(0.76, peakHeight, seed + 1);
  const sideSpireA = useCraggyRockGeo(0.46, 1.35, seed + 21);
  const sideSpireB = useCraggyRockGeo(0.42, 1.05, seed + 47);

  useFrame((state) => {
    if (reduced) return;
    const t = state.clock.elapsedTime;
    if (magmaMatRef.current) {
      magmaMatRef.current.emissiveIntensity = 1.65 + Math.sin(t * 2.2 + seed) * 0.55;
    }
    if (waterfallRef.current) {
      waterfallRef.current.opacity = 0.58 + Math.sin(t * 4.8 + seed) * 0.14;
    }
  });

  return (
    <group position={[x, -0.1, z]} rotation={[0, rotY, 0]}>
      {/* Craggy wet shoreline basalt foundation */}
      <mesh position={[0, 0.22, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.78, 1.02, 0.48, 9]} />
        <meshStandardMaterial
          map={basaltTex}
          color="#46545e"
          roughness={0.92}
          metalness={0.08}
        />
      </mesh>

      {/* Sculpted primary jagged Shattered Teeth basalt pinnacle */}
      <mesh
        geometry={mainSpireGeo}
        position={[-0.08, peakHeight * 0.5 + 0.14, -0.05]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial
          map={basaltTex}
          color="#556570"
          roughness={0.9}
          metalness={0.06}
          flatShading
        />
      </mesh>

      {/* Secondary jagged sea-stack teeth */}
      <mesh
        geometry={sideSpireA}
        position={[0.42, 0.72, 0.24]}
        rotation={[0.08, 0.8, -0.12]}
        castShadow
      >
        <meshStandardMaterial
          map={basaltTex}
          color="#485762"
          roughness={0.94}
          flatShading
        />
      </mesh>
      <mesh
        geometry={sideSpireB}
        position={[-0.44, 0.58, 0.3]}
        rotation={[-0.08, 1.5, 0.1]}
        castShadow
      >
        <meshStandardMaterial
          map={basaltTex}
          color="#4f5f6a"
          roughness={0.94}
          flatShading
        />
      </mesh>

      {/* Lush Shattered Teeth mossy emerald jungle clusters (refs 12, 15, 20) */}
      <mesh position={[-0.18, 0.72, 0.26]} scale={[1.15, 0.58, 0.95]}>
        <dodecahedronGeometry args={[0.38, 1]} />
        <meshStandardMaterial color="#275034" roughness={0.92} flatShading />
      </mesh>
      <mesh position={[0.26, 0.62, -0.34]} scale={[0.95, 0.52, 0.9]}>
        <dodecahedronGeometry args={[0.34, 1]} />
        <meshStandardMaterial color="#31613d" roughness={0.92} flatShading />
      </mesh>
      <mesh position={[0.04, 0.96, 0.08]} scale={[0.72, 0.44, 0.72]}>
        <dodecahedronGeometry args={[0.28, 1]} />
        <meshStandardMaterial color="#2b5938" roughness={0.92} flatShading />
      </mesh>

      {/* Recessed molten caldera vent pool (organic glow, refs 15, 27) */}
      {hasMagma && (
        <group position={[0.14, 0.48, 0.34]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.22, 12]} />
            <meshStandardMaterial
              ref={magmaMatRef}
              color="#ff9a3d"
              emissive="#ff4c12"
              emissiveIntensity={1.8}
              roughness={0.25}
            />
          </mesh>
          <mesh position={[0.08, -0.18, 0.2]} rotation={[-0.55, 0.25, 0]}>
            <planeGeometry args={[0.09, 0.42]} />
            <meshBasicMaterial color="#ff6a1f" transparent opacity={0.82} />
          </mesh>
        </group>
      )}

      {/* Cascading misty cliff waterfall (refs 15, 25, 33) */}
      {hasWaterfall && (
        <group position={[-0.36, 0.58, -0.34]} rotation={[0, -0.75, 0]}>
          <mesh rotation={[0.22, 0, 0]}>
            <planeGeometry args={[0.2, 0.98]} />
            <meshBasicMaterial
              ref={waterfallRef}
              color="#bff0f5"
              transparent
              opacity={0.62}
              side={THREE.DoubleSide}
            />
          </mesh>
          <mesh position={[0, -0.42, 0.14]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.3, 12]} />
            <meshBasicMaterial color="#d8f5f8" transparent opacity={0.44} />
          </mesh>
        </group>
      )}

      {/* Weathered Aeorian stone watchtower arch with warm beacon lantern (refs 05, 12, 27) */}
      {hasRuin && (
        <group position={[0.24, 0.55, -0.18]} rotation={[0, 0.4, 0]}>
          <mesh position={[-0.14, 0.26, 0]} castShadow>
            <boxGeometry args={[0.11, 0.54, 0.12]} />
            <meshStandardMaterial color="#585a56" roughness={0.85} />
          </mesh>
          <mesh position={[0.14, 0.22, 0]} castShadow>
            <boxGeometry args={[0.11, 0.46, 0.12]} />
            <meshStandardMaterial color="#585a56" roughness={0.85} />
          </mesh>
          <mesh position={[0, 0.52, 0]} castShadow>
            <boxGeometry args={[0.44, 0.11, 0.14]} />
            <meshStandardMaterial color="#6d695e" roughness={0.8} />
          </mesh>
          <mesh position={[0, 0.65, 0]}>
            <sphereGeometry args={[0.07, 8, 8]} />
            <meshBasicMaterial color="#ffcf78" />
          </mesh>
        </group>
      )}
    </group>
  );
}

function ReefCluster({ x, z, seed }: { x: number; z: number; seed: number }) {
  const rocks = useMemo(
    () =>
      Array.from({ length: 6 }, (_, i) => ({
        rx: (seeded01(seed + i * 7 + 1) - 0.5) * 1.1,
        rz: (seeded01(seed + i * 7 + 2) - 0.5) * 1.1,
        h: 0.28 + seeded01(seed + i * 7 + 3) * 0.46,
        r: 0.14 + seeded01(seed + i * 7 + 4) * 0.18,
        tilt: (seeded01(seed + i * 7 + 5) - 0.5) * 0.45,
      })),
    [seed]
  );

  return (
    <group position={[x, 0.02, z]}>
      {rocks.map((rk, idx) => (
        <mesh
          key={idx}
          position={[rk.rx, rk.h * 0.38, rk.rz]}
          rotation={[rk.tilt, idx * 1.1, -rk.tilt]}
          castShadow
        >
          <coneGeometry args={[rk.r, rk.h, 5]} />
          <meshStandardMaterial color="#364a4d" roughness={0.82} metalness={0.14} flatShading />
        </mesh>
      ))}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]}>
        <ringGeometry args={[0.62, 0.78, 18]} />
        <meshBasicMaterial color="#78dedc" transparent opacity={0.35} depthWrite={false} />
      </mesh>
    </group>
  );
}

function NarrowChannelArch({ x, z, seed }: { x: number; z: number; seed: number }) {
  const rot = seeded01(seed + 5) > 0.5 ? 0 : Math.PI / 3;
  return (
    <group position={[x, 0, z]} rotation={[0, rot, 0]}>
      {[-0.8, 0.8].map((side, i) => (
        <group key={i} position={[0, 0, side]}>
          <mesh position={[0, 0.52, 0]} castShadow>
            <coneGeometry args={[0.28, 1.08, 6]} />
            <meshStandardMaterial color="#323f49" roughness={0.9} flatShading />
          </mesh>
          <mesh position={[0, 0.8, 0]}>
            <boxGeometry args={[0.24, 0.58, 0.24]} />
            <meshStandardMaterial color="#5c5b58" roughness={0.82} />
          </mesh>
          <mesh position={[0, 1.15, 0]}>
            <octahedronGeometry args={[0.09, 0]} />
            <meshBasicMaterial color="#7ce3d6" />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function RoughSeaEddy({ x, z, reduced }: { x: number; z: number; reduced: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, d) => {
    if (ref.current && !reduced) {
      ref.current.rotation.y += d * 0.55;
    }
  });
  return (
    <group ref={ref} position={[x, 0.14, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.42, 0.52, 18, 1, 0, Math.PI * 1.45]} />
        <meshBasicMaterial color="#92d1de" transparent opacity={0.4} depthWrite={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 2.2]}>
        <ringGeometry args={[0.64, 0.72, 20, 1, 0, Math.PI * 1.2]} />
        <meshBasicMaterial color="#63b2c7" transparent opacity={0.32} depthWrite={false} />
      </mesh>
    </group>
  );
}

function ArcaneStormVortex({
  x,
  z,
  reduced,
}: {
  x: number;
  z: number;
  reduced: boolean;
}) {
  const outer = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const flashLight = useRef<THREE.PointLight>(null);

  useFrame((state, d) => {
    if (reduced) return;
    const t = state.clock.elapsedTime;
    if (outer.current) outer.current.rotation.y += d * 1.35;
    if (inner.current) inner.current.rotation.y -= d * 2.3;
    if (flashLight.current) {
      const flicker = Math.sin(t * 17) * Math.sin(t * 7.3) > 0.72 ? 14 : 4;
      flashLight.current.intensity = flicker;
    }
  });

  return (
    <group position={[x, 0.15, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
        <circleGeometry args={[0.92, 24]} />
        <meshBasicMaterial
          color="#46247d"
          transparent
          opacity={0.48}
          depthWrite={false}
        />
      </mesh>

      <group ref={outer}>
        {[0.38, 1.0, 1.72].map((y, idx) => (
          <mesh key={idx} position={[0, y, 0]} rotation={[Math.PI / 2 + 0.12 * idx, idx, 0]}>
            <torusGeometry args={[0.45 + idx * 0.22, 0.075, 8, 24]} />
            <meshStandardMaterial
              color="#8658e0"
              emissive="#642ec9"
              emissiveIntensity={1.5}
              transparent
              opacity={0.75 - idx * 0.14}
            />
          </mesh>
        ))}
      </group>

      <group ref={inner}>
        <mesh position={[0, 1.08, 0]}>
          <cylinderGeometry args={[0.74, 0.22, 2.2, 10, 1, true]} />
          <meshBasicMaterial
            color="#cb9eff"
            wireframe
            transparent
            opacity={0.44}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      </group>

      <pointLight
        ref={flashLight}
        position={[0, 1.4, 0]}
        color="#c088ff"
        intensity={4.5}
        distance={9}
      />
    </group>
  );
}

function PerimeterApproachBeacon({
  x,
  z,
  corridorOpen,
  reduced,
}: {
  x: number;
  z: number;
  corridorOpen: boolean;
  reduced: boolean;
}) {
  const ringRef = useRef<THREE.Mesh>(null);
  const pillarRef = useRef<THREE.Mesh>(null);

  useFrame((state, d) => {
    if (reduced) return;
    if (ringRef.current) ringRef.current.rotation.z += d * 0.45;
    if (pillarRef.current) {
      const s = 0.92 + Math.sin(state.clock.elapsedTime * 2.5 + z) * 0.12;
      pillarRef.current.scale.set(1, s, 1);
    }
  });

  const gold = corridorOpen ? '#ffe08a' : '#d6a952';

  return (
    <group position={[x, 0.14, z]}>
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, Math.PI / 6]}>
        <ringGeometry args={[0.7, 0.85, 6]} />
        <meshBasicMaterial
          color={gold}
          transparent
          opacity={corridorOpen ? 0.94 : 0.62}
          depthWrite={false}
        />
      </mesh>
      <mesh ref={pillarRef} position={[0, 1.25, 0]}>
        <cylinderGeometry args={[0.64, 0.72, 2.5, 6, 1, true]} />
        <meshBasicMaterial
          color={gold}
          transparent
          opacity={corridorOpen ? 0.26 : 0.1}
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      {[0, 2, 4].map((i) => {
        const a = Math.PI / 6 + (i * Math.PI) / 3;
        return (
          <mesh key={i} position={[Math.cos(a) * 0.8, 0.16, Math.sin(a) * 0.8]}>
            <octahedronGeometry args={[0.1, 0]} />
            <meshStandardMaterial
              color="#ffe8ab"
              emissive="#e5aa3e"
              emissiveIntensity={corridorOpen ? 2.4 : 1.0}
            />
          </mesh>
        );
      })}
    </group>
  );
}

export function TerrainFeatures({
  s,
  corridorOpen,
  reduced,
}: {
  s: GameState;
  corridorOpen: boolean;
  reduced: boolean;
}) {
  const features = useMemo(() => {
    return s.terrain
      .filter((t) => t.terrain !== 'open_sea' && t.terrain !== 'coastal_battery')
      .map((t, idx) => {
        const p = world(t.hex);
        const seed = (t.hex.q * 73856093) ^ (t.hex.r * 19349663) ^ (idx * 83492791);
        return { ...t, x: p.x, z: p.z, seed };
      });
  }, [s.terrain]);

  return (
    <group>
      {features.map((item) => {
        const k = key(item.hex as Hex);
        if (item.terrain === 'volcanic_island') {
          return (
            <VolcanicIsland
              key={k}
              x={item.x}
              z={item.z}
              seed={item.seed}
              reduced={reduced}
            />
          );
        }
        if (item.terrain === 'reef') {
          return <ReefCluster key={k} x={item.x} z={item.z} seed={item.seed} />;
        }
        if (item.terrain === 'narrow_channel') {
          return <NarrowChannelArch key={k} x={item.x} z={item.z} seed={item.seed} />;
        }
        if (item.terrain === 'rough_sea') {
          return <RoughSeaEddy key={k} x={item.x} z={item.z} reduced={reduced} />;
        }
        if (item.terrain === 'arcane_storm') {
          return <ArcaneStormVortex key={k} x={item.x} z={item.z} reduced={reduced} />;
        }
        if (item.terrain === 'astrolabe_perimeter') {
          return (
            <PerimeterApproachBeacon
              key={k}
              x={item.x}
              z={item.z}
              corridorOpen={corridorOpen}
              reduced={reduced}
            />
          );
        }
        return null;
      })}
    </group>
  );
}
