'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const VIGNETTE_GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uVignetteStrength: { value: 0.34 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignetteStrength;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;

      // Subtle cinematic S-curve contrast & Shattered Teeth twilight split-tone
      col = max(col, vec3(0.0));
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // Cool deep indigo shadows, slightly warm golden highlights
      vec3 shadowTint = vec3(0.95, 0.98, 1.06);
      vec3 highTint = vec3(1.04, 1.01, 0.96);
      col *= mix(shadowTint, highTint, smoothstep(0.12, 0.75, luma));

      // Gentle edge vignette framing the sea
      vec2 centered = vUv * 2.0 - 1.0;
      float vig = 1.0 - dot(centered, centered) * uVignetteStrength;
      col *= clamp(vig, 0.58, 1.0);

      gl_FragColor = vec4(col, tex.a);
    }
  `,
};

/**
 * Generates a real PMREM HDR sky/sunset/arcane reflection cubemap for `scene.environment`
 * so metals, brass, obsidian armor, and wet basalt catch real luminous sky reflections,
 * AND runs a HalfFloat HDR EffectComposer with UnrealBloomPass + Cinematic Grading.
 */
export function PostAndEnvironment({ reduced }: { reduced: boolean }) {
  const { gl, scene, camera, size } = useThree();
  const composerRef = useRef<EffectComposer | null>(null);
  const bloomRef = useRef<UnrealBloomPass | null>(null);

  // 1. Bake real HDR Shattered Teeth twilight environment map via PMREMGenerator
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    // Base twilight sky dome inside envScene
    const skyGeo = new THREE.SphereGeometry(20, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 deep = vec3(0.06, 0.14, 0.22);
          vec3 horizon = vec3(0.24, 0.28, 0.42);
          vec3 zenith = vec3(0.08, 0.10, 0.24);
          vec3 col = mix(deep, horizon, smoothstep(0.2, 0.52, h));
          col = mix(col, zenith, smoothstep(0.55, 0.95, h));

          // Western bright warm amber sunset bank (key metallic highlight)
          float west = pow(max(dot(d, normalize(vec3(-0.85, 0.22, -0.3))), 0.0), 6.0);
          col += vec3(3.6, 2.0, 0.95) * west;

          // Eastern glowing Meridian Astrolabe amethyst/gold bank
          float east = pow(max(dot(d, normalize(vec3(0.9, 0.28, 0.12))), 0.0), 5.0);
          col += vec3(2.2, 1.15, 3.8) * east;

          // Overhead moonlight cloud break for specular top rim
          float topBreak = pow(max(dot(d, normalize(vec3(-0.1, 0.92, 0.35))), 0.0), 8.0);
          col += vec3(1.2, 1.4, 1.8) * topBreak;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    envScene.add(new THREE.Mesh(skyGeo, skyMat));

    const envRT = pmrem.fromScene(envScene, 0.035);
    const prevEnv = scene.environment;
    scene.environment = envRT.texture;
    scene.environmentIntensity = 1.15;

    return () => {
      scene.environment = prevEnv;
      envRT.dispose();
      skyGeo.dispose();
      skyMat.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);

  // 2. Build HDR HalfFloat EffectComposer with selective UnrealBloomPass on hardware GPUs
  const vignettePass = useMemo(() => new ShaderPass(VIGNETTE_GRADE_SHADER), []);

  const isSoftwareRenderer = useMemo(() => {
    try {
      const ctx = gl.getContext();
      const dbg = ctx.getExtension('WEBGL_debug_renderer_info');
      const rendererStr = dbg
        ? String(ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '')
        : String(ctx.getParameter(ctx.RENDERER) ?? '');
      return /swiftshader|llvmpipe|software|mesa/i.test(rendererStr);
    } catch {
      return false;
    }
  }, [gl]);

  useEffect(() => {
    if (isSoftwareRenderer) {
      composerRef.current = null;
      bloomRef.current = null;
      return;
    }

    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    const rt = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(size.width * pixelRatio)),
      Math.max(1, Math.floor(size.height * pixelRatio)),
      {
        type: THREE.HalfFloatType,
        samples: 4,
      }
    );

    const composer = new EffectComposer(gl, rt);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(size.width, size.height);

    const renderPass = new RenderPass(scene, camera);
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(size.width, size.height),
      reduced ? 0.24 : 0.42, // crisp restrained bloom — never washes out illustrated art
      0.45, // radius
      0.96 // high HDR threshold -> ONLY true emissive lanterns/lava/Astrolabe/blasts glow
    );
    const outputPass = new OutputPass();
    vignettePass.uniforms.uVignetteStrength.value = 0.24;

    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);
    composer.addPass(vignettePass);

    composerRef.current = composer;
    bloomRef.current = bloomPass;

    return () => {
      composer.dispose();
      rt.dispose();
      bloomPass.dispose();
      composerRef.current = null;
      bloomRef.current = null;
    };
  }, [gl, scene, camera, vignettePass, reduced, size.width, size.height, isSoftwareRenderer]);

  useEffect(() => {
    if (composerRef.current) {
      composerRef.current.setSize(size.width, size.height);
    }
    if (bloomRef.current) {
      bloomRef.current.resolution.set(size.width, size.height);
    }
  }, [size.width, size.height]);

  // Priority 1 takes over rendering cleanly when hardware composer is active
  useFrame(() => {
    if (composerRef.current) {
      composerRef.current.render();
    } else if (isSoftwareRenderer) {
      gl.render(scene, camera);
    }
  }, 1);

  return null;
}
