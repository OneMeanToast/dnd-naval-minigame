'use client';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  getLeafClusterTexture,
  getPalmFrondTexture,
  getPineBoughTexture,
  getTreeBarkTexture,
} from './pbrTextures';

export interface TreeInstanceData {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  leanX: number;
  leanZ: number;
  kind: 'palm' | 'canopy' | 'pine';
}

/** Curved slender tropical palm trunk geometry. */
function buildCurvedTrunkGeometry(
  height: number,
  baseR: number,
  topR: number,
  curveX: number
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(topR, baseR, height, 6, 8, false);
  geo.translate(0, height * 0.5, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = y / height;
    const bend = t * t * curveX;
    pos.setX(i, pos.getX(i) + bend);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Multi-frond curved 3D palm crown merged into a single BufferGeometry
 * so hundreds of swaying palms render in ONE single InstancedMesh draw call!
 */
function buildPalmCrownGeometry(): THREE.BufferGeometry {
  const frondCount = 7;
  const segX = 2;
  const segY = 5;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let f = 0; f < frondCount; f++) {
    const yaw = (f / frondCount) * Math.PI * 2 + (f % 2) * 0.18;
    const pitchBase = f % 2 === 0 ? 0.35 : 0.62;
    const len = f % 2 === 0 ? 0.92 : 0.78;
    const wid = 0.44;
    const baseVertex = positions.length / 3;

    for (let iy = 0; iy <= segY; iy++) {
      const v = iy / segY; // 0 = crown stem, 1 = drooping frond tip
      const reach = v * len;
      // Graceful arching tropical palm droop
      const archY = Math.sin(v * Math.PI * 0.78) * 0.28 - v * v * 0.34 + (1 - v) * 0.04;
      const tiltY = archY + reach * Math.sin(pitchBase) * 0.28;

      for (let ix = 0; ix <= segX; ix++) {
        const u = ix / segX;
        const side = (u - 0.5) * wid * (0.4 + Math.sin(v * Math.PI) * 0.75);
        // Slight V-fold along central spine
        const foldY = -Math.abs(u - 0.5) * 0.07;

        const lx = reach;
        const ly = tiltY + foldY;
        const lz = side;

        const cosY = Math.cos(yaw);
        const sinY = Math.sin(yaw);
        const rx = lx * cosY - lz * sinY;
        const rz = lx * sinY + lz * cosY;

        positions.push(rx, ly, rz);
        normals.push(0, 1, 0);
        uvs.push(u, 1 - v);
      }
    }

    const row = segX + 1;
    for (let iy = 0; iy < segY; iy++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = baseVertex + iy * row + ix;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Multi-card organic rainforest tree canopy built from 5 angled crossing foliage boughs
 * textured with alpha-cutout ragged jungle leaves (looks lush & real from every camera angle!).
 */
function buildCanopyBoughsGeometry(radius: number): THREE.BufferGeometry {
  const configs: { pos: [number, number, number]; rot: [number, number, number]; s: number }[] = [
    { pos: [0, 0.12, 0], rot: [0.15, 0.2, 0.1], s: radius * 1.15 },
    { pos: [0, 0.28, 0], rot: [-0.25, 1.35, 0.2], s: radius * 0.95 },
    { pos: [0.18, 0.06, 0.14], rot: [0.85, 0.5, 0.3], s: radius * 0.88 },
    { pos: [-0.16, 0.08, -0.14], rot: [-0.75, 2.2, -0.25], s: radius * 0.88 },
    { pos: [0.05, 0.15, -0.18], rot: [0.65, -0.9, 0.4], s: radius * 0.82 },
  ];

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();

  for (const cfg of configs) {
    const base = positions.length / 3;
    e.set(cfg.rot[0], cfg.rot[1], cfg.rot[2]);
    q.setFromEuler(e);

    const hs = cfg.s * 0.5;
    const corners: [number, number, number, number, number][] = [
      [-hs, 0, -hs, 0, 0],
      [hs, 0, -hs, 1, 0],
      [hs, 0, hs, 1, 1],
      [-hs, 0, hs, 0, 1],
    ];
    for (const [cx, cy, cz, u, tv] of corners) {
      v.set(cx, cy, cz).applyQuaternion(q);
      positions.push(v.x + cfg.pos[0], v.y + cfg.pos[1], v.z + cfg.pos[2]);
      uvs.push(u, tv);
    }
    indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Tiered coastal cliff pine bough geometry (3 stacked radiating needle tiers). */
function buildPineBoughsGeometry(): THREE.BufferGeometry {
  const tiers = [
    { y: 0.45, s: 0.92, rotY: 0.0 },
    { y: 0.72, s: 0.72, rotY: 0.95 },
    { y: 0.96, s: 0.5, rotY: 1.9 },
  ];
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (const tier of tiers) {
    for (const tilt of [-0.22, 0.22]) {
      const base = positions.length / 3;
      const hs = tier.s * 0.5;
      const cos = Math.cos(tier.rotY + tilt * 3);
      const sin = Math.sin(tier.rotY + tilt * 3);
      const corners: [number, number, number, number, number][] = [
        [-hs, -0.08, -hs, 0, 0],
        [hs, 0.04, -hs, 1, 0],
        [hs, -0.06, hs, 1, 1],
        [-hs, 0.06, hs, 0, 1],
      ];
      for (const [cx, cy, cz, u, tv] of corners) {
        const rx = cx * cos - cz * sin;
        const rz = cx * sin + cz * cos;
        positions.push(rx, tier.y + cy, rz);
        uvs.push(u, tv);
      }
      indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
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
 * High-performance InstancedMesh renderer for hundreds of real multi-part Shattered Teeth
 * tropical palms, lush rainforest canopy trees, and gnarled cliff pines across the archipelago.
 */
export function ArchipelagoFlora({
  trees,
  reduced,
}: {
  trees: TreeInstanceData[];
  reduced: boolean;
}) {
  const palmTrunksRef = useRef<THREE.InstancedMesh>(null);
  const palmCrownsRef = useRef<THREE.InstancedMesh>(null);
  const canopyTrunksRef = useRef<THREE.InstancedMesh>(null);
  const canopyCrownsRef = useRef<THREE.InstancedMesh>(null);
  const pineTrunksRef = useRef<THREE.InstancedMesh>(null);
  const pineCrownsRef = useRef<THREE.InstancedMesh>(null);
  const windGroupRef = useRef<THREE.Group>(null);

  const { palms, canopies, pines } = useMemo(() => {
    return {
      palms: trees.filter((t) => t.kind === 'palm'),
      canopies: trees.filter((t) => t.kind === 'canopy'),
      pines: trees.filter((t) => t.kind === 'pine'),
    };
  }, [trees]);

  const palmTrunkGeo = useMemo(() => buildCurvedTrunkGeometry(1.15, 0.065, 0.032, 0.24), []);
  const palmCrownGeo = useMemo(() => buildPalmCrownGeometry(), []);
  const canopyTrunkGeo = useMemo(() => buildCurvedTrunkGeometry(0.75, 0.09, 0.055, 0.08), []);
  const canopyCrownGeo = useMemo(() => buildCanopyBoughsGeometry(1.25), []);
  const pineTrunkGeo = useMemo(() => buildCurvedTrunkGeometry(1.05, 0.065, 0.025, 0.14), []);
  const pineCrownGeo = useMemo(() => buildPineBoughsGeometry(), []);

  const palmTex = useMemo(() => getPalmFrondTexture(), []);
  const leafTex = useMemo(() => getLeafClusterTexture(), []);
  const pineTex = useMemo(() => getPineBoughTexture(), []);
  const barkTex = useMemo(() => getTreeBarkTexture(), []);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    // Populate Palms
    if (palmTrunksRef.current && palmCrownsRef.current) {
      palms.forEach((tr, i) => {
        dummy.position.set(tr.x, tr.y - 0.08, tr.z);
        dummy.rotation.set(tr.leanX, tr.rotY, tr.leanZ);
        dummy.scale.setScalar(tr.scale);
        dummy.updateMatrix();
        palmTrunksRef.current!.setMatrixAt(i, dummy.matrix);

        // Place crown precisely at curved palm trunk tip (0.24, 1.12, 0) in local space
        const tipOffset = new THREE.Vector3(0.24, 1.1, 0)
          .multiplyScalar(tr.scale)
          .applyEuler(dummy.rotation);
        dummy.position.set(tr.x + tipOffset.x, tr.y - 0.08 + tipOffset.y, tr.z + tipOffset.z);
        dummy.updateMatrix();
        palmCrownsRef.current!.setMatrixAt(i, dummy.matrix);

        color.setHSL(0.28 + (i % 5) * 0.015, 0.42, 0.78 + (i % 4) * 0.06);
        palmCrownsRef.current!.setColorAt(i, color);
      });
      palmTrunksRef.current.instanceMatrix.needsUpdate = true;
      palmCrownsRef.current.instanceMatrix.needsUpdate = true;
      if (palmCrownsRef.current.instanceColor) palmCrownsRef.current.instanceColor.needsUpdate = true;
    }

    // Populate Rainforest Canopy Trees
    if (canopyTrunksRef.current && canopyCrownsRef.current) {
      canopies.forEach((tr, i) => {
        dummy.position.set(tr.x, tr.y - 0.1, tr.z);
        dummy.rotation.set(tr.leanX * 0.6, tr.rotY, tr.leanZ * 0.6);
        dummy.scale.setScalar(tr.scale);
        dummy.updateMatrix();
        canopyTrunksRef.current!.setMatrixAt(i, dummy.matrix);

        const tipOffset = new THREE.Vector3(0.06, 0.65, 0)
          .multiplyScalar(tr.scale)
          .applyEuler(dummy.rotation);
        dummy.position.set(tr.x + tipOffset.x, tr.y - 0.1 + tipOffset.y, tr.z + tipOffset.z);
        dummy.updateMatrix();
        canopyCrownsRef.current!.setMatrixAt(i, dummy.matrix);

        color.setHSL(0.32 + (i % 6) * 0.014, 0.4, 0.72 + (i % 4) * 0.07);
        canopyCrownsRef.current!.setColorAt(i, color);
      });
      canopyTrunksRef.current.instanceMatrix.needsUpdate = true;
      canopyCrownsRef.current.instanceMatrix.needsUpdate = true;
      if (canopyCrownsRef.current.instanceColor) {
        canopyCrownsRef.current.instanceColor.needsUpdate = true;
      }
    }

    // Populate Coastal Cliff Pines
    if (pineTrunksRef.current && pineCrownsRef.current) {
      pines.forEach((tr, i) => {
        dummy.position.set(tr.x, tr.y - 0.08, tr.z);
        dummy.rotation.set(tr.leanX, tr.rotY, tr.leanZ);
        dummy.scale.setScalar(tr.scale);
        dummy.updateMatrix();
        pineTrunksRef.current!.setMatrixAt(i, dummy.matrix);
        pineCrownsRef.current!.setMatrixAt(i, dummy.matrix);

        color.setHSL(0.38 + (i % 4) * 0.012, 0.32, 0.68 + (i % 3) * 0.06);
        pineCrownsRef.current!.setColorAt(i, color);
      });
      pineTrunksRef.current.instanceMatrix.needsUpdate = true;
      pineCrownsRef.current.instanceMatrix.needsUpdate = true;
      if (pineCrownsRef.current.instanceColor) pineCrownsRef.current.instanceColor.needsUpdate = true;
    }
  }, [palms, canopies, pines]);

  // Subtle sea-breeze rustle across tree crowns
  useFrame((state) => {
    if (reduced || !windGroupRef.current) return;
    windGroupRef.current.rotation.z = Math.sin(state.clock.elapsedTime * 1.15) * 0.004;
  });

  return (
    <group ref={windGroupRef}>
      {palms.length > 0 && (
        <>
          <instancedMesh
            ref={palmTrunksRef}
            args={[palmTrunkGeo, undefined, palms.length]}
            castShadow
          >
            <meshStandardMaterial map={barkTex} roughness={0.9} />
          </instancedMesh>
          <instancedMesh
            ref={palmCrownsRef}
            args={[palmCrownGeo, undefined, palms.length]}
            castShadow
          >
            <meshStandardMaterial
              map={palmTex}
              alphaTest={0.32}
              side={THREE.DoubleSide}
              roughness={0.78}
            />
          </instancedMesh>
        </>
      )}

      {canopies.length > 0 && (
        <>
          <instancedMesh
            ref={canopyTrunksRef}
            args={[canopyTrunkGeo, undefined, canopies.length]}
            castShadow
          >
            <meshStandardMaterial map={barkTex} color="#4d3d30" roughness={0.92} />
          </instancedMesh>
          <instancedMesh
            ref={canopyCrownsRef}
            args={[canopyCrownGeo, undefined, canopies.length]}
            castShadow
          >
            <meshStandardMaterial
              map={leafTex}
              alphaTest={0.3}
              side={THREE.DoubleSide}
              roughness={0.85}
            />
          </instancedMesh>
        </>
      )}

      {pines.length > 0 && (
        <>
          <instancedMesh
            ref={pineTrunksRef}
            args={[pineTrunkGeo, undefined, pines.length]}
            castShadow
          >
            <meshStandardMaterial map={barkTex} color="#3a3029" roughness={0.94} />
          </instancedMesh>
          <instancedMesh
            ref={pineCrownsRef}
            args={[pineCrownGeo, undefined, pines.length]}
            castShadow
          >
            <meshStandardMaterial
              map={pineTex}
              alphaTest={0.3}
              side={THREE.DoubleSide}
              roughness={0.86}
            />
          </instancedMesh>
        </>
      )}
    </group>
  );
}
