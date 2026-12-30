import {
  Archetype,
  BattleOutcome,
  Faction,
  Command,
  Formation,
  GameState,
  Hex,
  Site,
  StatusKind,
  Tile,
  Weapon,
} from './types';
import {
  add,
  arcContains,
  bearing,
  directions,
  distance,
  equal,
  key,
  line,
  neighbors,
  radius,
  gridRef,
  COMPASS,
  toOffset,
  fromOffset,
} from './hex';
import { LAND } from './archipelago';
import { CLASSES, fleetSize, formation, MOST_PER_CLASS, MOST_PER_SIDE } from './fleets';
import { createGame, PREPARATIONS, startLine } from './scenarios';
import { crewDC, crewName, MAX_AP, STATIONS } from './crew';
import { SITES } from './sites';
import { EFFECTS, makeEncounter, operationReason } from './operations';
export const living = (s: GameState, faction?: string) =>
  s.formations.filter((f) => f.hull > 0 && (!faction || f.faction === faction));
export const has = (f: Formation, status: StatusKind) =>
  f.statusEffects.some((e) => e.kind === status && e.rounds > 0);
export function log(
  s: GameState,
  message: string,
  kind: GameState['eventLog'][number]['kind'] = 'action',
  actor?: Formation,
) {
  const secret = actor?.faction === 'concordance' && !visible(s, actor);
  s.eventLog.push({
    id: s.eventLog.length + 1,
    round: s.round,
    message,
    kind,
    ...(secret ? { secret } : {}),
  });
}
function die(s: GameState, sides: number) {
  let x = s.rngState;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  s.rngState = x >>> 0;
  return 1 + Math.floor((s.rngState / 4294967296) * sides);
}
/** Terrain is stored row by row, so a hex's tile is found by arithmetic rather than by search. */
export function tileAt(s: GameState, h: Hex): Tile | undefined {
  const { col, row } = toOffset(h);
  return col < 0 || col >= s.width || row < 0 ? undefined : s.terrain[row * s.width + col];
}
export const terrainAt = (s: GameState, h: Hex) => tileAt(s, h)?.terrain;
/**
 * The chart is thousands of hexes and most orders change none of them, so a command shares the old
 * one until it first alters a hex, and only then takes a copy.
 */
let ownChart: Tile[] | null = null;
function setTile(s: GameState, h: Hex, patch: Partial<Tile>) {
  const { col, row } = toOffset(h);
  const i = row * s.width + col;
  if (s.terrain !== ownChart) ownChart = s.terrain = [...s.terrain];
  s.terrain[i] = { ...s.terrain[i], ...patch };
}
/** Record everything a lookout at `from` can see within `range`. Islands hide what is behind them. */
export function chart(s: GameState, from: Hex, range: number, throughIslands = false) {
  for (const h of radius(from, range)) {
    const tile = tileAt(s, h);
    if (tile && !tile.charted && (throughIslands || los(s, from, h)))
      setTile(s, h, { charted: true });
  }
}
export const sightRange = (f: Formation) =>
  f.archetype === 'interceptor' || f.archetype === 'hunter' ? 12 : 9;
const chartFleet = (s: GameState) =>
  living(s, 'kryn').forEach((f) => chart(s, f.position, sightRange(f)));
export function los(s: GameState, a: Hex, b: Hex) {
  return !line(a, b)
    .slice(1, -1)
    .some((h) => ['volcanic_island', 'coastal_battery'].includes(terrainAt(s, h) ?? ''));
}
export function visible(s: GameState, f: Formation, viewer: 'kryn' | 'concordance' = 'kryn') {
  if (f.faction === viewer) return true;
  const reveal = viewer === 'kryn' && (!s.settings.fog || s.revealRounds > 0);
  return (
    reveal ||
    living(s, viewer).some(
      (a) =>
        distance(a.position, f.position) <= (has(f, 'veiled') ? 2 : sightRange(a)) &&
        los(s, a.position, f.position),
    )
  );
}
/** Kryn ships carry sail. Concordance hulls are engine-driven and ignore the wind entirely. */
export const underSail = (f: Formation) => f.faction === 'kryn' && !f.static;
export const fairWind = (s: GameState, f: Formation) =>
  underSail(f) && [0, 1, 5].includes((f.facing - s.wind + 6) % 6);
/** With no enemy sighted this close, a ship crowds on sail and covers far more water. */
export const CLEAR_WATER = 12;
export const FULL_SAIL = 6;
export const atFullSail = (s: GameState, f: Formation) =>
  !f.static &&
  !living(s, f.faction === 'kryn' ? 'concordance' : 'kryn').some(
    (e) => distance(e.position, f.position) <= CLEAR_WATER && visible(s, e, f.faction),
  );
export function moveAllowance(s: GameState, f: Formation) {
  return Math.max(
    1,
    f.speed -
      (has(f, 'slowed') ? 1 : 0) +
      (has(f, 'swift') ? 1 : 0) +
      (fairWind(s, f) ? 1 : 0) +
      (atFullSail(s, f) ? FULL_SAIL : 0),
  );
}
export function moveCost(s: GameState, f: Formation, to: Hex, from: Hex = f.position) {
  const dir = bearing(from, to);
  const comingAbout = dir === (f.facing + 3) % 6;
  const headwind = underSail(f) && dir === (s.wind + 3) % 6;
  return (terrainAt(s, to) === 'rough_sea' ? 2 : 1) + (comingAbout || headwind ? 1 : 0);
}
/** Whether this class of ship can float here at all, never mind who is in the way. */
export function navigable(s: GameState, f: Formation, h: Hex) {
  const t = terrainAt(s, h);
  return !!t && !LAND.includes(t) && !(t === 'narrow_channel' && f.archetype === 'line');
}
export function passable(s: GameState, f: Formation, h: Hex) {
  return navigable(s, f, h) && !living(s).some((o) => o.id !== f.id && equal(o.position, h));
}
export function reachable(s: GameState, f: Formation) {
  const limit = moveAllowance(s, f);
  const occupied = new Set(living(s).map((o) => key(o.position)));
  const open = (h: Hex) => navigable(s, f, h) && !occupied.has(key(h));
  const paths = new Map<string, Hex[]>();
  const costs = new Map<string, number>([[key(f.position), 0]]);
  const queue = [f.position];
  if (f.static) return paths;
  while (queue.length) {
    queue.sort((a, b) => costs.get(key(a))! - costs.get(key(b))!);
    const h = queue.shift()!;
    for (const n of neighbors(h)) {
      const cost = costs.get(key(h))! + moveCost(s, f, n, h);
      if (cost > limit || !open(n) || cost >= (costs.get(key(n)) ?? Infinity)) continue;
      costs.set(key(n), cost);
      paths.set(key(n), [...(paths.get(key(h)) ?? []), n]);
      queue.push(n);
    }
  }
  return paths;
}
export function targetReason(s: GameState, a: Formation, b: Formation, w: Weapon) {
  if (a.hull <= 0 || b.hull <= 0) return 'Formation destroyed.';
  if (a.faction === b.faction) return 'Cannot fire on a friendly formation.';
  if (has(a, 'disabled')) return 'Formation disabled.';
  if (!visible(s, b, a.faction)) return 'Target not detected.';
  if (a.fired.includes(w.id) || (a.cooldowns[w.id] ?? 0) > 0)
    return 'Weapon already fired or cooling down.';
  const d = distance(a.position, b.position);
  if (d < w.minRange || d > w.maxRange)
    return `Range ${d}: weapon requires ${w.minRange}–${w.maxRange}.`;
  if (!arcContains(a.position, a.facing, b.position, w.arc)) return `Target outside ${w.arc} arc.`;
  if (!los(s, a.position, b.position)) return 'Island or battery blocks line of sight.';
  return null;
}
/** The weather and story beats repeat every six rounds, so long battles never go quiet. */
export const forecast = (round: number) =>
  ([null, null, 'ash', 'storms', 'insight', 'current'] as const)[round % 6];
export function attackModifiers(s: GameState, a: Formation, b: Formation) {
  const stern = bearing(b.position, a.position) === (b.facing + 3) % 6 ? 2 : 0;
  const cover = terrainAt(s, b.position) === 'arcane_storm' || has(b, 'veiled') ? 3 : 0;
  return (
    stern -
    cover -
    (a.morale < 35 ? 2 : 0) -
    (has(a, 'exposed') ? 1 : 0) -
    (forecast(s.round) === 'ash' && distance(a.position, b.position) > 3 ? 2 : 0) +
    (has(b, 'exposed') ? 2 : 0) +
    (has(a, 'aimed') ? 5 : 0)
  );
}
export function damage(s: GameState, f: Formation, n: number) {
  const shield = Math.min(n, f.shields);
  f.shields -= shield;
  const hull = Math.min(f.hull, n - shield);
  f.hull -= hull;
  if (hull) f.morale = Math.max(0, f.morale - 5);
  if (f.hull === 0) {
    f.ap = 0;
    f.activatedThisRound = true;
    log(s, `${f.name} destroyed.`, 'combat');
  }
  return { shield, hull };
}
function status(f: Formation, kind: StatusKind, rounds: number) {
  const e = f.statusEffects.find((x) => x.kind === kind);
  if (e) e.rounds = Math.max(e.rounds, rounds);
  else f.statusEffects.push({ kind, rounds });
}
/** Living ships in the order they act: highest count first, the Kryn winning ties. */
export const turnOrder = (s: GameState) =>
  living(s).sort(
    (a, b) =>
      b.initiative - a.initiative ||
      Number(b.faction === 'kryn') - Number(a.faction === 'kryn') ||
      s.formations.indexOf(a) - s.formations.indexOf(b),
  );
/** Ships that may be activated right now. A player with several ships picks which goes first. */
export function eligible(s: GameState) {
  const waiting = turnOrder(s).filter((f) => !f.activatedThisRound);
  if (s.settings.turnOrder === 'sides') {
    const side = s.phase === 'battle_concordance_activation' ? 'concordance' : 'kryn';
    return waiting.filter((f) => f.faction === side);
  }
  const [next] = waiting;
  return waiting.filter(
    (f) =>
      f === next ||
      (next.captain !== null && f.captain === next.captain && f.initiative === next.initiative),
  );
}
const phaseOf = (f: Formation) =>
  f.faction === 'kryn' ? 'battle_kryn_activation' : 'battle_concordance_activation';
/** Hands the turn to whoever is next, after anything that could have changed who that is. */
function settle(s: GameState) {
  if (!s.phase.startsWith('battle_') || s.activeFormationId || s.outcome) return;
  const waiting = turnOrder(s).filter((f) => !f.activatedThisRound);
  if (!waiting.length) return roundEnd(s);
  if (s.settings.turnOrder === 'initiative') s.phase = phaseOf(waiting[0]);
  else if (!eligible(s).length) s.phase = phaseOf(waiting[0]);
}
const HANDLING: Record<Archetype, number> = {
  interceptor: 4,
  hunter: 4,
  command: 3,
  interdictor: 2,
  ward: 2,
  line: 1,
  transport: 0,
  battery: 0,
};
function rollInitiative(s: GameState, ships: Formation[]) {
  const rolled = new Map<number, number>();
  for (const f of ships) {
    const player = s.players.find((p) => p.slot === f.captain);
    if (!player) f.initiative = die(s, 20) + HANDLING[f.archetype];
    else {
      if (!rolled.has(player.slot)) {
        const ashore = s.formations.find((x) => x.captain === player.slot && !ships.includes(x));
        rolled.set(player.slot, ashore?.initiative ?? die(s, 20) + player.bonus);
      }
      f.initiative = rolled.get(player.slot)!;
    }
  }
}
/** A ship joining a battle already under way: it takes its place in the order next round. */
function enlist(s: GameState, faction: Faction, archetype: Archetype, at?: Hex) {
  const n =
    1 + s.formations.filter((f) => f.faction === faction && f.archetype === archetype).length;
  const edge = fromOffset(faction === 'kryn' ? 1 : s.width - 2, Math.floor(s.height / 2));
  const f = formation(faction, archetype, n, at ?? edge);
  if (f.static) throw Error('Batteries are built into the coast and cannot arrive by sea.');
  if (at) {
    if (!passable(s, f, at)) throw Error('Choose an empty sea hex for the new ship.');
  } else {
    const spot = radius(edge, 30)
      .sort((a, b) => distance(a, edge) - distance(b, edge))
      .find((h) => passable(s, f, h));
    if (!spot) throw Error('There is no room at the edge of the chart.');
    f.position = f.post = spot;
  }
  if (faction === 'concordance') f.hull = f.maxHull = Math.round(f.maxHull * hullScale(s));
  else if (s.preparations.includes('reinforcement')) f.hull = f.maxHull += 20;
  s.formations.push(f);
  if (s.phase.startsWith('battle_')) {
    rollInitiative(s, [f]);
    f.activatedThisRound = true;
  }
  if (faction === 'kryn') {
    s.initialKryn++;
    chart(s, f.position, sightRange(f));
  }
  return f;
}
const hullScale = (s: GameState) =>
  s.settings.difficulty === 'story' ? 0.75 : s.settings.difficulty === 'hard' ? 1.2 : 1;
/** Rebuilds the board for a changed fleet, keeping the table's choices and who commands what. */
function remuster(s: GameState, fleets: GameState['fleets']) {
  const fresh = createGame(s.scenarioId, s.seed, fleets);
  const captains = new Map(s.formations.map((f) => [f.id, f.captain]));
  fresh.formations.forEach((f) => (f.captain = captains.get(f.id) ?? null));
  Object.assign(s, {
    ...fresh,
    phase: s.phase,
    campaign: s.campaign,
    preparations: s.preparations,
    settings: s.settings,
    specialOperationsRemaining: s.settings.operationBudget,
    players: s.players,
    commands: s.commands,
    eventLog: s.eventLog,
  });
}
function setup(s: GameState) {
  if (s.setupApplied) return;
  const c = s.campaign;
  s.defenseCharges =
    c.crucibleStatus === 'operational' ? 3 : c.crucibleStatus === 'liberated' ? 1 : 0;
  // On the great chart nobody reaches the eastern channel early, so reserves come later too
  s.reservesRound =
    (c.khedrisilPosture === 'disrupted' ? 6 : c.khedrisilPosture === 'fixated_on_aerenya' ? 7 : 4) +
    (s.width > 60 ? 4 : 0);
  if (c.khedrisilPosture === 'severely_weakened') {
    s.defenseCharges = 0;
    living(s, 'concordance').forEach((f) => {
      f.abilityCharges.aether_lance = 0;
      f.abilityCharges.disruption_pulse = 0;
    });
  }
  if (c.khedrisilPosture === 'disrupted') living(s, 'concordance').forEach((f) => (f.morale -= 15));
  if (c.khedrisilPosture === 'fixated_on_aerenya') {
    const elite = s.formations.find((f) => f.archetype === 'command');
    if (elite) status(elite, 'disabled', 2);
  }
  if (c.aerenyaStatus === 'allied')
    living(s, 'kryn').forEach((f) => (f.abilityCharges.ward_screen += 1));
  if (c.aerenyaStatus === 'with_khedrisil') {
    s.specialOperationsRemaining = Math.max(0, s.specialOperationsRemaining - 1);
    log(
      s,
      'Aerenya remains with Khedrisil: diplomatic uncertainty consumes one operation opportunity; no allegiance or fate is inferred.',
      'story',
    );
  }
  if (c.collectiveStatus === 'saved' && c.crucibleStatus === 'liberated') {
    s.revealRounds = 2;
    living(s, 'kryn').forEach((f) => (f.abilityCharges.disruption_pulse += 1));
  }
  const mult = hullScale(s);
  living(s, 'concordance').forEach((f) => {
    f.maxHull = Math.round(f.maxHull * mult);
    f.hull = f.maxHull;
  });
  for (const prep of s.preparations) {
    if (prep === 'reinforcement')
      living(s, 'kryn').forEach((f) => {
        f.maxHull += 20;
        f.hull += 20;
      });
    if (prep === 'intelligence') s.revealRounds = Math.max(1, s.revealRounds);
    if (prep === 'arcane_sabotage') {
      const battery = s.formations.find((f) => f.static);
      if (battery) status(battery, 'disabled', 3);
    }
    if (prep === 'covert_infiltration') {
      const west = Math.max(...s.deploymentZones.map((h) => toOffset(h).col));
      s.deploymentZones = startLine(s.terrain, west + 4);
    }
    if (prep === 'aeorian_exploitation')
      living(s, 'kryn').forEach(
        (f) =>
          (f.abilityCharges.disruption_pulse +=
            c.collectiveStatus === 'saved' && c.crucibleStatus === 'liberated' ? 2 : 1),
      );
    log(s, `${PREPARATIONS[prep].label}: ${PREPARATIONS[prep].effect}`, 'story');
  }
  s.setupApplied = true;
  log(
    s,
    `Campaign applied: ${s.defenseCharges} perimeter charges; reserves round ${s.reservesRound}.`,
    'story',
  );
}
function shiftIslands(s: GameState, reason?: string): number {
  const byKey = new Map(s.terrain.map((t) => [key(t.hex), t]));
  const islandTiles = s.terrain
    .filter((t) => t.terrain === 'volcanic_island')
    .sort((a, b) => a.hex.q - b.hex.q || a.hex.r - b.hex.r);
  const visited = new Set<string>();
  const clusters: Hex[][] = [];
  for (const tile of islandTiles) {
    const k = key(tile.hex);
    if (visited.has(k)) continue;
    const q = [tile.hex];
    const group: Hex[] = [];
    visited.add(k);
    while (q.length) {
      const cur = q.shift()!;
      group.push(cur);
      for (const n of neighbors(cur)) {
        const nk = key(n);
        if (!visited.has(nk) && byKey.get(nk)?.terrain === 'volcanic_island') {
          visited.add(nk);
          q.push(n);
        }
      }
    }
    clusters.push(group);
  }
  if (!clusters.length) return 0;
  const minCol = 6,
    maxCol = s.width - 4,
    minRow = 1,
    maxRow = s.height - 2;
  const sites = new Set(s.sites.map((site) => key(site.hex)));
  const targetCount = Math.min(clusters.length, s.width > 60 ? 8 : 2);
  const pool = [...clusters];
  let shifted = 0;
  const compass = ['East', 'Southeast', 'Southwest', 'West', 'Northwest', 'Northeast'];
  const movedNotes: string[] = [];
  for (let step = 0; step < targetCount && pool.length > 0; step++) {
    const pickIdx = die(s, pool.length) - 1;
    const cluster = pool.splice(pickIdx, 1)[0];
    const clusterKeys = new Set(cluster.map(key));
    const startDir = die(s, 6) - 1;
    for (let attempt = 0; attempt < 6; attempt++) {
      const dirIdx = (startDir + attempt) % 6;
      const dir = directions[dirIdx];
      const nextHexes = cluster.map((h) => add(h, dir));
      const nextKeys = new Set(nextHexes.map(key));
      const legalTiles = nextHexes.every((h) => {
        const { col, row } = toOffset(h);
        if (col < minCol || col > maxCol || row < minRow || row > maxRow || sites.has(key(h)))
          return false;
        const cell = byKey.get(key(h));
        if (!cell) return false;
        if (clusterKeys.has(key(h))) return true;
        return ![...LAND, 'astrolabe_perimeter'].includes(cell.terrain);
      });
      if (!legalTiles) continue;
      // Plan safe displacement for any living ship caught in the newly shifted island footprint
      const displaced = living(s).filter((f) => !f.static && nextKeys.has(key(f.position)));
      const reserved = new Set<string>(
        living(s)
          .filter((f) => !displaced.includes(f))
          .map((f) => key(f.position)),
      );
      const escapes = new Map<string, Hex>();
      let allSafe = true;
      for (const ship of displaced) {
        const candidates = [add(ship.position, dir), ...neighbors(ship.position)];
        const safe = candidates.find((c) => {
          const ck = key(c);
          if (nextKeys.has(ck) || reserved.has(ck)) return false;
          const cell = byKey.get(ck);
          if (!cell) return false;
          if (LAND.includes(cell.terrain) && !clusterKeys.has(ck)) return false;
          if (cell.terrain === 'narrow_channel' && ship.archetype === 'line') return false;
          return true;
        });
        if (!safe) {
          allSafe = false;
          break;
        }
        escapes.set(ship.id, safe);
        reserved.add(key(safe));
      }
      if (!allSafe) continue;
      // Commit atomic cluster shift + safe ship displacement
      for (const h of cluster) {
        if (!nextKeys.has(key(h))) {
          setTile(s, h, { terrain: 'open_sea' });
          byKey.set(key(h), tileAt(s, h)!);
        }
      }
      for (const h of nextHexes) {
        setTile(s, h, { terrain: 'volcanic_island' });
        byKey.set(key(h), tileAt(s, h)!);
      }
      for (const ship of displaced) {
        const esc = escapes.get(ship.id)!;
        ship.position = esc;
        const d = damage(s, ship, 6);
        log(
          s,
          `Tectonic island surge pushes ${ship.name} clear (${d.shield} shields / ${d.hull} hull scrape).`,
          'story',
        );
      }
      shifted++;
      movedNotes.push(compass[dirIdx]);
      break;
    }
  }
  if (shifted > 0) {
    log(
      s,
      `Shattered Teeth tremor: ${shifted} volcanic ${shifted === 1 ? 'island shifts' : 'islands shift'} (${movedNotes.join(', ')}).${reason ? ` ${reason}` : ''}`,
      'story',
    );
    evaluate(s);
  }
  return shifted;
}
function evaluate(s: GameState, endRound = false) {
  // Fleets without a flagship or batteries have no such objective; marking a stand-in is harmless
  const obj = (id: string) =>
    s.objectives.find((o) => o.id === id) ?? { complete: false, progress: 0, required: 1 };
  const batteries = s.formations.filter((f) => f.static);
  obj('battery').complete ||= batteries.some((f) => f.hull === 0 || has(f, 'disabled'));
  obj('command').complete ||= s.formations.some(
    (f) => f.archetype === 'command' && (f.hull === 0 || has(f, 'disabled')),
  );
  const approach = living(s, 'kryn').some(
    (f) => f.isAssaultCapable && terrainAt(s, f.position) === 'astrolabe_perimeter',
  );
  if (approach) {
    obj('escort').complete = true;
    obj('escort').progress = 1;
  }
  const open =
    s.routeOpenRounds > 0 ||
    s.defenseCharges === 0 ||
    batteries.every((f) => f.hull === 0 || has(f, 'disabled'));
  if (endRound) {
    if (open) obj('corridor').progress++;
    else obj('corridor').progress = 0;
    if (obj('corridor').progress >= 2) obj('corridor').complete = true;
  }
  for (const id of ['battery', 'command']) obj(id).progress = obj(id).complete ? 1 : 0;
  const survivors = living(s, 'kryn');
  let outcome: BattleOutcome | null = null;
  if (obj('escort').complete && (obj('corridor').complete || open)) {
    outcome =
      obj('corridor').complete && survivors.length >= Math.ceil(s.initialKryn * 0.6)
        ? 'decisive_victory'
        : 'partial_victory';
  } else if (!survivors.some((f) => f.isAssaultCapable))
    outcome = obj('escort').complete ? 'partial_victory' : 'defeat';
  else if (endRound && s.round >= s.settings.maxRounds)
    outcome = obj('escort').complete ? 'partial_victory' : 'withdrawal';
  if (outcome) {
    s.outcome = outcome;
    s.phase = 'outcome';
    s.activeFormationId = null;
    log(s, `Battle concluded: ${outcome.replaceAll('_', ' ')}.`, 'story');
  }
}
function roundEnd(s: GameState) {
  for (const f of living(s)) {
    if (has(f, 'burning')) damage(s, f, 8);
    if (terrainAt(s, f.position) === 'arcane_storm') damage(s, f, 6);
  }
  evaluate(s, true);
  if (s.outcome) return;
  for (const f of s.formations) {
    f.statusEffects = f.statusEffects
      .map((e) => ({ ...e, rounds: e.rounds - 1 }))
      .filter((e) => e.rounds > 0);
    f.activatedThisRound = false;
    f.ap = 0;
  }
  s.routeOpenRounds = Math.max(0, s.routeOpenRounds - 1);
  s.revealRounds = Math.max(0, s.revealRounds - 1);
  s.round++;
  s.wind = s.windNext;
  s.windNext = (s.wind + die(s, 3) - 2 + 6) % 6;
  if (s.settings.shiftingIslands) {
    shiftIslands(s);
    if (s.outcome) return;
  }
  const beat = forecast(s.round);
  if (beat === 'storms') {
    const storms = s.terrain.filter((t) => t.terrain === 'arcane_storm');
    for (const storm of storms) {
      const next = add(storm.hex, directions[die(s, 6) - 1]);
      const cell = tileAt(s, next);
      if (cell?.terrain === 'open_sea' && !s.sites.some((x) => equal(x.hex, next))) {
        setTile(s, storm.hex, { terrain: 'open_sea' });
        setTile(s, next, { terrain: 'arcane_storm' });
      }
    }
    log(
      s,
      'Forecast storm drift resolved. Marked storm hexes deal 6 damage at round end.',
      'story',
    );
  }
  if (beat === 'insight') {
    living(s, 'kryn').forEach((f) => (f.morale = Math.min(100, f.morale + 5)));
    log(s, 'Ruhl technical insight: +5 Kryn morale.', 'story');
  }
  if (beat === 'current') {
    living(s).forEach((f) => status(f, 'slowed', 1));
    log(s, 'Forecast adverse current: all formations slowed for this round.', 'story');
  }
  if (s.round >= s.reservesRound && !s.reservesArrived) {
    // One hunter for a small squadron, more to match a larger enemy fleet
    const n = Math.max(1, Math.round(fleetSize(s.fleets.concordance) / 6));
    for (let i = 0; i < n; i++) enlist(s, 'concordance', 'hunter').activatedThisRound = false;
    s.reservesArrived = true;
    log(
      s,
      `${n === 1 ? 'A Concordance reserve hunter enters' : `${n} Concordance reserve hunters enter`} the eastern channel.`,
      'story',
    );
  }
  const ahead = forecast(s.round + 1);
  s.storyEvent = ahead
    ? {
        ash: 'Next round: volcanic ash. Shots beyond 3 hexes take −2.',
        storms: 'Next round: the storms drift one hex.',
        insight: 'Next round: Ruhl steadies the fleet, +5 Kryn morale.',
        current: 'Next round: an adverse current slows every ship by 1.',
      }[ahead]
    : s.reservesArrived
      ? 'Clear weather ahead.'
      : `Concordance reserves due round ${s.reservesRound}.`;
  s.phase = 'battle_kryn_activation';
  log(s, `Round ${s.round} begins. ${s.storyEvent}`, 'story');
  settle(s);
}
function endActivation(s: GameState) {
  const f = s.formations.find((f) => f.id === s.activeFormationId);
  if (!f) throw Error('No active formation.');
  f.activatedThisRound = true;
  f.ap = 0;
  s.activeFormationId = null;
  evaluate(s);
  if (s.outcome) return;
  // Taking sides in turn: the other fleet answers. Otherwise settle() reads the order.
  if (s.settings.turnOrder === 'sides')
    s.phase = f.faction === 'kryn' ? 'battle_concordance_activation' : 'battle_kryn_activation';
}
function active(s: GameState, id: string, cost = 1) {
  const f = s.formations.find((f) => f.id === id);
  if (!f || f.id !== s.activeFormationId || f.hull <= 0)
    throw Error('Activate this surviving formation first.');
  if (has(f, 'disabled')) throw Error('Formation disabled; end its activation.');
  if (f.ap < cost) throw Error(`Requires ${cost} AP.`);
  return f;
}
/** Natural 20 always succeeds, natural 1 always fails, otherwise meet or beat the DC. */
export const checkPassed = (total: number, dc: number, natural?: number) =>
  natural === 20 || (natural !== 1 && total >= dc);
const heal = (f: Formation, hull = 0, shields = 0, morale = 0) => {
  f.hull = Math.min(f.maxHull, f.hull + hull);
  f.shields = Math.max(0, Math.min(f.maxShields, f.shields + shields));
  f.morale = Math.max(0, Math.min(100, f.morale + morale));
};
/** The unresolved, charted discovery this ship is close enough to investigate. */
export const siteInReach = (s: GameState, f: Formation): Site | undefined =>
  s.sites.find(
    (x) => x.state === 'open' && !!tileAt(s, x.hex)?.charted && distance(x.hex, f.position) <= 1,
  );
export function leviathanPrey(s: GameState, from: Hex) {
  return living(s, 'concordance')
    .filter((e) => distance(e.position, from) <= 12 && visible(s, e))
    .sort((a, b) => distance(a.position, from) - distance(b.position, from))[0];
}
function resolveSite(s: GameState, f: Formation, site: Site, won: boolean) {
  const kind = site.kind;
  if (won) {
    if (kind === 'derelict') heal(f, 30);
    if (kind === 'castaways') living(s, 'kryn').forEach((x) => heal(x, 0, 0, 10));
    if (kind === 'leyline') {
      heal(f, 0, f.maxShields);
      f.abilityCharges.aether_lance++;
    }
    if (kind === 'obelisk') s.defenseCharges = Math.max(0, s.defenseCharges - 1);
    if (kind === 'cove') s.specialOperationsRemaining++;
    if (kind === 'leviathan') {
      const prey = leviathanPrey(s, site.hex);
      if (prey) {
        const d = damage(s, prey, 45);
        log(
          s,
          `The leviathan rises under ${prey.name}: ${d.shield} shields / ${d.hull} hull.`,
          'combat',
        );
      }
    }
    if (kind === 'lighthouse') {
      chart(s, site.hex, 13, true);
      s.revealRounds = Math.max(s.revealRounds, 2);
    }
  } else {
    if (kind === 'derelict') damage(s, f, 12);
    if (kind === 'castaways' || kind === 'cove') heal(f, 0, 0, -10);
    if (kind === 'leyline') heal(f, 0, -20);
    if (kind === 'obelisk') status(f, 'exposed', 2);
    if (kind === 'leviathan') damage(s, f, 25);
    if (kind === 'lighthouse') chart(s, site.hex, 9);
  }
}
function crewEffect(s: GameState, f: Formation, station: keyof typeof STATIONS, crit: boolean) {
  const gainAP = () => (f.ap = Math.min(MAX_AP, f.ap + 1));
  if (station === 'captain') {
    gainAP();
    if (crit) heal(f, 0, 0, 15);
  }
  if (station === 'helm') {
    status(f, 'swift', 1);
    if (crit)
      f.statusEffects = f.statusEffects.filter((x) => !['slowed', 'interdicted'].includes(x.kind));
  }
  if (station === 'gunner') {
    status(f, 'aimed', 1);
    if (crit) gainAP();
  }
  if (station === 'arcanist') heal(f, 0, crit ? 40 : 20);
  if (station === 'bosun') {
    heal(f, crit ? 30 : 15);
    f.statusEffects = f.statusEffects.filter((x) => x.kind !== 'burning');
  }
  if (station === 'lookout') {
    chart(s, f.position, 12);
    s.revealRounds = Math.max(s.revealRounds, crit ? 2 : 1);
  }
}
function apply(s: GameState, c: Command) {
  if (c.type === 'RESOLVE_OPERATION' && s.appliedOperationResolutionIds.includes(c.resolutionId))
    throw Error('This operation resolution was already applied.');
  if (s.phase === 'encounter_paused' && c.type !== 'RESOLVE_OPERATION')
    throw Error('Resolve the Foundry encounter first; tactical clock is frozen.');
  if (s.paused && c.type !== 'TOGGLE_PAUSE') throw Error('Resume the battle first.');
  switch (c.type) {
    case 'SET_CAMPAIGN':
      if (s.phase !== 'campaign_setup') throw Error('Use an audited DM override after setup.');
      Object.assign(s.campaign, c.patch);
      break;
    case 'SET_SETTINGS':
      if (
        !['campaign_setup', 'war_council'].includes(s.phase) &&
        Object.keys(c.patch).some(
          (k) => !['fog', 'showIntent', 'shiftingIslands', 'turnOrder', 'maxRounds'].includes(k),
        )
      )
        throw Error('Difficulty and raids lock at deployment.');
      Object.assign(s.settings, c.patch);
      if (c.patch.operationBudget !== undefined)
        s.specialOperationsRemaining = c.patch.operationBudget;
      break;
    case 'ADVANCE_PHASE':
      if (s.phase !== 'campaign_setup') throw Error('Invalid phase transition.');
      s.phase = 'war_council';
      break;
    case 'BACK_TO_CAMPAIGN':
      if (s.phase !== 'war_council') throw Error('Invalid phase transition.');
      s.phase = 'campaign_setup';
      break;
    case 'SET_FLEET': {
      if (!['campaign_setup', 'war_council'].includes(s.phase))
        throw Error('Fleets are set before deployment. Send reinforcements instead.');
      const fleet = Object.fromEntries(
        CLASSES[c.faction].map((a) => [a, Math.round(c.fleet[a] ?? 0)]),
      );
      if (Object.values(fleet).some((n) => !(n >= 0 && n <= MOST_PER_CLASS)))
        throw Error(`A side can bring up to ${MOST_PER_CLASS} of each class.`);
      if (fleetSize(fleet) > MOST_PER_SIDE)
        throw Error(`A side can bring up to ${MOST_PER_SIDE} ships in all.`);
      if (c.faction === 'kryn' && !fleet.transport)
        throw Error('The Kryn need at least one assault transport.');
      if (c.faction === 'concordance' && fleetSize(fleet) === 0)
        throw Error('Give the Kryn at least one enemy to face.');
      remuster(s, { ...s.fleets, [c.faction]: fleet });
      break;
    }
    case 'SET_PLAYER': {
      const player = s.players.find((p) => p.slot === c.slot);
      if (!player) throw Error('There are eight player slots.');
      if (c.patch.name !== undefined) player.name = c.patch.name.trim().slice(0, 40);
      if (c.patch.bonus !== undefined) player.bonus = c.patch.bonus;
      if (c.patch.station !== undefined) {
        // One player to a station: claiming it relieves whoever had it
        for (const p of s.players)
          if (c.patch.station && p.station === c.patch.station) p.station = null;
        player.station = c.patch.station;
      }
      break;
    }
    case 'ASSIGN': {
      const f = s.formations.find((x) => x.id === c.formationId && x.faction === 'kryn');
      if (!f) throw Error('Players command Kryn ships.');
      if (c.slot !== null && !s.players.some((p) => p.slot === c.slot))
        throw Error('There are eight player slots.');
      // Mid-battle, a second ship joins the count its captain already acts on
      const other = s.formations.find((x) => x.captain === c.slot && x.id !== f.id);
      f.captain = c.slot;
      if (c.slot !== null && other && s.phase.startsWith('battle_'))
        f.initiative = other.initiative;
      break;
    }
    case 'SET_INITIATIVE': {
      if (!s.phase.startsWith('battle_')) throw Error('Initiative is rolled when battle begins.');
      const ships = s.formations.filter((f) =>
        c.formationId ? f.id === c.formationId : f.captain !== null && f.captain === c.slot,
      );
      if (!ships.length) throw Error('That player has no ship.');
      ships.forEach((f) => (f.initiative = c.total));
      break;
    }
    case 'WAIT': {
      if (s.settings.turnOrder !== 'initiative' || s.activeFormationId)
        throw Error('A ship can only wait before it has given an order.');
      const f = eligible(s).find((x) => x.id === c.formationId);
      if (!f) throw Error('It is not this ship’s turn.');
      const waiting = turnOrder(s).filter((x) => !x.activatedThisRound && x.id !== f.id);
      const behind = waiting.find((x) => x.initiative < f.initiative || x.captain !== f.captain);
      if (!behind) throw Error('Nobody is left to wait for this round.');
      // Slot in after that ship, squeezing between it and whoever follows
      const after = waiting[waiting.indexOf(behind) + 1];
      const gap = after ? Math.max(0, behind.initiative - after.initiative) : 1;
      f.initiative = behind.initiative - (gap ? Math.min(0.5, gap / 2) : 0.001);
      log(s, `${f.name} waits for ${behind.faction === 'kryn' ? behind.name : 'an opening'}.`);
      break;
    }
    case 'REINFORCE': {
      if (!s.phase.startsWith('battle_') && s.phase !== 'deployment')
        throw Error('Reinforcements arrive once the fleet is deployed.');
      if (!CLASSES[c.faction].includes(c.archetype)) throw Error('That side has no such ship.');
      if (living(s, c.faction).length >= MOST_PER_SIDE + 10)
        throw Error('That side already has as many ships as this sea can hold.');
      const f = enlist(s, c.faction, c.archetype, c.at);
      log(
        s,
        `DM: ${f.name} joins the ${c.faction === 'kryn' ? 'Kryn' : 'Concordance'}.`,
        'override',
      );
      break;
    }
    case 'SELECT_PREPARATIONS':
      if (s.phase !== 'war_council') throw Error('Preparations only during war council.');
      if (
        c.selections.length > 3 ||
        new Set(c.selections).size !== c.selections.length ||
        c.selections.some((p) => !PREPARATIONS[p])
      )
        throw Error('Select up to three distinct preparations.');
      s.preparations = c.selections;
      break;
    case 'CONFIRM_WAR_COUNCIL':
      if (s.phase !== 'war_council' || s.preparations.length !== 3)
        throw Error('Choose exactly three preparations.');
      setup(s);
      s.phase = 'deployment';
      chartFleet(s);
      if (s.preparations.includes('intelligence'))
        for (const storm of s.terrain.filter((t) => t.terrain === 'arcane_storm'))
          chart(s, storm.hex, 2);
      break;
    case 'RESET_COUNCIL': {
      if (s.phase !== 'deployment') throw Error('Council reset is only available before battle.');
      s.preparations = [];
      remuster(s, s.fleets);
      s.phase = 'war_council';
      break;
    }
    case 'AUTO_DEPLOY': {
      if (s.phase !== 'deployment') throw Error('Not in deployment.');
      for (const f of living(s, 'kryn')) {
        f.position = f.post;
        f.facing = 0;
      }
      chartFleet(s);
      break;
    }
    case 'DEPLOY': {
      if (s.phase !== 'deployment') throw Error('Not in deployment.');
      const f = s.formations.find((f) => f.id === c.formationId && f.faction === 'kryn');
      if (!f || !s.deploymentZones.some((h) => equal(h, c.to)) || !passable(s, f, c.to))
        throw Error('Choose an unoccupied legal starting hex.');
      if (!Number.isInteger(c.facing) || c.facing < 0 || c.facing > 5)
        throw Error('Facing must be 0–5.');
      f.position = c.to;
      f.facing = c.facing;
      chartFleet(s);
      break;
    }
    case 'START_BATTLE':
      if (s.phase !== 'deployment') throw Error('Complete deployment first.');
      s.phase = 'battle_kryn_activation';
      rollInitiative(s, s.formations);
      chartFleet(s);
      log(s, 'Assault begins. Open the corridor and deliver the transport.', 'story');
      break;
    case 'ACTIVATE': {
      if (!s.phase.startsWith('battle_') || s.activeFormationId)
        throw Error('Finish the current activation first.');
      const f = eligible(s).find((f) => f.id === c.formationId);
      if (!f) throw Error('This ship is not eligible to act now.');
      s.activeFormationId = f.id;
      f.ap = has(f, 'disabled') ? 0 : 2;
      f.fired = [];
      for (const k in f.cooldowns) f.cooldowns[k] = Math.max(0, f.cooldowns[k] - 1);
      log(s, `${f.name} activated (${f.ap} AP).`, 'action', f);
      break;
    }
    case 'MOVE': {
      const f = active(s, c.formationId);
      if (f.static || !c.path.length) throw Error('Choose a movement path.');
      let previous = f.position,
        cost = 0;
      for (const h of c.path) {
        if (distance(previous, h) !== 1 || !passable(s, f, h))
          throw Error('Path crosses blocked, occupied or nonadjacent hexes.');
        cost += moveCost(s, f, h, previous);
        previous = h;
      }
      if (cost > moveAllowance(s, f)) throw Error('Path exceeds movement allowance.');
      // The bow follows the course sailed, so the last leg decides which guns will bear.
      f.facing = bearing(c.path.at(-2) ?? f.position, previous);
      f.position = previous;
      f.ap--;
      if (f.faction === 'kryn') c.path.forEach((h) => chart(s, h, sightRange(f)));
      if (terrainAt(s, previous) === 'arcane_storm') status(f, 'exposed', 1);
      log(s, `${f.name} sails to ${gridRef(previous)}, heading ${COMPASS[f.facing]}.`, 'action', f);
      evaluate(s);
      break;
    }
    case 'TURN': {
      const f = active(s, c.formationId);
      if (f.static) throw Error('Static emplacement cannot turn.');
      f.facing = (f.facing + c.direction + 6) % 6;
      f.ap--;
      log(s, `${f.name} turns to head ${COMPASS[f.facing]}.`, 'action', f);
      break;
    }
    case 'FIRE': {
      const a = active(s, c.formationId),
        b = s.formations.find((f) => f.id === c.targetId),
        w = a.weapons.find((w) => w.id === c.weaponId);
      if (!b || !w) throw Error('Unknown target or weapon.');
      const reason = targetReason(s, a, b, w);
      if (reason) throw Error(reason);
      const roll = die(s, 20),
        mod = w.accuracy + attackModifiers(s, a, b);
      a.ap--;
      a.fired.push(w.id);
      a.cooldowns[w.id] = w.cooldown;
      a.statusEffects = a.statusEffects.filter((x) => x.kind !== 'aimed');
      let result = 'miss';
      if (roll !== 1 && (roll === 20 || roll + mod >= b.defense)) {
        let n = w.bonus;
        for (let i = 0; i < w.dice; i++) n += die(s, w.sides);
        if (roll === 20) n *= 2;
        if (has(b, 'warded')) n = Math.max(0, n - 6);
        const d = damage(s, b, n);
        result = `${roll === 20 ? 'CRITICAL; ' : ''}${d.shield} shields / ${d.hull} hull damage`;
      }
      log(
        s,
        `${a.name} → ${b.name}: ${w.label}; d20 ${roll} ${mod >= 0 ? '+' : ''}${mod} vs ${b.defense}: ${result}.`,
        'combat',
      );
      evaluate(s);
      break;
    }
    case 'USE_ABILITY': {
      const f = active(s, c.formationId);
      const id = c.abilityId;
      if (!(f.abilityCharges[id] > 0) || (f.cooldowns[id] ?? 0) > 0)
        throw Error('Ability unavailable or cooling down.');
      const target =
        typeof c.target === 'string' ? s.formations.find((x) => x.id === c.target) : undefined;
      if (['ward_screen', 'disruption_pulse', 'aether_lance'].includes(id)) {
        if (
          !target ||
          target.hull <= 0 ||
          distance(f.position, target.position) > (id === 'aether_lance' ? 7 : 4) ||
          !los(s, f.position, target.position)
        )
          throw Error('Choose a visible target in ability range (ward/disruption 4; lance 7).');
        if (id === 'ward_screen' && target.faction !== f.faction)
          throw Error('Ward requires an ally.');
        if (
          id !== 'ward_screen' &&
          (target.faction === f.faction || !visible(s, target, f.faction))
        )
          throw Error('Choose a detected enemy.');
      }
      if (id === 'repair') {
        f.hull = Math.min(f.maxHull, f.hull + 15);
        f.morale = Math.min(100, f.morale + 15);
      } else if (id === 'brace') status(f, 'warded', 2);
      else if (id === 'ward_screen') {
        target!.shields = Math.min(target!.maxShields, target!.shields + 25);
        status(target!, 'warded', 2);
      } else if (id === 'disruption_pulse') {
        target!.shields = Math.max(0, target!.shields - 25);
        status(target!, 'interdicted', 2);
      } else if (id === 'storm_veil') status(f, 'veiled', 2);
      else if (id === 'aether_lance') damage(s, target!, 30);
      else if (id === 'emergency_translation') {
        const to = typeof c.target === 'object' ? c.target : null;
        if (!to || distance(f.position, to) > 3 || !passable(s, f, to))
          throw Error('Choose an empty sea hex within 3.');
        if (
          has(f, 'interdicted') ||
          living(s, f.faction === 'kryn' ? 'concordance' : 'kryn').some(
            (x) =>
              x.archetype === 'interdictor' &&
              !has(x, 'disabled') &&
              (distance(x.position, f.position) <= 3 || distance(x.position, to) <= 3),
          )
        )
          throw Error('Interdiction blocks translation.');
        f.position = to;
        if (f.faction === 'kryn') chart(s, to, sightRange(f));
      } else throw Error('Unknown ability.');
      f.ap--;
      f.abilityCharges[id]--;
      f.cooldowns[id] = id === 'aether_lance' ? 2 : 1;
      log(
        s,
        `${f.name}: ${id.replaceAll('_', ' ')}${target && target !== f ? ` on ${target.name}` : ''}.`,
        target && target.faction !== f.faction ? 'combat' : 'action',
        f,
      );
      evaluate(s);
      break;
    }
    case 'EXPLORE_SITE': {
      const f = active(s, c.formationId);
      const site = s.sites.find((x) => x.id === c.siteId);
      if (f.faction !== 'kryn' || !site || site.state !== 'open')
        throw Error('There is nothing left to investigate here.');
      if (distance(site.hex, f.position) > 1)
        throw Error('Sail onto or beside the discovery first.');
      const spec = SITES[site.kind];
      const won = checkPassed(c.total, spec.dc, c.natural);
      f.ap--;
      site.state = won ? 'success' : 'failure';
      log(
        s,
        `${spec.name}, ${spec.skill} ${c.total} vs DC ${spec.dc}. ${won ? spec.success : spec.failure}`,
        'story',
      );
      resolveSite(s, f, site, won);
      evaluate(s);
      break;
    }
    case 'CREW_ACTION': {
      const seat = s.crew.find((x) => x.station === c.station);
      const f = s.formations.find((x) => x.id === c.formationId);
      if (!seat) throw Error('Unknown crew station.');
      if (s.phase !== 'battle_kryn_activation' || !f || f.id !== s.activeFormationId)
        throw Error('Crew act aboard the Kryn ship that is currently activating.');
      if (has(f, 'disabled')) throw Error('This ship is disabled.');
      if (seat.usedRound >= s.round) throw Error('This station has already acted this round.');
      seat.usedRound = s.round;
      const spec = STATIONS[c.station];
      const who = crewName(s, c.station);
      const won = checkPassed(c.total, crewDC(s.settings), c.natural);
      if (won) crewEffect(s, f, c.station, c.natural === 20);
      else if (c.natural === 1) heal(f, 0, 0, -5);
      const result = won
        ? `${spec.effect}${c.natural === 20 ? ` Natural 20! ${spec.critical}` : ''}`
        : c.natural === 1
          ? 'Natural 1: the deck falters and loses 5 morale.'
          : 'No effect.';
      log(
        s,
        `${who} aboard ${f.name}: ${spec.action}, ${c.total} vs DC ${crewDC(s.settings)}. ${result}`,
        'crew',
      );
      evaluate(s);
      break;
    }
    case 'END_ACTIVATION':
      if (!s.phase.startsWith('battle_')) throw Error('Not in a tactical phase.');
      endActivation(s);
      break;
    case 'LAUNCH_OPERATION': {
      const reason = operationReason(s, c.operationId);
      if (reason) throw Error(reason);
      if (
        c.operationId === 'custom' &&
        (!c.custom?.title.trim() ||
          !c.custom.description.trim() ||
          !c.custom.tokens.length ||
          c.custom.tokens.length > 2 ||
          new Set(c.custom.tokens).size !== c.custom.tokens.length ||
          c.custom.tokens.some((t) => !EFFECTS.includes(t)))
      )
        throw Error(
          'Custom operation requires a title, description and 1–2 distinct allowed effects.',
        );
      s.pendingEncounter = makeEncounter(s, c.operationId, c.custom);
      s.specialOperationsRemaining--;
      s.phase = 'encounter_paused';
      log(s, `Foundry pause: ${s.pendingEncounter.title}. Naval time frozen.`, 'operation');
      break;
    }
    case 'RESOLVE_OPERATION': {
      const e = s.pendingEncounter;
      if (s.phase !== 'encounter_paused' || !e || c.resolutionId !== e.operationId)
        throw Error('Resolution must match the pending operation ID.');
      for (const effect of e.outcomeEffects[c.outcome]) {
        const n = effect.amount;
        if (effect.token === 'coastal_defense_disabled') {
          const target =
            s.formations.find((f) => f.id === e.targetFormationId && f.static) ??
            living(s).find((f) => f.static);
          if (target) status(target, 'disabled', n);
        }
        if (effect.token === 'enemy_command_disrupted') {
          living(s, 'concordance')
            .filter((f) => f.archetype === 'command')
            .forEach((f) => status(f, 'disabled', n));
          s.reservesRound += n;
        }
        if (effect.token === 'insertion_route_opened') {
          s.routeOpenRounds = Math.max(s.routeOpenRounds, n);
          s.defenseCharges = Math.max(0, s.defenseCharges - n);
        }
        if (effect.token === 'enemy_intelligence_revealed')
          s.revealRounds = Math.max(s.revealRounds, n);
        if (effect.token === 'enemy_shields_reduced') {
          living(s, 'concordance').forEach((f) => (f.shields = Math.max(0, f.shields - n * 10)));
          s.revealRounds = Math.max(s.revealRounds, n);
        }
        if (effect.token === 'friendly_reinforcement')
          living(s, 'kryn').forEach((f) => (f.hull = Math.min(f.maxHull, f.hull + n * 10)));
        if (effect.token === 'friendly_morale_restored')
          living(s, 'kryn').forEach((f) => {
            f.morale = Math.min(100, f.morale + n * 10);
            f.hull = Math.min(f.maxHull, f.hull + n * 5);
          });
      }
      if (c.outcome === 'failure') {
        const target = living(s, 'kryn')[0];
        if (target) target.hull = Math.max(0, target.hull - 10);
      }
      s.operations.push({
        id: e.operationId,
        type: e.operationType,
        outcome: c.outcome,
        notes: c.notes ?? '',
      });
      s.appliedOperationResolutionIds.push(c.resolutionId);
      s.phase = e.priorPhase;
      s.pendingEncounter = null;
      log(s, `${e.title}: ${c.outcome}. ${c.notes ?? ''}`, 'operation');
      evaluate(s);
      break;
    }
    case 'DM_OVERRIDE': {
      const o = c.change;
      if (!o.reason.trim()) throw Error('A short reason is mandatory for every override.');
      if (o.formationId) {
        const f = s.formations.find((f) => f.id === o.formationId);
        if (!f) throw Error('Unknown formation.');
        if (o.hull !== undefined) f.hull = Math.max(0, Math.min(f.maxHull, o.hull));
        if (o.shields !== undefined) f.shields = Math.max(0, Math.min(f.maxShields, o.shields));
        if (o.morale !== undefined) f.morale = Math.max(0, Math.min(100, o.morale));
        if (o.position) {
          if (!passable(s, f, o.position))
            throw Error('Override destination must be legal and unoccupied.');
          f.position = o.position;
        }
        if (o.status) status(f, o.status.kind, o.status.rounds);
        if (o.removeStatus)
          f.statusEffects = f.statusEffects.filter((x) => x.kind !== o.removeStatus);
      }
      if (o.campaign) Object.assign(s.campaign, o.campaign);
      if (o.objectiveId) {
        const obj = s.objectives.find((x) => x.id === o.objectiveId);
        if (!obj) throw Error('Unknown objective.');
        obj.complete = true;
        obj.progress = obj.required;
        if (obj.id === 'corridor') {
          s.defenseCharges = 0;
          s.routeOpenRounds = 99;
        }
      }
      if (o.outcome) {
        s.outcome = o.outcome;
        s.phase = 'outcome';
        s.activeFormationId = null;
      }
      log(s, `DM OVERRIDE: ${o.reason} | ${JSON.stringify(o)}`, 'override');
      break;
    }
    case 'SHIFT_ISLANDS': {
      if (!s.phase.startsWith('battle_') && s.phase !== 'deployment')
        throw Error('Islands can only shift during deployment or battle.');
      const count = shiftIslands(s, c.reason);
      if (count === 0) throw Error('No volcanic islands could safely shift this turn.');
      break;
    }
    case 'TOGGLE_PAUSE':
      if (!s.phase.startsWith('battle_')) throw Error('Pause is available during battle.');
      s.paused = !s.paused;
      break;
    case 'WITHDRAW':
      if (!s.phase.startsWith('battle_')) throw Error('Withdraw during battle.');
      s.outcome = s.objectives.find((o) => o.id === 'escort')?.complete
        ? 'partial_victory'
        : 'withdrawal';
      s.phase = 'outcome';
      log(s, 'DM ordered withdrawal.', 'story');
      break;
  }
}
export function applyCommand(
  state: GameState,
  command: Command,
): { state: GameState; events: GameState['eventLog']; error?: string } {
  // Ships and objectives are deep-copied, the long append-only lists one level deep, and the chart
  // only when an order changes it (see setTile), so long battles on a wide sea stay quick.
  ownChart = null;
  const { terrain, commands, eventLog, deploymentZones, ...rest } = state;
  const copy: GameState = {
    ...structuredClone(rest),
    terrain,
    commands: [...commands],
    eventLog: [...eventLog],
    deploymentZones,
  };
  try {
    apply(copy, command);
    settle(copy);
    copy.commands.push(structuredClone(command));
    delete copy.lastError;
    return { state: copy, events: copy.eventLog.slice(state.eventLog.length) };
  } catch (e) {
    return { state, events: [], error: e instanceof Error ? e.message : 'Invalid command' };
  }
}
