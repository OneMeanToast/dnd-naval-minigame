import { arcContains, bearing, distance, radius } from './hex';
import { attackModifiers, forecast, has, los, tileAt, targetReason, terrainAt } from './engine';
import { Formation, GameState, Hex, Weapon } from './types';

/** Read-only mirrors of the combat rules, so the interface can show odds before an order is given. */
export function shotForecast(s: GameState, a: Formation, b: Formation, w: Weapon) {
  const notes: [string, number][] = [['Gunnery', w.accuracy]];
  if (bearing(b.position, a.position) === (b.facing + 3) % 6) notes.push(['Raking the stern', 2]);
  if (terrainAt(s, b.position) === 'arcane_storm' || has(b, 'veiled'))
    notes.push(['Hidden by storm', -3]);
  if (a.morale < 35) notes.push(['Shaken crew', -2]);
  if (has(a, 'exposed')) notes.push(['Your ship is exposed', -1]);
  if (forecast(s.round) === 'ash' && distance(a.position, b.position) > 3)
    notes.push(['Volcanic ash', -2]);
  if (has(b, 'exposed')) notes.push(['Target is exposed', 2]);
  if (has(a, 'aimed')) notes.push(['Gunner’s aim', 5]);
  const bonus = w.accuracy + attackModifiers(s, a, b);
  const chance = Math.max(1, Math.min(19, 21 - (b.defense - bonus))) * 5;
  const ward = has(b, 'warded') ? 6 : 0;
  return {
    chance,
    bonus,
    notes,
    min: Math.max(0, w.dice + w.bonus - ward),
    max: Math.max(0, w.dice * w.sides + w.bonus - ward),
  };
}
export function bestShot(s: GameState, a: Formation, b: Formation) {
  return a.weapons
    .filter((w) => !targetReason(s, a, b, w))
    .map((weapon) => ({ weapon, ...shotForecast(s, a, b, weapon) }))
    .sort((x, y) => y.chance * (y.min + y.max) - x.chance * (x.min + x.max))[0];
}
/** Every sea hex a weapon could reach from where the ship now sits. */
export function weaponArc(s: GameState, f: Formation, w: Weapon): Hex[] {
  return radius(f.position, w.maxRange).filter(
    (h) =>
      distance(h, f.position) >= w.minRange &&
      tileAt(s, h) &&
      arcContains(f.position, f.facing, h, w.arc) &&
      los(s, f.position, h),
  );
}
/** The ship as it will be the moment it is activated, for planning before committing. */
export function readied(f: Formation): Formation {
  return {
    ...f,
    ap: has(f, 'disabled') ? 0 : 2,
    fired: [],
    cooldowns: Object.fromEntries(
      Object.entries(f.cooldowns).map(([k, v]) => [k, Math.max(0, v - 1)]),
    ),
  };
}
