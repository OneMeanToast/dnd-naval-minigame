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
    new THREE.Vector3(center.x - 16, 14.5, center.z + 20)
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
      desiredCam.current.set(tgt.x, focus ? 24 : 38, tgt.z + 1.4);
    } else if (focus) {
      desiredCam.current.set(tgt.x - 6.8, 7.6, tgt.z + 8.8);
    } else {
      desiredCam.current.set(tgt.x - 16, 14.5, tgt.z + 20);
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
      // Majestic slow sweeping flyover of the live Shattered Teeth battlefield
      const t = reduced ? 0.4 : state.clock.elapsedTime * 0.085;
      const rad = 22;
      const cx = center.x + 2 + Math.cos(t) * rad * 0.9;
      const cz = center.z + Math.sin(t) * rad * 0.72 + 4;
      const cy = 11.5 + Math.sin(t * 1.4) * 2.4;
      camera.position.set(cx, cy, cz);
      camera.lookAt(center.x + 4, 2.2, center.z);
      return;
    }

    if (animating.current && controls) {
      const step = reduced ? 1 : Math.min(1, delta * 5.2);
      camera.position.lerp(desiredCam.current, step);
      controls.target.lerp(desiredTarget.current, step);
      controls.update();
      if (
        camera.position.distanceTo(desiredCam.current) < 0.08 &&
        controls.target.distanceTo(desiredTarget.current) < 0.08
      ) {
        animating.current = false;
      }
    }

    // Keyboard pan
    if (controls && !animating.current) {
      const k = keys.current;
      const panSpeed = delta * 18;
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
        const right = new THREE.Vector3().crossVectors(forward, THREE.Object3D.DEFAULT_UP).normalize();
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
      camera.position.x += (Math.sin(state.clock.elapsedTime * 55) * amt) * 0.35;
      camera.position.y += (Math.cos(state.clock.elapsedTime * 48) * amt) * 0.25;
      shakeEnergy.current = Math.max(0, shakeEnergy.current - delta * 1.6);
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enabled={!titleMode}
      target={center}
      maxPolarAngle={Math.PI / 2.25}
      minPolarAngle={0.14}
      minDistance={6}
      maxDistance={68}
      enableDamping={!reduced}
      dampingFactor={0.08}
      onStart={() => {
        animating.current = false;
      }}
    />
  );
}
