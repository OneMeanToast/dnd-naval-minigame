'use client';
import { useEffect, useMemo, useRef } from 'react';
import { ThreeEvent, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { key, toOffset } from '@/game/hex';
import { GameState, Hex, Terrain } from '@/game/types';
import { boardSize, FAR_VIEW, HEX, hexAt, noise, Paint, PAINT_COLORS, place } from './layout';

const TERRAIN_ID: Record<Terrain, number> = {
  open_sea: 0,
  rough_sea: 1,
  reef: 2,
  volcanic_island: 3,
  narrow_channel: 4,
  arcane_storm: 5,
  coastal_battery: 3,
  astrolabe_perimeter: 6,
};
const MARGIN = 14;

/** One texel per hex: terrain, paint style, charted flag. The shader looks hexes up directly. */
function useBoardTexture(s: GameState, paint: Map<string, Paint>, showAll: boolean) {
  const texture = useMemo(() => {
    const t = new THREE.DataTexture(
      new Uint8Array(s.width * s.height * 4),
      s.width,
      s.height,
      THREE.RGBAFormat,
    );
    t.magFilter = t.minFilter = THREE.NearestFilter;
    return t;
  }, [s.width, s.height]);
  useEffect(() => {
    const data = texture.image.data as Uint8Array;
    for (const tile of s.terrain) {
      const { col, row } = toOffset(tile.hex);
      const i = (row * s.width + col) * 4;
      data[i] = TERRAIN_ID[tile.terrain];
      data[i + 1] = paint.get(key(tile.hex)) ?? 0;
      data[i + 2] = tile.charted || showAll ? 255 : 0;
      data[i + 3] = 255;
    }
    texture.needsUpdate = true;
  }, [s.terrain, s.width, paint, showAll, texture]);
  return texture;
}

/** Soft distance-to-land field, used for shallows, foam and wave damping near the coast. */
function useShoreTexture(s: GameState) {
  const landKey = useMemo(
    () => s.terrain.map((t) => (TERRAIN_ID[t.terrain] === 3 ? 1 : 0)).join(''),
    [s.terrain],
  );
  return useMemo(() => {
    const { maxX, maxZ } = boardSize(s.width, s.height);
    const w = s.width > 60 ? 1024 : 512;
    const h = Math.round((w * (maxZ + MARGIN * 2)) / (maxX + MARGIN * 2));
    const cell = (maxX + MARGIN * 2) / w;
    const reach = 5.2;
    const near = new Float32Array(w * h).fill(reach);
    for (const tile of s.terrain) {
      if (TERRAIN_ID[tile.terrain] !== 3) continue;
      const p = place(tile.hex);
      const cx = (p.x + MARGIN) / cell;
      const cz = (p.z + MARGIN) / cell;
      const n = Math.ceil((reach + 2) / cell);
      for (let z = Math.max(0, Math.floor(cz - n)); z < Math.min(h, cz + n); z++)
        for (let x = Math.max(0, Math.floor(cx - n)); x < Math.min(w, cx + n); x++) {
          const wx = (x - cx) * cell;
          const wz = (z - cz) * cell;
          const wobble = (noise(x * 0.16, z * 0.16) - 0.5) * 0.9;
          const d = Math.max(0, Math.hypot(wx, wz) - 1.55 + wobble);
          if (d < near[z * w + x]) near[z * w + x] = d;
        }
    }
    const data = new Uint8Array(w * h * 4);
    near.forEach((d, i) => (data[i * 4] = 255 * (1 - d / reach)));
    const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
    // Only a moving coastline changes this field.
  }, [landKey, s.width, s.height]);
}

const COMMON = /* glsl */ `
  uniform float uTime, uCell;
  uniform vec2 uWind;
  uniform vec2 uBoard;
  uniform sampler2D uShore;
  varying vec3 vSea;
  float hash21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y); }
  float shoreAt(vec2 p){ vec2 uv=(p+${MARGIN.toFixed(1)})/(uBoard+${(MARGIN * 2).toFixed(1)});
    return (uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.)?0.:texture2D(uShore,uv).r; }
`;
const VERTEX = /* glsl */ `
  vec3 transformed = position;
  // Nudge vertices off the lattice so facets read as water rather than as a tiled sheet
  vec2 lattice = (modelMatrix * vec4(position,1.)).xz;
  vec2 cellId = floor(lattice/uCell + .5);
  vec2 nudge = (vec2(hash21(cellId),hash21(cellId+37.7))-.5)*.55;
  transformed.xz += nudge;
  vec2 wp = lattice + nudge*uCell;
  float calm = 1. - smoothstep(.25,.95,shoreAt(wp)) * .8;
  float along = dot(wp,uWind), across = dot(wp,vec2(-uWind.y,uWind.x));
  float swell = sin(along*.33 - uTime*.85 + sin(across*.16)*1.3) * .16
              + sin(along*.71 + across*.35 - uTime*1.3) * .08
              + (vnoise(wp*.62 + uWind*-uTime*.35) - .5) * .42;
  transformed.y += swell * calm / max(1., uCell*.5) - .12;
  vSea = vec3(wp.x, swell, wp.y);
`;
const FRAGMENT_HEAD = /* glsl */ `
  uniform sampler2D uTiles;
  uniform vec2 uDim, uHover, uSelected, uSun;
  uniform vec3 uPaint[${PAINT_COLORS.length}];
  uniform float uGrid, uGold, uFar;
  vec2 hexRound(vec2 h){ float y=-h.x-h.y; vec3 c=vec3(h.x,y,h.y), r=floor(c+.5), d=abs(r-c);
    if(d.x>d.y&&d.x>d.z) r.x=-r.y-r.z; else if(d.z>d.y) r.z=-r.x-r.y; return r.xz; }
  vec4 tileAt(vec2 h){ float row=h.y, col=h.x+(row-mod(row,2.))*.5;
    if(row<0.||col<0.||row>=uDim.y||col>=uDim.x) return vec4(-1.);
    vec4 t=texture2D(uTiles,(vec2(col,row)+.5)/uDim); return vec4(floor(t.rg*255.+.5),t.b,1.); }
`;
const FRAGMENT = /* glsl */ `
  vec2 wp = vSea.xz;
  vec2 hp = wp/${HEX.toFixed(1)};
  vec2 h = hexRound(vec2(hp.x*.57735027-hp.y/3., hp.y*2./3.));
  vec2 local = hp - vec2(1.7320508*(h.x+h.y*.5), 1.5*h.y);
  float ang = floor(atan(local.y,local.x)/1.04719755+.5);
  vec2 edgeDir = vec2(cos(ang*1.04719755), sin(ang*1.04719755));
  float edge = .8660254 - dot(local,edgeDir);
  float k = mod(ang+6.,6.);
  vec2 nb = k<.5?vec2(1,0):k<1.5?vec2(0,1):k<2.5?vec2(-1,1):k<3.5?vec2(-1,0):k<4.5?vec2(0,-1):vec2(1,-1);
  vec4 tile = tileAt(h), other = tileAt(h+nb);
  float px = fwidth(edge);
  float shore = shoreAt(wp);

  float drift = vnoise(wp*.045+uTime*.02);
  vec3 deep = mix(vec3(.008,.042,.082), vec3(.012,.078,.120), drift);
  vec3 col = mix(deep, vec3(.02,.17,.21), smoothstep(-.25,.35,vSea.y));
  col = mix(col, vec3(.03,.34,.36), smoothstep(.18,.7,shore));
  col = mix(col, vec3(.20,.60,.54), smoothstep(.62,1.,shore)*.75);

  // Surf: two lace bands rolling in toward the coast
  float lace = vnoise(wp*1.7+uTime*.12);
  float roll = fract(shore*3.2 + uTime*.11 + lace*.35);
  float foam = smoothstep(.80,.97,roll)*smoothstep(.45,.8,shore)*step(.38,lace);
  foam = max(foam, smoothstep(.93,.985,shore+lace*.05));
  float caps = smoothstep(.31,.44,vSea.y+(lace-.5)*.18);
  vec3 glow = vec3(0.);

  if(tile.a>0.){
    float t = tile.r;
    if(t==1.){ vec2 rp=vec2(dot(wp,uWind)-uTime*1.1,dot(wp,vec2(-uWind.y,uWind.x))); float crest=1.-abs(sin(rp.x*2.1+vnoise(wp*.9)*5.)); caps=max(caps,smoothstep(.66,.97,crest)*smoothstep(.30,.62,vnoise(wp*1.3+uTime*.2))*1.5); col*=.7; }
    if(t==2.){ float r=vnoise(wp*1.9); col=mix(col,vec3(.10,.42,.38),.55); foam=max(foam,smoothstep(.62,.74,r+.06*sin(uTime*1.3+r*20.))); }
    if(t==4.){ col=mix(col,vec3(.07,.42,.44),.5); }
    if(t==5.){ float a=atan(local.y,local.x), r=length(local);
      float arm=.5+.5*sin(a*3.+log(r+.12)*5.+uTime*1.6);
      col=mix(col,vec3(.07,.03,.16),.8); glow+=vec3(.42,.16,.95)*arm*smoothstep(1.,.1,r)*.55; }
    if(t==6.){ float pulse=.5+.5*sin(uTime*1.4-wp.x*.6); float rim=smoothstep(.16,.0,edge);
      col=mix(col,vec3(.42,.24,.03),.6); glow+=vec3(1.,.70,.22)*(rim*(.45+.4*uGold)+.06+.09*pulse*uGold); }
  }
  col = mix(col, vec3(.80,.93,.92), clamp(max(foam*.85,caps*.42),0.,1.));

  // Chart grid: a dark groove with a light lip, so hexes stay readable on any water
  if(tile.a>0. && tile.r!=3.){
    float line = 1.-smoothstep(.0,.022+px,edge);
    float lip = (1.-smoothstep(.02,.055+px*2.,edge))*(1.-line);
    col = mix(col, vec3(.0,.03,.06), line*.55*uGrid);
    col += vec3(.30,.55,.60)*lip*.20*uGrid;
  }
  float p = tile.a>0.?tile.g:0.;
  if(p>.5){
    vec3 c = uPaint[int(p)];
    float rim = other.g==tile.g && other.a>0. ? 0. : 1.-smoothstep(.05,.075+px,edge);
    float inner = smoothstep(.30,.0,edge);
    float body = p==6. ? .10+.10*step(.5,fract((wp.x+wp.y)*.55)) : .13+.16*inner;
    col = mix(col, c*.8, body*.9);
    glow += c*(body*.28 + rim*.85);
  }
  if(tile.a>0.){
    if(all(equal(h,uHover)) && tile.r!=3.) glow += vec3(1.,.97,.88)*(.10+.95*(1.-smoothstep(.06,.09+px,edge)));
    if(all(equal(h,uSelected))) glow += vec3(.78,.68,1.)*(1.-smoothstep(.04,.13,abs(edge-.09)))*(.75+.25*sin(uTime*3.));
  }
  float veil = tile.a>0. ? 1.-tile.b : 0.;
  // From high up the cloud banks give way to a painted overcast with soft, drifting edges
  vec3 bank = mix(vec3(.11,.11,.22), vec3(.27,.26,.46), smoothstep(.2,.8,vnoise(mat2(.8,.6,-.6,.8)*wp*.022+uTime*.01)*.6+vnoise(mat2(.5,-.866,.866,.5)*wp*.06-uTime*.015)*.3+vnoise(mat2(.94,.34,-.34,.94)*wp*.15)*.1));
  col = mix(col, mix(vec3(.10,.12,.21),bank,uFar), veil*mix(.55,.96,uFar));
  glow *= 1.-veil*uFar*.6;
  diffuseColor.rgb = col;
`;

export function Sea({
  s,
  paint,
  hover,
  selected,
  corridorOpen,
  showAll,
  grid,
  still,
  onHover,
  onPick,
}: {
  s: GameState;
  paint: Map<string, Paint>;
  hover: Hex | null;
  selected: Hex | null;
  corridorOpen: boolean;
  showAll: boolean;
  grid: number;
  still: boolean;
  onHover: (h: Hex | null) => void;
  onPick: (h: Hex) => void;
}) {
  const tiles = useBoardTexture(s, paint, showAll);
  const shore = useShoreTexture(s);
  const { maxX, maxZ } = boardSize(s.width, s.height);
  const uniforms = useRef({
    uTime: { value: 0 },
    uCell: { value: 1.5 },
    uFar: { value: 0 },
    uWind: { value: new THREE.Vector2(1, 0) },
    uBoard: { value: new THREE.Vector2() },
    uDim: { value: new THREE.Vector2() },
    uShore: { value: null as THREE.Texture | null },
    uTiles: { value: null as THREE.Texture | null },
    uHover: { value: new THREE.Vector2(-999, -999) },
    uSelected: { value: new THREE.Vector2(-999, -999) },
    uSun: { value: new THREE.Vector2() },
    uGrid: { value: 1 },
    uGold: { value: 0 },
    uPaint: { value: PAINT_COLORS.map((c) => new THREE.Color(c)) },
  });
  const u = uniforms.current;
  u.uBoard.value.set(maxX, maxZ);
  u.uDim.value.set(s.width, s.height);
  u.uShore.value = shore;
  u.uTiles.value = tiles;
  u.uHover.value.set(hover?.q ?? -999, hover?.r ?? -999);
  u.uSelected.value.set(selected?.q ?? -999, selected?.r ?? -999);
  u.uGold.value = corridorOpen ? 1 : 0.25;

  const material = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.58, metalness: 0 });
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms.current);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${COMMON}`)
        .replace('#include <begin_vertex>', VERTEX);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${COMMON}\n${FRAGMENT_HEAD}`)
        .replace('#include <color_fragment>', FRAGMENT)
        .replace(
          '#include <emissivemap_fragment>',
          /* glsl */ `
          vec3 seaView = normalize(vViewPosition);
          float fres = pow(1.-clamp(dot(normal,seaView),0.,1.),3.);
          totalEmissiveRadiance += glow + mix(vec3(.05,.06,.12),vec3(.62,.44,.46),fres)*fres*.75*(1.-veil*mix(.6,1.,uFar));`,
        );
    };
    return m;
  }, []);

  const direction = (s.wind * Math.PI) / 3;
  const mesh = useRef<THREE.Mesh>(null);
  // One sheet of water rides along under the camera, its facets growing as the view pulls back, so
  // a wide chart costs no more to draw than a small one
  useFrame(({ camera }, dt) => {
    const dir = camera.getWorldDirection(gaze);
    const reach = Math.min(
      dir.y < -0.02 ? -camera.position.y / dir.y : 1e9,
      60 + camera.position.y * 2,
    );
    const cell = 1.5 * 2 ** Math.max(0, Math.ceil(Math.log2((reach + 10) / 62)));
    u.uCell.value = cell;
    u.uFar.value = THREE.MathUtils.smoothstep(camera.position.y, FAR_VIEW * 0.75, FAR_VIEW * 1.1);
    u.uGrid.value = grid * (1 - 0.75 * THREE.MathUtils.smoothstep(camera.position.y, 90, 220));
    const flat = Math.hypot(dir.x, dir.z) || 1;
    const ahead = Math.min(reach * flat, 400);
    const step = cell * 2;
    mesh.current?.position.set(
      Math.round((camera.position.x + (dir.x / flat) * ahead) / step) * step,
      0,
      Math.round((camera.position.z + (dir.z / flat) * ahead) / step) * step,
    );
    mesh.current?.scale.set(cell, 1, cell);
    if (!still) u.uTime.value += Math.min(dt, 0.1);
    const w = u.uWind.value;
    w.x += (Math.cos(direction) - w.x) * 0.02;
    w.y += (Math.sin(direction) - w.y) * 0.02;
  });

  const inBounds = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    const h = hexAt(e.point.x, e.point.z);
    const { col, row } = toOffset(h);
    return col >= 0 && row >= 0 && col < s.width && row < s.height ? h : null;
  };
  const last = useRef('');
  return (
    <mesh
      material={material}
      ref={mesh}
      geometry={sheet}
      frustumCulled={false}
      raycast={onWater}
      receiveShadow
      onPointerMove={(e) => {
        const h = inBounds(e);
        const k = h ? key(h) : '';
        if (k !== last.current) {
          last.current = k;
          onHover(h);
        }
      }}
      onPointerOut={() => {
        last.current = '';
        onHover(null);
      }}
      onClick={(e) => {
        const h = inBounds(e);
        if (h && e.delta < 6) onPick(h);
      }}
    />
  );
}

/** A unit lattice, fine in the middle, with a skirt running out to the horizon. */
const sheet = (() => {
  const N = 176;
  const g = new THREE.PlaneGeometry(N, N, N, N);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    if (Math.max(Math.abs(x), Math.abs(z)) === N / 2) p.setXYZ(i, x * 9, 0, z * 9);
  }
  return g;
})();
const gaze = new THREE.Vector3();
const surface = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
/** The pointer meets the sea at water level; no need to test tens of thousands of facets. */
function onWater(this: THREE.Mesh, ray: THREE.Raycaster, hits: THREE.Intersection[]) {
  const point = ray.ray.intersectPlane(surface, new THREE.Vector3());
  if (point) hits.push({ distance: ray.ray.origin.distanceTo(point), point, object: this });
}
