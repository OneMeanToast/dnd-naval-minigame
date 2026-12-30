export type AbilityId =
  | 'repair'
  | 'brace'
  | 'ward_screen'
  | 'disruption_pulse'
  | 'storm_veil'
  | 'aether_lance'
  | 'emergency_translation';
export const ABILITIES: Record<
  AbilityId,
  { label: string; target: 'self' | 'ally' | 'enemy' | 'hex'; range: number; effect: string }
> = {
  repair: { label: 'Repair', target: 'self', range: 0, effect: 'Regain 15 hull and 15 morale.' },
  brace: {
    label: 'Brace',
    target: 'self',
    range: 0,
    effect: 'Take 6 less from every hit for 2 rounds.',
  },
  ward_screen: {
    label: 'Ward ally',
    target: 'ally',
    range: 4,
    effect: 'An ally within 4 gains 25 shields and takes 6 less per hit for 2 rounds.',
  },
  disruption_pulse: {
    label: 'Disrupt',
    target: 'enemy',
    range: 4,
    effect: 'Strip 25 shields from an enemy within 4 and stop it translating.',
  },
  storm_veil: {
    label: 'Veil',
    target: 'self',
    range: 0,
    effect: 'Harder to see and to hit (−3) for 2 rounds.',
  },
  aether_lance: {
    label: 'Aether Lance',
    target: 'enemy',
    range: 7,
    effect: 'Certain hit for 30 on an enemy within 7. Then recharges for a round.',
  },
  emergency_translation: {
    label: 'Translate',
    target: 'hex',
    range: 3,
    effect: 'Blink to an empty sea hex within 3, straight through anything in the way.',
  },
};
