export type Hex = { q: number; r: number };
export type Faction = 'kryn' | 'concordance';
export type Archetype =
  'transport' | 'line' | 'ward' | 'interceptor' | 'command' | 'interdictor' | 'hunter' | 'battery';
/** How many ships of each class a side brings. */
export type Fleet = Partial<Record<Archetype, number>>;
/** One of up to eight people at the table. A seat with no name is empty. */
export type Player = {
  slot: number;
  name: string;
  /** Added to the d20 when initiative is rolled for this player. */
  bonus: number;
  /** The crew station this player also works, if any. */
  station: Station | null;
};
export type Phase =
  | 'campaign_setup'
  | 'war_council'
  | 'deployment'
  | 'battle_kryn_activation'
  | 'battle_concordance_activation'
  | 'encounter_paused'
  | 'outcome';
export type Preparation =
  | 'intelligence'
  | 'reinforcement'
  | 'arcane_sabotage'
  | 'covert_infiltration'
  | 'aeorian_exploitation';
export type Terrain =
  | 'open_sea'
  | 'rough_sea'
  | 'reef'
  | 'volcanic_island'
  | 'narrow_channel'
  | 'arcane_storm'
  | 'coastal_battery'
  | 'astrolabe_perimeter';
/** `charted` is set once a Kryn vessel has had eyes on the hex; it never changes back. */
export type Tile = { hex: Hex; terrain: Terrain; charted?: boolean };
export type SiteKind =
  'derelict' | 'castaways' | 'leyline' | 'obelisk' | 'cove' | 'leviathan' | 'lighthouse';
export type Site = {
  id: string;
  kind: SiteKind;
  hex: Hex;
  state: 'open' | 'success' | 'failure';
};
export type Station = 'captain' | 'helm' | 'gunner' | 'arcanist' | 'bosun' | 'lookout';
/** usedRound is the last round this station acted. Whoever works it is on the player's own seat. */
export type CrewSeat = { station: Station; usedRound: number };
export type StatusKind =
  | 'burning'
  | 'slowed'
  | 'warded'
  | 'interdicted'
  | 'exposed'
  | 'disabled'
  | 'veiled'
  | 'swift'
  | 'aimed';
export type Status = { kind: StatusKind; rounds: number };
export type Campaign = {
  crucibleStatus: 'destroyed' | 'liberated' | 'operational';
  collectiveStatus: 'saved' | 'lost' | 'captive';
  aerenyaStatus: 'allied' | 'with_khedrisil' | 'unavailable';
  khedrisilPosture: 'disrupted' | 'prepared' | 'fixated_on_aerenya' | 'severely_weakened';
  narrativeNotes: string;
  allowContradictoryStates: boolean;
};
export type Weapon = {
  id: string;
  label: string;
  arc: 'port' | 'starboard' | 'bow' | 'all';
  minRange: number;
  maxRange: number;
  accuracy: number;
  dice: number;
  sides: number;
  bonus: number;
  cooldown: number;
};
export type Formation = {
  id: string;
  name: string;
  faction: Faction;
  archetype: Archetype;
  position: Hex;
  /** Where the ship first took station. Concordance ships guard the water around it. */
  post: Hex;
  facing: number;
  /** Slot of the player who commands this ship, or null for the DM. */
  captain: number | null;
  initiative: number;
  hull: number;
  maxHull: number;
  shields: number;
  maxShields: number;
  morale: number;
  speed: number;
  defense: number;
  ap: number;
  activatedThisRound: boolean;
  weapons: Weapon[];
  statusEffects: Status[];
  abilityCharges: Record<string, number>;
  cooldowns: Record<string, number>;
  fired: string[];
  isAssaultCapable: boolean;
  static: boolean;
  model: 'sail' | 'angular' | 'battery';
};
export type EffectToken =
  | 'enemy_command_disrupted'
  | 'coastal_defense_disabled'
  | 'friendly_reinforcement'
  | 'enemy_intelligence_revealed'
  | 'insertion_route_opened'
  | 'friendly_morale_restored'
  | 'enemy_shields_reduced';
export type OperationOutcome = 'success' | 'partial_success' | 'failure' | 'aborted';
export type Effect = { token: EffectToken; amount: number };
export type Encounter = {
  schemaVersion: 1;
  operationId: string;
  operationType: string;
  title: string;
  context: string;
  strategicRound: number;
  targetFormationId?: string;
  suggestedDurationMinutes: number;
  encounterObjective: string;
  suggestedEnemies: string[];
  hazards: string[];
  successCriteria: string[];
  failureConsequences: string[];
  allowedOutcomes: OperationOutcome[];
  outcomeEffects: Record<OperationOutcome, Effect[]>;
  priorPhase: Phase;
};
export type BattleOutcome = 'decisive_victory' | 'partial_victory' | 'withdrawal' | 'defeat';
export type Event = {
  id: number;
  round: number;
  message: string;
  /** True when the Kryn could not have seen this happen. Only the DM's log shows it. */
  secret?: boolean;
  kind: 'action' | 'combat' | 'story' | 'override' | 'operation' | 'crew';
};
export type Settings = {
  difficulty: 'story' | 'standard' | 'hard';
  operationBudget: number;
  maxRounds: number;
  fog: boolean;
  showIntent: boolean;
  shiftingIslands?: boolean;
  /** 'initiative': every ship acts on its own count. 'sides': the fleets alternate, one ship each. */
  turnOrder: 'initiative' | 'sides';
};
export type Objective = {
  id: string;
  label: string;
  complete: boolean;
  progress: number;
  required: number;
};
export type GameState = {
  schemaVersion: 3;
  gameId: string;
  scenarioId: 'tutorial' | 'shattered';
  seed: number;
  rngState: number;
  phase: Phase;
  round: number;
  activeFormationId: string | null;
  campaign: Campaign;
  preparations: Preparation[];
  fleets: Record<Faction, Fleet>;
  players: Player[];
  formations: Formation[];
  terrain: Tile[];
  deploymentZones: Hex[];
  width: number;
  height: number;
  objectives: Objective[];
  eventLog: Event[];
  commands: Command[];
  pendingEncounter: Encounter | null;
  appliedOperationResolutionIds: string[];
  operations: { id: string; type: string; outcome: OperationOutcome; notes: string }[];
  specialOperationsRemaining: number;
  outcome: BattleOutcome | null;
  settings: Settings;
  defenseCharges: number;
  routeOpenRounds: number;
  reservesRound: number;
  reservesArrived: boolean;
  revealRounds: number;
  paused: boolean;
  storyEvent: string;
  initialKryn: number;
  /** Direction (0-5) the wind blows toward, and next round's telegraphed direction. */
  wind: number;
  windNext: number;
  sites: Site[];
  crew: CrewSeat[];
  setupApplied: boolean;
  lastError?: string;
};
export type Override = {
  reason: string;
  formationId?: string;
  hull?: number;
  shields?: number;
  morale?: number;
  position?: Hex;
  status?: Status;
  removeStatus?: StatusKind;
  objectiveId?: string;
  campaign?: Partial<Campaign>;
  outcome?: BattleOutcome;
};
export type Command =
  | { type: 'SET_CAMPAIGN'; patch: Partial<Campaign> }
  | { type: 'SET_SETTINGS'; patch: Partial<Settings> }
  | { type: 'ADVANCE_PHASE' }
  | { type: 'SELECT_PREPARATIONS'; selections: Preparation[] }
  | { type: 'CONFIRM_WAR_COUNCIL' }
  | { type: 'RESET_COUNCIL' }
  | { type: 'DEPLOY'; formationId: string; to: Hex; facing: number }
  | { type: 'AUTO_DEPLOY' }
  | { type: 'START_BATTLE' }
  | { type: 'ACTIVATE'; formationId: string }
  | { type: 'MOVE'; formationId: string; path: Hex[] }
  | { type: 'TURN'; formationId: string; direction: -1 | 1 }
  | { type: 'FIRE'; formationId: string; weaponId: string; targetId: string }
  | { type: 'USE_ABILITY'; formationId: string; abilityId: string; target?: string | Hex }
  | { type: 'EXPLORE_SITE'; formationId: string; siteId: string; total: number; natural?: number }
  | {
      type: 'CREW_ACTION';
      station: Station;
      formationId: string;
      total: number;
      natural?: number;
    }
  | { type: 'SET_FLEET'; faction: Faction; fleet: Fleet }
  | { type: 'BACK_TO_CAMPAIGN' }
  | { type: 'SET_PLAYER'; slot: number; patch: Partial<Omit<Player, 'slot'>> }
  | { type: 'ASSIGN'; formationId: string; slot: number | null }
  /** Type in a rolled total. A player's roll covers every ship they command. */
  | { type: 'SET_INITIATIVE'; slot?: number; formationId?: string; total: number }
  | { type: 'WAIT'; formationId: string }
  | { type: 'REINFORCE'; faction: Faction; archetype: Archetype; at?: Hex }
  | { type: 'END_ACTIVATION' }
  | {
      type: 'LAUNCH_OPERATION';
      operationId: string;
      targetId?: string;
      custom?: { title: string; description: string; tokens: EffectToken[] };
    }
  | { type: 'RESOLVE_OPERATION'; resolutionId: string; outcome: OperationOutcome; notes?: string }
  | { type: 'DM_OVERRIDE'; change: Override }
  | { type: 'SHIFT_ISLANDS'; reason?: string }
  | { type: 'TOGGLE_PAUSE' }
  | { type: 'WITHDRAW' };
