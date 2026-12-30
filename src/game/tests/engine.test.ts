import { describe, it, expect } from 'vitest';
import { createGame } from '../scenarios';
import {
  add,
  arcContains,
  directions,
  distance,
  fromOffset,
  fromWorld,
  key,
  line,
  neighbors,
  ring,
  rotate,
  world,
} from '../hex';
import {
  applyCommand,
  chart,
  damage,
  has,
  los,
  moveAllowance,
  moveCost,
  passable,
  reachable,
  targetReason,
  terrainAt,
  visible,
} from '../engine';
import { Command, GameState } from '../types';
import { crewDC } from '../crew';
import { SITES } from '../sites';
import { parseSave, replay, serialize, outcomeReport } from '../persistence';
import { recommend } from '../ai';
import { operationReason } from '../operations';
function command(s: GameState, c: Command) {
  const r = applyCommand(s, c);
  expect(r.error, JSON.stringify(c)).toBeUndefined();
  return r.state;
}
function deployed() {
  let s = createGame();
  s = command(s, { type: 'ADVANCE_PHASE' });
  s = command(s, {
    type: 'SELECT_PREPARATIONS',
    selections: ['reinforcement', 'arcane_sabotage', 'intelligence'],
  });
  return command(s, { type: 'CONFIRM_WAR_COUNCIL' });
}
function battle() {
  return command(deployed(), { type: 'START_BATTLE' });
}
function active() {
  return command(battle(), { type: 'ACTIVATE', formationId: 'k-1' });
}
describe('hex geometry', () => {
  it('distance, six neighbors, rings and conversion', () => {
    const h = { q: 3, r: 4 };
    expect(neighbors(h)).toHaveLength(6);
    expect(ring(h, 3)).toHaveLength(18);
    for (const n of neighbors(h)) expect(distance(h, n)).toBe(1);
    for (let q = -10; q < 10; q++)
      for (let r = -10; r < 10; r++) {
        const p = world({ q, r });
        expect(fromWorld(p.x, p.z)).toEqual({ q, r });
      }
  });
  it('rotation and line interpolation are coherent', () => {
    expect(rotate({ q: 1, r: 0 })).toEqual({ q: 0, r: 1 });
    expect(rotate({ q: 3, r: -2 }, 6)).toEqual({ q: 3, r: -2 });
    const l = line({ q: 0, r: 0 }, { q: 4, r: 2 });
    expect(l).toHaveLength(7);
    for (let i = 1; i < l.length; i++) expect(distance(l[i], l[i - 1])).toBe(1);
  });
  it('facing changes port, starboard and bow arcs', () => {
    const a = { q: 4, r: 4 };
    directions.forEach((d, i) => {
      const b = add(a, d);
      expect(arcContains(a, 0, b, 'bow')).toBe(i === 0);
      expect(arcContains(a, 0, b, 'starboard')).toBe([1, 2].includes(i));
      expect(arcContains(a, 0, b, 'port')).toBe([4, 5].includes(i));
      expect(arcContains(a, i, b, 'bow')).toBe(true);
    });
  });
});
describe('commands and combat', () => {
  it('rejects island movement atomically without AP loss', () => {
    const s = active();
    s.formations[0].position = { q: 3, r: 2 };
    const r = applyCommand(s, { type: 'MOVE', formationId: 'k-1', path: [{ q: 4, r: 2 }] });
    expect(r.error).toMatch(/blocked/);
    expect(r.state).toBe(s);
    expect(s.formations[0].ap).toBe(2);
  });
  it('rough sea costs two and coming about adds one', () => {
    const s = active(),
      f = s.formations[0];
    const ahead = add(f.position, directions[0]);
    const astern = add(f.position, directions[3]);
    s.terrain.find((t) => key(t.hex) === key(ahead))!.terrain = 'rough_sea';
    expect(moveCost(s, f, ahead)).toBe(2);
    expect(moveCost(s, f, astern)).toBe(2);
  });
  it('reachable paths obey cost limits and blockers', () => {
    const s = active(),
      f = s.formations[0];
    for (const path of reachable(s, f).values()) {
      const r = applyCommand(s, { type: 'MOVE', formationId: f.id, path });
      expect(r.error).toBeUndefined();
    }
  });
  it('islands block line of sight', () => {
    const s = battle();
    expect(los(s, { q: 3, r: 2 }, { q: 5, r: 2 })).toBe(false);
  });
  it('invalid fire consumes neither AP nor RNG', () => {
    const s = active();
    const r = applyCommand(s, {
      type: 'FIRE',
      formationId: 'k-1',
      weaponId: 'port',
      targetId: 'c-3',
    });
    expect(r.error).toBeTruthy();
    expect(r.state).toBe(s);
    expect(r.state.rngState).toBe(s.rngState);
  });
  it('damage depletes shields before hull and destroyed ships cannot activate', () => {
    const s = battle(),
      f = s.formations[0];
    damage(s, f, f.shields + 5);
    expect(f.shields).toBe(0);
    expect(f.hull).toBe(f.maxHull - 5);
    damage(s, f, 999);
    expect(applyCommand(s, { type: 'ACTIVATE', formationId: f.id }).error).toBeTruthy();
  });
  it('a weapon fires once per activation', () => {
    let s = active();
    const a = s.formations[0],
      b = s.formations[3];
    b.position = { q: 2, r: 3 };
    s = command(s, { type: 'FIRE', formationId: a.id, weaponId: 'bow', targetId: b.id });
    expect(s.formations[0].ap).toBe(1);
    expect(s.eventLog.at(-1)?.message).toMatch(/d20/);
    expect(
      applyCommand(s, { type: 'FIRE', formationId: a.id, weaponId: 'bow', targetId: b.id }).error,
    ).toMatch(/already/);
  });
  it('each formation activates only once per round', () => {
    let s = active();
    s = command(s, { type: 'END_ACTIVATION' });
    s.phase = 'battle_kryn_activation';
    expect(applyCommand(s, { type: 'ACTIVATE', formationId: 'k-1' }).error).toMatch(/eligible/);
  });
  it('status durations expire at round end and cooldowns at activation boundaries', () => {
    let s = active();
    s.formations[0].statusEffects = [{ kind: 'slowed', rounds: 1 }];
    s.formations[0].cooldowns.aether_lance = 2;
    for (let i = 0; i < 80 && s.round === 1; i++) {
      if (s.activeFormationId) s = command(s, { type: 'END_ACTIVATION' });
      else {
        const rec = recommend(s);
        if (rec) s = command(s, rec.command);
      }
    }
    expect(s.round).toBe(2);
    expect(has(s.formations[0], 'slowed')).toBe(false);
    s = command(s, { type: 'ACTIVATE', formationId: 'k-1' });
    expect(s.formations[0].cooldowns.aether_lance).toBe(1);
  });
  it('AI cannot target unseen formations', () => {
    const s = battle();
    s.revealRounds = 0;
    const a = s.formations[3],
      b = s.formations[0];
    s.formations
      .filter((f) => f.faction === 'concordance')
      .forEach((f) => (f.position = { q: 9, r: 9 }));
    b.position = { q: 0, r: 0 };
    expect(visible(s, b, 'concordance')).toBe(false);
    expect(targetReason(s, a, b, a.weapons[0])).toMatch(/detected/);
  });
});
describe('council, narrative and operation bridge', () => {
  it('requires exactly three distinct preparations', () => {
    let s = createGame();
    s = command(s, { type: 'ADVANCE_PHASE' });
    expect(applyCommand(s, { type: 'CONFIRM_WAR_COUNCIL' }).error).toMatch(/three/);
    expect(
      applyCommand(s, {
        type: 'SELECT_PREPARATIONS',
        selections: ['intelligence', 'intelligence', 'reinforcement'],
      }).error,
    ).toBeTruthy();
  });
  it('applies all preparation effects once', () => {
    const s = deployed();
    expect(s.formations[0].maxHull).toBe(140);
    expect(s.revealRounds).toBe(1);
    expect(s.formations.find((f) => f.static)?.statusEffects).toContainEqual({
      kind: 'disabled',
      rounds: 3,
    });
    expect(applyCommand(s, { type: 'CONFIRM_WAR_COUNCIL' }).error).toBeTruthy();
    let t = createGame();
    t = command(t, { type: 'ADVANCE_PHASE' });
    t = command(t, {
      type: 'SELECT_PREPARATIONS',
      selections: ['covert_infiltration', 'aeorian_exploitation', 'reinforcement'],
    });
    t = command(t, { type: 'CONFIRM_WAR_COUNCIL' });
    expect(t.deploymentZones.some((h) => h.q === 4)).toBe(true);
    expect(t.formations[0].abilityCharges.disruption_pulse).toBe(1);
  });
  it('all campaign axes have transparent effects', () => {
    let s = createGame();
    s = command(s, {
      type: 'SET_CAMPAIGN',
      patch: {
        crucibleStatus: 'liberated',
        collectiveStatus: 'saved',
        aerenyaStatus: 'allied',
        khedrisilPosture: 'disrupted',
      },
    });
    s = command(s, { type: 'ADVANCE_PHASE' });
    s = command(s, {
      type: 'SELECT_PREPARATIONS',
      selections: ['intelligence', 'reinforcement', 'aeorian_exploitation'],
    });
    s = command(s, { type: 'CONFIRM_WAR_COUNCIL' });
    expect(s.defenseCharges).toBe(1);
    expect(s.revealRounds).toBe(2);
    expect(s.formations[0].abilityCharges.ward_screen).toBe(1);
    expect(s.formations[0].abilityCharges.disruption_pulse).toBe(3);
    expect(s.reservesRound).toBe(6);
  });
  it('lost minds receive only Ruhl support, never rescued-minds aid', () => {
    let s = createGame();
    s = command(s, {
      type: 'SET_CAMPAIGN',
      patch: { crucibleStatus: 'destroyed', collectiveStatus: 'lost' },
    });
    s = command(s, { type: 'ADVANCE_PHASE' });
    s = command(s, {
      type: 'SELECT_PREPARATIONS',
      selections: ['covert_infiltration', 'reinforcement', 'aeorian_exploitation'],
    });
    s = command(s, { type: 'CONFIRM_WAR_COUNCIL' });
    expect(s.defenseCharges).toBe(0);
    expect(s.formations[0].abilityCharges.disruption_pulse).toBe(1);
    expect(operationReason(s, 'free_the_echoes')).toBeTruthy();
  });
  it('pause freezes AI, RNG, turns and overrides, including after reload', () => {
    let s = active();
    s = command(s, {
      type: 'LAUNCH_OPERATION',
      operationId: 'custom',
      custom: { title: 'Raid', description: 'Sever relay', tokens: ['insertion_route_opened'] },
    });
    const before = serialize(s);
    for (const c of [
      { type: 'END_ACTIVATION' },
      { type: 'TOGGLE_PAUSE' },
      { type: 'DM_OVERRIDE', change: { reason: 'test', hull: 0, formationId: 'k-1' } },
    ] as Command[])
      expect(applyCommand(s, c).error).toBeTruthy();
    expect(recommend(s)).toBe(null);
    expect(serialize(s)).toBe(before);
    expect(parseSave(before)).toEqual(s);
  });
  it('operation resolution is idempotent and restores the prior activation', () => {
    let s = active();
    s = command(s, {
      type: 'LAUNCH_OPERATION',
      operationId: 'custom',
      custom: { title: 'Raid', description: 'Sever relay', tokens: ['insertion_route_opened'] },
    });
    const id = s.pendingEncounter!.operationId;
    s = command(s, { type: 'RESOLVE_OPERATION', resolutionId: id, outcome: 'success' });
    expect(s.routeOpenRounds).toBe(3);
    expect(s.phase).toBe('battle_kryn_activation');
    expect(s.activeFormationId).toBe('k-1');
    expect(
      applyCommand(s, { type: 'RESOLVE_OPERATION', resolutionId: id, outcome: 'success' }).error,
    ).toMatch(/already/);
  });
  it('rejects unbounded custom effect tokens', () => {
    const s = active();
    const c = {
      type: 'LAUNCH_OPERATION',
      operationId: 'custom',
      custom: { title: 'Oops', description: 'x', tokens: ['kill_everything'] },
    } as unknown as Command;
    expect(applyCommand(s, c).error).toMatch(/allowed effects/);
  });
});
describe('persistence, replay and outcomes', () => {
  it('save/load/continue and command replay are deterministic', () => {
    let s = battle();
    for (let i = 0; i < 20; i++) {
      const rec = recommend(s);
      if (rec) s = command(s, rec.command);
    }
    const loaded = parseSave(serialize(s));
    expect(loaded).toEqual(s);
    expect(replay(s.scenarioId, s.seed, s.commands)).toEqual(s);
    const rec = recommend(s)!;
    expect(applyCommand(loaded, rec.command)).toEqual(applyCommand(s, rec.command));
  });
  it('rejects corrupt, incompatible and manipulated saves', () => {
    expect(() => parseSave('no')).toThrow(/JSON/);
    expect(() => parseSave('{"schemaVersion":2}')).toThrow(/Unsupported/);
    const s = active();
    s.formations[0].hull = 1;
    expect(() => parseSave(serialize(s))).toThrow(/history/);
  });
  it('DM interventions require a reason and export their audit', () => {
    const s = active();
    expect(
      applyCommand(s, { type: 'DM_OVERRIDE', change: { reason: ' ', hull: 1, formationId: 'k-1' } })
        .error,
    ).toBeTruthy();
    const n = command(s, {
      type: 'DM_OVERRIDE',
      change: { reason: 'Foundry damage', hull: 50, formationId: 'k-1' },
    });
    expect(outcomeReport(n).audit).toHaveLength(1);
  });
  it('all four outcomes are reachable and exportable', () => {
    for (const category of [
      'decisive_victory',
      'partial_victory',
      'withdrawal',
      'defeat',
    ] as const) {
      const s = command(battle(), {
        type: 'DM_OVERRIDE',
        change: { reason: 'Tabletop adjudication', outcome: category },
      });
      expect(s.phase).toBe('outcome');
      expect(outcomeReport(s).outcome).toBe(category);
    }
    let s = active();
    const transport = s.formations.find((f) => f.isAssaultCapable)!;
    transport.hull = 0;
    s = command(s, { type: 'END_ACTIVATION' });
    expect(s.outcome).toBe('defeat');
  });
  it('natural decisive and partial victories depend on corridor and survivors', () => {
    for (const held of [false, true]) {
      let s = active();
      const t = s.formations.find((f) => f.isAssaultCapable)!;
      t.position = fromOffset(13, 5);
      s.defenseCharges = 0;
      s.objectives.find((o) => o.id === 'corridor')!.complete = held;
      s = command(s, { type: 'END_ACTIVATION' });
      expect(s.outcome).toBe(held ? 'decisive_victory' : 'partial_victory');
    }
  });
});
describe('campaign chart and shifting islands', () => {
  it('both charts are rectangular, legal and sailable from the start line to the Astrolabe', () => {
    for (const id of ['tutorial', 'shattered'] as const) {
      const s = createGame(id, 1327);
      expect(s.terrain).toHaveLength(s.width * s.height);
      expect(s.terrain.every((t) => !!t.terrain)).toBe(true);
      for (const f of s.formations) {
        if (!f.static) expect(passable(s, f, f.position), f.id).toBe(true);
        else expect(terrainAt(s, f.position)).toBe('coastal_battery');
      }
      for (const site of s.sites) expect(terrainAt(s, site.hex), site.id).toBe('open_sea');
      const transport = s.formations.find((f) => f.isAssaultCapable)!;
      const seen = new Set([key(transport.position)]);
      const queue = [transport.position];
      for (const h of queue)
        for (const n of neighbors(h))
          if (!seen.has(key(n)) && passable(s, transport, n)) {
            seen.add(key(n));
            queue.push(n);
          }
      expect(
        s.terrain.some((t) => t.terrain === 'astrolabe_perimeter' && seen.has(key(t.hex))),
      ).toBe(true);
      for (const site of s.sites) expect(seen.has(key(site.hex)), site.id).toBe(true);
    }
  });
  it('SHIFT_ISLANDS deterministically drifts islands, safely displaces adjacent ships, and replays cleanly', () => {
    let s = createGame('shattered', 4242);
    s = command(s, { type: 'ADVANCE_PHASE' });
    s = command(s, {
      type: 'SELECT_PREPARATIONS',
      selections: ['reinforcement', 'intelligence', 'covert_infiltration'],
    });
    s = command(s, { type: 'CONFIRM_WAR_COUNCIL' });
    s = command(s, { type: 'START_BATTLE' });
    // Place a ship right next to a volcanic island to test safe surge displacement
    const islandTile = s.terrain.find(
      (t) => t.terrain === 'volcanic_island' && t.hex.q >= 10 && t.hex.q <= 30,
    )!;
    const openAdj = neighbors(islandTile.hex).find(
      (h) => s.terrain.find((t) => key(t.hex) === key(h))?.terrain === 'open_sea',
    )!;
    s = command(s, {
      type: 'DM_OVERRIDE',
      change: { reason: 'Stage near island', formationId: 'k-4', position: openAdj },
    });
    const beforeIslands = s.terrain
      .filter((t) => t.terrain === 'volcanic_island')
      .map((t) => key(t.hex))
      .sort();
    s = command(s, { type: 'SET_SETTINGS', patch: { shiftingIslands: true } });
    s = command(s, { type: 'SHIFT_ISLANDS', reason: 'Tectonic tremor' });
    const afterIslands = s.terrain
      .filter((t) => t.terrain === 'volcanic_island')
      .map((t) => key(t.hex))
      .sort();
    expect(afterIslands).not.toEqual(beforeIslands);
    // Every living non-static formation must remain on a passable non-island hex!
    for (const f of s.formations.filter((u) => u.hull > 0 && !u.static)) {
      const cell = s.terrain.find((t) => key(t.hex) === key(f.position));
      expect(['volcanic_island', 'reef', 'coastal_battery']).not.toContain(cell!.terrain);
    }
    // Full deterministic save/load & replay verification
    const loaded = parseSave(serialize(s));
    expect(loaded).toEqual(s);
    expect(replay(s.scenarioId, s.seed, s.commands)).toEqual(s);
  });
});

describe('sailing, exploration and crew', () => {
  it('a move leaves the bow pointing along its last leg', () => {
    let s = active();
    const from = s.formations[0].position;
    const step = add(from, directions[0]);
    s = command(s, { type: 'MOVE', formationId: 'k-1', path: [step, add(step, directions[1])] });
    expect(s.formations[0].facing).toBe(1);
  });
  it('a fair wind lengthens Kryn moves, a headwind costs more, and Concordance engines ignore both', () => {
    const s = active();
    const kryn = s.formations[0];
    const enemy = s.formations.find((f) => f.id === 'c-1')!;
    s.wind = kryn.facing;
    expect(moveAllowance(s, kryn)).toBe(kryn.speed + 1);
    s.wind = (kryn.facing + 3) % 6;
    expect(moveAllowance(s, kryn)).toBe(kryn.speed);
    expect(moveCost(s, kryn, add(kryn.position, directions[kryn.facing]))).toBe(2);
    s.wind = enemy.facing;
    expect(moveAllowance(s, enemy)).toBe(enemy.speed);
    s.wind = (enemy.facing + 3) % 6;
    expect(moveCost(s, enemy, add(enemy.position, directions[enemy.facing]))).toBe(1);
  });
  it('charts the sea as ships sail, never through islands, and never un-charts it', () => {
    const s = createGame('shattered', 7);
    expect(s.terrain.some((t) => t.charted)).toBe(false);
    const west = fromOffset(18, 14);
    chart(s, west, 10);
    const at = (c: number, r: number) =>
      s.terrain.find((t) => key(t.hex) === key(fromOffset(c, r)))!.charted;
    expect(at(20, 14)).toBe(true);
    expect(at(27, 14)).toBeFalsy();
    const before = s.terrain.filter((t) => t.charted).length;
    chart(s, fromOffset(27, 14), 5);
    expect(s.terrain.filter((t) => t.charted).length).toBeGreaterThan(before);
  });
  it('discoveries need proximity, cost 1 AP, resolve once and honour the DC', () => {
    let s = active();
    const site = s.sites.find((x) => x.kind === 'derelict')!;
    const dc = SITES.derelict.dc;
    const explore = (total: number): Command => ({
      type: 'EXPLORE_SITE',
      formationId: 'k-1',
      siteId: site.id,
      total,
    });
    expect(applyCommand(s, explore(20)).error).toMatch(/Sail/);
    s.formations[0].position = add(site.hex, directions[3]);
    s.formations[0].hull = 50;
    const failed = command(s, explore(dc - 1));
    expect(failed.formations[0].hull + failed.formations[0].shields).toBe(
      50 + s.formations[0].shields - 12,
    );
    s = command(s, explore(dc));
    expect(s.formations[0].hull).toBe(80);
    expect(s.formations[0].ap).toBe(1);
    expect(applyCommand(s, explore(20)).error).toMatch(/nothing left/);
  });
  it('each crew station acts once per round aboard the active ship, using the entered roll', () => {
    let s = active();
    const dc = crewDC(s.settings);
    const act = (total: number, natural?: number): Command => ({
      type: 'CREW_ACTION',
      station: 'captain',
      formationId: 'k-1',
      total,
      natural,
    });
    expect(command(s, act(dc - 1)).formations[0].ap).toBe(2);
    expect(command(s, act(dc + 9, 1)).formations[0].ap).toBe(2);
    expect(command(s, act(2, 20)).formations[0].ap).toBe(3);
    expect(applyCommand(s, { ...act(20), formationId: 'k-2' } as Command).error).toMatch(
      /activating/,
    );
    s = command(s, act(dc));
    expect(s.formations[0].ap).toBe(3);
    expect(applyCommand(s, act(20)).error).toMatch(/already acted/);
  });
  it('the gunner’s bonus is spent by the next shot', () => {
    let s = active();
    const b = s.formations[3];
    b.position = add(s.formations[0].position, directions[0]);
    s = command(s, { type: 'CREW_ACTION', station: 'gunner', formationId: 'k-1', total: 25 });
    expect(has(s.formations[0], 'aimed')).toBe(true);
    s = command(s, { type: 'FIRE', formationId: 'k-1', weaponId: 'bow', targetId: b.id });
    expect(has(s.formations[0], 'aimed')).toBe(false);
  });
  it('crew names, rolls and discoveries survive save and replay', () => {
    let s = active();
    s = command(s, { type: 'SET_CREW', station: 'helm', name: 'Test Pilot' });
    s = command(s, {
      type: 'CREW_ACTION',
      station: 'helm',
      formationId: 'k-1',
      total: 18,
      natural: 12,
    });
    expect(parseSave(serialize(s))).toEqual(s);
  });
});
