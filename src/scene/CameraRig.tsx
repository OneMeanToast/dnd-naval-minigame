'use client';
import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { CameraMode } from './sceneTypes';

interface CameraRigProps {
  center: THREE.Vector3;
  focus: THREE.Vector3 | null;
  cameraMode: CameraMode;
  revision: number;
  titleMode?: boolean;
  reduced: boolean;
  shakeToken: number;
}

export function CameraRig({
  center,
  focus,
  cameraMode,
  revision,
  titleMode,
  reduced,
  shakeToken,
}: CameraRigProps) {
  const { camera } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  const desiredTarget = useRef<THREE.Vector3>(center.clone());
  const desiredCam = useRef<THREE.Vector3>(
    new THREE.Vector3(center.x - 10, 42, center.z + 38)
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
      // Crisp top-down D&D battlemap chart view
      desiredCam.current.set(tgt.x, focus ? 32 : 76, tgt.z + (focus ? 4.5 : 8.5));
    } else if (focus) {
      // Zoomed-in 2.5D tabletop close-up highlighting 3D miniature ship + illustrated islands
      desiredCam.current.set(tgt.x - 3.5, 16.5, tgt.z + 16.5);
    } else {
      // Elevated 2.5D war-table archipelago overview (south-looking-north so all island art stands upright)
      desiredCam.current.set(tgt.x - 8, 42, tgt.z + 38);
    }
    animating.current = true;
  }, [center, focus, cameraMode, revision, titleMode]);

  // Trigger subtle camera shake on critical hits / explosions
  useEffect(() => {
    if (shakeToken > 0 && !reduced) {
      shakeEnergy.current = 0.45;
    }
  }, [shakeToken, reduced]);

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
      // Stately elevated 2.5D war-table sweep staying south of the archipelago so all illustrated islands face upright
      const t = reduced ? 0.35 : state.clock.elapsedTime * 0.12;
      const sweepX = Math.sin(t) * 26;
      const depthZ = 34 + Math.cos(t * 0.7) * 6;
      const heightY = 30 + Math.sin(t * 0.9) * 3.5;
      camera.position.set(center.x + sweepX, heightY, center.z + depthZ);
      camera.lookAt(center.x + sweepX * 0.45, 0.8, center.z - 2);
      return;
    }

    if (animating.current && controls) {
      const step = reduced ? 1 : Math.min(1, delta * 5.2);
      camera.position.lerp(desiredCam.current, step);
      controls.target.lerp(desiredTarget.current, step);
      controls.update();
      if (
        camera.position.distanceTo(desiredCam.current) < 0.12 &&
        controls.target.distanceTo(desiredTarget.current) < 0.12
      ) {
        animating.current = false;
      }
    }

    // Keyboard pan
    if (controls && !animating.current) {
      const k = keys.current;
      const panSpeed = delta * 34;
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
      camera.position.x += Math.sin(state.clock.elapsedTime * 55) * amt * 0.42;
      camera.position.y += Math.cos(state.clock.elapsedTime * 48) * amt * 0.28;
      shakeEnergy.current = Math.max(0, shakeEnergy.current - delta * 1.6);
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enabled={!titleMode}
      target={center}
      maxPolarAngle={Math.PI / 2.65}
      minPolarAngle={0.12}
      minDistance={10}
      maxDistance={145}
      enableDamping={!reduced}
      dampingFactor={0.08}
      onStart={() => {
        animating.current = false;
      }}
    />
  );
}
