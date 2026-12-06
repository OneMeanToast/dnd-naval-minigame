'use client';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getAeorianMetalPBR, getBasaltPBR, getCloudPuffTexture } from './pbrTextures';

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

  const metal = useMemo(() => getAeorianMetalPBR(), []);
  const basalt = useMemo(() => getBasaltPBR(), []);
  const cloudPuff = useMemo(() => getCloudPuffTexture(), []);

  const monoliths = useMemo(
    () =>
      Array.from({ length: 6 }, (_, i) => {
        const angle = (i / 6) * Math.PI * 2 + 0.35;
        const r = 7.4;
        const y = 3.2 + (i % 2) * 1.1;
        const s = 0.55;
        return { angle, r, y, s };
      }),
    []
  );

  const spokes = useMemo(() => [0, 1, 2, 3, 4, 5, 6, 7], []);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    if (!reduced) {
      if (ring1.current) {
        ring1.current.rotation.y += delta * 0.2;
        ring1.current.rotation.x = Math.sin(t * 0.3) * 0.35 + 0.45;
      }
      if (ring2.current) {
        ring2.current.rotation.y -= delta * 0.14;
        ring2.current.rotation.z = Math.cos(t * 0.25) * 0.4 - 0.55;
      }
      if (ring3.current) {
        ring3.current.rotation.x += delta * 0.11;
        ring3.current.rotation.z += delta * 0.16;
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
            child.position.y = m.y + Math.sin(t * 0.8 + idx * 1.4) * 0.5;
          }
        });
      }
      if (shieldDomeRef.current) {
        shieldDomeRef.current.rotation.y -= delta * 0.14;
      }
    }
  });

  const beamColor = corridorOpen ? '#ffd878' : '#c082ff';
  const beamEmissive = corridorOpen ? '#f5b030' : '#8e38ff';

  return (
    <group position={position} scale={1.55}>
      {/* Submerged volcanic-arcane caldera ring foundation (refs 06 & 16) */}
      <group position={[0, -0.25, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[3.8, 8.2, 48]} />
          <meshStandardMaterial
            map={metal.map}
            normalMap={metal.normalMap}
            roughnessMap={metal.roughnessMap}
            metalness={0.7}
            roughness={0.4}
          />
        </mesh>
        {/* Blooming molten caldera core underneath */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.08, 0]}>
          <circleGeometry args={[3.9, 32]} />
          <meshStandardMaterial
            color="#ff9944"
            emissive="#ff4a0d"
            emissiveIntensity={2.6}
            toneMapped={false}
          />
        </mesh>
        {/* Radial causeways & outer arcane pylons */}
        {spokes.map((idx) => (
          <group key={idx} rotation={[0, (idx * Math.PI) / 4, 0]}>
            <mesh position={[5.8, 0.48, 0]}>
              <boxGeometry args={[4.6, 0.55, 0.78]} />
              <meshStandardMaterial
                map={metal.map}
                normalMap={metal.normalMap}
                metalness={0.68}
                roughness={0.38}
              />
            </mesh>
            <mesh position={[7.8, 1.65, 0]}>
              <cylinderGeometry args={[0.36, 0.65, 2.9, 8]} />
              <meshStandardMaterial
                map={metal.map}
                normalMap={metal.normalMap}
                metalness={0.75}
                roughness={0.32}
              />
            </mesh>
            <mesh position={[7.8, 3.35, 0]}>
              <octahedronGeometry args={[0.42, 0]} />
              <meshStandardMaterial
                color="#fff0ff"
                emissive={beamEmissive}
                emissiveIntensity={3.4}
                toneMapped={false}
              />
            </mesh>
          </group>
        ))}

        {/* Ring of low sea-mist cloud banks swirling around the Astrolabe */}
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const a = (i / 6) * Math.PI * 2;
          return (
            <mesh
              key={i}
              position={[Math.cos(a) * 8.8, 0.85, Math.sin(a) * 8.8]}
              rotation={[-Math.PI / 2, 0, a]}
            >
              <planeGeometry args={[9.5, 9.5]} />
              <meshBasicMaterial
                map={cloudPuff}
                color="#9f90cc"
                transparent
                opacity={0.24}
                depthWrite={false}
              />
            </mesh>
          );
        })}
      </group>

      {/* Suspended Aeorian Citadel Platform & Gothic Spires (refs 01, 02, 33) */}
      <group position={[0, 4.8, 0]}>
        <mesh position={[0, -1.9, 0]} rotation={[Math.PI, 0, 0]}>
          <coneGeometry args={[5.0, 3.6, 12]} />
          <meshStandardMaterial
            map={basalt.map}
            normalMap={basalt.normalMap}
            color="#293042"
            metalness={0.35}
            roughness={0.72}
          />
        </mesh>

        {/* Main gilded circular deck */}
        <mesh>
          <cylinderGeometry args={[5.8, 5.1, 0.78, 32]} />
          <meshStandardMaterial
            map={metal.map}
            normalMap={metal.normalMap}
            roughnessMap={metal.roughnessMap}
            metalness={0.82}
            roughness={0.26}
          />
        </mesh>
        <mesh position={[0, 0.42, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[5.8, 0.18, 12, 64]} />
          <meshStandardMaterial
            color="#e5be6d"
            metalness={0.94}
            roughness={0.18}
            emissive="#6e4b14"
            emissiveIntensity={0.45}
          />
        </mesh>

        {/* Central Gothic Cathedral Spire */}
        <mesh position={[0, 3.0, 0]}>
          <cylinderGeometry args={[1.0, 2.15, 5.6, 12]} />
          <meshStandardMaterial
            map={metal.map}
            normalMap={metal.normalMap}
            metalness={0.8}
            roughness={0.3}
          />
        </mesh>
        <mesh position={[0, 8.2, 0]}>
          <coneGeometry args={[1.15, 6.2, 12]} />
          <meshStandardMaterial color="#302d45" metalness={0.85} roughness={0.26} />
        </mesh>

        {/* 6 Satellite Cathedral Buttress Spires */}
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const a = (i / 6) * Math.PI * 2;
          return (
            <group key={i} position={[Math.cos(a) * 3.5, 1.5, Math.sin(a) * 3.5]}>
              <mesh>
                <cylinderGeometry args={[0.26, 0.58, 3.0, 8]} />
                <meshStandardMaterial
                  map={metal.map}
                  normalMap={metal.normalMap}
                  metalness={0.78}
                  roughness={0.32}
                />
              </mesh>
              <mesh position={[0, 2.35, 0]}>
                <coneGeometry args={[0.32, 2.0, 8]} />
                <meshStandardMaterial color="#e0b865" metalness={0.92} roughness={0.2} />
              </mesh>
            </group>
          );
        })}

        {/* Outer horizontal celestial halo rings */}
        <group ref={outerRing} position={[0, 2.1, 0]}>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[9.4, 0.16, 12, 96]} />
            <meshStandardMaterial
              color="#e6be6c"
              metalness={0.94}
              roughness={0.18}
              emissive="#8a5e1a"
              emissiveIntensity={0.55}
            />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 2.9, 0]}>
            <torusGeometry args={[7.4, 0.1, 10, 84]} />
            <meshStandardMaterial
              color="#fff0cc"
              emissive={beamEmissive}
              emissiveIntensity={2.4}
              toneMapped={false}
            />
          </mesh>
        </group>

        {/* Three Colossal Interlocking Gilded Armillary Rings */}
        <group position={[0, 4.9, 0]}>
          <group ref={ring1}>
            <mesh>
              <torusGeometry args={[6.4, 0.22, 14, 84]} />
              <meshStandardMaterial
                color="#e8c16f"
                metalness={0.95}
                roughness={0.16}
                emissive="#704a14"
                emissiveIntensity={0.5}
              />
            </mesh>
            {[0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].map((a, idx) => (
              <mesh key={idx} position={[Math.cos(a) * 6.4, Math.sin(a) * 6.4, 0]}>
                <sphereGeometry args={[0.34, 14, 14]} />
                <meshStandardMaterial
                  color="#ffffff"
                  emissive={beamEmissive}
                  emissiveIntensity={3.6}
                  toneMapped={false}
                />
              </mesh>
            ))}
          </group>

          <group ref={ring2}>
            <mesh>
              <torusGeometry args={[5.25, 0.18, 14, 72]} />
              <meshStandardMaterial
                color="#cfa352"
                metalness={0.92}
                roughness={0.18}
                emissive="#5c3a10"
                emissiveIntensity={0.42}
              />
            </mesh>
          </group>

          <group ref={ring3}>
            <mesh>
              <torusGeometry args={[4.05, 0.12, 12, 64]} />
              <meshStandardMaterial
                color="#ffe5a3"
                emissive={beamEmissive}
                emissiveIntensity={2.4}
                toneMapped={false}
              />
            </mesh>
          </group>

          {/* Radiant HDR Blooming Arcane Core Sphere */}
          <mesh ref={coreRef}>
            <icosahedronGeometry args={[1.35, 2]} />
            <meshStandardMaterial
              color="#ffffff"
              emissive={beamEmissive}
              emissiveIntensity={4.2}
              toneMapped={false}
            />
          </mesh>
        </group>

        {/* Vertical Sky-Piercing Astrolabe Beacon Shaft (refs 32 & 33) */}
        <mesh position={[0, 19, 0]}>
          <cylinderGeometry args={[0.42, 0.95, 48, 20, 1, true]} />
          <meshBasicMaterial
            color={beamColor}
            transparent
            opacity={corridorOpen ? 0.42 : 0.28}
            side={THREE.DoubleSide}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
        <mesh position={[0, 19, 0]}>
          <cylinderGeometry args={[0.16, 0.34, 48, 16, 1, true]} />
          <meshStandardMaterial
            color="#ffffff"
            emissive={beamColor}
            emissiveIntensity={3.0}
            toneMapped={false}
            transparent
            opacity={0.78}
            depthWrite={false}
          />
        </mesh>

        {/* Active Perimeter Defense Barrier when defenseCharges > 0 */}
        {defenseCharges > 0 && !corridorOpen && (
          <mesh ref={shieldDomeRef} position={[0, 3.4, 0]}>
            <icosahedronGeometry args={[8.0, 2]} />
            <meshBasicMaterial
              color="#b178ff"
              wireframe
              transparent
              opacity={0.22 + Math.min(0.2, defenseCharges * 0.05)}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        )}
      </group>

      {/* Orbiting Sleek Aeorian Runic Crystal Pylons */}
      <group ref={monolithsRef}>
        {monoliths.map((m, idx) => (
          <group
            key={idx}
            position={[Math.cos(m.angle) * m.r, m.y, Math.sin(m.angle) * m.r]}
            scale={m.s}
          >
            <mesh position={[0, 0.2, 0]}>
              <octahedronGeometry args={[0.62, 0]} />
              <meshStandardMaterial
                map={metal.map}
                normalMap={metal.normalMap}
                color="#26283b"
                metalness={0.85}
                roughness={0.28}
              />
            </mesh>
            <mesh position={[0, 0.2, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.82, 0.06, 8, 24]} />
              <meshStandardMaterial
                color="#e5be6d"
                metalness={0.94}
                roughness={0.18}
              />
            </mesh>
            <mesh position={[0, 1.05, 0]}>
              <octahedronGeometry args={[0.24, 0]} />
              <meshStandardMaterial
                color="#ffffff"
                emissive={beamEmissive}
                emissiveIntensity={3.2}
                toneMapped={false}
              />
            </mesh>
          </group>
        ))}
      </group>

      <pointLight
        position={[0, 10, 0]}
        color={corridorOpen ? '#ffd170' : '#b26eff'}
        intensity={corridorOpen ? 85 : 65}
        distance={68}
        decay={1.5}
      />
    </group>
  );
}
