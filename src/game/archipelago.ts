import { directions, distance, fromOffset, neighbors, toOffset } from './hex';
import { Hex, Site, SiteKind, Terrain, Tile } from './types';

/**
 * Draws a sea chart from a seed: the same seed always gives the same islands. Every chart is
 * checked so that the largest ships can sail from the western start line to the golden approach.
 */
export type ScenarioId = 'tutorial' | 'shattered';
type Plan = {
  width: number;
  height: number;
  /** How many volcanic massifs, middling islands and islets to raise. */
  islands: [large: number, medium: number, small: number];
  reefs: number;
  swells: number;
  storms: number;
  /** Columns kept clear for the fleet to form up in. */
  west: number;
  sites: SiteKind[];
};
export const PLANS: Record<ScenarioId, Plan> = {
  tutorial: {
    width: 36,
    height: 24,
    islands: [1, 7, 10],
    reefs: 9,
    swells: 5,
    storms: 2,
    west: 5,
    sites: ['derelict', 'leyline', 'castaways', 'lighthouse', 'obelisk'],
  },
  shattered: {
    width: 112,
    height: 74,
    islands: [15, 46, 84],
    reefs: 62,
    swells: 34,
    storms: 14,
    west: 8,
    sites: [
      ...Array<SiteKind>(5).fill('derelict'),
      ...Array<SiteKind>(4).fill('castaways'),
      ...Array<SiteKind>(4).fill('leyline'),
      ...Array<SiteKind>(4).fill('lighthouse'),
      ...Array<SiteKind>(3).fill('cove'),
      ...Array<SiteKind>(3).fill('leviathan'),
      ...Array<SiteKind>(4).fill('obelisk'),
    ],
  },
};
export const LAND: Terrain[] = ['volcanic_island', 'reef', 'coastal_battery'];

export function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Chart = { terrain: Tile[]; sites: Site[] };

export function drawChart(id: ScenarioId, seed: number): Chart {
  for (let attempt = 0; ; attempt++) {
    const chart = attemptChart(PLANS[id], mulberry(seed + attempt * 7919));
    if (chart) return chart;
    if (attempt > 40) throw Error(`No sailable chart for seed ${seed}.`);
  }
}

function attemptChart(plan: Plan, random: () => number): Chart | null {
  const { width: W, height: H } = plan;
  const map: Terrain[] = Array(W * H).fill('open_sea');
  const pick = (n: number) => Math.floor(random() * n);
  const index = (h: Hex) => {
    const { col, row } = toOffset(h);
    return col < 0 || row < 0 || col >= W || row >= H ? -1 : row * W + col;
  };
  const at = (i: number) => fromOffset(i % W, Math.floor(i / W));
  const near = Array.from({ length: W * H }, (_, i) => neighbors(at(i)).map(index));
  const gate = W - 4;
  const landable = (i: number) => i >= 0 && i % W >= plan.west && i % W < gate - 1;

  // Islands: spaced centres, each grown outward with a ragged edge and a lean in one direction
  const centres: { h: Hex; r: number }[] = [];
  const raise = (size: number, gap: number) => {
    for (let tries = 0; tries < 60; tries++) {
      const col = plan.west + 2 + pick(gate - plan.west - 5);
      const h = fromOffset(col, pick(H));
      const r = Math.sqrt(size / 3);
      if (centres.some((c) => distance(c.h, h) < c.r + r + gap)) continue;
      centres.push({ h, r });
      const lean = directions[pick(6)];
      const land = new Set([index(h)]);
      while (land.size < size) {
        let best = -1;
        let score = -Infinity;
        for (const i of land)
          for (const n of near[i]) {
            if (!landable(n) || land.has(n) || map[n] !== 'open_sea') continue;
            const p = at(n);
            const along = (p.q - h.q) * lean.q + (p.r - h.r) * lean.r;
            const v =
              random() * 2.4 +
              near[n].filter((x) => land.has(x)).length * 0.5 -
              distance(p, h) * 0.55 +
              Math.abs(along) * 0.16;
            if (v > score) {
              score = v;
              best = n;
            }
          }
        if (best < 0) break;
        land.add(best);
      }
      land.forEach((i) => (map[i] = 'volcanic_island'));
      return;
    }
  };
  const [large, medium, small] = plan.islands;
  for (let i = 0; i < large; i++) raise(20 + pick(20), 4);
  for (let i = 0; i < medium; i++) raise(6 + pick(9), 2.4);
  for (let i = 0; i < small; i++) raise(1 + pick(4), 1.7);

  // Reefs trail away from the coasts
  const coast = () => {
    for (let t = 0; t < 400; t++) {
      const i = pick(W * H);
      if (map[i] === 'open_sea' && landable(i) && near[i].some((n) => map[n] === 'volcanic_island'))
        return i;
    }
    return -1;
  };
  for (let i = 0; i < plan.reefs; i++) {
    let c = coast();
    for (let n = 1 + pick(5); n > 0 && c >= 0; n--) {
      map[c] = 'reef';
      const next = near[c].filter((x) => landable(x) && map[x] === 'open_sea');
      c = next.length ? next[pick(next.length)] : -1;
    }
  }

  // Straits one hex wide are too tight for a ship of the line
  const rock = (i: number) => i < 0 || LAND.includes(map[i]);
  const straits = map.flatMap((t, i) =>
    t === 'open_sea' &&
    landable(i) &&
    [0, 1, 2].some(
      (d) => near[i][d] >= 0 && near[i][d + 3] >= 0 && rock(near[i][d]) && rock(near[i][d + 3]),
    )
      ? [i]
      : [],
  );
  straits.forEach((i) => (map[i] = 'narrow_channel'));

  const blob = (kind: Terrain, size: number, from: number) => {
    let i = from + pick(gate - 2 - from) + pick(H) * W;
    for (let n = 0; n < size && i >= 0; n++) {
      if (map[i] === 'open_sea') map[i] = kind;
      const next = near[i].filter((x) => x >= 0 && x % W >= from && x % W < gate - 1);
      i = next.length ? next[pick(next.length)] : -1;
    }
  };
  for (let i = 0; i < plan.swells; i++) blob('rough_sea', 8 + pick(16), plan.west);
  for (let i = 0; i < plan.storms; i++) blob('arcane_storm', 2 + pick(7), plan.west + 4);

  // The golden approach under the Astrolabe
  const half = Math.round(H * 0.2);
  const mid = (H - 1) / 2;
  for (let row = 0; row < H; row++)
    if (Math.abs(row - mid) <= half)
      for (let col = Math.abs(row - mid) > half * 0.6 ? gate + 1 : gate; col < W; col++)
        map[row * W + col] = 'astrolabe_perimeter';

  // Flood from the start line, once for ships of the line and once for everyone else
  const flood = (narrow: boolean) => {
    const seen = new Uint8Array(W * H);
    const queue = [Math.floor(mid) * W + 2];
    seen[queue[0]] = 1;
    for (const i of queue)
      for (const n of near[i]) {
        if (n < 0 || seen[n] || LAND.includes(map[n])) continue;
        if (!narrow && map[n] === 'narrow_channel') continue;
        seen[n] = 1;
        queue.push(n);
      }
    return seen;
  };
  const wide = flood(false);
  if (!map.some((t, i) => t === 'astrolabe_perimeter' && wide[i])) return null;
  // Water no ship can reach is not worth pretending about
  const any = flood(true);
  map.forEach((t, i) => {
    if (!any[i] && !LAND.includes(t)) map[i] = 'reef';
  });

  const sites: Site[] = [];
  for (const kind of plan.sites) {
    const shore = ['derelict', 'cove', 'lighthouse'].includes(kind);
    const [from, to] = kind === 'obelisk' ? [0.5, 0.86] : [0.08, 0.92];
    for (let t = 0; t < 3000; t++) {
      const col = Math.floor(W * (from + random() * (to - from)));
      const i = pick(H) * W + col;
      const gap = W > 60 ? 8 : 5;
      if (map[i] !== 'open_sea' || !wide[i] || col < plan.west) continue;
      if (t < 2000 && shore !== near[i].some((n) => n >= 0 && map[n] === 'volcanic_island'))
        continue;
      if (sites.some((x) => distance(x.hex, at(i)) < gap)) continue;
      sites.push({ id: `site-${sites.length + 1}`, kind, hex: at(i), state: 'open' });
      break;
    }
  }
  return { terrain: map.map((terrain, i) => ({ hex: at(i), terrain })), sites };
}
