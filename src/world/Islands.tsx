'use client';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { distance, key, neighbors, radius } from '@/game/hex';
import { GameState, Hex } from '@/game/types';
import { tileAt } from '@/game/engine';
import { APOTHEM, FAR_VIEW, HEX, hash, hexAt, noise, place } from './layout';

type Instance = {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  ry: number;
  color: THREE.Color;
};
type Scenery = {
  basalt: Instance[];
  lava: Instance[];
  pines: Instance[];
  shrubs: Instance[];
  rocks: Instance[];
  ruins: { x: number; y: number; z: number; ry: number; kind: number }[];
  plumes: { x: number; y: number; z: number }[];
};
const COLUMN = 0.4;
const c = (hex: string) => new THREE.Color(hex);
const BASALT = [c('#26232f'), c('#3a3644'), c('#544e5c'), c('#6f6672')];
const MOSS = [c('#4c6a34'), c('#6c8a3f'), c('#8ba24c')];
const SAND = c('#c9b083');
const LAVA = [c('#ff5a1f'), c('#ffb03a')];
const FOLIAGE = [c('#2c5136'), c('#3f6b3a'), c('#61853f'), c('#7d5a78')];

function clusters(hexes: Hex[]) {
  const left = new Map(hexes.map((h) => [key(h), h]));
  const groups: Hex[][] = [];
  while (left.size) {
    const [first] = left.values();
    left.delete(key(first));
    const group = [first];
    for (const h of group)
      for (const n of neighbors(h)) {
        const hit = left.get(key(n));
        if (hit) {
          left.delete(key(n));
          group.push(hit);
        }
      }
    groups.push(group);
  }
  return groups;
}

/**
 * Raises every island out of hexagonal basalt columns, the way real sea-cliffs like Staffa grow.
 * Shape depends only on which hexes are land, so shifting islands simply rebuild.
 */
function buildScenery(s: GameState): Scenery {
  const out: Scenery = {
    basalt: [],
    lava: [],
    pines: [],
    shrubs: [],
    rocks: [],
    ruins: [],
    plumes: [],
  };
  const island = s.terrain.filter((t) => t.terrain === 'volcanic_island').map((t) => t.hex);
  const forts = new Set(
    s.terrain.filter((t) => t.terrain === 'coastal_battery').map((t) => key(t.hex)),
  );
  const land = new Set([...island.map(key), ...forts]);

  clusters(island).forEach((group) => {
    const centre = group
      .map((h) => place(h))
      .reduce((a, p) => ({ x: a.x + p.x / group.length, z: a.z + p.z / group.length }), {
        x: 0,
        z: 0,
      });
    // Hexes keep their relative layout when an island drifts, so seed from size and shape
    const seed = group.length * 13.7 + group.reduce((a, h) => a + distance(h, group[0]), 0);
    const inland = (h: Hex) => neighbors(h).filter((n) => land.has(key(n))).length;
    const ranked = [...group].sort(
      (a, b) => inland(b) - inland(a) || hash(a.q - group[0].q, seed) - 0.5,
    );
    const volcano = group.length > 15;
    const peaks = ranked
      .slice(0, volcano ? 4 : Math.min(3, 1 + Math.floor(group.length / 5)))
      .map((h, i) => {
        const p = i === 0 && volcano ? centre : place(h);
        const big = i === 0;
        return {
          x: p.x + (hash(seed, i) - 0.5) * 1.2,
          z: p.z + (hash(seed, i + 9) - 0.5) * 1.2,
          height: (big ? 4.2 + Math.min(group.length, 26) * 0.16 : 2.6) + hash(seed, i + 20) * 2.2,
          reach: (volcano && big ? 6.4 : big ? 2.9 : 2) + hash(seed, i + 30),
          crater: volcano && big ? 1.7 : 0,
        };
      });
    if (volcano) out.plumes.push({ x: peaks[0].x, y: peaks[0].height * 0.72, z: peaks[0].z });
    let ruined = 0;

    const done = new Set<string>();
    for (const h of group) {
      const p = place(h);
      const sea = radius(h, 2)
        .filter((n) => !land.has(key(n)))
        .map(place);
      const n = Math.ceil(HEX / (COLUMN * 1.5)) + 1;
      const baseRow = Math.round(p.z / (COLUMN * 1.5));
      for (let row = baseRow - n; row <= baseRow + n; row++) {
        const shift = row & 1 ? 0.5 : 0;
        const step = COLUMN * Math.sqrt(3);
        const baseCol = Math.round(p.x / step - shift);
        for (let col = baseCol - n; col <= baseCol + n; col++) {
          const x = (col + shift) * step;
          const z = row * COLUMN * 1.5;
          const id = `${col},${row}`;
          if (done.has(id) || key(hexAt(x, z)) !== key(h)) continue;
          done.add(id);
          // Distance to open water, minus a ragged bite so coasts never trace the hex exactly
          const coast = Math.min(5, ...sea.map((q) => Math.hypot(q.x - x, q.z - z) - APOTHEM));
          const lx = x - centre.x;
          const lz = z - centre.z;
          const rough = noise(lx * 0.7 + seed, lz * 0.7);
          const jitter = hash(Math.round(lx * 10) + seed, Math.round(lz * 10));
          if (coast < 0.42 * rough) continue;
          let height = 0.12 + coast * 0.42 + rough * coast * 0.55 + jitter * 0.24;
          let molten = false;
          for (const peak of peaks) {
            const d = Math.hypot(x - peak.x, z - peak.z);
            const t = Math.max(0, 1 - d / peak.reach);
            const fang = peak.height * Math.pow(t, 1.55) * Math.min(1, coast / 1.1);
            height = Math.max(height, fang + jitter * 0.5 + height * 0.35);
            if (peak.crater && d < peak.crater + jitter * 0.3) {
              height = peak.height * 0.52 + jitter * 0.12;
              molten = d < peak.crater - 0.15;
            }
          }
          if (volcano && !molten) {
            // One lava flow spills from the crater to the sea
            const a = Math.atan2(z - peaks[0].z, x - peaks[0].x);
            const d = Math.hypot(x - peaks[0].x, z - peaks[0].z);
            const flow = Math.abs(Math.sin((a - 1.05 + Math.sin(d * 0.9) * 0.14) / 2)) * d;
            if (flow < 0.36 && d > peaks[0].crater) {
              molten = true;
              height *= 0.86;
            }
          }
          const color = new THREE.Color();
          const flat = height < 1.9 + rough;
          const beach = coast < 0.75 && height < 0.62 && rough > 0.42;
          if (beach) color.copy(SAND).multiplyScalar(0.85 + jitter * 0.25);
          else if (!molten && flat && coast > 0.5 && noise(lx * 0.45 + 40, lz * 0.45 + seed) > 0.36)
            color.copy(MOSS[Math.floor(jitter * 3)]);
          else
            color.copy(
              BASALT[Math.min(3, Math.floor(jitter * 2.2 + Math.max(0, height - 2) * 0.35))],
            );
          const inst = { x, z, y: -0.6, sx: 1, sy: height + 0.6, sz: 1, ry: 0, color };
          if (molten) {
            color.copy(LAVA[0]).lerp(LAVA[1], jitter);
            out.lava.push(inst);
            continue;
          }
          out.basalt.push(inst);
          const mossy = color.g > color.r * 1.15;
          if (mossy && jitter > 0.42) {
            const size = 0.6 + hash(x, z) * 0.75;
            const tree = {
              x: x + (jitter - 0.7) * 0.3,
              y: height,
              z,
              sx: size,
              sy: size,
              sz: size,
              ry: jitter * 9,
            };
            const tint = FOLIAGE[Math.floor(hash(z, x) * 3.25)]
              .clone()
              .multiplyScalar(0.8 + jitter * 0.4);
            (hash(x * 3, z) > 0.4 ? out.pines : out.shrubs).push({ ...tree, color: tint });
          } else if (mossy && !ruined && coast > 0.9 && group.length > 4 && hash(seed, 77) > 0.35) {
            ruined++;
            out.ruins.push({
              x,
              y: height,
              z,
              ry: hash(x, 5) * 6,
              kind: Math.floor(hash(seed, 3) * 3),
            });
          }
        }
      }
    }
  });

  for (const tile of s.terrain) {
    const p = place(tile.hex);
    if (tile.terrain === 'coastal_battery')
      for (let i = 0; i < 26; i++) {
        const a = i * 2.4;
        const r = Math.sqrt(i / 26) * 1.65;
        const j = hash(i, p.x);
        out.basalt.push({
          x: p.x + Math.cos(a) * r,
          z: p.z + Math.sin(a) * r,
          y: -0.6,
          sx: 1.1,
          sy: 1.5 - r * 0.38 + j * 0.2,
          sz: 1.1,
          ry: 0,
          color: BASALT[Math.floor(j * 3)].clone(),
        });
      }
    if (tile.terrain === 'reef')
      for (let i = 0; i < 8; i++) {
        const a = hash(i, p.x) * 6.3;
        const r = 0.3 + hash(i, p.z) * 1.15;
        const size = 0.22 + hash(p.x + i, p.z) * 0.42;
        out.rocks.push({
          x: p.x + Math.cos(a) * r,
          y: -0.12,
          z: p.z + Math.sin(a) * r,
          sx: size,
          sy: size * (1.2 + hash(i, 4) * 1.8),
          sz: size,
          ry: a,
          color: BASALT[1 + Math.floor(hash(i, 8) * 3)].clone(),
        });
      }
  }
  return out;
}

export function Instances({
  items,
  geometry,
  material,
  shadow = true,
  onMesh,
}: {
  items: Instance[];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  shadow?: boolean;
  onMesh?: (mesh: THREE.InstancedMesh | null) => void;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new THREE.Object3D();
    items.forEach((it, i) => {
      o.position.set(it.x, it.y, it.z);
      o.scale.set(it.sx, it.sy, it.sz);
      o.rotation.set(0, it.ry, 0);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      mesh.setColorAt(i, it.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);
  if (!items.length) return null;
  return (
    <instancedMesh
      key={items.length}
      ref={(mesh) => {
        ref.current = mesh;
        onMesh?.(mesh);
      }}
      args={[geometry, material, items.length]}
      castShadow={shadow}
      receiveShadow={shadow}
      raycast={() => null}
    />
  );
}

/** Side of the square blocks scenery is batched in, so only what is on screen gets drawn. */
const BLOCK = 42;
type Layer = {
  items: Instance[];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  shadow?: boolean;
  /** Small things vanish once the view is this far away. */
  near?: boolean;
};
type Block = Layer & { id: string; x: number; z: number };
function blocks(layers: Record<string, Layer>): Block[] {
  return Object.entries(layers).flatMap(([name, layer]) => {
    const cells = new Map<string, Instance[]>();
    for (const it of layer.items) {
      const cell = `${Math.floor(it.x / BLOCK)},${Math.floor(it.z / BLOCK)}`;
      const list = cells.get(cell);
      if (list) list.push(it);
      else cells.set(cell, [it]);
    }
    return [...cells].map(([cell, items]) => {
      const [x, z] = cell.split(',').map((n) => (Number(n) + 0.5) * BLOCK);
      return { ...layer, items, id: `${name} ${cell}`, x, z };
    });
  });
}

const rough = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.88 });
const molten = new THREE.MeshBasicMaterial({ toneMapped: false });
const column = (() => {
  const shaft = new THREE.CylinderGeometry(COLUMN * 0.97, COLUMN * 1.02, 1, 6, 1);
  shaft.translate(0, 0.5, 0);
  // Nobody ever sees the underside, and there are tens of thousands of these
  const g = shaft.toNonIndexed();
  const p = g.attributes.position;
  const keep: number[] = [];
  for (let i = 0; i < p.count; i += 3)
    if ([0, 1, 2].some((k) => p.getY(i + k) > 0.5))
      for (let k = 0; k < 3; k++) keep.push(p.getX(i + k), p.getY(i + k), p.getZ(i + k));
  const open = new THREE.BufferGeometry();
  open.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
  open.computeVertexNormals();
  return open;
})();
const pine = (() => {
  const parts = [0, 1, 2].map((i) => {
    const g = new THREE.ConeGeometry(0.34 - i * 0.08, 0.5, 6);
    g.translate(0, 0.34 + i * 0.27, 0);
    return g;
  });
  return mergeGeometries(parts)!;
})();
const shrub = new THREE.IcosahedronGeometry(0.34, 0).translate(0, 0.26, 0);
const rock = new THREE.DodecahedronGeometry(1, 0);

const stone = new THREE.MeshStandardMaterial({
  color: '#cbbfae',
  flatShading: true,
  roughness: 0.8,
});
const violetGlow = new THREE.MeshBasicMaterial({
  color: new THREE.Color('#a56bff').multiplyScalar(1.7),
  toneMapped: false,
});

/** Leftovers of Aeor: a snapped tower, a broken arch, or a ring of standing stones. */
function Ruin({ x, y, z, ry, kind }: Scenery['ruins'][number]) {
  return (
    <group position={[x, y - 0.1, z]} rotation-y={ry} scale={0.85}>
      {kind === 0 && (
        <>
          <mesh material={stone} castShadow position-y={0.8}>
            <cylinderGeometry args={[0.32, 0.42, 1.8, 6]} />
          </mesh>
          <mesh material={stone} castShadow position={[0.1, 1.85, 0]} rotation-z={0.25}>
            <cylinderGeometry args={[0.36, 0.32, 0.35, 6]} />
          </mesh>
          <mesh material={violetGlow} position-y={2.2}>
            <octahedronGeometry args={[0.16]} />
          </mesh>
        </>
      )}
      {kind === 1 && (
        <>
          {[-0.55, 0.55].map((dx) => (
            <mesh key={dx} material={stone} castShadow position={[dx, 0.65, 0]}>
              <boxGeometry args={[0.28, 1.4, 0.32]} />
            </mesh>
          ))}
          <mesh material={stone} castShadow position={[-0.12, 1.42, 0]} rotation-z={0.1}>
            <boxGeometry args={[1.15, 0.24, 0.34]} />
          </mesh>
        </>
      )}
      {kind === 2 &&
        [0, 1, 2, 3, 4].map((i) => (
          <mesh
            key={i}
            material={stone}
            castShadow
            position={[Math.cos(i * 1.26) * 0.7, 0.4 + (i % 2) * 0.12, Math.sin(i * 1.26) * 0.7]}
            rotation-y={i}
          >
            <boxGeometry args={[0.2, 0.9 + (i % 3) * 0.25, 0.14]} />
          </mesh>
        ))}
    </group>
  );
}

const smoke = new THREE.MeshStandardMaterial({ color: '#4b4358', flatShading: true, roughness: 1 });
function Plume({ x, y, z, still }: { x: number; y: number; z: number; still: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = still ? 4 : clock.elapsedTime;
    ref.current?.children.forEach((puff, i) => {
      const life = (t * 0.045 + i / 14) % 1;
      puff.position.set(
        life * life * 9 + Math.sin(i * 5) * life * 1.6,
        0.4 + life * 8,
        Math.cos(i * 7) * life * 2.2 - life * 2,
      );
      puff.scale.setScalar(0.3 + Math.sin(life * Math.PI) * (1.1 + (i % 3) * 0.45));
      puff.rotation.set(i, t * 0.1 + i, 0);
    });
  });
  return (
    <group position={[x, y, z]} ref={ref}>
      {Array.from({ length: 14 }, (_, i) => (
        <mesh key={i} material={smoke}>
          <icosahedronGeometry args={[0.8, 1]} />
        </mesh>
      ))}
    </group>
  );
}

export function Islands({ s, still, showAll }: { s: GameState; still: boolean; showAll: boolean }) {
  const layout = useMemo(
    () => s.terrain.map((t) => t.terrain[0] + t.terrain[1]).join(''),
    [s.terrain],
  );
  const scenery = useMemo(() => buildScenery(s), [layout]);
  const all = useMemo(
    () =>
      blocks({
        basalt: { items: scenery.basalt, geometry: column, material: rough },
        lava: { items: scenery.lava, geometry: column, material: molten, shadow: false },
        pines: { items: scenery.pines, geometry: pine, material: rough, near: true },
        shrubs: { items: scenery.shrubs, geometry: shrub, material: rough, near: true },
        rocks: { items: scenery.rocks, geometry: rock, material: rough },
      }),
    [scenery],
  );
  // Blocks nobody has scouted are under solid cloud, so there is no point drawing them
  const scouted = useMemo(() => {
    const out = new Set<string>();
    for (const t of s.terrain)
      if (t.charted || showAll) {
        const p = place(t.hex);
        for (const [dx, dz] of [
          [0, 0],
          [2, 0],
          [-2, 0],
          [0, 2],
          [0, -2],
        ])
          out.add(`${Math.floor((p.x + dx) / BLOCK)},${Math.floor((p.z + dz) / BLOCK)}`);
      }
    return out;
  }, [s.terrain, showAll]);
  const meshes = useRef(new Map<string, THREE.InstancedMesh>());
  const plumes = useRef<THREE.Group>(null);
  useFrame(({ clock, camera }) => {
    const pulse = still ? 1.5 : 1.45 + Math.sin(clock.elapsedTime * 1.1) * 0.25;
    molten.color.setScalar(pulse);
    for (const b of all) {
      const mesh = meshes.current.get(b.id);
      if (!mesh) continue;
      const far = Math.hypot(camera.position.x - b.x, camera.position.y, camera.position.z - b.z);
      mesh.visible = scouted.has(b.id.split(' ')[1]) && !(b.near && far > 170);
    }
    if (plumes.current) plumes.current.visible = camera.position.y < FAR_VIEW * 1.6;
  });
  const visibleAt = (x: number, z: number) => showAll || !!tileAt(s, hexAt(x, z))?.charted;
  return (
    <group>
      {all.map((b) => (
        <Instances
          key={b.id}
          items={b.items}
          geometry={b.geometry}
          material={b.material}
          shadow={b.shadow}
          onMesh={(mesh) => {
            if (mesh) meshes.current.set(b.id, mesh);
            else meshes.current.delete(b.id);
          }}
        />
      ))}
      {scenery.ruins
        .filter((r) => visibleAt(r.x, r.z))
        .map((r) => (
          <Ruin key={`${r.x},${r.z}`} {...r} />
        ))}
      <group ref={plumes}>
        {scenery.plumes
          .filter((p) => visibleAt(p.x, p.z))
          .map((p) => (
            <Plume key={`${p.x},${p.z}`} {...p} still={still} />
          ))}
      </group>
    </group>
  );
}
