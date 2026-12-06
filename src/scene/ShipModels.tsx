'use client';
import { Suspense, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, Line, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { Formation, Hex } from '@/game/types';
import { has } from '@/game/engine';
import { MODEL_ASSETS } from '@/components/modelAssets';
import { getOceanHeight, getOceanSlope, SCENE_SCALE, sceneWorld } from './sceneTypes';
import {
  getAeorianMetalPBR,
  getBasaltPBR,
  getGlowSpriteTexture,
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

/** Sculpted jagged volcanic cliff pedestal so Coastal Batteries match the mountainous archipelago. */
function buildBatteryCliffGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.76, 1.15, 0.92, 16, 5, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const ang = Math.atan2(vz, vx);
    const hNorm = (vy + 0.46) / 0.92;
    const jag =
      Math.sin(ang * 5.0 + 1.2) * 0.14 +
      Math.cos(ang * 8.0 - hNorm * 3.5) * 0.08;
    const scale = 1 + jag * (1 - hNorm * 0.45);
    pos.setXYZ(i, vx * scale, vy, vz * scale);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Swept translucent hard-light Aeorian aether-vane wing mesh. */
function AetherVaneWing({
  side,
  length,
  height,
  brassColor,
  energyColor,
  isWreck,
}: {
  side: -1 | 1;
  length: number;
  height: number;
  brassColor: string;
  energyColor: string;
  isWreck: boolean;
}) {
  const vaneGeo = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(-length * 0.85, height * 0.88);
    shape.quadraticCurveTo(-length * 0.2, height * 1.04, length * 0.28, height * 0.36);
    shape.lineTo(length * 0.16, 0);
    shape.closePath();
    return new THREE.ShapeGeometry(shape, 8);
  }, [length, height]);

  return (
    <group rotation={[side * 0.42, side * 0.18, 0]}>
      {/* Swept gilded brass structural spar */}
      <mesh position={[-length * 0.42, height * 0.44, 0]} rotation={[0, 0, 0.78]}>
        <cylinderGeometry args={[0.016, 0.032, Math.hypot(length * 0.85, height * 0.88), 8]} />
        <meshStandardMaterial color={brassColor} metalness={0.94} roughness={0.18} />
      </mesh>
      {/* Secondary golden rib strut */}
      <mesh position={[length * 0.06, height * 0.24, 0]} rotation={[0, 0, -0.46]}>
        <cylinderGeometry args={[0.012, 0.022, height * 0.56, 6]} />
        <meshStandardMaterial color={brassColor} metalness={0.92} roughness={0.2} />
      </mesh>
      {/* Translucent shimmering Aeorian hard-light energy sail */}
      {!isWreck && (
        <mesh geometry={vaneGeo}>
          <meshStandardMaterial
            color={energyColor}
            emissive={energyColor}
            emissiveIntensity={1.65}
            toneMapped={false}
            transparent
            opacity={0.38}
            side={THREE.DoubleSide}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}
    </group>
  );
}

/** Dual-barrel gilded Aeorian dorsal arcane cannon turret. */
function AeorianTurret({
  position,
  brassColor,
  energyColor,
  scale = 1,
  isWreck,
}: {
  position: [number, number, number];
  brassColor: string;
  energyColor: string;
  scale?: number;
  isWreck: boolean;
}) {
  return (
    <group position={position} scale={scale}>
      <mesh castShadow>
        <cylinderGeometry args={[0.11, 0.16, 0.13, 6]} />
        <meshStandardMaterial color="#2f2c3c" metalness={0.86} roughness={0.26} />
      </mesh>
      <mesh position={[0, 0.07, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.11, 0.016, 6, 6]} />
        <meshStandardMaterial color={brassColor} metalness={0.95} roughness={0.18} />
      </mesh>
      {[-0.045, 0.045].map((zOff, idx) => (
        <mesh key={idx} position={[0.2, 0.03, zOff]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.018, 0.026, 0.34, 8]} />
          <meshStandardMaterial color={brassColor} metalness={0.94} roughness={0.18} />
        </mesh>
      ))}
      {!isWreck && (
        <mesh position={[0.02, 0.09, 0]}>
          <octahedronGeometry args={[0.045, 0]} />
          <meshStandardMaterial
            color="#fff2d6"
            emissive={energyColor}
            emissiveIntensity={2.8}
            toneMapped={false}
          />
        </mesh>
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
  const ringRef = useRef<THREE.Mesh>(null);
  const cliffGeo = useMemo(() => buildBatteryCliffGeometry(), []);
  const basalt = useMemo(() => getBasaltPBR(), []);
  const metal = useMemo(() => getAeorianMetalPBR(), []);

  useFrame((state, delta) => {
    if (reduced || isWreck) return;
    if (turretRef.current) {
      turretRef.current.rotation.y = Math.sin(state.clock.elapsedTime * 0.55) * 0.72;
    }
    if (ringRef.current) {
      ringRef.current.rotation.z += delta * 1.1;
    }
  });

  const brass = isWreck ? '#423a32' : '#e6bf6b';
  const energy = isWreck ? '#1a121f' : '#a84fff';

  return (
    <group>
      {/* Sculpted jagged Shattered Teeth basalt cliff pedestal */}
      <mesh geometry={cliffGeo} position={[0, 0.34, 0]} castShadow receiveShadow>
        <meshStandardMaterial
          map={basalt.map}
          normalMap={basalt.normalMap}
          roughnessMap={basalt.roughnessMap}
          color="#3a4752"
          roughness={0.86}
        />
      </mesh>
      {/* Stepped Aeorian octagonal citadel fortress walls */}
      <mesh position={[0, 0.84, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.64, 0.76, 0.34, 8]} />
        <meshStandardMaterial
          map={metal.map}
          normalMap={metal.normalMap}
          roughnessMap={metal.roughnessMap}
          metalness={0.84}
          roughness={0.28}
        />
      </mesh>
      <mesh position={[0, 1.04, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.64, 0.048, 8, 8]} />
        <meshStandardMaterial color={brass} metalness={0.94} roughness={0.18} />
      </mesh>

      {/* Four corner gothic arcane obelisk pylons */}
      {[0, 1, 2, 3].map((i) => {
        const a = Math.PI / 4 + (i * Math.PI) / 2;
        return (
          <group key={i} position={[Math.cos(a) * 0.62, 1.18, Math.sin(a) * 0.62]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.045, 0.09, 0.44, 6]} />
              <meshStandardMaterial color="#343044" metalness={0.84} roughness={0.26} />
            </mesh>
            {!isWreck && (
              <mesh position={[0, 0.28, 0]}>
                <octahedronGeometry args={[0.07, 0]} />
                <meshStandardMaterial
                  color="#f8e8ff"
                  emissive={energy}
                  emissiveIntensity={3.2}
                  toneMapped={false}
                />
              </mesh>
            )}
          </group>
        );
      })}

      {/* Rotating Twin-Pronged Coastal Arcane Lance Turret */}
      <group ref={turretRef} position={[0, 1.18, 0]}>
        <mesh castShadow>
          <cylinderGeometry args={[0.26, 0.38, 0.36, 8]} />
          <meshStandardMaterial
            map={metal.map}
            normalMap={metal.normalMap}
            metalness={0.86}
            roughness={0.26}
          />
        </mesh>
        {/* Twin gilded accelerator rails flanking the central lance crystal */}
        {[-0.08, 0.08].map((zOff, idx) => (
          <mesh key={idx} position={[0.46, 0.1, zOff]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.032, 0.055, 0.94, 6]} />
            <meshStandardMaterial color={brass} metalness={0.95} roughness={0.18} />
          </mesh>
        ))}
        {/* Glowing focusing halo & core */}
        {!isWreck && (
          <>
            <mesh ref={ringRef} position={[0.48, 0.1, 0]} rotation={[0, Math.PI / 2, 0]}>
              <torusGeometry args={[0.14, 0.02, 8, 20]} />
              <meshStandardMaterial
                color="#f4dcff"
                emissive={energy}
                emissiveIntensity={3.2}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[0, 0.44, 0]}>
              <octahedronGeometry args={[0.22, 0]} />
              <meshStandardMaterial
                color="#ffffff"
                emissive={energy}
                emissiveIntensity={3.8}
                toneMapped={false}
              />
            </mesh>
          </>
        )}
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
  const orbRef = useRef<THREE.Mesh>(null);

  const hullLen = isCommand ? 1.84 : isHunter ? 1.48 : isInterdictor ? 1.62 : 1.66;
  const hullBeam = isCommand ? 0.72 : isHunter ? 0.42 : 0.58;
  const hullDepth = isCommand ? 0.32 : isHunter ? 0.22 : 0.26;

  const hullGeo = useMemo(
    () => buildLoftedHullGeometry(hullLen, hullBeam, hullDepth, true),
    [hullLen, hullBeam, hullDepth]
  );
  const outriggerGeo = useMemo(
    () => buildLoftedHullGeometry(hullLen * 0.78, 0.16, 0.15, true),
    [hullLen]
  );
  const metal = useMemo(() => getAeorianMetalPBR(), []);

  useFrame((state, delta) => {
    if (reduced || isWreck) return;
    if (ringRef.current) {
      ringRef.current.rotation.x += delta * 1.35;
      ringRef.current.rotation.y += delta * 0.95;
    }
    if (orbRef.current) {
      const p = 1 + Math.sin(state.clock.elapsedTime * 3.4) * 0.12;
      orbRef.current.scale.setScalar(p);
    }
  });

  const brass = isWreck ? '#443c34' : '#e6be6a';
  const energy = isWreck ? '#1e1518' : isCommand ? '#ffbe42' : isInterdictor ? '#c066ff' : '#f0a642';
  const accentViolet = isWreck ? '#1d1624' : '#b268ff';
  const deckY = hullDepth * 0.62;

  return (
    <group scale={1.18}>
      {/* Sleek Lofted Aeorian Obsidian-Steel Hull (catches PMREM twilight reflections!) */}
      <mesh geometry={hullGeo} position={[0, 0.04, 0]} castShadow receiveShadow>
        <meshStandardMaterial
          map={metal.map}
          normalMap={metal.normalMap}
          normalScale={new THREE.Vector2(1.4, 1.4)}
          roughnessMap={metal.roughnessMap}
          color={isWreck ? '#2a282e' : '#aca4bd'}
          metalness={0.86}
          roughness={0.26}
        />
      </mesh>

      {/* Ornate Gilded Armillary Ribs wrapping the hull flanks */}
      {[-0.22, 0.06, 0.3].map((xFrac, idx) => (
        <mesh
          key={idx}
          position={[hullLen * xFrac, deckY + 0.02, 0]}
          rotation={[0, Math.PI / 2, 0]}
        >
          <torusGeometry args={[hullBeam * 0.44, 0.02, 6, 14, Math.PI]} />
          <meshStandardMaterial color={brass} metalness={0.94} roughness={0.18} />
        </mesh>
      ))}

      {/* Twin Sweeping Gilded Crescent-Horn Ram Prow cradling an Aeorian Focusing Crystal */}
      {[-1, 1].map((side) => (
        <group
          key={side}
          position={[hullLen * 0.48, deckY + 0.06, side * (isInterdictor ? 0.2 : 0.13)]}
          rotation={[0, -side * 0.2, 0.16]}
        >
          <mesh rotation={[0, 0, -Math.PI / 2]} castShadow>
            <coneGeometry args={[0.055, isCommand ? 0.56 : 0.44, 4]} />
            <meshStandardMaterial color={brass} metalness={0.95} roughness={0.16} />
          </mesh>
        </group>
      ))}
      {!isWreck && (
        <mesh position={[hullLen * 0.54, deckY + 0.08, 0]}>
          <octahedronGeometry args={[isCommand ? 0.11 : 0.08, 0]} />
          <meshStandardMaterial
            color="#fff6d8"
            emissive={energy}
            emissiveIntensity={3.4}
            toneMapped={false}
          />
        </mesh>
      )}

      {/* Glowing Inlaid Waterline Aether Keel Conduits along both flanks */}
      {!isWreck &&
        [-1, 1].map((side) => (
          <mesh
            key={side}
            position={[0.02, deckY - 0.04, side * (hullBeam * 0.47)]}
          >
            <boxGeometry args={[hullLen * 0.68, 0.032, 0.03]} />
            <meshStandardMaterial
              color="#fff0cc"
              emissive={isInterdictor ? accentViolet : energy}
              emissiveIntensity={2.8}
              toneMapped={false}
            />
          </mesh>
        ))}

      {/* HUNTER ARCHETYPE: Predatory Scythe-Wing Trimaran Outriggers & Thrusters */}
      {isHunter && (
        <>
          {[-1, 1].map((side) => (
            <group key={side}>
              <mesh
                geometry={outriggerGeo}
                position={[0.08, 0.05, side * 0.46]}
                castShadow
              >
                <meshStandardMaterial
                  map={metal.map}
                  normalMap={metal.normalMap}
                  color={isWreck ? '#26242a' : '#b2a9c4'}
                  metalness={0.86}
                  roughness={0.26}
                />
              </mesh>
              {/* Swept gilded cross-arch strut linking main hull to outrigger */}
              <mesh position={[0.02, deckY + 0.08, side * 0.25]} rotation={[side * 0.24, 0, 0]}>
                <boxGeometry args={[0.18, 0.05, 0.44]} />
                <meshStandardMaterial color={brass} metalness={0.94} roughness={0.18} />
              </mesh>
              {/* Outrigger razor prow blade */}
              <mesh
                position={[hullLen * 0.46, deckY + 0.02, side * 0.46]}
                rotation={[0, 0, -Math.PI / 2]}
              >
                <coneGeometry args={[0.05, 0.32, 4]} />
                <meshStandardMaterial color={brass} metalness={0.95} roughness={0.16} />
              </mesh>
              {/* Glowing aft arcane thruster pod */}
              {!isWreck && (
                <mesh position={[-hullLen * 0.34, deckY + 0.02, side * 0.46]}>
                  <sphereGeometry args={[0.065, 10, 10]} />
                  <meshStandardMaterial
                    color="#fff0ff"
                    emissive={accentViolet}
                    emissiveIntensity={3.6}
                    toneMapped={false}
                  />
                </mesh>
              )}
            </group>
          ))}
        </>
      )}

      {/* TIERED GOTHIC-AEORIAN CATHEDRAL SUPERSTRUCTURE (replaces plain boxes!) */}
      <group position={[-hullLen * 0.16, deckY, 0]}>
        {/* Lower tapered octagonal bastion */}
        <mesh position={[0, 0.14, 0]} castShadow>
          <cylinderGeometry args={[hullBeam * 0.34, hullBeam * 0.44, 0.28, 8]} />
          <meshStandardMaterial
            map={metal.map}
            normalMap={metal.normalMap}
            color={isWreck ? '#222126' : '#8f87a2'}
            metalness={0.84}
            roughness={0.28}
          />
        </mesh>
        <mesh position={[0, 0.28, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[hullBeam * 0.34, 0.024, 6, 8]} />
          <meshStandardMaterial color={brass} metalness={0.94} roughness={0.18} />
        </mesh>

        {/* Upper Gothic Command Spire (taller & grander on Command Dreadnought) */}
        <mesh position={[-0.08, isCommand ? 0.44 : 0.32, 0]} castShadow>
          <cylinderGeometry args={[0.1, hullBeam * 0.26, isCommand ? 0.5 : 0.32, 6]} />
          <meshStandardMaterial
            map={metal.map}
            normalMap={metal.normalMap}
            color={isWreck ? '#222126' : '#7b748f'}
            metalness={0.84}
            roughness={0.28}
          />
        </mesh>

        {/* Arched Gilded Flying Buttresses framing the bridge */}
        {[-1, 1].map((side) => (
          <mesh
            key={side}
            position={[-0.06, isCommand ? 0.34 : 0.24, side * (hullBeam * 0.32)]}
            rotation={[side * 0.42, 0, 0]}
          >
            <boxGeometry args={[0.08, isCommand ? 0.46 : 0.3, 0.045]} />
            <meshStandardMaterial color={brass} metalness={0.94} roughness={0.18} />
          </mesh>
        ))}

        {/* Blooming Stained-Arcane-Glass Bridge Windows */}
        {!isWreck && (
          <mesh position={[hullBeam * 0.28, isCommand ? 0.38 : 0.24, 0]}>
            <boxGeometry args={[0.08, isCommand ? 0.14 : 0.09, hullBeam * 0.38]} />
            <meshStandardMaterial
              color="#fff6d6"
              emissive={energy}
              emissiveIntensity={3.2}
              toneMapped={false}
            />
          </mesh>
        )}

        {/* Slender Gilded Gothic Cathedral Spire Tip */}
        {!isCommand && (
          <mesh position={[-0.08, 0.62, 0]}>
            <coneGeometry args={[0.075, 0.38, 6]} />
            <meshStandardMaterial color={brass} metalness={0.95} roughness={0.18} />
          </mesh>
        )}
      </group>

      {/* SWEPT GILDED AETHER-VANE CELESTIAL WINGS (unmistakable Concordance fantasy silhouette!) */}
      {[-1, 1].map((side) => (
        <group
          key={side}
          position={[
            isHunter ? -0.18 : -0.1,
            deckY + (isCommand ? 0.32 : 0.2),
            side * (hullBeam * 0.36),
          ]}
        >
          <AetherVaneWing
            side={side as -1 | 1}
            length={isCommand ? 0.92 : isHunter ? 0.62 : 0.74}
            height={isCommand ? 0.88 : isHunter ? 0.56 : 0.68}
            brassColor={brass}
            energyColor={isInterdictor ? accentViolet : energy}
            isWreck={isWreck}
          />
        </group>
      ))}

      {/* Dual-Barrel Gilded Dorsal Arcane Turrets */}
      {!isInterdictor && (
        <AeorianTurret
          position={[hullLen * 0.22, deckY + 0.12, 0]}
          brassColor={brass}
          energyColor={energy}
          scale={isCommand ? 1.15 : isHunter ? 0.82 : 1.0}
          isWreck={isWreck}
        />
      )}
      {(isCommand || (!isHunter && !isInterdictor)) && (
        <AeorianTurret
          position={[-hullLen * 0.36, deckY + 0.14, 0]}
          brassColor={brass}
          energyColor={energy}
          scale={isCommand ? 1.05 : 0.88}
          isWreck={isWreck}
        />
      )}

      {/* COMMAND FLAGSHIP: Colossal Triple-Ring Rotating Golden Meridian Crown */}
      {isCommand && !isWreck && (
        <group position={[-hullLen * 0.2, deckY + 0.96, 0]}>
          <mesh>
            <coneGeometry args={[0.14, 0.55, 8]} />
            <meshStandardMaterial color={brass} metalness={0.95} roughness={0.16} />
          </mesh>
          <group ref={ringRef} position={[0, 0.28, 0]}>
            <mesh>
              <torusGeometry args={[0.46, 0.036, 10, 40]} />
              <meshStandardMaterial
                color="#ffeaad"
                emissive="#f5a825"
                emissiveIntensity={2.8}
                toneMapped={false}
              />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0.55, 0]}>
              <torusGeometry args={[0.35, 0.028, 10, 36]} />
              <meshStandardMaterial color={brass} metalness={0.95} roughness={0.18} />
            </mesh>
            <mesh rotation={[0.6, 0, Math.PI / 2]}>
              <torusGeometry args={[0.25, 0.022, 8, 28]} />
              <meshStandardMaterial
                color="#f0d4ff"
                emissive={accentViolet}
                emissiveIntensity={2.8}
                toneMapped={false}
              />
            </mesh>
          </group>
          <mesh ref={orbRef} position={[0, 0.28, 0]}>
            <icosahedronGeometry args={[0.13, 1]} />
            <meshStandardMaterial
              color="#ffffff"
              emissive="#ffb838"
              emissiveIntensity={4.0}
              toneMapped={false}
            />
          </mesh>
        </group>
      )}

      {/* INTERDICTOR: Levitating Forward Containment Astrolabe Orb */}
      {isInterdictor && !isWreck && (
        <group position={[hullLen * 0.16, deckY + 0.44, 0]}>
          <group ref={ringRef}>
            <mesh>
              <torusGeometry args={[0.42, 0.032, 10, 36]} />
              <meshStandardMaterial
                color="#f2d6ff"
                emissive="#a240ff"
                emissiveIntensity={3.5}
                toneMapped={false}
              />
            </mesh>
            <mesh rotation={[0, Math.PI / 2, 0]}>
              <torusGeometry args={[0.32, 0.026, 10, 32]} />
              <meshStandardMaterial color={brass} metalness={0.95} roughness={0.18} />
            </mesh>
          </group>
          <mesh ref={orbRef}>
            <octahedronGeometry args={[0.15, 1]} />
            <meshStandardMaterial
              color="#ffffff"
              emissive="#b254ff"
              emissiveIntensity={4.2}
              toneMapped={false}
            />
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
  const glowSprite = useMemo(() => getGlowSpriteTexture(), []);

  const dest = sceneWorld(f.position);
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
        const w = sceneWorld(h);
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

      if (dist > 0.06) {
        isSailing.current = true;
        const moveStep = Math.min(dist, delta * 4.8 * SCENE_SCALE * speed);
        group.position.x += (dx / dist) * moveStep;
        group.position.z += (dz / dist) * moveStep;
        desiredYaw = Math.atan2(-dz, dx);
        if (dist < 0.2 && waypoints.current.length > 0) {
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
      scale={1.42}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Soft Feathered Tabletop Miniature Contact Shadow on Ocean Surface */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.08, 0.04, 0.1]}>
        <planeGeometry args={[2.1, 2.1]} />
        <meshBasicMaterial
          alphaMap={glowSprite}
          color="#02090f"
          transparent
          opacity={0.62}
          depthWrite={false}
        />
      </mesh>

      {/* Diegetic Base Ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.08, 0]}>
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
        {/* Delicate Additive Lacy Foam Wake behind moving vessel */}
        {!f.static && (
          <mesh ref={wakeRef} position={[-1.08, 0.06, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 2]}>
            <coneGeometry args={[0.56, 1.65, 3]} />
            <meshBasicMaterial
              map={foamMap}
              alphaMap={foamMap}
              color="#9ce8f5"
              transparent
              opacity={0.28}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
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
