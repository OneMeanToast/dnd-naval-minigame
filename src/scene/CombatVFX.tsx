'use client';
import { useMemo, useRef } from 'react';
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
  const impactRef = useRef<THREE.Group>(null);
  const flashRef = useRef<THREE.Mesh>(null);
  const age = useRef(0);

  const fromW = useMemo(() => sceneWorld(evt.from), [evt.from]);
  const toW = useMemo(() => sceneWorld(evt.to), [evt.to]);

  const shots = useMemo(() => {
    const yaw = -evt.fromFacing * (Math.PI / 3);
    const sideOffset =
      evt.weaponArc === 'port' ? -0.45 : evt.weaponArc === 'starboard' ? 0.45 : 0;
    const perpX = -Math.sin(yaw) * sideOffset;
    const perpZ = -Math.cos(yaw) * sideOffset;
    const fwdX = Math.cos(yaw);
    const fwdZ = -Math.sin(yaw);

    return [-0.35, 0, 0.35].map((spread, idx) => ({
      start: new THREE.Vector3(
        fromW.x + perpX + fwdX * spread,
        0.72,
        fromW.z + perpZ + fwdZ * spread
      ),
      end: new THREE.Vector3(
        toW.x + (evt.hit ? (idx - 1) * 0.28 : (idx - 1) * 0.72 + 0.55),
        evt.hit ? 0.68 : 0.14,
        toW.z + (evt.hit ? (idx - 1) * 0.22 : (idx - 1) * 0.62 - 0.45)
      ),
      delay: idx * 0.065,
      arcHeight: (1.6 + idx * 0.3) * SCENE_SCALE,
    }));
  }, [fromW, toW, evt.fromFacing, evt.weaponArc, evt.hit]);

  useFrame((_, delta) => {
    age.current += delta;
    const t = age.current;
    if (groupRef.current) {
      groupRef.current.visible = !reduced && t < 1.8;
      // Update each projectile along its parabolic arc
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
      const sc = 1 + t * 5;
      flashRef.current.scale.setScalar(sc);
    }

    if (impactRef.current) {
      const impactP = (t - 0.52) / 0.9;
      impactRef.current.visible = !reduced && impactP >= 0 && impactP <= 1;
      if (impactP >= 0 && impactP <= 1) {
        const sc = 0.4 + impactP * (evt.critical ? 2.6 : 1.75);
        impactRef.current.scale.setScalar(sc);
      }
    }
  });

  if (reduced) return null;

  return (
    <group>
      <group ref={groupRef}>
        {shots.map((sh, i) => (
          <mesh key={i} position={sh.start}>
            <sphereGeometry args={[evt.critical ? 0.16 : 0.12, 10, 10]} />
            <meshStandardMaterial
              color="#fff6d0"
              emissive={evt.critical ? '#ffd64d' : '#ff7b24'}
              emissiveIntensity={4.0}
              toneMapped={false}
            />
          </mesh>
        ))}
      </group>

      {/* Muzzle flash at firing ship */}
      <mesh ref={flashRef} position={[fromW.x, 0.58, fromW.z]}>
        <dodecahedronGeometry args={[0.26, 0]} />
        <meshStandardMaterial
          color="#fff4cc"
          emissive="#ffaa33"
          emissiveIntensity={4.5}
          toneMapped={false}
          transparent
          opacity={0.85}
        />
      </mesh>

      {/* Impact Fireball or Water Splash Plume */}
      <group ref={impactRef} position={[toW.x, evt.hit ? 0.65 : 0.2, toW.z]} visible={false}>
        {evt.hit ? (
          <>
            <mesh>
              <dodecahedronGeometry args={[0.48, 1]} />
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
              <ringGeometry args={[0.35, 0.62, 24]} />
              <meshStandardMaterial
                color="#ffe599"
                emissive={evt.critical ? '#ffbe26' : '#ff6b1a'}
                emissiveIntensity={3.6}
                toneMapped={false}
                transparent
                opacity={0.82}
                side={THREE.DoubleSide}
              />
            </mesh>
          </>
        ) : (
          <mesh position={[0, 0.35, 0]}>
            <coneGeometry args={[0.32, 0.95, 10]} />
            <meshBasicMaterial color="#d2f3fa" transparent opacity={0.78} />
          </mesh>
        )}
      </group>

      {/* Floating 3D Damage / Result Badge */}
      {evt.damageText && (
        <Html
          position={[toW.x, 2.35, toW.z]}
          center
          zIndexRange={[10, 0]}
          style={{ pointerEvents: 'none' }}
        >
          <div
            className={`vfx-callout ${evt.critical ? 'crit' : evt.hit ? 'hit' : 'miss'}`}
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
  const age = useRef(0);
  const fromW = useMemo(() => sceneWorld(evt.from), [evt.from]);
  const toW = useMemo(() => sceneWorld(evt.to), [evt.to]);

  useFrame((_, delta) => {
    age.current += delta;
    if (ringRef.current) {
      const p = Math.min(1, age.current / 0.95);
      const scale =
        evt.kind === 'disruption_pulse'
          ? 0.5 + p * 3.8
          : evt.kind === 'aether_lance'
            ? 0.4 + p * 2.2
            : 0.6 + p * 1.4;
      ringRef.current.scale.setScalar(scale);
      ringRef.current.visible = !reduced && age.current < 1.1;
    }
  });

  if (reduced) return null;

  const isLance = evt.kind === 'aether_lance';
  const isTeleport = evt.kind === 'emergency_translation';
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
      {isLance && (
        <Line
          points={[
            [fromW.x, 0.92, fromW.z],
            [toW.x, 0.85, toW.z],
          ]}
          color="#e5c4ff"
          lineWidth={6}
        />
      )}

      {isTeleport && (
        <mesh position={[fromW.x, 0.4, fromW.z]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.5, 0.85, 24]} />
          <meshBasicMaterial
            color="#d8a8ff"
            transparent
            opacity={0.75}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}

      <mesh
        ref={ringRef}
        position={[toW.x, 0.45, toW.z]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <ringGeometry args={[0.55, 0.82, 28]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.82}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {evt.damageText && (
        <Html
          position={[toW.x, 2.35, toW.z]}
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
