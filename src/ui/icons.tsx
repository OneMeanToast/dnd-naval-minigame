import { Station } from '@/game/types';

/** Small hand-drawn icon set on a 24-unit grid, stroked in the current text colour. */
const PATHS = {
  captain: 'M4 15h16l1 3H3zM5 15l-1-7 5 3 3-6 3 6 5-3-1 7',
  helm: 'M12 5a7 7 0 100 14 7 7 0 000-14zm0 5a2 2 0 100 4 2 2 0 000-4zM12 2v8m0 4v8M2 12h8m4 0h8M5 5l5.500 5.500m3 3L19 19M19 5l-5.500 5.500m-3 3L5 19',
  gunner:
    'M3 10l12-4 1.500 4.500-12 4zM15 6l3-1 1.500 4.500-3 1M7 18a2.500 2.500 0 100-.1M5 14l1 2m5-4l1 3H9M21 3l1-1m0 6h1',
  arcanist: 'M12 3l7 9-7 9-7-9zM5 12h14M12 3l-3 9 3 9 3-9z',
  bosun: 'M14 4l6 6-3 3-6-6zM12.500 8.500L4 17l3 3 8.500-8.500',
  lookout: 'M3 9l13-4 2 6-13 4zM18 6l3-1 1.300 4-3 1M10 14l-3 7m4-7l4 7',
  sail: 'M12 3v14M12 4c5 2 7 6 7 10h-7M11 7c-3 2-5 4-5 7h5M3 17h18l-3 4H6z',
  gun: 'M12 3v4m0 10v4M3 12h4m10 0h4M12 7a5 5 0 100 10 5 5 0 000-10z',
  port: 'M8 5L3 10l5 5M3 10h11a6 6 0 010 11h-3',
  starboard: 'M16 5l5 5-5 5M21 10H10a6 6 0 000 11h3',
  repair: 'M12 5v14M5 12h14',
  brace: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z',
  ward_screen: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM12 8v8M8 12h8',
  disruption_pulse: 'M13 2L5 14h6l-1 8 9-13h-6z',
  storm_veil: 'M3 9c3-4 6 4 9 0s6 4 9 0M3 15c3-4 6 4 9 0s6 4 9 0',
  aether_lance: 'M3 21L21 3M15 3h6v6M4 14l6 6',
  emergency_translation: 'M4 12a4 4 0 108 0 4 4 0 00-8 0zM15 8l4 4-4 4M12 12h7',
  search: 'M10 4a6 6 0 100 12 6 6 0 000-12zM14.500 14.500L21 21',
  raid: 'M5 3l14 14m0 0l-3 3m3-3l2 4M19 3L5 17m0 0l3 3m-3-3l-2 4',
  menu: 'M4 7h16M4 12h16M4 17h16',
  undo: 'M8 5L3 10l5 5M3 10h11a5 5 0 010 10H9',
  sound: 'M4 9v6h4l5 4V5L8 9zM16 9c2 2 2 4 0 6M19 6c4 4 4 8 0 12',
  mute: 'M4 9v6h4l5 4V5L8 9zM16 9l6 6m0-6l-6 6',
  map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14m6-12v14',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  down: 'M12 3v13m-5-5l5 5 5-5M5 21h14',
  people:
    'M9 11a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM3 20c0-4 3-6 6-6s6 2 6 6M16 4.500a3.500 3.500 0 010 6.500M18 14.500c2 1 3 3 3 5.500',
  threat: 'M12 3L2 20h20zM12 9v5m0 3v.5',
  close: 'M5 5l14 14M19 5L5 19',
  die: 'M12 2l9 5v10l-9 5-9-5V7zM12 2L7 14h10zM3 7l4 7m14-7l-4 7M7 14l5 8 5-8M3 17l4-3m14 3l-4-3',
  check: 'M4 13l5 5L20 6',
  wind: 'M3 9h11a3 3 0 10-3-3M3 14h15a3 3 0 11-3 3',
} as const;
export type IconName = keyof typeof PATHS;
export function Icon({ name, size = 20 }: { name: IconName | Station; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
