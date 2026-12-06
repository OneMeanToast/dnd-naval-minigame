import * as THREE from 'three';

let cachedGlowSprite: THREE.CanvasTexture | null = null;
let cachedKrynSail: THREE.CanvasTexture | null = null;
let cachedTransportSail: THREE.CanvasTexture | null = null;
let cachedHullWood: THREE.CanvasTexture | null = null;
let cachedAeorianMetal: THREE.CanvasTexture | null = null;
let cachedBasaltRock: THREE.CanvasTexture | null = null;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

/** Soft radial bokeh sprite so floating embers & arcane motes are luminous orbs, never hard squares. */
export function getGlowSpriteTexture(): THREE.CanvasTexture {
  if (cachedGlowSprite) return cachedGlowSprite;
  const [c, ctx] = makeCanvas(64, 64);
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.28, 'rgba(255,245,230,0.85)');
  grad.addColorStop(0.6, 'rgba(255,215,180,0.28)');
  grad.addColorStop(1, 'rgba(255,200,150,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  cachedGlowSprite = tex;
  return tex;
}

/** Kryn Dynasty royal-indigo sailcloth emblazoned with a glowing lunar-astrolabe crest (refs 10, 25). */
export function getKrynSailTexture(isTransport = false): THREE.CanvasTexture {
  if (!isTransport && cachedKrynSail) return cachedKrynSail;
  if (isTransport && cachedTransportSail) return cachedTransportSail;

  const [c, ctx] = makeCanvas(256, 256);

  // Rich weathered royal indigo-violet cloth base
  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  if (isTransport) {
    bg.addColorStop(0, '#5a3a82');
    bg.addColorStop(0.55, '#3b2560');
    bg.addColorStop(1, '#26183f');
  } else {
    bg.addColorStop(0, '#4a3374');
    bg.addColorStop(0.55, '#312052');
    bg.addColorStop(1, '#1e1435');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle woven canvas panel seams
  ctx.strokeStyle = 'rgba(18, 10, 30, 0.42)';
  ctx.lineWidth = 2;
  for (let x = 32; x < 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  for (let y = 42; y < 256; y += 42) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  // Tarnished gold embroidered border trim
  ctx.strokeStyle = isTransport ? '#f2cc78' : '#b89452';
  ctx.lineWidth = 5;
  ctx.strokeRect(10, 10, 236, 236);

  // Kryn Luxon / Lunar Astrolabe Crest in center
  ctx.save();
  ctx.translate(128, 124);
  ctx.strokeStyle = isTransport ? '#ffe399' : '#d3b2ff';
  ctx.fillStyle = isTransport ? 'rgba(255, 224, 130, 0.22)' : 'rgba(186, 136, 255, 0.18)';
  ctx.lineWidth = 3.5;

  // Outer celestial ring
  ctx.beginPath();
  ctx.arc(0, 0, 56, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Inner crescent + diamond beacon
  ctx.beginPath();
  ctx.arc(0, -4, 34, 0.25 * Math.PI, 1.75 * Math.PI);
  ctx.stroke();

  ctx.fillStyle = isTransport ? '#ffe9a8' : '#e6d0ff';
  ctx.beginPath();
  ctx.moveTo(0, -34);
  ctx.lineTo(14, 0);
  ctx.lineTo(0, 34);
  ctx.lineTo(-14, 0);
  ctx.closePath();
  ctx.fill();

  // Radiating compass needles
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 38, Math.sin(a) * 38);
    ctx.lineTo(Math.cos(a) * 68, Math.sin(a) * 68);
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  if (isTransport) cachedTransportSail = tex;
  else cachedKrynSail = tex;
  return tex;
}

/** Dark weathered ironwood ship planking texture with brass rivets. */
export function getHullWoodTexture(): THREE.CanvasTexture {
  if (cachedHullWood) return cachedHullWood;
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#242736';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 16) {
    ctx.fillStyle = y % 32 === 0 ? '#2b2e40' : '#1f2230';
    ctx.fillRect(0, y, 256, 14);
    ctx.fillStyle = '#12141e';
    ctx.fillRect(0, y + 14, 256, 2);
  }
  // Subtle gilded gunwale trim lines
  ctx.fillStyle = '#a88446';
  ctx.fillRect(0, 20, 256, 4);
  ctx.fillRect(0, 232, 256, 4);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedHullWood = tex;
  return tex;
}

/** Riveted obsidian-bronze Aeorian armor plating for Concordance warships. */
export function getAeorianMetalTexture(): THREE.CanvasTexture {
  if (cachedAeorianMetal) return cachedAeorianMetal;
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#2d2b34';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#9e7c44';
  ctx.lineWidth = 3;
  for (let x = 0; x < 256; x += 64) {
    for (let y = 0; y < 256; y += 64) {
      ctx.strokeRect(x + 3, y + 3, 58, 58);
      ctx.fillStyle = '#d4ad62';
      ctx.fillRect(x + 8, y + 8, 4, 4);
      ctx.fillRect(x + 52, y + 8, 4, 4);
      ctx.fillRect(x + 8, y + 52, 4, 4);
      ctx.fillRect(x + 52, y + 52, 4, 4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedAeorianMetal = tex;
  return tex;
}

/** Craggy Shattered Teeth volcanic basalt texture with mossy strata. */
export function getBasaltRockTexture(): THREE.CanvasTexture {
  if (cachedBasaltRock) return cachedBasaltRock;
  const [c, ctx] = makeCanvas(256, 256);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#2c4632'); // mossy upper cliff
  grad.addColorStop(0.28, '#2d3740');
  grad.addColorStop(0.7, '#222b33');
  grad.addColorStop(1, '#141c24'); // wet dark sea-level basalt
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Stratified jagged basalt ridges
  for (let i = 0; i < 240; i++) {
    const x = (i * 53) % 256;
    const y = (i * 97) % 256;
    const w = 10 + (i % 24);
    const h = 4 + (i % 12);
    ctx.fillStyle =
      y < 75 && i % 3 === 0
        ? 'rgba(54, 92, 58, 0.35)'
        : i % 2 === 0
          ? 'rgba(12, 16, 22, 0.35)'
          : 'rgba(92, 108, 118, 0.16)';
    ctx.fillRect(x, y, w, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedBasaltRock = tex;
  return tex;
}
