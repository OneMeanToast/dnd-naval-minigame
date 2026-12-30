import { writeFileSync } from 'node:fs';
import { recommend } from './ai';
import { MAX_AP, STATION_IDS } from './crew';
import { applyCommand, siteInReach } from './engine';
import { operationReason } from './operations';
import { createGame } from './scenarios';
import { Command, GameState } from './types';

/**
 * Plays whole battles headlessly to check the odds. "fleet" is the ships alone; "party" adds six
 * players rolling d20+5 at their stations and investigating anything they happen to sail past.
 */
const SEEDS = 20;
const apply = (s: GameState, c: Command) => {
  const r = applyCommand(s, c);
  if (r.error) throw Error(r.error);
  return r.state;
};
type Row = {
  scenario: 'tutorial' | 'shattered';
  table: 'fleet' | 'party';
  seed: number;
  outcome: string;
  rounds: number;
  krynSurvivors: number;
  discoveries: number;
};
const rows: Row[] = [];

function play(scenario: Row['scenario'], table: Row['table'], seed: number): Row {
  let dice = seed * 7919;
  const d20 = () => 1 + ((dice = (dice * 48271) % 2147483647) % 20);
  const roll = () => {
    const natural = d20();
    return { natural, total: natural + 5 };
  };
  let s = createGame(scenario, seed);
  s = apply(s, { type: 'ADVANCE_PHASE' });
  s = apply(s, {
    type: 'SELECT_PREPARATIONS',
    selections: ['reinforcement', 'arcane_sabotage', 'covert_infiltration'],
  });
  s = apply(s, { type: 'CONFIRM_WAR_COUNCIL' });
  s = apply(s, { type: 'START_BATTLE' });
  for (let step = 0; s.phase !== 'outcome' && step < 3000; step++) {
    const kryn = s.phase === 'battle_kryn_activation';
    if (kryn && s.specialOperationsRemaining > 0) {
      const op = ['break_the_ward', 'silence_the_guns'].find((id) => !operationReason(s, id));
      if (op) {
        s = apply(s, { type: 'LAUNCH_OPERATION', operationId: op });
        s = apply(s, {
          type: 'RESOLVE_OPERATION',
          resolutionId: s.pendingEncounter!.operationId,
          outcome: seed % 4 === 0 ? 'partial_success' : 'success',
        });
        continue;
      }
    }
    const f = s.formations.find((x) => x.id === s.activeFormationId);
    if (table === 'party' && kryn && f && f.ap > 0) {
      const useful = STATION_IDS.find(
        (id) =>
          s.crew.find((c) => c.station === id)!.usedRound < s.round &&
          ((id === 'captain' && f.ap < MAX_AP) ||
            (id === 'helm' && f.isAssaultCapable) ||
            (id === 'gunner' && f.archetype === 'line') ||
            (id === 'arcanist' && f.shields < f.maxShields - 15) ||
            (id === 'bosun' && f.hull < f.maxHull - 12)),
      );
      if (useful) {
        s = apply(s, { type: 'CREW_ACTION', station: useful, formationId: f.id, ...roll() });
        continue;
      }
      const site = siteInReach(s, f);
      if (site) {
        s = apply(s, { type: 'EXPLORE_SITE', formationId: f.id, siteId: site.id, ...roll() });
        continue;
      }
    }
    const choice = recommend(s);
    if (!choice) throw Error(`Stuck: ${scenario} ${seed} ${s.phase}`);
    s = apply(s, choice.command);
  }
  return {
    scenario,
    table,
    seed,
    outcome: s.outcome ?? 'stalled',
    rounds: s.round,
    krynSurvivors: s.formations.filter((f) => f.faction === 'kryn' && f.hull > 0).length,
    discoveries: s.sites.filter((x) => x.state !== 'open').length,
  };
}

const summary = [];
for (const scenario of ['tutorial', 'shattered'] as const)
  for (const table of ['fleet', 'party'] as const) {
    const r = Array.from({ length: SEEDS }, (_, i) => play(scenario, table, i + 1));
    rows.push(...r);
    const count = (o: string) => r.filter((x) => x.outcome === o).length;
    summary.push({
      scenario,
      table,
      decisive: count('decisive_victory'),
      partial: count('partial_victory'),
      withdrawal: count('withdrawal'),
      defeat: count('defeat'),
      stalled: count('stalled'),
      averageRounds: r.reduce((a, b) => a + b.rounds, 0) / SEEDS,
      averageKrynSurvivors: r.reduce((a, b) => a + b.krynSurvivors, 0) / SEEDS,
    });
  }
writeFileSync(
  'docs/balance-results.json',
  JSON.stringify(
    {
      method: `${SEEDS} seeds per row, utility bots on both sides, standard difficulty, reinforcement/sabotage/infiltration. Up to two operations are scripted as successes (partial every fourth seed). No DM overrides.`,
      summary,
      rows,
    },
    null,
    2,
  ),
);
console.table(summary);
