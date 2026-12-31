import { drawChart, PLANS, ScenarioId } from './archipelago';
import { STATION_IDS } from './crew';
import { DEFAULT_FLEETS, fleetSize, muster } from './fleets';
import { toOffset } from './hex';
import { Campaign, Faction, Fleet, GameState, Preparation, Tile } from './types';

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
    effect: 'Deploy four columns further east; operations gain +3 hex trigger range.',
  },
  aeorian_exploitation: {
    label: 'Aeorian exploitation',
    effect:
      'Saved minds with a liberated Crucible: 2 extra disruption charges on each Kryn ship. Otherwise Ruhl grants 1 charge per ship.',
  },
};

export const PROVENANCE =
  'Playable tactical abstraction of the Shattered Teeth. Islands are drawn from the seed; fleet counts and ship specifications are provisional game-design assumptions pending canonical map/ORBAT integration.';

export function createGame(
  scenarioId: ScenarioId = 'tutorial',
  seed = 1327,
  fleets: Record<Faction, Fleet> = DEFAULT_FLEETS[scenarioId],
): GameState {
  const { width, height, west } = PLANS[scenarioId];
  const large = scenarioId === 'shattered';
  const { terrain, sites } = drawChart(scenarioId, seed);
  const formations = muster(fleets, terrain, width, height, seed);
  const objective = (id: string, label: string, required = 1) => ({
    id,
    label,
    complete: false,
    progress: 0,
    required,
  });

  return {
    schemaVersion: 3,
    gameId: `${scenarioId}-${seed >>> 0}`,
    scenarioId,
    seed: seed >>> 0,
    rngState: seed >>> 0 || 1,
    phase: 'campaign_setup',
    round: 1,
    activeFormationId: null,
    campaign: { ...DEFAULT_CAMPAIGN },
    preparations: [],
    fleets: structuredClone(fleets),
    players: Array.from({ length: 8 }, (_, i) => ({
      slot: i + 1,
      name: '',
      bonus: 0,
      station: null,
    })),
    formations,
    terrain,
    deploymentZones: startLine(terrain, west - 1),
    width,
    height,
    objectives: [
      objective('corridor', 'Hold the insertion corridor open for 2 rounds', 2),
      objective('escort', 'Bring the assault transport to the golden approach'),
      ...(fleets.concordance.battery ? [objective('battery', 'Silence a coastal battery')] : []),
      ...(fleets.concordance.command
        ? [objective('command', 'Cripple the Concordance flagship')]
        : []),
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
      maxRounds: large ? 30 : 16,
      fog: true,
      showIntent: false,
      shiftingIslands: false,
      turnOrder: 'initiative',
    },
    defenseCharges: 2,
    routeOpenRounds: 0,
    reservesRound: 4,
    reservesArrived: false,
    revealRounds: 0,
    paused: false,
    storyEvent: 'Next round: volcanic ash. Shots beyond 3 hexes take −2.',
    initialKryn: fleetSize(fleets.kryn),
    wind: 0,
    windNext: [5, 0, 1][seed % 3],
    sites,
    crew: STATION_IDS.map((station) => ({ station, usedRound: 0 })),
    setupApplied: false,
  };
}
/** Open water no further east than the given column: where the Kryn may form up. */
export const startLine = (terrain: Tile[], lastCol: number) =>
  terrain
    .filter((t) => toOffset(t.hex).col <= lastCol && ['open_sea', 'rough_sea'].includes(t.terrain))
    .map((t) => t.hex);
