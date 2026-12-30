'use client';
import { useMemo, useRef } from 'react';
import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { has } from '@/game/engine';
import { key } from '@/game/hex';
import { Formation } from '@/game/types';
import { APOTHEM, COLORS, hash, heading, HEX, place } from './layout';
import { krynCloth, shipModel } from './shipyard';
import { Fx } from './types';

const timber = new THREE.MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.72,
});
const brass = new THREE.MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.42,
  metalness: 0.35,
});
const light = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
light.color.setScalar(1.9);
const fins = new THREE.MeshStandardMaterial({
  vertexColors: true,
  side: THREE.DoubleSide,
  roughness: 0.35,
  emissive: '#ff6a1a',
  emissiveIntensity: 0.22,
});
let sails: THREE.MeshStandardMaterial | null = null;
const sailcloth = () =>
  (sails ??= new THREE.MeshStandardMaterial({
    map: krynCloth(),
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.85,
    emissive: '#5a35b8',
    emissiveIntensity: 0.32,
  }));

const baseRing = new THREE.RingGeometry(HEX * 0.79, HEX * 0.87, 6, 1, Math.PI / 6).rotateX(
  -Math.PI / 2,
);
const bowMark = (() => {
  const shape = new THREE.Shape();
  shape.moveTo(APOTHEM * 1.02, 0);
  shape.lineTo(APOTHEM * 0.74, 0.32);
  shape.lineTo(APOTHEM * 0.82, 0);
  shape.lineTo(APOTHEM * 0.74, -0.32);
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
})();
const wakeShape = (() => {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [1.2, 0, 0, -3.4, 0, 0.95, -3.4, 0, 0.45, 1.2, 0, 0, -3.4, 0, -0.45, -3.4, 0, -0.95],
      3,
    ),
  );
  return g;
})();
const wardShell = new THREE.IcosahedronGeometry(1.75, 1);
const smokeGeo = new THREE.IcosahedronGeometry(0.3, 0);
const smokeMat = new THREE.MeshStandardMaterial({
  color: '#2b2630',
  flatShading: true,
  transparent: true,
  opacity: 0.7,
});

export function Ship({
  f,
  selected,
  active,
  targetable,
  hitChance,
  still,
  speed,
  voyage,
  showLabel,
  onPick,
  onHover,
  brief,
  color: own,
  captain,
}: {
  f: Formation;
  selected: boolean;
  active: boolean;
  targetable: boolean;
  hitChance: number | null;
  still: boolean;
  speed: number;
  voyage?: { path: { q: number; r: number }[]; stamp: number };
  showLabel: boolean;
  onPick: () => void;
  onHover: (on: boolean) => void;
  /** 0 full label, 1 bars only, 2 a marker for the chart view. */
  brief: number;
  color?: string;
  captain?: string;
}) {
  const model = shipModel(f.faction, f.archetype);
  const kryn = f.faction === 'kryn';
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const wake = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const smoke = useRef<THREE.Group>(null);
  const shell = useRef<THREE.Mesh>(null);
  const dead = f.hull <= 0;
  const seed = hash(f.id.charCodeAt(2), f.id.charCodeAt(0)) * 10;
  const color = own ?? (kryn ? COLORS.kryn : COLORS.concordance);

  const pose = useRef<{
    at: THREE.Vector3;
    turn: number;
    sunk: number;
    curve: THREE.CatmullRomCurve3 | null;
    t: number;
    stamp: number;
    hex: string;
  }>(null!);
  if (!pose.current) {
    const p = place(f.position);
    pose.current = {
      at: new THREE.Vector3(p.x, 0, p.z),
      turn: heading(f.facing),
      sunk: dead ? 1 : 0,
      curve: null,
      t: 1,
      stamp: voyage?.stamp ?? 0,
      hex: key(f.position),
    };
  }
  const ringMat = useMemo(
    () => new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }),
    [color],
  );
  const wakeMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#dff6f4',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    [],
  );
  const shellMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: kryn ? '#9ab4ff' : '#ffb27a',
        wireframe: true,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
      }),
    [kryn],
  );

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const p = pose.current;
    const g = root.current;
    if (!g || !body.current) return;
    const goal = place(f.position);
    if (p.hex !== key(f.position)) {
      p.hex = key(f.position);
      const fresh = voyage && voyage.stamp !== p.stamp && key(voyage.path.at(-1)!) === p.hex;
      if (voyage) p.stamp = voyage.stamp;
      if (fresh && !still) {
        const points = [
          p.at.clone(),
          ...voyage.path.map((h) => {
            const q = place(h);
            return new THREE.Vector3(q.x, 0, q.z);
          }),
        ];
        p.curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
        p.t = 0;
      } else {
        p.curve = null;
        p.at.set(goal.x, 0, goal.z);
      }
    }
    let moving = 0;
    let want = heading(f.facing);
    if (p.curve) {
      p.t = Math.min(1, p.t + (dt * speed * 5.6) / Math.max(1, p.curve.getLength()));
      const eased = p.t * p.t * (3 - 2 * p.t);
      p.curve.getPointAt(eased, p.at);
      moving = Math.sin(Math.PI * p.t);
      if (p.t < 0.97) {
        const tan = p.curve.getTangentAt(eased);
        want = Math.atan2(-tan.z, tan.x);
      }
      if (p.t >= 1) p.curve = null;
    }
    const diff = Math.atan2(Math.sin(want - p.turn), Math.cos(want - p.turn));
    p.turn += still ? diff : diff * Math.min(1, dt * 5 * speed);
    p.sunk = dead ? Math.min(1, still ? 1 : p.sunk + dt * 0.32) : 0;
    g.position.copy(p.at);
    g.rotation.y = p.turn;
    g.visible = p.sunk < 1;
    const t = still ? 0 : clock.elapsedTime;
    const b = body.current;
    if (!f.static) {
      b.position.y = 0.05 + Math.sin(t * 1.1 + seed) * 0.06 - p.sunk * 3.4;
      b.rotation.x = Math.sin(t * 0.8 + seed) * 0.045 + diff * 0.22 + p.sunk * 1.1;
      b.rotation.z = Math.sin(t * 1.05 + seed * 2) * 0.03 + moving * 0.05 + p.sunk * 0.7;
    } else b.position.y = -p.sunk * 2.2;
    wakeMat.opacity = moving * 0.55;
    if (wake.current) wake.current.visible = moving > 0.02;
    const pulse = 0.5 + 0.5 * Math.sin(t * 4);
    ringMat.opacity = dead
      ? 0
      : targetable
        ? 0.7 + pulse * 0.3
        : active
          ? 0.75 + pulse * 0.25
          : selected
            ? 0.95
            : f.activatedThisRound
              ? 0.22
              : 0.62;
    if (ring.current) ring.current.scale.setScalar(targetable ? 1.04 + pulse * 0.08 : 1);
    if (shell.current) shell.current.rotation.y = t * 0.25;
    smoke.current?.children.forEach((c, i) => {
      const life = (t * 0.4 + i * 0.25) % 1;
      c.position.set(-0.4 - life * 0.9, 0.6 + life * 2.2, Math.sin(i * 2 + t) * 0.15);
      c.scale.setScalar(0.5 + life * 1.6);
    });
  });

  const hurt = f.hull < f.maxHull * 0.5;
  const shielded = has(f, 'warded') || has(f, 'veiled');
  return (
    <group ref={root}>
      {!f.static && (
        <mesh
          ref={wake}
          geometry={wakeShape}
          material={wakeMat}
          position-y={0.16}
          visible={false}
          raycast={() => null}
        />
      )}
      <mesh
        ref={ring}
        geometry={baseRing}
        material={ringMat}
        position-y={f.static ? 1.06 : 0.3}
        raycast={() => null}
        renderOrder={2}
      />
      {!f.static && (
        <mesh
          geometry={bowMark}
          material={ringMat}
          position-y={0.31}
          raycast={() => null}
          renderOrder={2}
        />
      )}
      <group ref={body}>
        <group
          scale={f.static ? 1.05 : 1.22}
          onClick={(e) => {
            if (e.delta < 6) {
              e.stopPropagation();
              onPick();
            }
          }}
          onPointerOver={(e) => {
            e.stopPropagation();
            onHover(true);
            document.body.style.cursor = 'pointer';
          }}
          onPointerOut={() => {
            onHover(false);
            document.body.style.cursor = '';
          }}
        >
          {model.timber && (
            <mesh
              geometry={model.timber}
              material={kryn ? timber : brass}
              castShadow
              receiveShadow
            />
          )}
          {model.cloth && (
            <mesh geometry={model.cloth} material={kryn ? sailcloth() : fins} castShadow />
          )}
          {model.light && <mesh geometry={model.light} material={light} />}
        </group>
        {shielded && (
          <mesh
            ref={shell}
            geometry={wardShell}
            material={shellMat}
            position-y={0.9}
            raycast={() => null}
          />
        )}
        {hurt && !dead && (
          <group ref={smoke}>
            {[0, 1, 2, 3].map((i) => (
              <mesh key={i} geometry={smokeGeo} material={smokeMat} raycast={() => null} />
            ))}
          </group>
        )}
      </group>
      {showLabel && !dead && (
        <Html
          center
          position={[0, f.static ? -0.2 : -1.0, 0]}
          zIndexRange={[20, 0]}
          style={{ pointerEvents: 'none' }}
        >
          <div
            className={`tag ${f.faction} ${selected || active ? 'on' : ''} ${f.activatedThisRound && kryn ? 'spent' : ''} ${['', 'brief', 'speck'][brief]}`}
            style={{ '--own': color } as React.CSSProperties}
          >
            <s />
            <b>{f.name}</b>
            {captain && <span>{captain}</span>}
            <i>
              <u style={{ width: `${(100 * f.hull) / f.maxHull}%` }} />
            </i>
            <i className="sh">
              <u style={{ width: `${(100 * f.shields) / Math.max(1, f.maxShields)}%` }} />
            </i>
            {hitChance !== null && <em>{hitChance}%</em>}
          </div>
        </Html>
      )}
    </group>
  );
}

export type { Fx };
