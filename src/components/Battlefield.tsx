'use client';
import { Component, ReactNode, Suspense, useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { world } from '@/game/hex';
import { visible } from '@/game/engine';
import { BattlefieldSceneProps } from '@/scene/sceneTypes';
import { OceanShader } from '@/scene/OceanShader';
import { SkyAndAtmosphere } from '@/scene/SkyAndAtmosphere';
import { MeridianAstrolabe } from '@/scene/MeridianAstrolabe';
import { TerrainFeatures } from '@/scene/TerrainFeatures';
import { TacticalOverlays } from '@/scene/TacticalOverlays';
import { ShipUnit } from '@/scene/ShipModels';
import { CombatVFX } from '@/scene/CombatVFX';
import { CameraRig } from '@/scene/CameraRig';
import { PostAndEnvironment } from '@/scene/PostAndEnvironment';
import { VolumetricFog } from '@/scene/VolumetricFog';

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
    const p = world({ q: (s.width - 1) / 2, r: (s.height - 1) / 2 });
    return new THREE.Vector3(p.x, 0, p.z);
  }, [s.width, s.height]);

  const astrolabePos = useMemo(() => {
    const p = world({ q: s.width + 2.8, r: (s.height - 1) / 2 });
    return new THREE.Vector3(p.x, 0, p.z);
  }, [s.width, s.height]);

  const selected = s.formations.find((f) => f.id === selectedId);

  const focus = useMemo(() => {
    if (!focusSelected || !selected) return null;
    const p = world(selected.position);
    return new THREE.Vector3(p.x, 0.3, p.z);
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

  return (
    <CanvasErrorBoundary resetKey={`${s.gameId}-${titleMode ? 'title' : 'play'}`}>
      <Canvas
        shadows
        dpr={[1, 1.5]}
        camera={{
          position: [center.x - 16, 14.5, center.z + 20],
          fov: 46,
          near: 0.2,
          far: 260,
        }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.24,
        }}
      >
        <color attach="background" args={['#09111c']} />
        {cameraMode !== 'tactical' && (
          <fogExp2 attach="fog" args={['#0e1728', s.round === 2 ? 0.0155 : 0.0108]} />
        )}

        {/* Shattered Teeth Dual-Tone Dramatic Lighting: Western Sunset Rim + Eastern Arcane Glow */}
        <hemisphereLight args={['#a4bce0', '#183440', 1.15]} />
        <directionalLight
          position={[center.x - 28, 24, center.z - 14]}
          intensity={2.4}
          color="#ffd0a1"
          castShadow
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
          shadow-camera-near={4}
          shadow-camera-far={120}
          shadow-camera-left={-32}
          shadow-camera-right={32}
          shadow-camera-top={32}
          shadow-camera-bottom={-32}
          shadow-bias={-0.0008}
        />
        <directionalLight
          position={[center.x + 34, 18, center.z + 12]}
          intensity={1.65}
          color="#c49eff"
        />

        <Suspense fallback={null}>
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

          <TerrainFeatures
            s={s}
            corridorOpen={corridorOpen}
            reduced={reduced}
          />

          <VolumetricFog
            s={s}
            center={center}
            astrolabePos={astrolabePos}
            corridorOpen={corridorOpen}
            reduced={reduced}
          />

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
