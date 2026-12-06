'use client';
import { Suspense, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { Formation, Hex } from '@/game/types';
import { world } from '@/game/hex';
import { has } from '@/game/engine';
import { MODEL_ASSETS } from '@/components/modelAssets';
import { getOceanHeight, getOceanSlope } from './sceneTypes';
import {
  getAeorianMetalTexture,
  getHullWoodTexture,
  getKrynSailTexture,
} from './proceduralTextures';

function ImportedShip({ url }: { url: string }) {
  const { scene } = useGLTF(url);
  const clone = useMemo(() => scene.clone(true), [scene]);
  return <primitive object={clone} />;
}

/** Curved billowing sail geometry built once and shared across Kryn warships. */
function useBillowingSailGeo(width: number, height: number): THREE.BufferGeometry {
  return useMemo(() => {
    const geo = new THREE.PlaneGeometry(width, height, 6, 8);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const nx = x / (width * 0.5);
      const ny = y / (height * 0.5);
      // Billow forward (+Z in local plane space -> oriented along ship +X)
      const belly = Math.cos(nx * Math.PI * 0.45) * Math.cos(ny * Math.PI * 0.48) * 0.16;
      pos.setZ(i, belly);
    }
    geo.computeVertexNormals();
    return geo;
  }, [width, height]);
}

/** Sculpted wooden/ironwood ship hull using a clean 2D shape extrusion. */
function useHullGeometry(length: number, width: number, depth: number): THREE.BufferGeometry {
  return useMemo(() => {
    const shape = new THREE.Shape();
    const hl = length * 0.5;
    const hw = width * 0.5;
    shape.moveTo(hl, 0); // Sharp bow tip (+X)
    shape.quadraticCurveTo(hl * 0.45, hw, -hl * 0.25, hw * 0.94);
    shape.lineTo(-hl, hw * 0.68); // Stern port corner
    shape.lineTo(-hl, -hw * 0.68); // Stern starboard corner
    shape.lineTo(-hl * 0.25, -hw * 0.94);
    shape.quadraticCurveTo(hl * 0.45, -hw, hl, 0);

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: 0.045,
      bevelSize: 0.04,
      bevelSegments: 2,
    });
    // Rotate so depth goes upward (+Y) and length stays along +X
    geo.rotateX(-Math.PI / 2);
    return geo;
  }, [length, width, depth]);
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

  const hullLen = isTransport ? 1.56 : isInterceptor ? 1.24 : isWard ? 1.32 : 1.48;
  const hullWid = isTransport ? 0.68 : isInterceptor ? 0.42 : isWard ? 0.52 : 0.58;
  const hullDepth = isTransport ? 0.28 : isInterceptor ? 0.18 : 0.24;

  const hullGeo = useHullGeometry(hullLen, hullWid, hullDepth);
  const mainSailGeo = useBillowingSailGeo(isInterceptor ? 0.54 : 0.72, isInterceptor ? 0.72 : 0.88);
  const foreSailGeo = useBillowingSailGeo(0.5, 0.64);
  const sailTex = useMemo(() => getKrynSailTexture(isTransport), [isTransport]);
  const woodTex = useMemo(() => getHullWoodTexture(), []);

  const wardRingRef = useRef<THREE.Mesh>(null);
  const sailGroupRef = useRef<THREE.Group>(null);

  useFrame((state, delta) => {
    if (reduced || isWreck) return;
    if (wardRingRef.current) {
      wardRingRef.current.rotation.y += delta * 1.4;
      wardRingRef.current.rotation.z = Math.sin(state.clock.elapsedTime * 1.6) * 0.25;
    }
    if (sailGroupRef.current) {
      const breathe = 1 + Math.sin(state.clock.elapsedTime * 2.1) * 0.045;
      sailGroupRef.current.scale.set(breathe, 1, 1);
    }
  });

  const hullColor = isWreck ? '#1e2024' : '#585c72';
  const deckColor = isWreck ? '#262428' : '#5b4c42';
  const trimColor = isWreck ? '#463f38' : '#d9b062';
  const crystalEmissive = isWreck ? '#1a1026' : isTransport ? '#f5c04e' : '#a864ff';

  return (
    <group scale={1.16}>
      {/* Sculpted dark Kryn ironwood hull (refs 09, 25) */}
      <mesh geometry={hullGeo} position={[0, 0.02, 0]} castShadow receiveShadow>
        <meshStandardMaterial
          map={woodTex}
          color={hullColor}
          roughness={0.58}
          metalness={0.32}
        />
      </mesh>

      {/* Warm timber deck planking */}
      <mesh position={[-0.04, hullDepth + 0.04, 0]} receiveShadow>
        <boxGeometry args={[hullLen * 0.68, 0.05, hullWid * 0.74]} />
        <meshStandardMaterial color={deckColor} roughness={0.76} />
      </mesh>

      {/* Ornate stern castle & glowing violet/amber lantern gallery (ref 00, 09) */}
      <mesh position={[-hullLen * 0.34, hullDepth + 0.16, 0]} castShadow>
        <boxGeometry args={[hullLen * 0.28, 0.25, hullWid * 0.78]} />
        <meshStandardMaterial
          map={woodTex}
          color={hullColor}
          roughness={0.52}
          metalness={0.36}
        />
      </mesh>
      {!isWreck && (
        <>
          <mesh position={[-hullLen * 0.49, hullDepth + 0.19, 0]}>
            <boxGeometry args={[0.045, 0.11, hullWid * 0.58]} />
            <meshStandardMaterial
              color="#ffe9b8"
              emissive={isTransport ? '#f2b644' : '#b774ff'}
              emissiveIntensity={2.4}
            />
          </mesh>
          {/* Warm deck lantern beacons on rail posts (ref 25) */}
          {[-0.22, 0.22].map((zOff, i) => (
            <mesh key={i} position={[-hullLen * 0.2, hullDepth + 0.14, zOff]}>
              <sphereGeometry args={[0.042, 8, 8]} />
              <meshBasicMaterial color="#ffd07a" />
            </mesh>
          ))}
        </>
      )}

      {/* Swept bowsprit & Luxon-crystal prow beacon (ref 09) */}
      <mesh position={[hullLen * 0.54, hullDepth + 0.14, 0]} rotation={[0, 0, 0.42]} castShadow>
        <cylinderGeometry args={[0.022, 0.048, 0.58, 6]} />
        <meshStandardMaterial color={trimColor} metalness={0.78} roughness={0.28} />
      </mesh>
      <mesh position={[hullLen * 0.68, hullDepth + 0.25, 0]}>
        <octahedronGeometry args={[0.105, 0]} />
        <meshStandardMaterial
          color="#f2e4ff"
          emissive={crystalEmissive}
          emissiveIntensity={isWreck ? 0.1 : 2.8}
        />
      </mesh>

      {/* Broadside gunports & brass cannons */}
      {[-1, 1].map((side) =>
        [-0.2, 0.06, 0.3].map((bx, i) => (
          <mesh
            key={`${side}-${i}`}
            position={[bx * (hullLen / 1.45), hullDepth + 0.06, side * (hullWid * 0.46)]}
            rotation={[Math.PI / 2, 0, 0]}
          >
            <cylinderGeometry args={[0.03, 0.038, 0.18, 6]} />
            <meshStandardMaterial color={trimColor} metalness={0.82} roughness={0.28} />
          </mesh>
        ))
      )}

      {/* Masts & Curved Billowing Royal-Indigo Sails with Glowing Kryn Crest */}
      {!isWreck && (
        <group ref={sailGroupRef}>
          <mesh position={[-0.04, hullDepth + 0.72, 0]} castShadow>
            <cylinderGeometry args={[0.026, 0.044, 1.42, 8]} />
            <meshStandardMaterial color="#5c4d44" roughness={0.68} />
          </mesh>
          <mesh
            geometry={mainSailGeo}
            position={[0.03, hullDepth + 0.78, 0]}
            rotation={[0, Math.PI / 2, 0]}
            castShadow
          >
            <meshStandardMaterial
              map={sailTex}
              color="#ffffff"
              roughness={0.68}
              side={THREE.DoubleSide}
              emissive={isTransport ? '#6b4820' : '#432578'}
              emissiveIntensity={0.55}
            />
          </mesh>
          <mesh position={[0, hullDepth + 1.18, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.02, 0.02, 0.8, 6]} />
            <meshStandardMaterial color={trimColor} metalness={0.75} roughness={0.3} />
          </mesh>

          {!isWard && (
            <group position={[hullLen * 0.24, 0, 0]}>
              <mesh position={[0, hullDepth + 0.56, 0]} castShadow>
                <cylinderGeometry args={[0.022, 0.036, 1.06, 6]} />
                <meshStandardMaterial color="#5c4d44" roughness={0.68} />
              </mesh>
              <mesh
                geometry={foreSailGeo}
                position={[0.05, hullDepth + 0.62, 0]}
                rotation={[0, Math.PI / 2, 0]}
                castShadow
              >
                <meshStandardMaterial
                  map={sailTex}
                  color="#ece4ff"
                  roughness={0.68}
                  side={THREE.DoubleSide}
                  emissive={isTransport ? '#573a18' : '#351c63'}
                  emissiveIntensity={0.48}
                />
              </mesh>
            </group>
          )}
        </group>
      )}

      {/* Ward Frigate: Spinning Midship Arcane Shield Projector */}
      {isWard && !isWreck && (
        <group position={[0.18, hullDepth + 0.42, 0]}>
          <mesh>
            <cylinderGeometry args={[0.06, 0.11, 0.36, 6]} />
            <meshStandardMaterial color={trimColor} metalness={0.8} roughness={0.25} />
          </mesh>
          <mesh ref={wardRingRef} position={[0, 0.24, 0]}>
            <torusGeometry args={[0.24, 0.028, 8, 24]} />
            <meshStandardMaterial
              color="#9af0ff"
              emissive="#54c4ff"
              emissiveIntensity={2.2}
            />
          </mesh>
        </group>
      )}

      {/* Assault Transport: Unmistakable Gilded Troop Bastion & Golden Escort Beacon */}
      {isTransport && !isWreck && (
        <group position={[0.06, hullDepth + 0.24, 0]}>
          <mesh castShadow>
            <boxGeometry args={[0.52, 0.24, 0.44]} />
            <meshStandardMaterial color="#b58d46" metalness={0.72} roughness={0.32} />
          </mesh>
          <mesh position={[0, 0.22, 0]}>
            <sphereGeometry args={[0.16, 12, 12]} />
            <meshStandardMaterial
              color="#fff0bd"
              emissive="#f5b842"
              emissiveIntensity={2.4}
            />
          </mesh>
        </group>
      )}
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
  const isBattery = archetype === 'battery';

  const ringRef = useRef<THREE.Group>(null);
  const turretRef = useRef<THREE.Group>(null);

  useFrame((state, delta) => {
    if (reduced || isWreck) return;
    if (ringRef.current) {
      ringRef.current.rotation.x += delta * 1.5;
      ringRef.current.rotation.y += delta * 0.9;
    }
    if (turretRef.current && isBattery) {
      turretRef.current.rotation.y = Math.sin(state.clock.elapsedTime * 0.55) * 0.65;
    }
  });

  const armor = isWreck ? '#1b1a1c' : '#26252c';
  const brass = isWreck ? '#423a32' : '#c6994f';
  const glow = isWreck ? '#221512' : isCommand ? '#ffaa3b' : '#d67aff';

  if (isBattery) {
    return (
      <group>
        {/* Jagged basalt coastal fortress island base (refs 05, 27) */}
        <mesh position={[0, 0.28, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.74, 0.95, 0.62, 7]} />
          <meshStandardMaterial color="#232a33" roughness={0.92} />
        </mesh>
        {/* Hexagonal Aeorian citadel ramparts */}
        <mesh position={[0, 0.68, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.58, 0.68, 0.36, 6]} />
          <meshStandardMaterial color={armor} metalness={0.55} roughness={0.45} />
        </mesh>
        <mesh position={[0, 0.87, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.58, 0.045, 8, 6]} />
          <meshStandardMaterial color={brass} metalness={0.85} roughness={0.22} />
        </mesh>
        {/* Rotating Coastal Lance Obelisk Turret */}
        <group ref={turretRef} position={[0, 0.98, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.26, 0.34, 0.35, 6]} />
            <meshStandardMaterial color="#302c38" metalness={0.65} roughness={0.35} />
          </mesh>
          <mesh position={[0.35, 0.1, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.06, 0.1, 0.72, 6]} />
            <meshStandardMaterial color={brass} metalness={0.86} roughness={0.22} />
          </mesh>
          <mesh position={[0, 0.44, 0]}>
            <octahedronGeometry args={[0.22, 0]} />
            <meshStandardMaterial
              color="#f3d8ff"
              emissive={isWreck ? '#1a121f' : '#9c4dff'}
              emissiveIntensity={isWreck ? 0.1 : 2.6}
            />
          </mesh>
        </group>
      </group>
    );
  }

  const hullLen = isCommand ? 1.62 : isHunter ? 1.24 : 1.44;
  const hullWid = isCommand ? 0.68 : isHunter ? 0.56 : 0.56;
  const hullGeo = useHullGeometry(hullLen, hullWid, isCommand ? 0.28 : 0.22);
  const metalTex = useMemo(() => getAeorianMetalTexture(), []);

  return (
    <group scale={1.15}>
      {/* Angular Aeorian Ironclad Hull (obsidian + antique bronze trim) */}
      <mesh geometry={hullGeo} position={[0, 0.03, 0]} castShadow receiveShadow>
        <meshStandardMaterial
          map={metalTex}
          color={isWreck ? '#222124' : '#7b7485'}
          metalness={0.72}
          roughness={0.34}
        />
      </mesh>

      {/* Bronze armored prow ram */}
      <mesh position={[hullLen * 0.52, 0.16, 0]} rotation={[0, 0, -Math.PI / 2]} castShadow>
        <coneGeometry args={[0.14, 0.34, 4]} />
        <meshStandardMaterial color={brass} metalness={0.88} roughness={0.22} />
      </mesh>

      {/* Side stabilizer outriggers for Hunter catamaran or armored sponsons */}
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          position={[isHunter ? 0.05 : -0.08, 0.16, side * (hullWid * 0.52)]}
          castShadow
        >
          <boxGeometry args={[hullLen * (isHunter ? 0.76 : 0.54), 0.12, 0.1]} />
          <meshStandardMaterial color={brass} metalness={0.82} roughness={0.26} />
        </mesh>
      ))}

      {/* Citadel Superstructure */}
      <mesh position={[-0.14, isCommand ? 0.44 : 0.34, 0]} castShadow>
        <boxGeometry args={[hullLen * 0.42, isCommand ? 0.36 : 0.22, hullWid * 0.58]} />
        <meshStandardMaterial color="#322e36" metalness={0.62} roughness={0.38} />
      </mesh>

      {/* Dorsal Brass Turrets */}
      <mesh position={[0.26, 0.32, 0]} castShadow>
        <cylinderGeometry args={[0.13, 0.17, 0.14, 6]} />
        <meshStandardMaterial color={brass} metalness={0.85} roughness={0.25} />
      </mesh>
      <mesh position={[0.42, 0.33, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.03, 0.035, 0.3, 6]} />
        <meshStandardMaterial color="#dfc080" metalness={0.88} roughness={0.2} />
      </mesh>

      {/* Glowing Aeorian Reactor Conduits */}
      {!isWreck && (
        <mesh position={[-0.14, isCommand ? 0.46 : 0.36, 0]}>
          <boxGeometry args={[hullLen * 0.38, 0.05, hullWid * 0.62]} />
          <meshStandardMaterial
            color="#ffe4b5"
            emissive={glow}
            emissiveIntensity={2.1}
          />
        </mesh>
      )}

      {/* Command Vessel: Towering Gilded Mini-Astrolabe Crown */}
      {isCommand && !isWreck && (
        <group position={[-0.16, 0.88, 0]}>
          <mesh>
            <coneGeometry args={[0.18, 0.62, 6]} />
            <meshStandardMaterial color={brass} metalness={0.88} roughness={0.2} />
          </mesh>
          <group ref={ringRef} position={[0, 0.24, 0]}>
            <mesh>
              <torusGeometry args={[0.32, 0.032, 8, 32]} />
              <meshStandardMaterial
                color="#f5ce78"
                metalness={0.9}
                roughness={0.18}
                emissive="#c9801e"
                emissiveIntensity={0.8}
              />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0.5, 0]}>
              <torusGeometry args={[0.24, 0.024, 8, 28]} />
              <meshStandardMaterial color="#e0b55c" metalness={0.9} roughness={0.2} />
            </mesh>
          </group>
        </group>
      )}

      {/* Interdictor: Spinning Vertical Suppression Rings */}
      {isInterdictor && !isWreck && (
        <group ref={ringRef} position={[0.04, 0.62, 0]}>
          <mesh>
            <torusGeometry args={[0.34, 0.03, 8, 28]} />
            <meshStandardMaterial
              color="#d49eff"
              emissive="#8d38eb"
              emissiveIntensity={2.4}
            />
          </mesh>
          <mesh rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[0.26, 0.025, 8, 24]} />
            <meshStandardMaterial color={brass} metalness={0.88} roughness={0.2} />
          </mesh>
        </group>
      )}
    </group>
  );
}

/** Ship status effect indicators rendered directly in 3D space. */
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
        c.position.y = 0.4 + phase * 1.1;
        const sc = 1 - phase * 0.65;
        c.scale.setScalar(sc);
      });
    }
  });

  return (
    <group>
      {isWarded && (
        <mesh ref={wardRef} position={[0, 0.45, 0]}>
          <icosahedronGeometry args={[0.92, 1]} />
          <meshBasicMaterial
            color="#73dfff"
            wireframe
            transparent
            opacity={0.34}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}

      {isVeiled && (
        <mesh position={[0, 0.48, 0]}>
          <sphereGeometry args={[0.98, 16, 12]} />
          <meshBasicMaterial
            color="#9372db"
            transparent
            opacity={0.18}
            depthWrite={false}
          />
        </mesh>
      )}

      {isInterdicted && (
        <mesh ref={interdictRef} position={[0, 0.42, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.88, 0.045, 6, 6]} />
          <meshBasicMaterial color="#e0487a" transparent opacity={0.85} />
        </mesh>
      )}

      {isBurning && (
        <group ref={fireRef}>
          {[0, 1, 2, 3].map((i) => (
            <mesh key={i} position={[(i - 1.5) * 0.16, 0.5, (i % 2 === 0 ? 1 : -1) * 0.12]}>
              <dodecahedronGeometry args={[0.14, 0]} />
              <meshBasicMaterial color={i % 2 === 0 ? '#ff6a1f' : '#ffbd45'} />
            </mesh>
          ))}
        </group>
      )}

      {isDisabled && (
        <mesh position={[0, 0.5, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.72, 0.8, 16]} />
          <meshBasicMaterial color="#e08040" transparent opacity={0.7} side={THREE.DoubleSide} />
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

  const dest = world(f.position);
  const initialPos = useRef<[number, number, number]>([dest.x, 0.05, dest.z]);
  const targetYaw = -f.facing * (Math.PI / 3);
  const currentYaw = useRef(targetYaw);
  const lastPathStamp = useRef(0);
  const waypoints = useRef<THREE.Vector3[]>([]);
  const isSailing = useRef(false);

  const isWreck = f.hull <= 0;
  const isEnemy = f.faction === 'concordance';
  const factionColor = isEnemy ? '#e0a95b' : '#b284ff';
  const asset = MODEL_ASSETS[`${f.faction}:${f.archetype}`] ?? MODEL_ASSETS[f.archetype];

  useFrame((state, delta) => {
    const group = rootRef.current;
    if (!group) return;
    const t = state.clock.elapsedTime;

    // Enqueue multi-hex sailing waypoints when a fresh MOVE command occurs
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

      // Shortest angular interpolation for smooth turning
      let diff = desiredYaw - currentYaw.current;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      currentYaw.current += diff * Math.min(1, delta * 6.5 * speed);
    }

    // Real-time ocean swell heave, pitch, and roll!
    if (f.static) {
      group.position.y = 0;
    } else {
      const waveY = reduced ? 0 : getOceanHeight(group.position.x, group.position.z, t);
      group.position.y = isWreck ? waveY - 0.14 : waveY + 0.04;
    }

    if (hullPivotRef.current) {
      hullPivotRef.current.rotation.y = currentYaw.current;
      if (isWreck) {
        hullPivotRef.current.rotation.z = 0.42;
        hullPivotRef.current.rotation.x = 0.24;
      } else if (!f.static && !reduced) {
        const slope = getOceanSlope(group.position.x, group.position.z, t);
        hullPivotRef.current.rotation.z = THREE.MathUtils.clamp(-slope.dx * 0.48, -0.18, 0.18);
        hullPivotRef.current.rotation.x = THREE.MathUtils.clamp(slope.dz * 0.48, -0.18, 0.18);
      } else {
        hullPivotRef.current.rotation.z = 0;
        hullPivotRef.current.rotation.x = 0;
      }
    }

    if (wakeRef.current) {
      const wakeTargetOpacity = isWreck || f.static ? 0 : isSailing.current ? 0.55 : 0.18;
      const mat = wakeRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = THREE.MathUtils.lerp(mat.opacity, wakeTargetOpacity, Math.min(1, delta * 5));
      const wakeScale = isSailing.current ? 1.35 : 0.85;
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
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]}>
        <ringGeometry args={[selected || isActive ? 0.78 : 0.66, selected || isActive ? 0.88 : 0.72, 32]} />
        <meshBasicMaterial
          color={ringColor}
          transparent
          opacity={isWreck ? 0.22 : isActive || selected || isValidTarget ? 0.92 : 0.52}
          depthWrite={false}
        />
      </mesh>

      {/* Valid Target Pulsing Crosshair Ring */}
      {isValidTarget && !isWreck && (
        <mesh ref={reticleRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.11, 0]}>
          <ringGeometry args={[0.92, 1.04, 6]} />
          <meshBasicMaterial
            color={isHoveredTarget ? '#ff4a3d' : '#ff984f'}
            transparent
            opacity={0.92}
            depthWrite={false}
          />
        </mesh>
      )}

      {/* Ship Hull & Facing Pivot */}
      <group ref={hullPivotRef}>
        {/* Animated Foam Wake Ribbon behind ship */}
        {!f.static && (
          <mesh ref={wakeRef} position={[-0.95, 0.05, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 2]}>
            <coneGeometry args={[0.52, 1.45, 3]} />
            <meshBasicMaterial
              color="#c8eef5"
              transparent
              opacity={0.18}
              depthWrite={false}
            />
          </mesh>
        )}

        {/* Facing Protractor Arrow */}
        {!isWreck && !f.static && (
          <mesh position={[0.98, 0.09, 0]} rotation={[-Math.PI / 2, 0, -Math.PI / 2]}>
            <coneGeometry args={[0.12, 0.28, 3]} />
            <meshBasicMaterial color={ringColor} transparent opacity={0.88} />
          </mesh>
        )}

        {/* 3D Vessel Geometry */}
        {asset ? (
          <Suspense fallback={null}>
            <ImportedShip url={asset} />
          </Suspense>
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
          position={[0, f.static ? 2.15 : 2.25, 0]}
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
