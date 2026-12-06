'use client';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { seeded01 } from './sceneTypes';
import { getGlowSpriteTexture } from './proceduralTextures';

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uAshIntensity;
  varying vec3 vDir;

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
      p = p * 2.04 + vec2(13.1, 7.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, 0.0, 1.0);

    // Base twilight storm dome gradient
    vec3 horizonBase = vec3(0.075, 0.105, 0.165);
    vec3 midSky = vec3(0.065, 0.072, 0.145);
    vec3 zenith = vec3(0.02, 0.025, 0.06);
    vec3 col = mix(horizonBase, midSky, smoothstep(0.0, 0.35, h));
    col = mix(col, zenith, smoothstep(0.28, 0.85, h));

    // Western warm sunset break through storm clouds (inspired by Shattered Teeth refs)
    float westAlign = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(-0.92, 0.0, -0.35))), 0.0);
    float sunsetBand = pow(westAlign, 3.2) * exp(-h * 5.8);
    col += vec3(0.75, 0.38, 0.19) * sunsetBand * 0.95;
    col += vec3(0.95, 0.68, 0.38) * pow(westAlign, 9.0) * exp(-h * 9.5) * 0.75;

    // Eastern Meridian Astrolabe arcane twilight aura
    float eastAlign = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(0.96, 0.0, 0.12))), 0.0);
    float arcaneGlow = pow(eastAlign, 2.6) * exp(-h * 3.8);
    col += vec3(0.36, 0.18, 0.62) * arcaneGlow * 0.88;

    // Dramatic drifting storm cloud layers
    if (d.y > 0.01) {
      vec2 cloudUV = d.xz / (d.y + 0.24) * 1.45;
      float c1 = fbm(cloudUV + vec2(uTime * 0.008, uTime * 0.004));
      float c2 = fbm(cloudUV * 2.1 - vec2(uTime * 0.012, -uTime * 0.006));
      float clouds = smoothstep(0.36, 0.78, c1 * 0.65 + c2 * 0.35);
      vec3 darkCloud = vec3(0.04, 0.045, 0.085);
      vec3 litCloud = mix(vec3(0.38, 0.22, 0.22), vec3(0.34, 0.21, 0.52), smoothstep(-0.3, 0.5, d.x));
      vec3 cloudCol = mix(darkCloud, litCloud, clamp(sunsetBand * 1.3 + arcaneGlow * 1.15, 0.0, 1.0));
      col = mix(col, cloudCol, clouds * smoothstep(0.02, 0.22, h) * 0.76);

      // High altitude twilight starfield poking through clear zenith gaps
      float starNoise = hash(floor(d.xz * 260.0 / (d.y + 0.15)));
      float stars = step(0.9965, starNoise) * smoothstep(0.25, 0.72, h) * (1.0 - clouds * 0.85);
      col += vec3(0.85, 0.88, 1.0) * stars * 0.85;
    }

    // Volcanic ash cloud haze on round 2
    col = mix(col, vec3(0.16, 0.12, 0.14), uAshIntensity * 0.35);

    gl_FragColor = vec4(col, 1.0);
  }
`;

function DistantSpire({
  position,
  scale,
  seed,
  floating,
}: {
  position: [number, number, number];
  scale: [number, number, number];
  seed: number;
  floating?: boolean;
}) {
  const ref = useRef<THREE.Group>(null);
  const baseY = position[1];

  useFrame((state) => {
    if (floating && ref.current) {
      ref.current.position.y =
        baseY + Math.sin(state.clock.elapsedTime * 0.45 + seed * 10) * 0.75;
    }
  });

  return (
    <group ref={ref} position={position} rotation={[0, seed * Math.PI * 2, 0]}>
      <mesh scale={scale}>
        <coneGeometry args={[3.4, 14, 6]} />
        <meshStandardMaterial color="#121824" roughness={0.95} metalness={0.08} />
      </mesh>
      <mesh position={[scale[0] * 1.3, -scale[1] * 0.22, scale[2] * 0.6]} scale={[scale[0] * 0.65, scale[1] * 0.62, scale[2] * 0.65]}>
        <coneGeometry args={[2.8, 11, 5]} />
        <meshStandardMaterial color="#171f2c" roughness={0.95} />
      </mesh>
      {floating && (
        <mesh position={[0, -scale[1] * 0.55, 0]} rotation={[Math.PI, 0, 0]} scale={[scale[0] * 0.72, scale[1] * 0.42, scale[2] * 0.72]}>
          <coneGeometry args={[3.2, 9, 6]} />
          <meshStandardMaterial color="#1a1f2e" roughness={0.9} />
        </mesh>
      )}
    </group>
  );
}

function CirclingDrakes({
  center,
  reduced,
}: {
  center: THREE.Vector3;
  reduced: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const drakes = useMemo(
    () =>
      Array.from({ length: 6 }, (_, i) => ({
        radius: 18 + (i % 3) * 8,
        height: 11.5 + (i % 4) * 2.2,
        speed: 0.14 + (i % 3) * 0.04,
        phase: (i / 6) * Math.PI * 2,
      })),
    []
  );

  useFrame((state) => {
    if (!groupRef.current || reduced) return;
    const t = state.clock.elapsedTime;
    groupRef.current.children.forEach((child, idx) => {
      const d = drakes[idx];
      if (!d) return;
      const angle = t * d.speed + d.phase;
      child.position.set(
        center.x + Math.cos(angle) * d.radius,
        d.height + Math.sin(t * 1.1 + d.phase) * 0.6,
        center.z + Math.sin(angle) * d.radius
      );
      child.rotation.y = -angle;
      const flap = Math.sin(t * 6.2 + d.phase * 4) * 0.42;
      const leftWing = child.children[1];
      const rightWing = child.children[2];
      if (leftWing) leftWing.rotation.z = flap;
      if (rightWing) rightWing.rotation.z = -flap;
    });
  });

  return (
    <group ref={groupRef}>
      {drakes.map((_, idx) => (
        <group key={idx} scale={0.42}>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.22, 1.4, 4]} />
            <meshStandardMaterial color="#1e1b26" roughness={0.85} />
          </mesh>
          <mesh position={[-0.7, 0.05, 0]}>
            <boxGeometry args={[1.3, 0.05, 0.55]} />
            <meshStandardMaterial color="#252132" roughness={0.85} />
          </mesh>
          <mesh position={[0.7, 0.05, 0]}>
            <boxGeometry args={[1.3, 0.05, 0.55]} />
            <meshStandardMaterial color="#252132" roughness={0.85} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function AmbientEmbers({
  center,
  ashStorm,
  reduced,
}: {
  center: THREE.Vector3;
  ashStorm: boolean;
  reduced: boolean;
}) {
  const pointsRef = useRef<THREE.Points>(null);
  const count = 220;

  const { positions, colors } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = center.x + (seeded01(i * 11 + 1) - 0.5) * 68;
      pos[i * 3 + 1] = 0.6 + seeded01(i * 11 + 2) * 16;
      pos[i * 3 + 2] = center.z + (seeded01(i * 11 + 3) - 0.5) * 56;
      const isArcane = seeded01(i * 11 + 4) > 0.52;
      if (isArcane) {
        col[i * 3] = 0.72;
        col[i * 3 + 1] = 0.52;
        col[i * 3 + 2] = 1.0;
      } else {
        col[i * 3] = 1.0;
        col[i * 3 + 1] = 0.62;
        col[i * 3 + 2] = 0.28;
      }
    }
    return { positions: pos, colors: col };
  }, [center]);

  useFrame((_, delta) => {
    if (!pointsRef.current || reduced) return;
    const attr = pointsRef.current.geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const speedY = ashStorm ? 1.15 : 0.42;
    const windX = ashStorm ? -1.4 : 0.35;
    for (let i = 0; i < count; i++) {
      arr[i * 3] += delta * windX;
      arr[i * 3 + 1] += delta * speedY * (0.5 + (i % 5) * 0.15);
      if (arr[i * 3 + 1] > 17) {
        arr[i * 3 + 1] = 0.4;
        arr[i * 3] = center.x + (seeded01(i * 19 + 7) - 0.5) * 68;
      }
    }
    attr.needsUpdate = true;
  });

  const glowSprite = useMemo(() => getGlowSpriteTexture(), []);

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-color" args={[colors, 3]} />
      </bufferGeometry>
      <pointsMaterial
        map={glowSprite}
        size={ashStorm ? 0.55 : 0.36}
        vertexColors
        transparent
        opacity={ashStorm ? 0.88 : 0.68}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}

export function SkyAndAtmosphere({
  center,
  round,
  reduced,
}: {
  center: THREE.Vector3;
  round: number;
  reduced: boolean;
}) {
  const skyMat = useRef<THREE.ShaderMaterial>(null);
  const ashStorm = round === 2;

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uAshIntensity: { value: 0 },
    }),
    []
  );

  useFrame((_, delta) => {
    if (!skyMat.current) return;
    if (!reduced) {
      skyMat.current.uniforms.uTime.value += delta;
    }
    skyMat.current.uniforms.uAshIntensity.value = THREE.MathUtils.lerp(
      skyMat.current.uniforms.uAshIntensity.value,
      ashStorm ? 1 : 0,
      Math.min(1, delta * 2)
    );
  });

  const horizonSpires = useMemo(() => {
    const items: { pos: [number, number, number]; scale: [number, number, number]; seed: number; floating: boolean }[] = [];
    for (let i = 0; i < 24; i++) {
      const angle = (i / 24) * Math.PI * 2;
      const dist = 54 + seeded01(i * 31 + 2) * 32;
      const x = center.x + Math.cos(angle) * dist;
      const z = center.z + Math.sin(angle) * dist;
      const floating = i % 4 === 0 && Math.cos(angle) > 0.1;
      const y = floating ? 9 + seeded01(i * 17) * 9 : 2.5;
      const s = 0.75 + seeded01(i * 23) * 1.4;
      items.push({
        pos: [x, y, z],
        scale: [s, s * (0.85 + seeded01(i * 29) * 0.9), s * 0.9],
        seed: seeded01(i * 41),
        floating,
      });
    }
    return items;
  }, [center]);

  return (
    <>
      <mesh position={[center.x, 0, center.z]} scale={190}>
        <sphereGeometry args={[1, 32, 24]} />
        <shaderMaterial
          ref={skyMat}
          vertexShader={SKY_VERT}
          fragmentShader={SKY_FRAG}
          uniforms={uniforms}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>

      {/* Distant Shattered Teeth jagged sea-stack horizon & floating Aeorian monoliths */}
      <group>
        {horizonSpires.map((sp, i) => (
          <DistantSpire
            key={i}
            position={sp.pos}
            scale={sp.scale}
            seed={sp.seed}
            floating={sp.floating}
          />
        ))}
      </group>

      <CirclingDrakes center={center} reduced={reduced} />
      <AmbientEmbers center={center} ashStorm={ashStorm} reduced={reduced} />
    </>
  );
}
