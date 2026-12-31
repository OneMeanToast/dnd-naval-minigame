'use client';
import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toOffset } from '@/game/hex';
import { GameState } from '@/game/types';
import { boardSize, COLORS, FAR_VIEW, hash, place } from './layout';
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
    for (let i = 0; i < 130; i++) {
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

const puffShape = new THREE.IcosahedronGeometry(1, 1);
const drifting = { uTime: { value: 0 } };
const puffMaterial = new THREE.MeshStandardMaterial({
  color: '#8d8abb',
  emissive: '#332e5c',
  emissiveIntensity: 0.55,
  flatShading: true,
  roughness: 1,
});
// The slow bob happens on the graphics card, so thousands of puffs cost nothing per frame
puffMaterial.onBeforeCompile = (shader) => {
  shader.uniforms.uTime = drifting.uTime;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform float uTime;')
    .replace(
      '#include <begin_vertex>',
      `vec3 transformed = position;
       float phase = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3;
       transformed += vec3(sin(uTime*.25+phase)*.14, sin(uTime*.4+phase*2.)*.12, 0.);`,
    );
};
type Puff = { tile: number; x: number; y: number; z: number; size: number; spin: number };
const BANK = 14;

/** One square of the cloud. It only does any work while some of its puffs are rolling back. */
function Bank({ puffs, open, still }: { puffs: Puff[]; open: Uint8Array; still: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const scale = useRef<Float32Array | null>(null);
  const settled = useRef<Uint8Array | null>(null);
  const [cx, cz] = useMemo(
    () => [
      puffs.reduce((a, p) => a + p.x, 0) / puffs.length,
      puffs.reduce((a, p) => a + p.z, 0) / puffs.length,
    ],
    [puffs],
  );
  useFrame(({ camera }, dt) => {
    const mesh = ref.current;
    if (!mesh) return;
    const first = !scale.current;
    scale.current ??= new Float32Array(puffs.map((p) => (open[p.tile] ? 0 : 1)));
    const size = scale.current;
    if (settled.current !== open || first) {
      const step = Math.min(dt, 0.1);
      let busy = false;
      let changed = first;
      puffs.forEach((p, i) => {
        const goal = open[p.tile] ? 0 : 1;
        if (size[i] === goal && !first) return;
        const next =
          still || first
            ? goal
            : Math.sign(goal - size[i]) * step * (0.9 + hash(i) * 0.9) + size[i];
        size[i] = Math.max(0, Math.min(1, next));
        if (size[i] !== goal) busy = true;
        changed = true;
        const r = p.size * size[i];
        dummy.position.set(p.x, p.y + (1 - size[i]) * 1.2, p.z);
        dummy.scale.set(r * 1.25, r * 0.62, r * 1.1);
        dummy.rotation.y = p.spin;
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      if (changed) mesh.instanceMatrix.needsUpdate = true;
      if (first) mesh.computeBoundingSphere();
      if (!busy) {
        settled.current = open;
        mesh.userData.empty = size.every((v) => v === 0);
      }
    }
    // From high up the sea shader paints the overcast instead
    const far = Math.hypot(camera.position.x - cx, camera.position.y, camera.position.z - cz);
    mesh.visible = !mesh.userData.empty && camera.position.y < FAR_VIEW && far < 330;
  });
  return (
    <instancedMesh ref={ref} args={[puffShape, puffMaterial, puffs.length]} raycast={() => null} />
  );
}
const dummy = new THREE.Object3D();

/** Banks of cloud sitting on every hex nobody has scouted; they roll back as ships see further. */
export function Uncharted({ s, still }: { s: GameState; still: boolean }) {
  const banks = useMemo(() => {
    const out = new Map<string, Puff[]>();
    s.terrain.forEach((t, tile) => {
      const p = place(t.hex);
      const { col, row } = toOffset(t.hex);
      const id = `${Math.floor(col / BANK)},${Math.floor(row / BANK)}`;
      const list = out.get(id) ?? [];
      out.set(id, list);
      for (const i of [0, 1])
        if (i === 0 || hash(p.z, p.x) > 0.35)
          list.push({
            tile,
            x: p.x + (hash(p.x + i, p.z) - 0.5) * 1.8 + (i ? 0.9 : -0.5),
            z: p.z + (hash(p.z + i, p.x) - 0.5) * 1.8 + (i ? 0.7 : -0.6),
            y: 0.25 + hash(p.x, p.z + i) * 0.7,
            size: 1.7 + hash(p.x * 2 + i, p.z) * 0.9,
            spin: hash(p.z, i) * 6,
          });
    });
    return [...out];
    // The set of hexes is fixed for a battle; charting only changes sizes.
  }, [s.gameId]);
  const open = useMemo(
    () => new Uint8Array(s.terrain.map((t) => (t.charted ? 1 : 0))),
    [s.terrain],
  );
  useFrame((_, dt) => {
    if (!still) drifting.uTime.value += Math.min(dt, 0.1);
  });
  return banks.map(([id, puffs]) => (
    <Bank key={`${s.gameId} ${id}`} puffs={puffs} open={open} still={still} />
  ));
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
const stormShape = new THREE.IcosahedronGeometry(0.82, 1);
const boltShape = mergeGeometries([
  new THREE.BoxGeometry(0.05, 1, 0.05).rotateZ(0.35).translate(0.2, 1.45, 0),
  new THREE.BoxGeometry(0.05, 1, 0.05).rotateZ(-0.4).translate(0.15, 0.6, 0.05),
])!;
const CELL = 9;
/** Every scouted storm on the chart, spun and lit as two batches. */
export function Storms({ s, still, showAll }: { s: GameState; still: boolean; showAll: boolean }) {
  const cells = useMemo(
    () =>
      s.terrain
        .filter((t) => t.terrain === 'arcane_storm' && (t.charted || showAll))
        .map((t) => {
          const p = place(t.hex);
          return { ...p, seed: hash(p.x, p.z) * 10 };
        }),
    [s.terrain, showAll],
  );
  const clouds = useRef<THREE.InstancedMesh>(null);
  const bolts = useRef<THREE.InstancedMesh>(null);
  useFrame(({ clock }) => {
    if (!clouds.current || !bolts.current) return;
    cells.forEach((c, n) => {
      const t = (still ? 0 : clock.elapsedTime) + c.seed;
      for (let i = 0; i < CELL; i++) {
        const a = i * 0.9 + t * 0.7;
        const r = 0.35 + i * 0.14;
        dummy.position.set(c.x + Math.cos(a) * r, 2.1 + (i % 3) * 0.22, c.z + Math.sin(a) * r);
        dummy.scale.set(0.78, 0.44, 0.62);
        dummy.rotation.y = i - t * 0.7;
        dummy.updateMatrix();
        clouds.current!.setMatrixAt(n * CELL + i, dummy.matrix);
      }
      const lit = !still && Math.sin(t * 2.1) + Math.sin(t * 7.7) > 1.62;
      dummy.position.set(c.x, 0, c.z);
      dummy.scale.setScalar(lit ? 1 : 0);
      dummy.rotation.y = c.seed;
      dummy.updateMatrix();
      bolts.current!.setMatrixAt(n, dummy.matrix);
    });
    clouds.current.instanceMatrix.needsUpdate = true;
    bolts.current.instanceMatrix.needsUpdate = true;
  });
  if (!cells.length) return null;
  return (
    <group key={cells.length}>
      <instancedMesh
        ref={clouds}
        args={[stormShape, stormCloud, cells.length * CELL]}
        frustumCulled={false}
        raycast={() => null}
      />
      <instancedMesh
        ref={bolts}
        args={[boltShape, bolt, cells.length]}
        frustumCulled={false}
        raycast={() => null}
      />
    </group>
  );
}
export const haze = COLORS.haze;
