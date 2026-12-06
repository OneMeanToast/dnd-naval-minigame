import { distance } from '@/game/hex';
import { Hex } from '@/game/types';

export {
  applyCommand,
  attackModifiers,
  living,
  los,
  nextPrompt,
  passable,
  reachable,
  targetReason,
  terrainAt,
  visible,
} from '@/game/engine';

export function distanceSafe(a: Hex, b: Hex): number {
  return distance(a, b);
}
