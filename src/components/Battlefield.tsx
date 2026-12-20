'use client';
import { Component, ReactNode, Suspense, useMemo, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { visible } from '@/game/engine';
import { getShotBreakdown } from './gameHelpers';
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
    hoveredWeaponId,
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
    showThreatZones,
    opRangeOverlay,
    pings,
    cameraMode,
    reduced,
    speed,
    focusSelected,
    cinematicTarget,
    cameraRevision,
    vfxQueue,
    shipPaths,
    shipHits,
    shipFires,
    showPlates,
  } = props;

  const qaMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).has('qa');

  const [softwareGpu, setSoftwareGpu] = useState(qaMode);
  const lowTier = qaMode || softwareGpu;

  const center = useMemo(() => {
    const p = sceneWorld({ q: (s.width - 1) / 2, r: (s.height - 1) / 2 });
    return new THREE.Vector3(p.x, 0, p.z);
  }, [s.width, s.height]);

  const mapSpan = useMemo(() => {
    const cornerA = sceneWorld({ q: 0, r: 0 });
    const cornerB = sceneWorld({ q: s.width - 1, r: s.height - 1 });
    return Math.max(Math.abs(cornerB.x - cornerA.x), Math.abs(cornerB.z - cornerA.z));
  }, [s.width, s.height]);

  const astrolabePos = useMemo(() => {
    const p = sceneWorld({ q: s.width + 3.8, r: (s.height - 1) / 2 });
    return new THREE.Vector3(p.x, 0, p.z);
  }, [s.width, s.height]);

  const selected = s.formations.find((f) => f.id === selectedId);

  const focus = useMemo(() => {
    if (!focusSelected || !selected) return null;
    const p = sceneWorld(selected.position);
    return new THREE.Vector3(p.x, 0.4, p.z);
  }, [focusSelected, selected]);

  const cinematicVec = useMemo(() => {
    if (!cinematicTarget) return null;
    const p = sceneWorld(cinematicTarget);
    return new THREE.Vector3(p.x, 0.4, p.z);
  }, [cinematicTarget]);

  const corridorOpen =
    s.routeOpenRounds > 0 ||
    s.defenseCharges === 0 ||
    s.formations.filter((f) => f.static).every((f) => f.hull === 0);

  const latestVfx = vfxQueue.at(-1);
  const shakeToken = useMemo(() => {
    if (!latestVfx) return 0;
    return latestVfx.critical || latestVfx.destroyed || latestVfx.kind === 'aether_lance'
      ? latestVfx.id
      : 0;
  }, [latestVfx]);

  const shakeDelayMs = latestVfx?.kind === 'aether_lance' ? 160 : 500;

  const activeTargets =
    interactionMode === 'weapon'
      ? validWeaponTargets
      : interactionMode === 'ability'
        ? validAbilityTargets
        : new Set<string>();

  const activeWeapon = useMemo(
    () => selected?.weapons.find((w) => w.id === activeWeaponId) ?? null,
    [selected, activeWeaponId]
  );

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
        frameloop={reduced ? 'demand' : 'always'}
        shadows={!lowTier}
        dpr={lowTier ? 1 : [1, 1.5]}
        camera={{
          position: [center.x - 6, 52, center.z + 48],
          fov: 42,
          near: 0.4,
          far: 1600,
        }}
        gl={{
          antialias: !lowTier,
          preserveDrawingBuffer: qaMode,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.15,
        }}
        onCreated={({ gl }) => {
          try {
            const ctx = gl.getContext();
            const dbg = ctx.getExtension('WEBGL_debug_renderer_info');
            const rendererStr = dbg
              ? String(ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '')
              : String(ctx.getParameter(ctx.RENDERER) ?? '');
            if (/swiftshader|llvmpipe|software|mesa/i.test(rendererStr)) {
              setSoftwareGpu(true);
            }
          } catch {
            // Ignore probe failures on restricted WebGL contexts
          }
        }}
      >
        <color attach="background" args={['#071422']} />
        {cameraMode !== 'tactical' && (
          <fog attach="fog" args={['#071522', 260, 860]} />
        )}

        {/* Dramatic Shattered Teeth Side-Lighting to sculpt 2.5D normal maps & ship silhouettes */}
        <hemisphereLight args={['#a4c7eb', '#0b1c2a', 0.92]} />
        <directionalLight
          position={[center.x - 75, 46, center.z - 28]}
          intensity={2.9}
          color="#ffdfa8"
          castShadow={!lowTier}
          shadow-mapSize-width={512}
          shadow-mapSize-height={512}
          shadow-camera-near={10}
          shadow-camera-far={380}
          shadow-camera-left={-135}
          shadow-camera-right={135}
          shadow-camera-top={135}
          shadow-camera-bottom={-135}
          shadow-bias={-0.0005}
        />
        <directionalLight
          position={[center.x + 85, 32, center.z + 32]}
          intensity={1.45}
          color="#b990ff"
        />

        <SkyAndAtmosphere center={center} round={s.round} reduced={reduced} />

        <OceanShader
          s={s}
          center={center}
          astrolabePos={astrolabePos}
          tactical={cameraMode === 'tactical'}
          reduced={reduced}
          lowTier={lowTier}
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
            tactical={cameraMode === 'tactical'}
            lowTier={lowTier}
          />
        </Suspense>

        <Suspense fallback={null}>
          <TacticalOverlays
            s={s}
            center={center}
            selected={selected}
            activeWeaponId={activeWeaponId}
            hoveredWeaponId={hoveredWeaponId}
            activeAbilityId={activeAbilityId}
            interactionMode={interactionMode}
            hoveredHex={hoveredHex}
            onHoverHex={onHoverHex}
            onHexClick={onHexClick}
            reachablePaths={reachablePaths}
            validTranslationHexes={validTranslationHexes}
            showThreatZones={showThreatZones}
            opRangeOverlay={opRangeOverlay}
            pings={pings}
            reduced={reduced}
            titleMode={titleMode}
          />

          {visibleFormations.map((f) => {
            const isTarget = activeTargets.has(f.id);
            const isHovered =
              !!hoveredHex &&
              hoveredHex.q === f.position.q &&
              hoveredHex.r === f.position.r;
            const hitChanceBadge =
              !titleMode &&
              interactionMode === 'weapon' &&
              isTarget &&
              selected &&
              activeWeapon
                ? `${getShotBreakdown(s, selected, f, activeWeapon).hitChancePct}%`
                : null;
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
                cameraMode={cameraMode}
                reduced={reduced}
                speed={speed}
                recentPath={shipPaths[f.id]}
                hitReaction={shipHits[f.id]}
                fireToken={shipFires[f.id]}
                hitChanceBadge={hitChanceBadge}
                showPlates={!titleMode && showPlates}
              />
            );
          })}

          <CombatVFX vfxQueue={vfxQueue} reduced={reduced} />

          <PostAndEnvironment reduced={reduced} />

          <CameraRig
            center={center}
            mapSpan={mapSpan}
            focus={focus}
            cinematicTarget={cinematicVec}
            cameraMode={cameraMode}
            revision={cameraRevision}
            titleMode={titleMode}
            reduced={reduced}
            shakeToken={shakeToken}
            shakeDelayMs={shakeDelayMs}
          />
        </Suspense>
      </Canvas>
    </CanvasErrorBoundary>
  );
}
