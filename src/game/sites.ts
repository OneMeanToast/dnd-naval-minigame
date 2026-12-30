import { SiteKind } from './types';

/**
 * Discoveries scattered through the archipelago. A Kryn vessel on or beside one can spend 1 AP
 * to investigate; the party rolls a real skill check and the DM enters the total.
 */
export const SITES: Record<
  SiteKind,
  {
    name: string;
    skill: string;
    dc: number;
    scene: string;
    success: string;
    failure: string;
  }
> = {
  derelict: {
    name: 'Drifting derelict',
    skill: 'Investigation',
    dc: 13,
    scene:
      'A gutted hull turns slowly in the swell, rigging trailing like weed. Something in the hold is still ticking.',
    success: 'Salvage timber and powder: this ship regains 30 hull.',
    failure: 'The magazine was rigged. This ship takes 12 damage.',
  },
  castaways: {
    name: 'Castaways',
    skill: 'Athletics or Medicine',
    dc: 12,
    scene:
      'Shapes cling to a broken mast, waving a scrap of violet cloth. The current is dragging them toward the rocks.',
    success: 'Saved, and the whole fleet cheers: every Kryn ship gains 10 morale.',
    failure: 'You are too late. This ship loses 10 morale.',
  },
  leyline: {
    name: 'Ley-lit shoal',
    skill: 'Arcana',
    dc: 14,
    scene:
      'Under the keel, a seam of violet light runs through the seabed. Every ward aboard starts to hum in tune.',
    success: 'Drink deep: shields fully restored and one Aether Lance charge gained.',
    failure: 'The surge grounds through your wards. This ship loses 20 shields.',
  },
  obelisk: {
    name: 'Tide obelisk',
    skill: 'History or Arcana',
    dc: 15,
    scene:
      'An Aeorian pylon stands knee-deep in the sea, its gold bands still turning. It is feeding the perimeter ahead.',
    success: 'Silence it: the Astrolabe loses one perimeter charge.',
    failure: 'It cries out. This ship is exposed for 2 rounds.',
  },
  cove: {
    name: "Smugglers' cove",
    skill: 'Persuasion or Deception',
    dc: 13,
    scene:
      'Lanterns wink from a sea cave that is on no chart. A voice calls across the water, asking what you are buying.',
    success: 'They know a way in: gain one extra special operation.',
    failure: 'They take your coin and vanish. This ship loses 10 morale.',
  },
  leviathan: {
    name: 'Leviathan’s rest',
    skill: 'Nature or Animal Handling',
    dc: 16,
    scene:
      'The reef breathes. An eye the size of a longboat opens beneath the surface and considers you.',
    success: 'It chooses other prey: the nearest detected enemy within 12 hexes takes 45 damage.',
    failure: 'It was hungry. This ship takes 25 damage.',
  },
  lighthouse: {
    name: 'Dead lighthouse',
    skill: 'Perception',
    dc: 12,
    scene:
      'The lamp has been dark for a century, but the lens is whole and the tower sees for leagues.',
    success: 'Light it: chart everything within 13 hexes and reveal the enemy for 2 rounds.',
    failure: 'The stair gives way. You chart only the nearest waters.',
  },
};
