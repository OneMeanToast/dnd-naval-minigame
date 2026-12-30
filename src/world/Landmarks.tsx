'use client';
import { useMemo, useRef } from 'react';
import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { key } from '@/game/hex';
import { SITES } from '@/game/sites';
import { GameState, Site, SiteKind } from '@/game/types';
import { boardSize, hash, place } from './layout';

const obsidian = new THREE.MeshStandardMaterial({
  color: '#2c2740',
  flatShading: true,
  roughness: 0.6,
});
const gold = new THREE.MeshStandardMaterial({
  color: '#d9a648',
  flatShading: true,
  roughness: 0.35,
  metalness: 0.55,
  emissive: '#7a4a10',
  emissiveIntensity: 0.35,
});
const core = new THREE.MeshBasicMaterial({
  color: new THREE.Color('#b27bff').multiplyScalar(2.2),
  toneMapped: false,
});
const beamMat = new THREE.MeshBasicMaterial({
  color: '#a77bff',
  transparent: true,
  opacity: 0.16,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
});

/** The Meridian Astrolabe: scenery, never a target. Its shield rings spin down as charges fall. */
export function Astrolabe({
  s,
  corridorOpen,
  still,
}: {
  s: GameState;
  corridorOpen: boolean;
  still: boolean;
}) {
  const rings = useRef<THREE.Group>(null);
  const { maxX, maxZ } = boardSize(s.width, s.height);
  const small = s.width < 20;
  useFrame((_, dt) => {
    if (still) return;
    rings.current?.children.forEach((r, i) => {
      const pace = (corridorOpen ? 0.05 : 0.16) * (i % 2 ? -1 : 1);
      r.rotation.y += dt * pace * (1 + i * 0.35);
      r.rotation.x += dt * pace * 0.4;
    });
  });
  return (
    <group position={[maxX + (small ? 26 : 34), -1, maxZ / 2]} scale={small ? 0.62 : 1}>
      {Array.from({ length: 26 }, (_, i) => {
        const a = i * 2.399;
        const r = 3 + Math.sqrt(i) * 2.9;
        const h = 14 - r * 0.62 + hash(i, 2) * 5;
        return (
          <mesh
            key={i}
            material={obsidian}
            position={[Math.cos(a) * r, h / 2, Math.sin(a) * r]}
            rotation-y={a}
          >
            <cylinderGeometry args={[1.25 + hash(i) * 0.5, 2.3, h, 6]} />
          </mesh>
        );
      })}
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const a = (i * Math.PI) / 3 + 0.5;
        return (
          <group key={i} position={[Math.cos(a) * 12.5, 0, Math.sin(a) * 12.5]}>
            <mesh material={obsidian} position-y={9}>
              <cylinderGeometry args={[0.7, 1.5, 18, 6]} />
            </mesh>
            <mesh material={gold} position-y={18.6}>
              <coneGeometry args={[1.05, 4, 6]} />
            </mesh>
            <mesh material={gold} position-y={13}>
              <cylinderGeometry args={[1.25, 1.25, 0.5, 6]} />
            </mesh>
            <mesh material={core} position-y={15.4}>
              <octahedronGeometry args={[0.55]} />
            </mesh>
          </group>
        );
      })}
      <mesh material={gold} position-y={15}>
        <cylinderGeometry args={[2.2, 3.4, 2.4, 12]} />
      </mesh>
      <group ref={rings} position-y={31}>
        {[15.5, 12.8, 10.2, 7.6].map((r, i) => (
          <group key={r} rotation={[0.5 + i * 0.62, i * 0.8, i * 0.35]}>
            <mesh material={gold}>
              <torusGeometry args={[r, 0.42 - i * 0.04, 6, 72]} />
            </mesh>
            <mesh material={core}>
              <torusGeometry args={[r, 0.09, 4, 72]} />
            </mesh>
            {Array.from({ length: 12 }, (_, j) => (
              <mesh
                key={j}
                material={gold}
                position={[Math.cos((j * Math.PI) / 6) * r, Math.sin((j * Math.PI) / 6) * r, 0]}
                rotation-z={(j * Math.PI) / 6}
              >
                <boxGeometry args={[1.5, 0.3, 0.6]} />
              </mesh>
            ))}
          </group>
        ))}
      </group>
      <mesh material={core} position-y={31}>
        <icosahedronGeometry args={[3.1, 1]} />
      </mesh>
      <mesh material={beamMat} position-y={62} raycast={() => null}>
        <cylinderGeometry args={[3.4, 1.3, 95, 12, 1, true]} />
      </mesh>
      <mesh material={beamMat} position-y={23} raycast={() => null}>
        <cylinderGeometry args={[1.4, 2.4, 16, 12, 1, true]} />
      </mesh>
      <pointLight position-y={31} color="#a970ff" intensity={5200} distance={150} decay={2} />
    </group>
  );
}

const wood = new THREE.MeshStandardMaterial({
  color: '#5a4038',
  flatShading: true,
  roughness: 0.9,
});
const pale = new THREE.MeshStandardMaterial({
  color: '#d8cdb8',
  flatShading: true,
  roughness: 0.8,
});
const hide = new THREE.MeshStandardMaterial({
  color: '#2f6168',
  flatShading: true,
  roughness: 0.4,
});
const cave = new THREE.MeshStandardMaterial({
  color: '#3a3644',
  flatShading: true,
  roughness: 0.9,
});
const lamp = new THREE.MeshBasicMaterial({
  color: new THREE.Color('#ffc46a').multiplyScalar(2),
  toneMapped: false,
});
const box = (
  size: [number, number, number],
  at: [number, number, number],
  turn: [number, number, number],
  m: THREE.Material,
  k: string | number,
) => (
  <mesh key={k} material={m} position={at} rotation={turn} castShadow>
    <boxGeometry args={size} />
  </mesh>
);

const PROPS: Record<SiteKind, () => React.ReactNode> = {
  derelict: () => (
    <group rotation={[0.35, 0.6, 0.18]}>
      {box([1.9, 0.4, 0.75], [0, 0.05, 0], [0, 0, 0], wood, 'h')}
      {[-0.7, -0.35, 0, 0.35, 0.7].flatMap((x) =>
        [1, -1].map((z) =>
          box([0.07, 0.6, 0.07], [x, 0.45, z * 0.36], [z * 0.2, 0, 0], wood, `${x}${z}`),
        ),
      )}
      {box([0.1, 1.5, 0.1], [0.2, 0.9, 0], [0, 0, 0.35], wood, 'm')}
      {box([0.05, 0.6, 0.7], [-0.02, 1.3, 0.1], [0, 0, 0.35], pale, 's')}
    </group>
  ),
  castaways: () => (
    <group>
      {box([1.5, 0.12, 0.9], [0, 0.22, 0], [0, 0.4, 0.05], wood, 'r')}
      {box([0.08, 1.2, 0.08], [0, 0.8, 0], [0, 0, 0.1], wood, 'm')}
      {[
        [-0.3, 0.2],
        [0.35, -0.1],
        [0.1, 0.3],
      ].map(([x, z], i) => (
        <group key={i} position={[x, 0.28, z]}>
          <mesh material={pale} position-y={0.2} castShadow>
            <capsuleGeometry args={[0.09, 0.2, 2, 6]} />
          </mesh>
          <mesh material={wood} position-y={0.45}>
            <icosahedronGeometry args={[0.09]} />
          </mesh>
        </group>
      ))}
      <mesh position={[0.18, 1.25, 0]}>
        <boxGeometry args={[0.36, 0.24, 0.02]} />
        <meshStandardMaterial color="#a07bff" emissive="#5a35b8" />
      </mesh>
    </group>
  ),
  leyline: () => (
    <group>
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <mesh
          key={i}
          material={core}
          position={[
            Math.cos(i * 2.4) * i * 0.2,
            0.2 + (i % 3) * 0.15,
            Math.sin(i * 2.4) * i * 0.2,
          ]}
          rotation={[0.3 * (i % 3), i, 0.25]}
        >
          <coneGeometry args={[0.13, 0.7 + (i % 3) * 0.45, 5]} />
        </mesh>
      ))}
    </group>
  ),
  obelisk: () => (
    <group>
      <mesh material={obsidian} position-y={1.1} castShadow>
        <cylinderGeometry args={[0.24, 0.5, 2.8, 4]} />
      </mesh>
      <mesh material={gold} position-y={2.7}>
        <coneGeometry args={[0.36, 0.55, 4]} />
      </mesh>
      {[0.8, 1.5].map((y) => (
        <mesh key={y} material={gold} position-y={y} rotation-x={1.45}>
          <torusGeometry args={[0.72, 0.05, 4, 20]} />
        </mesh>
      ))}
      <mesh material={core} position-y={1.15}>
        <torusGeometry args={[0.5, 0.03, 4, 4]} />
      </mesh>
    </group>
  ),
  cove: () => (
    <group>
      {[0, 1, 2, 3, 4].map((i) => {
        const a = Math.PI * (0.05 + i * 0.225);
        return (
          <mesh
            key={i}
            material={cave}
            position={[Math.cos(a) * 0.95, 0.15 + Math.sin(a) * 0.85, -0.2]}
            rotation-z={a}
            castShadow
          >
            <dodecahedronGeometry args={[0.5]} />
          </mesh>
        );
      })}
      {[-0.35, 0.35].map((x) => (
        <mesh key={x} material={lamp} position={[x, 0.65, 0.35]}>
          <octahedronGeometry args={[0.1]} />
        </mesh>
      ))}
      {box([0.7, 0.14, 0.32], [0, 0.18, 0.55], [0, 0.5, 0], wood, 'b')}
    </group>
  ),
  leviathan: () => (
    <group>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <mesh
          key={i}
          material={hide}
          position={[-1.1 + i * 0.42, Math.sin(i * 0.9 + 0.4) * 0.35 - 0.05, Math.sin(i) * 0.2]}
          castShadow
        >
          <icosahedronGeometry args={[0.46 - Math.abs(i - 2) * 0.06, 0]} />
        </mesh>
      ))}
      <mesh material={lamp} position={[1.15, 0.2, 0.35]}>
        <sphereGeometry args={[0.1, 6, 6]} />
      </mesh>
    </group>
  ),
  lighthouse: () => (
    <group>
      <mesh material={cave} position-y={0.1}>
        <dodecahedronGeometry args={[0.95]} />
      </mesh>
      <mesh material={pale} position-y={1.7} castShadow>
        <cylinderGeometry args={[0.24, 0.42, 2.2, 8]} />
      </mesh>
      <mesh material={obsidian} position-y={3.25}>
        <coneGeometry args={[0.42, 0.45, 8]} />
      </mesh>
      <mesh material={obsidian} position-y={2.85}>
        <cylinderGeometry args={[0.36, 0.36, 0.08, 8]} />
      </mesh>
    </group>
  ),
};

function Discovery({ site, still, label }: { site: Site; still: boolean; label: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const mark = useRef<THREE.Mesh>(null);
  const p = place(site.hex);
  const open = site.state === 'open';
  useFrame(({ clock }) => {
    const t = still ? 0 : clock.elapsedTime;
    if (ref.current) {
      ref.current.position.y = Math.sin(t * 0.9 + p.x) * 0.06;
      ref.current.rotation.x = Math.sin(t * 0.7 + p.z) * 0.03;
    }
    if (mark.current) {
      mark.current.rotation.y = t * 1.4;
      mark.current.position.y = 3.9 + Math.sin(t * 2) * 0.14;
    }
  });
  return (
    <group position={[p.x, 0, p.z]}>
      <group ref={ref} scale={1.1}>
        {PROPS[site.kind]()}
      </group>
      {site.kind === 'lighthouse' && site.state === 'success' && (
        <mesh material={lamp} position-y={3.35}>
          <octahedronGeometry args={[0.3]} />
        </mesh>
      )}
      {open && (
        <mesh ref={mark} material={lamp} raycast={() => null}>
          <octahedronGeometry args={[0.24]} />
        </mesh>
      )}
      {open && label && (
        <Html center position={[0, -1, 0]} zIndexRange={[15, 0]} style={{ pointerEvents: 'none' }}>
          <div className="tag site">
            <b>{SITES[site.kind].name}</b>
          </div>
        </Html>
      )}
    </group>
  );
}

export function Discoveries({
  s,
  still,
  showAll,
  label,
}: {
  s: GameState;
  still: boolean;
  showAll: boolean;
  label: boolean;
}) {
  const charted = useMemo(
    () => new Set(s.terrain.filter((t) => t.charted).map((t) => key(t.hex))),
    [s.terrain],
  );
  return s.sites
    .filter((x) => showAll || charted.has(key(x.hex)))
    .map((x) => <Discovery key={x.id} site={x} still={still} label={label} />);
}
