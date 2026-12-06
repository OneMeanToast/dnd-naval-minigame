'use client';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GameState, Hex } from '@/game/types';
import { key, neighbors } from '@/game/hex';
import { SCENE_SCALE, sceneWorld, seeded01 } from './sceneTypes';
import { getBasaltPBR, getCloudPuffTexture } from './pbrTextures';
import { getArchipelagoTerrainMaterial } from './IslandTerrainMaterial';
import { ArchipelagoFlora, TreeInstanceData } from './ArchipelagoFlora';
import {
  ArchipelagoLandmarks,
  BridgeSpec,
  LavaRiverSpec,
  RuinSpec,
  WaterfallSpec,
} from './ArchipelagoWaterfalls';

function hash2(x: number, y: number, seed: number): number {
  let h =
    (Math.imul(x, 374761393) +
      Math.imul(y, 668265263) +
      Math.imul(seed, 1442695041)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise2D(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbm2D(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.52;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    sum += noise2D(x * freq, y * freq, seed + i * 37) * amp;
    freq *= 2.08;
    amp *= 0.48;
  }
  return sum;
}

function ridgedFbm(x: number, y: number, seed: number): number {
  let sum = 0;
  let amp = 0.56;
  let freq = 1.0;
  for (let i = 0; i < 4; i++) {
    const n = 1 - Math.abs(noise2D(x * freq, y * freq, seed + i * 53) * 2 - 1);
    sum += n * n * amp;
    freq *= 2.15;
    amp *= 0.48;
  }
  return sum;
}

interface IslandMassifData {
  id: string;
  geometry: THREE.BufferGeometry;
  centerX: number;
  centerZ: number;
  radius: number;
  trees: TreeInstanceData[];
  waterfalls: WaterfallSpec[];
  lavaRivers: LavaRiverSpec[];
  ruins: RuinSpec[];
  seaStacks: { x: number; z: number; h: number; r: number; rot: number }[];
  peakPos: [number, number, number];
}

/**
 * Generates ONE seamless high-resolution sculpted volcanic massif for a connected cluster
 * of volcanic_island hexes, complete with heightfield-planted trees, parabolic cliff waterfalls,
 * terrain-draped lava rivers, mossy ruins/harbors, and offshore basalt sea-stacks!
 */
function buildIslandMassif(
  hexes: Hex[],
  clusterIdx: number,
  worldSeed: number
): IslandMassifData {
  const seed = (worldSeed ^ Math.imul(clusterIdx + 1, 2654435761)) >>> 0;
  const centers = hexes.map((h, i) => {
    const p = sceneWorld(h);
    return {
      x: p.x,
      z: p.z,
      peakH: (hexes.length > 2 ? 5.2 : 3.6) + seeded01(seed + i * 19 + 1) * 2.8,
      subPeakOffX: (seeded01(seed + i * 19 + 2) - 0.5) * 1.1,
      subPeakOffZ: (seeded01(seed + i * 19 + 3) - 0.5) * 1.1,
    };
  });

  // Compute tight world bounding box with coastal skirt margin
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const c of centers) {
    minX = Math.min(minX, c.x);
    maxX = Math.max(maxX, c.x);
    minZ = Math.min(minZ, c.z);
    maxZ = Math.max(maxZ, c.z);
  }
  const margin = SCENE_SCALE * 1.45;
  minX -= margin;
  maxX += margin;
  minZ -= margin;
  maxZ += margin;

  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  const radius = Math.hypot(spanX, spanZ) * 0.5;

  // Unified continuous heightfield for this entire volcanic massif
  const hexInfluenceRad = SCENE_SCALE * 1.18;
  const evalHeight = (wx: number, wz: number): number => {
    // Domain warp for organic fractured Shattered Teeth coves & ridges
    const warpX = (fbm2D(wx * 0.22 + 7, wz * 0.22 + 3, seed + 101, 3) - 0.5) * 1.45;
    const warpZ = (fbm2D(wx * 0.22 - 4, wz * 0.22 + 11, seed + 211, 3) - 0.5) * 1.45;
    const qx = wx + warpX;
    const qz = wz + warpZ;

    // Smooth metaball-style union of hexes so multi-hex islands weld seamlessly!
    let maskSum = 0;
    let peakSum = 0;
    for (const c of centers) {
      const dx = qx - c.x;
      const dz = qz - c.z;
      const d = Math.hypot(dx, dz);
      const t = Math.max(0, 1 - d / hexInfluenceRad);
      const smooth = t * t * (3 - 2 * t);
      maskSum += smooth;

      // Towering jagged peaks slightly offset inside each hex
      const pd = Math.hypot(wx - (c.x + c.subPeakOffX), wz - (c.z + c.subPeakOffZ));
      const spire = Math.exp(-(pd * pd) / (SCENE_SCALE * SCENE_SCALE * 0.72)) * c.peakH;
      peakSum = Math.max(peakSum, spire);
    }

    const landMask = Math.min(1, maskSum * 1.08);
    if (landMask <= 0.002) return -1.1;

    // Dramatic Shattered Teeth ridged multifractal mountain crags + stepped basalt cliffs
    const ridge = ridgedFbm(wx * 0.28 + 13, wz * 0.28 + 17, seed + 307);
    const detail = fbm2D(wx * 0.75 + 2, wz * 0.75 + 5, seed + 409, 3);

    // Coastal cliff shelf -> lush jungle plateau -> soaring jagged spires
    const shelf = Math.pow(landMask, 0.58) * 1.65;
    const massif = (shelf + peakSum * Math.pow(landMask, 0.7)) * (0.6 + ridge * 0.68);
    // Geological lava terracing steps
    const terrace = Math.sin(massif * 2.3) * 0.14 * landMask;
    const rawH = massif + terrace + (detail - 0.5) * 0.35 * landMask;

    // Drop smoothly below waterline at the outer fringe
    const coastDrop = THREE.MathUtils.smoothstep(landMask, 0.04, 0.26);
    return THREE.MathUtils.lerp(-1.05, rawH, coastDrop);
  };

  const evalNormalY = (wx: number, wz: number): number => {
    const eps = 0.28;
    const dx = (evalHeight(wx + eps, wz) - evalHeight(wx - eps, wz)) / (2 * eps);
    const dz = (evalHeight(wx, wz + eps) - evalHeight(wx, wz - eps)) / (2 * eps);
    return 1 / Math.hypot(dx, 1, dz);
  };

  // Build crisp high-resolution mesh (~0.24–0.32 unit grid spacing, capped for fast frame rates)
  const segX = Math.min(72, Math.max(30, Math.round(spanX / 0.28)));
  const segZ = Math.min(72, Math.max(30, Math.round(spanZ / 0.28)));

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const heightsGrid = new Float32Array((segX + 1) * (segZ + 1));
  let highestY = -99;
  let peakPos: [number, number, number] = [centerX, 3, centerZ];

  for (let iz = 0; iz <= segZ; iz++) {
    const vz = minZ + (iz / segZ) * spanZ;
    for (let ix = 0; ix <= segX; ix++) {
      const vx = minX + (ix / segX) * spanX;
      const vy = evalHeight(vx, vz);
      heightsGrid[iz * (segX + 1) + ix] = vy;
      if (vy > highestY) {
        highestY = vy;
        peakPos = [vx, vy, vz];
      }
      positions.push(vx, vy, vz);
      uvs.push((vx - minX) * 0.25, (vz - minZ) * 0.25);
    }
  }

  // Bake procedural crevice Ambient Occlusion into vertex colors for sculptural AAA relief!
  const row = segX + 1;
  for (let iz = 0; iz <= segZ; iz++) {
    for (let ix = 0; ix <= segX; ix++) {
      const h = heightsGrid[iz * row + ix];
      const hL = heightsGrid[iz * row + Math.max(0, ix - 1)];
      const hR = heightsGrid[iz * row + Math.min(segX, ix + 1)];
      const hD = heightsGrid[Math.max(0, iz - 1) * row + ix];
      const hU = heightsGrid[Math.min(segZ, iz + 1) * row + ix];
      const avgNeighbors = (hL + hR + hD + hU) * 0.25;
      // Convex ridges stay bright (1.06), concave gullies/valleys darken cleanly (0.58)
      const concavity = THREE.MathUtils.clamp((h - avgNeighbors) * 1.4, -0.42, 0.14);
      const ao = THREE.MathUtils.clamp(0.92 + concavity, 0.52, 1.08);
      colors.push(ao, ao, ao);
    }
  }

  // Skip fully submerged exterior triangles to save vertex/fillrate budget!
  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * row + ix;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      if (
        heightsGrid[a] < -0.9 &&
        heightsGrid[b] < -0.9 &&
        heightsGrid[c] < -0.9 &&
        heightsGrid[d] < -0.9
      ) {
        continue;
      }
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  // === PLANT REAL BOTANICAL FLORA (Palms, Rainforest Canopy Trees, Cliff Pines) ===
  const trees: TreeInstanceData[] = [];
  const treeTarget = Math.min(95, Math.max(18, hexes.length * 19));
  let attempts = 0;
  while (trees.length < treeTarget && attempts < treeTarget * 7) {
    attempts++;
    const r1 = seeded01(seed + attempts * 17 + 1);
    const r2 = seeded01(seed + attempts * 17 + 2);
    const tx = minX + r1 * spanX;
    const tz = minZ + r2 * spanZ;
    const ty = evalHeight(tx, tz);
    if (ty < 0.55 || ty > highestY * 0.88) continue;
    const ny = evalNormalY(tx, tz);
    if (ny < 0.48) continue;

    // Avoid bunching trunks right on top of each other
    const tooClose = trees.some((o) => Math.hypot(o.x - tx, o.z - tz) < 0.58);
    if (tooClose) continue;

    let kind: TreeInstanceData['kind'] = 'canopy';
    if (ty < 1.85 && ny > 0.58 && seeded01(seed + attempts * 17 + 3) > 0.35) {
      kind = 'palm';
    } else if (ty > 3.1 && seeded01(seed + attempts * 17 + 4) > 0.4) {
      kind = 'pine';
    }

    trees.push({
      x: tx,
      y: ty,
      z: tz,
      scale: (kind === 'palm' ? 0.92 : kind === 'pine' ? 0.85 : 0.82) + seeded01(seed + attempts * 17 + 5) * 0.55,
      rotY: seeded01(seed + attempts * 17 + 6) * Math.PI * 2,
      leanX: (seeded01(seed + attempts * 17 + 7) - 0.5) * 0.22,
      leanZ: (seeded01(seed + attempts * 17 + 8) - 0.5) * 0.22,
      kind,
    });
  }

  // === TRACE PARABOLIC WATERFALLS FROM REAL CLIFF LIPS ===
  const waterfalls: WaterfallSpec[] = [];
  const wfCount = hexes.length >= 3 ? 2 : 1;
  for (let w = 0; w < wfCount; w++) {
    const baseAngle = seeded01(seed + w * 43 + 9) * Math.PI * 2;
    const dx = Math.cos(baseAngle);
    const dz = Math.sin(baseAngle);
    let bestLip: { x: number; y: number; z: number } | null = null;
    // March outward from peakPos until elevation drops toward sea level -> find cliff lip
    for (let step = 2; step < 34; step++) {
      const sx = peakPos[0] + dx * step * 0.32;
      const sz = peakPos[2] + dz * step * 0.32;
      const sy = evalHeight(sx, sz);
      const nextY = evalHeight(sx + dx * 0.9, sz + dz * 0.9);
      if (sy > 1.7 && nextY < sy - 0.75) {
        bestLip = { x: sx, y: sy, z: sz };
        break;
      }
    }
    if (bestLip) {
      waterfalls.push({
        id: `wf-${clusterIdx}-${w}`,
        lipX: bestLip.x,
        lipY: bestLip.y,
        lipZ: bestLip.z,
        dirX: dx,
        dirZ: dz,
        width: 0.42 + seeded01(seed + w * 19) * 0.28,
        drop: bestLip.y + 0.12,
      });
    }
  }

  // === TRACE FLOWING CRUSTY LAVA RIVERS ON VOLCANIC MASSIFS ===
  const lavaRivers: LavaRiverSpec[] = [];
  if (hexes.length >= 2 || seeded01(seed + 77) > 0.35) {
    const riverAngle = seeded01(seed + 91) * Math.PI * 2;
    const pts: [number, number, number][] = [];
    let rx = peakPos[0];
    let rz = peakPos[2];
    for (let s = 0; s < 14; s++) {
      const ry = evalHeight(rx, rz);
      pts.push([rx, Math.max(0.08, ry), rz]);
      if (ry < 0.2) break;
      const wiggle = Math.sin(s * 0.7 + seed) * 0.25;
      rx += Math.cos(riverAngle + wiggle) * 0.36;
      rz += Math.sin(riverAngle + wiggle) * 0.36;
    }
    if (pts.length >= 5) {
      lavaRivers.push({
        id: `lava-${clusterIdx}`,
        points: pts,
        width: 0.34 + (hexes.length >= 4 ? 0.18 : 0),
      });
    }
  }

  // === ANCIENT AEORIAN RUINS, WATCHTOWERS & SHELTERED HARBOR DOCKS ===
  const ruins: RuinSpec[] = [];
  // High cliff watchtower or arch
  for (let a = 0; a < 16; a++) {
    const ang = seeded01(seed + a * 29 + 3) * Math.PI * 2;
    const dist = 0.8 + seeded01(seed + a * 29 + 4) * (radius * 0.42);
    const rx = centerX + Math.cos(ang) * dist;
    const rz = centerZ + Math.sin(ang) * dist;
    const ry = evalHeight(rx, rz);
    if (ry > 1.8 && evalNormalY(rx, rz) > 0.62) {
      ruins.push({
        id: `ruin-high-${clusterIdx}`,
        x: rx,
        y: ry,
        z: rz,
        rotY: ang,
        kind: clusterIdx % 2 === 0 ? 'watchtower' : 'arch',
      });
      break;
    }
  }

  // Sheltered coastal harbor dock (ref 05) on multi-hex islands
  if (hexes.length >= 2) {
    for (let a = 0; a < 18; a++) {
      const ang = (a / 18) * Math.PI * 2 + seeded01(seed + 55);
      for (let d = 1.2; d < radius * 1.1; d += 0.35) {
        const hx = centerX + Math.cos(ang) * d;
        const hz = centerZ + Math.sin(ang) * d;
        const hy = evalHeight(hx, hz);
        const outY = evalHeight(hx + Math.cos(ang) * 1.1, hz + Math.sin(ang) * 1.1);
        if (hy > 0.15 && hy < 0.6 && outY < -0.25) {
          ruins.push({
            id: `ruin-harbor-${clusterIdx}`,
            x: hx,
            y: hy,
            z: hz,
            rotY: -ang,
            kind: 'harbor',
          });
          a = 99;
          break;
        }
      }
    }
  }

  // === OFFSHORE JAGGED BASALT SEA-STACKS FRINGING THE COASTLINE ===
  const seaStacks: IslandMassifData['seaStacks'] = [];
  for (let s = 0; s < Math.min(10, hexes.length * 2 + 2); s++) {
    const ang = (s / Math.max(4, hexes.length * 2)) * Math.PI * 2 + seeded01(seed + s * 11);
    for (let d = 1.0; d < radius * 1.25; d += 0.4) {
      const sx = centerX + Math.cos(ang) * d;
      const sz = centerZ + Math.sin(ang) * d;
      const sy = evalHeight(sx, sz);
      if (sy < -0.15 && sy > -0.75) {
        seaStacks.push({
          x: sx,
          z: sz,
          h: 0.65 + seeded01(seed + s * 31 + 1) * 1.45,
          r: 0.24 + seeded01(seed + s * 31 + 2) * 0.32,
          rot: seeded01(seed + s * 31 + 3) * Math.PI * 2,
        });
        break;
      }
    }
  }

  return {
    id: `massif-${clusterIdx}`,
    geometry,
    centerX,
    centerZ,
    radius,
    trees,
    waterfalls,
    lavaRivers,
    ruins,
    seaStacks,
    peakPos,
  };
}

function ReefCluster({ x, z, seed }: { x: number; z: number; seed: number }) {
  const basalt = useMemo(() => getBasaltPBR(), []);
  const rocks = useMemo(
    () =>
      Array.from({ length: 10 }, (_, i) => ({
        rx: (seeded01(seed + i * 7 + 1) - 0.5) * (1.25 * SCENE_SCALE),
        rz: (seeded01(seed + i * 7 + 2) - 0.5) * (1.25 * SCENE_SCALE),
        h: 0.35 + seeded01(seed + i * 7 + 3) * 0.78,
        r: 0.18 + seeded01(seed + i * 7 + 4) * 0.28,
        tilt: (seeded01(seed + i * 7 + 5) - 0.5) * 0.45,
      })),
    [seed]
  );

  return (
    <group position={[x, 0.02, z]}>
      {rocks.map((rk, idx) => (
        <mesh
          key={idx}
          position={[rk.rx, rk.h * 0.32, rk.rz]}
          rotation={[rk.tilt, idx * 1.1, -rk.tilt]}
          scale={[1, rk.h / Math.max(0.18, rk.r), 0.85]}
          castShadow
        >
          <dodecahedronGeometry args={[rk.r, 1]} />
          <meshStandardMaterial
            map={basalt.map}
            normalMap={basalt.normalMap}
            color="#354d50"
            roughness={0.3}
            metalness={0.14}
          />
        </mesh>
      ))}
    </group>
  );
}

function NarrowChannelArch({ x, z, seed }: { x: number; z: number; seed: number }) {
  const basalt = useMemo(() => getBasaltPBR(), []);
  const rot = seeded01(seed + 5) > 0.5 ? 0 : Math.PI / 3;
  return (
    <group position={[x, 0, z]} rotation={[0, rot, 0]}>
      {[-0.86 * SCENE_SCALE, 0.86 * SCENE_SCALE].map((side, i) => (
        <group key={i} position={[0, 0, side]}>
          <mesh position={[0, 0.85, 0]} scale={[1.1, 2.2, 0.95]} castShadow>
            <dodecahedronGeometry args={[0.48, 1]} />
            <meshStandardMaterial
              map={basalt.map}
              normalMap={basalt.normalMap}
              color="#3c4c57"
              roughness={0.72}
            />
          </mesh>
          <mesh position={[0, 1.5, 0]}>
            <boxGeometry args={[0.34, 0.85, 0.34]} />
            <meshStandardMaterial color="#585856" roughness={0.78} metalness={0.25} />
          </mesh>
          <mesh position={[0, 2.02, 0]}>
            <octahedronGeometry args={[0.14, 0]} />
            <meshStandardMaterial
              color="#c8fff8"
              emissive="#3ae0cc"
              emissiveIntensity={3.0}
              toneMapped={false}
            />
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
    <group ref={ref} position={[x, 0.16, z]} scale={SCENE_SCALE}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.42, 0.52, 24, 1, 0, Math.PI * 1.45]} />
        <meshBasicMaterial color="#9cdbe6" transparent opacity={0.36} depthWrite={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 2.2]}>
        <ringGeometry args={[0.64, 0.72, 24, 1, 0, Math.PI * 1.2]} />
        <meshBasicMaterial color="#67b8cc" transparent opacity={0.26} depthWrite={false} />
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
  const cloudPuff = useMemo(() => getCloudPuffTexture(), []);

  useFrame((_, d) => {
    if (reduced) return;
    if (outer.current) outer.current.rotation.y += d * 1.35;
    if (inner.current) inner.current.rotation.y -= d * 2.4;
  });

  return (
    <group position={[x, 0.18, z]} scale={SCENE_SCALE * 0.85}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
        <planeGeometry args={[2.8, 2.8]} />
        <meshBasicMaterial
          map={cloudPuff}
          color="#5c32a8"
          transparent
          opacity={0.58}
          depthWrite={false}
        />
      </mesh>
      <group ref={outer}>
        {[0.45, 1.2, 2.1].map((y, idx) => (
          <mesh key={idx} position={[0, y, 0]} rotation={[Math.PI / 2 + 0.12 * idx, idx, 0]}>
            <torusGeometry args={[0.52 + idx * 0.26, 0.06, 10, 32]} />
            <meshStandardMaterial
              color="#d6b4ff"
              emissive="#8a38ff"
              emissiveIntensity={2.8}
              toneMapped={false}
              transparent
              opacity={0.82 - idx * 0.15}
            />
          </mesh>
        ))}
      </group>
      <group ref={inner}>
        <mesh position={[0, 1.35, 0]}>
          <cylinderGeometry args={[0.85, 0.25, 2.7, 12, 1, true]} />
          <meshBasicMaterial
            color="#d8b5ff"
            wireframe
            transparent
            opacity={0.44}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      </group>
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

  const gold = corridorOpen ? '#ffe599' : '#e0b356';

  return (
    <group position={[x, 0.16, z]} scale={SCENE_SCALE * 0.92}>
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, Math.PI / 6]}>
        <ringGeometry args={[0.72, 0.85, 6]} />
        <meshStandardMaterial
          color={gold}
          emissive="#f2b238"
          emissiveIntensity={corridorOpen ? 2.6 : 1.1}
          toneMapped={false}
          transparent
          opacity={corridorOpen ? 0.95 : 0.65}
          depthWrite={false}
        />
      </mesh>
      <mesh ref={pillarRef} position={[0, 1.65, 0]}>
        <cylinderGeometry args={[0.64, 0.72, 3.3, 6, 1, true]} />
        <meshBasicMaterial
          color={gold}
          transparent
          opacity={corridorOpen ? 0.28 : 0.11}
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      {[0, 2, 4].map((i) => {
        const a = Math.PI / 6 + (i * Math.PI) / 3;
        return (
          <mesh key={i} position={[Math.cos(a) * 0.8, 0.2, Math.sin(a) * 0.8]}>
            <octahedronGeometry args={[0.1, 0]} />
            <meshStandardMaterial
              color="#fff0bf"
              emissive="#f5b43b"
              emissiveIntensity={corridorOpen ? 3.2 : 1.4}
              toneMapped={false}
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
  const terrainMat = useMemo(() => getArchipelagoTerrainMaterial(), []);
  const basalt = useMemo(() => getBasaltPBR(), []);
  const cloudPuff = useMemo(() => getCloudPuffTexture(), []);

  const {
    massifs,
    allTrees,
    allWaterfalls,
    allLavaRivers,
    allRuins,
    allBridges,
    otherFeatures,
  } = useMemo(() => {
    // 1. Flood-fill adjacent volcanic_island hexes into unified mountain island massifs
    const islandMap = new Map<string, Hex>();
    for (const t of s.terrain) {
      if (t.terrain === 'volcanic_island') {
        islandMap.set(key(t.hex), t.hex);
      }
    }

    const visited = new Set<string>();
    const clusters: Hex[][] = [];
    for (const [k, hex] of islandMap.entries()) {
      if (visited.has(k)) continue;
      const comp: Hex[] = [];
      const queue = [hex];
      visited.add(k);
      while (queue.length > 0) {
        const cur = queue.shift()!;
        comp.push(cur);
        for (const nb of neighbors(cur)) {
          const nk = key(nb);
          if (islandMap.has(nk) && !visited.has(nk)) {
            visited.add(nk);
            queue.push(islandMap.get(nk)!);
          }
        }
      }
      clusters.push(comp);
    }

    // 2. Also add 6 scenic outer rim volcanic massifs just beyond playable bounds so the sea feels vast & endless!
    const scenicOutliers: Hex[][] = [];
    const w = s.width;
    const h = s.height;
    const outerAnchors: Hex[] = [
      { q: -3, r: 2 },
      { q: Math.floor(w * 0.35), r: -3 },
      { q: Math.floor(w * 0.72), r: -3 },
      { q: -3, r: h - 2 },
      { q: Math.floor(w * 0.42), r: h + 2 },
      { q: Math.floor(w * 0.8), r: h + 2 },
    ];
    outerAnchors.forEach((anchor) => {
      scenicOutliers.push([
        anchor,
        { q: anchor.q + 1, r: anchor.r },
        { q: anchor.q, r: anchor.r + 1 },
      ]);
    });

    const builtMassifs = [...clusters, ...scenicOutliers].map((comp, idx) =>
      buildIslandMassif(comp, idx, s.seed)
    );

    const trees: TreeInstanceData[] = [];
    const waterfalls: WaterfallSpec[] = [];
    const lavaRivers: LavaRiverSpec[] = [];
    const ruins: RuinSpec[] = [];
    const bridges: BridgeSpec[] = [];

    for (const m of builtMassifs) {
      trees.push(...m.trees);
      waterfalls.push(...m.waterfalls);
      lavaRivers.push(...m.lavaRivers);
      ruins.push(...m.ruins);
    }

    // Span mossy Aeorian stone viaduct bridges between nearby mountain massifs (refs 12, 15, 27)
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const a = builtMassifs[i];
        const b = builtMassifs[j];
        const dist = Math.hypot(a.centerX - b.centerX, a.centerZ - b.centerZ);
        if (dist > 6 && dist < 17 && bridges.length < 3) {
          bridges.push({
            id: `bridge-${i}-${j}`,
            from: [a.centerX, 2.3, a.centerZ],
            to: [b.centerX, 2.3, b.centerZ],
          });
        }
      }
    }

    const others = s.terrain
      .filter(
        (t) =>
          t.terrain !== 'open_sea' &&
          t.terrain !== 'coastal_battery' &&
          t.terrain !== 'volcanic_island'
      )
      .map((t, idx) => {
        const p = sceneWorld(t.hex);
        const seed =
          (t.hex.q * 73856093) ^ (t.hex.r * 19349663) ^ (idx * 83492791);
        return { ...t, x: p.x, z: p.z, seed };
      });

    return {
      massifs: builtMassifs,
      allTrees: trees,
      allWaterfalls: waterfalls,
      allLavaRivers: lavaRivers,
      allRuins: ruins,
      allBridges: bridges,
      otherFeatures: others,
    };
  }, [s.terrain, s.seed, s.width, s.height]);

  return (
    <group>
      {/* Seamless High-Poly Sculpted Volcanic Massifs with Triplanar PBR Shader */}
      {massifs.map((m) => (
        <group key={m.id}>
          <mesh
            geometry={m.geometry}
            material={terrainMat}
            castShadow
            receiveShadow
          />

          {/* Offshore jagged wet basalt sea-stacks */}
          {m.seaStacks.map((st, idx) => (
            <mesh
              key={idx}
              position={[st.x, st.h * 0.32 - 0.1, st.z]}
              rotation={[0.08, st.rot, -0.06]}
              scale={[1, st.h / Math.max(0.2, st.r), 0.82]}
              castShadow
            >
              <dodecahedronGeometry args={[st.r, 1]} />
              <meshStandardMaterial
                map={basalt.map}
                normalMap={basalt.normalMap}
                color="#2c3a44"
                roughness={0.34}
                metalness={0.12}
              />
            </mesh>
          ))}

          {/* Shoreline sea-mist cloud puffs hugging massif coves */}
          {[0, 2.1, 4.2].map((ang, idx) => (
            <mesh
              key={idx}
              position={[
                m.centerX + Math.cos(ang) * (m.radius * 0.62),
                0.48 + idx * 0.18,
                m.centerZ + Math.sin(ang) * (m.radius * 0.62),
              ]}
              rotation={[-Math.PI / 2, 0, ang]}
            >
              <planeGeometry args={[m.radius * 1.15, m.radius * 1.15]} />
              <meshBasicMaterial
                map={cloudPuff}
                color="#8fb2cf"
                transparent
                opacity={0.22}
                depthWrite={false}
              />
            </mesh>
          ))}
        </group>
      ))}

      {/* Hundreds of Instanced Real Palms, Rainforest Canopy Trees & Cliff Pines */}
      <ArchipelagoFlora trees={allTrees} reduced={reduced} />

      {/* Parabolic Waterfalls, Flowing Lava Rivers, Mossy Stone Bridges & Ruins */}
      <ArchipelagoLandmarks
        waterfalls={allWaterfalls}
        lavaRivers={allLavaRivers}
        bridges={allBridges}
        ruins={allRuins}
        reduced={reduced}
      />

      {/* Tactical Non-Island Sea Features */}
      {otherFeatures.map((item) => {
        const k = key(item.hex as Hex);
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
