import { STATION_IDS } from './crew';
import { fromOffset } from './hex';
import { LEGEND, parseMap, SHATTERED_MAP, TUTORIAL_MAP } from './maps';
import { Campaign, Formation, GameState, Preparation, SiteKind, Tile, Weapon } from './types';

export const DEFAULT_CAMPAIGN: Campaign = {
  crucibleStatus: 'operational',
  collectiveStatus: 'captive',
  aerenyaStatus: 'unavailable',
  khedrisilPosture: 'prepared',
  narrativeNotes: 'Neutral demonstration preset. Replace with actual campaign outcomes.',
  allowContradictoryStates: false,
};

export const PREPARATIONS: Record<Preparation, { label: string; effect: string }> = {
  intelligence: {
    label: 'Intelligence preparation',
    effect: 'Reveal all assets and enemy intent for round 1; reveal storms for deployment.',
  },
  reinforcement: {
    label: 'Fleet reinforcement',
    effect: 'Every Kryn formation gains +20 maximum and current hull.',
  },
  arcane_sabotage: {
    label: 'Arcane sabotage',
    effect: 'The first coastal battery is disabled for rounds 1–3.',
  },
  covert_infiltration: {
    label: 'Covert infiltration',
    effect: 'Deploy two columns further east; operations gain +3 hex trigger range.',
  },
  aeorian_exploitation: {
    label: 'Aeorian exploitation',
    effect:
      'Saved minds with a liberated Crucible: 2 extra disruption charges on each Kryn ship. Otherwise Ruhl grants 1 charge per ship.',
  },
};

export const PROVENANCE =
  'Playable tactical abstraction of the Shattered Teeth. Island placement, fleet counts, and ship specifications are provisional game-design assumptions pending canonical map/ORBAT integration.';

/** Provisional ship names: rename freely, nothing in the rules depends on them. */
const SHIP_NAMES: Record<string, string> = {
  'k-1': 'Umbral Tide',
  'k-2': 'Gloamward',
  'k-3': 'Nightjar',
  'k-4': 'Pale Lantern',
  'k-5': 'Moonwell',
  'k-6': 'Dawnbreaker',
  'k-7': 'Quicksilver',
  'c-1': 'Axiom',
  'c-2': 'Hard Theorem',
  'c-3': 'Vector',
  'c-4': 'Null Cantor',
  'c-5': 'Primacy',
  'c-6': 'Corollary',
  'c-7': 'Iron Proof',
  'c-8': 'North Battery',
  'c-9': 'South Battery',
  'c-reserve': 'Remainder',
};
const TUTORIAL_NAMES: Record<string, string> = {
  'k-2': 'Pale Lantern',
  'k-3': 'Dawnbreaker',
  'c-2': 'Vector',
  'c-3': 'Primacy',
  'c-4': 'Cliff Battery',
};

export function formation(
  id: string,
  faction: 'kryn' | 'concordance',
  archetype: string,
  q: number,
  r: number,
): Formation {
  const transport = archetype === 'transport';
  const battery = archetype === 'battery';
  const interceptor = ['interceptor', 'hunter'].includes(archetype);
  const ward = archetype === 'ward';
  const hull = transport ? 300 : battery ? 95 : interceptor ? 65 : ward ? 75 : 120;
  const shields = transport ? 100 : battery ? 20 : ward ? 55 : interceptor ? 15 : 40;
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
    id,
    name: SHIP_NAMES[id] ?? id,
    faction,
    archetype,
    position: { q, r },
    facing: faction === 'kryn' ? 0 : 3,
    hull,
    maxHull: hull,
    shields,
    maxShields: shields,
    morale: 80,
    speed: battery ? 0 : transport ? 1 : interceptor ? 4 : ward ? 3 : 3,
    defense: transport ? 16 : interceptor ? 14 : 12,
    ap: 0,
    activatedThisRound: false,
    weapons,
    statusEffects: [],
    abilityCharges: {
      repair: 2,
      brace: 99,
      ward_screen: ward ? 3 : 0,
      disruption_pulse: archetype === 'interdictor' ? 3 : 0,
      storm_veil: interceptor ? 2 : 0,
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

type Berth = [id: string, archetype: string, col: number, row: number];
const TUTORIAL_FLEET: Berth[] = [
  ['k-1', 'line', 1, 4],
  ['k-2', 'ward', 1, 7],
  ['k-3', 'transport', 0, 5],
  ['c-1', 'line', 8, 4],
  ['c-2', 'hunter', 9, 7],
  ['c-3', 'command', 11, 5],
  ['c-4', 'battery', 10, 2],
];
const SHATTERED_FLEET: Berth[] = [
  ['k-1', 'line', 3, 10],
  ['k-2', 'line', 3, 19],
  ['k-3', 'interceptor', 4, 7],
  ['k-4', 'ward', 3, 13],
  ['k-5', 'ward', 3, 16],
  ['k-6', 'transport', 2, 15],
  ['k-7', 'interceptor', 4, 22],
  ['c-1', 'line', 18, 12],
  ['c-2', 'line', 27, 18],
  ['c-3', 'hunter', 19, 23],
  ['c-4', 'interdictor', 38, 15],
  ['c-5', 'command', 41, 14],
  ['c-6', 'hunter', 24, 8],
  ['c-7', 'line', 34, 18],
  ['c-8', 'battery', 39, 8],
  ['c-9', 'battery', 39, 21],
];
const TUTORIAL_SITES: [SiteKind, number, number][] = [
  ['derelict', 3, 3],
  ['leyline', 5, 7],
];
const SHATTERED_SITES: [SiteKind, number, number][] = [
  ['castaways', 7, 14],
  ['derelict', 13, 9],
  ['cove', 13, 27],
  ['lighthouse', 17, 9],
  ['leyline', 18, 22],
  ['leviathan', 25, 25],
  ['derelict', 24, 3],
  ['castaways', 31, 21],
  ['obelisk', 31, 14],
  ['obelisk', 36, 24],
  ['leyline', 37, 6],
];

export function createGame(
  scenarioId: 'tutorial' | 'shattered' = 'tutorial',
  seed = 1327,
): GameState {
  const small = scenarioId === 'tutorial';
  const rows = parseMap(small ? TUTORIAL_MAP : SHATTERED_MAP);
  const width = rows[0].length;
  const height = rows.length;
  const terrain: Tile[] = rows.flatMap((row, r) =>
    row.map((ch, col) => ({ hex: fromOffset(col, r), terrain: LEGEND[ch] })),
  );
  const formations = (small ? TUTORIAL_FLEET : SHATTERED_FLEET).map(([id, archetype, col, row]) => {
    const { q, r } = fromOffset(col, row);
    const f = formation(id, id.startsWith('k') ? 'kryn' : 'concordance', archetype, q, r);
    if (small && TUTORIAL_NAMES[id]) f.name = TUTORIAL_NAMES[id];
    if (f.isAssaultCapable) {
      f.speed = small ? 1 : 2;
      f.hull = f.maxHull = 200;
      f.shields = f.maxShields = small ? 60 : 80;
    }
    return f;
  });

  return {
    schemaVersion: 2,
    gameId: `${scenarioId}-${seed >>> 0}`,
    scenarioId,
    seed: seed >>> 0,
    rngState: seed >>> 0 || 1,
    phase: 'campaign_setup',
    round: 1,
    activeFormationId: null,
    campaign: { ...DEFAULT_CAMPAIGN },
    preparations: [],
    formations,
    terrain,
    deploymentZones: terrain
      .filter(
        (_, i) =>
          i % width <= (small ? 2 : 4) && ['open_sea', 'rough_sea'].includes(terrain[i].terrain),
      )
      .map((t) => t.hex),
    width,
    height,
    objectives: [
      {
        id: 'corridor',
        label: 'Hold the insertion corridor open for 2 rounds',
        complete: false,
        progress: 0,
        required: 2,
      },
      {
        id: 'escort',
        label: 'Bring the assault transport to the golden approach',
        complete: false,
        progress: 0,
        required: 1,
      },
      {
        id: 'battery',
        label: 'Silence a coastal battery',
        complete: false,
        progress: 0,
        required: 1,
      },
      {
        id: 'command',
        label: 'Cripple the Concordance flagship',
        complete: false,
        progress: 0,
        required: 1,
      },
    ],
    eventLog: [],
    commands: [],
    pendingEncounter: null,
    appliedOperationResolutionIds: [],
    operations: [],
    specialOperationsRemaining: 2,
    outcome: null,
    settings: {
      difficulty: 'standard',
      operationBudget: 2,
      maxRounds: small ? 12 : 16,
      fog: true,
      showIntent: false,
      shiftingIslands: false,
    },
    defenseCharges: 2,
    routeOpenRounds: 0,
    reservesRound: 4,
    reservesArrived: false,
    revealRounds: 0,
    paused: false,
    storyEvent: 'Next round: volcanic ash. Shots beyond 3 hexes take −2.',
    initialKryn: formations.filter((f) => f.faction === 'kryn').length,
    wind: small ? 4 : 0,
    windNext: ((small ? 4 : 0) + [5, 0, 1][seed % 3]) % 6,
    sites: (small ? TUTORIAL_SITES : SHATTERED_SITES).map(([kind, col, row], i) => ({
      id: `site-${i + 1}`,
      kind,
      hex: fromOffset(col, row),
      state: 'open',
    })),
    crew: STATION_IDS.map((station) => ({ station, name: '', usedRound: 0 })),
    setupApplied: false,
  };
}
