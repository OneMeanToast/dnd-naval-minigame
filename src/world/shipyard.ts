import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Every ship is assembled in code from lofted hulls, spars and cloth, then merged into three
 * meshes (timber, cloth, light). To change a vessel, edit its recipe at the bottom of the file.
 */
type V3 = [number, number, number];
type Bucket = 'timber' | 'cloth' | 'light';
export type ShipModel = Record<Bucket, THREE.BufferGeometry | null> & {
  height: number;
  length: number;
};

class Yard {
  parts: Record<Bucket, THREE.BufferGeometry[]> = { timber: [], cloth: [], light: [] };
  add(
    bucket: Bucket,
    geometry: THREE.BufferGeometry,
    color: string,
    at: V3 = [0, 0, 0],
    turn: V3 = [0, 0, 0],
    scale: V3 | number = 1,
  ) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...at),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)),
      typeof scale === 'number'
        ? new THREE.Vector3(scale, scale, scale)
        : new THREE.Vector3(...scale),
    );
    g.applyMatrix4(m);
    const n = g.attributes.position.count;
    const c = new THREE.Color(color);
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (!g.attributes.uv)
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    g.deleteAttribute('normal');
    this.parts[bucket].push(g);
    return this;
  }
  box(size: V3, color: string, at: V3, turn: V3 = [0, 0, 0]) {
    return this.add('timber', new THREE.BoxGeometry(...size), color, at, turn);
  }
  spar(length: number, thick: number, color: string, at: V3, turn: V3 = [0, 0, 0]) {
    return this.add(
      'timber',
      new THREE.CylinderGeometry(thick * 0.65, thick, length, 6),
      color,
      at,
      turn,
    );
  }
  lamp(at: V3, size = 0.07, color = '#ffc26b') {
    return this.add('light', new THREE.OctahedronGeometry(size), color, at);
  }
  ring(
    radius: number,
    tube: number,
    color: string,
    at: V3,
    turn: V3,
    bucket: Bucket = 'timber',
    arc = Math.PI * 2,
  ) {
    return this.add(bucket, new THREE.TorusGeometry(radius, tube, 4, 28, arc), color, at, turn);
  }
  build(length: number, height: number): ShipModel {
    const join = (list: THREE.BufferGeometry[]) => {
      if (!list.length) return null;
      const g = mergeGeometries(list)!;
      g.computeVertexNormals();
      return g;
    };
    return {
      timber: join(this.parts.timber),
      cloth: join(this.parts.cloth),
      light: join(this.parts.light),
      length,
      height,
    };
  }
}

/** A hull station: x along the keel, half-width, deck height, keel depth. */
type Station = [x: number, half: number, deck: number, keel: number];
function hull(
  y: Yard,
  stations: Station[],
  paint: { side: string; wale: string; deck: string; rail: string },
  flare = 0.86,
) {
  const strips: [string, (s: Station) => V3, (s: Station) => V3][] = [
    [paint.side, ([x, , , k]) => [x, -k, 0], ([x, w, , k]) => [x, -k * 0.35, w * 0.72]],
    [paint.side, ([x, w, , k]) => [x, -k * 0.35, w * 0.72], ([x, w, d]) => [x, d * 0.42, w]],
    [paint.wale, ([x, w, d]) => [x, d * 0.42, w], ([x, w, d]) => [x, d * 0.58, w * 1.03]],
    [paint.side, ([x, w, d]) => [x, d * 0.58, w * 1.03], ([x, w, d]) => [x, d, w * flare]],
    [paint.rail, ([x, w, d]) => [x, d, w * flare], ([x, w, d]) => [x, d + 0.045, w * flare * 0.93]],
    [
      paint.rail,
      ([x, w, d]) => [x, d + 0.045, w * flare * 0.93],
      ([x, w, d]) => [x, d - 0.05, w * flare * 0.88],
    ],
    [paint.deck, ([x, w, d]) => [x, d - 0.05, w * flare * 0.88], ([x, , d]) => [x, d - 0.03, 0]],
  ];
  for (const [color, lower, upper] of strips)
    for (const side of [1, -1]) {
      const v: number[] = [];
      for (let i = 0; i < stations.length - 1; i++) {
        const flip = ([a, b, c]: V3): V3 => [a, b, c * side];
        const a = flip(lower(stations[i])),
          b = flip(lower(stations[i + 1]));
        const c = flip(upper(stations[i + 1])),
          d = flip(upper(stations[i]));
        const quad = side === 1 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
        v.push(...quad.flat());
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      y.add('timber', g, color);
    }
  // Transom closes the stern
  const [x, w, d, k] = stations[0];
  const g = new THREE.BufferGeometry();
  const rim: V3[] = [
    [x, d, w * flare],
    [x, d * 0.42, w],
    [x, -k * 0.35, w * 0.72],
    [x, -k, 0],
    [x, -k * 0.35, -w * 0.72],
    [x, d * 0.42, -w],
    [x, d, -w * flare],
  ];
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      rim.slice(1, -1).flatMap((p, i) => [...rim[0], ...rim[i + 2], ...p]),
      3,
    ),
  );
  y.add('timber', g, paint.wale);
}

/**
 * A tall battened sail that opens like a hand fan from the foot of its mast: ribs spread from one
 * corner, the cloth bellies between them and the trailing edge is scalloped. `lead` fans open
 * toward the bow, the rest toward the stern; `swing` is how far the wind has pushed it out.
 */
function fan(
  y: Yard,
  x: number,
  base: number,
  height: number,
  chord: number,
  { swing = 0.5, lead = false, ribs = 6, color = '#ffffff', low = 0.16, high = 1.62 } = {},
) {
  const turn = new THREE.Matrix4()
    .makeTranslation(x, base, 0)
    .multiply(new THREE.Matrix4().makeRotationY(lead ? Math.PI + swing : swing));
  const reach = (a: number) => {
    const t = (a - low) / (high - low);
    return chord + (height - chord) * Math.pow(t, 0.8);
  };
  const point = (a: number, r: number, slack: number) => {
    const L = reach(a) * r * (1 - slack * 0.075 * r);
    return new THREE.Vector3(
      -Math.cos(a) * L,
      Math.sin(a) * L,
      Math.sin(Math.PI * Math.min(1, r * 0.86)) * chord * 0.2 + slack * 0.05 * r,
    );
  };
  const across = ribs * 3;
  const along = 5;
  const position: number[] = [];
  const uv: number[] = [];
  const at = (i: number, j: number) => {
    const a = low + ((high - low) * i) / across;
    const p = point(a, 0.06 + (0.94 * j) / along, i % 3 ? 1 : 0);
    uv.push((p.x + chord * 1.02) / (chord * 1.1), p.y / height);
    position.push(...p.applyMatrix4(turn).toArray());
  };
  for (let i = 0; i < across; i++)
    for (let j = 0; j < along; j++)
      for (const [di, dj] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
        [1, 1],
        [0, 1],
      ])
        at(i + di, j + dj);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  y.add('cloth', g, color);
  for (let i = 0; i <= ribs; i++) {
    const a = low + ((high - low) * i) / ribs;
    const tip = point(a, 1.035, 0).applyMatrix4(turn);
    const mid = point(a, 0.5, 0).applyMatrix4(turn);
    const root = new THREE.Vector3(x, base, 0);
    strut(y, root, mid, i === ribs ? 0.03 : 0.018, '#2b2130');
    strut(y, mid, tip, i === ribs ? 0.026 : 0.014, '#2b2130');
  }
}
/** A straight pole between two points. */
function strut(y: Yard, a: THREE.Vector3, b: THREE.Vector3, radius: number, color: string) {
  const d = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(radius * 0.8, radius, d.length(), 5);
  g.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()),
  );
  const m = a.clone().add(b).multiplyScalar(0.5);
  y.add('timber', g, color, [m.x, m.y, m.z]);
}
/** Stem and stern timbers that sweep up out of the hull and curl over. */
function curl(y: Yard, x: number, base: number, size: number, toward: 1 | -1, color: string) {
  const pts = [
    [0, 0],
    [0.34, 0.3],
    [0.5, 0.72],
    [0.4, 1.12],
    [0.1, 1.28],
    [-0.14, 1.1],
    [-0.06, 0.92],
  ].map(([dx, dy]) => new THREE.Vector3(x + dx * size * toward, base + dy * size, 0));
  const curve = new THREE.CatmullRomCurve3(pts);
  const at = curve.getPoints(12);
  at.slice(1).forEach((p, i) => strut(y, at[i], p, size * (0.13 - i * 0.0075), color));
}

function pennant(y: Yard, at: V3, length: number, color: string) {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        0,
        0.07,
        0,
        0,
        -0.07,
        0,
        length * 0.5,
        0.03,
        0.05,
        0,
        -0.07,
        0,
        length * 0.5,
        -0.03,
        0.05,
        length * 0.5,
        0.03,
        0.05,
        length * 0.5,
        0.03,
        0.05,
        length * 0.5,
        -0.03,
        0.05,
        length,
        0,
        -0.03,
      ],
      3,
    ),
  );
  g.setAttribute('uv', new THREE.Float32BufferAttribute(Array(18).fill(0.02), 2));
  y.add('cloth', g, color, at);
}
function guns(
  y: Yard,
  from: number,
  to: number,
  count: number,
  height: number,
  half: number,
  color: string,
) {
  for (let i = 0; i < count; i++)
    for (const side of [1, -1]) {
      const x = from + ((to - from) * i) / Math.max(1, count - 1);
      y.box([0.11, 0.1, 0.03], color, [x, height, side * half]);
      y.add(
        'timber',
        new THREE.CylinderGeometry(0.028, 0.036, 0.2, 5),
        '#15121a',
        [x, height, side * (half + 0.07)],
        [Math.PI / 2, 0, 0],
      );
    }
}

const KRYN = { side: '#2a2136', wale: '#7c5cc4', deck: '#8a6748', rail: '#b9aee0' };
const TRANSPORT = { side: '#33263a', wale: '#d8a748', deck: '#9a7650', rail: '#f0d9a0' };
const AEOR = { side: '#8a5a34', wale: '#e8b25a', deck: '#4a3730', rail: '#f4e3bd' };

function sternCastle(y: Yard, x: number, w: number, base: number, trim: string, tiers = 2) {
  for (let i = 0; i < tiers; i++) {
    const h = 0.2;
    y.box([0.46 - i * 0.12, h, w * (1.62 - i * 0.18)], i % 2 ? '#3a2c49' : '#31263f', [
      x - i * 0.05,
      base + h / 2 + i * h,
      0,
    ]);
    y.box([0.5 - i * 0.12, 0.035, w * (1.72 - i * 0.18)], trim, [
      x - i * 0.05,
      base + h + i * h,
      0,
    ]);
    for (const side of [-0.5, 0, 0.5])
      y.add('light', new THREE.BoxGeometry(0.02, 0.09, 0.09), '#ffbe62', [
        x - 0.24,
        base + h / 2 + i * h,
        side * w,
      ]);
  }
  y.lamp([x - 0.24, base + tiers * 0.2 + 0.14, 0], 0.085);
}
const recipes: Record<string, () => ShipModel> = {
  'kryn-line': () => {
    const y = new Yard();
    hull(
      y,
      [
        [-1.42, 0.16, 0.92, -0.34],
        [-1.12, 0.32, 0.66, 0.1],
        [-0.65, 0.43, 0.46, 0.3],
        [0, 0.47, 0.38, 0.36],
        [0.6, 0.4, 0.43, 0.32],
        [1.08, 0.22, 0.6, 0.12],
        [1.42, 0.03, 0.86, -0.4],
      ],
      KRYN,
    );
    curl(y, -1.36, 0.78, 0.52, -1, KRYN.wale);
    curl(y, 1.38, 0.74, 0.34, 1, KRYN.rail);
    sternCastle(y, -0.98, 0.32, 0.56, KRYN.rail, 2);
    guns(y, -0.6, 0.66, 6, 0.24, 0.45, '#b9aee0');
    fan(y, -0.42, 0.44, 2.15, 1.05, { swing: 0.62 });
    fan(y, 0.62, 0.42, 2.6, 1.15, { swing: 0.5, ribs: 7 });
    fan(y, 0.7, 0.5, 1.5, 0.72, { swing: 0.42, lead: true, ribs: 4, color: '#d9ccff', high: 1.35 });
    pennant(y, [0.62, 3.1, 0], 0.55, '#ffd98a');
    return y.build(3.1, 3.1);
  },
  'kryn-interceptor': () => {
    const y = new Yard();
    hull(
      y,
      [
        [-1.2, 0.08, 0.7, -0.3],
        [-0.8, 0.2, 0.42, 0.1],
        [-0.2, 0.28, 0.28, 0.22],
        [0.4, 0.24, 0.29, 0.22],
        [0.95, 0.11, 0.46, 0.06],
        [1.34, 0.02, 0.74, -0.42],
      ],
      KRYN,
    );
    curl(y, -1.16, 0.58, 0.36, -1, KRYN.wale);
    guns(y, -0.35, 0.3, 3, 0.17, 0.26, '#b9aee0');
    fan(y, 0.18, 0.3, 2.1, 0.98, { swing: 0.5 });
    fan(y, 0.26, 0.38, 1.35, 0.78, {
      swing: 0.42,
      lead: true,
      ribs: 4,
      color: '#d9ccff',
      high: 1.3,
    });
    y.lamp([-1.0, 0.66, 0], 0.06);
    pennant(y, [0.18, 2.44, 0], 0.5, '#ffd98a');
    return y.build(2.6, 2.4);
  },
  'kryn-ward': () => {
    const y = new Yard();
    hull(
      y,
      [
        [-1.26, 0.14, 0.8, -0.3],
        [-0.92, 0.3, 0.54, 0.1],
        [-0.35, 0.39, 0.38, 0.28],
        [0.25, 0.36, 0.36, 0.28],
        [0.8, 0.2, 0.5, 0.12],
        [1.2, 0.03, 0.78, -0.36],
      ],
      KRYN,
    );
    curl(y, -1.2, 0.66, 0.42, -1, KRYN.wale);
    sternCastle(y, -0.88, 0.28, 0.48, KRYN.rail, 1);
    fan(y, 0.6, 0.4, 2.15, 0.86, { swing: 0.55 });
    fan(y, 0.66, 0.5, 1.2, 0.6, { swing: 0.42, lead: true, ribs: 4, color: '#d9ccff', high: 1.3 });
    // The ward engine: a held moon inside two bronze hoops
    y.add('light', new THREE.IcosahedronGeometry(0.2, 1), '#b79aff', [-0.48, 1.12, 0]);
    y.ring(0.36, 0.024, '#e6dcff', [-0.48, 1.12, 0], [0.5, 0.4, 0]);
    y.ring(0.46, 0.02, '#a68ae8', [-0.48, 1.12, 0], [1.4, 0.2, 0]);
    for (const a of [0.8, 2.4, 3.9, 5.5])
      y.spar(
        0.74,
        0.025,
        '#b9aee0',
        [-0.48 + Math.cos(a) * 0.22, 0.68, Math.sin(a) * 0.22],
        [Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35],
      );
    return y.build(2.6, 2.5);
  },
  'kryn-transport': () => {
    const y = new Yard();
    hull(
      y,
      [
        [-1.56, 0.2, 1.08, -0.4],
        [-1.2, 0.44, 0.78, 0.14],
        [-0.65, 0.58, 0.58, 0.4],
        [0.05, 0.62, 0.5, 0.46],
        [0.7, 0.52, 0.56, 0.4],
        [1.2, 0.28, 0.76, 0.14],
        [1.58, 0.04, 1.04, -0.5],
      ],
      TRANSPORT,
    );
    curl(y, -1.5, 0.92, 0.6, -1, TRANSPORT.wale);
    curl(y, 1.54, 0.9, 0.38, 1, TRANSPORT.rail);
    sternCastle(y, -1.08, 0.42, 0.68, TRANSPORT.rail, 3);
    const gold = '#ffe0a0';
    fan(y, -0.55, 0.56, 2.2, 1.05, { swing: 0.66, color: gold });
    fan(y, 0.3, 0.52, 2.8, 1.25, { swing: 0.54, ribs: 7, color: gold });
    fan(y, 1.0, 0.62, 1.95, 0.85, { swing: 0.46, color: gold });
    fan(y, 1.06, 0.7, 1.2, 0.66, { swing: 0.4, lead: true, ribs: 4, color: '#fff0cc', high: 1.3 });
    for (const side of [1, -1])
      for (const x of [-0.45, 0.1, 0.62])
        y.box([0.42, 0.1, 0.13], '#c9b28a', [x, 0.6, side * 0.62]);
    y.add('light', new THREE.OctahedronGeometry(0.13), '#ffd98a', [0.3, 3.46, 0]);
    pennant(y, [0.3, 3.3, 0], 0.75, '#ffcc55');
    return y.build(3.4, 3.5);
  },
  'concordance-line': () => {
    const y = new Yard();
    hull(
      y,
      [
        [-1.28, 0.34, 0.5, 0.16],
        [-0.6, 0.46, 0.4, 0.28],
        [0.4, 0.44, 0.38, 0.3],
        [1.0, 0.22, 0.34, 0.2],
        [1.52, 0.02, 0.2, 0.08],
      ],
      AEOR,
      0.7,
    );
    y.box([1.3, 0.2, 0.42], '#5b4038', [-0.35, 0.46, 0]);
    y.box([0.7, 0.24, 0.3], '#f0dcae', [-0.5, 0.66, 0]);
    guns(y, -0.7, 0.6, 4, 0.22, 0.44, '#f4e3bd');
    for (const side of [1, -1]) {
      fin(y, [-0.5, 0.5, side * 0.3], 1.35, 0.7, side * 0.55);
      fin(y, [0.25, 0.45, side * 0.28], 0.95, 0.5, side * 0.55);
    }
    y.ring(0.42, 0.04, '#e8b25a', [-0.45, 1.25, 0], [0, Math.PI / 2, 0]);
    y.add('light', new THREE.OctahedronGeometry(0.15), '#ff8a3d', [-0.45, 1.25, 0]);
    y.add(
      'timber',
      new THREE.ConeGeometry(0.09, 0.5, 4),
      '#f4e3bd',
      [1.62, 0.16, 0],
      [0, 0, -Math.PI / 2],
    );
    return y.build(2.95, 1.9);
  },
  'concordance-hunter': () => {
    const y = new Yard();
    hull(
      y,
      [
        [-1.05, 0.2, 0.32, 0.1],
        [-0.4, 0.29, 0.28, 0.2],
        [0.4, 0.22, 0.26, 0.2],
        [1.35, 0.01, 0.14, 0.05],
      ],
      AEOR,
      0.65,
    );
    for (const side of [1, -1]) {
      fin(y, [-0.45, 0.28, side * 0.2], 0.95, 0.62, side * 0.85);
      y.box([0.5, 0.05, 0.05], '#ff8a3d', [0.55, 0.26, side * 0.13]);
    }
    y.box([0.5, 0.16, 0.22], '#f0dcae', [-0.35, 0.36, 0]);
    y.add('light', new THREE.OctahedronGeometry(0.1), '#ff8a3d', [-0.8, 0.46, 0]);
    y.add('light', new THREE.BoxGeometry(0.04, 0.06, 0.16), '#ff8a3d', [-1.07, 0.18, 0]);
    return y.build(2.4, 1.2);
  },
  'concordance-interdictor': () => {
    const y = new Yard();
    hull(
      y,
      [
        [-1.2, 0.34, 0.44, 0.16],
        [-0.5, 0.48, 0.36, 0.28],
        [0.5, 0.42, 0.36, 0.28],
        [1.25, 0.04, 0.44, 0.08],
      ],
      AEOR,
      0.72,
    );
    y.ring(0.86, 0.07, '#e8b25a', [0, 1.12, 0], [0, 0, 0]);
    y.ring(0.62, 0.035, '#f4e3bd', [0, 1.12, 0], [0.5, 0.6, 0]);
    y.ring(0.86, 0.022, '#ff7a45', [0, 1.12, 0.06], [0, 0, 0], 'light');
    y.add('light', new THREE.IcosahedronGeometry(0.24, 0), '#ff5a3a', [0, 1.12, 0]);
    y.box([0.4, 0.22, 0.5], '#5b4038', [-0.8, 0.5, 0]);
    y.box([0.3, 0.2, 0.5], '#5b4038', [0.7, 0.46, 0]);
    return y.build(2.5, 2.1);
  },
  'concordance-command': () => {
    const y = new Yard();
    hull(
      y,
      [
        [-1.5, 0.42, 0.62, 0.2],
        [-0.8, 0.58, 0.5, 0.36],
        [0.4, 0.56, 0.48, 0.38],
        [1.15, 0.28, 0.44, 0.26],
        [1.72, 0.02, 0.3, 0.1],
      ],
      AEOR,
      0.74,
    );
    y.box([1.7, 0.24, 0.6], '#5b4038', [-0.35, 0.58, 0]);
    y.box([1.0, 0.3, 0.44], '#f0dcae', [-0.5, 0.84, 0]);
    y.add('timber', new THREE.CylinderGeometry(0.1, 0.2, 1.2, 6), '#f0dcae', [-0.5, 1.5, 0]);
    y.add('timber', new THREE.ConeGeometry(0.16, 0.6, 6), '#e8b25a', [-0.5, 2.36, 0]);
    for (const [r, h] of [
      [0.52, 1.35],
      [0.4, 1.75],
      [0.28, 2.1],
    ])
      y.ring(r, 0.035, '#e8b25a', [-0.5, h, 0], [Math.PI / 2, 0, 0]);
    y.add('light', new THREE.OctahedronGeometry(0.16), '#ff7a3a', [-0.5, 2.78, 0]);
    guns(y, -0.9, 0.8, 5, 0.28, 0.55, '#f4e3bd');
    for (const side of [1, -1]) {
      fin(y, [-0.95, 0.6, side * 0.36], 1.5, 0.75, side * 0.7);
      fin(y, [0.35, 0.55, side * 0.36], 1.05, 0.6, side * 0.7);
    }
    y.add(
      'timber',
      new THREE.ConeGeometry(0.12, 0.7, 4),
      '#f4e3bd',
      [1.85, 0.24, 0],
      [0, 0, -Math.PI / 2],
    );
    return y.build(3.3, 2.9);
  },
  'concordance-battery': () => {
    const y = new Yard();
    y.add('timber', new THREE.CylinderGeometry(0.95, 1.12, 0.55, 6), '#6b4c3e', [0, 1.35, 0]);
    y.add('timber', new THREE.CylinderGeometry(1.0, 1.0, 0.08, 6), '#e8b25a', [0, 1.65, 0]);
    y.add('timber', new THREE.CylinderGeometry(0.5, 0.62, 0.5, 6), '#f0dcae', [-0.1, 1.9, 0]);
    y.add(
      'timber',
      new THREE.CylinderGeometry(0.1, 0.17, 1.7, 6),
      '#8a5a34',
      [0.75, 2.3, 0],
      [0, 0, -Math.PI / 2 + 0.22],
    );
    for (const x of [0.5, 0.95, 1.35])
      y.ring(0.2, 0.035, '#e8b25a', [x, 2.25 + (x - 0.5) * 0.22, 0], [0, Math.PI / 2, 0.22]);
    y.add('light', new THREE.OctahedronGeometry(0.24), '#ff7a3a', [-0.1, 2.42, 0]);
    y.ring(0.45, 0.03, '#f4e3bd', [-0.1, 2.42, 0], [0.4, 0, 0.4]);
    return y.build(2.4, 2.9);
  },
};

/** Concordance hulls carry solar blades instead of sails. */
function fin(y: Yard, at: V3, height: number, chord: number, lean: number) {
  const g = new THREE.BufferGeometry();
  const a: V3 = [chord * 0.5, 0, 0],
    b: V3 = [-chord * 0.5, 0, 0],
    c: V3 = [-chord * 0.95, height, 0],
    d: V3 = [-chord * 0.45, height * 0.82, 0];
  g.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, a, c, d].flat(), 3));
  y.add('cloth', g, '#e08a4a', at, [lean, 0, 0]);
  y.spar(
    Math.hypot(height * 0.82, chord * 0.95),
    0.024,
    '#e8b25a',
    [at[0], at[1] + height * 0.41 * Math.cos(lean), at[2] + height * 0.41 * Math.sin(lean)],
    [lean, 0, 1.02 - Math.atan2(height * 0.82, chord * 0.95) + 0.12],
  );
}

const cache = new Map<string, ShipModel>();
export function shipModel(faction: string, archetype: string): ShipModel {
  const id = `${faction}-${archetype}`;
  if (!cache.has(id)) cache.set(id, (recipes[id] ?? recipes[`${faction}-line`])());
  return cache.get(id)!;
}

/** Violet sailcloth with a silver crescent, painted once and shared by every Kryn sail. */
let kryn: THREE.CanvasTexture | null = null;
export function krynCloth() {
  if (kryn) return kryn;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const g = cv.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#8a63e0');
  grad.addColorStop(1, '#5c3ab0');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  // Seams between the cloths, then the moon the fleet sails under: a full disc with a dark limb
  g.strokeStyle = 'rgba(30,14,70,.3)';
  g.lineWidth = 2;
  for (let r = 60; r < 340; r += 46) {
    g.beginPath();
    g.arc(256, 256, r, Math.PI, Math.PI * 1.5);
    g.stroke();
  }
  g.fillStyle = '#efe8ff';
  g.beginPath();
  g.arc(150, 118, 50, 0, 7);
  g.fill();
  g.fillStyle = '#4b2d9c';
  g.beginPath();
  g.arc(168, 108, 38, 0, 7);
  g.fill();
  g.strokeStyle = '#efe8ff';
  g.lineWidth = 5;
  g.beginPath();
  g.arc(150, 118, 64, 0, 7);
  g.stroke();
  kryn = new THREE.CanvasTexture(cv);
  kryn.colorSpace = THREE.SRGBColorSpace;
  return kryn;
}
