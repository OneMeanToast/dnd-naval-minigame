import { fromWorld, world } from '@/game/hex';
import { Hex } from '@/game/types';

/** World units from a hex's centre to its corner. */
export const HEX = 2;
export const APOTHEM = (HEX * Math.sqrt(3)) / 2;

export const place = (h: Hex) => {
  const p = world(h);
  return { x: p.x * HEX, z: p.z * HEX };
};
export const hexAt = (x: number, z: number): Hex => fromWorld(x / HEX, z / HEX);

/** Camera height from which the chart takes over: cloud banks flatten, small scenery is dropped. */
export const FAR_VIEW = 125;

/** Facing 0-5 as a rotation about the vertical axis; every model is built with its bow toward +x. */
export const heading = (facing: number) => (-facing * Math.PI) / 3;

export const boardSize = (width: number, height: number) => ({
  maxX: (width - 0.5) * APOTHEM * 2,
  maxZ: (height - 1) * 1.5 * HEX,
});

/** Repeatable pseudo-random value in [0, 1) from a pair of numbers. */
export function hash(a: number, b = 0) {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
export function noise(x: number, y: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const top = hash(ix, iy) * (1 - u) + hash(ix + 1, iy) * u;
  const bottom = hash(ix, iy + 1) * (1 - u) + hash(ix + 1, iy + 1) * u;
  return top * (1 - v) + bottom * v;
}

export const COLORS = {
  kryn: '#a07bff',
  krynSoft: '#cdbcff',
  concordance: '#ff6a3d',
  gold: '#ffcc55',
  haze: '#8d86b5',
};

/** Fill styles the sea shader can paint a hex with. The order matches PAINT_COLORS. */
export enum Paint {
  none,
  move,
  deploy,
  guns,
  arcane,
  operation,
  threat,
}
export const PAINT_COLORS = [
  '#000000',
  '#4df0d0',
  '#b795ff',
  '#ff7a45',
  '#7fb4ff',
  '#ffcc55',
  '#ff3d4f',
];

/** One colour per player slot, chosen to stay apart from each other, the sea and the enemy. */
export const PLAYER_COLORS = [
  '#ffd23f',
  '#5cc8ff',
  '#7ee081',
  '#ff8fc7',
  '#ffffff',
  '#6c8fff',
  '#39e0c8',
  '#ffb27a',
];
