import { arcContains, bearing, distance } from '@/game/hex';
import { Formation, GameState, Hex, Weapon } from '@/game/types';
import {
  applyCommand,
  attackModifiers,
  has,
  living,
  los,
  moveCost,
  nextPrompt,
  passable,
  reachable,
  targetReason,
  terrainAt,
  visible,
} from '@/game/engine';

export {
  applyCommand,
  arcContains,
  attackModifiers,
  has,
  living,
  los,
  moveCost,
  nextPrompt,
  passable,
  reachable,
  targetReason,
  terrainAt,
  visible,
};

export function distanceSafe(a: Hex, b: Hex): number {
  return distance(a, b);
}

/** Concise tabletop callsign replacing cryptic database IDs (e.g. "K-6" -> "★ TRANSPORT"). */
export function getShipShortLabel(f: Formation): string {
  const numMatch = f.id.match(/(\d+)$/);
  const num = numMatch ? ` ${numMatch[1]}` : '';
  if (f.isAssaultCapable) return '★ TRANSPORT';
  switch (f.archetype) {
    case 'command':
      return 'FLAGSHIP';
    case 'line':
      return `LINE${num}`;
    case 'interceptor':
      return `INTERCEPT${num}`;
    case 'ward':
      return `WARD${num}`;
    case 'hunter':
      return f.id === 'c-reserve' ? 'RESERVE' : `HUNTER${num}`;
    case 'interdictor':
      return 'INTERDICT';
    case 'battery':
      return `BATTERY${num}`;
    default:
      return f.id.toUpperCase();
  }
}

/** Compact role descriptor for fleet roster and inspection panels. */
export function getShipRoleTag(f: Formation): string {
  if (f.isAssaultCapable) return 'VIP Convoy';
  switch (f.archetype) {
    case 'command':
      return 'Flagship';
    case 'line':
      return 'Line-of-Battle';
    case 'interceptor':
      return 'Fast Raider';
    case 'ward':
      return 'Ward Support';
    case 'hunter':
      return 'Fast Flanker';
    case 'interdictor':
      return 'Interdictor (R3)';
    case 'battery':
      return 'Coastal Fort';
    default:
      return f.archetype;
  }
}

export interface ShotModifier {
  label: string;
  delta: number;
  tone: 'pos' | 'neg';
}

export interface ShotBreakdown {
  hitChancePct: number;
  totalMod: number;
  targetAC: number;
  minDmg: number;
  maxDmg: number;
  critMinDmg: number;
  critMaxDmg: number;
  wardReduction: number;
  modifiers: ShotModifier[];
}

/**
 * Pure read-only mirror of engine.ts attackModifiers & damage roll math
 * so the HUD can display an XCOM-grade Shot Telemetry breakdown before firing.
 */
export function getShotBreakdown(
  s: GameState,
  attacker: Formation,
  target: Formation,
  weapon: Weapon
): ShotBreakdown {
  const modifiers: ShotModifier[] = [
    { label: 'Gunnery', delta: weapon.accuracy, tone: weapon.accuracy >= 0 ? 'pos' : 'neg' },
  ];

  const isSternRake = bearing(target.position, attacker.position) === (target.facing + 3) % 6;
  if (isSternRake) {
    modifiers.push({ label: 'Stern Rake', delta: 2, tone: 'pos' });
  }

  const inStorm = terrainAt(s, target.position) === 'arcane_storm';
  const isVeiled = has(target, 'veiled');
  if (inStorm || isVeiled) {
    modifiers.push({
      label: isVeiled && inStorm ? 'Storm & Veil' : isVeiled ? 'Storm Veil' : 'Storm Cover',
      delta: -3,
      tone: 'neg',
    });
  }

  if (attacker.morale < 35) {
    modifiers.push({ label: 'Shaken Morale', delta: -2, tone: 'neg' });
  }
  if (has(attacker, 'exposed')) {
    modifiers.push({ label: 'Attacker Exposed', delta: -1, tone: 'neg' });
  }
  if (s.round === 2 && distance(attacker.position, target.position) > 3) {
    modifiers.push({ label: 'Volcanic Ash (R2)', delta: -2, tone: 'neg' });
  }
  if (has(target, 'exposed')) {
    modifiers.push({ label: 'Target Exposed', delta: 2, tone: 'pos' });
  }

  const totalMod = weapon.accuracy + attackModifiers(s, attacker, target);
  // Natural 1 always misses, natural 20 always hits -> clamped to [5%, 95%]
  const neededRoll = target.defense - totalMod;
  const hitFaces = Math.max(1, Math.min(19, 21 - neededRoll));
  const hitChancePct = hitFaces * 5;

  const wardReduction = has(target, 'warded') ? 6 : 0;
  const rawMin = weapon.dice + weapon.bonus;
  const rawMax = weapon.dice * weapon.sides + weapon.bonus;

  return {
    hitChancePct,
    totalMod,
    targetAC: target.defense,
    minDmg: Math.max(0, rawMin - wardReduction),
    maxDmg: Math.max(0, rawMax - wardReduction),
    critMinDmg: Math.max(0, rawMin * 2 - wardReduction),
    critMaxDmg: Math.max(0, rawMax * 2 - wardReduction),
    wardReduction,
    modifiers,
  };
}

/**
 * Pure read-only XCOM destination sightline query:
 * returns every detected enemy vessel reachable by at least one unspent weapon
 * if `unit` sailed to `hypotheticalHex` keeping its current facing.
 */
export function getTargetsFromHex(
  s: GameState,
  unit: Formation,
  hypotheticalHex: Hex
): { target: Formation; weaponLabel: string }[] {
  const results: { target: Formation; weaponLabel: string }[] = [];
  if (unit.hull <= 0 || has(unit, 'disabled')) return results;

  const readyWeapons = unit.weapons.filter(
    (w) => !unit.fired.includes(w.id) && (unit.cooldowns[w.id] ?? 0) <= 0
  );
  if (readyWeapons.length === 0) return results;

  for (const enemy of s.formations) {
    if (enemy.faction === unit.faction || enemy.hull <= 0) continue;
    if (!visible(s, enemy, unit.faction)) continue;
    const d = distance(hypotheticalHex, enemy.position);
    if (!los(s, hypotheticalHex, enemy.position)) continue;

    const matching = readyWeapons.find(
      (w) =>
        d >= w.minRange &&
        d <= w.maxRange &&
        arcContains(hypotheticalHex, unit.facing, enemy.position, w.arc)
    );
    if (matching) {
      results.push({ target: enemy, weaponLabel: matching.label });
    }
  }
  return results;
}

/** Computes total movement cost and terrain hazards along a reachable path. */
export function summarizeMovePath(
  s: GameState,
  unit: Formation,
  path: Hex[]
): { cost: number; entersStorm: boolean; entersRough: boolean; includesReverse: boolean } {
  let prev = unit.position;
  let cost = 0;
  let entersStorm = false;
  let entersRough = false;
  let includesReverse = false;

  for (const step of path) {
    const t = terrainAt(s, step);
    if (t === 'rough_sea') entersRough = true;
    if (bearing(prev, step) === (unit.facing + 3) % 6) includesReverse = true;
    cost += moveCost(s, unit, step, prev);
    prev = step;
  }
  if (path.length > 0 && terrainAt(s, path[path.length - 1]) === 'arcane_storm') {
    entersStorm = true;
  }
  return { cost, entersStorm, entersRough, includesReverse };
}

const COMPASS_HEADINGS = ['East', 'Southeast', 'Southwest', 'West', 'Northwest', 'Northeast'];

/** Pure UI-layer formatter translating raw engine facing indices into readable nautical copy. */
export function formatChronicleMessage(message: string): string {
  return message.replace(/\bfacing ([0-5])\b/gi, (_, idx) => {
    const dir = COMPASS_HEADINGS[Number(idx)] ?? idx;
    return `heading ${dir}`;
  });
}
