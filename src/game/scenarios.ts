import { Campaign, Formation, GameState, Preparation, Weapon } from './types';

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
    effect: 'Expand deployment by two columns; operations gain +3 hex trigger range.',
  },
  aeorian_exploitation: {
    label: 'Aeorian exploitation',
    effect:
      'Saved minds with a liberated Crucible: 2 extra disruption charges on each Kryn ship. Otherwise Ruhl grants 1 charge per ship.',
  },
};

export const PROVENANCE =
  'Playable tactical abstraction of the Shattered Teeth. Island placement, fleet counts, and ship specifications are provisional game-design assumptions pending canonical map/ORBAT integration.';

export function formation(
  id: string,
  faction: 'kryn' | 'concordance',
  archetype: string,
  q: number,
  r: number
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
  const labels: Record<string, string> = {
    line: 'Line squadron',
    interceptor: 'Interceptor',
    ward: 'Ward frigate',
    transport: 'Assault transport',
    hunter: 'Hunter',
    interdictor: 'Interdiction vessel',
    command: 'Command vessel',
    battery: 'Coastal battery',
  };
  return {
    id,
    name: `${faction === 'kryn' ? 'Kryn' : 'Concordance'} ${labels[archetype]} ${id.split('-').at(-1)}`,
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

export function createGame(
  scenarioId: 'tutorial' | 'shattered' = 'tutorial',
  seed = 1327
): GameState {
  const small = scenarioId === 'tutorial';
  // Expanded ~3x playable campaign sea: 52x38 (1,976 hexes vs. prior 30x22 = 660 hexes)
  const width = small ? 10 : 52;
  const height = small ? 10 : 38;
  const terrain: GameState['terrain'] = [];

  // Rich Shattered Teeth volcanic archipelago clusters distributed across the full 52x38 sea
  const islandClusters: [number, number, number][] = small
    ? [
        [4, 2, 1],
        [5, 7, 1],
      ]
    : [
        // Western outer volcanic guard
        [9, 6, 2],
        [10, 15, 2],
        [9, 26, 2],
        [11, 33, 2],
        // West-central straits & atolls
        [16, 4, 2],
        [17, 11, 2],
        [16, 22, 2],
        [18, 31, 2],
        // Heart of the Shattered Teeth (monumental central calderas & sunken citadels)
        [24, 7, 2],
        [24, 17, 3],
        [24, 25, 2],
        [26, 34, 2],
        // East-central channels & ambush crags
        [33, 5, 2],
        [34, 14, 2],
        [33, 23, 2],
        [34, 32, 2],
        // Inner Meridian Approach bastions
        [41, 8, 2],
        [42, 30, 2],
      ];

  for (let q = 0; q < width; q++) {
    for (let r = 0; r < height; r++) {
      let t: GameState['terrain'][number]['terrain'] = 'open_sea';
      if (
        islandClusters.some(
          ([x, y, rad]) => Math.abs(q - x) + Math.abs(r - y) < rad
        )
      ) {
        t = 'volcanic_island';
      } else if (
        !small &&
        ((q === 13 && r >= 18 && r <= 20) ||
          (q === 14 && r >= 7 && r <= 9) ||
          (q === 20 && r >= 13 && r <= 15) ||
          (q === 20 && r >= 27 && r <= 29) ||
          (q === 28 && r >= 9 && r <= 11) ||
          (q === 29 && r >= 21 && r <= 23) ||
          (q === 36 && r >= 17 && r <= 19) ||
          (q === 37 && r >= 26 && r <= 28) ||
          (q === 44 && r >= 5 && r <= 7))
      ) {
        t = 'reef';
      } else if (
        (small && q === Math.floor(width / 2) && r === Math.floor(height / 2)) ||
        (!small &&
          ((q === 15 && r === 16) ||
            (q === 21 && r === 11) ||
            (q === 28 && r === 26) ||
            (q === 35 && r === 11) ||
            (q === 38 && r === 22)))
      ) {
        t = 'arcane_storm';
      } else if (
        (small && q === Math.floor(width / 2) - 1 && r < 2) ||
        (!small &&
          ((q === 12 && r >= 2 && r <= 4) ||
            (q === 19 && r >= 18 && r <= 20) ||
            (q === 22 && r >= 31 && r <= 33) ||
            (q === 29 && r >= 4 && r <= 6) ||
            (q === 30 && r >= 15 && r <= 17) ||
            (q === 39 && r >= 13 && r <= 15) ||
            (q === 43 && r >= 21 && r <= 23)))
      ) {
        t = 'rough_sea';
      } else if (
        (small && q === Math.floor(width / 2) && r === 3) ||
        (!small &&
          ((q === 14 && r === 13) ||
            (q === 21 && r === 19) ||
            (q === 28 && r === 17) ||
            (q === 35 && r === 21) ||
            (q === 41 && r === 16)))
      ) {
        t = 'narrow_channel';
      }

      if (
        small
          ? q === width - 1 && r >= Math.floor(height / 2) - 1 && r <= Math.floor(height / 2) + 1
          : q === width - 1 && r >= Math.floor(height / 2) - 4 && r <= Math.floor(height / 2) + 4
      ) {
        t = 'astrolabe_perimeter';
      }

      terrain.push({ hex: { q, r }, terrain: t });
    }
  }

  const formations: Formation[] = small
    ? [
        formation('k-1', 'kryn', 'line', 1, 3),
        formation('k-2', 'kryn', 'ward', 1, 5),
        formation('k-3', 'kryn', 'transport', 0, 4),
        formation('c-1', 'concordance', 'line', 6, 3),
        formation('c-2', 'concordance', 'hunter', 7, 6),
        formation('c-3', 'concordance', 'command', 8, 4),
        formation('c-4', 'concordance', 'battery', 6, 1),
      ]
    : [
        formation('k-1', 'kryn', 'line', 3, 12),
        formation('k-2', 'kryn', 'line', 3, 25),
        formation('k-3', 'kryn', 'interceptor', 4, 9),
        formation('k-4', 'kryn', 'ward', 3, 16),
        formation('k-5', 'kryn', 'ward', 3, 21),
        formation('k-6', 'kryn', 'transport', 2, 19),
        formation('k-7', 'kryn', 'interceptor', 4, 28),
        formation('c-1', 'concordance', 'line', 27, 13),
        formation('c-2', 'concordance', 'line', 30, 19),
        formation('c-3', 'concordance', 'hunter', 27, 28),
        formation('c-4', 'concordance', 'interdictor', 42, 19),
        formation('c-5', 'concordance', 'command', 45, 19),
        formation('c-6', 'concordance', 'hunter', 31, 9),
        formation('c-7', 'concordance', 'line', 39, 25),
        formation('c-8', 'concordance', 'battery', 46, 11),
        formation('c-9', 'concordance', 'battery', 46, 27),
      ];

  if (!small) {
    formations
      .filter((f) => f.isAssaultCapable)
      .forEach((f) => {
        f.speed = 4;
        f.hull = 240;
        f.maxHull = 240;
        f.shields = 80;
        f.maxShields = 80;
      });
  }

  formations
    .filter((f) => f.static)
    .forEach((f) => {
      const tile = terrain.find(
        (t) => t.hex.q === f.position.q && t.hex.r === f.position.r
      );
      if (tile) tile.terrain = 'coastal_battery';
    });

  return {
    schemaVersion: 1,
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
        (t) =>
          t.hex.q <= (small ? 2 : 5) &&
          ['open_sea', 'rough_sea'].includes(t.terrain)
      )
      .map((t) => t.hex),
    width,
    height,
    objectives: [
      {
        id: 'corridor',
        label: 'Hold an open insertion corridor for 2 round ends',
        complete: false,
        progress: 0,
        required: 2,
      },
      {
        id: 'escort',
        label: 'Deliver the assault transport to a gold approach hex',
        complete: false,
        progress: 0,
        required: 1,
      },
      {
        id: 'battery',
        label: 'Neutralize a coastal battery',
        complete: false,
        progress: 0,
        required: 1,
      },
      {
        id: 'command',
        label: 'Neutralize the Concordance command vessel',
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
    storyEvent: 'Round 2: volcanic ash will reduce long-range accuracy.',
    initialKryn: formations.filter((f) => f.faction === 'kryn').length,
    setupApplied: false,
  };
}
