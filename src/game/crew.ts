import { GameState, Settings, Station } from './types';

/**
 * Six stations, each of which may act once per round on whichever Kryn ship is activating. Players
 * can take one on top of (or instead of) a ship. They roll a real d20; the DM enters the total.
 */
export const STATIONS: Record<
  Station,
  { label: string; action: string; skill: string; effect: string; critical: string }
> = {
  captain: {
    label: 'Captain',
    action: 'Rally the deck',
    skill: 'Persuasion or Intimidation',
    effect: 'This ship gains 1 AP.',
    critical: 'Also gains 15 morale.',
  },
  helm: {
    label: 'Helm',
    action: 'Ride the swell',
    skill: 'Survival or Water vehicles',
    effect: 'This ship moves 1 hex further with each move this round.',
    critical: 'Also shakes off Slowed and Interdicted.',
  },
  gunner: {
    label: 'Gunner',
    action: 'Lay the guns',
    skill: 'Perception or Sleight of Hand',
    effect: 'This ship’s next shot gets +5 to hit.',
    critical: 'Also gains 1 AP.',
  },
  arcanist: {
    label: 'Arcanist',
    action: 'Feed the wards',
    skill: 'Arcana or Religion',
    effect: 'This ship regains 20 shields.',
    critical: 'Regains 40 shields instead.',
  },
  bosun: {
    label: 'Bosun',
    action: 'Damage control',
    skill: 'Athletics or Carpenter’s tools',
    effect: 'This ship regains 15 hull and stops burning.',
    critical: 'Regains 30 hull instead.',
  },
  lookout: {
    label: 'Lookout',
    action: 'Read the horizon',
    skill: 'Perception or Nature',
    effect: 'Chart waters within 12 hexes and reveal the enemy this round.',
    critical: 'The enemy stays revealed next round too.',
  },
};
export const STATION_IDS = Object.keys(STATIONS) as Station[];
export const crewDC = (settings: Settings) =>
  settings.difficulty === 'story' ? 11 : settings.difficulty === 'hard' ? 15 : 13;
export const MAX_AP = 3;
/** The player at a station, or the station's own name when nobody has claimed it. */
export const crewName = (s: GameState, station: Station) =>
  s.players.find((p) => p.station === station)?.name || STATIONS[station].label;
