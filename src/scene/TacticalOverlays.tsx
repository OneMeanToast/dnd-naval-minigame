'use client';
import { useMemo } from 'react';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import { Formation, GameState, Hex } from '@/game/types';
import { arcContains, distance, key } from '@/game/hex';
import { terrainAt } from '@/game/engine';
import { InteractionMode, SCENE_SCALE, sceneWorld, worldToHex } from './sceneTypes';

const HEX_RING_POINTS = Array.from({ length: 7 }, (_, i) => {
  const a = Math.PI / 6 + (i * Math.PI) / 3;
  return new THREE.Vector3(
    Math.cos(a) * 0.93 * SCENE_SCALE,
    0.2,
    Math.sin(a) * 0.93 * SCENE_SCALE
  );
});

const SMALL_HEX_RING_POINTS = Array.from({ length: 7 }, (_, i) => {
  const a = Math.PI / 6 + (i * Math.PI) / 3;
  return new THREE.Vector3(
    Math.cos(a) * 0.85 * SCENE_SCALE,
    0.21,
    Math.sin(a) * 0.85 * SCENE_SCALE
  );
});

interface TacticalOverlaysProps {
  s: GameState;
  center: THREE.Vector3;
  selected: Formation | undefined;
  activeWeaponId: string | null;
  activeAbilityId: string | null;
  interactionMode: InteractionMode;
  hoveredHex: Hex | null;
  onHoverHex: (h: Hex | null) => void;
  onHexClick: (h: Hex) => void;
  reachablePaths: Map<string, Hex[]>;
  validTranslationHexes: Set<string>;
  titleMode?: boolean;
}

export function TacticalOverlays({
  s,
  center,
  selected,
  activeWeaponId,
  activeAbilityId,
  interactionMode,
  hoveredHex,
  onHoverHex,
  onHexClick,
  reachablePaths,
  validTranslationHexes,
  titleMode,
}: TacticalOverlaysProps) {
  const terrainMap = useMemo(() => {
    const m = new Set<string>();
    for (const t of s.terrain) m.add(key(t.hex));
    return m;
  }, [s.terrain]);

  const showReachable =
    !titleMode &&
    s.phase === 'battle_kryn_activation' &&
    selected?.faction === 'kryn' &&
    selected.id === s.activeFormationId &&
    selected.ap > 0 &&
    (interactionMode === 'move' || interactionMode === 'select');

  const reachableHexList = useMemo(() => {
    if (!showReachable) return [];
    const list: { hex: Hex; costSteps: number }[] = [];
    for (const [, path] of reachablePaths.entries()) {
      const dest = path.at(-1);
      if (dest) list.push({ hex: dest, costSteps: path.length });
    }
    return list;
  }, [showReachable, reachablePaths]);

  const previewPathPoints = useMemo(() => {
    if (!showReachable || !selected || !hoveredHex) return null;
    const path = reachablePaths.get(key(hoveredHex));
    if (!path || path.length === 0) return null;
    const pts: [number, number, number][] = [];
    const start = sceneWorld(selected.position);
    pts.push([start.x, 0.3, start.z]);
    for (const step of path) {
      const p = sceneWorld(step);
      pts.push([p.x, 0.3, p.z]);
    }
    return pts;
  }, [showReachable, selected, hoveredHex, reachablePaths]);

  const weaponArcHexes = useMemo(() => {
    if (titleMode || !selected || selected.hull <= 0) return [];
    const showArc =
      interactionMode === 'weapon' ||
      (selected.faction === 'kryn' && selected.id === s.activeFormationId && activeWeaponId);
    if (!showArc) return [];
    const w = selected.weapons.find((wp) => wp.id === activeWeaponId);
    if (!w) return [];
    return s.terrain
      .filter((t) => {
        const d = distance(selected.position, t.hex);
        return (
          d >= w.minRange &&
          d <= w.maxRange &&
          arcContains(selected.position, selected.facing, t.hex, w.arc)
        );
      })
      .map((t) => t.hex);
  }, [titleMode, selected, interactionMode, s.activeFormationId, s.terrain, activeWeaponId]);

  const translationHexes = useMemo(() => {
    if (
      titleMode ||
      interactionMode !== 'ability' ||
      activeAbilityId !== 'emergency_translation'
    ) {
      return [];
    }
    return s.terrain
      .filter((t) => validTranslationHexes.has(key(t.hex)))
      .map((t) => t.hex);
  }, [titleMode, interactionMode, activeAbilityId, s.terrain, validTranslationHexes]);

  const deployHexes = useMemo(() => {
    if (titleMode || s.phase !== 'deployment') return [];
    return s.deploymentZones;
  }, [titleMode, s.phase, s.deploymentZones]);

  const hoveredWorld = hoveredHex ? sceneWorld(hoveredHex) : null;
  const hoveredTerrain = hoveredHex ? terrainAt(s, hoveredHex) : undefined;
  const hoveredIsReachable =
    showReachable && hoveredHex ? reachablePaths.has(key(hoveredHex)) : false;
  const hoveredIsTeleport =
    interactionMode === 'ability' &&
    activeAbilityId === 'emergency_translation' &&
    hoveredHex
      ? validTranslationHexes.has(key(hoveredHex))
      : false;

  if (titleMode) return null;

  return (
    <group>
      {/* Fast raycast ocean picking plane scaled to cover the entire enlarged 30x22 archipelago */}
      <mesh
        position={[center.x, 0.1, center.z]}
        rotation={[-Math.PI / 2, 0, 0]}
        onPointerMove={(e) => {
          const h = worldToHex(e.point.x, e.point.z);
          if (terrainMap.has(key(h))) {
            if (!hoveredHex || hoveredHex.q !== h.q || hoveredHex.r !== h.r) {
              onHoverHex(h);
            }
          } else if (hoveredHex) {
            onHoverHex(null);
          }
        }}
        onPointerOut={() => onHoverHex(null)}
        onClick={(e) => {
          e.stopPropagation();
          const h = worldToHex(e.point.x, e.point.z);
          if (terrainMap.has(key(h))) {
            onHexClick(h);
          }
        }}
      >
        <planeGeometry args={[280, 240]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* Deployment Zone Glow */}
      {deployHexes.map((h) => {
        const p = sceneWorld(h);
        return (
          <group key={`dep-${key(h)}`} position={[p.x, 0, p.z]}>
            <mesh rotation={[-Math.PI / 2, 0, Math.PI / 6]} position={[0, 0.18, 0]}>
              <circleGeometry args={[0.91 * SCENE_SCALE, 6]} />
              <meshBasicMaterial
                color="#7c56cf"
                transparent
                opacity={0.22}
                depthWrite={false}
              />
            </mesh>
            <Line points={HEX_RING_POINTS} color="#b998ff" lineWidth={1.2} />
          </group>
        );
      })}

      {/* Reachable Movement Hexes */}
      {reachableHexList.map(({ hex }) => {
        const p = sceneWorld(hex);
        const isHov = hoveredHex && hoveredHex.q === hex.q && hoveredHex.r === hex.r;
        return (
          <group key={`reach-${key(hex)}`} position={[p.x, 0, p.z]}>
            <mesh rotation={[-Math.PI / 2, 0, Math.PI / 6]} position={[0, 0.18, 0]}>
              <circleGeometry args={[0.9 * SCENE_SCALE, 6]} />
              <meshBasicMaterial
                color={isHov ? '#72f0d6' : '#35b8a7'}
                transparent
                opacity={isHov ? 0.34 : 0.16}
                depthWrite={false}
              />
            </mesh>
            <Line
              points={SMALL_HEX_RING_POINTS}
              color={isHov ? '#b3fff0' : '#63d8c6'}
              lineWidth={isHov ? 2.2 : 1.1}
            />
          </group>
        );
      })}

      {/* Live 3D Sailing Route Path Spline */}
      {previewPathPoints && previewPathPoints.length >= 2 && (
        <group>
          <Line points={previewPathPoints} color="#8efae6" lineWidth={3.5} />
          {previewPathPoints.slice(1).map((pt, idx) => (
            <mesh key={idx} position={[pt[0], 0.32, pt[2]]}>
              <sphereGeometry
                args={[idx === previewPathPoints.length - 2 ? 0.22 : 0.13, 10, 10]}
              />
              <meshBasicMaterial
                color={idx === previewPathPoints.length - 2 ? '#ffe596' : '#8efae6'}
              />
            </mesh>
          ))}
        </group>
      )}

      {/* Weapon Firing Arc Projection */}
      {weaponArcHexes.map((h) => {
        const p = sceneWorld(h);
        return (
          <group key={`arc-${key(h)}`} position={[p.x, 0, p.z]}>
            <mesh rotation={[-Math.PI / 2, 0, Math.PI / 6]} position={[0, 0.17, 0]}>
              <circleGeometry args={[0.9 * SCENE_SCALE, 6]} />
              <meshBasicMaterial
                color="#e89a4a"
                transparent
                opacity={interactionMode === 'weapon' ? 0.19 : 0.08}
                depthWrite={false}
              />
            </mesh>
            {interactionMode === 'weapon' && (
              <Line points={HEX_RING_POINTS} color="#f5bd6e" lineWidth={0.9} />
            )}
          </group>
        );
      })}

      {/* Emergency Translation Portals */}
      {translationHexes.map((h) => {
        const p = sceneWorld(h);
        return (
          <group key={`tp-${key(h)}`} position={[p.x, 0, p.z]}>
            <mesh rotation={[-Math.PI / 2, 0, Math.PI / 6]} position={[0, 0.2, 0]}>
              <circleGeometry args={[0.88 * SCENE_SCALE, 6]} />
              <meshBasicMaterial
                color="#a96eff"
                transparent
                opacity={0.28}
                depthWrite={false}
              />
            </mesh>
            <Line points={HEX_RING_POINTS} color="#e2c2ff" lineWidth={1.8} />
          </group>
        );
      })}

      {/* Crisp Hover Cursor Hex */}
      {hoveredWorld && hoveredTerrain && (
        <group position={[hoveredWorld.x, 0.04, hoveredWorld.z]}>
          <Line
            points={HEX_RING_POINTS}
            color={
              hoveredIsTeleport
                ? '#e6c2ff'
                : hoveredIsReachable
                  ? '#9effeb'
                  : '#f2d38a'
            }
            lineWidth={2.2}
          />
        </group>
      )}
    </group>
  );
}
