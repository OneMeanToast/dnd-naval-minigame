'use client';
import { Suspense, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, Line, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { Formation, Hex } from '@/game/types';
import { world } from '@/game/hex';
import { has } from '@/game/engine';
import { MODEL_ASSETS } from '@/components/modelAssets';
import { getOceanHeight, getOceanSlope } from './sceneTypes';
import {
  getAeorianMetalPBR,
  getBasaltPBR,
  getIronwoodPBR,
  getKrynSailPBR,
  getSeafoamTexture,
} from './pbrTextures';

function ImportedShip({ url }: { url: string }) {
  const { scene } = useGLTF(url);
  const clone = useMemo(() => scene.clone(true), [scene]);
  return <primitive object={clone} />;
}

/**
 * True 3D multi-station lofted nautical hull with curved tumblehome bilge,
 * deep keel, flared sweeping bow sheer, and clean longitudinal plank UVs.
 */
function buildLoftedHullGeometry(
  length: number,
  beam: number,
  depth: number,
  angular = false
): THREE.BufferGeometry {
  const stations = 16; // longitudinal slices from stern (-hl) to bow (+hl)
  const profilePts = 11; // cross-section from port gunwale -> keel -> starboard gunwale
  const hl = length * 0.5;
  const hb = beam * 0.5;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let s = 0; s <= stations; s++) {
    const u = s / stations; // 0 = stern, 1 = bow tip
    const x = -hl + u * length;

    // Beam envelope: blunt tapered stern -> full midship -> razor-sharp sweeping bow
    let widthFactor: number;
    if (u < 0.2) {
      widthFactor = 0.62 + (u / 0.2) * 0.32;
    } else if (u < 0.65) {
      widthFactor = 0.94 + Math.sin(((u - 0.2) / 0.45) * Math.PI) * 0.08;
    } else {
      const t = (u - 0.65) / 0.35;
      widthFactor = Math.max(0.015, Math.pow(1 - t, angular ? 1.15 : 1.35));
    }

    // Classic nautical sheer line: raised stern castle & gracefully upswept bow
    const sheer =
      (u < 0.25 ? Math.pow((0.25 - u) / 0.25, 1.5) * 0.14 : 0) +
      (u > 0.65 ? Math.pow((u - 0.65) / 0.35, 1.8) * 0.16 : 0);

    const halfW = hb * widthFactor;
    const keelY = -depth * 0.38 * (1 - Math.pow(Math.max(0, (u - 0.72) / 0.28), 2));
    const deckY = depth * 0.62 + sheer;

    for (let p = 0; p <= profilePts; p++) {
      const v = p / profilePts; // 0 = port rail, 0.5 = keel, 1 = stbd rail
      const side = (v - 0.5) * 2; // -1 (port) to +1 (starboard)
      const absS = Math.abs(side);

      // Tumblehome / curved bilge profile (or faceted ironclad tumblehome)
      const zCurve = angular
        ? Math.sign(side) * Math.pow(absS, 0.72)
        : Math.sign(side) * Math.sin(absS * Math.PI * 0.54);
      const yCurve = angular
        ? Math.pow(absS, 1.25)
        : Math.pow(absS, 1.55);

      const pz = zCurve * halfW;
      const py = keelY + yCurve * (deckY - keelY);

      positions.push(x, py, pz);
      uvs.push(u * 2.4, v * 1.4);
    }
  }

  const row = profilePts + 1;
  for (let s = 0; s < stations; s++) {
    for (let p = 0; p < profilePts; p++) {
      const i0 = s * row + p;
      const i1 = i0 + 1;
      const i2 = i0 + row;
      const i3 = i2 + 1;
      indices.push(i0, i2, i1);
      indices.push(i1, i2, i3);
    }
  }

  // Cap top deck cleanly between port rail (p=0) and starboard rail (p=profilePts)
  const deckBaseIdx = positions.length / 3;
  for (let s = 0; s <= stations; s++) {
    const portIdx = s * row;
    const stbdIdx = s * row + profilePts;
    const px = positions[portIdx * 3];
    const py = positions[portIdx * 3 + 1];
    const pzPort = positions[portIdx * 3 + 2];
    const pzStbd = positions[stbdIdx * 3 + 2];
    positions.push(px, py - 0.015, pzPort * 0.96);
    uvs.push((s / stations) * 2.2, 0);
    positions.push(px, py - 0.015, pzStbd * 0.96);
    uvs.push((s / stations) * 2.2, 1);
  }
  for (let s = 0; s < stations; s++) {
    const a = deckBaseIdx + s * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c);
    indices.push(b, d, c);
  }

  // Cap stern transom (s=0)
  const sternCenterIdx = positions.length / 3;
  positions.push(-hl, depth * 0.25, 0);
  uvs.push(0.5, 0.5);
  for (let p = 0; p < profilePts; p++) {
    indices.push(sternCenterIdx, p, p + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** High-subdivision curved wind-billowing square sail geometry. */
function buildBillowingSailGeometry(width: number, height: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height, 10, 12);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / (width * 0.5);
    const ny = y / (height * 0.5);
    const belly = Math.cos(nx * Math.PI * 0.46) * Math.cos(ny * Math.PI * 0.48) * 0.2;
    const ripple = Math.sin(nx * 5.0 + ny * 2.0) * 0.014;
    pos.setZ(i, belly + ripple);
  }
  geo.computeVertexNormals();
  return geo;
}

function KrynWarshipMesh({
  archetype,
  isWreck,
  reduced,
}: {
  archetype: string;
  isWreck: boolean;
  reduced: boolean;
}) {
  const isTransport = archetype === 'transport';
  const isInterceptor = archetype === 'interceptor';
  const isWard = archetype === 'ward';

  const hullLen = isTransport ? 1.66 : isInterceptor ? 1.38 : isWard ? 1.44 : 1.62;
  const hullBeam = isTransport ? 0.68 : isInterceptor ? 0.44 : isWard ? 0.54 : 0.6;
  const hullDepth = isTransport ? 0.3 : isInterceptor ? 0.2 : 0.26;

  const hullGeo = useMemo(
    () => buildLoftedHullGeometry(hullLen, hullBeam, hullDepth, false),
    [hullLen, hullBeam, hullDepth]
  );
  const mainSailGeo = useMemo(
    () => buildBillowingSailGeometry(isInterceptor ? 0.56 : 0.74, isInterceptor ? 0.72 : 0.88),
    [isInterceptor]
  );
  const foreSailGeo = useMemo(() => buildBillowingSailGeometry(0.52, 0.64), []);
  const topSailGeo = useMemo(() => buildBillowingSailGeometry(0.42, 0.36), []);

  const wood = useMemo(() => getIronwoodPBR(), []);
  const sail = useMemo(() => getKrynSailPBR(isTransport), [isTransport]);

  const wardRingRef = useRef<THREE.Mesh>(null);
  const sailGroupRef = useRef<THREE.Group>(null);

  useFrame((state, delta) => {
    if (reduced || isWreck) return;
    if (wardRingRef.current) {
      wardRingRef.current.rotation.y += delta * 1.4;
      wardRingRef.current.rotation.z = Math.sin(state.clock.elapsedTime * 1.6) * 0.25;
    }
    if (sailGroupRef.current) {
      const breathe = 1 + Math.sin(state.clock.elapsedTime * 2.2) * 0.045;
      sailGroupRef.current.scale.set(breathe, 1, 1);
    }
  });

  const brassColor = isWreck ? '#463f38' : '#e0b868';
  const crystalEmissive = isWreck ? '#1a1026' : isTransport ? '#ffbf40' : '#a85cff';
  const deckY = hullDepth * 0.62;

  return (
    <group scale={1.18}>
      {/* True Lofted Curved Ironwood Tall-Ship Hull (refs 09, 25) */}
      <mesh geometry={hullGeo} position={[0, 0.04, 0]} castShadow receiveShadow>
        <meshStandardMaterial
          map={wood.map}
          normalMap={wood.normalMap}
          normalScale={new THREE.Vector2(1.2, 1.2)}
          roughnessMap={wood.roughnessMap}
          color={isWreck ? '#2a282c' : '#8b8ca8'}
          metalness={0.28}
          roughness={0.62}
        />
      </mesh>

      {/* Ornate Raised Stern Quarterdeck & Tiered Lantern Gallery (refs 00, 09) */}
      <mesh position={[-hullLen * 0.33, deckY + 0.16, 0]} castShadow>
        <boxGeometry args={[hullLen * 0.28, 0.22, hullBeam * 0.76]} />
        <meshStandardMaterial
          map={wood.map}
          normalMap={wood.normalMap}
          color={isWreck ? '#262529' : '#7b7c96'}
          metalness={0.32}
          roughness={0.55}
        />
      </mesh>
      {/* Quarterdeck gilded railing cap */}
      <mesh position={[-hullLen * 0.33, deckY + 0.28, 0]}>
        <boxGeometry args={[hullLen * 0.3, 0.035, hullBeam * 0.8]} />
        <meshStandardMaterial color={brassColor} metalness={0.9} roughness={0.22} />
      </mesh>

      {/* Raised Forecastle */}
      <mesh position={[hullLen * 0.29, deckY + 0.12, 0]} castShadow>
        <boxGeometry args={[hullLen * 0.2, 0.14, hullBeam * 0.56]} />
        <meshStandardMaterial
          map={wood.map}
          normalMap={wood.normalMap}
          color={isWreck ? '#262529' : '#7b7c96'}
          metalness={0.3}
          roughness={0.58}
        />
      </mesh>

      {/* HDR Blooming Stern Gallery Windows & Warm Rail Lanterns */}
      {!isWreck && (
        <>
          <mesh position={[-hullLen * 0.48, deckY + 0.18, 0]}>
            <boxGeometry args={[0.04, 0.11, hullBeam * 0.58]} />
            <meshStandardMaterial
              color="#fff4d6"
              emissive={isTransport ? '#ffb838' : '#b76eff'}
              emissiveIntensity={2.8}
              toneMapped={false}
            />
          </mesh>
          {/* Warm brass deck lanterns catching HDR bloom (ref 25) */}
          {[-0.22, 0.22].map((zOff, i) => (
            <group key={i} position={[-hullLen * 0.46, deckY + 0.32, zOff]}>
              <mesh>
                <sphereGeometry args={[0.044, 10, 10]} />
                <meshStandardMaterial
                  color="#fff5d4"
                  emissive="#ffae33"
                  emissiveIntensity={3.1}
                  toneMapped={false}
                />
              </mesh>
            </group>
          ))}
        </>
      )}

      {/* Sweeping Bowsprit & HDR Blooming Luxon Crystal Prow (ref 09) */}
      <mesh position={[hullLen * 0.56, deckY + 0.2, 0]} rotation={[0, 0, 0.52]} castShadow>
        <cylinderGeometry args={[0.018, 0.044, 0.68, 8]} />
        <meshStandardMaterial color={brassColor} metalness={0.86} roughness={0.24} />
      </mesh>
      <mesh position={[hullLen * 0.72, deckY + 0.32, 0]}>
        <octahedronGeometry args={[0.105, 0]} />
        <meshStandardMaterial
          color="#f7ebff"
          emissive={crystalEmissive}
          emissiveIntensity={isWreck ? 0.1 : 3.4}
          toneMapped={false}
        />
      </mesh>

      {/* Brass Broadside Cannons */}
      {[-1, 1].map((side) =>
        [-0.22, 0.04, 0.28].map((bx, i) => (
          <mesh
            key={`${side}-${i}`}
            position={[bx * (hullLen / 1.55), deckY + 0.05, side * (hullBeam * 0.48)]}
            rotation={[Math.PI / 2, 0, 0]}
          >
            <cylinderGeometry args={[0.026, 0.036, 0.19, 8]} />
            <meshStandardMaterial color={brassColor} metalness={0.9} roughness={0.22} />
          </mesh>
        ))
      )}

      {/* Full Tall-Ship Masts, Rigging Shrouds & PBR Glowing-Crest Sails */}
      {!isWreck && (
        <group ref={sailGroupRef}>
          {/* Main Mast & Crow's Nest */}
          <mesh position={[-0.04, deckY + 0.78, 0]} castShadow>
            <cylinderGeometry args={[0.022, 0.044, 1.54, 10]} />
            <meshStandardMaterial color="#4e4038" roughness={0.68} />
          </mesh>
          <mesh position={[-0.04, deckY + 1.18, 0]}>
            <cylinderGeometry args={[0.09, 0.06, 0.06, 8]} />
            <meshStandardMaterial color={brassColor} metalness={0.82} roughness={0.3} />
          </mesh>
          {/* Main Lower Sail */}
          <mesh
            geometry={mainSailGeo}
            position={[0.04, deckY + 0.74, 0]}
            rotation={[0, Math.PI / 2, 0]}
            castShadow
          >
            <meshStandardMaterial
              map={sail.map}
              normalMap={sail.normalMap}
              roughnessMap={sail.roughnessMap}
              emissiveMap={sail.emissiveMap}
              emissive={isTransport ? '#ffb845' : '#9c54ff'}
              emissiveIntensity={1.6}
              roughness={0.82}
              side={THREE.DoubleSide}
            />
          </mesh>
          {/* Main Top Sail */}
          <mesh
            geometry={topSailGeo}
            position={[0.03, deckY + 1.36, 0]}
            rotation={[0, Math.PI / 2, 0]}
            castShadow
          >
            <meshStandardMaterial
              map={sail.map}
              normalMap={sail.normalMap}
              emissiveMap={sail.emissiveMap}
              emissive={isTransport ? '#ffb845' : '#9c54ff'}
              emissiveIntensity={1.3}
              roughness={0.82}
              side={THREE.DoubleSide}
            />
          </mesh>
          {/* Main Yardarms */}
          <mesh position={[0, deckY + 1.16, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.018, 0.018, 0.84, 8]} />
            <meshStandardMaterial color={brassColor} metalness={0.82} roughness={0.28} />
          </mesh>
          <mesh position={[0, deckY + 1.52, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.014, 0.014, 0.52, 8]} />
            <meshStandardMaterial color={brassColor} metalness={0.82} roughness={0.28} />
          </mesh>

          {/* Rigging Stays & Shroud Lines (signature tall-ship silhouette!) */}
          <Line
            points={[
              [-0.04, deckY + 1.5, 0],
              [hullLen * 0.65, deckY + 0.28, 0],
            ]}
            color="#695c52"
            lineWidth={1}
          />
          <Line
            points={[
              [-0.04, deckY + 1.48, 0],
              [-hullLen * 0.44, deckY + 0.28, 0],
            ]}
            color="#695c52"
            lineWidth={1}
          />
          {[-1, 1].map((side) => (
            <Line
              key={side}
              points={[
                [-0.04, deckY + 1.15, 0],
                [-0.1, deckY + 0.06, side * hullBeam * 0.48],
              ]}
              color="#584c45"
              lineWidth={1}
            />
          ))}

          {/* Fore Mast */}
          {!isWard && (
            <group position={[hullLen * 0.26, 0, 0]}>
              <mesh position={[0, deckY + 0.58, 0]} castShadow>
                <cylinderGeometry args={[0.018, 0.036, 1.14, 8]} />
                <meshStandardMaterial color="#4e4038" roughness={0.68} />
              </mesh>
              <mesh
                geometry={foreSailGeo}
                position={[0.05, deckY + 0.62, 0]}
                rotation={[0, Math.PI / 2, 0]}
                castShadow
              >
                <meshStandardMaterial
                  map={sail.map}
                  normalMap={sail.normalMap}
                  emissiveMap={sail.emissiveMap}
                  emissive={isTransport ? '#ffb845' : '#9c54ff'}
                  emissiveIntensity={1.4}
                  roughness={0.82}
                  side={THREE.DoubleSide}
                />
              </mesh>
              <mesh position={[0, deckY + 0.94, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.015, 0.015, 0.6, 6]} />
                <meshStandardMaterial color={brassColor} metalness={0.82} roughness={0.28} />
              </mesh>
            </group>
          )}
        </group>
      )}

      {/* Ward Frigate: Gilded Midship Arcane Projector Spire & Blooming Ring */}
      {isWard && !isWreck && (
        <group position={[0.24, deckY + 0.44, 0]}>
          <mesh>
            <cylinderGeometry args={[0.06, 0.12, 0.4, 8]} />
            <meshStandardMaterial color={brassColor} metalness={0.9} roughness={0.2} />
          </mesh>
          <mesh ref={wardRingRef} position={[0, 0.28, 0]}>
            <torusGeometry args={[0.26, 0.03, 10, 32]} />
            <meshStandardMaterial
              color="#c8f7ff"
              emissive="#45c8ff"
              emissiveIntensity={3.2}
              toneMapped={false}
            />
          </mesh>
        </group>
      )}

      {/* Assault Transport: Unmistakable Gilded Troop Sanctum & Blooming Golden Orb */}
      {isTransport && !isWreck && (
        <group position={[0.06, deckY + 0.24, 0]}>
          <mesh castShadow>
            <boxGeometry args={[0.56, 0.24, 0.48]} />
            <meshStandardMaterial color="#d9ae58" metalness={0.86} roughness={0.22} />
          </mesh>
          <mesh position={[0, 0.26, 0]}>
            <sphereGeometry args={[0.17, 16, 16]} />
            <meshStandardMaterial
              color="#fff8d6"
              emissive="#ffbe3b"
              emissiveIntensity={3.6}
              toneMapped={false}
            />
          </mesh>
        </group>
      )}
    </group>
  );
}

function CoastalBatteryMesh({
  isWreck,
  reduced,
}: {
  isWreck: boolean;
  reduced: boolean;
}) {
  const turretRef = useRef<THREE.Group>(null);
  const basalt = useMemo(() => getBasaltPBR(), []);
  const metal = useMemo(() => getAeorianMetalPBR(), []);

  useFrame((state) => {
    if (!reduced && !isWreck && turretRef.current) {
      turretRef.current.rotation.y = Math.sin(state.clock.elapsedTime * 0.55) * 0.7;
    }
  });

  const brass = isWreck ? '#423a32' : '#dfb664';

  return (
    <group>
      {/* Craggy basalt fortress sea-stack foundation */}
      <mesh position={[0, 0.28, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.78, 1.04, 0.65, 10]} />
        <meshStandardMaterial
          map={basalt.map}
          normalMap={basalt.normalMap}
          roughnessMap={basalt.roughnessMap}
          color="#404c56"
          roughness={0.88}
        />
      </mesh>
      {/* Hexagonal Aeorian citadel ramparts */}
      <mesh position={[0, 0.72, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.62, 0.72, 0.42, 6]} />
        <meshStandardMaterial
          map={metal.map}
          normalMap={metal.normalMap}
          roughnessMap={metal.roughnessMap}
          metalness={0.78}
          roughness={0.32}
        />
      </mesh>
      <mesh position={[0, 0.94, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.62, 0.05, 10, 6]} />
        <meshStandardMaterial color={brass} metalness={0.92} roughness={0.2} />
      </mesh>
      {/* Rotating Coastal Lance Obelisk Turret */}
      <group ref={turretRef} position={[0, 1.05, 0]}>
        <mesh castShadow>
          <cylinderGeometry args={[0.28, 0.36, 0.38, 8]} />
          <meshStandardMaterial
            map={metal.map}
            normalMap={metal.normalMap}
            metalness={0.82}
            roughness={0.28}
          />
        </mesh>
        <mesh position={[0.42, 0.1, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.065, 0.11, 0.82, 8]} />
          <meshStandardMaterial color={brass} metalness={0.92} roughness={0.18} />
        </mesh>
        <mesh position={[0, 0.5, 0]}>
          <octahedronGeometry args={[0.25, 0]} />
          <meshStandardMaterial
            color="#f8e6ff"
            emissive={isWreck ? '#1a121f' : '#a84fff'}
            emissiveIntensity={isWreck ? 0.1 : 3.6}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
}

function ConcordanceWarshipMesh({
  archetype,
  isWreck,
  reduced,
}: {
  archetype: string;
  isWreck: boolean;
  reduced: boolean;
}) {
  const isCommand = archetype === 'command';
  const isHunter = archetype === 'hunter';
  const isInterdictor = archetype === 'interdictor';

  const ringRef = useRef<THREE.Group>(null);

  const hullLen = isCommand ? 1.72 : isHunter ? 1.38 : 1.54;
  const hullBeam = isCommand ? 0.72 : isHunter ? 0.56 : 0.6;
  const hullDepth = isCommand ? 0.32 : 0.25;

  const hullGeo = useMemo(
    () => buildLoftedHullGeometry(hullLen, hullBeam, hullDepth, true),
    [hullLen, hullBeam, hullDepth]
  );
  const metal = useMemo(() => getAeorianMetalPBR(), []);

  useFrame((_, delta) => {
    if (reduced || isWreck) return;
    if (ringRef.current) {
      ringRef.current.rotation.x += delta * 1.45;
      ringRef.current.rotation.y += delta * 0.95;
    }
  });

  const brass = isWreck ? '#423a32' : '#e2ba68';
  const glow = isWreck ? '#221512' : isCommand ? '#ffae38' : '#c86cff';
  const deckY = hullDepth * 0.62;

  return (
    <group scale={1.18}>
      {/* Lofted Faceted Aeorian Ironclad Hull (reflects sky via PMREM!) */}
      <mesh geometry={hullGeo} position={[0, 0.04, 0]} castShadow receiveShadow>
        <meshStandardMaterial
          map={metal.map}
          normalMap={metal.normalMap}
          normalScale={new THREE.Vector2(1.3, 1.3)}
          roughnessMap={metal.roughnessMap}
          color={isWreck ? '#28262b' : '#b2a8c2'}
          metalness={0.85}
          roughness={0.28}
        />
      </mesh>

      {/* Gilded Armored Prow Ram */}
      <mesh position={[hullLen * 0.54, deckY + 0.04, 0]} rotation={[0, 0, -Math.PI / 2]} castShadow>
        <coneGeometry args={[0.15, 0.4, 4]} />
        <meshStandardMaterial color={brass} metalness={0.94} roughness={0.18} />
      </mesh>

      {/* Armored Sponsons / Hunter Catamaran Outriggers */}
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          position={[isHunter ? 0.05 : -0.08, deckY + 0.06, side * (hullBeam * 0.54)]}
          castShadow
        >
          <boxGeometry args={[hullLen * (isHunter ? 0.8 : 0.58), 0.12, 0.11]} />
          <meshStandardMaterial color={brass} metalness={0.9} roughness={0.22} />
        </mesh>
      ))}

      {/* Armored Citadel Bridge Superstructure */}
      <mesh position={[-0.14, deckY + (isCommand ? 0.28 : 0.18), 0]} castShadow>
        <boxGeometry args={[hullLen * 0.44, isCommand ? 0.38 : 0.24, hullBeam * 0.6]} />
        <meshStandardMaterial
          map={metal.map}
          normalMap={metal.normalMap}
          color={isWreck ? '#222126' : '#968da6'}
          metalness={0.82}
          roughness={0.3}
        />
      </mesh>

      {/* Forward & Aft Brass Turrets */}
      <mesh position={[0.3, deckY + 0.16, 0]} castShadow>
        <cylinderGeometry args={[0.14, 0.19, 0.16, 8]} />
        <meshStandardMaterial color={brass} metalness={0.92} roughness={0.2} />
      </mesh>
      <mesh position={[0.48, deckY + 0.18, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.032, 0.038, 0.34, 8]} />
        <meshStandardMaterial color="#f0d08a" metalness={0.94} roughness={0.18} />
      </mesh>

      {/* HDR Blooming Aeorian Reactor Conduits */}
      {!isWreck && (
        <mesh position={[-0.14, deckY + (isCommand ? 0.32 : 0.21), 0]}>
          <boxGeometry args={[hullLen * 0.4, 0.055, hullBeam * 0.65]} />
          <meshStandardMaterial
            color="#fff0cc"
            emissive={glow}
            emissiveIntensity={3.1}
            toneMapped={false}
          />
        </mesh>
      )}

      {/* Command Dreadnought: Gilded Mini-Astrolabe Spire */}
      {isCommand && !isWreck && (
        <group position={[-0.16, deckY + 0.76, 0]}>
          <mesh>
            <coneGeometry args={[0.2, 0.68, 8]} />
            <meshStandardMaterial color={brass} metalness={0.94} roughness={0.18} />
          </mesh>
          <group ref={ringRef} position={[0, 0.28, 0]}>
            <mesh>
              <torusGeometry args={[0.38, 0.035, 10, 36]} />
              <meshStandardMaterial
                color="#ffe49e"
                emissive="#f5a628"
                emissiveIntensity={2.6}
                toneMapped={false}
              />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0.5, 0]}>
              <torusGeometry args={[0.28, 0.026, 10, 32]} />
              <meshStandardMaterial color={brass} metalness={0.94} roughness={0.18} />
            </mesh>
          </group>
        </group>
      )}

      {/* Interdictor: Blooming Vertical Gravitational Suppression Rings */}
      {isInterdictor && !isWreck && (
        <group ref={ringRef} position={[0.04, deckY + 0.52, 0]}>
          <mesh>
            <torusGeometry args={[0.38, 0.034, 10, 32]} />
            <meshStandardMaterial
              color="#f2d6ff"
              emissive="#a240ff"
              emissiveIntensity={3.4}
              toneMapped={false}
            />
          </mesh>
          <mesh rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[0.29, 0.026, 10, 28]} />
            <meshStandardMaterial color={brass} metalness={0.94} roughness={0.18} />
          </mesh>
        </group>
      )}
    </group>
  );
}

/** Ship status effect indicators rendered directly in 3D space with HDR glow. */
function ShipStatusAuras({ f, reduced }: { f: Formation; reduced: boolean }) {
  const wardRef = useRef<THREE.Mesh>(null);
  const fireRef = useRef<THREE.Group>(null);
  const interdictRef = useRef<THREE.Mesh>(null);

  const isWarded = has(f, 'warded');
  const isBurning = has(f, 'burning');
  const isVeiled = has(f, 'veiled');
  const isInterdicted = has(f, 'interdicted');
  const isDisabled = has(f, 'disabled');

  useFrame((state, delta) => {
    if (reduced) return;
    const t = state.clock.elapsedTime;
    if (wardRef.current) wardRef.current.rotation.y += delta * 0.6;
    if (interdictRef.current) interdictRef.current.rotation.z -= delta * 1.8;
    if (fireRef.current) {
      fireRef.current.children.forEach((c, idx) => {
        const phase = (t * 2.2 + idx * 0.35) % 1;
        c.position.y = 0.45 + phase * 1.15;
        const sc = 1 - phase * 0.65;
        c.scale.setScalar(sc);
      });
    }
  });

  return (
    <group>
      {isWarded && (
        <mesh ref={wardRef} position={[0, 0.52, 0]}>
          <icosahedronGeometry args={[1.02, 1]} />
          <meshBasicMaterial
            color="#7ae5ff"
            wireframe
            transparent
            opacity={0.38}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}

      {isVeiled && (
        <mesh position={[0, 0.52, 0]}>
          <sphereGeometry args={[1.06, 18, 14]} />
          <meshBasicMaterial
            color="#9e78e8"
            transparent
            opacity={0.2}
            depthWrite={false}
          />
        </mesh>
      )}

      {isInterdicted && (
        <mesh ref={interdictRef} position={[0, 0.46, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.96, 0.048, 8, 6]} />
          <meshStandardMaterial
            color="#ff8fb0"
            emissive="#ff2a6d"
            emissiveIntensity={2.8}
            toneMapped={false}
          />
        </mesh>
      )}

      {isBurning && (
        <group ref={fireRef}>
          {[0, 1, 2, 3].map((i) => (
            <mesh key={i} position={[(i - 1.5) * 0.18, 0.55, (i % 2 === 0 ? 1 : -1) * 0.14]}>
              <dodecahedronGeometry args={[0.15, 0]} />
              <meshStandardMaterial
                color="#ffd266"
                emissive={i % 2 === 0 ? '#ff4a0d' : '#ff9a1f'}
                emissiveIntensity={3.2}
                toneMapped={false}
              />
            </mesh>
          ))}
        </group>
      )}

      {isDisabled && (
        <mesh position={[0, 0.52, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.78, 0.86, 20]} />
          <meshStandardMaterial
            color="#ffa45c"
            emissive="#ff6b1f"
            emissiveIntensity={2.2}
            toneMapped={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
    </group>
  );
}

export interface ShipUnitProps {
  f: Formation;
  selected: boolean;
  isActive: boolean;
  isValidTarget: boolean;
  isHoveredTarget: boolean;
  onSelect: () => void;
  reduced: boolean;
  speed: number;
  recentPath?: { path: Hex[]; stamp: number };
  showPlates: boolean;
}

export function ShipUnit({
  f,
  selected,
  isActive,
  isValidTarget,
  isHoveredTarget,
  onSelect,
  reduced,
  speed,
  recentPath,
  showPlates,
}: ShipUnitProps) {
  const rootRef = useRef<THREE.Group>(null);
  const hullPivotRef = useRef<THREE.Group>(null);
  const wakeRef = useRef<THREE.Mesh>(null);
  const reticleRef = useRef<THREE.Mesh>(null);
  const foamMap = useMemo(() => getSeafoamTexture(), []);

  const dest = world(f.position);
  const initialPos = useRef<[number, number, number]>([dest.x, 0.05, dest.z]);
  const targetYaw = -f.facing * (Math.PI / 3);
  const currentYaw = useRef(targetYaw);
  const lastPathStamp = useRef(0);
  const waypoints = useRef<THREE.Vector3[]>([]);
  const isSailing = useRef(false);

  const isWreck = f.hull <= 0;
  const isEnemy = f.faction === 'concordance';
  const factionColor = isEnemy ? '#e8b05c' : '#bd8fff';
  const asset = MODEL_ASSETS[`${f.faction}:${f.archetype}`] ?? MODEL_ASSETS[f.archetype];

  useFrame((state, delta) => {
    const group = rootRef.current;
    if (!group) return;
    const t = state.clock.elapsedTime;

    if (recentPath && recentPath.stamp !== lastPathStamp.current && !reduced) {
      lastPathStamp.current = recentPath.stamp;
      waypoints.current = recentPath.path.map((h) => {
        const w = world(h);
        return new THREE.Vector3(w.x, 0, w.z);
      });
    }

    const goal = new THREE.Vector3(dest.x, 0, dest.z);
    let desiredYaw = targetYaw;

    if (reduced || f.static) {
      group.position.x = goal.x;
      group.position.z = goal.z;
      currentYaw.current = targetYaw;
      isSailing.current = false;
    } else {
      const nextWp = waypoints.current[0] ?? goal;
      const dx = nextWp.x - group.position.x;
      const dz = nextWp.z - group.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 0.05) {
        isSailing.current = true;
        const moveStep = Math.min(dist, delta * 4.4 * speed);
        group.position.x += (dx / dist) * moveStep;
        group.position.z += (dz / dist) * moveStep;
        desiredYaw = Math.atan2(-dz, dx);
        if (dist < 0.14 && waypoints.current.length > 0) {
          waypoints.current.shift();
        }
      } else {
        isSailing.current = false;
        group.position.x = THREE.MathUtils.lerp(group.position.x, goal.x, Math.min(1, delta * 8));
        group.position.z = THREE.MathUtils.lerp(group.position.z, goal.z, Math.min(1, delta * 8));
      }

      let diff = desiredYaw - currentYaw.current;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      currentYaw.current += diff * Math.min(1, delta * 6.5 * speed);
    }

    if (f.static) {
      group.position.y = 0;
    } else {
      const waveY = reduced ? 0 : getOceanHeight(group.position.x, group.position.z, t);
      group.position.y = isWreck ? waveY - 0.16 : waveY + 0.04;
    }

    if (hullPivotRef.current) {
      hullPivotRef.current.rotation.y = currentYaw.current;
      if (isWreck) {
        hullPivotRef.current.rotation.z = 0.42;
        hullPivotRef.current.rotation.x = 0.24;
      } else if (!f.static && !reduced) {
        const slope = getOceanSlope(group.position.x, group.position.z, t);
        hullPivotRef.current.rotation.z = THREE.MathUtils.clamp(-slope.dx * 0.46, -0.17, 0.17);
        hullPivotRef.current.rotation.x = THREE.MathUtils.clamp(slope.dz * 0.46, -0.17, 0.17);
      } else {
        hullPivotRef.current.rotation.z = 0;
        hullPivotRef.current.rotation.x = 0;
      }
    }

    if (wakeRef.current) {
      const wakeTargetOpacity = isWreck || f.static ? 0 : isSailing.current ? 0.65 : 0.24;
      const mat = wakeRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = THREE.MathUtils.lerp(mat.opacity, wakeTargetOpacity, Math.min(1, delta * 5));
      const wakeScale = isSailing.current ? 1.45 : 0.92;
      wakeRef.current.scale.set(wakeScale, wakeScale, 1);
    }

    if (reticleRef.current) {
      reticleRef.current.rotation.z += delta * 1.4;
      const pulse = 1 + Math.sin(t * 5.2) * 0.08;
      reticleRef.current.scale.setScalar(pulse);
    }
  });

  const ringColor = isValidTarget
    ? isHoveredTarget
      ? '#ff5e4d'
      : '#ff8a4c'
    : isActive
      ? '#ffe69c'
      : selected
        ? '#f5d78e'
        : factionColor;

  return (
    <group
      ref={rootRef}
      position={initialPos.current}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Diegetic Base Ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.07, 0]}>
        <ringGeometry args={[selected || isActive ? 0.8 : 0.68, selected || isActive ? 0.9 : 0.74, 36]} />
        <meshBasicMaterial
          color={ringColor}
          transparent
          opacity={isWreck ? 0.22 : isActive || selected || isValidTarget ? 0.92 : 0.52}
          depthWrite={false}
        />
      </mesh>

      {/* Valid Target Pulsing Crosshair Ring */}
      {isValidTarget && !isWreck && (
        <mesh ref={reticleRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.12, 0]}>
          <ringGeometry args={[0.95, 1.08, 6]} />
          <meshStandardMaterial
            color={isHoveredTarget ? '#ff5544' : '#ff984f'}
            emissive="#ff5522"
            emissiveIntensity={2.4}
            toneMapped={false}
            transparent
            opacity={0.94}
            depthWrite={false}
          />
        </mesh>
      )}

      {/* Ship Hull & Facing Pivot */}
      <group ref={hullPivotRef}>
        {/* Textured Lacy Foam Wake Ribbon behind moving vessel */}
        {!f.static && (
          <mesh ref={wakeRef} position={[-1.08, 0.06, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 2]}>
            <coneGeometry args={[0.62, 1.75, 3]} />
            <meshBasicMaterial
              map={foamMap}
              color="#d4f4fa"
              transparent
              opacity={0.24}
              depthWrite={false}
            />
          </mesh>
        )}

        {/* Facing Protractor Arrow */}
        {!isWreck && !f.static && (
          <mesh position={[1.08, 0.1, 0]} rotation={[-Math.PI / 2, 0, -Math.PI / 2]}>
            <coneGeometry args={[0.12, 0.28, 3]} />
            <meshBasicMaterial color={ringColor} transparent opacity={0.9} />
          </mesh>
        )}

        {/* 3D Vessel Geometry (cleanly separated components -> 100% hook-safe!) */}
        {asset ? (
          <Suspense fallback={null}>
            <ImportedShip url={asset} />
          </Suspense>
        ) : f.archetype === 'battery' ? (
          <CoastalBatteryMesh isWreck={isWreck} reduced={reduced} />
        ) : f.faction === 'kryn' ? (
          <KrynWarshipMesh archetype={f.archetype} isWreck={isWreck} reduced={reduced} />
        ) : (
          <ConcordanceWarshipMesh archetype={f.archetype} isWreck={isWreck} reduced={reduced} />
        )}

        <ShipStatusAuras f={f} reduced={reduced} />
      </group>

      {/* Crisp Compact Screen-Space Ship Plate */}
      {showPlates && !isWreck && (
        <Html
          position={[0, f.static ? 2.2 : 2.35, 0]}
          center
          zIndexRange={[4, 0]}
          style={{ pointerEvents: 'none' }}
        >
          <div
            className={`ship-plate ${f.faction} ${selected ? 'selected' : ''} ${isActive ? 'active' : ''} ${isValidTarget ? 'targetable' : ''}`}
          >
            <div className="plate-head">
              <span className="plate-id">
                {f.isAssaultCapable ? '★ ' : ''}
                {f.id.toUpperCase()}
              </span>
              {isActive && <span className="plate-ap">{f.ap} AP</span>}
              {!isActive && f.activatedThisRound && <span className="plate-done">DONE</span>}
            </div>
            <div className="plate-bars">
              <div className="plate-bar hull">
                <i style={{ width: `${Math.max(0, (f.hull / f.maxHull) * 100)}%` }} />
              </div>
              {f.maxShields > 0 && (
                <div className="plate-bar shield">
                  <i style={{ width: `${Math.max(0, (f.shields / f.maxShields) * 100)}%` }} />
                </div>
              )}
            </div>
            {f.statusEffects.length > 0 && (
              <div className="plate-status">
                {f.statusEffects.map((st) => st.kind.slice(0, 4).toUpperCase()).join(' · ')}
              </div>
            )}
          </div>
        </Html>
      )}
    </group>
  );
}
