import * as THREE from 'three';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

const cache: {
  waterNormal?: THREE.CanvasTexture;
  foamMap?: THREE.CanvasTexture;
  cloudPuff?: THREE.CanvasTexture;
  glowSprite?: THREE.CanvasTexture;
  palmFrond?: THREE.CanvasTexture;
  leafCluster?: THREE.CanvasTexture;
  pineBough?: THREE.CanvasTexture;
  bark?: THREE.CanvasTexture;
  wood?: PBRTextureSet;
  aeorianMetal?: PBRTextureSet;
  basalt?: PBRTextureSet;
  mossyStone?: PBRTextureSet;
  jungleGround?: PBRTextureSet;
  krynSail?: PBRTextureSet;
  transportSail?: PBRTextureSet;
  concordanceHull?: PBRTextureSet;
  concordanceSail?: PBRTextureSet;
  concordanceCommandSail?: PBRTextureSet;
} = {};

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

/** Deterministic periodic 2D value noise in [0, 1) that tiles seamlessly over [period, period]. */
function periodicNoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const hash = (ix: number, iy: number) => {
    const px = ((ix % period) + period) % period;
    const py = ((iy % period) + period) % period;
    let h = (px * 374761393 + py * 668265263 + seed * 1442695041) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };

  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/** Convert a scalar heightfield [0..1] into a crisp tileable tangent-space Normal Map CanvasTexture. */
function heightToNormalTexture(
  heights: Float32Array,
  size: number,
  strength: number
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const d = img.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Sobel filter for smooth, crisp normal derivatives
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      d[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Seamless 512x512 multi-octave wave tangent-space Normal Map for crisp sparkling ocean waves.
 */
export function getWaterNormalMap(): THREE.CanvasTexture {
  if (cache.waterNormal) return cache.waterNormal;
  const size = 512;
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      // Layered directional swells + choppy cross-ripples (all integer periods -> seamless!)
      let h = 0;
      h += Math.sin((u * 4 + v * 2) * Math.PI * 2) * 0.22;
      h += Math.cos((u * 3 - v * 5) * Math.PI * 2) * 0.16;
      h += periodicNoise(u * 8, v * 8, 8, 11) * 0.34;
      h += periodicNoise(u * 16, v * 16, 16, 23) * 0.2;
      h += periodicNoise(u * 32, v * 32, 32, 41) * 0.11;
      h += periodicNoise(u * 64, v * 64, 64, 73) * 0.055;
      heights[y * size + x] = h;
    }
  }

  cache.waterNormal = heightToNormalTexture(heights, size, 2.8);
  return cache.waterNormal;
}

/** Seamless 256x256 lacy cellular/webbed seafoam texture. */
export function getSeafoamTexture(): THREE.CanvasTexture {
  if (cache.foamMap) return cache.foamMap;
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const d = img.data;

  // Periodic Voronoi edge distance for organic lacy foam webbing
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < 42; i++) {
    const px = periodicNoise(i * 1.37, 0.5, 97, 301);
    const py = periodicNoise(0.5, i * 2.13, 97, 509);
    pts.push({ x: px, y: py });
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      let d1 = 9;
      let d2 = 9;
      for (const p of pts) {
        let dx = Math.abs(u - p.x);
        let dy = Math.abs(v - p.y);
        if (dx > 0.5) dx = 1 - dx;
        if (dy > 0.5) dy = 1 - dy;
        const dist = Math.hypot(dx, dy);
        if (dist < d1) {
          d2 = d1;
          d1 = dist;
        } else if (dist < d2) {
          d2 = dist;
        }
      }
      const edge = 1 - Math.min(1, (d2 - d1) * 18);
      const n = periodicNoise(u * 16, v * 16, 16, 89);
      const val = Math.max(0, Math.min(1, edge * 0.78 + n * 0.42 - 0.16));
      const b = Math.round(val * 255);
      const idx = (y * size + x) * 4;
      d[idx] = b;
      d[idx + 1] = b;
      d[idx + 2] = b;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  cache.foamMap = tex;
  return tex;
}

/** Soft multi-lobe cloud / sea-fog billboard puff texture. */
export function getCloudPuffTexture(): THREE.CanvasTexture {
  if (cache.cloudPuff) return cache.cloudPuff;
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const lobes = [
    [128, 128, 92, 0.52],
    [92, 134, 68, 0.42],
    [164, 136, 70, 0.42],
    [122, 102, 64, 0.36],
    [146, 112, 58, 0.32],
  ];
  for (const [cx, cy, r, a] of lobes) {
    const grad = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
    grad.addColorStop(0, `rgba(218, 230, 245, ${a})`);
    grad.addColorStop(0.55, `rgba(175, 195, 222, ${a * 0.45})`);
    grad.addColorStop(1, 'rgba(130, 155, 190, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cache.cloudPuff = tex;
  return tex;
}

/** Soft glowing bokeh particle sprite for embers & arcane motes. */
export function getGlowSpriteTexture(): THREE.CanvasTexture {
  if (cache.glowSprite) return cache.glowSprite;
  const [c, ctx] = makeCanvas(64, 64);
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,246,232,0.88)');
  grad.addColorStop(0.6, 'rgba(255,220,185,0.28)');
  grad.addColorStop(1, 'rgba(255,200,150,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  cache.glowSprite = tex;
  return tex;
}

/** 512x512 Weathered Dark Ironwood Ship Planks (Albedo + Normal + Roughness). */
export function getIronwoodPBR(): PBRTextureSet {
  if (cache.wood) return cache.wood;
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const heights = new Float32Array(size * size);

  const plankH = 32;
  for (let y = 0; y < size; y++) {
    const plankIdx = Math.floor(y / plankH);
    const localY = y % plankH;
    const isSeam = localY < 2 || localY > plankH - 2;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const grain =
        periodicNoise(u * 6, v * 48, 48, 17 + plankIdx * 7) * 0.65 +
        periodicNoise(u * 24, v * 96, 96, 53) * 0.35;
      const jointX = (x + plankIdx * 173) % 256;
      const isButtJoint = jointX < 2;
      const hVal = isSeam || isButtJoint ? 0.1 : 0.45 + grain * 0.45;
      heights[y * size + x] = hVal;
    }
  }

  // Paint albedo & roughness
  for (let p = 0; p < size / plankH; p++) {
    const y0 = p * plankH;
    const shade = 34 + ((p * 19) % 16);
    aCtx.fillStyle = `rgb(${shade + 4}, ${shade + 2}, ${shade + 14})`;
    aCtx.fillRect(0, y0, size, plankH - 2);
    aCtx.fillStyle = '#0d0f17';
    aCtx.fillRect(0, y0 + plankH - 2, size, 2);

    // Subtle wood grain streaks
    for (let s = 0; s < 14; s++) {
      aCtx.fillStyle = s % 2 === 0 ? 'rgba(95,88,118,0.14)' : 'rgba(8,10,16,0.22)';
      aCtx.fillRect(0, y0 + ((s * 7) % (plankH - 3)), size, 2);
    }

    // Wet varnished wood roughness (mid-low roughness so sky reflections glint on wet hull)
    const rv = 95 + ((p * 23) % 45);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(0, y0, size, plankH - 2);
    rCtx.fillStyle = 'rgb(220,220,220)';
    rCtx.fillRect(0, y0 + plankH - 2, size, 2);
  }

  // Brass gunwale strips
  aCtx.fillStyle = '#c49b52';
  aCtx.fillRect(0, 12, size, 6);
  aCtx.fillRect(0, size - 18, size, 6);
  rCtx.fillStyle = 'rgb(48,48,48)';
  rCtx.fillRect(0, 12, size, 6);
  rCtx.fillRect(0, size - 18, size, 6);

  const map = new THREE.CanvasTexture(albedoC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(heights, size, 2.2);

  cache.wood = { map, normalMap, roughnessMap };
  return cache.wood;
}

/** 512x512 Riveted Aeorian Obsidian-Bronze Armor Plates (Albedo + Normal + Roughness). */
export function getAeorianMetalPBR(): PBRTextureSet {
  if (cache.aeorianMetal) return cache.aeorianMetal;
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const heights = new Float32Array(size * size);

  aCtx.fillStyle = '#2d2b38';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(76,76,76)';
  rCtx.fillRect(0, 0, size, size);

  const tile = 128;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const lx = x % tile;
      const ly = y % tile;
      const bevel = Math.min(lx, ly, tile - 1 - lx, tile - 1 - ly);
      let h = bevel < 5 ? bevel / 5 : 1.0;
      // Micro brushed metal grain
      h -= periodicNoise((x / size) * 32, (y / size) * 32, 32, 91) * 0.08;
      // Corner brass rivets
      const rCoords = [
        [14, 14],
        [tile - 14, 14],
        [14, tile - 14],
        [tile - 14, tile - 14],
      ];
      for (const [rx, ry] of rCoords) {
        const d = Math.hypot(lx - rx, ly - ry);
        if (d < 5.5) h += (1 - d / 5.5) * 0.65;
      }
      heights[y * size + x] = h;
    }
  }

  for (let gx = 0; gx < size; gx += tile) {
    for (let gy = 0; gy < size; gy += tile) {
      // Dark hammered obsidian plate center
      const grad = aCtx.createLinearGradient(gx, gy, gx + tile, gy + tile);
      grad.addColorStop(0, '#3a3748');
      grad.addColorStop(0.5, '#2b2936');
      grad.addColorStop(1, '#201f2b');
      aCtx.fillStyle = grad;
      aCtx.fillRect(gx + 5, gy + 5, tile - 10, tile - 10);

      // Gilded bronze inlay frame
      aCtx.strokeStyle = '#c9a056';
      aCtx.lineWidth = 4;
      aCtx.strokeRect(gx + 6, gy + 6, tile - 12, tile - 12);

      // Smooth reflective bronze trim in roughness map
      rCtx.strokeStyle = 'rgb(42,42,42)';
      rCtx.lineWidth = 5;
      rCtx.strokeRect(gx + 6, gy + 6, tile - 12, tile - 12);

      // Rivets
      aCtx.fillStyle = '#e5be73';
      [
        [14, 14],
        [tile - 14, 14],
        [14, tile - 14],
        [tile - 14, tile - 14],
      ].forEach(([rx, ry]) => {
        aCtx.beginPath();
        aCtx.arc(gx + rx, gy + ry, 4, 0, Math.PI * 2);
        aCtx.fill();
      });
    }
  }

  const map = new THREE.CanvasTexture(albedoC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(heights, size, 2.5);
  cache.aeorianMetal = { map, normalMap, roughnessMap };
  return cache.aeorianMetal;
}

/** 512x512 Woven Royal-Indigo Kryn Sailcloth with Glowing Emissive Lunar-Astrolabe Sigil. */
export function getKrynSailPBR(isTransport = false): PBRTextureSet {
  if (!isTransport && cache.krynSail) return cache.krynSail;
  if (isTransport && cache.transportSail) return cache.transportSail;

  const size = 512;
  const [albedoC, ctx] = makeCanvas(size, size);
  const [emissiveC, eCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const heights = new Float32Array(size * size);

  // Woven sailcloth relief & stitched panels
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const weave = ((x >> 1) + (y >> 1)) % 2 === 0 ? 0.56 : 0.44;
      const seamX = x % 64 < 3 ? -0.25 : 0;
      const seamY = y % 84 < 3 ? -0.2 : 0;
      const crease = periodicNoise((x / size) * 8, (y / size) * 8, 8, 67) * 0.25;
      heights[y * size + x] = weave + seamX + seamY + crease;
    }
  }

  const bg = ctx.createLinearGradient(0, 0, 0, size);
  if (isTransport) {
    bg.addColorStop(0, '#5a3886');
    bg.addColorStop(0.55, '#3b2461');
    bg.addColorStop(1, '#23143b');
  } else {
    bg.addColorStop(0, '#442d70');
    bg.addColorStop(0.55, '#2b1b4a');
    bg.addColorStop(1, '#18102b');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Stitched canvas panel lines
  ctx.strokeStyle = 'rgba(12, 6, 22, 0.48)';
  ctx.lineWidth = 3;
  for (let x = 64; x < size; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }
  for (let y = 84; y < size; y += 84) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  // Embroidered gold border
  ctx.strokeStyle = isTransport ? '#f6d280' : '#c69d54';
  ctx.lineWidth = 8;
  ctx.strokeRect(18, 18, size - 36, size - 36);

  // Emissive mask (black everywhere except the glowing Luxon/Lunar sigil!)
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  const drawSigil = (target: CanvasRenderingContext2D, stroke: string, fill: string) => {
    target.save();
    target.translate(size / 2, size / 2);
    target.strokeStyle = stroke;
    target.fillStyle = fill;
    target.lineWidth = 6;

    // Outer celestial armillary circle
    target.beginPath();
    target.arc(0, 0, 118, 0, Math.PI * 2);
    target.stroke();

    target.lineWidth = 3;
    target.beginPath();
    target.arc(0, 0, 96, 0, Math.PI * 2);
    target.stroke();

    // Inner crescent moon
    target.lineWidth = 6;
    target.beginPath();
    target.arc(0, -6, 66, 0.25 * Math.PI, 1.75 * Math.PI);
    target.stroke();

    // Central Luxon diamond beacon
    target.beginPath();
    target.moveTo(0, -68);
    target.lineTo(26, 0);
    target.lineTo(0, 68);
    target.lineTo(-26, 0);
    target.closePath();
    target.fill();

    // 8 compass rays
    target.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      target.beginPath();
      target.moveTo(Math.cos(a) * 76, Math.sin(a) * 76);
      target.lineTo(Math.cos(a) * 144, Math.sin(a) * 144);
      target.stroke();
    }
    target.restore();
  };

  drawSigil(ctx, isTransport ? '#ffe89c' : '#d8b8ff', isTransport ? '#fff2bd' : '#ead9ff');
  drawSigil(eCtx, isTransport ? '#ffcf66' : '#b270ff', isTransport ? '#ffe49c' : '#d6a8ff');

  // Cloth roughness
  rCtx.fillStyle = 'rgb(205,205,205)';
  rCtx.fillRect(0, 0, size, size);

  const map = new THREE.CanvasTexture(albedoC);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(emissiveC);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  const normalMap = heightToNormalTexture(heights, size, 1.6);

  const res = { map, normalMap, roughnessMap, emissiveMap };
  if (isTransport) cache.transportSail = res;
  else cache.krynSail = res;
  return res;
}

/** 512x512 Shattered Teeth Fractured Volcanic Basalt PBR Set (Albedo + Normal + Roughness). */
export function getBasaltPBR(): PBRTextureSet {
  if (cache.basalt) return cache.basalt;
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const heights = new Float32Array(size * size);

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const ad = aImg.data;
  const rd = rImg.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      // Ridged volcanic fracture noise
      const n1 = 1 - Math.abs(periodicNoise(u * 6, v * 6, 6, 101) * 2 - 1);
      const n2 = 1 - Math.abs(periodicNoise(u * 14, v * 14, 14, 211) * 2 - 1);
      const n3 = periodicNoise(u * 32, v * 32, 32, 307);
      const h = n1 * 0.52 + n2 * 0.32 + n3 * 0.16;
      heights[y * size + x] = h;

      const idx = (y * size + x) * 4;
      const base = 36 + h * 58;
      ad[idx] = Math.round(base * 0.92);
      ad[idx + 1] = Math.round(base * 1.0);
      ad[idx + 2] = Math.round(base * 1.08);
      ad[idx + 3] = 255;

      // Wet cracks are glossier, jagged ridges rougher
      const rough = Math.round(145 + h * 85);
      rd[idx] = rough;
      rd[idx + 1] = rough;
      rd[idx + 2] = rough;
      rd[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(albedoC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(heights, size, 3.8);
  cache.basalt = { map, normalMap, roughnessMap };
  return cache.basalt;
}

/** 512x512 Alpha-Cutout Tropical Palm Frond texture with curved leaflets & sunlit veins. */
export function getPalmFrondTexture(): THREE.CanvasTexture {
  if (cache.palmFrond) return cache.palmFrond;
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  // Central rachis stem running bottom -> top
  ctx.strokeStyle = '#536e30';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.96);
  ctx.quadraticCurveTo(size * 0.51, size * 0.45, size * 0.5, size * 0.05);
  ctx.stroke();

  // 22 pairs of sweeping tropical palm leaflets
  for (let i = 0; i < 22; i++) {
    const t = i / 21;
    const y = size * (0.9 - t * 0.82);
    const span = Math.sin(Math.pow(t, 0.72) * Math.PI) * (size * 0.44) + 18;
    const droop = 18 + t * 22;

    for (const side of [-1, 1]) {
      const tipX = size * 0.5 + side * span;
      const tipY = y - droop;
      const grad = ctx.createLinearGradient(size * 0.5, y, tipX, tipY);
      grad.addColorStop(0, '#1e4222');
      grad.addColorStop(0.55, i % 3 === 0 ? '#2f6532' : '#26582a');
      grad.addColorStop(1, '#4c863d');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(size * 0.5, y + 5);
      ctx.quadraticCurveTo(
        size * 0.5 + side * span * 0.55,
        y - droop * 0.8 - 10,
        tipX,
        tipY
      );
      ctx.quadraticCurveTo(
        size * 0.5 + side * span * 0.48,
        y - droop * 0.25 + 10,
        size * 0.5,
        y - 5
      );
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cache.palmFrond = tex;
  return tex;
}

/** 512x512 Alpha-Cutout Rainforest Canopy Foliage Cluster with ragged organic leaf silhouettes. */
export function getLeafClusterTexture(): THREE.CanvasTexture {
  if (cache.leafCluster) return cache.leafCluster;
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  const leafCount = 95;
  for (let i = 0; i < leafCount; i++) {
    const angle = (i * 2.39996) % (Math.PI * 2);
    const radius = Math.sqrt(i / leafCount) * (size * 0.41);
    const lx = size * 0.5 + Math.cos(angle) * radius;
    const ly = size * 0.5 + Math.sin(angle) * radius;
    const lw = 28 + (i % 7) * 6;
    const lh = 13 + (i % 5) * 3;
    const rot = angle + ((i % 5) - 2) * 0.35;

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    const palette = ['#173822', '#1f4b2b', '#285e33', '#34713a', '#448240'];
    const shadeIdx = Math.min(
      palette.length - 1,
      Math.floor(((size * 0.5 - ly) / size + 0.5) * 3.2 + (i % 3))
    );
    ctx.fillStyle = palette[Math.max(0, shadeIdx)];
    ctx.beginPath();
    ctx.ellipse(0, 0, lw, lh, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle sunlit midrib leaf vein
    ctx.strokeStyle = 'rgba(130, 195, 108, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-lw * 0.7, 0);
    ctx.lineTo(lw * 0.7, 0);
    ctx.stroke();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cache.leafCluster = tex;
  return tex;
}

/** 256x256 Alpha-Cutout Wind-Swept Coastal Cliff Pine Bough texture. */
export function getPineBoughTexture(): THREE.CanvasTexture {
  if (cache.pineBough) return cache.pineBough;
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const len = 58 + (i % 5) * 14;
    ctx.strokeStyle = i % 3 === 0 ? '#1b3e2b' : i % 3 === 1 ? '#254e34' : '#316140';
    ctx.lineWidth = 4 + (i % 3);
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(128 + Math.cos(a) * len, 128 + Math.sin(a) * len);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cache.pineBough = tex;
  return tex;
}

/** 256x256 Gnarled Tropical Bark texture. */
export function getTreeBarkTexture(): THREE.CanvasTexture {
  if (cache.bark) return cache.bark;
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#3d3026';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 12) {
    ctx.fillStyle = y % 24 === 0 ? '#4d3d30' : '#2f241c';
    ctx.fillRect(0, y, size, 9);
    ctx.fillStyle = '#201812';
    ctx.fillRect(0, y + 9, size, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.bark = tex;
  return tex;
}

/** 512x512 Weathered Ancient Aeorian Mossy Stone Masonry (Albedo + Normal + Roughness). */
export function getMossyStonePBR(): PBRTextureSet {
  if (cache.mossyStone) return cache.mossyStone;
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const heights = new Float32Array(size * size);

  const rowH = 64;
  const colW = 128;

  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / rowH);
    const ly = y % rowH;
    for (let x = 0; x < size; x++) {
      const shiftedX = (x + (row % 2) * (colW / 2)) % size;
      const lx = shiftedX % colW;
      const mortar = lx < 4 || ly < 4 || lx > colW - 4 || ly > rowH - 4;
      const grain = periodicNoise((x / size) * 24, (y / size) * 24, 24, 313);
      heights[y * size + x] = mortar ? 0.12 : 0.6 + grain * 0.35;
    }
  }

  aCtx.fillStyle = '#272c2b';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(215,215,215)';
  rCtx.fillRect(0, 0, size, size);

  for (let r = 0; r < size / rowH; r++) {
    for (let col = 0; col < size / colW + 1; col++) {
      const bx = col * colW - (r % 2) * (colW / 2);
      const by = r * rowH;
      const v = 78 + ((r * 17 + col * 29) % 24);
      aCtx.fillStyle = `rgb(${v},${v + 2},${v - 2})`;
      aCtx.fillRect(bx + 4, by + 4, colW - 8, rowH - 8);
      // Creeping moss along top edges of ancient blocks
      if ((r + col) % 2 === 0) {
        aCtx.fillStyle = 'rgba(42, 86, 48, 0.58)';
        aCtx.fillRect(bx + 4, by + 4, colW - 8, 12 + ((r * 7) % 10));
      }
      // Subtle weathered gold Aeorian trim carving on alternating courses
      if (r % 4 === 1) {
        aCtx.fillStyle = 'rgba(196, 158, 90, 0.45)';
        aCtx.fillRect(bx + 10, by + rowH / 2 - 2, colW - 20, 4);
      }
    }
  }

  const map = new THREE.CanvasTexture(albedoC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(heights, size, 3.0);
  cache.mossyStone = { map, normalMap, roughnessMap };
  return cache.mossyStone;
}

/** 512x512 Shattered Teeth Tropical Jungle Floor & Moss PBR Set. */
export function getJungleGroundPBR(): PBRTextureSet {
  if (cache.jungleGround) return cache.jungleGround;
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const heights = new Float32Array(size * size);
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const n1 = periodicNoise(u * 8, v * 8, 8, 401);
      const n2 = periodicNoise(u * 24, v * 24, 24, 521);
      const n3 = periodicNoise(u * 64, v * 64, 64, 619);
      const h = n1 * 0.45 + n2 * 0.35 + n3 * 0.2;
      heights[y * size + x] = h;
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.round(28 + h * 46);
      aImg.data[idx + 1] = Math.round(58 + h * 76);
      aImg.data[idx + 2] = Math.round(32 + h * 34);
      aImg.data[idx + 3] = 255;

      const rv = Math.round(200 + n3 * 45);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(albedoC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(heights, size, 2.4);
  cache.jungleGround = { map, normalMap, roughnessMap };
  return cache.jungleGround;
}

/**
 * 512x512 Concordance Solar Galleon Hull PBR Set:
 * sleek warm honey-gold & polished ivory strakes with gilded scrollwork filigree.
 */
export function getConcordanceHullPBR(): PBRTextureSet {
  if (cache.concordanceHull) return cache.concordanceHull;
  const size = 512;
  const [albedoC, ctx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const heights = new Float32Array(size * size);

  // Warm honey-gold -> cream-ivory hull vertical gradient
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#f3e5c2');
  grad.addColorStop(0.32, '#e8cf97');
  grad.addColorStop(0.68, '#d4a656');
  grad.addColorStop(1, '#a9772c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Fine horizontal honeywood planking seams & subtle wood grain
  for (let y = 0; y < size; y++) {
    const plankEdge = y % 42 === 0 || y % 42 === 1;
    const grain = Math.sin(y * 0.65) * 0.04;
    for (let x = 0; x < size; x++) {
      const n = periodicNoise((x / size) * 14, (y / size) * 4, 14, 701);
      heights[y * size + x] = plankEdge ? 0.12 : 0.62 + n * 0.22 + grain;
    }
    if (plankEdge) {
      ctx.fillStyle = 'rgba(116, 76, 24, 0.42)';
      ctx.fillRect(0, y, size, 2);
    }
  }

  // Ornate gilded scrollwork frieze along the upper-mid gunwale strake
  const drawScrollBand = (yCenter: number, amp: number) => {
    ctx.save();
    ctx.strokeStyle = '#ffe596';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, yCenter - amp - 6);
    ctx.lineTo(size, yCenter - amp - 6);
    ctx.moveTo(0, yCenter + amp + 6);
    ctx.lineTo(size, yCenter + amp + 6);
    ctx.stroke();

    // Flowing gilded S-scroll volutes & solar rosettes
    ctx.strokeStyle = '#f8d068';
    ctx.lineWidth = 3.2;
    for (let cx = 32; cx < size; cx += 64) {
      ctx.beginPath();
      ctx.moveTo(cx - 28, yCenter + amp * 0.65);
      ctx.bezierCurveTo(
        cx - 16,
        yCenter - amp * 1.1,
        cx + 16,
        yCenter + amp * 1.1,
        cx + 28,
        yCenter - amp * 0.65
      );
      ctx.stroke();

      // Curl volute tips
      ctx.beginPath();
      ctx.arc(cx - 22, yCenter + amp * 0.35, 6, 0, Math.PI * 1.65);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + 22, yCenter - amp * 0.35, 6, Math.PI, Math.PI * 2.65);
      ctx.stroke();

      // Central small gold sun rosette
      ctx.fillStyle = '#ffe9a8';
      ctx.beginPath();
      ctx.arc(cx, yCenter, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Emboss scrollwork slightly in heightmap
    for (let y = Math.max(0, Math.floor(yCenter - amp - 8)); y < Math.min(size, Math.ceil(yCenter + amp + 8)); y++) {
      for (let x = 0; x < size; x++) {
        heights[y * size + x] = Math.min(1, heights[y * size + x] + 0.16);
      }
    }
  };

  drawScrollBand(126, 18);
  drawScrollBand(332, 14);

  // Satin varnished wood roughness (glossy gilded trim, warm satin hull)
  rCtx.fillStyle = 'rgb(112,112,112)';
  rCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(52,52,52)';
  rCtx.fillRect(0, 102, size, 48);
  rCtx.fillRect(0, 312, size, 40);

  const map = new THREE.CanvasTexture(albedoC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(heights, size, 2.6);
  cache.concordanceHull = { map, normalMap, roughnessMap };
  return cache.concordanceHull;
}

/**
 * 512x512 Concordance Wing-Like Ribbed Sail PBR Set:
 * warm cream-ivory canvas with radiating gilded batten ribs and a bold wavy amber-gold sunburst emblem.
 */
export function getConcordanceSunSailPBR(isCommand = false): PBRTextureSet {
  if (isCommand && cache.concordanceCommandSail) return cache.concordanceCommandSail;
  if (!isCommand && cache.concordanceSail) return cache.concordanceSail;

  const size = 512;
  const [albedoC, ctx] = makeCanvas(size, size);
  const [emissiveC, eCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const heights = new Float32Array(size * size);

  // Warm ivory-parchment woven silk-canvas base
  const baseGrad = ctx.createLinearGradient(0, 0, size, size);
  baseGrad.addColorStop(0, '#fbf3df');
  baseGrad.addColorStop(0.52, '#f2e0ba');
  baseGrad.addColorStop(1, '#e1c182');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  // Woven cloth texture + radiating batten height ribs
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const weave =
        Math.sin(x * 0.55) * 0.04 +
        Math.sin(y * 0.55) * 0.04 +
        periodicNoise((x / size) * 20, (y / size) * 20, 20, 811) * 0.08;
      heights[y * size + x] = 0.45 + weave;
    }
  }

  // Radiating wing-like sail battens fanning from inner mast corner (left) across the wing
  ctx.save();
  for (let i = 1; i <= 5; i++) {
    const t = i / 6;
    const y0 = size * (0.28 + t * 0.44);
    const y1 = size * (0.06 + t * 0.88);
    ctx.strokeStyle = 'rgba(160, 108, 34, 0.52)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    ctx.quadraticCurveTo(size * 0.48, (y0 + y1) * 0.5 - 12, size, y1);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(246, 212, 128, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, y0 - 2);
    ctx.quadraticCurveTo(size * 0.48, (y0 + y1) * 0.5 - 14, size, y1 - 2);
    ctx.stroke();
  }
  ctx.restore();

  // Gilded border trim framing the wing sail
  ctx.strokeStyle = '#c88b26';
  ctx.lineWidth = 14;
  ctx.strokeRect(10, 10, size - 20, size - 20);
  ctx.strokeStyle = '#fae096';
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, size - 40, size - 40);

  // Emissive mask (dark everywhere except a soft warm gleam on the sunburst emblem)
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Bold Wavy Amber-Gold Sunburst Emblem centered prominently on the wing sail
  const drawSunburst = (
    target: CanvasRenderingContext2D,
    coreColor: string,
    midColor: string,
    rayColor: string,
    outlineColor: string
  ) => {
    target.save();
    target.translate(size * 0.48, size * 0.5);

    const numRays = 16;
    const innerR = 62;
    const outerLong = isCommand ? 186 : 168;
    const outerShort = isCommand ? 142 : 128;

    // Alternating sinuous flame-wavy golden rays & sharp tapered sun spikes
    for (let i = 0; i < numRays; i++) {
      const angle = (i / numRays) * Math.PI * 2;
      const isWavy = i % 2 === 0;
      const rEnd = isWavy ? outerLong : outerShort;
      const halfSpan = isWavy ? 0.145 : 0.1;

      target.save();
      target.rotate(angle);
      target.beginPath();
      target.moveTo(innerR * 0.85, -Math.sin(halfSpan) * innerR);
      if (isWavy) {
        // Sinuous S-wave solar flame ray
        target.bezierCurveTo(
          innerR + (rEnd - innerR) * 0.36,
          -22,
          innerR + (rEnd - innerR) * 0.66,
          18,
          rEnd,
          0
        );
        target.bezierCurveTo(
          innerR + (rEnd - innerR) * 0.66,
          -6,
          innerR + (rEnd - innerR) * 0.36,
          24,
          innerR * 0.85,
          Math.sin(halfSpan) * innerR
        );
      } else {
        target.lineTo(rEnd, 0);
        target.lineTo(innerR * 0.85, Math.sin(halfSpan) * innerR);
      }
      target.closePath();
      target.fillStyle = isWavy ? rayColor : midColor;
      target.fill();
      target.strokeStyle = outlineColor;
      target.lineWidth = 2.5;
      target.stroke();
      target.restore();
    }

    // Outer gilded solar halo ring
    target.beginPath();
    target.arc(0, 0, innerR + 6, 0, Math.PI * 2);
    target.fillStyle = outlineColor;
    target.fill();

    // Luminous amber-gold sun disc
    const discGrad = target.createRadialGradient(-8, -8, 6, 0, 0, innerR);
    discGrad.addColorStop(0, coreColor);
    discGrad.addColorStop(0.55, rayColor);
    discGrad.addColorStop(1, midColor);
    target.beginPath();
    target.arc(0, 0, innerR - 2, 0, Math.PI * 2);
    target.fillStyle = discGrad;
    target.fill();

    // Inner decorative concentric sun ring
    target.beginPath();
    target.arc(0, 0, innerR * 0.62, 0, Math.PI * 2);
    target.strokeStyle = coreColor;
    target.lineWidth = 4;
    target.stroke();

    target.restore();
  };

  drawSunburst(ctx, '#fff3b8', '#c66810', '#f4a522', '#8f4708');
  drawSunburst(eCtx, '#ffe28a', '#7c3c05', '#c47412', '#4a2003');

  // Cloth roughness
  rCtx.fillStyle = 'rgb(198,198,198)';
  rCtx.fillRect(0, 0, size, size);

  const map = new THREE.CanvasTexture(albedoC);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(emissiveC);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  const normalMap = heightToNormalTexture(heights, size, 1.8);

  const res: PBRTextureSet = { map, normalMap, roughnessMap, emissiveMap };
  if (isCommand) cache.concordanceCommandSail = res;
  else cache.concordanceSail = res;
  return res;
}


