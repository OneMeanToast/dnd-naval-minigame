'use client';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GameState, Hex } from '@/game/types';
import { key, world } from '@/game/hex';
import { seeded01 } from './sceneTypes';
import { getBasaltPBR, getCloudPuffTexture } from './pbrTextures';

/** Deterministic smooth 2D noise for ridged-multifractal volcanic terrain sculpting. */
function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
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
    freq *= 2.15;
    amp *= 0.48;
  }
  return sum;
}

/**
 * High-resolution (~1,500 tri) continuous sculpted Shattered Teeth volcanic island mesh
 * with vertex-blended wet obsidian shoreline, weathered grey basalt cliffs, and lush emerald moss!
 */
function buildSculptedIslandGeometry(seed: number, peakHeight: number): THREE.BufferGeometry {
  const radialSegs = 36;
  const ringSegs = 20;
  const maxRadius = 1.12;

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  // Two or three jagged twin/triple peaks off-center for dramatic Shattered Teeth sea-stack silhouette
  const p1x = (seeded01(seed + 1) - 0.5) * 0.34;
  const p1z = (seeded01(seed + 2) - 0.5) * 0.34;
  const p2x = -p1x * 1.15 + (seeded01(seed + 3) - 0.5) * 0.32;
  const p2z = -p1z * 1.15 + (seeded01(seed + 4) - 0.5) * 0.32;

  for (let r = 0; r <= ringSegs; r++) {
    const rn = r / ringSegs; // 0 = center, 1 = submerged skirt
    for (let a = 0; a <= radialSegs; a++) {
      const theta = (a / radialSegs) * Math.PI * 2;
      // Irregular rocky coastline radius
      const coastNoise =
        0.78 +
        noise2D(Math.cos(theta) * 1.7 + 4, Math.sin(theta) * 1.7 + 4, seed + 7) * 0.34;
      const rad = rn * maxRadius * coastNoise;
      const vx = Math.cos(theta) * rad;
      const vz = Math.sin(theta) * rad;

      // Multi-peak volcanic spire envelope
      const d1 = Math.hypot(vx - p1x, vz - p1z);
      const d2 = Math.hypot(vx - p2x, vz - p2z);
      const spire1 = Math.exp(-d1 * d1 * 4.8) * peakHeight;
      const spire2 = Math.exp(-d2 * d2 * 6.5) * (peakHeight * 0.68);
      const baseDome = Math.max(0, 1 - rn * rn * 1.08) * 0.58;

      const ridges = ridgedFbm(vx * 2.4 + 10, vz * 2.4 + 10, seed + 19);
      const cliffSteps = Math.sin((spire1 + spire2) * 5.0) * 0.045;

      let vy = (baseDome + spire1 + spire2) * (0.68 + ridges * 0.62) + cliffSteps - 0.24;
      if (rn > 0.92) {
        vy = THREE.MathUtils.lerp(vy, -0.45, (rn - 0.92) / 0.08);
      }

      positions.push(vx, vy, vz);
      uvs.push(vx * 1.15 + 0.5, vz * 1.15 + 0.5);

      // Vertex color blending: wet glossy charcoal shore -> slate basalt -> mossy jungle ledges
      const wetFactor = 1 - THREE.MathUtils.smoothstep(vy, -0.1, 0.28);
      const mossNoise = noise2D(vx * 4.2 + 3, vz * 4.2 + 3, seed + 59);
      const mossFactor =
        THREE.MathUtils.smoothstep(vy, 0.32, 1.05) *
        (1 - THREE.MathUtils.smoothstep(vy, peakHeight * 0.78, peakHeight * 1.05)) *
        THREE.MathUtils.smoothstep(mossNoise, 0.28, 0.66);

      // Base slate-basalt color
      let cr = 0.27;
      let cg = 0.31;
      let cb = 0.35;

      // Dark wet volcanic rock at waterline
      cr = THREE.MathUtils.lerp(cr, 0.1, wetFactor);
      cg = THREE.MathUtils.lerp(cg, 0.13, wetFactor);
      cb = THREE.MathUtils.lerp(cb, 0.16, wetFactor);

      // Lush Shattered Teeth jungle moss on terraced slopes (refs 12, 15, 20)
      cr = THREE.MathUtils.lerp(cr, 0.15, mossFactor * 0.85);
      cg = THREE.MathUtils.lerp(cg, 0.38, mossFactor * 0.85);
      cb = THREE.MathUtils.lerp(cb, 0.2, mossFactor * 0.85);

      // Highlight weathered ash/lichen tips near tall peaks
      const tipFactor = THREE.MathUtils.smoothstep(vy, peakHeight * 0.82, peakHeight * 1.15);
      cr = THREE.MathUtils.lerp(cr, 0.4, tipFactor * 0.55);
      cg = THREE.MathUtils.lerp(cg, 0.42, tipFactor * 0.55);
      cb = THREE.MathUtils.lerp(cb, 0.46, tipFactor * 0.55);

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

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  void main() {
    vec2 uv = vec2(vUv.x * 6.0, vUv.y * 3.5 + uTime * 2.4);
    float streak = sin(uv.x * 4.5 + sin(uv.y * 2.5) * 1.5) * 0.5 + 0.5;
    float sparkle = sin(uv.y * 12.0 + uv.x * 3.0) * 0.5 + 0.5;
    float edgeFade = smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.8, vUv.x);
    float topBottom = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
    float alpha = edgeFade * topBottom * (0.42 + streak * 0.35 + sparkle * 0.18);
    vec3 col = mix(vec3(0.45, 0.82, 0.88), vec3(0.92, 0.98, 1.0), streak * 0.7 + sparkle * 0.3);
    gl_FragColor = vec4(col, alpha * 0.82);
  }
`;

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
  const magmaRef = useRef<THREE.MeshStandardMaterial>(null);
  const wfMatRef = useRef<THREE.ShaderMaterial>(null);
  const fogRef = useRef<THREE.Group>(null);

  const basalt = useMemo(() => getBasaltPBR(), []);
  const cloudPuff = useMemo(() => getCloudPuffTexture(), []);

  const hasRuin = seeded01(seed + 13) > 0.4;
  const hasWaterfall = seeded01(seed + 29) > 0.28;
  const hasMagma = seeded01(seed + 41) > 0.3;
  const rotY = seeded01(seed + 7) * Math.PI * 2;
  const peakHeight = 2.0 + seeded01(seed + 3) * 1.25;

  const islandGeo = useMemo(
    () => buildSculptedIslandGeometry(seed, peakHeight),
    [seed, peakHeight]
  );

  const wfUniforms = useMemo(() => ({ uTime: { value: 0 } }), []);

  // Organic foliage cluster positions around mid-elevation ledges
  const trees = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const a = seeded01(seed + i * 13 + 5) * Math.PI * 2;
        const r = 0.25 + seeded01(seed + i * 13 + 6) * 0.42;
        const y = 0.45 + seeded01(seed + i * 13 + 7) * 0.55;
        const s = 0.14 + seeded01(seed + i * 13 + 8) * 0.14;
        return { x: Math.cos(a) * r, y, z: Math.sin(a) * r, s, shade: i % 2 === 0 ? '#1f4a2e' : '#2a5c38' };
      }),
    [seed]
  );

  useFrame((state, delta) => {
    if (reduced) return;
    const t = state.clock.elapsedTime;
    if (magmaRef.current) {
      magmaRef.current.emissiveIntensity = 2.6 + Math.sin(t * 2.4 + seed) * 0.85;
    }
    if (wfMatRef.current) {
      wfMatRef.current.uniforms.uTime.value += delta;
    }
    if (fogRef.current) {
      fogRef.current.rotation.y += delta * 0.06;
    }
  });

  return (
    <group position={[x, 0, z]} rotation={[0, rotY, 0]}>
      {/* Sculpted high-poly ridged-multifractal volcanic sea-stack */}
      <mesh geometry={islandGeo} castShadow receiveShadow>
        <meshStandardMaterial
          map={basalt.map}
          normalMap={basalt.normalMap}
          normalScale={new THREE.Vector2(1.4, 1.4)}
          roughnessMap={basalt.roughnessMap}
          roughness={0.86}
          metalness={0.08}
          vertexColors
        />
      </mesh>

      {/* Clustered lush emerald Shattered Teeth jungle foliage */}
      {trees.map((tr, idx) => (
        <mesh key={idx} position={[tr.x, tr.y, tr.z]} scale={[1.2, 0.72, 1.1]} castShadow>
          <icosahedronGeometry args={[tr.s, 1]} />
          <meshStandardMaterial color={tr.shade} roughness={0.92} />
        </mesh>
      ))}

      {/* HDR Blooming Molten Magma Caldera Pool & Crevice Vein (refs 12, 15, 27) */}
      {hasMagma && (
        <group position={[0.2, 0.55, 0.32]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.2, 16]} />
            <meshStandardMaterial
              ref={magmaRef}
              color="#ffb454"
              emissive="#ff4c0a"
              emissiveIntensity={2.8}
              toneMapped={false}
            />
          </mesh>
          <mesh position={[0.06, -0.22, 0.24]} rotation={[-0.68, 0.22, 0]}>
            <planeGeometry args={[0.075, 0.5]} />
            <meshStandardMaterial
              color="#ff9933"
              emissive="#ff4508"
              emissiveIntensity={2.6}
              toneMapped={false}
              side={THREE.DoubleSide}
            />
          </mesh>
        </group>
      )}

      {/* Animated Flowing Waterfall & Rising Mist Base (refs 15, 25, 33) */}
      {hasWaterfall && (
        <group position={[-0.36, 0.62, -0.34]} rotation={[0, -0.78, 0]}>
          <mesh rotation={[0.24, 0, 0]}>
            <planeGeometry args={[0.22, 1.1]} />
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
          <mesh position={[0, -0.45, 0.16]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.85, 0.85]} />
            <meshBasicMaterial
              map={cloudPuff}
              color="#cceef5"
              transparent
              opacity={0.46}
              depthWrite={false}
            />
          </mesh>
        </group>
      )}

      {/* Ancient Mossy Aeorian Stone Ruin Arch with Blooming Brazier Lantern */}
      {hasRuin && (
        <group position={[0.28, 0.64, -0.22]} rotation={[0, 0.42, 0]}>
          <mesh position={[-0.14, 0.24, 0]} castShadow>
            <boxGeometry args={[0.1, 0.52, 0.12]} />
            <meshStandardMaterial color="#585d5c" roughness={0.86} />
          </mesh>
          <mesh position={[0.14, 0.22, 0]} castShadow>
            <boxGeometry args={[0.1, 0.46, 0.12]} />
            <meshStandardMaterial color="#585d5c" roughness={0.86} />
          </mesh>
          <mesh position={[0, 0.5, 0]} castShadow>
            <boxGeometry args={[0.42, 0.1, 0.14]} />
            <meshStandardMaterial color="#6e6b62" roughness={0.82} />
          </mesh>
          <mesh position={[0, 0.64, 0]}>
            <sphereGeometry args={[0.06, 10, 10]} />
            <meshStandardMaterial
              color="#fff2c8"
              emissive="#ffae38"
              emissiveIntensity={3.2}
              toneMapped={false}
            />
          </mesh>
        </group>
      )}

      {/* Drifting 3D Low Sea-Fog Cloud Banks hugging the rocky shoreline (refs 10, 33) */}
      <group ref={fogRef} position={[0, 0.26, 0]}>
        {[0, 2.1, 4.2].map((ang, idx) => (
          <mesh
            key={idx}
            position={[Math.cos(ang) * 0.92, 0.08 * idx, Math.sin(ang) * 0.92]}
            rotation={[-Math.PI / 2, 0, ang]}
          >
            <planeGeometry args={[1.65, 1.65]} />
            <meshBasicMaterial
              map={cloudPuff}
              color="#8eb2cc"
              transparent
              opacity={0.22}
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
      Array.from({ length: 7 }, (_, i) => ({
        rx: (seeded01(seed + i * 7 + 1) - 0.5) * 1.15,
        rz: (seeded01(seed + i * 7 + 2) - 0.5) * 1.15,
        h: 0.25 + seeded01(seed + i * 7 + 3) * 0.48,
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
            roughness={0.45}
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
      {[-0.82, 0.82].map((side, i) => (
        <group key={i} position={[0, 0, side]}>
          <mesh position={[0, 0.48, 0]} scale={[1, 1.8, 0.9]} castShadow>
            <dodecahedronGeometry args={[0.3, 1]} />
            <meshStandardMaterial
              map={basalt.map}
              normalMap={basalt.normalMap}
              color="#3c4c57"
              roughness={0.72}
            />
          </mesh>
          <mesh position={[0, 0.86, 0]}>
            <boxGeometry args={[0.24, 0.56, 0.24]} />
            <meshStandardMaterial color="#585856" roughness={0.78} metalness={0.25} />
          </mesh>
          <mesh position={[0, 1.22, 0]}>
            <octahedronGeometry args={[0.09, 0]} />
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
      {/* Swirling dark storm-cloud vortex base */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
        <planeGeometry args={[2.3, 2.3]} />
        <meshBasicMaterial
          map={cloudPuff}
          color="#5c32a8"
          transparent
          opacity={0.55}
          depthWrite={false}
        />
      </mesh>

      {/* Blooming spiraling arcane energy rings */}
      <group ref={outer}>
        {[0.38, 1.05, 1.8].map((y, idx) => (
          <mesh key={idx} position={[0, y, 0]} rotation={[Math.PI / 2 + 0.12 * idx, idx, 0]}>
            <torusGeometry args={[0.46 + idx * 0.24, 0.055, 10, 32]} />
            <meshStandardMaterial
              color="#d6b4ff"
              emissive="#8a38ff"
              emissiveIntensity={2.6}
              toneMapped={false}
              transparent
              opacity={0.82 - idx * 0.15}
            />
          </mesh>
        ))}
      </group>

      {/* Crackling inner arcane funnel */}
      <group ref={inner}>
        <mesh position={[0, 1.15, 0]}>
          <cylinderGeometry args={[0.78, 0.22, 2.3, 12, 1, true]} />
          <meshBasicMaterial
            color="#d8b5ff"
            wireframe
            transparent
            opacity={0.42}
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
