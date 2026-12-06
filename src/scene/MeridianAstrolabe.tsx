'use client';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

interface MeridianAstrolabeProps {
  position: [number, number, number];
  corridorOpen: boolean;
  defenseCharges: number;
  reduced: boolean;
}

export function MeridianAstrolabe({
  position,
  corridorOpen,
  defenseCharges,
  reduced,
}: MeridianAstrolabeProps) {
  const ring1 = useRef<THREE.Group>(null);
  const ring2 = useRef<THREE.Group>(null);
  const ring3 = useRef<THREE.Group>(null);
  const outerRing = useRef<THREE.Group>(null);
  const coreRef = useRef<THREE.Mesh>(null);
  const monolithsRef = useRef<THREE.Group>(null);
  const shieldDomeRef = useRef<THREE.Mesh>(null);

  const monoliths = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const angle = (i / 7) * Math.PI * 2 + 0.35;
        const r = 9.5 + (i % 3) * 2.4;
        const y = 3.2 + (i % 4) * 2.2;
        const s = 0.65 + (i % 3) * 0.35;
        return { angle, r, y, s };
      }),
    []
  );

  const spokes = useMemo(() => [0, 1, 2, 3, 4, 5, 6, 7], []);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    if (!reduced) {
      if (ring1.current) {
        ring1.current.rotation.y += delta * 0.18;
        ring1.current.rotation.x = Math.sin(t * 0.3) * 0.35 + 0.45;
      }
      if (ring2.current) {
        ring2.current.rotation.y -= delta * 0.13;
        ring2.current.rotation.z = Math.cos(t * 0.25) * 0.4 - 0.55;
      }
      if (ring3.current) {
        ring3.current.rotation.x += delta * 0.1;
        ring3.current.rotation.z += delta * 0.14;
      }
      if (outerRing.current) {
        outerRing.current.rotation.y += delta * 0.045;
      }
      if (coreRef.current) {
        const pulse = 1 + Math.sin(t * 2.6) * 0.09;
        coreRef.current.scale.setScalar(pulse);
        coreRef.current.rotation.y -= delta * 0.6;
      }
      if (monolithsRef.current) {
        monolithsRef.current.rotation.y += delta * 0.025;
        monolithsRef.current.children.forEach((child, idx) => {
          const m = monoliths[idx];
          if (m) {
            child.position.y = m.y + Math.sin(t * 0.8 + idx * 1.4) * 0.45;
          }
        });
      }
      if (shieldDomeRef.current) {
        shieldDomeRef.current.rotation.y -= delta * 0.12;
      }
    }
  });

  const beamColor = corridorOpen ? '#f3cf7a' : '#b774ff';
  const beamEmissive = corridorOpen ? '#e8a838' : '#7b2ff7';

  return (
    <group position={position}>
      {/* Submerged volcanic-arcane caldera ring foundation (refs 06 & 16) */}
      <group position={[0, -0.35, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[3.4, 7.6, 32]} />
          <meshStandardMaterial
            color="#1c1f2b"
            roughness={0.8}
            metalness={0.45}
          />
        </mesh>
        {/* Glowing magma caldera core underneath */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]}>
          <circleGeometry args={[3.6, 24]} />
          <meshBasicMaterial color="#e0561d" transparent opacity={0.72} />
        </mesh>
        {/* Radial stone causeways */}
        {spokes.map((idx) => (
          <group key={idx} rotation={[0, (idx * Math.PI) / 4, 0]}>
            <mesh position={[5.4, 0.45, 0]}>
              <boxGeometry args={[4.4, 0.55, 0.72]} />
              <meshStandardMaterial color="#2a2d3a" metalness={0.5} roughness={0.65} />
            </mesh>
            {/* Outer pylon spires with glowing violet braziers */}
            <mesh position={[7.4, 1.5, 0]}>
              <cylinderGeometry args={[0.35, 0.62, 2.6, 6]} />
              <meshStandardMaterial color="#252836" metalness={0.55} roughness={0.5} />
            </mesh>
            <mesh position={[7.4, 3.05, 0]}>
              <octahedronGeometry args={[0.36, 0]} />
              <meshStandardMaterial
                color={corridorOpen ? '#ffe099' : '#d5a8ff'}
                emissive={beamEmissive}
                emissiveIntensity={2.2}
              />
            </mesh>
          </group>
        ))}
      </group>

      {/* Suspended Aeorian Citadel Platform & Gothic Spires (refs 01, 02, 33) */}
      <group position={[0, 4.4, 0]}>
        {/* Lower inverted rocky/obsidian keel */}
        <mesh position={[0, -1.7, 0]} rotation={[Math.PI, 0, 0]}>
          <coneGeometry args={[4.6, 3.2, 8]} />
          <meshStandardMaterial color="#181b26" metalness={0.45} roughness={0.75} />
        </mesh>

        {/* Main gilded circular platform */}
        <mesh>
          <cylinderGeometry args={[5.4, 4.7, 0.68, 24]} />
          <meshStandardMaterial color="#2c2a35" metalness={0.65} roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.36, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[5.4, 0.16, 10, 48]} />
          <meshStandardMaterial
            color="#c69d52"
            metalness={0.85}
            roughness={0.22}
            emissive="#543b14"
            emissiveIntensity={0.35}
          />
        </mesh>

        {/* Central Gothic Citadel Tower & Needle Spire */}
        <mesh position={[0, 2.8, 0]}>
          <cylinderGeometry args={[0.9, 1.95, 5.2, 8]} />
          <meshStandardMaterial color="#1f212e" metalness={0.62} roughness={0.42} />
        </mesh>
        <mesh position={[0, 7.6, 0]}>
          <coneGeometry args={[1.05, 5.6, 8]} />
          <meshStandardMaterial color="#252436" metalness={0.7} roughness={0.35} />
        </mesh>
        {/* Satellite cathedral buttress spires */}
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const a = (i / 6) * Math.PI * 2;
          return (
            <group key={i} position={[Math.cos(a) * 3.2, 1.4, Math.sin(a) * 3.2]}>
              <mesh>
                <cylinderGeometry args={[0.25, 0.55, 2.8, 6]} />
                <meshStandardMaterial color="#242636" metalness={0.6} roughness={0.45} />
              </mesh>
              <mesh position={[0, 2.1, 0]}>
                <coneGeometry args={[0.3, 1.8, 6]} />
                <meshStandardMaterial color="#c49c54" metalness={0.82} roughness={0.28} />
              </mesh>
            </group>
          );
        })}

        {/* Outer horizontal celestial halo ring */}
        <group ref={outerRing} position={[0, 1.9, 0]}>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[8.6, 0.14, 10, 84]} />
            <meshStandardMaterial
              color="#cfa65a"
              metalness={0.88}
              roughness={0.2}
              emissive="#7a541d"
              emissiveIntensity={0.45}
            />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 2.6, 0]}>
            <torusGeometry args={[6.8, 0.08, 8, 72]} />
            <meshStandardMaterial
              color="#e6c47e"
              emissive={corridorOpen ? '#e6ad40' : '#8a52e0'}
              emissiveIntensity={0.95}
            />
          </mesh>
        </group>

        {/* Three massive interlocking armillary rings */}
        <group position={[0, 4.6, 0]}>
          <group ref={ring1}>
            <mesh>
              <torusGeometry args={[5.9, 0.18, 12, 72]} />
              <meshStandardMaterial
                color="#d2aa5c"
                metalness={0.9}
                roughness={0.18}
                emissive="#5c3d12"
                emissiveIntensity={0.4}
              />
            </mesh>
            {[0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].map((a, idx) => (
              <mesh key={idx} position={[Math.cos(a) * 5.9, Math.sin(a) * 5.9, 0]}>
                <sphereGeometry args={[0.28, 10, 10]} />
                <meshStandardMaterial
                  color="#f0d8ff"
                  emissive={beamEmissive}
                  emissiveIntensity={2.5}
                />
              </mesh>
            ))}
          </group>

          <group ref={ring2}>
            <mesh>
              <torusGeometry args={[4.85, 0.15, 12, 64]} />
              <meshStandardMaterial
                color="#b9904a"
                metalness={0.85}
                roughness={0.22}
                emissive="#4a3010"
                emissiveIntensity={0.35}
              />
            </mesh>
          </group>

          <group ref={ring3}>
            <mesh>
              <torusGeometry args={[3.75, 0.11, 10, 56]} />
              <meshStandardMaterial
                color="#e5c787"
                metalness={0.88}
                roughness={0.2}
                emissive={beamEmissive}
                emissiveIntensity={0.75}
              />
            </mesh>
          </group>

          {/* Radiant Arcane Core Sphere */}
          <mesh ref={coreRef}>
            <icosahedronGeometry args={[1.18, 1]} />
            <meshStandardMaterial
              color="#f3e5ff"
              emissive={beamEmissive}
              emissiveIntensity={3.2}
              roughness={0.1}
            />
          </mesh>
        </group>

        {/* Vertical Sky-Piercing Astrolabe Beacon Beam (refs 32 & 33) */}
        <mesh position={[0, 18, 0]}>
          <cylinderGeometry args={[0.38, 0.85, 44, 16, 1, true]} />
          <meshBasicMaterial
            color={beamColor}
            transparent
            opacity={corridorOpen ? 0.36 : 0.24}
            side={THREE.DoubleSide}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
        <mesh position={[0, 18, 0]}>
          <cylinderGeometry args={[0.14, 0.28, 44, 12, 1, true]} />
          <meshBasicMaterial
            color="#ffffff"
            transparent
            opacity={0.5}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>

        {/* Active Perimeter Defense Barrier when defenseCharges > 0 */}
        {defenseCharges > 0 && !corridorOpen && (
          <mesh ref={shieldDomeRef} position={[0, 3.2, 0]}>
            <icosahedronGeometry args={[7.4, 2]} />
            <meshBasicMaterial
              color="#9a64ff"
              wireframe
              transparent
              opacity={0.18 + Math.min(0.18, defenseCharges * 0.05)}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        )}
      </group>

      {/* Orbiting Floating Monolith Crags (ref 33) */}
      <group ref={monolithsRef}>
        {monoliths.map((m, idx) => (
          <group
            key={idx}
            position={[Math.cos(m.angle) * m.r, m.y, Math.sin(m.angle) * m.r]}
            scale={m.s}
          >
            <mesh position={[0, 0.8, 0]}>
              <coneGeometry args={[1.1, 2.2, 5]} />
              <meshStandardMaterial color="#1f2533" roughness={0.9} />
            </mesh>
            <mesh position={[0, -0.9, 0]} rotation={[Math.PI, 0, 0]}>
              <coneGeometry args={[1.05, 2.0, 5]} />
              <meshStandardMaterial color="#161b26" roughness={0.95} />
            </mesh>
            <mesh position={[0, 1.95, 0]}>
              <octahedronGeometry args={[0.2, 0]} />
              <meshBasicMaterial color={beamColor} />
            </mesh>
          </group>
        ))}
      </group>

      {/* Primary Astrolabe Light Casting Arcane Radiance on the Fleet */}
      <pointLight
        position={[0, 9.5, 0]}
        color={corridorOpen ? '#ffcf70' : '#a864ff'}
        intensity={corridorOpen ? 75 : 55}
        distance={58}
        decay={1.6}
      />
    </group>
  );
}
