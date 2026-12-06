'use client';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GameState } from '@/game/types';
import { world } from '@/game/hex';
import { seeded01 } from './sceneTypes';
import { getCloudPuffTexture } from './pbrTextures';

const MIST_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const MIST_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uCameraPos;
  uniform vec3 uAstrolabePos;
  uniform float uOpacity;
  uniform float uSpeed;
  uniform float uScale;
  uniform float uCorridorOpen;

  varying vec3 vWorldPos;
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

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.05 + vec2(17.3, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 xz = vWorldPos.xz;
    vec2 driftA = vec2(uTime * 0.24 * uSpeed, uTime * 0.09 * uSpeed);
    vec2 driftB = vec2(-uTime * 0.14 * uSpeed, uTime * 0.18 * uSpeed);

    float n1 = fbm(xz * uScale + driftA);
    float n2 = fbm(xz * (uScale * 1.9) + driftB);
    float density = smoothstep(0.36, 0.78, n1 * 0.62 + n2 * 0.38);

    // Radial edge fade so mist sheet never shows geometric borders
    float edgeDist = length(vUv * 2.0 - 1.0);
    float edgeFade = 1.0 - smoothstep(0.55, 1.0, edgeDist);

    // Keep mist gentle near camera & directly under focused ships for crisp gameplay readability
    float camDist = length(uCameraPos - vWorldPos);
    float nearFade = smoothstep(9.0, 24.0, camDist);

    // Tint mist: cool twilight sea-blue in west, subtle warm sunset rim, violet-gold near Astrolabe
    float astroDist = length(xz - uAstrolabePos.xz);
    float astroGlow = 1.0 - smoothstep(4.0, 32.0, astroDist);
    vec3 coolMist = vec3(0.28, 0.38, 0.5);
    vec3 astroTint = mix(vec3(0.56, 0.36, 0.86), vec3(0.86, 0.68, 0.38), uCorridorOpen * 0.5);
    vec3 col = mix(coolMist, astroTint, astroGlow * 0.72);

    float alpha = density * edgeFade * (0.35 + nearFade * 0.65) * uOpacity;
    if (alpha < 0.005) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

/** Rising volcanic smoke & caldera steam plumes drifting upward from magma vents. */
function VolcanicSteamPlumes({
  vents,
  reduced,
}: {
  vents: { x: number; y: number; z: number; seed: number }[];
  reduced: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const cloudPuff = useMemo(() => getCloudPuffTexture(), []);

  const puffs = useMemo(() => {
    const out: {
      vx: number;
      vy: number;
      vz: number;
      phase: number;
      driftX: number;
      driftZ: number;
      maxH: number;
    }[] = [];
    vents.forEach((v, vi) => {
      for (let i = 0; i < 4; i++) {
        out.push({
          vx: v.x,
          vy: v.y,
          vz: v.z,
          phase: (i / 4 + seeded01(v.seed + i * 11) * 0.2) % 1,
          driftX: 0.45 + seeded01(vi * 17 + i) * 0.5,
          driftZ: (seeded01(vi * 23 + i) - 0.5) * 0.4,
          maxH: 3.4 + seeded01(vi * 31 + i) * 1.4,
        });
      }
    });
    return out;
  }, [vents]);

  useFrame((state) => {
    if (!groupRef.current) return;
    const t = reduced ? 0.35 : state.clock.elapsedTime * 0.16;
    const cam = state.camera;
    groupRef.current.children.forEach((child, idx) => {
      const p = puffs[idx];
      if (!p) return;
      const life = (t + p.phase) % 1;
      child.position.set(
        p.vx + life * p.driftX,
        p.vy + life * p.maxH,
        p.vz + life * p.driftZ
      );
      child.quaternion.copy(cam.quaternion);
      const sc = 0.65 + life * 2.1;
      child.scale.setScalar(sc);
      const mesh = child as THREE.Mesh;
      const mat = mesh.material as THREE.MeshBasicMaterial;
      // Soft fade in and fade out
      const alpha = Math.sin(life * Math.PI) * 0.24;
      mat.opacity = alpha;
    });
  });

  return (
    <group ref={groupRef}>
      {puffs.map((_, idx) => (
        <mesh key={idx}>
          <planeGeometry args={[1.25, 1.25]} />
          <meshBasicMaterial
            map={cloudPuff}
            color="#96a4b8"
            transparent
            opacity={0.18}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
}

/** Periodic dramatic twilight storm lightning flickering high in the clouds. */
function StormLightning({
  center,
  reduced,
}: {
  center: THREE.Vector3;
  reduced: boolean;
}) {
  const lightRef = useRef<THREE.DirectionalLight>(null);

  useFrame((state) => {
    if (!lightRef.current) return;
    if (reduced) {
      lightRef.current.intensity = 0;
      return;
    }
    const t = state.clock.elapsedTime;
    // Occasional eerie storm-cloud flash every ~11 seconds (double flicker)
    const cycle = t % 11.4;
    let flash = 0;
    if (cycle > 9.6 && cycle < 9.74) flash = 2.6;
    else if (cycle > 9.84 && cycle < 9.96) flash = 1.8;
    else if (cycle > 9.96 && cycle < 10.3) flash = Math.max(0, 1.8 * (1 - (cycle - 9.96) / 0.34));
    lightRef.current.intensity = flash;
  });

  return (
    <directionalLight
      ref={lightRef}
      position={[center.x + 12, 42, center.z - 28]}
      color="#cbb8ff"
      intensity={0}
    />
  );
}

/** Volumetric additive light shafts radiating subtly from the Meridian Astrolabe. */
function AstrolabeLightShafts({
  astrolabePos,
  corridorOpen,
  reduced,
}: {
  astrolabePos: THREE.Vector3;
  corridorOpen: boolean;
  reduced: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);

  useFrame((state) => {
    if (!groupRef.current || reduced) return;
    groupRef.current.rotation.y = Math.sin(state.clock.elapsedTime * 0.14) * 0.16;
  });

  const shaftColor = corridorOpen ? '#ffd87a' : '#b77dff';

  return (
    <group ref={groupRef} position={[astrolabePos.x, 10.5, astrolabePos.z]}>
      {[
        { rot: [0.22, 0.2, 0.88] as [number, number, number], len: 34, w: 6.5 },
        { rot: [-0.18, -0.3, 1.05] as [number, number, number], len: 38, w: 5.5 },
        { rot: [0.06, 0.55, 0.72] as [number, number, number], len: 28, w: 7.5 },
      ].map((s, idx) => (
        <mesh key={idx} rotation={s.rot} position={[-s.len * 0.36, -s.len * 0.14, (idx - 1) * 3.5]}>
          <coneGeometry args={[s.w, s.len, 12, 1, true]} />
          <meshBasicMaterial
            color={shaftColor}
            transparent
            opacity={corridorOpen ? 0.055 : 0.04}
            side={THREE.DoubleSide}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      ))}
    </group>
  );
}

export function VolumetricFog({
  s,
  center,
  astrolabePos,
  corridorOpen,
  reduced,
}: {
  s: GameState;
  center: THREE.Vector3;
  astrolabePos: THREE.Vector3;
  corridorOpen: boolean;
  reduced: boolean;
}) {
  const matLow = useRef<THREE.ShaderMaterial>(null);
  const matHigh = useRef<THREE.ShaderMaterial>(null);

  const lowUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uCameraPos: { value: new THREE.Vector3() },
      uAstrolabePos: { value: astrolabePos.clone() },
      uOpacity: { value: 0.36 },
      uSpeed: { value: 1.0 },
      uScale: { value: 0.075 },
      uCorridorOpen: { value: 0 },
    }),
    [astrolabePos]
  );

  const highUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uCameraPos: { value: new THREE.Vector3() },
      uAstrolabePos: { value: astrolabePos.clone() },
      uOpacity: { value: 0.22 },
      uSpeed: { value: 0.65 },
      uScale: { value: 0.048 },
      uCorridorOpen: { value: 0 },
    }),
    [astrolabePos]
  );

  // Pick volcanic islands that emit rising caldera steam plumes
  const magmaVents = useMemo(() => {
    return s.terrain
      .filter((t) => t.terrain === 'volcanic_island')
      .map((t, idx) => {
        const p = world(t.hex);
        const seed = (t.hex.q * 73856093) ^ (t.hex.r * 19349663) ^ (idx * 83492791);
        return { x: p.x, y: 1.65, z: p.z, seed };
      })
      .filter((_, idx) => idx % 2 === 0);
  }, [s.terrain]);

  useFrame((state, delta) => {
    const mats = [matLow.current, matHigh.current];
    for (const m of mats) {
      if (!m) continue;
      if (!reduced) m.uniforms.uTime.value += delta;
      m.uniforms.uCameraPos.value.copy(state.camera.position);
      m.uniforms.uAstrolabePos.value.copy(astrolabePos);
      m.uniforms.uCorridorOpen.value = THREE.MathUtils.lerp(
        m.uniforms.uCorridorOpen.value,
        corridorOpen ? 1 : 0,
        Math.min(1, delta * 3)
      );
    }
  });

  return (
    <group>
      {/* Low rolling sea-mist layer hugging the straits & rocky island bases */}
      <mesh position={[center.x + 2, 0.68, center.z]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[145, 130]} />
        <shaderMaterial
          ref={matLow}
          vertexShader={MIST_VERT}
          fragmentShader={MIST_FRAG}
          uniforms={lowUniforms}
          transparent
          depthWrite={false}
        />
      </mesh>

      {/* Mid-altitude misty cloud veil drifting around the mountain peaks */}
      <mesh position={[center.x + 4, 2.55, center.z]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[165, 145]} />
        <shaderMaterial
          ref={matHigh}
          vertexShader={MIST_VERT}
          fragmentShader={MIST_FRAG}
          uniforms={highUniforms}
          transparent
          depthWrite={false}
        />
      </mesh>

      <VolcanicSteamPlumes vents={magmaVents} reduced={reduced} />
      <AstrolabeLightShafts
        astrolabePos={astrolabePos}
        corridorOpen={corridorOpen}
        reduced={reduced}
      />
      <StormLightning center={center} reduced={reduced} />
    </group>
  );
}
