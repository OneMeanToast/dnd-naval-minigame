'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GameState } from '@/game/types';
import { SCENE_SCALE, sceneWorld } from './sceneTypes';
import { getSeafoamTexture, getWaterNormalMap } from './pbrTextures';

const MAX_SHOALS = 40;

const VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vWaveHeight;
  varying float vCrest;

  // 3-wave Gerstner swell matching getOceanHeight() in sceneTypes.ts
  float waveHeight(vec2 p, float t) {
    float w1 = sin(p.x * 0.16 + p.y * 0.11 + t * 1.15) * 0.15;
    float w2 = cos(p.x * 0.1 - p.y * 0.19 + t * 0.88) * 0.11;
    float w3 = sin((p.x - p.y) * 0.28 + t * 1.65) * 0.055;
    return w1 + w2 + w3;
  }

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    float h = waveHeight(worldPos.xz, uTime);
    worldPos.x += cos(worldPos.x * 0.16 + worldPos.z * 0.11 + uTime * 1.15) * 0.12;
    worldPos.z += sin(worldPos.x * 0.1 - worldPos.z * 0.19 + uTime * 0.88) * 0.09;
    worldPos.y += h;

    float eps = 0.45;
    float hx = waveHeight(worldPos.xz + vec2(eps, 0.0), uTime);
    float hz = waveHeight(worldPos.xz + vec2(0.0, eps), uTime);
    vec3 tangentX = normalize(vec3(eps, hx - h, 0.0));
    vec3 tangentZ = normalize(vec3(0.0, hz - h, eps));
    vNormal = normalize(cross(tangentZ, tangentX));

    vWorldPos = worldPos.xyz;
    vWaveHeight = h;
    vCrest = smoothstep(0.14, 0.29, h);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uCameraPos;
  uniform vec3 uAstrolabePos;
  uniform sampler2D uNormalMap;
  uniform sampler2D uFoamMap;
  uniform vec4 uShoals[${MAX_SHOALS}];
  uniform int uShoalCount;
  uniform float uGridStrength;
  uniform float uHexScale;
  uniform float uMapMinX;
  uniform float uMapMaxX;
  uniform float uMapMinZ;
  uniform float uMapMaxZ;
  uniform float uCorridorOpen;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vWaveHeight;
  varying float vCrest;

  vec3 unpackNormal(vec3 rgb) {
    vec3 n = rgb * 2.0 - 1.0;
    return normalize(vec3(n.x, n.z, n.y));
  }

  float hexEdgeMask(vec2 p) {
    vec2 sp = p / uHexScale;
    float q = sp.x / 1.7320508 - sp.y / 3.0;
    float r = sp.y * 2.0 / 3.0;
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
    vec2 rel = abs(sp - center);
    float d = max(rel.x, rel.x * 0.5 + rel.y * 0.8660254);
    return smoothstep(0.844, 0.866, d);
  }

  void main() {
    vec2 xz = vWorldPos.xz;
    float viewDist = length(uCameraPos - vWorldPos);
    vec3 V = normalize(uCameraPos - vWorldPos);

    // 3-layer scrolling tangent-space wave normal maps
    vec2 uv1 = xz * 0.058 + vec2(uTime * 0.02, uTime * 0.013);
    vec2 uv2 = xz * 0.122 + vec2(-uTime * 0.028, uTime * 0.022);
    vec2 uv3 = xz * 0.31 + vec2(uTime * 0.044, -uTime * 0.034);

    vec3 n1 = unpackNormal(texture2D(uNormalMap, uv1).rgb);
    vec3 n2 = unpackNormal(texture2D(uNormalMap, uv2).rgb);
    vec3 n3 = unpackNormal(texture2D(uNormalMap, uv3).rgb);

    float detailFade = 1.0 - smoothstep(42.0, 145.0, viewDist);
    vec3 combinedRipple = normalize(
      vec3(
        (n1.x * 0.52 + n2.x * 0.36 + n3.x * 0.24 * detailFade),
        1.0,
        (n1.z * 0.52 + n2.z * 0.36 + n3.z * 0.24 * detailFade)
      )
    );
    vec3 N = normalize(mix(vNormal, combinedRipple, 0.74));

    // Dual-layer lacy Voronoi seafoam
    float foamTexA = texture2D(uFoamMap, xz * 0.18 + vec2(uTime * 0.016, -uTime * 0.011)).r;
    float foamTexB = texture2D(uFoamMap, xz * 0.4 - vec2(uTime * 0.024, uTime * 0.019)).r;
    float lacyFoam = clamp(foamTexA * 0.65 + foamTexB * 0.55, 0.0, 1.0);

    // Beer-Lambert turquoise Shattered Teeth lagoons & breaking surf around volcanic islands & reefs
    float shoalFactor = 0.0;
    float shoreFoam = 0.0;
    float shoreWarp = (n1.x + n2.z) * 0.52;
    for (int i = 0; i < ${MAX_SHOALS}; i++) {
      if (i >= uShoalCount) break;
      vec4 sh = uShoals[i];
      float dist = length(xz - sh.xy) + shoreWarp;
      float rad = sh.z;
      float s = 1.0 - smoothstep(rad * 0.52, rad * 2.45, dist);
      shoalFactor = max(shoalFactor, s);

      float wavePulse = sin(dist * 4.4 - uTime * 2.4 + foamTexA * 3.2) * 0.5 + 0.5;
      float innerBand = 1.0 - smoothstep(rad * 0.62, rad * 1.15, dist);
      float outerBand = (1.0 - smoothstep(rad * 0.84, rad * 1.44, dist)) * smoothstep(0.42, 0.86, wavePulse);
      shoreFoam = max(shoreFoam, max(innerBand * 0.88, outerBand * 0.72) * smoothstep(0.28, 0.82, lacyFoam));
    }

    vec3 abyssal = vec3(0.014, 0.044, 0.075);
    vec3 midSea = vec3(0.032, 0.118, 0.168);
    vec3 shallowTurquoise = vec3(0.055, 0.46, 0.48);
    vec3 sssTint = vec3(0.05, 0.36, 0.4);

    vec3 waterCol = mix(abyssal, midSea, clamp(vWaveHeight * 2.2 + 0.52, 0.0, 1.0));
    waterCol = mix(waterCol, shallowTurquoise, pow(shoalFactor, 1.2) * 0.86);
    waterCol += sssTint * vCrest * pow(1.0 - max(dot(N, V), 0.0), 1.6) * 0.55;

    // Physically-based Fresnel sky reflection
    float ndotv = max(dot(N, V), 0.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - ndotv, 4.4);
    vec3 R = reflect(-V, N);
    float eastMix = smoothstep(-0.4, 0.7, R.x);
    vec3 skyReflect = mix(vec3(0.14, 0.14, 0.22), vec3(0.28, 0.18, 0.44), eastMix);
    float westRefl = pow(max(dot(normalize(vec3(R.x, max(R.y, 0.0), R.z)), normalize(vec3(-0.88, 0.18, -0.32))), 0.0), 5.0);
    skyReflect += vec3(0.95, 0.52, 0.24) * westRefl * 1.1;

    // HDR sunset specular reflection
    vec3 westDir = normalize(vec3(-0.82, 0.24, -0.3));
    vec3 Hwest = normalize(westDir + V);
    float specWest = pow(max(dot(N, Hwest), 0.0), 220.0);
    float specWestBroad = pow(max(dot(N, Hwest), 0.0), 28.0);
    vec3 sunGlint = vec3(1.55, 0.96, 0.52) * specWest * 1.35 + vec3(0.68, 0.36, 0.18) * specWestBroad * 0.28;

    // HDR Meridian Astrolabe reflection path
    vec3 toAstro = uAstrolabePos - vWorldPos;
    float astroDist = length(toAstro);
    vec3 astroDir = normalize(toAstro + vec3(0.0, 12.0, 0.0));
    vec3 Hastro = normalize(astroDir + V);
    float specAstro = pow(max(dot(N, Hastro), 0.0), 120.0);
    float astroAtten = 1.0 / (1.0 + astroDist * astroDist * 0.00055);
    vec3 astroHue = mix(vec3(0.85, 0.48, 1.45), vec3(1.4, 1.08, 0.52), uCorridorOpen * 0.52);
    vec3 astroGlint = astroHue * (specAstro * 1.35 + astroAtten * 0.38);

    vec3 col = mix(waterCol, skyReflect, clamp(fresnel * 0.85, 0.0, 0.9));
    col += sunGlint + astroGlint;

    float crestFoam = vCrest * smoothstep(0.56, 0.88, lacyFoam) * 0.42;
    float totalFoam = clamp(shoreFoam + crestFoam, 0.0, 0.9);
    vec3 foamCol = mix(vec3(0.62, 0.76, 0.84), vec3(0.92, 0.95, 0.99), clamp(westRefl + astroAtten, 0.2, 1.0));
    col = mix(col, foamCol, totalFoam);

    // Subtle nautical hex lattice inside playable map bounds
    float inBounds =
      step(uMapMinX, xz.x) * step(xz.x, uMapMaxX) *
      step(uMapMinZ, xz.y) * step(xz.y, uMapMaxZ);
    float hexLine = hexEdgeMask(xz) * inBounds;
    vec3 chartTint = mix(vec3(0.32, 0.64, 0.7), vec3(0.88, 0.74, 0.44), 0.4);
    col = mix(col, chartTint, hexLine * uGridStrength);

    // Seamless twilight horizon mist fade matching fogExp2
    float fogFactor = smoothstep(82.0, 260.0, viewDist);
    vec3 horizonFog = mix(
      vec3(0.055, 0.082, 0.145),
      vec3(0.115, 0.09, 0.198),
      clamp((xz.x - uMapMinX) / 95.0, 0.0, 1.0)
    );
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
  const normalMap = useMemo(() => getWaterNormalMap(), []);
  const foamMap = useMemo(() => getSeafoamTexture(), []);

  const { shoals, shoalCount, bounds } = useMemo(() => {
    const arr: THREE.Vector4[] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (const tile of s.terrain) {
      const p = sceneWorld(tile.hex);
      minX = Math.min(minX, p.x - 1.1 * SCENE_SCALE);
      maxX = Math.max(maxX, p.x + 1.1 * SCENE_SCALE);
      minZ = Math.min(minZ, p.z - 1.1 * SCENE_SCALE);
      maxZ = Math.max(maxZ, p.z + 1.1 * SCENE_SCALE);

      if (
        (tile.terrain === 'volcanic_island' ||
          tile.terrain === 'reef' ||
          tile.terrain === 'coastal_battery') &&
        arr.length < MAX_SHOALS
      ) {
        const radius = (tile.terrain === 'reef' ? 1.25 : 1.58) * SCENE_SCALE;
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
      uNormalMap: { value: normalMap },
      uFoamMap: { value: foamMap },
      uShoals: {
        value: Array.from(
          { length: MAX_SHOALS },
          () => new THREE.Vector4(9999, 9999, 0.1, 0)
        ),
      },
      uShoalCount: { value: 0 },
      uGridStrength: { value: 0.13 },
      uHexScale: { value: SCENE_SCALE },
      uMapMinX: { value: -20 },
      uMapMaxX: { value: 120 },
      uMapMinZ: { value: -20 },
      uMapMaxZ: { value: 90 },
      uCorridorOpen: { value: 0 },
    }),
    [normalMap, foamMap]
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
      tactical ? 0.42 : 0.12,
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
      <planeGeometry args={[520, 520, 144, 144]} />
      <shaderMaterial
        ref={matRef}
        vertexShader={VERTEX_SHADER}
        fragmentShader={FRAGMENT_SHADER}
        uniforms={uniforms}
      />
    </mesh>
  );
}
