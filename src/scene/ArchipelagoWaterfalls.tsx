'use client';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getCloudPuffTexture, getMossyStonePBR, getSeafoamTexture } from './pbrTextures';

export interface WaterfallSpec {
  id: string;
  lipX: number;
  lipY: number;
  lipZ: number;
  dirX: number;
  dirZ: number;
  width: number;
  drop: number;
}

export interface LavaRiverSpec {
  id: string;
  points: [number, number, number][];
  width: number;
}

export interface RuinSpec {
  id: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  kind: 'watchtower' | 'arch' | 'harbor';
}

export interface BridgeSpec {
  id: string;
  from: [number, number, number];
  to: [number, number, number];
}

const CASCADE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CASCADE_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    // Dual-speed falling turbulent water streaks accelerating downward
    float speedCurve = mix(1.0, 1.65, 1.0 - vUv.y);
    vec2 uvA = vec2(vUv.x * 5.5, vUv.y * 3.8 + uTime * 2.6 * speedCurve);
    vec2 uvB = vec2(vUv.x * 11.0 + 1.3, vUv.y * 6.5 + uTime * 3.9);

    float nA = noise(uvA);
    float nB = noise(uvB);
    float streaks = smoothstep(0.25, 0.85, nA * 0.65 + nB * 0.45);

    // Bright frothy lip at top & misty spray explosion at bottom plunge
    float lipFoam = smoothstep(0.75, 0.98, vUv.y);
    float plungeFoam = 1.0 - smoothstep(0.0, 0.28, vUv.y);
    float edgeFade = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);

    vec3 tealCore = vec3(0.28, 0.72, 0.78);
    vec3 sprayWhite = vec3(0.92, 0.98, 1.0);
    vec3 col = mix(tealCore, sprayWhite, clamp(streaks * 0.72 + lipFoam * 0.55 + plungeFoam * 0.65, 0.0, 1.0));

    float alpha = edgeFade * (0.48 + streaks * 0.38 + plungeFoam * 0.25) * smoothstep(0.0, 0.07, vUv.y);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
  }
`;

const LAVA_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    vec2 uvFlow = vec2(vUv.x * 4.5, vUv.y * 7.0 - uTime * 0.65);
    float n1 = noise(uvFlow);
    float n2 = noise(uvFlow * 2.4 + vec2(uTime * 0.15, -uTime * 0.3));
    float crack = smoothstep(0.32, 0.78, n1 * 0.6 + n2 * 0.45);
    float edgeFade = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
    float endFade = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.85, vUv.y);

    // Cooling obsidian magma crust plates over incandescent HDR orange-gold core
    vec3 crust = vec3(0.16, 0.07, 0.05);
    vec3 molten = vec3(2.8, 0.82, 0.12);
    vec3 whiteHot = vec3(3.8, 2.2, 0.55);

    vec3 col = mix(crust, molten, crack);
    col = mix(col, whiteHot, smoothstep(0.72, 0.95, crack) * (0.75 + sin(uTime * 3.0 + vUv.y * 8.0) * 0.25));
    gl_FragColor = vec4(col, edgeFade * endFade);
  }
`;

/** Builds a curved parabolic gravity-arc cascade ribbon plunging from a cliff lip into the sea. */
function buildParabolicCascadeGeo(width: number, drop: number, forwardReach: number): THREE.BufferGeometry {
  const segW = 6;
  const segH = 16;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segH; iy++) {
    const t = iy / segH; // 0 = cliff lip top, 1 = water plunge bottom
    // Parabolic free-fall trajectory outward along +Z and down along -Y
    const z = Math.sin(t * Math.PI * 0.52) * forwardReach;
    const y = -Math.pow(t, 1.55) * drop;
    // Slight natural fanning wider near plunge pool
    const w = width * (0.82 + t * 0.45);

    for (let ix = 0; ix <= segW; ix++) {
      const u = ix / segW;
      const x = (u - 0.5) * w;
      // Gentle convex water-column curvature across width
      const bulge = Math.sin(u * Math.PI) * 0.14;
      positions.push(x, y, z + bulge);
      uvs.push(u, 1 - t);
    }
  }

  const row = segW + 1;
  for (let iy = 0; iy < segH; iy++) {
    for (let ix = 0; ix < segW; ix++) {
      const a = iy * row + ix;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function ParabolicWaterfall({ spec, reduced }: { spec: WaterfallSpec; reduced: boolean }) {
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const mistRef = useRef<THREE.Group>(null);
  const foamRef = useRef<THREE.Mesh>(null);

  const cloudPuff = useMemo(() => getCloudPuffTexture(), []);
  const foamMap = useMemo(() => getSeafoamTexture(), []);
  const forwardReach = Math.max(0.85, spec.drop * 0.34);
  const geo = useMemo(
    () => buildParabolicCascadeGeo(spec.width, spec.drop, forwardReach),
    [spec.width, spec.drop, forwardReach]
  );
  const uniforms = useMemo(() => ({ uTime: { value: 0 } }), []);
  const yaw = Math.atan2(spec.dirX, spec.dirZ);

  useFrame((state, delta) => {
    if (reduced) return;
    const t = state.clock.elapsedTime;
    if (matRef.current) matRef.current.uniforms.uTime.value += delta;
    if (foamRef.current) {
      const pulse = 1 + Math.sin(t * 3.8 + spec.lipX) * 0.12;
      foamRef.current.scale.setScalar(pulse);
      foamRef.current.rotation.z += delta * 0.35;
    }
    if (mistRef.current) {
      const cam = state.camera;
      mistRef.current.children.forEach((child, idx) => {
        const life = (t * 0.35 + idx * 0.33) % 1;
        child.position.set(
          (idx - 1) * 0.32,
          0.25 + life * 1.35,
          forwardReach + 0.12 + life * 0.35
        );
        child.quaternion.copy(cam.quaternion);
        child.scale.setScalar(0.85 + life * 1.45);
        const m = (child as THREE.Mesh).material as THREE.MeshBasicMaterial;
        m.opacity = Math.sin(life * Math.PI) * 0.44;
      });
    }
  });

  return (
    <group position={[spec.lipX, spec.lipY, spec.lipZ]} rotation={[0, yaw, 0]}>
      {/* Primary parabolic rushing waterfall curtain */}
      <mesh geometry={geo}>
        <shaderMaterial
          ref={matRef}
          vertexShader={CASCADE_VERT}
          fragmentShader={CASCADE_FRAG}
          uniforms={uniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Churning white foam plunge pool on the ocean surface */}
      <mesh
        ref={foamRef}
        position={[0, -spec.lipY + 0.12, forwardReach]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <circleGeometry args={[spec.width * 1.65, 20]} />
        <meshBasicMaterial
          map={foamMap}
          color="#ddf8ff"
          transparent
          opacity={0.78}
          depthWrite={false}
        />
      </mesh>

      {/* Rising animated waterfall mist spray puffs */}
      <group ref={mistRef} position={[0, -spec.lipY, 0]}>
        {[0, 1, 2].map((i) => (
          <mesh key={i}>
            <planeGeometry args={[spec.width * 2.2, spec.width * 2.2]} />
            <meshBasicMaterial
              map={cloudPuff}
              color="#d4f4fc"
              transparent
              opacity={0.35}
              depthWrite={false}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** Terrain-conforming animated glowing lava river ribbon. */
function FlowingLavaRiver({ spec, reduced }: { spec: LavaRiverSpec; reduced: boolean }) {
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 } }), []);

  const geo = useMemo(() => {
    const pts = spec.points;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i < pts.length; i++) {
      const cur = new THREE.Vector3(...pts[i]);
      const prev = new THREE.Vector3(...pts[Math.max(0, i - 1)]);
      const next = new THREE.Vector3(...pts[Math.min(pts.length - 1, i + 1)]);
      const dir = next.sub(prev).normalize();
      const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
      const hw = spec.width * (0.55 + (i / pts.length) * 0.45);
      const t = i / (pts.length - 1);

      const left = cur.clone().addScaledVector(side, -hw);
      const right = cur.clone().addScaledVector(side, hw);
      positions.push(left.x, left.y + 0.08, left.z);
      uvs.push(0, t);
      positions.push(right.x, right.y + 0.08, right.z);
      uvs.push(1, t);

      if (i < pts.length - 1) {
        const b = i * 2;
        indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }, [spec]);

  useFrame((_, delta) => {
    if (!reduced && matRef.current) {
      matRef.current.uniforms.uTime.value += delta;
    }
  });

  return (
    <mesh geometry={geo}>
      <shaderMaterial
        ref={matRef}
        vertexShader={CASCADE_VERT}
        fragmentShader={LAVA_FRAG}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        side={THREE.DoubleSide}
        toneMapped={false}
      />
    </mesh>
  );
}

/** Mossy ancient Aeorian vaulted stone viaduct bridge spanning between island peaks (refs 12, 15, 27). */
function MossyStoneBridge({ spec }: { spec: BridgeSpec }) {
  const stone = useMemo(() => getMossyStonePBR(), []);
  const fx = spec.from[0];
  const fy = spec.from[1];
  const fz = spec.from[2];
  const tx = spec.to[0];
  const ty = spec.to[1];
  const tz = spec.to[2];

  const midX = (fx + tx) * 0.5;
  const midY = Math.max(1.85, (fy + ty) * 0.5);
  const midZ = (fz + tz) * 0.5;
  const dx = tx - fx;
  const dz = tz - fz;
  const len = Math.hypot(dx, dz);
  const angle = Math.atan2(-dz, dx);

  return (
    <group position={[midX, midY, midZ]} rotation={[0, angle, 0]}>
      {/* Main carved stone roadway */}
      <mesh castShadow receiveShadow>
        <boxGeometry args={[len * 0.94, 0.22, 0.46]} />
        <meshStandardMaterial
          map={stone.map}
          normalMap={stone.normalMap}
          roughnessMap={stone.roughnessMap}
          roughness={0.86}
        />
      </mesh>
      {/* Stone battlements / parapets */}
      {[-0.22, 0.22].map((zOff, i) => (
        <mesh key={i} position={[0, 0.16, zOff]} castShadow>
          <boxGeometry args={[len * 0.94, 0.14, 0.06]} />
          <meshStandardMaterial
            map={stone.map}
            normalMap={stone.normalMap}
            roughness={0.86}
          />
        </mesh>
      ))}
      {/* Vaulted stone piers plunging into the canyon */}
      {[-0.32, 0, 0.32].map((xFrac, i) => (
        <mesh key={i} position={[xFrac * len, -midY * 0.52, 0]} castShadow>
          <boxGeometry args={[0.26, midY * 1.05, 0.42]} />
          <meshStandardMaterial
            map={stone.map}
            normalMap={stone.normalMap}
            roughness={0.88}
          />
        </mesh>
      ))}
      {/* Twin warm blooming stone braziers illuminating the bridge crossing */}
      {[-0.24, 0.24].map((xFrac, i) => (
        <group key={i} position={[xFrac * len, 0.32, 0.22]}>
          <mesh>
            <cylinderGeometry args={[0.06, 0.08, 0.18, 6]} />
            <meshStandardMaterial color="#4e504c" roughness={0.8} />
          </mesh>
          <mesh position={[0, 0.14, 0]}>
            <sphereGeometry args={[0.075, 10, 10]} />
            <meshStandardMaterial
              color="#fff4cc"
              emissive="#ffae33"
              emissiveIntensity={3.4}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Weathered Aeorian stone watchtowers, cliff arches & coastal harbor piers (refs 05, 12, 15). */
function AncientAeorianRuin({ spec }: { spec: RuinSpec }) {
  const stone = useMemo(() => getMossyStonePBR(), []);

  if (spec.kind === 'harbor') {
    return (
      <group position={[spec.x, 0.18, spec.z]} rotation={[0, spec.rotY, 0]}>
        {/* Timber & stone harbor jetty extending into the turquoise cove (ref 05) */}
        <mesh position={[0.45, 0.08, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.35, 0.14, 0.48]} />
          <meshStandardMaterial
            map={stone.map}
            normalMap={stone.normalMap}
            color="#8a8478"
            roughness={0.86}
          />
        </mesh>
        {/* Pier pilings */}
        {[0.1, 0.65, 1.05].map((px, i) =>
          [-0.2, 0.2].map((pz, j) => (
            <mesh key={`${i}-${j}`} position={[px, -0.18, pz]}>
              <cylinderGeometry args={[0.045, 0.055, 0.55, 6]} />
              <meshStandardMaterial color="#3c3026" roughness={0.9} />
            </mesh>
          ))
        )}
        {/* Warm dockside lantern beacon */}
        <mesh position={[1.05, 0.38, 0.2]}>
          <cylinderGeometry args={[0.025, 0.035, 0.5, 6]} />
          <meshStandardMaterial color="#463a30" roughness={0.85} />
        </mesh>
        <mesh position={[1.05, 0.64, 0.2]}>
          <sphereGeometry args={[0.075, 10, 10]} />
          <meshStandardMaterial
            color="#fff2c8"
            emissive="#ffae33"
            emissiveIntensity={3.4}
            toneMapped={false}
          />
        </mesh>
      </group>
    );
  }

  if (spec.kind === 'arch') {
    return (
      <group position={[spec.x, spec.y - 0.1, spec.z]} rotation={[0, spec.rotY, 0]}>
        {[-0.32, 0.32].map((xOff, i) => (
          <mesh key={i} position={[xOff, 0.48, 0]} castShadow>
            <boxGeometry args={[0.18, 0.96, 0.22]} />
            <meshStandardMaterial
              map={stone.map}
              normalMap={stone.normalMap}
              roughness={0.86}
            />
          </mesh>
        ))}
        <mesh position={[0, 0.98, 0]} castShadow>
          <boxGeometry args={[0.92, 0.2, 0.28]} />
          <meshStandardMaterial
            map={stone.map}
            normalMap={stone.normalMap}
            roughness={0.85}
          />
        </mesh>
        <mesh position={[0, 1.18, 0]}>
          <octahedronGeometry args={[0.1, 0]} />
          <meshStandardMaterial
            color="#f5e6ff"
            emissive="#9c52ff"
            emissiveIntensity={3.2}
            toneMapped={false}
          />
        </mesh>
      </group>
    );
  }

  // Watchtower lighthouse perched on a high basalt crag (ref 05)
  return (
    <group position={[spec.x, spec.y - 0.18, spec.z]} rotation={[0, spec.rotY, 0]}>
      <mesh position={[0, 0.56, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.24, 0.38, 1.15, 8]} />
        <meshStandardMaterial
          map={stone.map}
          normalMap={stone.normalMap}
          roughnessMap={stone.roughnessMap}
          roughness={0.85}
        />
      </mesh>
      <mesh position={[0, 1.18, 0]} castShadow>
        <cylinderGeometry args={[0.32, 0.26, 0.18, 8]} />
        <meshStandardMaterial
          map={stone.map}
          normalMap={stone.normalMap}
          roughness={0.82}
        />
      </mesh>
      <mesh position={[0, 1.44, 0]}>
        <sphereGeometry args={[0.11, 12, 12]} />
        <meshStandardMaterial
          color="#fff4cc"
          emissive="#ffae33"
          emissiveIntensity={3.8}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

export function ArchipelagoLandmarks({
  waterfalls,
  lavaRivers,
  bridges,
  ruins,
  reduced,
}: {
  waterfalls: WaterfallSpec[];
  lavaRivers: LavaRiverSpec[];
  bridges: BridgeSpec[];
  ruins: RuinSpec[];
  reduced: boolean;
}) {
  return (
    <group>
      {waterfalls.map((wf) => (
        <ParabolicWaterfall key={wf.id} spec={wf} reduced={reduced} />
      ))}
      {lavaRivers.map((lr) => (
        <FlowingLavaRiver key={lr.id} spec={lr} reduced={reduced} />
      ))}
      {bridges.map((br) => (
        <MossyStoneBridge key={br.id} spec={br} />
      ))}
      {ruins.map((rn) => (
        <AncientAeorianRuin key={rn.id} spec={rn} />
      ))}
    </group>
  );
}
