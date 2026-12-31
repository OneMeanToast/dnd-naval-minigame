'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Hex } from '@/game/types';
import { place } from './layout';

/**
 * `soft` asks are the game following the action. They give way to a player who is steering the
 * camera, and do nothing when the spot is already comfortably in view.
 */
export type CameraAsk = { hex: Hex; stamp: number; distance?: number; soft?: boolean };
export type CameraNudge = 'in' | 'out' | 'left' | 'right' | 'chart';

/** What the camera sees, shared with the minimap without going through React. */
export const view = {
  corners: [] as { x: number; z: number }[],
  /** Set by the minimap to slide the view straight to a spot. */
  go: null as null | ((x: number, z: number) => void),
  nudge: null as null | ((n: CameraNudge) => void),
};

const NEAREST = 11;
const STEEP = 0.02;
const SHALLOW = 1.32;
const REST = { yaw: -0.7, tilt: 0.88, distance: 33 };
const TOUCHING = 2500;
const clamp = THREE.MathUtils.clamp;

/** The camera looks at a point on the water from a distance, a compass yaw and a tilt. */
type Pose = { x: number; z: number; distance: number; yaw: number; tilt: number };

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
  const { camera, size, gl } = useThree();
  const lens = camera as THREE.PerspectiveCamera;
  // `want` is where the player has asked to be; `now` chases it, which is what makes it smooth
  const want = useRef<Pose>(null!);
  const now = useRef<Pose>(null!);
  const start = useMemo(() => {
    const p = place(home);
    return { x: p.x + 7, z: p.z - 1, ...REST };
    // Only a new battle re-homes the camera.
  }, [bounds.maxX, title]);
  if (!want.current) {
    want.current = { ...start };
    now.current = { ...start };
  }
  const held = useRef(new Set<string>());
  const touched = useRef(0);
  const grabbed = useRef(false);
  const drift = useRef({ x: 0, z: 0 });
  const before = useRef<Pose | null>(null);
  /** 0 is the player's own tilt, 1 is straight down. */
  const lean = useRef(0);

  const limit = useMemo(() => {
    // Far enough back to see the whole chart, whatever the shape of the window
    const half = Math.tan(THREE.MathUtils.degToRad(lens.fov / 2));
    const aspect = size.width / Math.max(1, size.height);
    return Math.max(70, 1.08 * Math.max(bounds.maxX / aspect, bounds.maxZ * 1.25) * (0.5 / half));
  }, [lens, size, bounds.maxX, bounds.maxZ]);

  /** Pulling back tips the view toward straight down, so the wide view reads as a chart. */
  const tiltAt = (p: Pose) => {
    const far = THREE.MathUtils.smoothstep(p.distance, 70, Math.max(150, limit * 0.8));
    const own = THREE.MathUtils.lerp(p.tilt, Math.min(p.tilt, 0.22), far);
    return clamp(THREE.MathUtils.lerp(own, STEEP, lean.current), STEEP, SHALLOW);
  };
  const settle = (p: Pose) => {
    p.distance = clamp(p.distance, NEAREST, limit);
    p.x = clamp(p.x, -4, bounds.maxX + 6);
    p.z = clamp(p.z, -4, bounds.maxZ + 4);
    p.tilt = clamp(p.tilt, 0.12, SHALLOW);
  };
  const aim = (p: Pose) => {
    const tilt = tiltAt(p);
    camera.position.set(
      p.x + Math.sin(p.yaw) * Math.sin(tilt) * p.distance,
      Math.cos(tilt) * p.distance,
      p.z + Math.cos(p.yaw) * Math.sin(tilt) * p.distance,
    );
    camera.up.set(0, 1, 0);
    camera.lookAt(p.x, 0, p.z);
    camera.updateMatrixWorld();
  };
  /** The spot on the water under a screen position, as seen from a given pose. */
  const under = (p: Pose, x: number, y: number) => {
    const box = gl.domElement.getBoundingClientRect();
    aim(p);
    ray.setFromCamera(
      new THREE.Vector2(((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2),
      camera,
    );
    const hit = ray.ray.intersectPlane(water, new THREE.Vector3());
    aim(now.current);
    // Near the horizon the water runs away to infinity; keep drags sane
    return hit && Math.hypot(hit.x - p.x, hit.z - p.z) < p.distance * 4 ? hit : null;
  };
  /** Zooms while whatever is under the pointer stays under the pointer. */
  const zoom = (factor: number, x?: number, y?: number) => {
    const w = want.current;
    const anchor = x === undefined ? null : under(w, x, y!);
    w.distance = clamp(w.distance * factor, NEAREST, limit);
    const after = anchor && under(w, x!, y!);
    if (after) {
      w.x += anchor.x - after.x;
      w.z += anchor.z - after.z;
    }
    settle(w);
  };

  useEffect(() => {
    want.current = { ...start };
    now.current = { ...start };
    if (title) lens.clearViewOffset();
  }, [start, title, lens]);

  // The command deck covers the bottom of the screen, so aim at the middle of what is left
  useEffect(() => {
    if (title) lens.clearViewOffset();
    else lens.setViewOffset(size.width, size.height, 0, size.height * 0.1, size.width, size.height);
  }, [lens, size, title]);

  useEffect(() => {
    if (!ask) return;
    const p = place(ask.hex);
    if (ask.soft) {
      if (grabbed.current || performance.now() - touched.current < TOUCHING) return;
      const at = new THREE.Vector3(p.x, 0, p.z).project(camera);
      if (Math.abs(at.x) < 0.5 && at.y > -0.35 && at.y < 0.6) return;
    }
    before.current = null;
    drift.current = { x: 0, z: 0 };
    want.current.x = p.x;
    want.current.z = p.z;
    if (ask.distance) want.current.distance = ask.distance;
    else if (!ask.soft && want.current.distance > 110) want.current.distance = 60;
    settle(want.current);
  }, [ask]);

  useEffect(() => {
    if (title) return;
    const el = gl.domElement;
    const pointers = new Map<number, { x: number; y: number }>();
    let mode: 'pan' | 'turn' | 'pinch' | null = null;
    let grip: THREE.Vector3 | null = null;
    let from = { x: 0, y: 0 };
    let moved = false;
    let pinch = { gap: 0, angle: 0, x: 0, y: 0 };
    let trail: { t: number; x: number; z: number }[] = [];
    const touch = () => (touched.current = performance.now());
    const measure = () => {
      const [a, b] = [...pointers.values()];
      return {
        gap: Math.hypot(a.x - b.x, a.y - b.y),
        angle: Math.atan2(b.y - a.y, b.x - a.x),
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
      };
    };
    const catchHold = (x: number, y: number) => {
      want.current = { ...now.current };
      drift.current = { x: 0, z: 0 };
      grip = under(now.current, x, y);
      trail = [];
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button > 2) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      from = { x: e.clientX, y: e.clientY };
      moved = false;
      grabbed.current = true;
      touch();
      if (pointers.size === 2) {
        mode = 'pinch';
        pinch = measure();
        catchHold(pinch.x, pinch.y);
      } else if (pointers.size === 1) {
        mode = e.button === 0 && !e.shiftKey ? 'pan' : 'turn';
        if (mode === 'pan') catchHold(e.clientX, e.clientY);
      }
      before.current = null;
    };
    const move = (e: PointerEvent) => {
      const was = pointers.get(e.pointerId);
      if (!was) return;
      if (!moved && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 5) return;
      if (!moved) {
        moved = true;
        el.setPointerCapture(e.pointerId);
        el.style.cursor = mode === 'turn' ? 'move' : 'grabbing';
      }
      const dx = e.clientX - was.x;
      const dy = e.clientY - was.y;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      touch();
      const w = want.current;
      if (mode === 'turn') {
        w.yaw -= dx * 0.0055;
        w.tilt -= dy * 0.0045;
        settle(w);
        return;
      }
      let at = { x: e.clientX, y: e.clientY };
      if (mode === 'pinch' && pointers.size === 2) {
        const next = measure();
        w.distance = clamp((w.distance * pinch.gap) / Math.max(1, next.gap), NEAREST, limit);
        w.yaw += Math.atan2(Math.sin(next.angle - pinch.angle), Math.cos(next.angle - pinch.angle));
        pinch = next;
        at = next;
      }
      // Hold the grabbed water under the hand, exactly
      const here = grip && under(w, at.x, at.y);
      if (here) {
        w.x += grip!.x - here.x;
        w.z += grip!.z - here.z;
        settle(w);
        Object.assign(now.current, w);
        trail = [
          ...trail.filter((p) => performance.now() - p.t < 90),
          { t: performance.now(), x: w.x, z: w.z },
        ];
      }
    };
    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      touch();
      el.style.cursor = '';
      if (pointers.size === 1) {
        // One finger lifted from a pinch: carry on panning with the other
        const [p] = pointers.values();
        mode = 'pan';
        catchHold(p.x, p.y);
        return;
      }
      if (mode === 'pan' && moved && trail.length > 1) {
        const a = trail[0];
        const b = trail.at(-1)!;
        const dt = Math.max(16, b.t - a.t) / 1000;
        if (performance.now() - b.t < 60)
          drift.current = { x: (b.x - a.x) / dt, z: (b.z - a.z) / dt };
      }
      mode = null;
      grabbed.current = false;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      touch();
      before.current = null;
      drift.current = { x: 0, z: 0 };
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 300 : 1;
      // A sideways swipe on a trackpad slides; everything else zooms toward the pointer
      if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.2) {
        const w = want.current;
        const step = e.deltaX * unit * w.distance * 0.0011;
        w.x += Math.cos(w.yaw) * step;
        w.z -= Math.sin(w.yaw) * step;
        settle(w);
        return;
      }
      const d = clamp(e.deltaY * unit, -240, 240);
      zoom(Math.exp(d * (e.ctrlKey ? 0.009 : 0.0016)), e.clientX, e.clientY);
    };
    const menu = (e: Event) => e.preventDefault();
    el.addEventListener('pointerdown', down);
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('contextmenu', menu);

    const typing = (e: KeyboardEvent) =>
      /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName);
    const press = (e: KeyboardEvent) => {
      if (!typing(e) && !e.metaKey && !e.ctrlKey && !e.altKey)
        held.current.add(e.key.toLowerCase());
    };
    const lift = (e: KeyboardEvent) => held.current.delete(e.key.toLowerCase());
    const clear = () => held.current.clear();
    addEventListener('keydown', press);
    addEventListener('keyup', lift);
    addEventListener('blur', clear);

    view.go = (x, z) => {
      touch();
      before.current = null;
      drift.current = { x: 0, z: 0 };
      want.current.x = x;
      want.current.z = z;
      settle(want.current);
    };
    view.nudge = (n) => {
      touch();
      drift.current = { x: 0, z: 0 };
      if (n === 'chart') {
        // Out to the whole chart, and back to exactly where you were
        if (before.current) {
          want.current = before.current;
          before.current = null;
        } else {
          before.current = { ...want.current };
          const w = want.current;
          Object.assign(w, { x: bounds.maxX / 2, z: bounds.maxZ / 2, distance: limit });
          w.yaw = Math.round(w.yaw / (Math.PI * 2)) * Math.PI * 2;
        }
        return;
      }
      before.current = null;
      if (n === 'in') zoom(0.65);
      if (n === 'out') zoom(1 / 0.65);
      if (n === 'left') want.current.yaw += Math.PI / 6;
      if (n === 'right') want.current.yaw -= Math.PI / 6;
    };
    return () => {
      el.removeEventListener('pointerdown', down);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('contextmenu', menu);
      removeEventListener('keydown', press);
      removeEventListener('keyup', lift);
      removeEventListener('blur', clear);
      view.go = view.nudge = null;
    };
  }, [gl, title, limit, bounds.maxX, bounds.maxZ]);

  const marked = useRef(0);
  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    if (title) {
      const a = still ? 0.35 : 0.35 + Math.sin(clock.elapsedTime * 0.05) * 0.22;
      const p = place(home);
      const x = p.x + 9;
      const z = p.z - 2;
      camera.position.set(x - Math.cos(a) * 19, 7.2, z + Math.sin(a) * 24 + 4);
      camera.lookAt(x + 3, 2.6, z);
      return;
    }
    const w = want.current;
    const n = now.current;
    const k = held.current;
    if (k.size) {
      const on = (...keys: string[]) => keys.some((x) => k.has(x));
      const ahead = Number(on('w', 'arrowup')) - Number(on('s', 'arrowdown'));
      const side = Number(on('d', 'arrowright')) - Number(on('a', 'arrowleft'));
      const spin = Number(on('q')) - Number(on('e'));
      const pull = Number(on('-', '_', 'pagedown')) - Number(on('=', '+', 'pageup'));
      if (ahead || side) {
        const v = ((on('shift') ? 2 : 1) * dt * w.distance * 0.95) / Math.hypot(ahead, side);
        w.x += (Math.cos(w.yaw) * side - Math.sin(w.yaw) * ahead) * v;
        w.z += (-Math.sin(w.yaw) * side - Math.cos(w.yaw) * ahead) * v;
      }
      w.yaw += spin * dt * 1.7;
      if (pull) w.distance *= Math.exp(pull * dt * 1.6);
      if (ahead || side || spin || pull) {
        touched.current = performance.now();
        before.current = null;
        drift.current = { x: 0, z: 0 };
        settle(w);
      }
    }
    // A flick of the wrist keeps the chart sliding for a moment
    const d = drift.current;
    if (!grabbed.current && (Math.abs(d.x) > 0.5 || Math.abs(d.z) > 0.5)) {
      w.x += d.x * dt;
      w.z += d.z * dt;
      const fade = still ? 0 : Math.exp(-dt * 4.5);
      drift.current = { x: d.x * fade, z: d.z * fade };
      settle(w);
    }
    const ease = still ? 1 : 1 - Math.exp(-dt * 9);
    n.x += (w.x - n.x) * ease;
    n.z += (w.z - n.z) * ease;
    n.distance *= Math.exp(Math.log(w.distance / n.distance) * ease);
    n.yaw += (w.yaw - n.yaw) * ease;
    n.tilt += (w.tilt - n.tilt) * ease;
    lean.current += ((top ? 1 : 0) - lean.current) * ease;
    aim(n);
    if (clock.elapsedTime - marked.current > 0.08) {
      marked.current = clock.elapsedTime;
      view.corners = [
        [-1, 1],
        [1, 1],
        [1, -1],
        [-1, -1],
      ].map(([x, y]) => {
        ray.setFromCamera(new THREE.Vector2(x, y), camera);
        const v = ray.ray.direction;
        const far = Math.min(v.y < -0.01 ? -camera.position.y / v.y : 1e9, n.distance * 3);
        return { x: camera.position.x + v.x * far, z: camera.position.z + v.z * far };
      });
    }
  });
  return null;
}
const ray = new THREE.Raycaster();
const water = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
