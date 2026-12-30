'use client';
import { useMemo, useRef } from 'react';
import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { hash, place } from './layout';
import { Fx } from './types';

const ball = new THREE.IcosahedronGeometry(0.2, 0);
const puff = new THREE.IcosahedronGeometry(0.42, 1);
const shard = new THREE.TetrahedronGeometry(0.16);
const column = new THREE.CylinderGeometry(0.16, 0.42, 1, 6).translate(0, 0.5, 0);
const drop = new THREE.OctahedronGeometry(0.1);
const glow = (color: string, k = 2.2) =>
  new THREE.MeshBasicMaterial({
    color: new THREE.Color(color).multiplyScalar(k),
    toneMapped: false,
    transparent: true,
  });
const ember = glow('#ffb35a', 2.6);
const violet = glow('#a98cff');
const amber = glow('#ff8a45');
const smoke = new THREE.MeshStandardMaterial({
  color: '#d9d3df',
  flatShading: true,
  transparent: true,
  opacity: 0.8,
});
const soot = new THREE.MeshStandardMaterial({ color: '#2a2430', flatShading: true });
const spray = new THREE.MeshStandardMaterial({
  color: '#dcf5f2',
  flatShading: true,
  emissive: '#5f9a9a',
  emissiveIntensity: 0.4,
});

/** Fires once and hides itself; `t` runs from 0 to the end in seconds. */
function useClock(still: boolean, step: (t: number) => void) {
  const start = useRef<number | null>(null);
  useFrame(({ clock }) => {
    start.current ??= clock.elapsedTime;
    step(still ? 9 : clock.elapsedTime - start.current);
  });
}

function Volley({ fx, still }: { fx: Fx; still: boolean }) {
  const group = useRef<THREE.Group>(null);
  const plan = useMemo(() => {
    const a = place(fx.from);
    const b = place(fx.to);
    const dir = new THREE.Vector3(b.x - a.x, 0, b.z - a.z);
    const dist = dir.length();
    dir.normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    return {
      a: new THREE.Vector3(a.x, 0.5, a.z),
      b: new THREE.Vector3(b.x, 0.5, b.z),
      dir,
      side,
      dist,
    };
  }, [fx]);
  const shots = 7;
  const flight = 0.45 + plan.dist * 0.028;
  useClock(still, (t) => {
    const g = group.current;
    if (!g) return;
    g.children.forEach((c, i) => {
      const n = i % shots;
      const layer = Math.floor(i / shots);
      const delay = n * 0.06;
      const spread = (n - 3) * 0.2;
      const muzzle = plan.a
        .clone()
        .addScaledVector(plan.side, spread)
        .addScaledVector(plan.dir, 0.7);
      const miss = fx.hit ? 0 : 1.3 + hash(n, fx.id) * 1.2;
      const land = plan.b
        .clone()
        .addScaledVector(plan.side, spread * 0.8 + (fx.hit ? 0 : (hash(n, 2) - 0.5) * 2))
        .addScaledVector(plan.dir, miss);
      if (layer === 0) {
        const k = (t - delay) / flight;
        c.visible = k > 0 && k < 1;
        c.position.lerpVectors(muzzle, land, k);
        c.position.y += Math.sin(Math.PI * k) * (0.7 + plan.dist * 0.11);
      } else if (layer === 1) {
        const k = (t - delay) / 1.5;
        c.visible = k > 0 && k < 1;
        c.position.copy(muzzle).addScaledVector(plan.dir, 0.3 + k * 1.1);
        c.position.y += k * 0.8;
        c.scale.setScalar(Math.sin(Math.PI * Math.min(1, k + 0.12)) * 2.1);
      } else if (layer === 2) {
        const k = (t - delay) / 0.13;
        c.visible = k > 0 && k < 1;
        c.position.copy(muzzle);
        c.scale.setScalar(4.6 * (1 - k) + 0.8);
      } else {
        const k = (t - delay - flight) / (fx.hit ? 0.85 : 0.7);
        c.visible = k > 0 && k < 1;
        const a = layer * 2.1 + n * 1.7;
        const out = k * (0.8 + hash(n, layer) * 2);
        c.position.copy(land);
        c.position.x += Math.cos(a) * out;
        c.position.z += Math.sin(a) * out;
        c.position.y += (fx.hit ? 3.4 : 4.2) * k * (1.5 - k * 1.5) * (0.6 + hash(layer, n));
        c.rotation.set(k * 9, a, k * 5);
        c.scale.setScalar((fx.big ? 3 : 2.1) * (1 - k * 0.8));
      }
    });
  });
  return (
    <>
      <group ref={group}>
        {Array.from({ length: shots * 7 }, (_, i) => {
          const layer = Math.floor(i / shots);
          return (
            <mesh
              key={i}
              visible={false}
              geometry={
                layer === 0 ? ball : layer === 1 ? puff : layer === 2 ? ball : fx.hit ? shard : drop
              }
              material={
                layer === 0
                  ? fx.friendly
                    ? violet
                    : amber
                  : layer === 1
                    ? smoke
                    : layer === 2
                      ? ember
                      : fx.hit
                        ? layer % 2
                          ? ember
                          : soot
                        : spray
              }
            />
          );
        })}
      </group>
      <Impact fx={fx} still={still} after={flight + 0.1} />
    </>
  );
}

/** What the shot does when it lands: a fireball and shock ring, or tall columns of water. */
function Impact({ fx, still, after }: { fx: Fx; still: boolean; after: number }) {
  const fire = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const water = useRef<THREE.Group>(null);
  const a = place(fx.from);
  const b = place(fx.to);
  const flash = useMemo(() => glow('#ffc36b', 2.4), []);
  const wave = useMemo(() => glow(fx.hit ? '#ffd9a0' : '#e8fffb', 1.2), [fx.hit]);
  const heading = Math.atan2(b.z - a.z, b.x - a.x);
  const size = fx.big ? 1.6 : 1;
  useClock(still, (t) => {
    fire.current?.children.forEach((c, i) => {
      const k = (t - after - i * 0.11) / 0.55;
      c.visible = k > 0 && k < 1;
      c.scale.setScalar(size * Math.sin(Math.PI * Math.min(1, k * 0.8 + 0.2)) * (2.4 - i * 0.25));
    });
    const r = (t - after) / 0.9;
    if (ring.current) {
      ring.current.visible = r > 0 && r < 1;
      ring.current.scale.setScalar(size * (0.5 + r * 2.2));
      wave.opacity = Math.max(0, 0.9 * (1 - r));
    }
    water.current?.children.forEach((c, i) => {
      const k = (t - after - i * 0.09) / 0.95;
      c.visible = k > 0 && k < 1;
      const h = Math.sin(Math.PI * Math.sqrt(Math.max(0, k)));
      c.scale.set(0.5 + k * 0.4, Math.max(0.01, h * (2.2 + hash(i, 5) * 1.4)), 0.5 + k * 0.4);
    });
  });
  return (
    <group position={[b.x, 0, b.z]}>
      {fx.hit && (
        <group ref={fire}>
          {[0, 1, 2, 3].map((i) => (
            <mesh
              key={i}
              visible={false}
              geometry={puff}
              material={i === 3 ? soot : i % 2 ? amber : flash}
              position={[(hash(i, 4) - 0.5) * 1.3, 0.7 + i * 0.28, (hash(i, 9) - 0.5) * 1.3]}
            />
          ))}
        </group>
      )}
      {!fx.hit && (
        <group ref={water} rotation-y={-heading}>
          {[0, 1, 2, 3, 4].map((i) => (
            <mesh
              key={i}
              visible={false}
              geometry={column}
              material={spray}
              position={[1.2 + hash(i, 3) * 1.5, 0, (i - 2) * 0.7]}
            />
          ))}
        </group>
      )}
      <mesh ref={ring} visible={false} rotation-x={Math.PI / 2} position-y={0.3} material={wave}>
        <torusGeometry args={[1, 0.07, 4, 24]} />
      </mesh>
    </group>
  );
}

function Lance({ fx, still }: { fx: Fx; still: boolean }) {
  const beam = useRef<THREE.Mesh>(null);
  const burst = useRef<THREE.Group>(null);
  const a = place(fx.from);
  const b = place(fx.to);
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  useClock(still, (t) => {
    if (beam.current) {
      const w =
        t < 0.35
          ? t * 0.12
          : t < 0.95
            ? 0.16 + Math.sin(t * 60) * 0.04
            : Math.max(0, 0.16 - (t - 0.95) * 0.5);
      beam.current.scale.set(w, 1, w);
      beam.current.visible = w > 0.001 && t < 2;
    }
    burst.current?.children.forEach((c, i) => {
      const k = (t - 0.35) / 1;
      c.visible = k > 0 && k < 1;
      const an = i * 2.4;
      c.position.set(
        Math.cos(an) * k * (1 + hash(i) * 1.6),
        0.7 + k * (1 - k) * 5 * hash(i, 3),
        Math.sin(an) * k * (1 + hash(i) * 1.6),
      );
      c.scale.setScalar((1 - k) * 1.6);
      c.rotation.set(k * 8, i, 0);
    });
  });
  return (
    <group>
      <group
        position={[(a.x + b.x) / 2, 1, (a.z + b.z) / 2]}
        rotation-y={Math.atan2(-(b.z - a.z), b.x - a.x)}
      >
        <mesh ref={beam} rotation-z={Math.PI / 2} material={fx.friendly ? violet : amber}>
          <cylinderGeometry args={[1, 1, len, 8]} />
        </mesh>
      </group>
      {fx.kind === 'lance' && <Impact fx={fx} still={still} after={0.35} />}
      <group ref={burst} position={[b.x, 0, b.z]}>
        {Array.from({ length: 16 }, (_, i) => (
          <mesh key={i} geometry={shard} material={i % 2 ? ember : fx.friendly ? violet : amber} />
        ))}
      </group>
    </group>
  );
}

const TINT: Record<string, string> = {
  pulse: '#ff7af0',
  ward: '#8fb4ff',
  mend: '#8dffc0',
  veil: '#a992d8',
  blink: '#d8a0ff',
  leviathan: '#7fe8d8',
};
function Halo({ fx, still }: { fx: Fx; still: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const mat = useMemo(() => glow(TINT[fx.kind] ?? '#ffffff', 1.7), [fx.kind]);
  const b = place(fx.to);
  const a = place(fx.from);
  useClock(still, (t) => {
    ref.current?.children.forEach((c, i) => {
      const k = (t - i * 0.16) / 1.1;
      c.visible = k > 0 && k < 1;
      c.scale.setScalar(0.4 + k * 1.7);
      c.position.y = 0.4 + k * 2;
    });
    mat.opacity = Math.max(0, 1 - t / 1.5);
  });
  return (
    <>
      <group ref={ref} position={[b.x, 0, b.z]}>
        {[0, 1, 2].map((i) => (
          <mesh key={i} rotation-x={Math.PI / 2} material={mat}>
            <torusGeometry args={[1, 0.05, 4, 6]} />
          </mesh>
        ))}
      </group>
      {fx.kind === 'pulse' && <Lance fx={{ ...fx, friendly: true }} still={still} />}
      {fx.kind === 'blink' && (
        <mesh position={[a.x, 1, a.z]} material={mat}>
          <cylinderGeometry args={[0.1, 0.9, 3, 6, 1, true]} />
        </mesh>
      )}
    </>
  );
}

const hide = new THREE.MeshStandardMaterial({
  color: '#28535a',
  flatShading: true,
  roughness: 0.4,
  emissive: '#0d3a3f',
  emissiveIntensity: 0.6,
});
function Leviathan({ fx, still }: { fx: Fx; still: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const b = place(fx.to);
  useClock(still, (t) => {
    const g = ref.current;
    if (!g) return;
    const rise = Math.sin(Math.PI * Math.min(1, t / 2.3));
    g.visible = t < 2.3;
    g.children.forEach((arm, i) => {
      arm.children.forEach((seg, j) => {
        const curl = rise * (0.5 + j * 0.13);
        const a = i * 1.256;
        const r = 1.9 - Math.sin(curl * 1.6) * (j / 7) * 1.7;
        seg.position.set(Math.cos(a) * r, -0.8 + rise * j * 0.62, Math.sin(a) * r);
        seg.scale.setScalar(0.42 - j * 0.045);
      });
    });
  });
  return (
    <group ref={ref} position={[b.x, 0, b.z]}>
      {[0, 1, 2, 3, 4].map((i) => (
        <group key={i}>
          {Array.from({ length: 8 }, (_, j) => (
            <mesh key={j} geometry={puff} material={hide} castShadow scale={0.4} />
          ))}
        </group>
      ))}
    </group>
  );
}

export function Effects({ queue, still }: { queue: Fx[]; still: boolean }) {
  return queue.map((fx) => {
    const p = place(fx.to);
    return (
      <group key={fx.id}>
        {fx.kind === 'volley' ? (
          <Volley fx={fx} still={still} />
        ) : fx.kind === 'lance' ? (
          <Lance fx={fx} still={still} />
        ) : (
          <Halo fx={fx} still={still} />
        )}
        {fx.kind === 'leviathan' && <Leviathan fx={fx} still={still} />}
        {fx.text && (
          <Html
            center
            position={[p.x, 3.1, p.z]}
            zIndexRange={[30, 21]}
            style={{ pointerEvents: 'none' }}
          >
            <div
              className={`hit ${fx.hit ? '' : 'miss'} ${fx.big ? 'big' : ''}`}
              style={{ animationDelay: fx.kind === 'volley' ? '.75s' : '.3s' }}
            >
              {fx.text}
            </div>
          </Html>
        )}
      </group>
    );
  });
}
