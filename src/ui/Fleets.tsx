'use client';
import { useState } from 'react';
import { CLASSES, DEFAULT_FLEETS, fleetSize, MOST_PER_CLASS, MOST_PER_SIDE } from '@/game/fleets';
import { Archetype, Command, Faction, Fleet, GameState } from '@/game/types';
import { ROLE } from './Panels';

const SIDE: Record<Faction, string> = { kryn: 'Kryn fleet', concordance: 'Concordance' };
const NOTE: Record<Archetype, string> = {
  transport: 'Must reach the gold. Lose them all and the battle is lost',
  line: 'Heavy hull and an aether lance',
  ward: 'Restores shields on nearby ships',
  interceptor: 'Fast, far-sighted, fragile',
  command: 'The biggest target; worth an objective',
  interdictor: 'Strips shields, blocks translation',
  hunter: 'Fast pickets that find you first',
  battery: 'Fixed guns. Silence them all to open the corridor',
};
/** Rough fighting worth, used only to compare a custom match-up with the one that was tested. */
const WORTH: Record<Archetype, number> = {
  transport: 1,
  line: 3,
  ward: 2,
  interceptor: 1.5,
  command: 3,
  interdictor: 2.5,
  hunter: 1.5,
  battery: 1.5,
};
const worth = (f: Fleet) =>
  Object.entries(f).reduce((a, [k, n]) => a + WORTH[k as Archetype] * n, 0);
const clip = (n: number, low = 0) => Math.max(low, Math.min(MOST_PER_CLASS, n));

export function FleetBuilder({ s, dispatch }: { s: GameState; dispatch: (c: Command) => boolean }) {
  const base = DEFAULT_FLEETS[s.scenarioId];
  const odds = worth(s.fleets.concordance) / worth(s.fleets.kryn);
  const edge = odds / (worth(base.concordance) / worth(base.kryn));
  const set = (faction: Faction, fleet: Fleet) => dispatch({ type: 'SET_FLEET', faction, fleet });
  const scale = (faction: Faction, by: number) =>
    set(
      faction,
      Object.fromEntries(
        Object.entries(base[faction]).map(([k, n]) => [
          k,
          // One flagship and one transport are plenty at any size, unless added by hand
          k === 'command' || k === 'transport' ? n : n && clip(Math.round(n * by), 1),
        ]),
      ),
    );
  return (
    <>
      <div className="fleets">
        {(['kryn', 'concordance'] as const).map((side) => {
          const fleet = s.fleets[side];
          const total = fleetSize(fleet);
          return (
            <section key={side} className={side}>
              <h2>
                {SIDE[side]} <b>{total}</b>
              </h2>
              <div className="row sizes" role="group" aria-label={`${SIDE[side]} size`}>
                {(
                  [
                    ['Half', 0.5],
                    ['Standard', 1],
                    ['Large', 1.5],
                    ['Vast', 2],
                  ] as const
                ).map(([label, by]) => (
                  <button key={label} onClick={() => scale(side, by)}>
                    {label}
                  </button>
                ))}
              </div>
              <ul>
                {CLASSES[side].map((a) => {
                  const n = fleet[a] ?? 0;
                  const least = a === 'transport' ? 1 : 0;
                  return (
                    <li key={a}>
                      <span>
                        <b>{ROLE[a]}</b>
                        <small>{NOTE[a]}</small>
                      </span>
                      <button
                        aria-label={`One fewer ${ROLE[a]}`}
                        disabled={n <= least || total <= 1}
                        onClick={() => set(side, { ...fleet, [a]: n - 1 })}
                      >
                        −
                      </button>
                      <output>{n}</output>
                      <button
                        aria-label={`One more ${ROLE[a]}`}
                        disabled={n >= MOST_PER_CLASS || total >= MOST_PER_SIDE}
                        onClick={() => set(side, { ...fleet, [a]: n + 1 })}
                      >
                        +
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      <p className="effect">
        {edge > 1.6
          ? 'Far harder than the match-up this was tuned for. Expect to lose ships.'
          : edge > 1.15
            ? 'Harder than the match-up this was tuned for.'
            : edge < 0.6
              ? 'Far easier than the match-up this was tuned for.'
              : edge < 0.87
                ? 'Easier than the match-up this was tuned for.'
                : 'About as hard as the match-up this was tuned for.'}{' '}
        Every Kryn ship is a turn someone takes each round: {fleetSize(s.fleets.kryn)} here.
      </p>
    </>
  );
}

/** Mid-battle arrivals for either side, at the edge of the chart or anywhere the DM points. */
export function Reinforce({
  dispatch,
  onPlace,
}: {
  dispatch: (c: Command) => boolean;
  onPlace: (faction: Faction, archetype: Archetype) => void;
}) {
  const [pick, setPick] = useState('kryn line');
  const [faction, archetype] = pick.split(' ') as [Faction, Archetype];
  return (
    <div className="row reinforce">
      <select
        id="reinforce"
        aria-label="Ship to add"
        value={pick}
        onChange={(e) => setPick(e.target.value)}
      >
        {(['kryn', 'concordance'] as const).map((side) => (
          <optgroup key={side} label={SIDE[side]}>
            {CLASSES[side]
              .filter((a) => a !== 'battery')
              .map((a) => (
                <option key={a} value={`${side} ${a}`}>
                  {ROLE[a]}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
      <button onClick={() => dispatch({ type: 'REINFORCE', faction, archetype })}>
        Send it in from the {faction === 'kryn' ? 'west' : 'east'}
      </button>
      <button onClick={() => onPlace(faction, archetype)}>Place it on the map</button>
    </div>
  );
}
