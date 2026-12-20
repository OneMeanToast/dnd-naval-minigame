'use client';
import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { CameraMode } from './sceneTypes';

interface CameraRigProps {
  center: THREE.Vector3;
  mapSpan: number;
  focus: THREE.Vector3 | null;
  cinematicTarget: THREE.Vector3 | null;
  cameraMode: CameraMode;
  revision: number;
  titleMode?: boolean;
  reduced: boolean;
  shakeToken: number;
  shakeDelayMs?: number;
}

export function CameraRig({
  center,
  mapSpan,
  focus,
  cinematicTarget,
  cameraMode,
  revision,
  titleMode,
  reduced,
  shakeToken,
  shakeDelayMs = 500,
}: CameraRigProps) {
  const { camera } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  const scaleFactor = THREE.MathUtils.clamp(mapSpan / 92, 0.85, 2.15);

  const desiredTarget = useRef<THREE.Vector3>(center.clone());
  const desiredCam = useRef<THREE.Vector3>(
    new THREE.Vector3(center.x - 6 * scaleFactor, 44 * scaleFactor, center.z + 39 * scaleFactor)
  );
  const animating = useRef(false);
  const shakeEnergy = useRef(0);
  const keys = useRef<Record<string, boolean>>({});

  // Trigger camera transition when preset/focus/revision changes
  useEffect(() => {
    if (titleMode) return;
    const tgt = (focus ?? center).clone();
    desiredTarget.current.copy(tgt);
    if (cameraMode === 'tactical') {
      // Top-down D&D battlemap chart framing scaled cleanly for 10x10 tutorial OR 52x38 3x sea
      const tacticalH = focus ? 30 : Math.min(168, 72 * scaleFactor);
      desiredCam.current.set(tgt.x, tacticalH, tgt.z + (focus ? 4.2 : 9.5 * scaleFactor));
    } else if (focus) {
      // Zoomed-in 2.5D tabletop close-up highlighting 3D miniature ship + illustrated islands
      desiredCam.current.set(tgt.x - 3.5, 17, tgt.z + 17);
    } else {
      // Sweeping 2.5D war-table archipelago overview
      const overviewH = Math.min(78, 44 * Math.sqrt(scaleFactor));
      const overviewZ = Math.min(72, 39 * Math.sqrt(scaleFactor));
      desiredCam.current.set(tgt.x - 8, overviewH, tgt.z + overviewZ);
    }
    animating.current = true;
  }, [center, scaleFactor, focus, cameraMode, revision, titleMode]);

  // Smoothly pan to frame enemy actions during Concordance AI turn without snapping jarring zoom
  useEffect(() => {
    if (titleMode || !cinematicTarget || !controlsRef.current) return;
    const offset = camera.position.clone().sub(controlsRef.current.target);
    const clampedLen = THREE.MathUtils.clamp(offset.length(), 28, 84);
    offset.normalize().multiplyScalar(clampedLen);
    desiredTarget.current.copy(cinematicTarget);
    desiredCam.current.copy(cinematicTarget).add(offset);
    animating.current = true;
  }, [cinematicTarget, titleMode, camera]);

  // Trigger synced camera shake on critical hits / explosions / Aether Lance
  useEffect(() => {
    if (shakeToken <= 0 || reduced) return;
    if (shakeDelayMs <= 0) {
      shakeEnergy.current = 0.5;
      return;
    }
    const timer = window.setTimeout(() => {
      shakeEnergy.current = 0.5;
    }, shakeDelayMs);
    return () => window.clearTimeout(timer);
  }, [shakeToken, shakeDelayMs, reduced]);

  // WASD / Arrow smooth map panning
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      keys.current[e.key.toLowerCase()] = true;
    };
    const onUp = (e: KeyboardEvent) => {
      keys.current[e.key.toLowerCase()] = false;
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  useFrame((state, delta) => {
    const controls = controlsRef.current;
    if (titleMode) {
      const t = reduced ? 0.35 : state.clock.elapsedTime * 0.1;
      const sweepX = Math.sin(t) * 34;
      const depthZ = 42 + Math.cos(t * 0.7) * 8;
      const heightY = 34 + Math.sin(t * 0.9) * 4;
      camera.position.set(center.x + sweepX, heightY, center.z + depthZ);
      camera.lookAt(center.x + sweepX * 0.45, 0.8, center.z - 4);
      return;
    }

    if (animating.current && controls) {
      const step = reduced ? 1 : Math.min(1, delta * 4.8);
      camera.position.lerp(desiredCam.current, step);
      controls.target.lerp(desiredTarget.current, step);
      controls.update();
      if (
        camera.position.distanceTo(desiredCam.current) < 0.14 &&
        controls.target.distanceTo(desiredTarget.current) < 0.14
      ) {
        animating.current = false;
      }
    }

    // Keyboard pan scaled gently with camera altitude so crossing the 3x sea feels effortless
    if (controls && !animating.current) {
      const k = keys.current;
      const altitudeBoost = THREE.MathUtils.clamp(camera.position.y / 40, 0.7, 2.4);
      const panSpeed = delta * 36 * altitudeBoost;
      let dx = 0;
      let dz = 0;
      if (k['w'] || k['arrowup']) dz -= panSpeed;
      if (k['s'] || k['arrowdown']) dz += panSpeed;
      if (k['a'] || k['arrowleft']) dx -= panSpeed;
      if (k['d'] || k['arrowright']) dx += panSpeed;
      if (dx !== 0 || dz !== 0) {
        const forward = new THREE.Vector3();
        camera.getWorldDirection(forward);
        forward.y = 0;
        forward.normalize();
        const right = new THREE.Vector3()
          .crossVectors(forward, THREE.Object3D.DEFAULT_UP)
          .normalize();
        const move = new THREE.Vector3()
          .addScaledVector(right, dx)
          .addScaledVector(forward, -dz);
        camera.position.add(move);
        controls.target.add(move);
        controls.update();
      }
    }

    // Brief cinematic shake decay
    if (shakeEnergy.current > 0.01) {
      const amt = shakeEnergy.current;
      camera.position.x += Math.sin(state.clock.elapsedTime * 55) * amt * 0.44;
      camera.position.y += Math.cos(state.clock.elapsedTime * 48) * amt * 0.3;
      shakeEnergy.current = Math.max(0, shakeEnergy.current - delta * 1.65);
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enabled={!titleMode}
      target={center}
      maxPolarAngle={Math.PI / 2.45}
      minPolarAngle={0.1}
      minDistance={10}
      maxDistance={Math.max(175, Math.round(165 * scaleFactor))}
      enableDamping={!reduced}
      dampingFactor={0.08}
      onStart={() => {
        animating.current = false;
      }}
    />
  );
}
