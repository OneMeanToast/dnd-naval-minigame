'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GameState } from '@/game/types';
import { SCENE_SCALE, sceneWorld } from './sceneTypes';
import { getSeafoamTexture, getWaterNormalMap } from './pbrTextures';
import { computeOuterArchipelago } from './archipelagoLayout';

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
  uniform sampler2D uShoalMap;
  uniform vec4 uShoalBounds; // x: minX, y: minZ, z: spanX, w: spanZ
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

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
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
    return smoothstep(0.846, 0.866, d);
  }

  void main() {
    vec2 xz = vWorldPos.xz;
    float viewDist = length(uCameraPos - vWorldPos);
    vec3 V = normalize(uCameraPos - vWorldPos);

    // 3-layer scrolling tangent-space wave normal maps
    vec2 uv1 = xz * 0.062 + vec2(uTime * 0.018, uTime * 0.012);
    vec2 uv2 = xz * 0.138 + vec2(-uTime * 0.024, uTime * 0.019);
    vec2 uv3 = xz * 0.34 + vec2(uTime * 0.036, -uTime * 0.028);

    vec3 n1 = unpackNormal(texture2D(uNormalMap, uv1).rgb);
    vec3 n2 = unpackNormal(texture2D(uNormalMap, uv2).rgb);
    vec3 n3 = unpackNormal(texture2D(uNormalMap, uv3).rgb);

    float detailFade = 1.0 - smoothstep(48.0, 165.0, viewDist);
    vec3 combinedRipple = normalize(
      vec3(
        (n1.x * 0.46 + n2.x * 0.34 + n3.x * 0.22 * detailFade),
        1.0,
        (n1.z * 0.46 + n2.z * 0.34 + n3.z * 0.22 * detailFade)
      )
    );
    vec3 N = normalize(mix(vNormal, combinedRipple, 0.78));

    // Dual-layer crisp lacy Voronoi seafoam
    float foamTexA = texture2D(uFoamMap, xz * 0.2 + vec2(uTime * 0.015, -uTime * 0.01)).r;
    float foamTexB = texture2D(uFoamMap, xz * 0.44 - vec2(uTime * 0.022, uTime * 0.017)).r;
    float lacyFoam = clamp(foamTexA * 0.62 + foamTexB * 0.56, 0.0, 1.0);

    // O(1) baked shoal & coastline distance-field lookup (zero per-pixel loops!)
    vec2 shoreWarp = vec2(n1.x + n2.z, n2.x - n1.z) * 0.0045;
    vec2 shoalUV = vec2(
      (xz.x - uShoalBounds.x) / uShoalBounds.z,
      1.0 - (xz.y - uShoalBounds.y) / uShoalBounds.w
    ) + shoreWarp;
    float inShoal =
      step(0.0, shoalUV.x) * step(shoalUV.x, 1.0) *
      step(0.0, shoalUV.y) * step(shoalUV.y, 1.0);
    vec2 shoalSample = texture2D(uShoalMap, clamp(shoalUV, 0.0, 1.0)).rg * inShoal;
    float shoalFactor = shoalSample.r;
    float shoreProx = shoalSample.g;

    float wavePulse = sin(shoreProx * 19.0 + uTime * 2.2 + foamTexA * 3.0) * 0.5 + 0.5;
    float innerBand = smoothstep(0.46, 0.86, shoreProx);
    float outerBand = smoothstep(0.14, 0.56, shoreProx) * (1.0 - smoothstep(0.68, 0.92, shoreProx)) * smoothstep(0.42, 0.86, wavePulse);
    float shoreFoam = max(innerBand * 0.78, outerBand * 0.64) * smoothstep(0.32, 0.84, lacyFoam);

    // Rich dark Prussian navy-teal palette matching Shattered Teeth battlemap refs (05, 11, 33)
    vec3 abyssal = vec3(0.016, 0.052, 0.082);
    vec3 midSea = vec3(0.032, 0.112, 0.158);
    vec3 shallowTurquoise = vec3(0.052, 0.38, 0.42);
    vec3 sssTint = vec3(0.04, 0.28, 0.34);

    vec3 waterCol = mix(abyssal, midSea, clamp(vWaveHeight * 2.4 + 0.52, 0.0, 1.0));
    waterCol = mix(waterCol, shallowTurquoise, pow(shoalFactor, 1.2) * 0.84);
    waterCol += sssTint * vCrest * pow(1.0 - max(dot(N, V), 0.0), 1.5) * 0.45;

    // Restrained Fresnel reflection (keeps deep jewel-toned water rich from tabletop camera angles)
    float ndotv = max(dot(N, V), 0.0);
    float fresnel = 0.02 + 0.72 * pow(1.0 - ndotv, 4.2);
    vec3 R = reflect(-V, N);
    float eastMix = smoothstep(-0.35, 0.75, R.x);
    vec3 skyReflect = mix(vec3(0.045, 0.085, 0.14), vec3(0.14, 0.095, 0.26), eastMix);
    float westRefl = pow(max(dot(normalize(vec3(R.x, max(R.y, 0.0), R.z)), normalize(vec3(-0.85, 0.24, -0.35))), 0.0), 6.0);
    skyReflect += vec3(0.68, 0.38, 0.18) * westRefl * 0.65;

    // Crisp sunset specular glints dancing across wavelets
    vec3 westDir = normalize(vec3(-0.76, 0.48, -0.38));
    vec3 Hwest = normalize(westDir + V);
    float specWest = pow(max(dot(N, Hwest), 0.0), 180.0);
    float specWestBroad = pow(max(dot(N, Hwest), 0.0), 36.0);
    vec3 sunGlint = vec3(1.15, 0.78, 0.44) * specWest * 0.95 + vec3(0.45, 0.26, 0.14) * specWestBroad * 0.2;

    // Subtle eastern Meridian Astrolabe reflection path
    vec3 toAstro = uAstrolabePos - vWorldPos;
    float astroDist = length(toAstro);
    vec3 astroDir = normalize(toAstro + vec3(0.0, 14.0, 0.0));
    vec3 Hastro = normalize(astroDir + V);
    float specAstro = pow(max(dot(N, Hastro), 0.0), 110.0);
    float astroAtten = 1.0 / (1.0 + astroDist * astroDist * 0.00065);
    vec3 astroHue = mix(vec3(0.68, 0.38, 1.15), vec3(1.15, 0.88, 0.42), uCorridorOpen * 0.55);
    vec3 astroGlint = astroHue * (specAstro * 0.85 + astroAtten * 0.26);

    vec3 col = mix(waterCol, skyReflect, clamp(fresnel * 0.58, 0.0, 0.65));
    col += sunGlint + astroGlint;

    // Soft drifting storm-cloud shadows across the sea (zero flat fog planes!)
    float cloudA = vnoise(xz * 0.022 + vec2(uTime * 0.024, uTime * 0.011));
    float cloudB = vnoise(xz * 0.048 - vec2(uTime * 0.016, -uTime * 0.019));
    float cloudShade = smoothstep(0.32, 0.76, cloudA * 0.65 + cloudB * 0.35);
    col *= mix(0.76, 1.06, cloudShade);

    // Subtle wave crest & shore surf foam
    float crestFoam = vCrest * smoothstep(0.6, 0.9, lacyFoam) * 0.28;
    float totalFoam = clamp(shoreFoam + crestFoam, 0.0, 0.85);
    vec3 foamCol = mix(vec3(0.54, 0.76, 0.82), vec3(0.86, 0.93, 0.96), clamp(westRefl + astroAtten, 0.2, 1.0));
    col = mix(col, foamCol, totalFoam);

    // Refined engraved nautical chart hex grid inside playable map bounds
    float inBounds =
      step(uMapMinX, xz.x) * step(xz.x, uMapMaxX) *
      step(uMapMinZ, xz.y) * step(xz.y, uMapMaxZ);
    float hexLine = hexEdgeMask(xz) * inBounds;
    vec3 chartTint = mix(vec3(0.24, 0.54, 0.62), vec3(0.82, 0.68, 0.42), 0.38);
    col = mix(col, chartTint, hexLine * uGridStrength);

    // Clean deep-night distant horizon blend (never washes out the playable map)
    float fogFactor = smoothstep(130.0, 310.0, viewDist);
    vec3 horizonFog = vec3(0.025, 0.055, 0.088);
    col = mix(col, horizonFog, fogFactor);

    gl_FragColor = vec4(col, 1.0);
  }
`;

function bakeShoalMap(
  tiles: GameState['terrain']
): {
  texture: THREE.CanvasTexture;
  shoalBounds: THREE.Vector4;
  mapBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
} {
  const { landmarks: outerLandmarks, mapBounds } = computeOuterArchipelago(tiles);
  const { minX, maxX, minZ, maxZ } = mapBounds;

  const features: { x: number; z: number; rad: number }[] = [];

  for (const tile of tiles) {
    const p = sceneWorld(tile.hex);
    if (
      tile.terrain === 'volcanic_island' ||
      tile.terrain === 'reef' ||
      tile.terrain === 'coastal_battery' ||
      tile.terrain === 'narrow_channel'
    ) {
      const rad =
        (tile.terrain === 'reef'
          ? 1.4
          : tile.terrain === 'narrow_channel'
            ? 1.15
            : 1.65) * SCENE_SCALE;
      features.push({ x: p.x, z: p.z, rad });
    }
  }

  // Include all expansive outer archipelago landmarks so distant horizons also get turquoise lagoons & surf
  for (const lm of outerLandmarks) {
    features.push({ x: lm.x, z: lm.z, rad: lm.shoalRadius });
  }

  let sMinX = minX - 24;
  let sMaxX = maxX + 24;
  let sMinZ = minZ - 24;
  let sMaxZ = maxZ + 24;
  for (const f of features) {
    sMinX = Math.min(sMinX, f.x - f.rad * 2.5);
    sMaxX = Math.max(sMaxX, f.x + f.rad * 2.5);
    sMinZ = Math.min(sMinZ, f.z - f.rad * 2.5);
    sMaxZ = Math.max(sMaxZ, f.z + f.rad * 2.5);
  }
  const spanX = Math.max(20, sMaxX - sMinX);
  const spanZ = Math.max(20, sMaxZ - sMinZ);

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'lighten';

  // Red channel: broad turquoise shallow lagoon; Green channel: tighter surf proximity
  for (const f of features) {
    const cx = ((f.x - sMinX) / spanX) * size;
    const cy = ((f.z - sMinZ) / spanZ) * size;
    const scaleAvg = size / ((spanX + spanZ) * 0.5);

    const lagoonR = f.rad * 2.35 * scaleAvg;
    const gLagoon = ctx.createRadialGradient(cx, cy, lagoonR * 0.16, cx, cy, lagoonR);
    gLagoon.addColorStop(0, 'rgba(255, 0, 0, 1)');
    gLagoon.addColorStop(0.55, 'rgba(170, 0, 0, 1)');
    gLagoon.addColorStop(1, 'rgba(0, 0, 0, 1)');
    ctx.fillStyle = gLagoon;
    ctx.beginPath();
    ctx.arc(cx, cy, lagoonR, 0, Math.PI * 2);
    ctx.fill();

    const surfR = f.rad * 1.48 * scaleAvg;
    const gSurf = ctx.createRadialGradient(cx, cy, surfR * 0.25, cx, cy, surfR);
    gSurf.addColorStop(0, 'rgba(0, 255, 0, 1)');
    gSurf.addColorStop(0.65, 'rgba(0, 140, 0, 1)');
    gSurf.addColorStop(1, 'rgba(0, 0, 0, 1)');
    ctx.fillStyle = gSurf;
    ctx.beginPath();
    ctx.arc(cx, cy, surfR, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  return {
    texture,
    shoalBounds: new THREE.Vector4(sMinX, sMinZ, spanX, spanZ),
    mapBounds: { minX, maxX, minZ, maxZ },
  };
}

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

  const baked = useMemo(() => bakeShoalMap(s.terrain), [s.terrain]);

  useEffect(() => {
    return () => {
      baked.texture.dispose();
    };
  }, [baked]);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uCameraPos: { value: new THREE.Vector3() },
      uAstrolabePos: { value: new THREE.Vector3() },
      uNormalMap: { value: normalMap },
      uFoamMap: { value: foamMap },
      uShoalMap: { value: baked.texture as THREE.Texture },
      uShoalBounds: { value: baked.shoalBounds.clone() },
      uGridStrength: { value: 0.14 },
      uHexScale: { value: SCENE_SCALE },
      uMapMinX: { value: baked.mapBounds.minX },
      uMapMaxX: { value: baked.mapBounds.maxX },
      uMapMinZ: { value: baked.mapBounds.minZ },
      uMapMaxZ: { value: baked.mapBounds.maxZ },
      uCorridorOpen: { value: 0 },
    }),
    [normalMap, foamMap, baked]
  );

  useEffect(() => {
    const mat = matRef.current;
    if (!mat) return;
    mat.uniforms.uAstrolabePos.value.copy(astrolabePos);
    mat.uniforms.uShoalMap.value = baked.texture;
    mat.uniforms.uShoalBounds.value.copy(baked.shoalBounds);
    mat.uniforms.uMapMinX.value = baked.mapBounds.minX;
    mat.uniforms.uMapMaxX.value = baked.mapBounds.maxX;
    mat.uniforms.uMapMinZ.value = baked.mapBounds.minZ;
    mat.uniforms.uMapMaxZ.value = baked.mapBounds.maxZ;
  }, [astrolabePos, baked]);

  const corridorOpen =
    s.routeOpenRounds > 0 ||
    s.defenseCharges === 0 ||
    s.formations.filter((f) => f.static).every((f) => f.hull === 0);

  useFrame((state, delta) => {
    const mat = matRef.current;
    if (!mat) return;
    if (mat.uniforms.uShoalMap.value !== baked.texture) {
      mat.uniforms.uShoalMap.value = baked.texture;
      mat.uniforms.uShoalBounds.value.copy(baked.shoalBounds);
      mat.uniforms.uMapMinX.value = baked.mapBounds.minX;
      mat.uniforms.uMapMaxX.value = baked.mapBounds.maxX;
      mat.uniforms.uMapMinZ.value = baked.mapBounds.minZ;
      mat.uniforms.uMapMaxZ.value = baked.mapBounds.maxZ;
    }
    if (!reduced) {
      mat.uniforms.uTime.value += delta;
    }
    mat.uniforms.uCameraPos.value.copy(state.camera.position);
    mat.uniforms.uAstrolabePos.value.copy(astrolabePos);
    mat.uniforms.uGridStrength.value = THREE.MathUtils.lerp(
      mat.uniforms.uGridStrength.value,
      tactical ? 0.34 : 0.13,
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
      <planeGeometry args={[520, 520, 84, 84]} />
      <shaderMaterial
        ref={matRef}
        vertexShader={VERTEX_SHADER}
        fragmentShader={FRAGMENT_SHADER}
        uniforms={uniforms}
      />
    </mesh>
  );
}
