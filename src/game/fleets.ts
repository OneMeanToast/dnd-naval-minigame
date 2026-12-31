import { LAND, mulberry } from './archipelago';
import { distance, fromOffset, key, neighbors, radius, toOffset } from './hex';
import { Archetype, Faction, Fleet, Formation, Hex, Terrain, Tile, Weapon } from './types';

/** What each side can field, in the order ships are listed and berthed. */
export const CLASSES: Record<Faction, Archetype[]> = {
  kryn: ['line', 'ward', 'interceptor', 'transport'],
  concordance: ['command', 'line', 'interdictor', 'hunter', 'battery'],
};
/** The most of any one class, and the most ships a side can bring in all. */
export const MOST_PER_CLASS = 12;
export const MOST_PER_SIDE = 30;
export const fleetSize = (f: Fleet) => Object.values(f).reduce((a, b) => a + b, 0);

export const DEFAULT_FLEETS: Record<'tutorial' | 'shattered', Record<Faction, Fleet>> = {
  tutorial: {
    kryn: { transport: 1, line: 1, ward: 1, interceptor: 0 },
    concordance: { command: 1, line: 1, interdictor: 0, hunter: 2, battery: 1 },
  },
  shattered: {
    kryn: { transport: 1, line: 3, ward: 2, interceptor: 3 },
    concordance: { command: 1, line: 4, interdictor: 2, hunter: 4, battery: 3 },
  },
};

/** Ship names, dealt out in order. Rename freely: nothing in the rules depends on them. */
const NAMES: Record<Faction, Partial<Record<Archetype, string[]>>> = {
  kryn: {
    transport: ['Dawnbreaker', 'Far Shore', 'Lantern Bearer', 'Oathkeeper'],
    line: [
      'Umbral Tide',
      'Gloamward',
      'Black Meridian',
      'Night’s Verdict',
      'Dusk Sovereign',
      'Long Shadow',
      'Eventide',
      'Penumbra',
      'Star Eater',
      'Hollow Crown',
      'Ashen Vigil',
      'Last Hour',
    ],
    ward: [
      'Pale Lantern',
      'Moonwell',
      'Quiet Harbor',
      'Silver Hush',
      'Vesper',
      'Still Water',
      'Halo',
      'Candlemas',
      'White Vow',
      'Cradle',
      'Seventh Bell',
      'Mercy of Night',
    ],
    interceptor: [
      'Nightjar',
      'Quicksilver',
      'Swift Rumor',
      'Knife Wind',
      'Petrel',
      'Cat’s Paw',
      'Wisp',
      'Shearwater',
      'Fleetfoot',
      'Sly Moon',
      'Needle',
      'Moth',
    ],
  },
  concordance: {
    command: ['Primacy', 'Axiomatic', 'First Principle', 'Absolute'],
    line: [
      'Axiom',
      'Hard Theorem',
      'Iron Proof',
      'Postulate',
      'Lemma',
      'Syllogism',
      'Tautology',
      'Converse',
      'Induction',
      'Deduction',
      'Contradiction',
      'Conclusion',
    ],
    interdictor: ['Null Cantor', 'Void Set', 'Limit', 'Boundary', 'Asymptote', 'Closure'],
    hunter: [
      'Vector',
      'Corollary',
      'Remainder',
      'Tangent',
      'Radius',
      'Secant',
      'Quotient',
      'Integer',
      'Gradient',
      'Ordinal',
      'Prime',
      'Digit',
    ],
    battery: [
      'North Battery',
      'South Battery',
      'Gate Battery',
      'High Battery',
      'Low Battery',
      'Anvil Battery',
      'Hook Battery',
      'Spur Battery',
      'Shoal Battery',
      'Cinder Battery',
      'Widow Battery',
      'Teeth Battery',
    ],
  },
};
const nameOf = (faction: Faction, archetype: Archetype, n: number) => {
  const list = NAMES[faction][archetype] ?? ['Unnamed'];
  return list[n - 1] ?? `${list[(n - 1) % list.length]} ${Math.floor((n - 1) / list.length) + 1}`;
};
export const shipId = (faction: Faction, archetype: Archetype, n: number) =>
  `${faction === 'kryn' ? 'k' : 'c'}-${archetype}-${n}`;

export function formation(
  faction: Faction,
  archetype: Archetype,
  n: number,
  position: Hex,
): Formation {
  const transport = archetype === 'transport';
  const battery = archetype === 'battery';
  const light = archetype === 'interceptor' || archetype === 'hunter';
  const ward = archetype === 'ward';
  const hull = transport ? 200 : battery ? 95 : light ? 65 : ward ? 75 : 120;
  const shields = transport ? 80 : battery ? 20 : ward ? 55 : light ? 15 : 40;
  const weapons: Weapon[] = (battery ? ['all'] : ['port', 'starboard', 'bow']).map((arc) => ({
    id: arc,
    label: arc === 'all' ? 'Coastal lance' : arc === 'bow' ? 'Bow chasers' : `${arc} broadside`,
    arc: arc as Weapon['arc'],
    minRange: 1,
    maxRange: battery ? 6 : arc === 'bow' ? 4 : 5,
    accuracy: 5,
    dice: 2,
    sides: 10,
    bonus: arc === 'bow' ? 7 : 15,
    cooldown: 0,
  }));
  return {
    id: shipId(faction, archetype, n),
    name: nameOf(faction, archetype, n),
    faction,
    archetype,
    position,
    post: position,
    facing: faction === 'kryn' ? 0 : 3,
    captain: null,
    initiative: 0,
    hull,
    maxHull: hull,
    shields,
    maxShields: shields,
    morale: 80,
    speed: battery ? 0 : light ? 4 : 3,
    defense: transport ? 16 : light ? 14 : 12,
    ap: 0,
    activatedThisRound: false,
    weapons,
    statusEffects: [],
    abilityCharges: {
      repair: 2,
      brace: 99,
      ward_screen: ward ? 3 : 0,
      disruption_pulse: archetype === 'interdictor' ? 3 : 0,
      storm_veil: light ? 2 : 0,
      aether_lance: archetype === 'command' || archetype === 'line' ? 2 : 0,
      emergency_translation: transport ? 1 : 0,
    },
    cooldowns: {},
    fired: [],
    isAssaultCapable: transport,
    static: battery,
    model: battery ? 'battery' : faction === 'kryn' ? 'sail' : 'angular',
  };
}

/** Where on the chart each Concordance class waits, as fractions of its width. */
const DEPTH: Partial<Record<Archetype, [number, number]>> = {
  hunter: [0.4, 0.62],
  line: [0.5, 0.78],
  interdictor: [0.78, 0.88],
  command: [0.88, 0.9],
  battery: [0.83, 0.92],
};

/**
 * Berths both fleets on a chart: the Kryn in a body at the western edge, the Concordance spread in
 * depth across the islands so a larger fleet guards more sea instead of standing in a crowd.
 * Coastal batteries are built into the terrain.
 */
export function muster(
  fleets: Record<Faction, Fleet>,
  terrain: Tile[],
  width: number,
  height: number,
  seed: number,
): Formation[] {
  const random = mulberry(seed ^ 0x5eaf00d);
  const byKey = new Map(terrain.map((t) => [key(t.hex), t]));
  const taken = new Set<string>();
  const out: Formation[] = [];
  const berth = (col: number, row: number, fits: (t: Tile) => boolean) => {
    const want = fromOffset(
      Math.max(0, Math.min(width - 1, Math.round(col))),
      Math.max(1, Math.min(height - 2, Math.round(row))),
    );
    const spot = radius(want, 14)
      .sort((a, b) => distance(a, want) - distance(b, want))
      .find((h) => {
        const t = byKey.get(key(h));
        return t && !taken.has(key(h)) && fits(t);
      });
    const h = spot ?? terrain.find((t) => !taken.has(key(t.hex)) && fits(t))!.hex;
    taken.add(key(h));
    return h;
  };
  const sea = (t: Tile) => (['open_sea', 'rough_sea'] as Terrain[]).includes(t.terrain);
  const mid = (height - 1) / 2;

  const convoy = CLASSES.kryn.flatMap((a) =>
    Array.from({ length: fleets.kryn[a] ?? 0 }, (_, i) => [a, i] as const),
  );
  const zone = width > 60 ? 6 : 4;
  convoy.forEach(([archetype, i]) => {
    // Fan out from the centre: scouts ahead, warships abreast, transports behind
    const side = i % 2 ? -1 : 1;
    const step = Math.ceil(i / 2) * side;
    const [col, row] = {
      transport: [zone - 3, mid + step * 3],
      line: [zone - 1, mid + step * 3.5 + 1.5 * side],
      ward: [zone - 2, mid + (Math.floor(i / 2) * 3.5 + 2) * side],
      interceptor: [zone, mid + (Math.floor(i / 2) * 3 + 5) * side],
    }[archetype as 'line']!;
    const h = berth(col, row, (t) => sea(t) && toOffset(t.hex).col <= zone);
    out.push(formation('kryn', archetype, i + 1, h));
  });

  for (const archetype of CLASSES.concordance) {
    const n = fleets.concordance[archetype] ?? 0;
    const [near, far] = DEPTH[archetype]!;
    for (let i = 0; i < n; i++) {
      const depth = n > 1 ? ((i * 2) % n) / (n - 1) : 0.5;
      const col = width * (near + (far - near) * Math.min(1, depth)) + (random() - 0.5) * 4;
      const spread = archetype === 'command' || archetype === 'battery' ? 0.56 : 0.86;
      const row = mid + ((i + 0.5) / n - 0.5) * height * spread + (random() - 0.5) * 4;
      const h =
        archetype === 'battery'
          ? berth(
              col,
              row,
              (t) =>
                !['astrolabe_perimeter', 'reef'].includes(t.terrain) &&
                neighbors(t.hex).some((x) => byKey.get(key(x))?.terrain === 'volcanic_island') &&
                neighbors(t.hex).filter((x) => {
                  const near = byKey.get(key(x));
                  return near && !LAND.includes(near.terrain);
                }).length > 2 &&
                toOffset(t.hex).col > width * 0.7,
            )
          : berth(col, row, sea);
      if (archetype === 'battery') byKey.get(key(h))!.terrain = 'coastal_battery';
      out.push(formation('concordance', archetype, i + 1, h));
    }
  }
  return out;
}
