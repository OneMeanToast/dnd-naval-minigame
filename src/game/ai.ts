import { Command, GameState } from './types';
import {
  applyCommand,
  has,
  living,
  reachable,
  targetReason,
  visible,
  attackModifiers,
  passable,
} from './engine';
import { distance, fromOffset, key, neighbors } from './hex';
export function recommend(s: GameState): { command: Command; reason: string } | null {
  if (!s.phase.startsWith('battle_') || s.paused) return null;
  const side = s.phase === 'battle_kryn_activation' ? 'kryn' : 'concordance';
  if (!s.activeFormationId) {
    const candidates = living(s, side)
      .filter((f) => !f.activatedThisRound)
      .sort(
        (a, b) =>
          Number(b.isAssaultCapable) - Number(a.isAssaultCapable) || a.id.localeCompare(b.id),
      );
    if (!candidates.length) return null;
    return {
      command: { type: 'ACTIVATE', formationId: candidates[0].id },
      reason: 'Activate an eligible formation; insertion assets take priority.',
    };
  }
  const f = s.formations.find((f) => f.id === s.activeFormationId)!;
  const end = {
    command: { type: 'END_ACTIVATION' } as Command,
    reason: 'No worthwhile legal action remains; pass initiative.',
  };
  if (f.ap <= 0 || has(f, 'disabled')) return end;
  const enemies = living(s, side === 'kryn' ? 'concordance' : 'kryn').filter((e) =>
    visible(s, e, side),
  );
  const shots = enemies
    .flatMap((e) =>
      f.weapons
        .filter((w) => !targetReason(s, f, e, w))
        .map((w) => ({
          command: { type: 'FIRE', formationId: f.id, weaponId: w.id, targetId: e.id } as Command,
          score:
            20 +
            (e.isAssaultCapable ? 20 : 0) +
            (e.archetype === 'command' ? 8 : 0) +
            (e.static ? 10 : 0) +
            (e.maxHull - e.hull) / 5 +
            attackModifiers(s, f, e) +
            w.bonus,
          reason: `${e.isAssaultCapable ? 'Intercept insertion threat' : 'Engage detected target'}: ${e.name}; legal ${w.arc} arc.`,
        })),
    )
    .sort((a, b) => b.score - a.score);
  const goal = f.isAssaultCapable
    ? s.terrain
        .filter((t) => t.terrain === 'astrolabe_perimeter')
        .sort((a, b) => distance(a.hex, f.position) - distance(b.hex, f.position))[0]?.hex
    : enemies.sort(
        (a, b) =>
          distance(f.position, a.position) -
          (a.isAssaultCapable ? 3 : 0) -
          (distance(f.position, b.position) - (b.isAssaultCapable ? 3 : 0)),
      )[0]?.position;
  const routeCosts = new Map<string, number>();
  if (goal) {
    routeCosts.set(key(goal), 0);
    const queue = [goal];
    for (let i = 0; i < queue.length; i++) {
      const h = queue[i];
      for (const n of neighbors(h)) {
        if (routeCosts.has(key(n)) || !passable(s, f, n)) continue;
        routeCosts.set(key(n), routeCosts.get(key(h))! + 1);
        queue.push(n);
      }
    }
  }
  const routeDistance = (h: typeof f.position) =>
    routeCosts.get(key(h)) ?? (goal ? distance(h, goal) + 100 : 100);
  const damagedAlly = living(s, side)
    .filter((a) => a.shields < a.maxShields - 20 && distance(f.position, a.position) <= 4)
    .sort((a, b) => Number(b.isAssaultCapable) - Number(a.isAssaultCapable))[0];
  if (damagedAlly && f.abilityCharges.ward_screen > 0 && !f.cooldowns.ward_screen) {
    const c: Command = {
      type: 'USE_ABILITY',
      formationId: f.id,
      abilityId: 'ward_screen',
      target: damagedAlly.id,
    };
    if (!applyCommand(s, c).error)
      return { command: c, reason: 'Replenish a nearby ally’s protective wards.' };
  }
  if (
    f.isAssaultCapable &&
    f.hull < f.maxHull * 0.5 &&
    f.abilityCharges.repair > 0 &&
    !f.cooldowns.repair
  )
    return {
      command: { type: 'USE_ABILITY', formationId: f.id, abilityId: 'repair' },
      reason: 'Emergency repairs to preserve the insertion force.',
    };
  if (goal && f.isAssaultCapable) {
    const paths = [...reachable(s, f).values()].sort(
      (a, b) => routeDistance(a.at(-1)!) - routeDistance(b.at(-1)!),
    );
    if (paths[0] && routeDistance(paths[0].at(-1)!) < routeDistance(f.position))
      return {
        command: { type: 'MOVE', formationId: f.id, path: paths[0] },
        reason: 'Advance transport toward the insertion approach.',
      };
  }
  if (shots.length) return shots[0];
  if (f.hull < f.maxHull / 2 && f.abilityCharges.repair > 0 && !f.cooldowns.repair)
    return {
      command: { type: 'USE_ABILITY', formationId: f.id, abilityId: 'repair' },
      reason: 'Rally a damaged formation before it is lost.',
    };
  for (const turn of [-1, 1] as const) {
    if (f.static) break;
    const future = { ...f, facing: (f.facing + turn + 6) % 6 };
    if (enemies.some((e) => future.weapons.some((w) => !targetReason(s, future, e, w))))
      return {
        command: { type: 'TURN', formationId: f.id, direction: turn },
        reason: 'Turn to bring a detected enemy into a firing arc.',
      };
  }
  if (goal && !f.static) {
    const paths = [...reachable(s, f).values()].sort(
      (a, b) => routeDistance(a.at(-1)!) - routeDistance(b.at(-1)!),
    );
    if (paths[0] && routeDistance(paths[0].at(-1)!) < routeDistance(f.position))
      return {
        command: { type: 'MOVE', formationId: f.id, path: paths[0] },
        reason: 'Close on a detected threat through a legal channel.',
      };
  }
  if (!goal && !f.static) {
    const patrol = fromOffset(side === 'kryn' ? s.width - 3 : 3, Math.floor(s.height / 2));
    const paths = [...reachable(s, f).values()].sort(
      (a, b) => distance(a.at(-1)!, patrol) - distance(b.at(-1)!, patrol),
    );
    if (paths[0] && distance(paths[0].at(-1)!, patrol) < distance(f.position, patrol))
      return {
        command: { type: 'MOVE', formationId: f.id, path: paths[0] },
        reason: 'Patrol the approach; no detected enemy position is used.',
      };
  }
  return end;
}
export function runActivation(s: GameState) {
  let state = s;
  const startingRound = s.round;
  let activated = s.activeFormationId;
  for (let i = 0; i < 5; i++) {
    const suggestion = recommend(state);
    if (!suggestion) break;
    const result = applyCommand(state, suggestion.command);
    if (result.error) throw Error(`AI illegal command: ${result.error}`);
    state = result.state;
    if (suggestion.command.type === 'ACTIVATE') activated = suggestion.command.formationId;
    if (
      state.phase === 'outcome' ||
      state.round !== startingRound ||
      (activated && state.activeFormationId !== activated)
    )
      break;
  }
  return state;
}
