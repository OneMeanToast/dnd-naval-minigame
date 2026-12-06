'use client';
import { Component, ReactNode, Suspense, useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { visible } from '@/game/engine';
import { BattlefieldSceneProps, sceneWorld } from '@/scene/sceneTypes';
import { OceanShader } from '@/scene/OceanShader';
import { SkyAndAtmosphere } from '@/scene/SkyAndAtmosphere';
import { MeridianAstrolabe } from '@/scene/MeridianAstrolabe';
import { IllustratedTerrain } from '@/scene/IllustratedTerrain';
import { TacticalOverlays } from '@/scene/TacticalOverlays';
import { ShipUnit } from '@/scene/ShipModels';
import { CombatVFX } from '@/scene/CombatVFX';
import { CameraRig } from '@/scene/CameraRig';
import { PostAndEnvironment } from '@/scene/PostAndEnvironment';

class CanvasErrorBoundary extends Component<
  { children: ReactNode; resetKey: string },
  { failed: boolean; message: string }
> {
  state = { failed: false, message: '' };
  static getDerivedStateFromError(error: Error) {
    return { failed: true, message: error?.message ?? '' };
  }
  componentDidCatch(error: Error) {
    console.error('Battlefield 3D error:', error);
  }
  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.failed) {
      this.setState({ failed: false, message: '' });
    }
  }
  render() {
    return this.state.failed ? (
      <div className="canvas-fallback">
        <div>
          <p>
            3D WebGL rendering encountered an error or is unavailable on this device. All
            naval command orders remain accessible in the HUD panels.
          </p>
          <button
            className="btn-brass sm"
            onClick={() => this.setState({ failed: false, message: '' })}
          >
            Retry 3D View
          </button>
        </div>
      </div>
    ) : (
      this.props.children
    );
  }
}

export default function Battlefield(props: BattlefieldSceneProps) {
  const {
    s,
    titleMode,
    selectedId,
    activeWeaponId,
    activeAbilityId,
    interactionMode,
    hoveredHex,
    onHoverHex,
    onSelectShip,
    onHexClick,
    reachablePaths,
    validWeaponTargets,
    validAbilityTargets,
    validTranslationHexes,
    cameraMode,
    reduced,
    speed,
    focusSelected,
    cameraRevision,
    vfxQueue,
    shipPaths,
    showPlates,
  } = props;

  const center = useMemo(() => {
    const p = sceneWorld({ q: (s.width - 1) / 2, r: (s.height - 1) / 2 });
    return new THREE.Vector3(p.x, 0, p.z);
  }, [s.width, s.height]);

  const astrolabePos = useMemo(() => {
    const p = sceneWorld({ q: s.width + 3.2, r: (s.height - 1) / 2 });
    return new THREE.Vector3(p.x, 0, p.z);
  }, [s.width, s.height]);

  const selected = s.formations.find((f) => f.id === selectedId);

  const focus = useMemo(() => {
    if (!focusSelected || !selected) return null;
    const p = sceneWorld(selected.position);
    return new THREE.Vector3(p.x, 0.4, p.z);
  }, [focusSelected, selected]);

  const corridorOpen =
    s.routeOpenRounds > 0 ||
    s.defenseCharges === 0 ||
    s.formations.filter((f) => f.static).every((f) => f.hull === 0);

  const shakeToken = useMemo(() => {
    const latest = vfxQueue.at(-1);
    if (!latest) return 0;
    return latest.critical || latest.destroyed || latest.kind === 'aether_lance'
      ? latest.id
      : 0;
  }, [vfxQueue]);

  const activeTargets =
    interactionMode === 'weapon'
      ? validWeaponTargets
      : interactionMode === 'ability'
        ? validAbilityTargets
        : new Set<string>();

  const visibleFormations = useMemo(
    () =>
      s.formations.filter((f) =>
        titleMode ? true : visible(s, f) || f.hull <= 0
      ),
    [s, titleMode]
  );

  const qaMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).has('qa');

  return (
    <CanvasErrorBoundary resetKey={`${s.gameId}-${titleMode ? 'title' : 'play'}`}>
      <Canvas
        shadows
        dpr={qaMode ? 1 : [1, 1.5]}
        camera={{
          position: [center.x - 8, 42, center.z + 38],
          fov: 42,
          near: 0.4,
          far: 540,
        }}
        gl={{
          antialias: !qaMode,
          preserveDrawingBuffer: qaMode,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.12,
        }}
      >
        <color attach="background" args={['#06111b']} />
        {cameraMode !== 'tactical' && (
          <fog attach="fog" args={['#07141f', 135, 340]} />
        )}

        {/* Crisp High-Contrast 2.5D Tabletop Lighting: Warm Western Key + Eastern Amethyst Rim */}
        <hemisphereLight args={['#b2cce0', '#0a1c28', 1.1]} />
        <directionalLight
          position={[center.x - 42, 56, center.z - 26]}
          intensity={2.25}
          color="#ffe0ba"
          castShadow
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
          shadow-camera-near={8}
          shadow-camera-far={220}
          shadow-camera-left={-72}
          shadow-camera-right={72}
          shadow-camera-top={72}
          shadow-camera-bottom={-72}
          shadow-bias={-0.0005}
        />
        <directionalLight
          position={[center.x + 56, 34, center.z + 18]}
          intensity={0.95}
          color="#b694ff"
        />

        <SkyAndAtmosphere center={center} round={s.round} reduced={reduced} />

        <OceanShader
          s={s}
          center={center}
          astrolabePos={astrolabePos}
          tactical={cameraMode === 'tactical'}
          reduced={reduced}
        />

        <MeridianAstrolabe
          position={[astrolabePos.x, astrolabePos.y, astrolabePos.z]}
          corridorOpen={corridorOpen}
          defenseCharges={s.defenseCharges}
          reduced={reduced}
        />

        <Suspense fallback={null}>
          <IllustratedTerrain
            s={s}
            corridorOpen={corridorOpen}
            reduced={reduced}
          />
        </Suspense>

        <Suspense fallback={null}>
          <TacticalOverlays
            s={s}
            center={center}
            selected={selected}
            activeWeaponId={activeWeaponId}
            activeAbilityId={activeAbilityId}
            interactionMode={interactionMode}
            hoveredHex={hoveredHex}
            onHoverHex={onHoverHex}
            onHexClick={onHexClick}
            reachablePaths={reachablePaths}
            validTranslationHexes={validTranslationHexes}
            titleMode={titleMode}
          />

          {visibleFormations.map((f) => {
            const isTarget = activeTargets.has(f.id);
            const isHovered =
              !!hoveredHex &&
              hoveredHex.q === f.position.q &&
              hoveredHex.r === f.position.r;
            return (
              <ShipUnit
                key={`${s.scenarioId}-${f.id}-${f.faction}-${f.archetype}`}
                f={f}
                selected={!titleMode && selectedId === f.id}
                isActive={!titleMode && s.activeFormationId === f.id}
                isValidTarget={!titleMode && isTarget}
                isHoveredTarget={!titleMode && isTarget && isHovered}
                onSelect={() => {
                  if (!titleMode) onSelectShip(f.id);
                }}
                reduced={reduced}
                speed={speed}
                recentPath={shipPaths[f.id]}
                showPlates={!titleMode && showPlates}
              />
            );
          })}

          <CombatVFX vfxQueue={vfxQueue} reduced={reduced} />

          <PostAndEnvironment reduced={reduced} />

          <CameraRig
            center={center}
            focus={focus}
            cameraMode={cameraMode}
            revision={cameraRevision}
            titleMode={titleMode}
            reduced={reduced}
            shakeToken={shakeToken}
          />
        </Suspense>
      </Canvas>
    </CanvasErrorBoundary>
  );
}
