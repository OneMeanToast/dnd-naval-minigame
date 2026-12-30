'use client';
import { useEffect, useRef } from 'react';
import { MapControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { MapControls as Controls } from 'three-stdlib';
import { Hex } from '@/game/types';
import { place } from './layout';

export type CameraAsk = { hex: Hex; stamp: number; distance?: number };

/** Free orbit/pan/zoom, plus smooth glides whenever the interface asks to look somewhere. */
export function Camera({
  home,
  ask,
  bounds,
  title,
  top,
  still,
}: {
  home: Hex;
  ask: CameraAsk | null;
  bounds: { maxX: number; maxZ: number };
  title: boolean;
  top: boolean;
  still: boolean;
}) {
  const controls = useRef<Controls>(null);
  const { camera, size } = useThree();
  const glide = useRef<{ target: THREE.Vector3; distance: number | null } | null>(null);
  const held = useRef(new Set<string>());

  useEffect(() => {
    const p = place(home);
    const target = title
      ? new THREE.Vector3(p.x + 9, 0, p.z - 2)
      : new THREE.Vector3(p.x + 7, 0, p.z - 1);
    // Looking east-north-east, so the Astrolabe always sits ahead of the fleet
    const offset = title ? new THREE.Vector3(-15, 7.5, 13) : new THREE.Vector3(-17, 21, 20);
    camera.position.copy(target).add(offset);
    controls.current?.target.copy(target);
    controls.current?.update();
    glide.current = null;
    // Only a new battle re-homes the camera.
  }, [title, bounds.maxX]);

  // The command deck covers the bottom of the screen, so aim at the middle of what is left
  useEffect(() => {
    const lens = camera as THREE.PerspectiveCamera;
    if (title) lens.clearViewOffset();
    else lens.setViewOffset(size.width, size.height, 0, size.height * 0.1, size.width, size.height);
  }, [camera, size, title]);

  useEffect(() => {
    if (!ask) return;
    const p = place(ask.hex);
    glide.current = { target: new THREE.Vector3(p.x, 0, p.z), distance: ask.distance ?? null };
  }, [ask]);

  useEffect(() => {
    const c = controls.current;
    if (!c || title) return;
    const dist = camera.position.distanceTo(c.target);
    const dir = camera.position.clone().sub(c.target);
    const yaw = Math.atan2(dir.x, dir.z);
    const tilt = top ? 0.02 : 0.88;
    camera.position
      .copy(c.target)
      .add(
        new THREE.Vector3(
          Math.sin(yaw) * Math.sin(tilt),
          Math.cos(tilt),
          Math.cos(yaw) * Math.sin(tilt),
        ).multiplyScalar(top ? Math.max(dist, 42) : dist),
      );
    c.update();
  }, [top]);

  useEffect(() => {
    const typing = (e: KeyboardEvent) =>
      /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName);
    const down = (e: KeyboardEvent) => {
      if (!typing(e) && !e.metaKey && !e.ctrlKey) held.current.add(e.key.toLowerCase());
    };
    const up = (e: KeyboardEvent) => held.current.delete(e.key.toLowerCase());
    const clear = () => held.current.clear();
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    addEventListener('blur', clear);
    return () => {
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
      removeEventListener('blur', clear);
    };
  }, []);

  useFrame(({ clock }, rawDt) => {
    const c = controls.current;
    if (!c) return;
    const dt = Math.min(rawDt, 0.1);
    if (title) {
      if (!still) {
        const a = 0.35 + Math.sin(clock.elapsedTime * 0.05) * 0.22;
        camera.position.set(c.target.x - Math.cos(a) * 19, 7.2, c.target.z + Math.sin(a) * 24 + 4);
        camera.lookAt(c.target.x + 3, 2.6, c.target.z);
      }
      return;
    }
    const k = held.current;
    if (k.size) {
      const dir = new THREE.Vector3().subVectors(c.target, camera.position).setY(0).normalize();
      if (!dir.lengthSq()) dir.set(0, 0, -1);
      const side = new THREE.Vector3(-dir.z, 0, dir.x);
      const v = new THREE.Vector3();
      if (k.has('w') || k.has('arrowup')) v.add(dir);
      if (k.has('s') || k.has('arrowdown')) v.sub(dir);
      if (k.has('d') || k.has('arrowright')) v.add(side);
      if (k.has('a') || k.has('arrowleft')) v.sub(side);
      if (v.lengthSq()) {
        v.normalize().multiplyScalar(dt * camera.position.distanceTo(c.target) * 0.9);
        c.target.add(v);
        camera.position.add(v);
        glide.current = null;
      }
      const spin = (k.has('q') ? 1 : 0) - (k.has('e') ? 1 : 0);
      if (spin)
        camera.position
          .sub(c.target)
          .applyAxisAngle(new THREE.Vector3(0, 1, 0), spin * dt * 1.6)
          .add(c.target);
    }
    if (glide.current) {
      const step = still ? 1 : 1 - Math.exp(-dt * 4.2);
      const move = glide.current.target.clone().sub(c.target).multiplyScalar(step);
      c.target.add(move);
      camera.position.add(move);
      if (glide.current.distance) {
        const off = camera.position.clone().sub(c.target);
        off.setLength(THREE.MathUtils.lerp(off.length(), glide.current.distance, step));
        camera.position.copy(c.target).add(off);
      }
      if (c.target.distanceTo(glide.current.target) < 0.05) glide.current = null;
    }
    const x = THREE.MathUtils.clamp(c.target.x, -4, bounds.maxX + 6);
    const z = THREE.MathUtils.clamp(c.target.z, -4, bounds.maxZ + 4);
    camera.position.x += x - c.target.x;
    camera.position.z += z - c.target.z;
    c.target.set(x, 0, z);
    c.update();
  });

  return (
    <MapControls
      ref={controls}
      enabled={!title}
      enableDamping
      dampingFactor={0.12}
      minDistance={9}
      maxDistance={110}
      minPolarAngle={0.01}
      maxPolarAngle={1.36}
      zoomToCursor={false}
      onStart={() => (glide.current = null)}
    />
  );
}
