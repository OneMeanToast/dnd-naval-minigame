import { z } from 'zod';
import { Command, GameState } from './types';
import { createGame, PREPARATIONS } from './scenarios';
import { applyCommand } from './engine';
import { SITES } from './sites';
import { STATIONS } from './crew';
import { MOST_PER_CLASS } from './fleets';
const int = z.number().int().finite();
const hex = z.object({ q: int.min(-100).max(200), r: int.min(0).max(100) }).strict();
const id = z.string().min(1).max(200);
const text = z.string().max(20000);
const facing = int.min(0).max(5);
const campaign = z
  .object({
    crucibleStatus: z.enum(['destroyed', 'liberated', 'operational']),
    collectiveStatus: z.enum(['saved', 'lost', 'captive']),
    aerenyaStatus: z.enum(['allied', 'with_khedrisil', 'unavailable']),
    khedrisilPosture: z.enum(['disrupted', 'prepared', 'fixated_on_aerenya', 'severely_weakened']),
    narrativeNotes: text,
    allowContradictoryStates: z.boolean(),
  })
  .partial()
  .strict();
const status = z.enum([
  'burning',
  'slowed',
  'warded',
  'interdicted',
  'exposed',
  'disabled',
  'veiled',
  'swift',
  'aimed',
]);
const station = z.enum(['captain', 'helm', 'gunner', 'arcanist', 'bosun', 'lookout']);
const slot = int.min(1).max(8);
const faction = z.enum(['kryn', 'concordance']);
const archetype = z.enum([
  'transport',
  'line',
  'ward',
  'interceptor',
  'command',
  'interdictor',
  'hunter',
  'battery',
]);
const outcome = z.enum(['decisive_victory', 'partial_victory', 'withdrawal', 'defeat']);
const token = z.enum([
  'enemy_command_disrupted',
  'coastal_defense_disabled',
  'friendly_reinforcement',
  'enemy_intelligence_revealed',
  'insertion_route_opened',
  'friendly_morale_restored',
  'enemy_shields_reduced',
]);
const simple = [
  'ADVANCE_PHASE',
  'BACK_TO_CAMPAIGN',
  'CONFIRM_WAR_COUNCIL',
  'RESET_COUNCIL',
  'AUTO_DEPLOY',
  'START_BATTLE',
  'END_ACTIVATION',
  'TOGGLE_PAUSE',
  'WITHDRAW',
] as const;
const commandSchema = z.union([
  ...simple.map((type) => z.object({ type: z.literal(type) }).strict()),
  z.object({ type: z.literal('SET_CAMPAIGN'), patch: campaign }).strict(),
  z
    .object({
      type: z.literal('SET_SETTINGS'),
      patch: z
        .object({
          difficulty: z.enum(['story', 'standard', 'hard']),
          operationBudget: int.min(0).max(99),
          maxRounds: int.min(4).max(60),
          fog: z.boolean(),
          showIntent: z.boolean(),
          shiftingIslands: z.boolean(),
          turnOrder: z.enum(['initiative', 'sides']),
        })
        .partial()
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal('SELECT_PREPARATIONS'),
      selections: z
        .array(
          z.enum([
            'intelligence',
            'reinforcement',
            'arcane_sabotage',
            'covert_infiltration',
            'aeorian_exploitation',
          ]),
        )
        .max(3),
    })
    .strict(),
  z
    .object({
      type: z.literal('EXPLORE_SITE'),
      formationId: id,
      siteId: id,
      total: int.min(-20).max(99),
      natural: int.min(1).max(20).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('CREW_ACTION'),
      station,
      formationId: id,
      total: int.min(-20).max(99),
      natural: int.min(1).max(20).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('SET_FLEET'),
      faction,
      fleet: z.partialRecord(archetype, int.min(0).max(MOST_PER_CLASS)),
    })
    .strict(),
  z
    .object({
      type: z.literal('SET_PLAYER'),
      slot,
      patch: z
        .object({
          name: z.string().max(200),
          bonus: int.min(-10).max(30),
          station: station.nullable(),
        })
        .partial()
        .strict(),
    })
    .strict(),
  z.object({ type: z.literal('ASSIGN'), formationId: id, slot: slot.nullable() }).strict(),
  z
    .object({
      type: z.literal('SET_INITIATIVE'),
      slot: slot.optional(),
      formationId: id.optional(),
      total: int.min(-20).max(99),
    })
    .strict(),
  z.object({ type: z.literal('WAIT'), formationId: id }).strict(),
  z.object({ type: z.literal('REINFORCE'), faction, archetype, at: hex.optional() }).strict(),
  z.object({ type: z.literal('DEPLOY'), formationId: id, to: hex, facing }).strict(),
  z.object({ type: z.literal('ACTIVATE'), formationId: id }).strict(),
  z
    .object({ type: z.literal('MOVE'), formationId: id, path: z.array(hex).min(1).max(20) })
    .strict(),
  z
    .object({
      type: z.literal('TURN'),
      formationId: id,
      direction: z.union([z.literal(-1), z.literal(1)]),
    })
    .strict(),
  z.object({ type: z.literal('FIRE'), formationId: id, weaponId: id, targetId: id }).strict(),
  z
    .object({
      type: z.literal('USE_ABILITY'),
      formationId: id,
      abilityId: z.enum([
        'repair',
        'brace',
        'ward_screen',
        'disruption_pulse',
        'storm_veil',
        'aether_lance',
        'emergency_translation',
      ]),
      target: z.union([id, hex]).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('LAUNCH_OPERATION'),
      operationId: id,
      targetId: id.optional(),
      custom: z
        .object({ title: id, description: text, tokens: z.array(token).min(1).max(2) })
        .strict()
        .optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('RESOLVE_OPERATION'),
      resolutionId: id,
      outcome: z.enum(['success', 'partial_success', 'failure', 'aborted']),
      notes: text.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('DM_OVERRIDE'),
      change: z
        .object({
          reason: id,
          formationId: id.optional(),
          hull: int.min(0).max(999).optional(),
          shields: int.min(0).max(999).optional(),
          morale: int.min(0).max(100).optional(),
          position: hex.optional(),
          status: z.object({ kind: status, rounds: int.min(1).max(99) }).optional(),
          removeStatus: status.optional(),
          objectiveId: id.optional(),
          campaign: campaign.optional(),
          outcome: outcome.optional(),
        })
        .strict(),
    })
    .strict(),
  z.object({ type: z.literal('SHIFT_ISLANDS'), reason: text.optional() }).strict(),
]);
const envelope = z
  .object({
    schemaVersion: z.literal(3),
    scenarioId: z.enum(['tutorial', 'shattered']),
    seed: int.min(0).max(4294967295),
    commands: z.array(commandSchema).max(10000),
  })
  .passthrough();
export function replay(scenario: 'tutorial' | 'shattered', seed: number, commands: Command[]) {
  let s = createGame(scenario, seed);
  for (const [i, c] of commands.entries()) {
    const r = applyCommand(s, c);
    if (r.error) throw Error(`Save command ${i + 1} is invalid: ${r.error}`);
    s = r.state;
  }
  return s;
}
export function parseSave(raw: string): GameState {
  if (raw.length > 15_000_000) throw Error('Save is too large (15 MB maximum).');
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw Error('This is not valid JSON. Choose an exported battle save.');
  }
  const result = envelope.safeParse(data);
  if (!result.success)
    throw Error(
      'Unsupported or corrupt save. This edition reads version 3 saves; earlier battles were fought on a much smaller sea chart and cannot be carried over.',
    );
  const s = replay(result.data.scenarioId, result.data.seed, result.data.commands as Command[]);
  if (
    'formations' in result.data &&
    JSON.stringify(result.data.formations) !== JSON.stringify(s.formations)
  )
    throw Error('Save state does not match its command history. Import an unmodified export.');
  return s;
}
export const serialize = (s: GameState) => JSON.stringify(s, null, 2);
/** Orders are the whole story: replaying them rebuilds the battle, so saves stay small. */
export const saveFile = (s: GameState) =>
  JSON.stringify({
    schemaVersion: s.schemaVersion,
    scenarioId: s.scenarioId,
    seed: s.seed,
    round: s.round,
    formations: s.formations,
    commands: s.commands,
  });
export function outcomeReport(s: GameState) {
  return {
    schemaVersion: 3,
    players: s.players
      .filter((p) => p.name)
      .map((p) => ({
        name: p.name,
        station: p.station,
        ships: s.formations.filter((f) => f.captain === p.slot).map((f) => f.name),
      })),
    discoveries: s.sites
      .filter((x) => x.state !== 'open')
      .map((x) => ({ name: SITES[x.kind].name, result: x.state })),
    outcome: s.outcome,
    seed: s.seed,
    scenario: s.scenarioId,
    campaign: s.campaign,
    preparations: s.preparations,
    preparationEffects: s.preparations.map((p) => ({ id: p, ...PREPARATIONS[p] })),
    capturedAssets: s.operations
      .filter(
        (o) => o.type === 'steal_the_charts' && ['success', 'partial_success'].includes(o.outcome),
      )
      .map((o) => ({ asset: 'Concordance navigation intelligence', operationId: o.id })),
    objectives: s.objectives,
    operations: s.operations,
    survivors: s.formations
      .filter((f) => f.hull > 0)
      .map((f) => ({
        id: f.id,
        name: f.name,
        faction: f.faction,
        hull: f.hull,
        shields: f.shields,
        morale: f.morale,
      })),
    losses: s.formations
      .filter((f) => f.hull <= 0)
      .map((f) => ({ id: f.id, name: f.name, faction: f.faction })),
    disabledDefenses: s.formations
      .filter(
        (f) => f.static && (f.hull <= 0 || f.statusEffects.some((e) => e.kind === 'disabled')),
      )
      .map((f) => f.id),
    insertionAdvantage:
      s.outcome === 'decisive_victory'
        ? ['Secure insertion corridor', 'Surviving fleet can support extraction']
        : s.outcome === 'partial_victory'
          ? ['Party insertion achieved']
          : [],
    insertionComplication:
      s.outcome === 'partial_victory'
        ? ['Contested approach; reduced naval support']
        : s.outcome === 'defeat' || s.outcome === 'withdrawal'
          ? ['Insertion requires another plan']
          : [],
    dungeonSuggestions: {
      requiresDMApproval: true,
      conditions:
        s.outcome === 'decisive_victory'
          ? ['Consider one safe staging area at the dungeon approach.']
          : s.outcome === 'partial_victory'
            ? ['Consider a contested landing or expended supplies.']
            : ['Resolve a new approach in D&D; no character fate is inferred.'],
    },
    audit: s.eventLog.filter((e) => e.kind === 'override'),
    eventLog: s.eventLog,
  };
}
export function summary(s: GameState) {
  const r = outcomeReport(s);
  return `BATTLE FOR THE SHATTERED TEETH\n${(s.outcome ?? 'in progress').replaceAll('_', ' ')} — round ${s.round} — seed ${s.seed}\n\nKryn survivors: ${r.survivors.filter((f) => f.faction === 'kryn').length}/${s.initialKryn}\nLosses: ${r.losses.map((f) => f.name).join(', ') || 'none'}\nObjectives: ${s.objectives.map((o) => `${o.label}: ${o.complete ? 'complete' : `${o.progress}/${o.required}`}`).join('; ')}\nPreparations: ${s.preparations.join(', ')}\nOperations: ${s.operations.map((o) => `${o.type}: ${o.outcome}`).join('; ') || 'none'}\nDiscoveries: ${r.discoveries.map((d) => `${d.name}: ${d.result}`).join('; ') || 'none'}\nPlayers: ${
    r.players
      .map((p) => {
        const roles = [...p.ships, ...(p.station ? [STATIONS[p.station].label] : [])];
        return `${p.name} (${roles.join(', ') || 'no post'})`;
      })
      .join('; ') || 'not recorded'
  }\nCampaign: ${JSON.stringify(s.campaign)}\n\nAdvantages: ${r.insertionAdvantage.join('; ') || 'none'}\nComplications: ${r.insertionComplication.join('; ') || 'none'}\nSuggested dungeon conditions — DM approval required: ${r.dungeonSuggestions.conditions.join('; ')}\n\nDM interventions: ${r.audit.map((e) => e.message).join('\n') || 'none'}`;
}
