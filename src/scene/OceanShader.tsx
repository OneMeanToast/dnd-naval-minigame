'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GameState } from '@/game/types';
import { world } from '@/game/hex';

const MAX_SHOALS = 24;

const VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vWaveHeight;

  float waveHeight(vec2 p, float t) {
    float w1 = sin(p.x * 0.24 + p.y * 0.16 + t * 1.15) * 0.12;
    float w2 = cos(p.x * 0.15 - p.y * 0.28 + t * 0.88) * 0.09;
    float w3 = sin((p.x - p.y) * 0.42 + t * 1.65) * 0.045;
    return w1 + w2 + w3;
  }

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    float h = waveHeight(worldPos.xz, uTime);
    worldPos.y += h;

    float eps = 0.4;
    float hx = waveHeight(worldPos.xz + vec2(eps, 0.0), uTime);
    float hz = waveHeight(worldPos.xz + vec2(0.0, eps), uTime);
    vec3 tangentX = normalize(vec3(eps, hx - h, 0.0));
    vec3 tangentZ = normalize(vec3(0.0, hz - h, eps));
    vNormal = normalize(cross(tangentZ, tangentX));

    vWorldPos = worldPos.xyz;
    vWaveHeight = h;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uCameraPos;
  uniform vec3 uAstrolabePos;
  uniform vec4 uShoals[${MAX_SHOALS}];
  uniform int uShoalCount;
  uniform float uGridStrength;
  uniform float uMapMinX;
  uniform float uMapMaxX;
  uniform float uMapMinZ;
  uniform float uMapMaxZ;
  uniform float uCorridorOpen;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vWaveHeight;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float hexEdgeMask(vec2 p) {
    float q = p.x / 1.7320508 - p.y / 3.0;
    float r = p.y * 2.0 / 3.0;
    float s = -q - r;
    float rq = floor(q + 0.5);
    float rr = floor(r + 0.5);
    float rs = floor(s + 0.5);
    float dq = abs(rq - q);
    float dr = abs(rr - r);
    float ds = abs(rs - s);
    if (dq > dr && dq > ds) rq = -rr - rs;
    else if (dr > ds) rr = -rq - rs;

    vec2 center = vec2(1.7320508 * (rq + rr * 0.5), 1.5 * rr);
    vec2 rel = abs(p - center);
    float d = max(rel.x, rel.x * 0.5 + rel.y * 0.8660254);
    return smoothstep(0.835, 0.864, d);
  }

  void main() {
    vec2 xz = vWorldPos.xz;

    // Multi-scale crisp wave ripples for sparkling storm sea
    float n1 = noise(xz * 1.15 + vec2(uTime * 0.28, -uTime * 0.19));
    float n2 = noise(xz * 2.95 - vec2(uTime * 0.42, uTime * 0.31));
    float n3 = noise(xz * 6.4 + vec2(-uTime * 0.52, uTime * 0.44));
    vec3 ripple = vec3(
      (n1 - 0.5) * 0.26 + (n2 - 0.5) * 0.18 + (n3 - 0.5) * 0.09,
      1.0,
      (n2 - 0.5) * 0.26 - (n1 - 0.5) * 0.15
    );
    vec3 N = normalize(vNormal + ripple * 0.42);
    vec3 V = normalize(uCameraPos - vWorldPos);

    // Distance to Shattered Teeth island shoals -> organic turquoise lagoon glow & lacy foam
    float shoalFactor = 0.0;
    float foamRing = 0.0;
    float warp = (n1 - 0.5) * 0.42 + (n2 - 0.5) * 0.22;
    for (int i = 0; i < ${MAX_SHOALS}; i++) {
      if (i >= uShoalCount) break;
      vec4 sh = uShoals[i];
      float dist = length(xz - sh.xy) + warp;
      float rad = sh.z;
      float s = 1.0 - smoothstep(rad * 0.5, rad * 2.35, dist);
      shoalFactor = max(shoalFactor, s);
      float surfWave = sin(dist * 6.2 - uTime * 2.4 + n2 * 4.0) * 0.5 + 0.5;
      float edgeBand = (1.0 - smoothstep(rad * 0.62, rad * 1.24, dist)) * smoothstep(rad * 0.32, rad * 0.65, dist);
      foamRing = max(foamRing, edgeBand * smoothstep(0.45, 0.85, surfWave) * smoothstep(0.25, 0.72, n3));
    }

    // Rich Shattered Teeth ocean palette (refs 01, 15, 25)
    vec3 abyssColor = vec3(0.032, 0.088, 0.135);
    vec3 deepSeaColor = vec3(0.068, 0.205, 0.258);
    vec3 turquoiseShoal = vec3(0.11, 0.52, 0.53);
    vec3 baseWater = mix(abyssColor, deepSeaColor, clamp(vWaveHeight * 2.5 + 0.58, 0.0, 1.0));
    baseWater = mix(baseWater, turquoiseShoal, shoalFactor * 0.76);

    // Fresnel twilight sky reflection
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
    vec3 skyReflect = mix(vec3(0.11, 0.16, 0.27), vec3(0.32, 0.24, 0.44), fresnel);

    // Warm western amber sunset specular shimmer
    vec3 westLightDir = normalize(vec3(-0.78, 0.26, -0.28));
    vec3 Hwest = normalize(westLightDir + V);
    float specWest = pow(max(dot(N, Hwest), 0.0), 68.0);
    vec3 sunsetGlint = vec3(1.0, 0.68, 0.4) * specWest * 0.95;

    // Eastern Meridian Astrolabe amethyst/gold reflection
    vec3 toAstro = uAstrolabePos - vWorldPos;
    float astroDist = length(toAstro);
    vec3 astroDir = normalize(toAstro + vec3(0.0, 6.0, 0.0));
    vec3 Hastro = normalize(astroDir + V);
    float specAstro = pow(max(dot(N, Hastro), 0.0), 36.0);
    float astroAtten = 1.0 / (1.0 + astroDist * astroDist * 0.0018);
    vec3 astroColor = mix(vec3(0.68, 0.38, 1.0), vec3(0.98, 0.8, 0.44), uCorridorOpen * 0.48);
    vec3 astroGlint = astroColor * (specAstro * 1.25 + astroAtten * 0.65);

    // Crisp whitecap foam on high swells & lacy coastal surf
    float crestMask = smoothstep(0.14, 0.25, vWaveHeight + n2 * 0.1) * smoothstep(0.35, 0.75, n3);
    float foam = clamp(foamRing * 0.78 + crestMask * 0.32, 0.0, 0.88);
    vec3 foamColor = vec3(0.8, 0.91, 0.95);

    vec3 col = mix(baseWater, skyReflect, fresnel * 0.58);
    col += sunsetGlint + astroGlint;
    col = mix(col, foamColor, foam);

    // Whisper-subtle nautical chart hex lines inside playable map bounds
    float inBounds =
      step(uMapMinX, xz.x) * step(xz.x, uMapMaxX) *
      step(uMapMinZ, xz.y) * step(xz.y, uMapMaxZ);
    float hexLine = hexEdgeMask(xz) * inBounds;
    vec3 chartTint = mix(vec3(0.42, 0.68, 0.74), vec3(0.88, 0.75, 0.48), 0.38);
    col = mix(col, chartTint, hexLine * uGridStrength);

    // Atmospheric distance mist blending seamlessly into twilight horizon
    float viewDist = length(uCameraPos - vWorldPos);
    float fogFactor = smoothstep(46.0, 155.0, viewDist);
    vec3 horizonFog = mix(vec3(0.06, 0.09, 0.15), vec3(0.14, 0.11, 0.22), clamp((xz.x - uMapMinX) / 55.0, 0.0, 1.0));
    col = mix(col, horizonFog, fogFactor);

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function OceanShader({
  s,
  center,
  astrolabePos,
  tactical,
  reduced,
}: {
  s: GameState;
  center: THREE.Vector3;
  astrolabePos: THREE.Vector3;
  tactical: boolean;
  reduced: boolean;
}) {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const { shoals, shoalCount, bounds } = useMemo(() => {
    const arr: THREE.Vector4[] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (const tile of s.terrain) {
      const p = world(tile.hex);
      minX = Math.min(minX, p.x - 1.1);
      maxX = Math.max(maxX, p.x + 1.1);
      minZ = Math.min(minZ, p.z - 1.1);
      maxZ = Math.max(maxZ, p.z + 1.1);

      if (
        (tile.terrain === 'volcanic_island' ||
          tile.terrain === 'reef' ||
          tile.terrain === 'coastal_battery') &&
        arr.length < MAX_SHOALS
      ) {
        const radius = tile.terrain === 'reef' ? 1.15 : 1.5;
        arr.push(new THREE.Vector4(p.x, p.z, radius, 1));
      }
    }
    const count = arr.length;
    while (arr.length < MAX_SHOALS) {
      arr.push(new THREE.Vector4(9999, 9999, 0.1, 0));
    }
    return {
      shoals: arr,
      shoalCount: count,
      bounds: { minX, maxX, minZ, maxZ },
    };
  }, [s.terrain]);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uCameraPos: { value: new THREE.Vector3() },
      uAstrolabePos: { value: new THREE.Vector3() },
      uShoals: { value: Array.from({ length: MAX_SHOALS }, () => new THREE.Vector4(9999, 9999, 0.1, 0)) },
      uShoalCount: { value: 0 },
      uGridStrength: { value: 0.18 },
      uMapMinX: { value: -10 },
      uMapMaxX: { value: 40 },
      uMapMinZ: { value: -10 },
      uMapMaxZ: { value: 30 },
      uCorridorOpen: { value: 0 },
    }),
    []
  );

  useEffect(() => {
    uniforms.uAstrolabePos.value.copy(astrolabePos);
    uniforms.uShoalCount.value = shoalCount;
    for (let i = 0; i < MAX_SHOALS; i++) {
      uniforms.uShoals.value[i].copy(shoals[i]);
    }
    uniforms.uMapMinX.value = bounds.minX;
    uniforms.uMapMaxX.value = bounds.maxX;
    uniforms.uMapMinZ.value = bounds.minZ;
    uniforms.uMapMaxZ.value = bounds.maxZ;
  }, [uniforms, astrolabePos, bounds, shoalCount, shoals]);

  const corridorOpen =
    s.routeOpenRounds > 0 ||
    s.defenseCharges === 0 ||
    s.formations.filter((f) => f.static).every((f) => f.hull === 0);

  useFrame((state, delta) => {
    const mat = matRef.current;
    if (!mat) return;
    if (!reduced) {
      mat.uniforms.uTime.value += delta;
    }
    mat.uniforms.uCameraPos.value.copy(state.camera.position);
    mat.uniforms.uAstrolabePos.value.copy(astrolabePos);
    mat.uniforms.uGridStrength.value = THREE.MathUtils.lerp(
      mat.uniforms.uGridStrength.value,
      tactical ? 0.45 : 0.16,
      Math.min(1, delta * 5)
    );
    mat.uniforms.uCorridorOpen.value = THREE.MathUtils.lerp(
      mat.uniforms.uCorridorOpen.value,
      corridorOpen ? 1 : 0,
      Math.min(1, delta * 3)
    );
  });

  return (
    <mesh
      position={[center.x, 0, center.z]}
      rotation={[-Math.PI / 2, 0, 0]}
      receiveShadow
    >
      <planeGeometry args={[280, 280, 96, 96]} />
      <shaderMaterial
        ref={matRef}
        vertexShader={VERTEX_SHADER}
        fragmentShader={FRAGMENT_SHADER}
        uniforms={uniforms}
      />
    </mesh>
  );
}
