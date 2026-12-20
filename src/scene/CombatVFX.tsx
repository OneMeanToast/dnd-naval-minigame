'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import * as THREE from 'three';
import { CombatEffectEvent, SCENE_SCALE, sceneWorld } from './sceneTypes';

function VolleyEffect({
  evt,
  reduced,
}: {
  evt: CombatEffectEvent;
  reduced: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const smokeRef = useRef<THREE.Group>(null);
  const impactRef = useRef<THREE.Group>(null);
  const secondaryRef = useRef<THREE.Mesh>(null);
  const shieldRingRef = useRef<THREE.Mesh>(null);
  const flashRef = useRef<THREE.Mesh>(null);
  const age = useRef(0);

  // Sync floating damage callout with actual projectile impact (t = 0.50s)
  const [impactArrived, setImpactArrived] = useState(reduced);
  useEffect(() => {
    if (reduced) {
      setImpactArrived(true);
      return;
    }
    const timer = window.setTimeout(() => setImpactArrived(true), 500);
    return () => window.clearTimeout(timer);
  }, [reduced]);

  const fromW = useMemo(() => sceneWorld(evt.from), [evt.from]);
  const toW = useMemo(() => sceneWorld(evt.to), [evt.to]);

  const shots = useMemo(() => {
    const yaw = -evt.fromFacing * (Math.PI / 3);
    const sideOffset =
      evt.weaponArc === 'port' ? -0.48 : evt.weaponArc === 'starboard' ? 0.48 : 0;
    const perpX = -Math.sin(yaw) * sideOffset;
    const perpZ = -Math.cos(yaw) * sideOffset;
    const fwdX = Math.cos(yaw);
    const fwdZ = -Math.sin(yaw);

    return [-0.38, 0, 0.38].map((spread, idx) => {
      const start = new THREE.Vector3(
        fromW.x + perpX + fwdX * spread,
        0.74,
        fromW.z + perpZ + fwdZ * spread
      );
      const end = new THREE.Vector3(
        toW.x + (evt.hit ? (idx - 1) * 0.28 : (idx - 1) * 0.72 + 0.55),
        evt.hit ? 0.68 : 0.14,
        toW.z + (evt.hit ? (idx - 1) * 0.22 : (idx - 1) * 0.62 - 0.45)
      );
      const arcHeight = (1.65 + idx * 0.28) * SCENE_SCALE;
      const curvePts: [number, number, number][] = [];
      for (let step = 0; step <= 12; step++) {
        const p = step / 12;
        const x = THREE.MathUtils.lerp(start.x, end.x, p);
        const y = THREE.MathUtils.lerp(start.y, end.y, p) + Math.sin(p * Math.PI) * arcHeight;
        const z = THREE.MathUtils.lerp(start.z, end.z, p);
        curvePts.push([x, y, z]);
      }
      return {
        start,
        end,
        delay: idx * 0.06,
        arcHeight,
        curvePts,
      };
    });
  }, [fromW, toW, evt.fromFacing, evt.weaponArc, evt.hit]);

  useFrame((_, delta) => {
    age.current += delta;
    const t = age.current;

    if (groupRef.current) {
      groupRef.current.visible = !reduced && t < 1.8;
      shots.forEach((sh, idx) => {
        const ball = groupRef.current?.children[idx] as THREE.Mesh | undefined;
        if (!ball) return;
        const p = (t - sh.delay) / 0.5;
        if (p < 0 || p > 1) {
          ball.visible = false;
        } else {
          ball.visible = true;
          ball.position.lerpVectors(sh.start, sh.end, p);
          ball.position.y += Math.sin(p * Math.PI) * sh.arcHeight;
        }
      });
    }

    if (flashRef.current) {
      flashRef.current.visible = !reduced && t < 0.24;
      flashRef.current.scale.setScalar(1 + t * 5.2);
    }

    // Billowing broadside muzzle smoke puffs
    if (smokeRef.current) {
      const smokeP = t / 0.85;
      smokeRef.current.visible = !reduced && smokeP >= 0 && smokeP <= 1;
      if (smokeP >= 0 && smokeP <= 1) {
        smokeRef.current.children.forEach((child, idx) => {
          const m = child as THREE.Mesh;
          const sc = 0.5 + smokeP * (1.5 + idx * 0.25);
          m.scale.setScalar(sc);
          m.position.y = 0.65 + smokeP * (1.1 + idx * 0.22);
          const mat = m.material as THREE.MeshBasicMaterial;
          mat.opacity = (1 - smokeP) * 0.45;
        });
      }
    }

    // Main Impact Explosion OR Multi-Plume Water Splash (starts at t = 0.50s)
    if (impactRef.current) {
      const impactP = (t - 0.5) / 0.9;
      impactRef.current.visible = !reduced && impactP >= 0 && impactP <= 1;
      if (impactP >= 0 && impactP <= 1) {
        const sc = 0.42 + impactP * (evt.critical ? 2.8 : evt.hit ? 1.9 : 1.7);
        impactRef.current.scale.setScalar(sc);
      }
    }

    // Shield absorption hexagonal ripple
    if (shieldRingRef.current) {
      const sp = (t - 0.5) / 0.65;
      const show = !reduced && (evt.shieldAbsorbed ?? 0) > 0 && sp >= 0 && sp <= 1;
      shieldRingRef.current.visible = show;
      if (show) {
        shieldRingRef.current.scale.setScalar(0.8 + sp * 1.9);
        const mat = shieldRingRef.current.material as THREE.MeshBasicMaterial;
        mat.opacity = (1 - sp) * 0.82;
      }
    }

    // Secondary dramatic detonation when ship is destroyed
    if (secondaryRef.current) {
      const dp = (t - 0.72) / 0.95;
      const show = !reduced && !!evt.destroyed && dp >= 0 && dp <= 1;
      secondaryRef.current.visible = show;
      if (show) {
        secondaryRef.current.scale.setScalar(0.6 + dp * 3.4);
        secondaryRef.current.position.y = 0.8 + dp * 1.6;
        const mat = secondaryRef.current.material as THREE.MeshStandardMaterial;
        mat.opacity = (1 - dp) * 0.85;
      }
    }
  });

  return (
    <group>
      {!reduced && (
        <>
          {/* Glowing cannonball tracer arcs (briefly visible during flight) */}
          {!impactArrived &&
            shots.map((sh, i) => (
              <Line
                key={`tr-${i}`}
                points={sh.curvePts}
                color={evt.critical ? '#ffe17a' : '#ff9f4d'}
                lineWidth={evt.critical ? 2.0 : 1.3}
                transparent
                opacity={0.42}
              />
            ))}

          <group ref={groupRef}>
            {shots.map((sh, i) => (
              <mesh key={i} position={sh.start}>
                <sphereGeometry args={[evt.critical ? 0.18 : 0.13, 10, 10]} />
                <meshStandardMaterial
                  color="#fff6d0"
                  emissive={evt.critical ? '#ffd64d' : '#ff7b24'}
                  emissiveIntensity={4.2}
                  toneMapped={false}
                />
              </mesh>
            ))}
          </group>

          {/* Muzzle flash at firing ship */}
          <mesh ref={flashRef} position={[fromW.x, 0.62, fromW.z]}>
            <dodecahedronGeometry args={[0.28, 0]} />
            <meshStandardMaterial
              color="#fff4cc"
              emissive="#ffaa33"
              emissiveIntensity={4.6}
              toneMapped={false}
              transparent
              opacity={0.85}
            />
          </mesh>

          {/* Billowing broadside cannon smoke */}
          <group ref={smokeRef} position={[fromW.x, 0, fromW.z]}>
            {[-0.45, 0, 0.45].map((off, idx) => (
              <mesh key={idx} position={[off, 0.65, (idx - 1) * 0.25]}>
                <dodecahedronGeometry args={[0.32, 1]} />
                <meshBasicMaterial color="#cbd6de" transparent opacity={0.4} depthWrite={false} />
              </mesh>
            ))}
          </group>

          {/* Impact Fireball or Multi-Plume Water Splash */}
          <group ref={impactRef} position={[toW.x, evt.hit ? 0.68 : 0.16, toW.z]} visible={false}>
            {evt.hit ? (
              <>
                <mesh>
                  <dodecahedronGeometry args={[0.5, 1]} />
                  <meshStandardMaterial
                    color="#fff3cc"
                    emissive={evt.critical ? '#ffcc33' : '#ff5514'}
                    emissiveIntensity={4.8}
                    toneMapped={false}
                    transparent
                    opacity={0.9}
                  />
                </mesh>
                <mesh rotation={[-Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[0.38, 0.68, 24]} />
                  <meshStandardMaterial
                    color="#ffe599"
                    emissive={evt.critical ? '#ffbe26' : '#ff6b1a'}
                    emissiveIntensity={3.6}
                    toneMapped={false}
                    transparent
                    opacity={0.84}
                    side={THREE.DoubleSide}
                  />
                </mesh>
              </>
            ) : (
              <>
                {[-0.28, 0, 0.28].map((dx, i) => (
                  <mesh key={i} position={[dx, 0.32 + (i === 1 ? 0.14 : 0), (i - 1) * 0.16]}>
                    <coneGeometry args={[0.16, i === 1 ? 0.95 : 0.68, 8]} />
                    <meshBasicMaterial color="#dcf7ff" transparent opacity={0.74} />
                  </mesh>
                ))}
                <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
                  <ringGeometry args={[0.32, 0.62, 20]} />
                  <meshBasicMaterial
                    color="#c7f2ff"
                    transparent
                    opacity={0.72}
                    side={THREE.DoubleSide}
                    depthWrite={false}
                  />
                </mesh>
              </>
            )}
          </group>

          {/* Cyan Shield Absorption Ripple */}
          <mesh
            ref={shieldRingRef}
            position={[toW.x, 0.65, toW.z]}
            rotation={[-Math.PI / 2, 0, Math.PI / 6]}
            visible={false}
          >
            <ringGeometry args={[0.62, 0.88, 6]} />
            <meshBasicMaterial
              color="#74ecff"
              transparent
              opacity={0.82}
              side={THREE.DoubleSide}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>

          {/* Secondary Ship-Destroyed Explosion Plume */}
          <mesh ref={secondaryRef} position={[toW.x, 0.9, toW.z]} visible={false}>
            <dodecahedronGeometry args={[0.58, 1]} />
            <meshStandardMaterial
              color="#ffe9a6"
              emissive="#ff4400"
              emissiveIntensity={5.2}
              toneMapped={false}
              transparent
              opacity={0.85}
            />
          </mesh>
        </>
      )}

      {/* Synced Floating 3D Damage / Result Badge (fires at projectile impact!) */}
      {impactArrived && evt.damageText && (
        <Html
          position={[toW.x, 2.15, toW.z]}
          center
          zIndexRange={[10, 0]}
          style={{ pointerEvents: 'none' }}
        >
          <div
            className={`vfx-callout ${evt.destroyed ? 'crit' : evt.critical ? 'crit' : evt.hit ? 'hit' : 'miss'}`}
          >
            {evt.damageText}
          </div>
        </Html>
      )}
    </group>
  );
}

function ArcaneAbilityEffect({
  evt,
  reduced,
}: {
  evt: CombatEffectEvent;
  reduced: boolean;
}) {
  const ringRef = useRef<THREE.Mesh>(null);
  const beamRef = useRef<THREE.Group>(null);
  const age = useRef(0);
  const fromW = useMemo(() => sceneWorld(evt.from), [evt.from]);
  const toW = useMemo(() => sceneWorld(evt.to), [evt.to]);

  const isLance = evt.kind === 'aether_lance';
  const isTeleport = evt.kind === 'emergency_translation';

  const [calloutReady, setCalloutReady] = useState(reduced || !isLance);
  useEffect(() => {
    if (reduced || !isLance) {
      setCalloutReady(true);
      return;
    }
    const timer = window.setTimeout(() => setCalloutReady(true), 160);
    return () => window.clearTimeout(timer);
  }, [reduced, isLance]);

  const lanceTransform = useMemo(() => {
    if (!isLance) return null;
    const start = new THREE.Vector3(fromW.x, 0.95, fromW.z);
    const end = new THREE.Vector3(toW.x, 0.85, toW.z);
    const mid = start.clone().add(end).multiplyScalar(0.5);
    const dir = end.clone().sub(start);
    const len = Math.max(0.1, dir.length());
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.normalize()
    );
    return { mid, len, quat };
  }, [isLance, fromW, toW]);

  useFrame((_, delta) => {
    age.current += delta;
    if (ringRef.current) {
      const p = Math.min(1, age.current / 0.95);
      const scale =
        evt.kind === 'disruption_pulse'
          ? 0.5 + p * 3.8
          : evt.kind === 'aether_lance'
            ? 0.45 + p * 2.5
            : 0.6 + p * 1.5;
      ringRef.current.scale.setScalar(scale);
      ringRef.current.visible = !reduced && age.current < 1.1;
      const mat = ringRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, (1 - p) * 0.88);
    }

    if (beamRef.current && isLance) {
      const bp = age.current / 0.82;
      beamRef.current.visible = !reduced && bp >= 0 && bp <= 1;
      if (bp >= 0 && bp <= 1) {
        const swell = Math.sin(bp * Math.PI);
        beamRef.current.scale.set(0.35 + swell * 1.4, 1, 0.35 + swell * 1.4);
      }
    }
  });

  const color =
    evt.kind === 'ward_screen' || evt.kind === 'brace'
      ? '#6fe6ff'
      : evt.kind === 'repair'
        ? '#7ff0a6'
        : isTeleport
          ? '#e5b8ff'
          : '#b76eff';

  return (
    <group>
      {!reduced && (
        <>
          {/* Animated Twin-Core 3D Aether Lance Energy Beam */}
          {isLance && lanceTransform && (
            <group
              ref={beamRef}
              position={lanceTransform.mid}
              quaternion={lanceTransform.quat}
            >
              <mesh>
                <cylinderGeometry args={[0.09, 0.09, lanceTransform.len, 10]} />
                <meshStandardMaterial
                  color="#ffffff"
                  emissive="#f6dcff"
                  emissiveIntensity={5.0}
                  toneMapped={false}
                />
              </mesh>
              <mesh>
                <cylinderGeometry args={[0.24, 0.24, lanceTransform.len, 12]} />
                <meshBasicMaterial
                  color="#a855ff"
                  transparent
                  opacity={0.48}
                  depthWrite={false}
                  blending={THREE.AdditiveBlending}
                />
              </mesh>
            </group>
          )}

          {isTeleport && (
            <mesh position={[fromW.x, 0.4, fromW.z]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.5, 0.88, 24]} />
              <meshBasicMaterial
                color="#d8a8ff"
                transparent
                opacity={0.78}
                blending={THREE.AdditiveBlending}
              />
            </mesh>
          )}

          <mesh
            ref={ringRef}
            position={[toW.x, 0.45, toW.z]}
            rotation={[-Math.PI / 2, 0, 0]}
          >
            <ringGeometry args={[0.55, 0.84, 28]} />
            <meshBasicMaterial
              color={color}
              transparent
              opacity={0.84}
              side={THREE.DoubleSide}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        </>
      )}

      {calloutReady && evt.damageText && (
        <Html
          position={[toW.x, 2.15, toW.z]}
          center
          zIndexRange={[10, 0]}
          style={{ pointerEvents: 'none' }}
        >
          <div className="vfx-callout arcane">{evt.damageText}</div>
        </Html>
      )}
    </group>
  );
}

export function CombatVFX({
  vfxQueue,
  reduced,
}: {
  vfxQueue: CombatEffectEvent[];
  reduced: boolean;
}) {
  return (
    <group>
      {vfxQueue.map((evt) =>
        evt.kind === 'volley' ? (
          <VolleyEffect key={evt.id} evt={evt} reduced={reduced} />
        ) : (
          <ArcaneAbilityEffect key={evt.id} evt={evt} reduced={reduced} />
        )
      )}
    </group>
  );
}
