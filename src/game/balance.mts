import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { recommend } from './ai';
import { MAX_AP, STATION_IDS } from './crew';
import { applyCommand, siteInReach } from './engine';
import { operationReason } from './operations';
import { createGame } from './scenarios';
import { Command, GameState } from './types';

/**
 * Plays whole battles headlessly to check the odds. "fleet" is the ships alone; "party" adds six
 * stations rolling d20+5 and investigating anything they happen to sail past.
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
  for (let step = 0; s.phase !== 'outcome' && step < 12000; step++) {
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

type Table = Row['table'];
const summarize = (scenario: Row['scenario'], table: Table, r: Row[]) => {
  const count = (o: string) => r.filter((x) => x.outcome === o).length;
  const mean = (of: (x: Row) => number) => r.reduce((a, b) => a + of(b), 0) / r.length;
  return {
    scenario,
    table,
    decisive: count('decisive_victory'),
    partial: count('partial_victory'),
    withdrawal: count('withdrawal'),
    defeat: count('defeat'),
    stalled: count('stalled'),
    averageRounds: mean((x) => x.rounds),
    averageKrynSurvivors: mean((x) => x.krynSurvivors),
  };
};

/** Each slice of seeds is played in its own process, since whole battles take a second or so. */
const [, self, scenario, table, from, to] = process.argv;
if (scenario) {
  const rows: Row[] = [];
  for (let seed = Number(from); seed <= Number(to); seed++)
    rows.push(play(scenario as Row['scenario'], table as Table, seed));
  process.stdout.write(JSON.stringify(rows));
} else {
  const run = promisify(execFile);
  const slice = SEEDS / 2;
  const groups = (['tutorial', 'shattered'] as const).flatMap((sc) =>
    (['fleet', 'party'] as const).map((tb) => [sc, tb] as const),
  );
  const results = await Promise.all(
    groups.map(async ([sc, tb]) => {
      const parts = await Promise.all(
        [0, 1].map((i) =>
          run(
            process.execPath,
            ['--import', 'tsx', self, sc, tb, `${i * slice + 1}`, `${(i + 1) * slice}`],
            { maxBuffer: 1e8 },
          ),
        ),
      );
      return parts.flatMap((p) => JSON.parse(p.stdout) as Row[]);
    }),
  );
  const summary = groups.map(([sc, tb], i) => summarize(sc, tb, results[i]));
  writeFileSync(
    'docs/balance-results.json',
    JSON.stringify(
      {
        method: `${SEEDS} seeds per row, default fleets, utility bots on both sides, initiative order, standard difficulty, reinforcement/sabotage/infiltration. Up to two raids are scripted as successes (partial every fourth seed). No DM overrides.`,
        summary,
        rows: results.flat(),
      },
      null,
      2,
    ),
  );
  console.table(summary);
}
