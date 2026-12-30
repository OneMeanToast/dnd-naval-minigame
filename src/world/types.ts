import { Hex } from '@/game/types';

/** A one-shot visual the interface asks the world to play. Purely cosmetic. */
export type Fx = {
  id: number;
  kind: 'volley' | 'lance' | 'pulse' | 'ward' | 'mend' | 'veil' | 'blink' | 'leviathan';
  from: Hex;
  to: Hex;
  friendly: boolean;
  hit: boolean;
  text: string;
  big?: boolean;
};
