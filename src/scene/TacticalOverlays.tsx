'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import * as THREE from 'three';
import { Formation, GameState, Hex } from '@/game/types';
import { arcContains, distance, key } from '@/game/hex';
import { has, living, los, terrainAt, visible } from '@/game/engine';
import { getTargetsFromHex, summarizeMovePath } from '@/components/gameHelpers';
import {
  InteractionMode,
  SCENE_SCALE,
  sceneWorld,
  TablePingEvent,
  worldToHex,
} from './sceneTypes';

const HEX_RING_POINTS = Array.from({ length: 7 }, (_, i) => {
  const a = Math.PI / 6 + (i * Math.PI) / 3;
  return new THREE.Vector3(
    Math.cos(a) * 0.93 * SCENE_SCALE,
    0.2,
    Math.sin(a) * 0.93 * SCENE_SCALE
  );
});

const SHARED_HEX_GEO = new THREE.CircleGeometry(0.9 * SCENE_SCALE, 6);
SHARED_HEX_GEO.rotateX(-Math.PI / 2);
SHARED_HEX_GEO.rotateY(Math.PI / 6);

const HEX_BORDER_OFFSETS = Array.from({ length: 6 }, (_, i) => {
  const a1 = Math.PI / 6 + (i * Math.PI) / 3;
  const a2 = Math.PI / 6 + ((i + 1) * Math.PI) / 3;
  const r = 0.88 * SCENE_SCALE;
  return [
    Math.cos(a1) * r,
    Math.sin(a1) * r,
    Math.cos(a2) * r,
    Math.sin(a2) * r,
  ] as const;
});

/**
 * Batched instanced hex overlay layer:
 * renders N hex fills + N hex outlines in just 2 draw calls total instead of 2N!
 */
function InstancedHexField({
  hexes,
  fillColor,
  fillOpacity,
  borderColor,
  borderOpacity = 0.72,
  y = 0.18,
  showBorder = true,
}: {
  hexes: Hex[];
  fillColor: string;
  fillOpacity: number;
  borderColor: string;
  borderOpacity?: number;
  y?: number;
  showBorder?: boolean;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < hexes.length; i++) {
      const p = sceneWorld(hexes[i]);
      dummy.position.set(p.x, y, p.z);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.count = hexes.length;
    mesh.instanceMatrix.needsUpdate = true;
  }, [hexes, y]);

  const borderGeo = useMemo(() => {
    if (!showBorder || hexes.length === 0) return null;
    const positions = new Float32Array(hexes.length * 6 * 2 * 3);
    let idx = 0;
    for (const h of hexes) {
      const p = sceneWorld(h);
      for (const [x1, z1, x2, z2] of HEX_BORDER_OFFSETS) {
        positions[idx++] = p.x + x1;
        positions[idx++] = y + 0.02;
        positions[idx++] = p.z + z1;
        positions[idx++] = p.x + x2;
        positions[idx++] = y + 0.02;
        positions[idx++] = p.z + z2;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return g;
  }, [hexes, y, showBorder]);

  useEffect(() => {
    return () => {
      borderGeo?.dispose();
    };
  }, [borderGeo]);

  if (hexes.length === 0) return null;

  return (
    <group>
      <instancedMesh
        ref={meshRef}
        args={[SHARED_HEX_GEO, undefined, Math.max(1, hexes.length)]}
        frustumCulled={false}
      >
        <meshBasicMaterial
          color={fillColor}
          transparent
          opacity={fillOpacity}
          depthWrite={false}
        />
      </instancedMesh>
      {borderGeo && (
        <lineSegments geometry={borderGeo} frustumCulled={false}>
          <lineBasicMaterial
            color={borderColor}
            transparent
            opacity={borderOpacity}
            depthWrite={false}
          />
        </lineSegments>
      )}
    </group>
  );
}

/** Animated expanding golden sonar ping ring for DM tabletop deliberation (Shift+Click). */
function TablePingRing({ ping, reduced }: { ping: TablePingEvent; reduced: boolean }) {
  const outerRef = useRef<THREE.Mesh>(null);
  const innerRef = useRef<THREE.Mesh>(null);
  const pos = useMemo(() => sceneWorld(ping.hex), [ping.hex]);

  useFrame(() => {
    const elapsed = (Date.now() - ping.createdAt) / 1000;
    const p = Math.min(1, elapsed / 3.2);
    if (outerRef.current) {
      const sc = reduced ? 1.1 : 0.4 + ((elapsed * 1.15) % 1) * 1.45;
      outerRef.current.scale.setScalar(sc);
      const mat = outerRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, (1 - p) * 0.9);
    }
    if (innerRef.current) {
      const mat = innerRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, (1 - p) * 0.85);
    }
  });

  return (
    <group position={[pos.x, 0.28, pos.z]}>
      <mesh ref={outerRef} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.78 * SCENE_SCALE, 0.94 * SCENE_SCALE, 36]} />
        <meshBasicMaterial
          color="#ffe07a"
          transparent
          opacity={0.9}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <mesh ref={innerRef} rotation={[-Math.PI / 2, 0, Math.PI / 6]}>
        <ringGeometry args={[0.32 * SCENE_SCALE, 0.45 * SCENE_SCALE, 6]} />
        <meshBasicMaterial
          color="#fff4c4"
          transparent
          opacity={0.85}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

interface TacticalOverlaysProps {
  s: GameState;
  center: THREE.Vector3;
  selected: Formation | undefined;
  activeWeaponId: string | null;
  hoveredWeaponId: string | null;
  activeAbilityId: string | null;
  interactionMode: InteractionMode;
  hoveredHex: Hex | null;
  onHoverHex: (h: Hex | null) => void;
  onHexClick: (h: Hex, shiftKey?: boolean) => void;
  reachablePaths: Map<string, Hex[]>;
  validTranslationHexes: Set<string>;
  showThreatZones: boolean;
  opRangeOverlay: { hex: Hex; radius: number } | null;
  pings: TablePingEvent[];
  reduced: boolean;
  titleMode?: boolean;
}

export function TacticalOverlays({
  s,
  center,
  selected,
  activeWeaponId,
  hoveredWeaponId,
  activeAbilityId,
  interactionMode,
  hoveredHex,
  onHoverHex,
  onHexClick,
  reachablePaths,
  validTranslationHexes,
  showThreatZones,
  opRangeOverlay,
  pings,
  reduced,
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
    const list: Hex[] = [];
    for (const [, path] of reachablePaths.entries()) {
      const dest = path.at(-1);
      if (dest) list.push(dest);
    }
    return list;
  }, [showReachable, reachablePaths]);

  const hoveredMovePath = useMemo(() => {
    if (!showReachable || !selected || !hoveredHex) return null;
    const path = reachablePaths.get(key(hoveredHex));
    if (!path || path.length === 0) return null;
    const pts: [number, number, number][] = [];
    const start = sceneWorld(selected.position);
    pts.push([start.x, 0.34, start.z]);
    for (const step of path) {
      const p = sceneWorld(step);
      pts.push([p.x, 0.34, p.z]);
    }
    const summary = summarizeMovePath(s, selected, path);
    const destSightlines = getTargetsFromHex(s, selected, hoveredHex);
    return { pts, dest: hoveredHex, summary, destSightlines };
  }, [showReachable, selected, hoveredHex, reachablePaths, s]);

  // Live Weapon Firing Arc (works on active armed weapon OR hovering any weapon button!)
  const previewWeaponId = activeWeaponId ?? hoveredWeaponId;
  const weaponArcHexes = useMemo(() => {
    if (titleMode || !selected || selected.hull <= 0 || !previewWeaponId) return [];
    const w = selected.weapons.find((wp) => wp.id === previewWeaponId);
    if (!w) return [];
    return s.terrain
      .filter((t) => {
        const d = distance(selected.position, t.hex);
        return (
          d >= w.minRange &&
          d <= w.maxRange &&
          arcContains(selected.position, selected.facing, t.hex, w.arc) &&
          los(s, selected.position, t.hex)
        );
      })
      .map((t) => t.hex);
  }, [titleMode, selected, s, previewWeaponId]);

  // Enemy Threat Zones (selected enemy weapons OR toggled Threat overlay for Batteries + Interdictors)
  const enemyThreatHexes = useMemo(() => {
    if (titleMode) return [];
    const out = new Map<string, Hex>();

    const enemiesToProject: Formation[] = [];
    if (selected && selected.faction === 'concordance' && selected.hull > 0) {
      enemiesToProject.push(selected);
    }
    if (showThreatZones) {
      for (const f of living(s, 'concordance')) {
        if (!visible(s, f)) continue;
        if (f.static || f.archetype === 'interdictor' || f.archetype === 'command') {
          if (!enemiesToProject.includes(f)) enemiesToProject.push(f);
        }
      }
    }
    if (enemiesToProject.length === 0) return [];

    for (const enemy of enemiesToProject) {
      if (has(enemy, 'disabled')) continue;
      // Interdictor anti-teleport 3-hex aura
      if (enemy.archetype === 'interdictor') {
        for (const t of s.terrain) {
          const d = distance(enemy.position, t.hex);
          if (d >= 1 && d <= 3) out.set(key(t.hex), t.hex);
        }
      }
      // Primary weapons
      for (const w of enemy.weapons) {
        for (const t of s.terrain) {
          const d = distance(enemy.position, t.hex);
          if (
            d >= w.minRange &&
            d <= w.maxRange &&
            arcContains(enemy.position, enemy.facing, t.hex, w.arc) &&
            los(s, enemy.position, t.hex)
          ) {
            out.set(key(t.hex), t.hex);
          }
        }
      }
    }
    return [...out.values()];
  }, [titleMode, selected, showThreatZones, s]);

  // Special Operation Trigger Range Projection (gold ring when hovering an Op card)
  const opRangeHexes = useMemo(() => {
    if (titleMode || !opRangeOverlay) return [];
    return s.terrain
      .filter((t) => distance(opRangeOverlay.hex, t.hex) <= opRangeOverlay.radius)
      .map((t) => t.hex);
  }, [titleMode, opRangeOverlay, s.terrain]);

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
      {/* Fast raycast ocean picking plane */}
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
            onHexClick(h, e.nativeEvent.shiftKey);
          }
        }}
      >
        <planeGeometry args={[520, 360]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* Batched Deployment Zone Glow (2 draw calls) */}
      <InstancedHexField
        hexes={deployHexes}
        fillColor="#7c56cf"
        fillOpacity={0.22}
        borderColor="#c2a4ff"
        borderOpacity={0.78}
        y={0.18}
      />

      {/* Batched Reachable Movement Hexes (2 draw calls) */}
      <InstancedHexField
        hexes={reachableHexList}
        fillColor="#35b8a7"
        fillOpacity={0.17}
        borderColor="#6ee5d4"
        borderOpacity={0.68}
        y={0.18}
      />

      {/* Batched Enemy Threat Envelope (Crimson) */}
      <InstancedHexField
        hexes={enemyThreatHexes}
        fillColor="#d94545"
        fillOpacity={0.14}
        borderColor="#ff7366"
        borderOpacity={0.46}
        y={0.16}
        showBorder={enemyThreatHexes.length <= 75}
      />

      {/* Batched Foundry Operation Trigger Range Overlay (Gold) */}
      <InstancedHexField
        hexes={opRangeHexes}
        fillColor="#e5b856"
        fillOpacity={0.16}
        borderColor="#ffe08a"
        borderOpacity={0.62}
        y={0.19}
        showBorder={false}
      />

      {/* Batched Weapon Firing Arc Projection (Amber — live on hover OR armed!) */}
      <InstancedHexField
        hexes={weaponArcHexes}
        fillColor="#e89a4a"
        fillOpacity={interactionMode === 'weapon' ? 0.22 : 0.14}
        borderColor="#f7c478"
        borderOpacity={interactionMode === 'weapon' ? 0.72 : 0.45}
        y={0.19}
      />

      {/* Batched Emergency Translation Portals */}
      <InstancedHexField
        hexes={translationHexes}
        fillColor="#a96eff"
        fillOpacity={0.28}
        borderColor="#e5c8ff"
        borderOpacity={0.85}
        y={0.2}
      />

      {/* Live 3D Sailing Route Spline + Ghost Heading + Cost/Hazard Pill + XCOM Destination Sightlines */}
      {hoveredMovePath && selected && (
        <group>
          <Line points={hoveredMovePath.pts} color="#8efae6" lineWidth={3.6} />
          {hoveredMovePath.pts.slice(1).map((pt, idx) => (
            <mesh key={idx} position={[pt[0], 0.36, pt[2]]}>
              <sphereGeometry
                args={[idx === hoveredMovePath.pts.length - 2 ? 0.24 : 0.13, 10, 10]}
              />
              <meshBasicMaterial
                color={
                  hoveredMovePath.summary.entersStorm && idx === hoveredMovePath.pts.length - 2
                    ? '#d988ff'
                    : idx === hoveredMovePath.pts.length - 2
                      ? '#ffe596'
                      : '#8efae6'
                }
              />
            </mesh>
          ))}

          {/* Ghost destination heading chevron */}
          {hoveredWorld && (
            <group
              position={[hoveredWorld.x, 0.22, hoveredWorld.z]}
              rotation={[0, -selected.facing * (Math.PI / 3), 0]}
            >
              <mesh position={[1.15, 0, 0]} rotation={[-Math.PI / 2, 0, -Math.PI / 2]}>
                <coneGeometry args={[0.24, 0.52, 3]} />
                <meshBasicMaterial color="#ffe596" transparent opacity={0.92} />
              </mesh>
            </group>
          )}

          {/* XCOM Destination Sightlines: show which enemies become targetable from this hovered hex! */}
          {hoveredWorld &&
            hoveredMovePath.destSightlines.map(({ target }) => {
              const tp = sceneWorld(target.position);
              return (
                <group key={`sight-${target.id}`}>
                  <Line
                    points={[
                      [hoveredWorld.x, 0.65, hoveredWorld.z],
                      [tp.x, 0.85, tp.z],
                    ]}
                    color="#ffba5c"
                    lineWidth={2.0}
                    dashed
                    dashSize={0.55}
                    gapSize={0.35}
                  />
                  <mesh position={[tp.x, 0.24, tp.z]} rotation={[-Math.PI / 2, 0, 0]}>
                    <ringGeometry args={[1.38, 1.56, 6]} />
                    <meshBasicMaterial color="#ffba5c" transparent opacity={0.86} depthWrite={false} />
                  </mesh>
                </group>
              );
            })}

          {/* Compact Destination Cost / Hazard / Target-Count Floating Pill */}
          {hoveredWorld && (
            <Html
              position={[hoveredWorld.x, 1.05, hoveredWorld.z - 0.65]}
              center
              zIndexRange={[8, 0]}
              style={{ pointerEvents: 'none' }}
            >
              <div className="move-preview-pill">
                <span className="mp-cost">1 AP · {hoveredMovePath.summary.cost} MV</span>
                {hoveredMovePath.destSightlines.length > 0 && (
                  <span className="mp-targets">
                    ◎ {hoveredMovePath.destSightlines.length} IN ARC
                  </span>
                )}
                {hoveredMovePath.summary.entersStorm && (
                  <span className="mp-warn storm">⚡ STORM (−6 HP)</span>
                )}
                {hoveredMovePath.summary.entersRough && (
                  <span className="mp-warn">ROUGH (2 MV)</span>
                )}
                {hoveredMovePath.summary.includesReverse && (
                  <span className="mp-warn">REVERSE (+1)</span>
                )}
              </div>
            </Html>
          )}
        </group>
      )}

      {/* DM Tabletop Deliberation Sonar Pings (Shift+Click) */}
      {pings.map((ping) => (
        <TablePingRing key={ping.id} ping={ping} reduced={reduced} />
      ))}

      {/* Crisp Hover Cursor Hex */}
      {hoveredWorld && hoveredTerrain && (
        <group position={[hoveredWorld.x, 0.05, hoveredWorld.z]}>
          <Line
            points={HEX_RING_POINTS}
            color={
              hoveredIsTeleport
                ? '#e6c2ff'
                : hoveredIsReachable
                  ? '#9effeb'
                  : '#f2d38a'
            }
            lineWidth={2.4}
          />
        </group>
      )}
    </group>
  );
}
