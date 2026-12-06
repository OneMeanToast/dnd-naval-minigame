import * as THREE from 'three';
import { getBasaltPBR, getJungleGroundPBR } from './pbrTextures';

let cachedTerrainMaterial: THREE.MeshStandardMaterial | null = null;

/**
 * AAA Triplanar & Slope-Blended Volcanic Archipelago PBR Material.
 * Injects world-space triplanar rock strata + wet glossy obsidian shoreline +
 * coastal volcanic ash ledges + lush Shattered Teeth emerald jungle plateaus +
 * baked vertex crevice AO directly into Three.js MeshStandardMaterial so it retains
 * full PBR shadows, PMREM sky reflections, exponential sea fog, and HDR lighting!
 */
export function getArchipelagoTerrainMaterial(): THREE.MeshStandardMaterial {
  if (cachedTerrainMaterial) return cachedTerrainMaterial;

  const basalt = getBasaltPBR();
  const jungle = getJungleGroundPBR();

  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: basalt.map,
    normalMap: basalt.normalMap,
    normalScale: new THREE.Vector2(1.85, 1.85),
    roughnessMap: basalt.roughnessMap,
    roughness: 0.85,
    metalness: 0.08,
    vertexColors: true,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRockMap = { value: basalt.map };
    shader.uniforms.uJungleMap = { value: jungle.map };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 wpTerrain = modelMatrix * vec4(transformed, 1.0);
        vTerrainWorldPos = wpTerrain.xyz;
        vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uRockMap;
        uniform sampler2D uJungleMap;
        varying vec3 vTerrainWorldPos;
        varying vec3 vTerrainWorldNormal;

        float terrainHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float terrainNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(terrainHash(i), terrainHash(i + vec2(1.0, 0.0)), f.x),
            mix(terrainHash(i + vec2(0.0, 1.0)), terrainHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }`
      )
      .replace(
        '#include <map_fragment>',
        `
        vec3 wn = normalize(vTerrainWorldNormal);
        vec3 wp = vTerrainWorldPos;
        float elev = wp.y;

        // True world-space triplanar sampling eliminates vertical cliff UV stretching!
        vec3 blendW = pow(abs(wn), vec3(4.0));
        blendW /= max(dot(blendW, vec3(1.0)), 0.0001);

        // Stratified basalt cliffs (slightly stretched horizontally for geological lava strata)
        vec3 rockX = texture2D(uRockMap, vec2(wp.z * 0.24, wp.y * 0.36)).rgb;
        vec3 rockY = texture2D(uRockMap, wp.xz * 0.26).rgb;
        vec3 rockZ = texture2D(uRockMap, vec2(wp.x * 0.24, wp.y * 0.36)).rgb;
        vec3 rockCol = rockX * blendW.x + rockY * blendW.y + rockZ * blendW.z;

        // Horizontal volcanic cliff strata & columnar fracture darkening
        float strata = sin(wp.y * 5.8 + terrainNoise(wp.xz * 0.45) * 3.8) * 0.5 + 0.5;
        float microNoise = terrainNoise(wp.xz * 1.45 + wp.y * 0.7);
        rockCol *= (0.76 + strata * 0.34) * (0.86 + microNoise * 0.28);

        // Lush tropical Shattered Teeth moss & jungle floor
        vec3 jungA = texture2D(uJungleMap, wp.xz * 0.28).rgb;
        vec3 jungB = texture2D(uJungleMap, wp.xz * 0.09 + vec2(0.37, 0.61)).rgb;
        vec3 jungleCol = mix(jungA, jungB, 0.45) * vec3(0.88, 1.15, 0.85);

        // Biome masks from world height & slope
        float flatSlope = smoothstep(0.52, 0.82, wn.y);
        float wetZone = 1.0 - smoothstep(0.05, 0.72, elev);
        float sandShelf = smoothstep(0.05, 0.35, elev) * (1.0 - smoothstep(0.55, 1.05, elev)) * smoothstep(0.72, 0.92, wn.y);
        float jungleMask = flatSlope * smoothstep(0.55, 1.45, elev) * (1.0 - smoothstep(4.8, 7.2, elev));
        float peakAsh = smoothstep(4.2, 7.6, elev) * (0.45 + 0.55 * flatSlope);

        // Compose rich multi-biome albedo
        vec3 finalCol = rockCol * vec3(0.82, 0.88, 0.96);
        // Dark ash-gold cove beach ledges
        finalCol = mix(finalCol, vec3(0.32, 0.3, 0.24) * (0.75 + microNoise * 0.4), sandShelf * 0.72);
        // Lush jungle plateaus & mossy rock shelves
        finalCol = mix(finalCol, jungleCol, clamp(jungleMask * (0.68 + microNoise * 0.35), 0.0, 0.94));
        // Pale ash-washed mountain peaks
        finalCol = mix(finalCol, vec3(0.46, 0.49, 0.55) * (0.8 + strata * 0.25), peakAsh * 0.55);
        // Glossy dark wet basalt at the splashing waterline
        finalCol = mix(finalCol, finalCol * vec3(0.34, 0.4, 0.44), wetZone * 0.85);

        diffuseColor.rgb *= finalCol;
        `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        // Wet glossy splash-zone obsidian catches shimmering sky & Astrolabe reflections!
        float wetGloss = 1.0 - smoothstep(0.0, 0.72, vTerrainWorldPos.y);
        roughnessFactor = mix(roughnessFactor, 0.16, wetGloss * 0.88);
        // Lush mossy plateaus stay rich and velvety matte
        float matteMoss = smoothstep(0.58, 0.85, normalize(vTerrainWorldNormal).y) * smoothstep(0.65, 1.5, vTerrainWorldPos.y);
        roughnessFactor = mix(roughnessFactor, 0.95, matteMoss * 0.65);`
      );
  };

  mat.customProgramCacheKey = () => 'shattered-teeth-triplanar-terrain-v1';
  cachedTerrainMaterial = mat;
  return mat;
}
