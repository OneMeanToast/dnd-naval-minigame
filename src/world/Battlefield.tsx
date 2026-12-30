'use client';
import { Component, ReactNode, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { terrainAt, visible } from '@/game/engine';
import { equal, key } from '@/game/hex';
import { GameState, Hex } from '@/game/types';
import { DistantTeeth, haze, Sky, Storms, Uncharted } from './Atmosphere';
import { Camera, CameraAsk } from './Camera';
import { Effects } from './Effects';
import { Islands } from './Islands';
import { Astrolabe, Discoveries } from './Landmarks';
import { boardSize, FAR_VIEW, Paint, place, PLAYER_COLORS } from './layout';
import { Post } from './Post';
import { Sea } from './Sea';
import { Ship } from './Ships';
import { Fx } from './types';

export type BattlefieldProps = {
  s: GameState;
  title: boolean;
  selectedId: string | null;
  hover: Hex | null;
  paint: Map<string, Paint>;
  course: Hex[] | null;
  targets: Map<string, number | null>;
  corridorOpen: boolean;
  fx: Fx[];
  voyages: Record<string, { path: Hex[]; stamp: number }>;
  ask: CameraAsk | null;
  still: boolean;
  speed: number;
  top: boolean;
  labels: boolean;
  onHover: (h: Hex | null) => void;
  onPickHex: (h: Hex) => void;
  onPickShip: (id: string) => void;
};

class Fallback extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="no-gl">
        <p>
          This browser could not start 3D graphics. Turn on hardware acceleration, or try Chrome,
          Edge or Firefox. Your battle is saved.
        </p>
        <button onClick={() => this.setState({ failed: false })}>Try again</button>
      </div>
    );
  }
}

/** Low sun behind the fleet. The shadow box rides with the camera so ships stay crisp at any zoom. */
function Sun({ shadows }: { shadows: boolean }) {
  const ref = useRef<THREE.DirectionalLight>(null);
  const target = useMemo(() => new THREE.Object3D(), []);
  useFrame(({ camera }) => {
    const sun = ref.current;
    if (!sun) return;
    const dir = camera.getWorldDirection(new THREE.Vector3());
    const reach = dir.y < -0.05 ? Math.min(60, -camera.position.y / dir.y) : 40;
    const snap = 2;
    const x = Math.round((camera.position.x + dir.x * reach) / snap) * snap;
    const z = Math.round((camera.position.z + dir.z * reach) / snap) * snap;
    target.position.set(x, 0, z);
    sun.position.set(x - 34, 36, z + 14);
    // The crisp shadow box cannot cover a wide view, so shadows fade out before its edge shows
    sun.shadow.intensity = 1 - THREE.MathUtils.smoothstep(camera.position.y, 60, 105);
  });
  return (
    <>
      <primitive object={target} />
      <directionalLight
        ref={ref}
        target={target}
        color="#ffcf9c"
        intensity={3.7}
        castShadow={shadows}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0006}
        shadow-normalBias={0.05}
      >
        <orthographicCamera attach="shadow-camera" args={[-46, 46, 46, -46, 1, 130]} />
      </directionalLight>
    </>
  );
}

const pip = new THREE.OctahedronGeometry(0.2).scale(1, 0.35, 1);
const pipMat = new THREE.MeshBasicMaterial({
  color: new THREE.Color('#c9fff6').multiplyScalar(1.4),
  toneMapped: false,
});
function Course({ from, path }: { from: Hex; path: Hex[] }) {
  const dots = useMemo(() => {
    const pts = [from, ...path].map((h) => {
      const p = place(h);
      return new THREE.Vector3(p.x, 0.5, p.z);
    });
    if (pts.length < 2) return [];
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const n = Math.max(2, Math.round(curve.getLength() / 0.62));
    return Array.from({ length: n }, (_, i) => curve.getPointAt((i + 1) / n));
  }, [from, path]);
  return dots.map((d, i) => (
    <mesh
      key={i}
      geometry={pip}
      material={pipMat}
      position={d}
      scale={i === dots.length - 1 ? 2 : 1}
      raycast={() => null}
    />
  ));
}

export default function Battlefield(p: BattlefieldProps) {
  const { s, still } = p;
  const software = useRef(false);
  const [quality, setQuality] = useState<'high' | 'low'>('high');
  const showAll = !s.settings.fog || p.title;
  const bounds = boardSize(s.width, s.height);
  const selected = s.formations.find((f) => f.id === p.selectedId);
  const transport = s.formations.find((f) => f.isAssaultCapable) ?? s.formations[0];
  const [home] = useState(transport.position);
  const [hoverShip, setHoverShip] = useState<string | null>(null);
  const [range, setRange] = useState(0);
  const far = range > 0;

  return (
    <Fallback key={s.gameId}>
      <Canvas
        shadows={quality === 'high'}
        dpr={quality === 'high' ? [1, 1.75] : 0.75}
        camera={{ fov: 38, near: 0.5, far: 1600 }}
        gl={{
          antialias: false,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.0,
        }}
        onCreated={({ gl }) => {
          const ctx = gl.getContext();
          const info = ctx.getExtension('WEBGL_debug_renderer_info');
          const name = String(ctx.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : ctx.RENDERER));
          software.current = /swiftshader|llvmpipe|software/i.test(name);
          if (software.current && !location.hash.includes('high')) setQuality('low');
        }}
      >
        <fog attach="fog" args={[haze, 70, 330]} />
        <hemisphereLight args={['#aeb2ff', '#1a3a4c', 1.15]} />
        <Sun shadows={quality === 'high'} />
        <directionalLight position={[60, 20, -30]} color="#a98bff" intensity={0.6} />
        <Sky still={still} />
        <DistantTeeth width={s.width} height={s.height} />
        <Sea
          s={s}
          paint={p.paint}
          hover={p.title ? null : p.hover}
          selected={p.title ? null : (selected?.position ?? null)}
          corridorOpen={p.corridorOpen}
          showAll={showAll}
          grid={p.title ? 0.35 : 1}
          still={still}
          onHover={p.onHover}
          onPick={p.onPickHex}
        />
        <Islands s={s} still={still} showAll={showAll} />
        <Storms s={s} still={still} showAll={showAll} />
        {!showAll && <Uncharted s={s} still={still} />}
        <Discoveries s={s} still={still} showAll={showAll} label={p.labels && !p.title && !far} />
        <Astrolabe s={s} corridorOpen={p.corridorOpen} still={still} />
        {s.formations
          .filter((f) => p.title || visible(s, f) || (f.hull <= 0 && terrainAt(s, f.position)))
          .map((f) => (
            <Ship
              key={`${s.gameId}-${f.id}`}
              f={f}
              still={still}
              speed={p.speed}
              voyage={p.voyages[f.id]}
              selected={f.id === p.selectedId && !p.title}
              active={f.id === s.activeFormationId && !p.title}
              targetable={p.targets.has(f.id)}
              hitChance={p.targets.get(f.id) ?? null}
              color={f.captain ? PLAYER_COLORS[f.captain - 1] : undefined}
              captain={s.players.find((x) => x.slot === f.captain)?.name}
              showLabel={
                !p.title &&
                (p.labels ||
                  f.id === p.selectedId ||
                  f.id === hoverShip ||
                  p.targets.has(f.id) ||
                  range > 1)
              }
              brief={f.id === hoverShip || f.id === p.selectedId ? 0 : range}
              onPick={() => p.onPickShip(f.id)}
              onHover={(on) => {
                setHoverShip(on ? f.id : null);
                if (on) p.onHover(f.position);
              }}
            />
          ))}
        {selected &&
          p.course &&
          !equal(p.course.at(-1) ?? selected.position, selected.position) && (
            <Course key={key(p.course.at(-1)!)} from={selected.position} path={p.course} />
          )}
        <Effects queue={p.fx} still={still} />
        <Camera home={home} ask={p.ask} bounds={bounds} title={p.title} top={p.top} still={still} />
        <Range onChange={setRange} />
        {quality === 'high' && <Post />}
      </Canvas>
    </Fallback>
  );
}

/**
 * Tells the labels how wide the view is (0 names, 1 bars only, 2 markers on a chart), and pushes
 * the haze back as the camera climbs so the far side of the sea stays readable.
 */
function Range({ onChange }: { onChange: (range: number) => void }) {
  const was = useRef(0);
  useFrame(({ camera, scene }) => {
    const y = camera.position.y;
    const now = y > FAR_VIEW ? 2 : y > 46 ? 1 : 0;
    if (now !== was.current) onChange((was.current = now));
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.near = 70 + y * 1.9;
      scene.fog.far = 330 + y * 4;
    }
  });
  return null;
}
