'use client';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { seeded01 } from './sceneTypes';
import { getBasaltPBR, getCloudPuffTexture, getGlowSpriteTexture } from './pbrTextures';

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
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = p * 2.06 + vec2(13.1, 7.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, 0.0, 1.0);

    // Brooding Shattered Teeth twilight sky gradient (refs 01, 25, 33)
    vec3 horizonBase = vec3(0.068, 0.095, 0.155);
    vec3 midSky = vec3(0.055, 0.062, 0.135);
    vec3 zenith = vec3(0.015, 0.02, 0.05);
    vec3 col = mix(horizonBase, midSky, smoothstep(0.0, 0.34, h));
    col = mix(col, zenith, smoothstep(0.26, 0.85, h));

    // Western warm golden-amber sunset breaking through brooding storm clouds (ref 01)
    float westAlign = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(-0.92, 0.0, -0.35))), 0.0);
    float sunsetBand = pow(westAlign, 3.0) * exp(-h * 5.2);
    col += vec3(0.85, 0.42, 0.18) * sunsetBand * 1.05;
    col += vec3(1.15, 0.78, 0.42) * pow(westAlign, 10.0) * exp(-h * 9.0) * 0.85;

    // Eastern Meridian Astrolabe amethyst twilight aura (refs 01, 33)
    float eastAlign = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(0.96, 0.0, 0.12))), 0.0);
    float arcaneGlow = pow(eastAlign, 2.4) * exp(-h * 3.5);
    col += vec3(0.42, 0.2, 0.72) * arcaneGlow * 0.95;

    // Rich 5-octave layered storm cloud canopy with backlit silver/gold/violet rims
    if (d.y > 0.005) {
      vec2 cloudUV = d.xz / (d.y + 0.22) * 1.4;
      float c1 = fbm(cloudUV + vec2(uTime * 0.008, uTime * 0.004));
      float c2 = fbm(cloudUV * 2.2 - vec2(uTime * 0.013, -uTime * 0.006));
      float cloudDensity = c1 * 0.65 + c2 * 0.35;
      float clouds = smoothstep(0.35, 0.76, cloudDensity);
      float rim = smoothstep(0.32, 0.52, cloudDensity) * (1.0 - smoothstep(0.55, 0.78, cloudDensity));

      vec3 darkCloud = vec3(0.032, 0.038, 0.072);
      vec3 litCloud = mix(vec3(0.48, 0.25, 0.2), vec3(0.4, 0.24, 0.62), smoothstep(-0.3, 0.5, d.x));
      vec3 rimCol = mix(vec3(1.0, 0.66, 0.38), vec3(0.75, 0.48, 1.0), smoothstep(-0.2, 0.6, d.x));
      vec3 cloudCol = mix(darkCloud, litCloud, clamp(sunsetBand * 1.4 + arcaneGlow * 1.25, 0.0, 1.0));
      cloudCol += rimCol * rim * (sunsetBand * 0.85 + arcaneGlow * 0.65 + 0.12);

      col = mix(col, cloudCol, clouds * smoothstep(0.01, 0.2, h) * 0.84);

      // Crisp upper nocturnal starfield (ref 33)
      float starNoise = hash(floor(d.xz * 280.0 / (d.y + 0.14)));
      float stars = step(0.9968, starNoise) * smoothstep(0.24, 0.72, h) * (1.0 - clouds * 0.88);
      col += vec3(0.88, 0.92, 1.0) * stars * 0.95;
    }

    // Volcanic ash cloud haze on round 2
    col = mix(col, vec3(0.16, 0.12, 0.14), uAshIntensity * 0.38);

    gl_FragColor = vec4(col, 1.0);
  }
`;

/** Builds a jagged, multi-peak volcanic mountain range silhouette segment for the horizon ring. */
function buildHorizonRangeGeometry(seed: number, width: number, height: number, depth: number): THREE.BufferGeometry {
  const segX = 28;
  const segZ = 10;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const nx = x / (width * 0.5); // -1..1
    const nz = z / (depth * 0.5); // -1..1

    // Smooth falloff to sea level at edges
    const envX = Math.max(0, 1 - nx * nx);
    const envZ = Math.max(0, 1 - nz * nz);
    const env = Math.pow(envX, 1.1) * Math.pow(envZ, 1.35);

    // Jagged multi-peak Shattered Teeth sawtooth ridge profile (refs 01, 25, 33)
    const p1 = Math.abs(Math.sin(nx * 3.4 + seed * 5.1));
    const p2 = Math.abs(Math.cos(nx * 7.8 - nz * 2.1 + seed * 9.3));
    const p3 = Math.abs(Math.sin((nx * 14.0 + nz * 5.0) + seed * 13.7));
    const ridge = Math.pow(1 - p1 * 0.55, 1.8) * 0.65 + (1 - p2) * 0.35 + (1 - p3) * 0.15;

    const y = env * ridge * height - 0.6;
    pos.setY(i, y);

    // Subtle elevation tinting: dark wet basalt base -> emerald-slate mid -> misty twilight crags
    const hNorm = THREE.MathUtils.clamp(y / height, 0, 1);
    colors[i * 3] = THREE.MathUtils.lerp(0.08, 0.24, hNorm);
    colors[i * 3 + 1] = THREE.MathUtils.lerp(0.11, 0.27, hNorm);
    colors[i * 3 + 2] = THREE.MathUtils.lerp(0.16, 0.34, hNorm);
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function HorizonMountainRange({
  position,
  rotationY,
  width,
  height,
  depth,
  seed,
  hasLights,
}: {
  position: [number, number, number];
  rotationY: number;
  width: number;
  height: number;
  depth: number;
  seed: number;
  hasLights: boolean;
}) {
  const geo = useMemo(
    () => buildHorizonRangeGeometry(seed, width, height, depth),
    [seed, width, height, depth]
  );
  const basalt = useMemo(() => getBasaltPBR(), []);
  const cloudPuff = useMemo(() => getCloudPuffTexture(), []);

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh geometry={geo}>
        <meshStandardMaterial
          map={basalt.map}
          normalMap={basalt.normalMap}
          vertexColors
          roughness={0.92}
          metalness={0.05}
        />
      </mesh>
      {/* Cloud bank wrapping the base of the distant mountain massif (ref 33) */}
      <mesh position={[0, 1.4, depth * 0.25]} rotation={[-Math.PI / 2, 0, seed * 4]}>
        <planeGeometry args={[width * 1.15, depth * 1.15]} />
        <meshBasicMaterial
          map={cloudPuff}
          color="#7d96b8"
          transparent
          opacity={0.28}
          depthWrite={false}
        />
      </mesh>
      {/* Distant pinprick harbor / watchtower beacon lights twinkling along coastal cliffs (refs 25, 33) */}
      {hasLights && (
        <>
          {[-0.22, 0.05, 0.26].map((offset, idx) => (
            <mesh key={idx} position={[offset * width, 1.8 + idx * 0.85, depth * 0.12]}>
              <sphereGeometry args={[0.18, 6, 6]} />
              <meshStandardMaterial
                color="#ffebc2"
                emissive={idx === 1 ? '#b26eff' : '#ffaa38'}
                emissiveIntensity={3.0}
                toneMapped={false}
              />
            </mesh>
          ))}
        </>
      )}
    </group>
  );
}

/** Floating Shattered Teeth sky-crags hovering in the misty eastern archipelago (ref 33). */
function FloatingSkyCrag({
  position,
  scale,
  seed,
  reduced,
}: {
  position: [number, number, number];
  scale: number;
  seed: number;
  reduced: boolean;
}) {
  const ref = useRef<THREE.Group>(null);
  const basalt = useMemo(() => getBasaltPBR(), []);
  const baseY = position[1];

  useFrame((state) => {
    if (!reduced && ref.current) {
      ref.current.position.y =
        baseY + Math.sin(state.clock.elapsedTime * 0.42 + seed * 10) * 0.85;
    }
  });

  return (
    <group ref={ref} position={position} scale={scale} rotation={[0, seed * Math.PI * 2, 0]}>
      {/* Mossy flat-ish craggy upper cap */}
      <mesh position={[0, 1.2, 0]} scale={[1.3, 0.85, 1.15]}>
        <dodecahedronGeometry args={[1.9, 1]} />
        <meshStandardMaterial
          map={basalt.map}
          normalMap={basalt.normalMap}
          color="#283d38"
          roughness={0.9}
        />
      </mesh>
      {/* Tapered fractured underside root */}
      <mesh position={[0, -1.6, 0]} rotation={[Math.PI, 0, 0]}>
        <coneGeometry args={[2.1, 4.2, 7]} />
        <meshStandardMaterial
          map={basalt.map}
          normalMap={basalt.normalMap}
          color="#1e2433"
          roughness={0.92}
        />
      </mesh>
      {/* Distant sky-island waterfall plunging into the sea clouds (ref 33) */}
      <mesh position={[0.9, -4.6, 0.4]}>
        <planeGeometry args={[0.55, 10.5]} />
        <meshBasicMaterial
          color="#b2e6f2"
          transparent
          opacity={0.28}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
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
        height: 12.5 + (i % 4) * 2.2,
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
        <group key={idx} scale={0.44}>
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
  const count = 240;

  const { positions, colors } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = center.x + (seeded01(i * 11 + 1) - 0.5) * 72;
      pos[i * 3 + 1] = 0.6 + seeded01(i * 11 + 2) * 18;
      pos[i * 3 + 2] = center.z + (seeded01(i * 11 + 3) - 0.5) * 60;
      const isArcane = seeded01(i * 11 + 4) > 0.5;
      if (isArcane) {
        col[i * 3] = 0.76;
        col[i * 3 + 1] = 0.55;
        col[i * 3 + 2] = 1.0;
      } else {
        col[i * 3] = 1.0;
        col[i * 3 + 1] = 0.65;
        col[i * 3 + 2] = 0.3;
      }
    }
    return { positions: pos, colors: col };
  }, [center]);

  useFrame((_, delta) => {
    if (!pointsRef.current || reduced) return;
    const attr = pointsRef.current.geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const speedY = ashStorm ? 1.2 : 0.44;
    const windX = ashStorm ? -1.45 : 0.38;
    for (let i = 0; i < count; i++) {
      arr[i * 3] += delta * windX;
      arr[i * 3 + 1] += delta * speedY * (0.5 + (i % 5) * 0.15);
      if (arr[i * 3 + 1] > 19) {
        arr[i * 3 + 1] = 0.4;
        arr[i * 3] = center.x + (seeded01(i * 19 + 7) - 0.5) * 72;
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
        size={ashStorm ? 0.58 : 0.36}
        vertexColors
        transparent
        opacity={ashStorm ? 0.88 : 0.65}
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

  // Ring the entire distant archipelago with sculpted volcanic mountain ranges!
  const ranges = useMemo(() => {
    const items: {
      pos: [number, number, number];
      rotY: number;
      w: number;
      h: number;
      d: number;
      seed: number;
      hasLights: boolean;
    }[] = [];
    const count = 12;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + 0.18;
      // Leave a slightly wider sightline directly behind the Meridian Astrolabe east
      const dist = 58 + seeded01(i * 31 + 2) * 22 + (Math.cos(angle) > 0.75 ? 16 : 0);
      const x = center.x + Math.cos(angle) * dist;
      const z = center.z + Math.sin(angle) * dist;
      items.push({
        pos: [x, 0, z],
        rotY: -angle + Math.PI / 2,
        w: 32 + seeded01(i * 19) * 18,
        h: 11 + seeded01(i * 23) * 14,
        d: 14 + seeded01(i * 29) * 8,
        seed: seeded01(i * 41) * 10,
        hasLights: i % 2 === 0,
      });
    }
    return items;
  }, [center]);

  // Hovering Shattered Teeth floating sky-islands (ref 33)
  const floatingCrags = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const angle = -0.85 + (i / 6) * 1.7;
      const dist = 46 + (i % 3) * 14;
      return {
        pos: [
          center.x + Math.cos(angle) * dist,
          10.5 + (i % 4) * 3.5,
          center.z + Math.sin(angle) * dist,
        ] as [number, number, number],
        scale: 0.75 + (i % 3) * 0.42,
        seed: seeded01(i * 53 + 9),
      };
    });
  }, [center]);

  return (
    <>
      <mesh position={[center.x, 0, center.z]} scale={210}>
        <sphereGeometry args={[1, 36, 24]} />
        <shaderMaterial
          ref={skyMat}
          vertexShader={SKY_VERT}
          fragmentShader={SKY_FRAG}
          uniforms={uniforms}
          side={THREE.BackSide}
          depthWrite={false}
          fog={false}
        />
      </mesh>

      {/* Towering sculpted Shattered Teeth mountain ranges ringing the archipelago */}
      <group>
        {ranges.map((rg, i) => (
          <HorizonMountainRange
            key={i}
            position={rg.pos}
            rotationY={rg.rotY}
            width={rg.w}
            height={rg.h}
            depth={rg.d}
            seed={rg.seed}
            hasLights={rg.hasLights}
          />
        ))}
      </group>

      {/* Floating Shattered Teeth sky-crags with cascading mist waterfalls */}
      <group>
        {floatingCrags.map((fc, i) => (
          <FloatingSkyCrag
            key={i}
            position={fc.pos}
            scale={fc.scale}
            seed={fc.seed}
            reduced={reduced}
          />
        ))}
      </group>

      <CirclingDrakes center={center} reduced={reduced} />
      <AmbientEmbers center={center} ashStorm={ashStorm} reduced={reduced} />
    </>
  );
}
