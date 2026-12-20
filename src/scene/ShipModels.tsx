'use client';
import { Suspense, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, Line, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { Formation, Hex } from '@/game/types';
import { has } from '@/game/engine';
import { MODEL_ASSETS } from '@/components/modelAssets';
import { getShipShortLabel } from '@/components/gameHelpers';
import {
  CameraMode,
  getOceanHeight,
  getOceanSlope,
  SCENE_SCALE,
  sceneWorld,
  ShipHitReaction,
} from './sceneTypes';
import {
  getAeorianMetalPBR,
  getBasaltPBR,
  getConcordanceHullPBR,
  getConcordanceSunSailPBR,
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
          color={isWreck ? '#2a282c' : '#a8aed0'}
          metalness={0.28}
          roughness={0.56}
        />
      </mesh>

      {/* Ornate Raised Stern Quarterdeck & Tiered Lantern Gallery (refs 00, 09) */}
      <mesh position={[-hullLen * 0.33, deckY + 0.16, 0]} castShadow>
        <boxGeometry args={[hullLen * 0.28, 0.22, hullBeam * 0.76]} />
        <meshStandardMaterial
          map={wood.map}
          normalMap={wood.normalMap}
          color={isWreck ? '#262529' : '#969bbd'}
          metalness={0.32}
          roughness={0.52}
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
          color={isWreck ? '#262529' : '#969bbd'}
          metalness={0.3}
          roughness={0.55}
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

/**
 * Cambered, swept wing-like Concordance ribbed sail geometry.
 * Local axes:
 *   +X = span outward from mast (u: 0 at mast -> 1 at scalloped wingtip)
 *   +Y = vertical chord (v: 0 at lower foot -> 1 at upper gaff peak)
 *   +Z = windward belly camber
 */
function buildSolarWingSailGeometry(
  span: number,
  chord: number,
  camber = 0.14
): THREE.BufferGeometry {
  const segU = 14;
  const segV = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iu = 0; iu <= segU; iu++) {
    const u = iu / segU; // 0 = inner mast luff, 1 = outer wingtip leech
    // Wing-like silhouette: narrower at mast root, flaring proudly to a swept-up feathered outer edge
    const bottomY = chord * (-0.34 + 0.14 * Math.pow(u, 1.35) - Math.sin(u * Math.PI) * 0.08);
    const topY = chord * (0.44 + 0.42 * Math.pow(u, 0.82) + Math.sin(u * Math.PI * 0.85) * 0.08);
    // Subtle scalloped sweep along the trailing edge
    const tipSweepX = span * u;

    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      // Scallop indentations between wing ribs at the outer wingtip
      const ribScallop =
        u > 0.72 ? -0.055 * span * ((u - 0.72) / 0.28) * Math.abs(Math.sin(v * Math.PI * 4)) : 0;
      const x = tipSweepX + ribScallop;
      const y = bottomY + (topY - bottomY) * v;
      // Gentle aerodynamic wind-filled belly + subtle batten rib ridges
      const billow =
        Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * camber * span +
        Math.pow(u, 1.6) * 0.08 * span;
      const battenRidge = Math.pow(Math.max(0, Math.cos((v * 5 - Math.floor(v * 5) - 0.5) * Math.PI * 2)), 6) * 0.014;
      const z = billow + battenRidge;

      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const row = segV + 1;
  for (let iu = 0; iu < segU; iu++) {
    for (let iv = 0; iv < segV; iv++) {
      const a = iu * row + iv;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Cambered triangular jib foresail stretched between masthead (+Y) and bowsprit (+X). */
function buildTriangularJibGeometry(
  height: number,
  base: number,
  camber = 0.09
): THREE.BufferGeometry {
  const segU = 10;
  const segV = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 = foot, 1 = peak at masthead
    const rowLen = base * (1 - v);
    const y = v * height - (1 - v) * 0.04;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU; // 0 = aft leech near mast, 1 = forward forestay
      const x = u * rowLen;
      const z = Math.sin(u * Math.PI) * Math.sin((1 - v * 0.92) * Math.PI) * camber * base;
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const row = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * row + iu;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Paired port & starboard Concordance wing-like ribbed sails painted with
 * a bold wavy amber-gold sunburst emblem and framed by physical gilded batten spars.
 */
function SolarWingSailPair({
  position,
  span,
  chord,
  sweepBack = 0.42,
  dihedral = 0.24,
  isCommand,
  isWreck,
  reduced,
  phaseOffset = 0,
}: {
  position: [number, number, number];
  span: number;
  chord: number;
  sweepBack?: number;
  dihedral?: number;
  isCommand: boolean;
  isWreck: boolean;
  reduced: boolean;
  phaseOffset?: number;
}) {
  const portRef = useRef<THREE.Group>(null);
  const stbdRef = useRef<THREE.Group>(null);

  const wingGeo = useMemo(() => buildSolarWingSailGeometry(span, chord, 0.14), [span, chord]);
  const sailTex = useMemo(() => getConcordanceSunSailPBR(isCommand), [isCommand]);

  useFrame((state) => {
    if (reduced || isWreck) return;
    const sway = Math.sin(state.clock.elapsedTime * 1.65 + phaseOffset) * 0.045;
    if (portRef.current) portRef.current.rotation.y = Math.PI * 0.5 + sweepBack + sway;
    if (stbdRef.current) stbdRef.current.rotation.y = -Math.PI * 0.5 - sweepBack - sway;
  });

  const gold = isWreck ? '#594832' : '#e8be63';
  const ribs = [
    { y0: -chord * 0.28, y1: -chord * 0.2, r: 0.014 },
    { y0: -chord * 0.06, y1: chord * 0.08, r: 0.015 },
    { y0: chord * 0.16, y1: chord * 0.4, r: 0.017 },
    { y0: chord * 0.42, y1: chord * 0.84, r: 0.022 },
  ];

  const renderWing = (side: -1 | 1) => (
    <group
      key={side}
      ref={side === -1 ? portRef : stbdRef}
      position={[0, 0, side * 0.04]}
      rotation={[
        0,
        side === -1 ? Math.PI * 0.5 + sweepBack : -Math.PI * 0.5 - sweepBack,
        dihedral,
      ]}
      scale={[1, 1, side === -1 ? 1 : -1]}
    >
      {/* Physical gilded radiating wing batten spars */}
      {ribs.map((rib, idx) => {
        const dx = span * (idx === 3 ? 1.03 : 0.98);
        const dy = rib.y1 - rib.y0;
        const len = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);
        return (
          <mesh
            key={idx}
            position={[dx * 0.5, (rib.y0 + rib.y1) * 0.5, 0.025]}
            rotation={[0, 0, angle - Math.PI / 2]}
            castShadow
          >
            <cylinderGeometry args={[rib.r * 0.6, rib.r, len, 6]} />
            <meshStandardMaterial color={gold} metalness={0.86} roughness={0.24} />
          </mesh>
        );
      })}

      {/* Sculpted gilded upper gaff finial tip */}
      <mesh position={[span * 1.04, chord * 0.86, 0.04]} rotation={[0, 0, -0.4]}>
        <coneGeometry args={[0.026, 0.14, 5]} />
        <meshStandardMaterial color={gold} metalness={0.92} roughness={0.18} />
      </mesh>

      {/* Painted Sunburst Wing Sail Cloth */}
      {!isWreck && (
        <mesh geometry={wingGeo} castShadow>
          <meshStandardMaterial
            map={sailTex.map}
            normalMap={sailTex.normalMap}
            normalScale={new THREE.Vector2(1.1, 1.1)}
            roughnessMap={sailTex.roughnessMap}
            emissive="#ffae34"
            emissiveMap={sailTex.emissiveMap}
            emissiveIntensity={isCommand ? 0.62 : 0.46}
            color="#fff7e2"
            roughness={0.74}
            metalness={0.08}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
    </group>
  );

  return (
    <group position={position}>
      {renderWing(-1)}
      {renderWing(1)}
    </group>
  );
}

/** Elongated gilded Concordance bowsprit tipped with a radiant golden sun-medallion. */
function SunMedallionBowsprit({
  position,
  length,
  medallionRadius,
  isWreck,
}: {
  position: [number, number, number];
  length: number;
  medallionRadius: number;
  isWreck: boolean;
}) {
  const gold = isWreck ? '#594832' : '#ebc268';
  const warmWood = isWreck ? '#433728' : '#d6b478';

  return (
    <group position={position} rotation={[0, 0, 0.24]}>
      {/* Main tapered honey-gold bowsprit spar */}
      <mesh position={[length * 0.48, 0, 0]} rotation={[0, 0, -Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.018, 0.048, length, 8]} />
        <meshStandardMaterial color={warmWood} metalness={0.34} roughness={0.42} />
      </mesh>
      {/* Gilded scrollwork prow collar & filigree bands along bowsprit */}
      {[0.14, 0.46, 0.78].map((frac, idx) => (
        <mesh key={idx} position={[length * frac, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[0.044 - frac * 0.02, 0.009, 6, 12]} />
          <meshStandardMaterial color={gold} metalness={0.92} roughness={0.18} />
        </mesh>
      ))}
      {/* Carved dolphin-striker scroll brace beneath the bowsprit */}
      <mesh position={[length * 0.24, -0.09, 0]} rotation={[0, 0, 0.45]}>
        <cylinderGeometry args={[0.01, 0.022, 0.22, 6]} />
        <meshStandardMaterial color={gold} metalness={0.88} roughness={0.22} />
      </mesh>

      {/* Sculpted Golden Sun-Medallion Figurehead at the Bowsprit Tip */}
      <group position={[length * 0.98, 0.01, 0]}>
        {/* Outer gilded solar halo ring */}
        <mesh rotation={[0, 0, 0]}>
          <torusGeometry args={[medallionRadius, medallionRadius * 0.16, 8, 20]} />
          <meshStandardMaterial color={gold} metalness={0.94} roughness={0.16} />
        </mesh>
        {/* Cross-plane solar ring so it reads richly from top-down AND side angles */}
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[medallionRadius * 0.86, medallionRadius * 0.13, 6, 16]} />
          <meshStandardMaterial color={gold} metalness={0.94} roughness={0.16} />
        </mesh>
        {/* 8 radiating golden sun-spikes around the medallion */}
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
          const a = (i * Math.PI) / 4;
          const rayLen = i % 2 === 0 ? medallionRadius * 0.95 : medallionRadius * 0.65;
          return (
            <mesh
              key={i}
              position={[Math.cos(a) * (medallionRadius + rayLen * 0.42), Math.sin(a) * (medallionRadius + rayLen * 0.42), 0]}
              rotation={[0, 0, a - Math.PI / 2]}
            >
              <coneGeometry args={[medallionRadius * 0.16, rayLen, 4]} />
              <meshStandardMaterial color={gold} metalness={0.94} roughness={0.16} />
            </mesh>
          );
        })}
        {/* Luminous warm amber-gold sun disc core */}
        <mesh>
          <sphereGeometry args={[medallionRadius * 0.62, 10, 10]} />
          <meshStandardMaterial
            color={isWreck ? '#3d3020' : '#fff2bc'}
            emissive={isWreck ? '#000000' : '#ffb830'}
            emissiveIntensity={isWreck ? 0 : 2.6}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
}

/** Crisp billowing cream-ivory triangular foresail jib stretched to the bowsprit. */
function TriangularForesail({
  position,
  height,
  base,
  isWreck,
}: {
  position: [number, number, number];
  height: number;
  base: number;
  isWreck: boolean;
}) {
  const jibGeo = useMemo(() => buildTriangularJibGeometry(height, base, 0.1), [height, base]);
  if (isWreck) return null;

  const stayLen = Math.hypot(height, base);
  const stayAngle = Math.atan2(base, height);

  return (
    <group position={position}>
      {/* Forestay gilded wire */}
      <mesh position={[base * 0.5, height * 0.5, 0]} rotation={[0, 0, stayAngle]}>
        <cylinderGeometry args={[0.006, 0.006, stayLen, 5]} />
        <meshStandardMaterial color="#e5bc66" metalness={0.85} roughness={0.28} />
      </mesh>
      {/* Billowing ivory foresail */}
      <mesh geometry={jibGeo} castShadow>
        <meshStandardMaterial
          color="#fbf1d6"
          emissive="#f4b54a"
          emissiveIntensity={0.12}
          roughness={0.78}
          metalness={0.05}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

/**
 * Sweeping upturned Concordance stern gallery & scrolled transom arch,
 * flanked by twin hanging brass stern lanterns with warm amber-gold bloom.
 */
function UpturnedTwinLanternStern({
  position,
  beam,
  scale = 1,
  isWreck,
}: {
  position: [number, number, number];
  beam: number;
  scale?: number;
  isWreck: boolean;
}) {
  const gold = isWreck ? '#594832' : '#e8be63';
  const ivoryHull = isWreck ? '#463b2d' : '#edd9ad';
  const honeyWood = isWreck ? '#3b3124' : '#caa05a';

  return (
    <group position={position} scale={scale}>
      {/* Raised curved honey-gold stern quarterdeck cabin */}
      <mesh position={[0.05, 0.11, 0]} castShadow>
        <boxGeometry args={[0.38, 0.22, beam * 0.72]} />
        <meshStandardMaterial color={ivoryHull} roughness={0.46} metalness={0.16} />
      </mesh>
      {/* Gilded cornice & cabin roof rail */}
      <mesh position={[0.04, 0.23, 0]}>
        <boxGeometry args={[0.42, 0.036, beam * 0.78]} />
        <meshStandardMaterial color={gold} metalness={0.9} roughness={0.2} />
      </mesh>

      {/* Warm amber leaded stern gallery windows */}
      {!isWreck && (
        <mesh position={[-0.145, 0.13, 0]}>
          <boxGeometry args={[0.025, 0.1, beam * 0.56]} />
          <meshStandardMaterial
            color="#fff2c8"
            emissive="#ffaa30"
            emissiveIntensity={2.4}
            toneMapped={false}
          />
        </mesh>
      )}

      {/* Sweeping Upturned Stern Transom Crest curving gracefully aft & skyward */}
      <mesh position={[-0.18, 0.25, 0]} rotation={[0, 0, 0.42]} castShadow>
        <boxGeometry args={[0.12, 0.34, beam * 0.56]} />
        <meshStandardMaterial color={honeyWood} roughness={0.42} metalness={0.28} />
      </mesh>
      <mesh position={[-0.27, 0.44, 0]} rotation={[0, 0, 0.76]} castShadow>
        <boxGeometry args={[0.09, 0.26, beam * 0.38]} />
        <meshStandardMaterial color={gold} metalness={0.9} roughness={0.2} />
      </mesh>
      {/* Upturned carved solar scroll volute finial at the very peak of the stern */}
      <mesh position={[-0.36, 0.56, 0]} rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[0.075, 0.02, 8, 16, Math.PI * 1.4]} />
        <meshStandardMaterial color={gold} metalness={0.94} roughness={0.16} />
      </mesh>

      {/* Twin Flanking Brass Stern Lanterns on Ornate Curved Davits */}
      {[-1, 1].map((side) => (
        <group key={side} position={[-0.22, 0.32, side * (beam * 0.38)]}>
          {/* Curved brass davit bracket */}
          <mesh position={[0.04, 0.05, -side * 0.04]} rotation={[side * 0.35, 0, 0.4]}>
            <cylinderGeometry args={[0.011, 0.016, 0.18, 6]} />
            <meshStandardMaterial color={gold} metalness={0.92} roughness={0.18} />
          </mesh>
          {/* Brass lantern spire cap */}
          <mesh position={[-0.04, 0.14, side * 0.02]}>
            <coneGeometry args={[0.056, 0.09, 6]} />
            <meshStandardMaterial color={gold} metalness={0.94} roughness={0.18} />
          </mesh>
          {/* Brass lantern base cup */}
          <mesh position={[-0.04, 0.0, side * 0.02]}>
            <cylinderGeometry args={[0.042, 0.026, 0.045, 6]} />
            <meshStandardMaterial color={gold} metalness={0.94} roughness={0.18} />
          </mesh>
          {/* Warm glowing amber-gold stern lantern crystal */}
          <mesh position={[-0.04, 0.065, side * 0.02]}>
            <octahedronGeometry args={[0.055, 0]} />
            <meshStandardMaterial
              color={isWreck ? '#382c20' : '#fff6cf'}
              emissive={isWreck ? '#000000' : '#ffad2e'}
              emissiveIntensity={isWreck ? 0 : 3.2}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Fluttering amber-gold & solar-crimson swallowtail masthead pennant streaming aft. */
function MastPennant({
  position,
  length,
  width,
  isWreck,
  reduced,
  phase = 0,
}: {
  position: [number, number, number];
  length: number;
  width: number;
  isWreck: boolean;
  reduced: boolean;
  phase?: number;
}) {
  const pennantRef = useRef<THREE.Mesh>(null);
  const pennantGeo = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(0, width * 0.5);
    shape.lineTo(-length, width * 0.24);
    shape.lineTo(-length * 0.78, 0);
    shape.lineTo(-length, -width * 0.24);
    shape.lineTo(0, -width * 0.5);
    shape.closePath();
    return new THREE.ShapeGeometry(shape, 4);
  }, [length, width]);

  useFrame((state) => {
    if (reduced || isWreck || !pennantRef.current) return;
    pennantRef.current.rotation.y = Math.sin(state.clock.elapsedTime * 3.8 + phase) * 0.22;
  });

  if (isWreck) return null;

  return (
    <group position={position}>
      {/* Golden mast finial spear */}
      <mesh position={[0, 0.1, 0]}>
        <coneGeometry args={[0.024, 0.22, 6]} />
        <meshStandardMaterial color="#f0c869" metalness={0.94} roughness={0.16} />
      </mesh>
      {/* Streaming swallowtail pennant */}
      <mesh ref={pennantRef} geometry={pennantGeo} position={[-0.01, -0.02, 0]}>
        <meshStandardMaterial
          color="#f6b23a"
          emissive="#d96b14"
          emissiveIntensity={0.45}
          roughness={0.62}
          side={THREE.DoubleSide}
        />
      </mesh>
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

  // Class-scaled nautical dimensions preserving clear tactical hierarchy
  const hullLen = isCommand ? 2.02 : isHunter ? 1.46 : isInterdictor ? 1.64 : 1.72;
  const hullBeam = isCommand ? 0.76 : isHunter ? 0.44 : isInterdictor ? 0.56 : 0.62;
  const hullDepth = isCommand ? 0.34 : isHunter ? 0.22 : isInterdictor ? 0.26 : 0.28;

  const mainMastH = isCommand ? 1.64 : isHunter ? 1.12 : isInterdictor ? 1.28 : 1.38;
  const foreMastH = isCommand ? 1.16 : 0;
  const bowspritLen = isCommand ? 1.06 : isHunter ? 0.82 : isInterdictor ? 0.8 : 0.86;
  const medallionRadius = isCommand ? 0.13 : isHunter ? 0.088 : isInterdictor ? 0.1 : 0.105;
  const wingSpan = isCommand ? 1.06 : isHunter ? 0.74 : isInterdictor ? 0.82 : 0.92;
  const wingChord = isCommand ? 0.9 : isHunter ? 0.58 : isInterdictor ? 0.7 : 0.78;
  const wingSweep = isHunter ? 0.62 : isCommand ? 0.38 : 0.44;
  const sternScale = isCommand ? 1.16 : isHunter ? 0.82 : isInterdictor ? 0.94 : 1.0;

  const hullGeo = useMemo(
    () => buildLoftedHullGeometry(hullLen, hullBeam, hullDepth, false),
    [hullLen, hullBeam, hullDepth]
  );
  const hullPBR = useMemo(() => getConcordanceHullPBR(), []);

  useFrame((state, delta) => {
    if (reduced || isWreck) return;
    if (ringRef.current) {
      ringRef.current.rotation.y += delta * 1.15;
      ringRef.current.rotation.z += delta * 0.65;
    }
    if (orbRef.current) {
      const p = 1 + Math.sin(state.clock.elapsedTime * 3.2) * 0.1;
      orbRef.current.scale.setScalar(p);
    }
  });

  const gold = isWreck ? '#594832' : '#ebc268';
  const warmTimber = isWreck ? '#433728' : '#d2a862';
  const deckIvory = isWreck ? '#463b2d' : '#ecdab1';
  const deckY = hullDepth * 0.62;
  const mainMastX = isCommand ? -0.06 : isHunter ? -0.04 : 0.02;
  const foreMastX = hullLen * 0.25;

  return (
    <group scale={1.16}>
      {/* Sleek Warm Honey-Gold & Ivory Lofted Hull with Embossed Gilded Scrollwork */}
      <mesh geometry={hullGeo} position={[0, 0.04, 0]} castShadow receiveShadow>
        <meshStandardMaterial
          map={hullPBR.map}
          normalMap={hullPBR.normalMap}
          normalScale={new THREE.Vector2(1.25, 1.25)}
          roughnessMap={hullPBR.roughnessMap}
          color={isWreck ? '#594b38' : '#fff5dd'}
          metalness={0.14}
          roughness={0.44}
        />
      </mesh>

      {/* Sculpted Gilded Gunwale Rails & Scrollwork Cheek-Strakes along both flanks */}
      {[-1, 1].map((side) => (
        <group key={side}>
          {/* Upper gilded gunwale molding */}
          <mesh position={[0.02, deckY + 0.05, side * (hullBeam * 0.45)]}>
            <boxGeometry args={[hullLen * 0.74, 0.028, 0.028]} />
            <meshStandardMaterial color={gold} metalness={0.9} roughness={0.2} />
          </mesh>
          {/* Swept gilded scrollwork prow cheek rails */}
          <mesh
            position={[hullLen * 0.36, deckY + 0.08, side * (hullBeam * 0.24)]}
            rotation={[0, -side * 0.36, 0.24]}
          >
            <boxGeometry args={[hullLen * 0.28, 0.032, 0.024]} />
            <meshStandardMaterial color={gold} metalness={0.92} roughness={0.18} />
          </mesh>
          {/* Subtle gilded midship filigree rosette medallions along hull flanks */}
          {[-0.18, 0.06, 0.26].map((xFrac, idx) => (
            <mesh
              key={idx}
              position={[hullLen * xFrac, deckY - 0.01, side * (hullBeam * 0.475)]}
              rotation={[0, side > 0 ? 0 : Math.PI, 0]}
            >
              <torusGeometry args={[0.042, 0.011, 6, 12]} />
              <meshStandardMaterial color={gold} metalness={0.92} roughness={0.18} />
            </mesh>
          ))}
        </group>
      ))}

      {/* Raised Ivory-Gold Forecastle Step & Midship Deck Hatch */}
      <mesh position={[hullLen * 0.26, deckY + 0.04, 0]} castShadow>
        <boxGeometry args={[hullLen * 0.22, 0.06, hullBeam * 0.56]} />
        <meshStandardMaterial color={deckIvory} roughness={0.5} metalness={0.12} />
      </mesh>
      <mesh position={[0.04, deckY + 0.055, 0]}>
        <boxGeometry args={[0.28, 0.05, hullBeam * 0.36]} />
        <meshStandardMaterial color={warmTimber} roughness={0.48} metalness={0.22} />
      </mesh>

      {/* Elongated Gilded Sun-Medallion Bowsprit */}
      <SunMedallionBowsprit
        position={[hullLen * 0.44, deckY + 0.14, 0]}
        length={bowspritLen}
        medallionRadius={medallionRadius}
        isWreck={isWreck}
      />

      {/* Upturned Twin-Lantern Stern Gallery & Scrolled Transom */}
      <UpturnedTwinLanternStern
        position={[-hullLen * 0.36, deckY + 0.04, 0]}
        beam={hullBeam}
        scale={sternScale}
        isWreck={isWreck}
      />

      {/* MAINMAST + PAIRED WING-LIKE RIBBED SUNBURST SAILS + MASTHEAD PENNANT */}
      <group position={[mainMastX, deckY + 0.04, 0]}>
        {/* Tapered honey-gold mainmast */}
        <mesh position={[0, mainMastH * 0.5, 0]} castShadow>
          <cylinderGeometry args={[0.022, 0.048, mainMastH, 8]} />
          <meshStandardMaterial color={warmTimber} roughness={0.44} metalness={0.26} />
        </mesh>
        {/* Gilded crow's-nest collar */}
        <mesh position={[0, mainMastH * 0.72, 0]}>
          <cylinderGeometry args={[0.088, 0.062, 0.065, 8]} />
          <meshStandardMaterial color={gold} metalness={0.9} roughness={0.2} />
        </mesh>
        <mesh position={[0, mainMastH * 0.34, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.052, 0.013, 6, 12]} />
          <meshStandardMaterial color={gold} metalness={0.92} roughness={0.18} />
        </mesh>

        {/* Paired Port & Starboard Wing-Like Ribbed Sunburst Sails */}
        <SolarWingSailPair
          position={[0, mainMastH * 0.44, 0]}
          span={wingSpan}
          chord={wingChord}
          sweepBack={wingSweep}
          dihedral={isHunter ? 0.3 : 0.24}
          isCommand={isCommand}
          isWreck={isWreck}
          reduced={reduced}
          phaseOffset={0}
        />

        {/* Fluttering Swallowtail Mainmast Pennant */}
        <MastPennant
          position={[0, mainMastH + 0.02, 0]}
          length={isCommand ? 0.68 : isHunter ? 0.48 : 0.54}
          width={isCommand ? 0.14 : 0.1}
          isWreck={isWreck}
          reduced={reduced}
          phase={0.4}
        />

        {/* COMMAND FLAGSHIP: Rotating Golden Solar Meridian Crown Halo on Mainmast */}
        {isCommand && !isWreck && (
          <group ref={ringRef} position={[0, mainMastH * 0.86, 0]}>
            <mesh>
              <torusGeometry args={[0.26, 0.022, 8, 28]} />
              <meshStandardMaterial
                color="#fff0b8"
                emissive="#ffae2b"
                emissiveIntensity={2.6}
                toneMapped={false}
              />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0.5, 0]}>
              <torusGeometry args={[0.19, 0.016, 8, 22]} />
              <meshStandardMaterial color={gold} metalness={0.95} roughness={0.16} />
            </mesh>
          </group>
        )}
      </group>

      {/* COMMAND FLAGSHIP SECOND MAST: Foremast with Paired Forward Sunburst Wing-Sails + Dual Foresails */}
      {isCommand && (
        <group position={[foreMastX, deckY + 0.06, 0]}>
          <mesh position={[0, foreMastH * 0.5, 0]} castShadow>
            <cylinderGeometry args={[0.018, 0.036, foreMastH, 8]} />
            <meshStandardMaterial color={warmTimber} roughness={0.44} metalness={0.26} />
          </mesh>
          <mesh position={[0, foreMastH * 0.7, 0]}>
            <cylinderGeometry args={[0.066, 0.048, 0.05, 8]} />
            <meshStandardMaterial color={gold} metalness={0.9} roughness={0.2} />
          </mesh>
          <SolarWingSailPair
            position={[0, foreMastH * 0.44, 0]}
            span={0.74}
            chord={0.64}
            sweepBack={0.34}
            dihedral={0.22}
            isCommand={true}
            isWreck={isWreck}
            reduced={reduced}
            phaseOffset={1.3}
          />
          <MastPennant
            position={[0, foreMastH + 0.02, 0]}
            length={0.5}
            width={0.11}
            isWreck={isWreck}
            reduced={reduced}
            phase={1.8}
          />
          {/* Tandem Outer & Inner Triangular Foresails stretched to the elongated bowsprit */}
          <TriangularForesail
            position={[0.04, 0.16, 0]}
            height={foreMastH * 0.78}
            base={bowspritLen * 0.96}
            isWreck={isWreck}
          />
          <TriangularForesail
            position={[0.02, 0.12, 0]}
            height={foreMastH * 0.58}
            base={bowspritLen * 0.62}
            isWreck={isWreck}
          />
        </group>
      )}

      {/* SINGLE-MAST VESSELS (Line, Interdictor, Hunter): Crisp Triangular Foresail stretched to Bowsprit */}
      {!isCommand && (
        <TriangularForesail
          position={[mainMastX + 0.04, deckY + 0.2, 0]}
          height={mainMastH * 0.72}
          base={hullLen * 0.44 - mainMastX + bowspritLen * 0.72}
          isWreck={isWreck}
        />
      )}

      {/* INTERDICTOR SPECIALIST: Foredeck Gilded-Amethyst Containment Astrolabe Orb (anti-teleport silhouette) */}
      {isInterdictor && !isWreck && (
        <group position={[hullLen * 0.26, deckY + 0.34, 0]}>
          <group ref={ringRef}>
            <mesh>
              <torusGeometry args={[0.26, 0.024, 8, 28]} />
              <meshStandardMaterial
                color="#f2d6ff"
                emissive="#a848ff"
                emissiveIntensity={3.2}
                toneMapped={false}
              />
            </mesh>
            <mesh rotation={[0, Math.PI / 2, 0]}>
              <torusGeometry args={[0.2, 0.018, 8, 22]} />
              <meshStandardMaterial color={gold} metalness={0.94} roughness={0.18} />
            </mesh>
          </group>
          <mesh ref={orbRef}>
            <octahedronGeometry args={[0.1, 1]} />
            <meshStandardMaterial
              color="#ffffff"
              emissive="#b85cff"
              emissiveIntensity={3.8}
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
  cameraMode: CameraMode;
  reduced: boolean;
  speed: number;
  recentPath?: { path: Hex[]; stamp: number };
  hitReaction?: ShipHitReaction;
  fireToken?: number;
  hitChanceBadge?: string | null;
  showPlates: boolean;
}

export function ShipUnit({
  f,
  selected,
  isActive,
  isValidTarget,
  isHoveredTarget,
  onSelect,
  cameraMode,
  reduced,
  speed,
  recentPath,
  hitReaction,
  fireToken,
  hitChanceBadge,
  showPlates,
}: ShipUnitProps) {
  const rootRef = useRef<THREE.Group>(null);
  const hullPivotRef = useRef<THREE.Group>(null);
  const wakeRef = useRef<THREE.Mesh>(null);
  const reticleRef = useRef<THREE.Mesh>(null);
  const vipRingRef = useRef<THREE.Mesh>(null);
  const hitFlashRef = useRef<THREE.Mesh>(null);
  const foamMap = useMemo(() => getSeafoamTexture(), []);
  const glowSprite = useMemo(() => getGlowSpriteTexture(), []);

  const dest = sceneWorld(f.position);
  const initialPos = useRef<[number, number, number]>([dest.x, 0.05, dest.z]);
  const targetYaw = -f.facing * (Math.PI / 3);
  const currentYaw = useRef(targetYaw);
  const lastPathStamp = useRef(0);
  const lastFireToken = useRef(0);
  const fireRecoilAge = useRef(99);
  const lastHitToken = useRef(0);
  const hitAge = useRef(99);
  const hitKindRef = useRef<'shield' | 'hull' | 'crit'>('hull');
  const waypoints = useRef<THREE.Vector3[]>([]);
  const isSailing = useRef(false);

  const isWreck = f.hull <= 0;
  const isEnemy = f.faction === 'concordance';
  const factionColor = isEnemy ? '#f0ab4c' : f.isAssaultCapable ? '#ffd978' : '#b788ff';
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

    if (fireToken && fireToken !== lastFireToken.current && !reduced) {
      lastFireToken.current = fireToken;
      fireRecoilAge.current = 0;
    }
    fireRecoilAge.current = Math.min(99, fireRecoilAge.current + delta);

    if (hitReaction && hitReaction.token !== lastHitToken.current && !reduced) {
      lastHitToken.current = hitReaction.token;
      hitAge.current = 0;
      hitKindRef.current = hitReaction.kind;
    }
    hitAge.current = Math.min(99, hitAge.current + delta);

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
      group.position.y = isWreck ? waveY - 0.16 : waveY + 0.06;
    }

    if (hullPivotRef.current) {
      hullPivotRef.current.rotation.y = currentYaw.current;
      if (isWreck) {
        hullPivotRef.current.rotation.z = 0.42;
        hullPivotRef.current.rotation.x = 0.24;
      } else if (!f.static && !reduced) {
        const slope = getOceanSlope(group.position.x, group.position.z, t);
        // Subtle broadside recoil kick (0..0.32s) + synced impact jolt (0.50..0.85s)
        const recoil =
          fireRecoilAge.current < 0.32
            ? Math.sin((fireRecoilAge.current / 0.32) * Math.PI) * 0.18
            : 0;
        const impactElapsed = hitAge.current - 0.5;
        const hitJolt =
          impactElapsed > 0 && impactElapsed < 0.38
            ? Math.sin(impactElapsed * 34) * (1 - impactElapsed / 0.38) * 0.22
            : 0;
        hullPivotRef.current.rotation.z =
          THREE.MathUtils.clamp(-slope.dx * 0.44, -0.17, 0.17) + recoil;
        hullPivotRef.current.rotation.x =
          THREE.MathUtils.clamp(slope.dz * 0.44, -0.17, 0.17) + hitJolt;
      } else {
        hullPivotRef.current.rotation.z = 0;
        hullPivotRef.current.rotation.x = 0;
      }
    }

    if (hitFlashRef.current) {
      const impactElapsed = hitAge.current - 0.5;
      const activeFlash = !reduced && impactElapsed >= 0 && impactElapsed < 0.42;
      hitFlashRef.current.visible = activeFlash;
      if (activeFlash) {
        const p = impactElapsed / 0.42;
        const sc = 0.85 + p * 0.65;
        hitFlashRef.current.scale.setScalar(sc);
        const mat = hitFlashRef.current.material as THREE.MeshBasicMaterial;
        mat.opacity = (1 - p) * 0.72;
        mat.color.set(
          hitKindRef.current === 'shield'
            ? '#6ee8ff'
            : hitKindRef.current === 'crit'
              ? '#ffe066'
              : '#ff7d38'
        );
      }
    }

    if (wakeRef.current) {
      const wakeTargetOpacity = isWreck || f.static ? 0 : isSailing.current ? 0.68 : 0.26;
      const mat = wakeRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = THREE.MathUtils.lerp(mat.opacity, wakeTargetOpacity, Math.min(1, delta * 5));
      const wakeScale = isSailing.current ? 1.48 : 0.94;
      wakeRef.current.scale.set(wakeScale, wakeScale, 1);
    }

    if (reticleRef.current) {
      reticleRef.current.rotation.z += delta * 1.4;
      const pulse = 1 + Math.sin(t * 5.2) * 0.08;
      reticleRef.current.scale.setScalar(pulse);
    }

    if (vipRingRef.current && !reduced) {
      const pulse = 1 + Math.sin(t * 2.8) * 0.06;
      vipRingRef.current.scale.setScalar(pulse);
    }
  });

  const ringColor = isValidTarget
    ? isHoveredTarget
      ? '#ff5242'
      : '#ff9048'
    : isActive
      ? '#ffe89e'
      : selected
        ? '#f7db92'
        : factionColor;

  const shortLabel = getShipShortLabel(f);
  const platePos: [number, number, number] =
    cameraMode === 'tactical'
      ? [0, 0.35, 1.12]
      : [0, f.static ? 1.28 : 1.42, 0.22];

  return (
    <group
      ref={rootRef}
      position={initialPos.current}
      scale={f.static ? 1.54 : 1.66}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Soft Feathered Tabletop Miniature Contact Shadow on Ocean Surface */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.08, 0.04, 0.1]}>
        <planeGeometry args={[2.15, 2.15]} />
        <meshBasicMaterial
          alphaMap={glowSprite}
          color="#02090f"
          transparent
          opacity={0.66}
          depthWrite={false}
        />
      </mesh>

      {/* Bold Diegetic Tactical Base Plinth (high figure-ground contrast on dark sea) */}
      {!isWreck && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.07, 0]}>
          <circleGeometry args={[selected || isActive ? 0.86 : 0.78, 32]} />
          <meshBasicMaterial
            color={ringColor}
            transparent
            opacity={isActive ? 0.32 : selected || isValidTarget ? 0.26 : 0.16}
            depthWrite={false}
          />
        </mesh>
      )}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.09, 0]}>
        <ringGeometry args={[selected || isActive ? 0.78 : 0.7, selected || isActive ? 0.92 : 0.82, 36]} />
        <meshBasicMaterial
          color={ringColor}
          transparent
          opacity={isWreck ? 0.22 : isActive || selected || isValidTarget ? 0.96 : 0.74}
          depthWrite={false}
        />
      </mesh>

      {/* VIP Assault Transport Golden Crown Halo */}
      {f.isAssaultCapable && !isWreck && (
        <mesh ref={vipRingRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.1, 0]}>
          <ringGeometry args={[0.98, 1.07, 36]} />
          <meshBasicMaterial
            color="#ffdf80"
            transparent
            opacity={0.78}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}

      {/* Valid Target Pulsing Crosshair Ring */}
      {isValidTarget && !isWreck && (
        <mesh ref={reticleRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.13, 0]}>
          <ringGeometry args={[0.96, 1.12, 6]} />
          <meshStandardMaterial
            color={isHoveredTarget ? '#ff5544' : '#ff984f'}
            emissive="#ff5522"
            emissiveIntensity={2.6}
            toneMapped={false}
            transparent
            opacity={0.96}
            depthWrite={false}
          />
        </mesh>
      )}

      {/* Synced Shield / Hull Impact Flash Shell */}
      <mesh ref={hitFlashRef} position={[0, 0.45, 0]} visible={false}>
        <icosahedronGeometry args={[0.95, 1]} />
        <meshBasicMaterial
          color="#6ee8ff"
          wireframe
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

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

        {/* Bold High-Contrast Bow Facing Chevron */}
        {!isWreck && !f.static && (
          <mesh position={[1.05, 0.13, 0]} rotation={[-Math.PI / 2, 0, -Math.PI / 2]}>
            <coneGeometry args={[0.19, 0.38, 3]} />
            <meshBasicMaterial color={ringColor} transparent opacity={0.96} />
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

      {/* Keel-Anchored, Clickable Role Ship Plate */}
      {showPlates && !isWreck && (
        <Html
          position={platePos}
          center
          zIndexRange={[4, 0]}
          style={{ pointerEvents: 'auto' }}
        >
          <button
            type="button"
            className={`ship-plate ${f.faction} ${f.isAssaultCapable ? 'vip' : ''} ${selected ? 'selected' : ''} ${isActive ? 'active' : ''} ${isValidTarget ? 'targetable' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onSelect();
            }}
          >
            <div className="plate-head">
              <span className="plate-id">{shortLabel}</span>
              {hitChanceBadge ? (
                <span className="plate-odds">{hitChanceBadge}</span>
              ) : isActive ? (
                <span className="plate-ap">{f.ap} AP</span>
              ) : f.activatedThisRound ? (
                <span className="plate-done">DONE</span>
              ) : null}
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
          </button>
        </Html>
      )}
    </group>
  );
}
