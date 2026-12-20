'use client';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { seeded01 } from './sceneTypes';
import { getGlowSpriteTexture } from './pbrTextures';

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
    vec3 dirXZ = normalize(vec3(d.x, 0.0, d.z) + vec3(1e-5, 0.0, 0.0));

    // Exact directional twilight horizon matching OceanShader.tsx so sea melts into sky with zero seam
    vec3 horizonBase = vec3(0.028, 0.058, 0.095);
    vec3 midSky = vec3(0.036, 0.044, 0.096);
    vec3 zenith = vec3(0.012, 0.016, 0.038);
    vec3 col = mix(horizonBase, midSky, smoothstep(0.0, 0.34, h));
    col = mix(col, zenith, smoothstep(0.26, 0.85, h));

    // Western warm golden-amber sunset break (matches OceanShader exactly at h = 0)
    float westAlign = max(dot(dirXZ, normalize(vec3(-0.92, 0.0, -0.35))), 0.0);
    float sunsetBand = pow(westAlign, 3.0) * exp(-h * 4.8);
    col += vec3(0.75, 0.36, 0.16) * sunsetBand * 0.82;
    col += vec3(1.05, 0.72, 0.38) * pow(westAlign, 10.0) * exp(-h * 8.5) * 0.56;

    // Eastern Meridian Astrolabe amethyst twilight glow (matches OceanShader exactly at h = 0)
    float eastAlign = max(dot(dirXZ, normalize(vec3(0.96, 0.0, 0.12))), 0.0);
    float arcaneGlow = pow(eastAlign, 2.4) * exp(-h * 3.4);
    col += vec3(0.36, 0.16, 0.62) * arcaneGlow * 0.82;

    // Silky sea-mist atmospheric veil hugging the exact horizon line (d.y around 0)
    float mistSeam = exp(-abs(d.y) * 14.0);
    col += vec3(0.018, 0.032, 0.048) * mistSeam;

    // Layered brooding storm clouds rising above the misty horizon
    if (d.y > 0.01) {
      vec2 cloudUV = d.xz / (d.y + 0.24) * 1.4;
      float c1 = fbm(cloudUV + vec2(uTime * 0.008, uTime * 0.004));
      float c2 = fbm(cloudUV * 2.2 - vec2(uTime * 0.013, -uTime * 0.006));
      float cloudDensity = c1 * 0.65 + c2 * 0.35;
      float clouds = smoothstep(0.36, 0.76, cloudDensity);
      float rim = smoothstep(0.32, 0.52, cloudDensity) * (1.0 - smoothstep(0.55, 0.78, cloudDensity));

      vec3 darkCloud = vec3(0.022, 0.028, 0.056);
      vec3 litCloud = mix(vec3(0.38, 0.2, 0.16), vec3(0.32, 0.2, 0.52), smoothstep(-0.3, 0.5, d.x));
      vec3 rimCol = mix(vec3(0.92, 0.58, 0.32), vec3(0.68, 0.44, 0.92), smoothstep(-0.2, 0.6, d.x));
      vec3 cloudCol = mix(darkCloud, litCloud, clamp(sunsetBand * 1.3 + arcaneGlow * 1.2, 0.0, 1.0));
      cloudCol += rimCol * rim * (sunsetBand * 0.75 + arcaneGlow * 0.58 + 0.1);

      col = mix(col, cloudCol, clouds * smoothstep(0.025, 0.22, h) * 0.82);

      // Subtle nocturnal starfield above the cloud deck
      float starNoise = hash(floor(d.xz * 280.0 / (d.y + 0.14)));
      float stars = step(0.9968, starNoise) * smoothstep(0.24, 0.72, h) * (1.0 - clouds * 0.88);
      col += vec3(0.88, 0.92, 1.0) * stars * 0.85;
    }

    // Volcanic ash cloud tint on round 2 (matched with OceanShader)
    col = mix(col, vec3(0.12, 0.09, 0.11), uAshIntensity * 0.32);

    gl_FragColor = vec4(col, 1.0);
  }
`;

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
  const count = 210;

  const { positions, colors } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = center.x + (seeded01(i * 11 + 1) - 0.5) * 240;
      pos[i * 3 + 1] = 1.6 + seeded01(i * 11 + 2) * 22;
      pos[i * 3 + 2] = center.z + (seeded01(i * 11 + 3) - 0.5) * 165;
      const isArcane = seeded01(i * 11 + 4) > 0.5;
      if (isArcane) {
        col[i * 3] = 0.72;
        col[i * 3 + 1] = 0.52;
        col[i * 3 + 2] = 0.98;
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
    const speedY = ashStorm ? 1.2 : 0.42;
    const windX = ashStorm ? -1.4 : 0.35;
    for (let i = 0; i < count; i++) {
      arr[i * 3] += delta * windX;
      arr[i * 3 + 1] += delta * speedY * (0.5 + (i % 5) * 0.15);
      if (arr[i * 3 + 1] > 24) {
        arr[i * 3 + 1] = 1.4;
        arr[i * 3] = center.x + (seeded01(i * 19 + 7) - 0.5) * 240;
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
        size={ashStorm ? 0.48 : 0.3}
        vertexColors
        transparent
        opacity={ashStorm ? 0.72 : 0.44}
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

  return (
    <>
      {/* Enlarged 1050-radius twilight sky dome enclosing the entire 1900x1900 seamless sea */}
      <mesh position={[center.x, 0, center.z]} scale={1050}>
        <sphereGeometry args={[1, 40, 28]} />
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
      <AmbientEmbers center={center} ashStorm={ashStorm} reduced={reduced} />
    </>
  );
}
