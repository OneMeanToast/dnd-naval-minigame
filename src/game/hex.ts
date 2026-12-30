import { Hex } from './types';
export const directions: Hex[] = [
  { q: 1, r: 0 },
  { q: 0, r: 1 },
  { q: -1, r: 1 },
  { q: -1, r: 0 },
  { q: 0, r: -1 },
  { q: 1, r: -1 },
];
export const key = (h: Hex) => `${h.q},${h.r}`;
export const equal = (a: Hex, b: Hex) => a.q === b.q && a.r === b.r;
export const add = (a: Hex, b: Hex): Hex => ({ q: a.q + b.q, r: a.r + b.r });
export const distance = (a: Hex, b: Hex) =>
  (Math.abs(a.q - b.q) + Math.abs(a.q + a.r - b.q - b.r) + Math.abs(a.r - b.r)) / 2;
export const neighbors = (a: Hex) => directions.map((d) => add(a, d));
export function radius(c: Hex, n: number) {
  const out: Hex[] = [];
  for (let q = -n; q <= n; q++)
    for (let r = Math.max(-n, -q - n); r <= Math.min(n, -q + n); r++) out.push(add(c, { q, r }));
  return out;
}
export const ring = (c: Hex, n: number) => radius(c, n).filter((h) => distance(c, h) === n);
export const rotate = (h: Hex, steps = 1): Hex => {
  let p = { ...h };
  for (let i = 0; i < ((steps % 6) + 6) % 6; i++) p = { q: -p.r || 0, r: p.q + p.r || 0 };
  return p;
};
export const world = (h: Hex) => ({ x: Math.sqrt(3) * (h.q + h.r / 2), z: 1.5 * h.r });
export function roundHex(q: number, r: number): Hex {
  let x = Math.round(q),
    z = Math.round(r);
  const y = Math.round(-q - r);
  if (Math.abs(x - q) > Math.abs(y + q + r) && Math.abs(x - q) > Math.abs(z - r)) x = -y - z;
  else if (Math.abs(z - r) > Math.abs(y + q + r)) z = -x - y;
  return { q: x, r: z };
}
export const fromWorld = (x: number, z: number) => roundHex(x / Math.sqrt(3) - z / 3, (z * 2) / 3);
export function line(a: Hex, b: Hex) {
  const n = distance(a, b);
  if (!n) return [a];
  return Array.from({ length: n + 1 }, (_, i) =>
    roundHex(a.q + ((b.q - a.q) * i) / n + 1e-6, a.r + ((b.r - a.r) * i) / n + 2e-6),
  );
}
export function bearing(a: Hex, b: Hex) {
  const d = world({ q: b.q - a.q, r: b.r - a.r });
  return ((Math.round(Math.atan2(d.z, d.x) / (Math.PI / 3)) % 6) + 6) % 6;
}
export function arcContains(a: Hex, facing: number, b: Hex, arc: string) {
  const relative = (bearing(a, b) - facing + 6) % 6;
  return (
    arc === 'all' ||
    (arc === 'bow'
      ? relative === 0
      : arc === 'starboard'
        ? [1, 2].includes(relative)
        : [4, 5].includes(relative))
  );
}

/** Column/row (odd rows shifted right) for a rectangular sea chart. */
export const toOffset = (h: Hex) => ({ col: h.q + (h.r - (h.r & 1)) / 2, row: h.r });
export const fromOffset = (col: number, row: number): Hex => ({
  q: col - (row - (row & 1)) / 2,
  r: row,
});

export const COMPASS = ['east', 'southeast', 'southwest', 'west', 'northwest', 'northeast'];
/** Chart reference such as "K12": column letters, then row number. */
export function gridRef(h: Hex) {
  const { col, row } = toOffset(h);
  const letters =
    (col >= 26 ? String.fromCharCode(64 + Math.floor(col / 26)) : '') +
    String.fromCharCode(65 + (col % 26));
  return `${letters}${row + 1}`;
}
