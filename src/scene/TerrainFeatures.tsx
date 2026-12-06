'use client';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GameState, Hex } from '@/game/types';
import { key, neighbors, world } from '@/game/hex';
import { seeded01 } from './sceneTypes';
import { getBasaltPBR, getCloudPuffTexture } from './pbrTextures';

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

function ridgedFbm(x: number, y: number, seed: number): number {
  let sum = 0;
  let amp = 0.56;
  let freq = 1.0;
  for (let i = 0; i < 4; i++) {
    const n = 1 - Math.abs(noise2D(x * freq, y * freq, seed + i * 31) * 2 - 1);
    sum += n * n * amp;
    freq *= 2.18;
    amp *= 0.48;
  }
  return sum;
}

/**
 * Neighbor-aware high-poly Shattered Teeth volcanic mountain island generator.
 * When adjacent hexes are also volcanic_island, the terrain swells radially toward them
 * so multi-hex island clusters fuse into towering, continuous jagged mountain massifs!
 */
function buildMountainIslandGeometry(
  seed: number,
  peakHeight: number,
  neighborAngles: number[],
  isClusterCore: boolean
): THREE.BufferGeometry {
  const radialSegs = 40;
  const ringSegs = 22;
  const baseMaxRad = isClusterCore ? 1.24 : 1.12;

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  // Dramatic twin/triple razor-crag peaks inspired by Shattered Teeth refs (01, 15, 25, 33)
  const p1x = (seeded01(seed + 1) - 0.5) * 0.28;
  const p1z = (seeded01(seed + 2) - 0.5) * 0.28;
  const p2x = -p1x * 1.15 + (seeded01(seed + 3) - 0.5) * 0.4;
  const p2z = -p1z * 1.15 + (seeded01(seed + 4) - 0.5) * 0.4;
  const p3x = (seeded01(seed + 5) - 0.5) * 0.58;
  const p3z = (seeded01(seed + 6) - 0.5) * 0.58;

  for (let r = 0; r <= ringSegs; r++) {
    const rn = r / ringSegs;
    for (let a = 0; a <= radialSegs; a++) {
      const theta = (a / radialSegs) * Math.PI * 2;

      // Extend footprint seamlessly toward adjacent island hexes so clusters merge into mountain ridges!
      let bridgePull = 0;
      for (const nAng of neighborAngles) {
        let diff = theta - nAng;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const align = Math.max(0, Math.cos(diff));
        bridgePull = Math.max(bridgePull, Math.pow(align, 3.2));
      }

      const coastNoise =
        0.78 +
        noise2D(Math.cos(theta) * 1.9 + 5, Math.sin(theta) * 1.9 + 5, seed + 7) * 0.34;
      const rad = rn * (baseMaxRad + bridgePull * 0.52) * coastNoise;
      const vx = Math.cos(theta) * rad;
      const vz = Math.sin(theta) * rad;

      // Steep jagged mountain peak envelopes (Shattered Teeth "fangs")
      const d1 = Math.hypot(vx - p1x, vz - p1z);
      const d2 = Math.hypot(vx - p2x, vz - p2z);
      const d3 = Math.hypot(vx - p3x, vz - p3z);

      const spire1 = Math.exp(-d1 * d1 * 3.8) * peakHeight;
      const spire2 = Math.exp(-d2 * d2 * 5.8) * (peakHeight * 0.72);
      const spire3 = Math.exp(-d3 * d3 * 8.2) * (peakHeight * 0.48);

      // Connecting mountain saddle elevation toward adjacent island hexes
      const saddle = bridgePull * (1 - rn * 0.55) * 1.15;
      const plateau = Math.max(0, 1 - Math.pow(rn, 2.2) * 1.02) * (0.72 + (isClusterCore ? 0.45 : 0));

      const ridges = ridgedFbm(vx * 2.1 + 11, vz * 2.1 + 11, seed + 19);
      const sharpCrest = Math.pow(ridges, 1.35);
      // Basalt cliff terracing strata
      const rawElev = (plateau + spire1 + spire2 + spire3 + saddle) * (0.58 + sharpCrest * 0.78);
      const terrace = Math.sin(rawElev * 4.2) * 0.055;

      let vy = rawElev + terrace - 0.28;
      if (rn > 0.9 && bridgePull < 0.35) {
        vy = THREE.MathUtils.lerp(vy, -0.5, (rn - 0.9) / 0.1);
      }

      positions.push(vx, vy, vz);
      uvs.push(vx * 1.1 + 0.5, vz * 1.1 + 0.5);

      // Rich Shattered Teeth elevation & slope coloration
      const wetFactor = 1 - THREE.MathUtils.smoothstep(vy, -0.1, 0.36);
      const mossNoise = noise2D(vx * 3.8 + 4, vz * 3.8 + 4, seed + 59);
      const mossFactor =
        THREE.MathUtils.smoothstep(vy, 0.36, 1.35) *
        (1 - THREE.MathUtils.smoothstep(vy, peakHeight * 0.68, peakHeight * 0.98)) *
        THREE.MathUtils.smoothstep(mossNoise, 0.25, 0.64);

      // Deep volcanic slate-basalt base
      let cr = 0.24;
      let cg = 0.28;
      let cb = 0.33;

      // Glossy dark wet basalt at shoreline
      cr = THREE.MathUtils.lerp(cr, 0.09, wetFactor);
      cg = THREE.MathUtils.lerp(cg, 0.12, wetFactor);
      cb = THREE.MathUtils.lerp(cb, 0.16, wetFactor);

      // Lush tropical Shattered Teeth emerald moss on terraced ledges
      cr = THREE.MathUtils.lerp(cr, 0.14, mossFactor * 0.88);
      cg = THREE.MathUtils.lerp(cg, 0.37, mossFactor * 0.88);
      cb = THREE.MathUtils.lerp(cb, 0.2, mossFactor * 0.88);

      // Cool pale ash/cloud-kissed rocky peaks
      const peakFactor = THREE.MathUtils.smoothstep(vy, peakHeight * 0.72, peakHeight * 1.12);
      cr = THREE.MathUtils.lerp(cr, 0.42, peakFactor * 0.55);
      cg = THREE.MathUtils.lerp(cg, 0.45, peakFactor * 0.55);
      cb = THREE.MathUtils.lerp(cb, 0.5, peakFactor * 0.55);

      colors.push(cr, cg, cb);
    }
  }

  const rowLen = radialSegs + 1;
  for (let r = 0; r < ringSegs; r++) {
    for (let a = 0; a < radialSegs; a++) {
      const i0 = r * rowLen + a;
      const i1 = i0 + 1;
      const i2 = i0 + rowLen;
      const i3 = i2 + 1;
      indices.push(i0, i2, i1);
      indices.push(i1, i2, i3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const WATERFALL_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WATERFALL_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vec2 uv = vec2(vUv.x * 6.0, vUv.y * 4.2 + uTime * 2.8);
    float streak = sin(uv.x * 4.5 + sin(uv.y * 2.5) * 1.5) * 0.5 + 0.5;
    float sparkle = sin(uv.y * 14.0 + uv.x * 3.0) * 0.5 + 0.5;
    float edgeFade = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
    float topBottom = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
    float alpha = edgeFade * topBottom * (0.46 + streak * 0.34 + sparkle * 0.2);
    vec3 col = mix(vec3(0.42, 0.84, 0.9), vec3(0.95, 0.99, 1.0), streak * 0.65 + sparkle * 0.35);
    gl_FragColor = vec4(col, alpha * 0.86);
  }
`;

/** Ancient weathered Aeorian stone viaduct bridge spanning between paired mountain peaks (refs 12, 15, 27). */
function MountainStoneBridge({
  from,
  to,
}: {
  from: { x: number; z: number };
  to: { x: number; z: number };
}) {
  const midX = (from.x + to.x) * 0.5;
  const midZ = (from.z + to.z) * 0.5;
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const len = Math.hypot(dx, dz);
  const angle = Math.atan2(-dz, dx);

  return (
    <group position={[midX, 1.38, midZ]} rotation={[0, angle, 0]}>
      {/* Stone bridge roadway deck */}
      <mesh castShadow receiveShadow>
        <boxGeometry args={[len * 0.92, 0.14, 0.28]} />
        <meshStandardMaterial color="#585a56" roughness={0.85} />
      </mesh>
      {/* Stone parapet walls */}
      {[-0.13, 0.13].map((zOff, i) => (
        <mesh key={i} position={[0, 0.1, zOff]}>
          <boxGeometry args={[len * 0.92, 0.09, 0.04]} />
          <meshStandardMaterial color="#6b685f" roughness={0.82} />
        </mesh>
      ))}
      {/* Supporting gothic stone arch piers */}
      {[-0.3, 0.3].map((xOff, i) => (
        <mesh key={i} position={[xOff * len, -0.68, 0]} castShadow>
          <boxGeometry args={[0.16, 1.3, 0.24]} />
          <meshStandardMaterial color="#484b49" roughness={0.88} />
        </mesh>
      ))}
      {/* Glowing warm watch-brazier in the middle of the bridge */}
      <mesh position={[0, 0.22, 0]}>
        <sphereGeometry args={[0.055, 8, 8]} />
        <meshStandardMaterial
          color="#fff0c2"
          emissive="#ffae33"
          emissiveIntensity={3.0}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

function VolcanicIsland({
  x,
  z,
  seed,
  neighborAngles,
  isClusterCore,
  reduced,
}: {
  x: number;
  z: number;
  seed: number;
  neighborAngles: number[];
  isClusterCore: boolean;
  reduced: boolean;
}) {
  const magmaRef = useRef<THREE.MeshStandardMaterial>(null);
  const wfMatRef = useRef<THREE.ShaderMaterial>(null);
  const fogRef = useRef<THREE.Group>(null);

  const basalt = useMemo(() => getBasaltPBR(), []);
  const cloudPuff = useMemo(() => getCloudPuffTexture(), []);

  const hasRuin = isClusterCore || seeded01(seed + 13) > 0.52;
  const hasWaterfall = seeded01(seed + 29) > 0.22;
  const hasMagma = isClusterCore || seeded01(seed + 41) > 0.45;
  // Towering Shattered Teeth mountain height — cluster cores soar up to ~4.8 units!
  const peakHeight = (isClusterCore ? 3.6 : 2.35) + seeded01(seed + 3) * 1.35;

  const islandGeo = useMemo(
    () => buildMountainIslandGeometry(seed, peakHeight, neighborAngles, isClusterCore),
    [seed, peakHeight, neighborAngles, isClusterCore]
  );

  const wfUniforms = useMemo(() => ({ uTime: { value: 0 } }), []);

  // Lush cliff-top jungle foliage clusters
  const trees = useMemo(
    () =>
      Array.from({ length: isClusterCore ? 11 : 7 }, (_, i) => {
        const a = seeded01(seed + i * 13 + 5) * Math.PI * 2;
        const r = 0.28 + seeded01(seed + i * 13 + 6) * 0.52;
        const y = 0.62 + seeded01(seed + i * 13 + 7) * (isClusterCore ? 1.15 : 0.72);
        const s = 0.14 + seeded01(seed + i * 13 + 8) * 0.16;
        return {
          x: Math.cos(a) * r,
          y,
          z: Math.sin(a) * r,
          s,
          shade: i % 3 === 0 ? '#1c462b' : i % 3 === 1 ? '#285a35' : '#2f653c',
        };
      }),
    [seed, isClusterCore]
  );

  // Pick a waterfall direction that faces open water (away from neighbor islands)
  const waterfallAngle = useMemo(() => {
    const candidates = [0.6, 2.2, 3.8, 5.2];
    for (const c of candidates) {
      const blocked = neighborAngles.some((na) => Math.abs(Math.atan2(Math.sin(c - na), Math.cos(c - na))) < 0.7);
      if (!blocked) return c;
    }
    return 1.2;
  }, [neighborAngles]);

  useFrame((state, delta) => {
    if (reduced) return;
    const t = state.clock.elapsedTime;
    if (magmaRef.current) {
      magmaRef.current.emissiveIntensity = 2.8 + Math.sin(t * 2.4 + seed) * 0.85;
    }
    if (wfMatRef.current) {
      wfMatRef.current.uniforms.uTime.value += delta;
    }
    if (fogRef.current) {
      fogRef.current.rotation.y += delta * 0.05;
    }
  });

  return (
    <group position={[x, 0, z]}>
      {/* Sculpted high-poly connected Shattered Teeth volcanic massif */}
      <mesh geometry={islandGeo} castShadow receiveShadow>
        <meshStandardMaterial
          map={basalt.map}
          normalMap={basalt.normalMap}
          normalScale={new THREE.Vector2(1.5, 1.5)}
          roughnessMap={basalt.roughnessMap}
          roughness={0.84}
          metalness={0.09}
          vertexColors
        />
      </mesh>

      {/* Lush Shattered Teeth emerald canopy clusters */}
      {trees.map((tr, idx) => (
        <mesh key={idx} position={[tr.x, tr.y, tr.z]} scale={[1.25, 0.7, 1.1]} castShadow>
          <icosahedronGeometry args={[tr.s, 1]} />
          <meshStandardMaterial color={tr.shade} roughness={0.92} />
        </mesh>
      ))}

      {/* HDR Blooming Molten Caldera Vent & Cascading Lava Stream (refs 12, 15, 27) */}
      {hasMagma && (
        <group position={[0.18, isClusterCore ? 1.45 : 0.78, 0.28]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[isClusterCore ? 0.28 : 0.2, 16]} />
            <meshStandardMaterial
              ref={magmaRef}
              color="#ffc266"
              emissive="#ff4c0a"
              emissiveIntensity={3.0}
              toneMapped={false}
            />
          </mesh>
          <mesh position={[0.14, -0.45, 0.28]} rotation={[-0.58, 0.24, 0]}>
            <planeGeometry args={[0.09, isClusterCore ? 1.1 : 0.65]} />
            <meshStandardMaterial
              color="#ffa238"
              emissive="#ff4208"
              emissiveIntensity={2.8}
              toneMapped={false}
              side={THREE.DoubleSide}
            />
          </mesh>
        </group>
      )}

      {/* Tall Plunging Cliff Waterfall into Steaming Turquoise Pool (refs 15, 25, 33) */}
      {hasWaterfall && (
        <group
          position={[
            Math.cos(waterfallAngle) * 0.56,
            isClusterCore ? 1.15 : 0.78,
            Math.sin(waterfallAngle) * 0.56,
          ]}
          rotation={[0, -waterfallAngle + Math.PI / 2, 0]}
        >
          <mesh rotation={[0.2, 0, 0]}>
            <planeGeometry args={[0.26, isClusterCore ? 1.95 : 1.35]} />
            <shaderMaterial
              ref={wfMatRef}
              vertexShader={WATERFALL_VERT}
              fragmentShader={WATERFALL_FRAG}
              uniforms={wfUniforms}
              transparent
              depthWrite={false}
              side={THREE.DoubleSide}
            />
          </mesh>
          <mesh position={[0, -(isClusterCore ? 0.92 : 0.64), 0.24]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[1.15, 1.15]} />
            <meshBasicMaterial
              map={cloudPuff}
              color="#d4f3fa"
              transparent
              opacity={0.52}
              depthWrite={false}
            />
          </mesh>
        </group>
      )}

      {/* Ancient Aeorian Watchtower Ruin & Warm Cliff Beacon (refs 05, 12, 27) */}
      {hasRuin && (
        <group position={[-0.22, isClusterCore ? 1.85 : 0.95, -0.18]} rotation={[0, 0.45, 0]}>
          <mesh position={[0, 0.35, 0]} castShadow>
            <cylinderGeometry args={[0.16, 0.24, 0.72, 6]} />
            <meshStandardMaterial color="#585c5a" roughness={0.84} />
          </mesh>
          <mesh position={[0, 0.78, 0]}>
            <cylinderGeometry args={[0.22, 0.17, 0.14, 6]} />
            <meshStandardMaterial color="#706c62" roughness={0.8} />
          </mesh>
          <mesh position={[0, 0.96, 0]}>
            <sphereGeometry args={[0.075, 10, 10]} />
            <meshStandardMaterial
              color="#fff4cc"
              emissive="#ffae33"
              emissiveIntensity={3.4}
              toneMapped={false}
            />
          </mesh>
        </group>
      )}

      {/* Drifting 3D Low Sea-Fog Cloud Banks hugging the mountain shoreline */}
      <group ref={fogRef} position={[0, 0.34, 0]}>
        {[0, 2.1, 4.2].map((ang, idx) => (
          <mesh
            key={idx}
            position={[Math.cos(ang) * 1.1, 0.12 * idx, Math.sin(ang) * 1.1]}
            rotation={[-Math.PI / 2, 0, ang]}
          >
            <planeGeometry args={[2.1, 2.1]} />
            <meshBasicMaterial
              map={cloudPuff}
              color="#95b7d2"
              transparent
              opacity={0.26}
              depthWrite={false}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function ReefCluster({ x, z, seed }: { x: number; z: number; seed: number }) {
  const basalt = useMemo(() => getBasaltPBR(), []);
  const rocks = useMemo(
    () =>
      Array.from({ length: 8 }, (_, i) => ({
        rx: (seeded01(seed + i * 7 + 1) - 0.5) * 1.25,
        rz: (seeded01(seed + i * 7 + 2) - 0.5) * 1.25,
        h: 0.25 + seeded01(seed + i * 7 + 3) * 0.55,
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
          position={[rk.rx, rk.h * 0.35, rk.rz]}
          rotation={[rk.tilt, idx * 1.1, -rk.tilt]}
          scale={[1, rk.h / Math.max(0.15, rk.r), 0.85]}
          castShadow
        >
          <dodecahedronGeometry args={[rk.r, 1]} />
          <meshStandardMaterial
            map={basalt.map}
            normalMap={basalt.normalMap}
            color="#354a4d"
            roughness={0.42}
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
      {[-0.84, 0.84].map((side, i) => (
        <group key={i} position={[0, 0, side]}>
          <mesh position={[0, 0.55, 0]} scale={[1, 2.0, 0.9]} castShadow>
            <dodecahedronGeometry args={[0.32, 1]} />
            <meshStandardMaterial
              map={basalt.map}
              normalMap={basalt.normalMap}
              color="#3c4c57"
              roughness={0.72}
            />
          </mesh>
          <mesh position={[0, 0.96, 0]}>
            <boxGeometry args={[0.24, 0.58, 0.24]} />
            <meshStandardMaterial color="#585856" roughness={0.78} metalness={0.25} />
          </mesh>
          <mesh position={[0, 1.32, 0]}>
            <octahedronGeometry args={[0.095, 0]} />
            <meshStandardMaterial
              color="#c8fff8"
              emissive="#3ae0cc"
              emissiveIntensity={2.8}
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
    <group ref={ref} position={[x, 0.15, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.42, 0.52, 24, 1, 0, Math.PI * 1.45]} />
        <meshBasicMaterial color="#9cdbe6" transparent opacity={0.38} depthWrite={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 2.2]}>
        <ringGeometry args={[0.64, 0.72, 24, 1, 0, Math.PI * 1.2]} />
        <meshBasicMaterial color="#67b8cc" transparent opacity={0.28} depthWrite={false} />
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
    <group position={[x, 0.16, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
        <planeGeometry args={[2.5, 2.5]} />
        <meshBasicMaterial
          map={cloudPuff}
          color="#5c32a8"
          transparent
          opacity={0.58}
          depthWrite={false}
        />
      </mesh>

      <group ref={outer}>
        {[0.38, 1.05, 1.85].map((y, idx) => (
          <mesh key={idx} position={[0, y, 0]} rotation={[Math.PI / 2 + 0.12 * idx, idx, 0]}>
            <torusGeometry args={[0.48 + idx * 0.25, 0.055, 10, 32]} />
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
        <mesh position={[0, 1.18, 0]}>
          <cylinderGeometry args={[0.8, 0.22, 2.4, 12, 1, true]} />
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
    <group position={[x, 0.15, z]}>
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
      <mesh ref={pillarRef} position={[0, 1.35, 0]}>
        <cylinderGeometry args={[0.64, 0.72, 2.7, 6, 1, true]} />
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
          <mesh key={i} position={[Math.cos(a) * 0.8, 0.18, Math.sin(a) * 0.8]}>
            <octahedronGeometry args={[0.095, 0]} />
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
  const { features, bridges } = useMemo(() => {
    const islandSet = new Set<string>();
    for (const t of s.terrain) {
      if (t.terrain === 'volcanic_island') islandSet.add(key(t.hex));
    }

    const bridgePairs: { id: string; from: { x: number; z: number }; to: { x: number; z: number } }[] = [];
    const seenBridge = new Set<string>();

    const list = s.terrain
      .filter((t) => t.terrain !== 'open_sea' && t.terrain !== 'coastal_battery')
      .map((t, idx) => {
        const p = world(t.hex);
        const seed = (t.hex.q * 73856093) ^ (t.hex.r * 19349663) ^ (idx * 83492791);
        const neighborAngles: number[] = [];

        if (t.terrain === 'volcanic_island') {
          for (const nb of neighbors(t.hex)) {
            if (islandSet.has(key(nb))) {
              const np = world(nb);
              neighborAngles.push(Math.atan2(np.z - p.z, np.x - p.x));
              const pairId = [key(t.hex), key(nb)].sort().join('|');
              if (!seenBridge.has(pairId) && bridgePairs.length < 4 && seeded01(seed + nb.q * 13) > 0.62) {
                seenBridge.add(pairId);
                bridgePairs.push({ id: pairId, from: p, to: np });
              }
            }
          }
        }

        return {
          ...t,
          x: p.x,
          z: p.z,
          seed,
          neighborAngles,
          isClusterCore: neighborAngles.length >= 2,
        };
      });

    return { features: list, bridges: bridgePairs };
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
              neighborAngles={item.neighborAngles}
              isClusterCore={item.isClusterCore}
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

      {/* Ancient Aeorian stone viaduct bridges linking towering archipelago mountain peaks */}
      {bridges.map((b) => (
        <MountainStoneBridge key={b.id} from={b.from} to={b.to} />
      ))}
    </group>
  );
}
