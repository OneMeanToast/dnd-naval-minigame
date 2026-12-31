import { EffectToken, Encounter, Formation, GameState, OperationOutcome } from './types';
import { distance } from './hex';
export const EFFECTS: EffectToken[] = [
  'enemy_command_disrupted',
  'coastal_defense_disabled',
  'friendly_reinforcement',
  'enemy_intelligence_revealed',
  'insertion_route_opened',
  'friendly_morale_restored',
  'enemy_shields_reduced',
];
export const OPERATIONS: Record<
  string,
  { title: string; objective: string; token: EffectToken; target: string; enemies: string[] }
> = {
  silence_the_guns: {
    title: 'Silence the guns',
    objective: 'Breach the battery and destroy its arcane focusing assembly.',
    token: 'coastal_defense_disabled',
    target: 'battery',
    enemies: ['Aeorian artillery guardians', 'Concordance marines'],
  },
  cut_the_head: {
    title: 'Cut the head',
    objective: 'Board the command vessel and sever its command relay.',
    token: 'enemy_command_disrupted',
    target: 'command',
    enemies: ['Concordance officers', 'Arcane sentinels'],
  },
  break_the_ward: {
    title: 'Break the ward',
    objective: 'Disable the perimeter projector to open an insertion route.',
    token: 'insertion_route_opened',
    target: 'interdictor',
    enemies: ['Ward technicians', 'Interdiction construct'],
  },
  rescue_the_lost: {
    title: 'Rescue the lost',
    objective: 'Extract Kryn survivors from a damaged vessel.',
    token: 'friendly_morale_restored',
    target: 'damaged',
    enemies: ['Concordance boarding team'],
  },
  steal_the_charts: {
    title: 'Steal the charts',
    objective: 'Recover the enemy navigation and deployment records.',
    token: 'enemy_intelligence_revealed',
    target: 'hunter',
    enemies: ['Cipher officer', 'Concordance guards'],
  },
  free_the_echoes: {
    title: 'Free the echoes',
    objective: 'Disconnect captive Aeorian consciousness from the relay.',
    token: 'enemy_shields_reduced',
    target: 'echoes',
    enemies: ['Mnemonic wardens', 'Relay guardians'],
  },
};
export function operationTarget(s: GameState, id: string) {
  const op = OPERATIONS[id];
  if (!op) return undefined;
  // With several candidates, the raid goes for whichever the fleet is closest to
  const kryn = s.formations.filter((f) => f.faction === 'kryn' && f.hull > 0);
  const reach = (f: Formation) => Math.min(...kryn.map((k) => distance(k.position, f.position)));
  const nearest = (test: (f: Formation) => boolean) =>
    s.formations.filter((f) => f.hull > 0 && test(f)).sort((a, b) => reach(a) - reach(b))[0];
  return (
    nearest((f) =>
      op.target === 'damaged'
        ? f.faction === 'kryn' && f.hull < f.maxHull
        : op.target === 'echoes'
          ? f.archetype === 'command'
          : f.archetype === op.target,
    ) ?? (id === 'break_the_ward' ? nearest((f) => f.static) : undefined)
  );
}
export function operationReason(s: GameState, id: string) {
  if (!s.phase.startsWith('battle_') || s.paused)
    return 'Operations require a running tactical activation.';
  if (s.specialOperationsRemaining <= 0) return 'No operation opportunities remain.';
  if (id === 'custom') return null;
  if (!OPERATIONS[id]) return 'Unknown operation.';
  if (s.operations.some((o) => o.type === id)) return 'This opportunity has already been resolved.';
  if (id === 'free_the_echoes' && s.campaign.collectiveStatus !== 'captive')
    return 'Only available while the Aeorian minds are captive.';
  const target = operationTarget(s, id);
  if (!target) return 'No eligible surviving target.';
  if (
    id !== 'rescue_the_lost' &&
    !s.formations.some(
      (f) =>
        f.faction === 'kryn' &&
        f.hull > 0 &&
        distance(f.position, target.position) <=
          5 + (s.preparations.includes('covert_infiltration') ? 3 : 0),
    )
  )
    return 'Bring a Kryn formation within operation range (5 hexes; 8 with infiltration).';
  return null;
}
export function makeEncounter(
  s: GameState,
  id: string,
  custom?: { title: string; description: string; tokens: EffectToken[] },
): Encounter {
  const op = OPERATIONS[id];
  const tokens = custom?.tokens ?? [op.token];
  const target = operationTarget(s, id);
  return {
    schemaVersion: 1,
    operationId: `${s.gameId}-operation-${s.operations.length + 1}`,
    operationType: id,
    title: custom?.title ?? op.title,
    context:
      custom?.description ??
      `Round ${s.round}: the Kryn fleet needs an opening toward the Meridian Astrolabe.`,
    strategicRound: s.round,
    targetFormationId: target?.id,
    suggestedDurationMinutes: 15,
    encounterObjective: custom?.description ?? op.objective,
    suggestedEnemies: op?.enemies ?? ['DM-selected opposition'],
    hazards: ['Unstable arcane conduits', 'Storm-tossed footing'],
    successCriteria: ['Complete the objective and extract within the agreed encounter window.'],
    failureConsequences: [
      'Opportunity is spent. Nearest surviving Kryn formation loses 10 hull; no imposed PC fate.',
    ],
    allowedOutcomes: ['success', 'partial_success', 'failure', 'aborted'],
    outcomeEffects: {
      success: tokens.map((token) => ({ token, amount: 3 })),
      partial_success: tokens.map((token) => ({ token, amount: 1 })),
      failure: [],
      aborted: [],
    },
    priorPhase: s.phase,
  };
}
export function effectPreview(e: Encounter, outcome: OperationOutcome) {
  if (outcome === 'aborted')
    return 'Resume with no strategic effect. The operation opportunity remains spent.';
  if (outcome === 'failure') return e.failureConsequences.join(' ');
  return e.outcomeEffects[outcome]
    .map(
      (x) =>
        ({
          enemy_command_disrupted: `Enemy command disabled for ${x.amount} rounds; reserves delayed ${x.amount} rounds.`,
          coastal_defense_disabled: `Target battery disabled for ${x.amount} rounds.`,
          friendly_reinforcement: `Surviving Kryn formations recover ${x.amount * 10} hull.`,
          enemy_intelligence_revealed: `Reveal all enemy assets for ${x.amount} rounds.`,
          insertion_route_opened: `Open the route for ${x.amount} round ends and remove ${x.amount} defense charges.`,
          friendly_morale_restored: `All Kryn formations recover ${x.amount * 10} morale and ${x.amount * 5} hull.`,
          enemy_shields_reduced: `All enemy shields lose ${x.amount * 10}; gain ${x.amount} rounds of intelligence.`,
        })[x.token],
    )
    .join(' ');
}
export function briefMarkdown(e: Encounter) {
  return `# ${e.title}\n\n${e.context}\n\nObjective: ${e.encounterObjective}\nTarget: ${e.targetFormationId ?? 'DM selected'}\nSuggested duration: ${e.suggestedDurationMinutes} minutes\n\nOpposition: ${e.suggestedEnemies.join(', ')}\nHazards: ${e.hazards.join(', ')}\n\n${e.allowedOutcomes.map((o) => `## ${o}\n${effectPreview(e, o)}`).join('\n\n')}\n\nNaval clock is paused. Use existing Foundry actors/scenes. Return here to confirm one outcome. No Foundry API connection required.`;
}
