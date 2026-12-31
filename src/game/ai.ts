import { Command, Formation, GameState, Hex } from './types';
import {
  applyCommand,
  eligible,
  has,
  living,
  reachable,
  targetReason,
  visible,
  attackModifiers,
  navigable,
} from './engine';
import { directions, distance, toOffset } from './hex';
/** Sailing distance to `goal` from every hex, ignoring other ships; -1 where there is no way. */
function routeField(s: GameState, f: Formation, goal: Hex) {
  const { width: W, height: H } = s;
  const field = new Int16Array(W * H).fill(-1);
  const start = toOffset(goal);
  if (start.col < 0 || start.row < 0 || start.col >= W || start.row >= H) return field;
  const queue = [start.row * W + start.col];
  field[queue[0]] = 0;
  for (const i of queue) {
    const col = i % W;
    const row = (i - col) / W;
    const shift = row & 1;
    for (const [c, r] of [
      [col - 1, row],
      [col + 1, row],
      [col - 1 + shift, row - 1],
      [col + shift, row - 1],
      [col - 1 + shift, row + 1],
      [col + shift, row + 1],
    ]) {
      if (c < 0 || r < 0 || c >= W || r >= H) continue;
      const n = r * W + c;
      if (field[n] >= 0 || !navigable(s, f, s.terrain[n].hex)) continue;
      field[n] = field[i] + 1;
      queue.push(n);
    }
  }
  return field;
}

/** How far from its post a Concordance ship will chase, and how far it will chase a transport. */
const PURSUIT = 20;
const ALARM = 34;

/** Where a ship wants to be, using only what its own side can see. */
function heading(s: GameState, f: Formation, enemies: Formation[]): Hex | null {
  const nearest = (list: Hex[]) =>
    [...list].sort((a, b) => distance(a, f.position) - distance(b, f.position))[0] ?? null;
  const gate = () =>
    nearest(s.terrain.filter((t) => t.terrain === 'astrolabe_perimeter').map((t) => t.hex));
  const threat = [...enemies].sort(
    (a, b) =>
      distance(f.position, a.position) -
      (a.isAssaultCapable ? 3 : 0) -
      (distance(f.position, b.position) - (b.isAssaultCapable ? 3 : 0)),
  )[0];
  if (f.faction === 'kryn') {
    if (f.isAssaultCapable) {
      // Heave to behind the escorts while they clear the way, but not forever
      const escorts = living(s, 'kryn').some((x) => !x.isAssaultCapable);
      const blocked = enemies.some((e) => !e.static && distance(e.position, f.position) <= 5);
      return escorts && blocked && s.round < s.settings.maxRounds * 0.6 ? null : gate();
    }
    const charge = living(s, 'kryn').find((x) => x.isAssaultCapable);
    if (threat && (!charge || distance(threat.position, charge.position) <= 16))
      return threat.position;
    // Screen a little ahead of the transport rather than racing off alone
    const front = gate();
    if (!charge || !front) return front;
    return distance(f.position, front) > distance(charge.position, front) - 5 ? front : null;
  }
  if (threat) {
    const range = distance(threat.position, f.position);
    if (range <= (threat.isAssaultCapable ? ALARM : PURSUIT)) return threat.position;
  }
  // Nothing in reach: patrol a loose circle round the post, a different leg every round
  const leg = directions[(s.round + f.post.q + f.post.r + 600) % 6];
  const beat = [5, 4, 3, 2, 1, 0]
    .map((n) => ({ q: f.post.q + leg.q * n, r: f.post.r + leg.r * n }))
    .find((h) => navigable(s, f, h));
  return beat ?? f.post;
}

export function recommend(s: GameState): { command: Command; reason: string } | null {
  if (!s.phase.startsWith('battle_') || s.paused) return null;
  const side = s.phase === 'battle_kryn_activation' ? 'kryn' : 'concordance';
  if (!s.activeFormationId) {
    const candidates = eligible(s)
      .filter((f) => f.faction === side)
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
  const goal = heading(s, f, enemies);
  const route = goal ? routeField(s, f, goal) : null;
  const routeDistance = (h: Hex) => {
    const { col, row } = toOffset(h);
    const steps = route?.[row * s.width + col] ?? -1;
    return steps >= 0 ? steps : 1000 + (goal ? distance(h, goal) : 0);
  };
  const advance = (reason: string) => {
    const best = [...reachable(s, f).values()]
      .map((path) => ({ path, left: routeDistance(path.at(-1)!) }))
      .sort((a, b) => a.left - b.left)[0];
    return best && best.left < routeDistance(f.position)
      ? { command: { type: 'MOVE', formationId: f.id, path: best.path } as Command, reason }
      : null;
  };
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
    const move = advance('Advance transport toward the insertion approach.');
    if (move) return move;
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
    const move = advance(
      enemies.length
        ? 'Close on a detected threat through a legal channel.'
        : 'Hold station; no detected enemy position is used.',
    );
    if (move) return move;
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
