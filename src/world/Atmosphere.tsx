'use client';
import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { key } from '@/game/hex';
import { GameState } from '@/game/types';
import { boardSize, COLORS, hash, place } from './layout';
import { Instances } from './Islands';

const SKY = {
  vertex: `varying vec3 vDir; void main(){ vDir=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragment: /* glsl */ `
    varying vec3 vDir; uniform float uTime;
    float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
    float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
    void main(){
      float y=max(vDir.y,0.);
      float west=.5-.5*vDir.x;
      vec3 low=mix(vec3(.46,.38,.56),vec3(.98,.62,.44),west*west);
      vec3 col=mix(low,vec3(.27,.24,.46),smoothstep(0.,.22,y));
      col=mix(col,vec3(.055,.06,.17),smoothstep(.15,.7,y));
      vec2 p=vDir.xz/(y+.12);
      float cl=n(p*1.1+uTime*.01)*.6+n(p*2.7-uTime*.016)*.3+n(p*6.)*.1;
      float band=smoothstep(.46,.72,cl)*smoothstep(.0,.12,y);
      col=mix(col,mix(vec3(.17,.14,.29),vec3(.86,.50,.46),west*.75*(1.-y)),band*.62);
      gl_FragColor=vec4(pow(col,vec3(2.2)),1.);
      #include <colorspace_fragment>
    }`,
};

export function Sky({ still }: { still: boolean }) {
  const ref = useRef<THREE.Mesh>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 } }), []);
  const { camera } = useThree();
  useFrame((_, dt) => {
    ref.current?.position.copy(camera.position);
    if (!still) uniforms.uTime.value += dt;
  });
  return (
    <mesh ref={ref} renderOrder={-10} raycast={() => null}>
      <sphereGeometry args={[480, 32, 16]} />
      <shaderMaterial
        vertexShader={SKY.vertex}
        fragmentShader={SKY.fragment}
        uniforms={uniforms}
        side={THREE.BackSide}
        depthWrite={false}
        fog={false}
      />
    </mesh>
  );
}

const spire = new THREE.ConeGeometry(1, 1, 6, 3);
{
  const p = spire.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 1 + (hash(Math.round(p.getX(i) * 9), Math.round(p.getZ(i) * 9)) - 0.5) * 0.5;
    p.setX(i, p.getX(i) * k + (p.getY(i) + 0.5) ** 2 * 0.35);
    p.setZ(i, p.getZ(i) * k);
  }
  spire.translate(0, 0.42, 0);
  spire.computeVertexNormals();
}
const farRock = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 });

/** Fangs of rock ringing the playable sea, fading into the haze. */
export function DistantTeeth({ width, height }: { width: number; height: number }) {
  const items = useMemo(() => {
    const { maxX, maxZ } = boardSize(width, height);
    const out = [];
    for (let i = 0; i < 110; i++) {
      const a = hash(i, 1) * Math.PI * 2;
      // Leave the eastern horizon clear for the Astrolabe
      if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.5) continue;
      // Far enough out that the camera never ends up inside one
      const reach = 42 + hash(i, 2) * 48;
      const tall = 8 + hash(i, 3) ** 2 * 30;
      out.push({
        x: maxX / 2 + Math.cos(a) * (maxX / 2 + reach),
        y: -1,
        z: maxZ / 2 + Math.sin(a) * (maxZ / 2 + reach),
        sx: tall * (0.22 + hash(i, 4) * 0.2),
        sy: tall,
        sz: tall * (0.22 + hash(i, 5) * 0.2),
        ry: hash(i, 6) * 6,
        color: new THREE.Color('#35303f').lerp(new THREE.Color('#5b5168'), hash(i, 7)),
      });
    }
    return out;
  }, [width, height]);
  return <Instances items={items} geometry={spire} material={farRock} shadow={false} />;
}

/** Banks of cloud sitting on every hex nobody has scouted; they roll back as ships see further. */
export function Uncharted({ s, still }: { s: GameState; still: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const puffs = useMemo(
    () =>
      s.terrain.flatMap((t, tile) => {
        const p = place(t.hex);
        return [0, 1].map((i) => ({
          tile,
          x: p.x + (hash(p.x + i, p.z) - 0.5) * 1.8 + (i ? 0.9 : -0.5),
          z: p.z + (hash(p.z + i, p.x) - 0.5) * 1.8 + (i ? 0.7 : -0.6),
          y: 0.25 + hash(p.x, p.z + i) * 0.7,
          size: 1.55 + hash(p.x * 2 + i, p.z) * 0.9,
          spin: hash(p.z, i) * 6,
        }));
      }),
    // The set of hexes is fixed for a scenario; charting only changes sizes.

    [s.gameId],
  );
  const scale = useRef<Float32Array | null>(null);
  const open = useMemo(
    () => new Uint8Array(s.terrain.map((t) => (t.charted ? 1 : 0))),
    [s.terrain],
  );
  const o = useMemo(() => new THREE.Object3D(), []);
  const time = useRef(0);
  const drawn = useRef<Uint8Array | null>(null);
  useFrame((_, dt) => {
    const mesh = ref.current;
    if (!mesh) return;
    const first = !scale.current || scale.current.length !== puffs.length;
    if (first) scale.current = new Float32Array(puffs.map((p) => (open[p.tile] ? 0 : 1)));
    time.current += dt;
    const settled = drawn.current === open;
    if (settled && !first && time.current < 0.06) return;
    const step = Math.min(time.current, 0.1);
    time.current = 0;
    let busy = false;
    const t = still ? 0 : performance.now() / 1000;
    puffs.forEach((p, i) => {
      const goal = open[p.tile] ? 0 : 1;
      const now = scale.current![i];
      if (now === 0 && goal === 0 && !first) return;
      const next = still
        ? goal
        : goal > now
          ? Math.min(goal, now + step * 2)
          : Math.max(goal, now - step * (0.9 + hash(i) * 0.9));
      if (next !== goal) busy = true;
      scale.current![i] = next;
      const size = p.size * next;
      o.position.set(
        p.x + Math.sin(t * 0.25 + p.spin) * 0.25,
        p.y + (1 - next) * 1.2 + Math.sin(t * 0.4 + p.spin * 2) * 0.1,
        p.z,
      );
      o.scale.set(size * 1.25, size * 0.62, size * 1.1);
      o.rotation.y = p.spin;
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (!busy) drawn.current = open;
  });
  return (
    <instancedMesh
      key={s.gameId}
      ref={ref}
      args={[undefined, undefined, puffs.length]}
      frustumCulled={false}
      raycast={() => null}
    >
      <icosahedronGeometry args={[1, 1]} />
      <meshStandardMaterial
        color="#8d8abb"
        emissive="#332e5c"
        emissiveIntensity={0.55}
        flatShading
        roughness={1}
      />
    </instancedMesh>
  );
}

const stormCloud = new THREE.MeshStandardMaterial({
  color: '#3a2a63',
  emissive: '#2a1260',
  emissiveIntensity: 0.6,
  flatShading: true,
  roughness: 1,
  transparent: true,
  opacity: 0.86,
});
const bolt = new THREE.MeshBasicMaterial({
  color: new THREE.Color('#d9c4ff').multiplyScalar(2.4),
  toneMapped: false,
});
function Storm({ x, z, still }: { x: number; z: number; still: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const flash = useRef<THREE.Group>(null);
  const seed = hash(x, z) * 10;
  useFrame(({ clock }) => {
    const t = still ? seed : clock.elapsedTime + seed;
    if (ref.current) ref.current.rotation.y = -t * 0.7;
    if (flash.current)
      flash.current.visible = !still && Math.sin(t * 2.1) + Math.sin(t * 7.7) > 1.62;
  });
  return (
    <group position={[x, 0, z]}>
      <group ref={ref}>
        {Array.from({ length: 9 }, (_, i) => {
          const a = i * 0.9;
          const r = 0.35 + i * 0.14;
          return (
            <mesh
              key={i}
              material={stormCloud}
              position={[Math.cos(a) * r, 2.1 + (i % 3) * 0.22, Math.sin(a) * r]}
              scale={[0.75, 0.42, 0.6]}
              rotation-y={i}
            >
              <icosahedronGeometry args={[0.72 + (i % 2) * 0.2, 1]} />
            </mesh>
          );
        })}
      </group>
      <group ref={flash}>
        <mesh material={bolt} position={[0.2, 1.45, 0]} rotation-z={0.35}>
          <boxGeometry args={[0.05, 1, 0.05]} />
        </mesh>
        <mesh material={bolt} position={[0.15, 0.6, 0.05]} rotation-z={-0.4}>
          <boxGeometry args={[0.05, 1, 0.05]} />
        </mesh>
      </group>
    </group>
  );
}
export function Storms({ s, still, showAll }: { s: GameState; still: boolean; showAll: boolean }) {
  return s.terrain
    .filter((t) => t.terrain === 'arcane_storm' && (t.charted || showAll))
    .map((t) => <Storm key={key(t.hex)} {...place(t.hex)} still={still} />);
}
export const haze = COLORS.haze;
