'use client';
import { ABILITIES, AbilityId } from '@/game/abilities';
import { crewDC, crewName, STATION_IDS, STATIONS } from '@/game/crew';
import { atFullSail, fairWind, has, moveAllowance, siteInReach } from '@/game/engine';
import { bestShot, shotForecast } from '@/game/forecast';
import { targetReason } from '@/game/engine';
import { COMPASS } from '@/game/hex';
import { SITES } from '@/game/sites';
import { Formation, GameState, Site, StatusKind, Station, Weapon } from '@/game/types';
import { Icon } from './icons';
import { Meter, ROLE } from './Panels';

const STATUS: Record<StatusKind, string> = {
  burning: 'Burning: 8 damage each round end',
  slowed: 'Slowed: moves 1 hex less',
  warded: 'Warded: takes 6 less per hit',
  interdicted: 'Interdicted: cannot translate',
  exposed: 'Exposed: easier to hit',
  disabled: 'Disabled: cannot act',
  veiled: 'Veiled: harder to see and hit',
  swift: 'Swift: moves 1 hex further',
  aimed: 'Guns laid: next shot +5',
};

export function ShipCard({ f, s }: { f: Formation; s: GameState }) {
  const captain = s.players.find((p) => p.slot === f.captain);
  return (
    <div className={`ship ${f.faction}`}>
      <h2>{f.name}</h2>
      <p>
        {captain ? `${captain.name || `Player ${captain.slot}`}, ` : ''}
        {ROLE[f.archetype].toLowerCase()}, {f.static ? 'fixed' : `heading ${COMPASS[f.facing]}`}
      </p>
      <Meter value={f.hull} max={f.maxHull} kind="hull" label />
      <Meter value={f.shields} max={f.maxShields} kind="shield" label />
      <Meter value={f.morale} max={100} kind="morale" label />
      <p className="stats">
        {!f.static && (
          <span title={fairWind(s, f) ? 'Includes 1 for a fair wind' : undefined}>
            Moves <b>{moveAllowance(s, f)}</b>
            {atFullSail(s, f) && ' full sail'}
          </span>
        )}
        <span>
          Defense <b>{f.defense}</b>
        </span>
      </p>
      {f.statusEffects.length > 0 && (
        <ul className="status">
          {f.statusEffects.map((e) => (
            <li key={e.kind} className={e.kind} title={`${STATUS[e.kind]} (${e.rounds} left)`}>
              {STATUS[e.kind].split(':')[0]}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export type DeckProps = {
  s: GameState;
  ship: Formation;
  /** The ship as it stands, or as it will be once activated. */
  ready: Formation;
  target: Formation | null;
  ability: AbilityId | null;
  raids: number;
  onAimArc: (w: Weapon | null) => void;
  onFire: (w: Weapon, target: Formation) => void;
  onTarget: (id: string) => void;
  onTurn: (d: -1 | 1) => void;
  onAbility: (id: AbilityId) => void;
  onSite: (site: Site) => void;
  onRaid: () => void;
  onEnd: () => void;
  /** Present when this ship may still let the next one act first. */
  onWait?: () => void;
};

export function Deck(p: DeckProps) {
  const { s, ship, ready } = p;
  const active = s.activeFormationId === ship.id;
  const planning = {
    ...s,
    formations: s.formations.map((f) => (f.id === ship.id ? ready : f)),
  };
  const foes = s.formations.filter((f) => f.faction === 'concordance' && f.hull > 0);
  const site = siteInReach(s, ship);
  const spent = ready.ap < 1;
  const disabled = has(ship, 'disabled');
  return (
    <section className="orders-row" aria-label={`Orders for ${ship.name}`}>
      <div className="ap" title="Action points. Moving, turning, firing and abilities each cost 1.">
        {[0, 1, 2].map(
          (i) => (i < 2 || ready.ap > 2) && <span key={i} className={i < ready.ap ? 'full' : ''} />,
        )}
        <small>
          {disabled
            ? 'Disabled this round'
            : spent
              ? 'No actions left'
              : active
                ? `${ready.ap} ${ready.ap === 1 ? 'action' : 'actions'} left`
                : 'Ready. Your first order commits this ship.'}
        </small>
      </div>
      <div className="guns">
        {ready.weapons.map((w) => {
          const inReach = foes.filter((f) => !targetReason(planning, ready, f, w));
          const target =
            p.target && inReach.includes(p.target)
              ? p.target
              : [...inReach].sort(
                  (a, b) =>
                    shotForecast(planning, ready, b, w).chance -
                    shotForecast(planning, ready, a, w).chance,
                )[0];
          const odds = target && shotForecast(planning, ready, target, w);
          const fired = ready.fired.includes(w.id);
          return (
            <button
              key={w.id}
              className={`gun ${target && target === p.target ? 'aimed' : ''}`}
              disabled={!target || spent}
              onMouseEnter={() => p.onAimArc(w)}
              onMouseLeave={() => p.onAimArc(null)}
              onFocus={() => p.onAimArc(w)}
              onBlur={() => p.onAimArc(null)}
              onClick={() => target && p.onFire(w, target)}
              title={
                odds
                  ? odds.notes.map(([n, v]) => `${n} ${v > 0 ? '+' : ''}${v}`).join(', ') +
                    ` against defense ${target!.defense}`
                  : undefined
              }
            >
              <span>
                {w.arc === 'port'
                  ? 'Port guns'
                  : w.arc === 'starboard'
                    ? 'Starboard guns'
                    : 'Bow guns'}
              </span>
              {odds ? (
                <>
                  <b>{odds.chance}%</b>
                  <small>
                    {target!.name}, {odds.min}–{odds.max} damage
                  </small>
                </>
              ) : (
                <small>{fired ? 'Reloading' : 'No target'}</small>
              )}
            </button>
          );
        })}
      </div>
      <div className="acts">
        <button onClick={() => p.onTurn(-1)} disabled={spent}>
          <Icon name="port" />
          Turn port
        </button>
        <button onClick={() => p.onTurn(1)} disabled={spent}>
          <Icon name="starboard" />
          Turn starboard
        </button>
        {(Object.keys(ABILITIES) as AbilityId[])
          .filter((id) => ship.abilityCharges[id] > 0 || (ship.cooldowns[id] ?? 0) > 0)
          .map((id) => {
            const cooling = (ready.cooldowns[id] ?? 0) > 0;
            return (
              <button
                key={id}
                className={p.ability === id ? 'on' : ''}
                disabled={spent || cooling || !(ship.abilityCharges[id] > 0)}
                onClick={() => p.onAbility(id)}
                title={ABILITIES[id].effect}
              >
                <Icon name={id} />
                {ABILITIES[id].label}
                {ship.abilityCharges[id] < 90 && (
                  <small>{cooling ? 'wait' : `×${ship.abilityCharges[id]}`}</small>
                )}
              </button>
            );
          })}
        {site && (
          <button className="gold" disabled={spent} onClick={() => p.onSite(site)}>
            <Icon name="search" />
            Investigate {SITES[site.kind].name.toLowerCase()}
          </button>
        )}
        {p.onWait && (
          <button onClick={p.onWait} title="Let the next ship in the order act first">
            Wait
          </button>
        )}
        <button
          onClick={p.onRaid}
          title="Pause the naval battle and play out a boarding or sabotage scene at the table"
        >
          <Icon name="raid" />
          Raid<small>×{p.raids}</small>
        </button>
      </div>
      <button className={`end ${spent && active ? 'primary' : ''}`} onClick={p.onEnd}>
        {active ? 'End turn' : 'Hold position'}
        <kbd>Enter</kbd>
      </button>
    </section>
  );
}

export function CrewBar({
  s,
  usable,
  onAct,
}: {
  s: GameState;
  usable: boolean;
  onAct: (st: Station) => void;
}) {
  return (
    <div className="crew" role="group" aria-label="Party stations">
      {STATION_IDS.map((id) => {
        const seat = s.crew.find((c) => c.station === id)!;
        const used = seat.usedRound >= s.round;
        const player = s.players.find((p) => p.station === id);
        return (
          <button
            key={id}
            disabled={!usable || used}
            onClick={() => onAct(id)}
            title={`${STATIONS[id].action}. ${STATIONS[id].skill}, DC ${crewDC(s.settings)}. ${STATIONS[id].effect}`}
          >
            <Icon name={id} size={22} />
            <span>
              <b>{crewName(s, id)}</b>
              <small>
                {used
                  ? 'Acted this round'
                  : player?.name
                    ? `${STATIONS[id].label}: ${STATIONS[id].action.toLowerCase()}`
                    : STATIONS[id].action}
              </small>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function EnemyCard({
  s,
  foe,
  from,
}: {
  s: GameState;
  foe: Formation;
  from: Formation | null;
}) {
  const shot = from && bestShot(s, from, foe);
  return (
    <div className="panel foe-card">
      <ShipCard f={foe} s={s} />
      {shot ? (
        <p>
          {shot.chance}% to hit with {shot.weapon.arc} guns. Click the ship again to fire.
        </p>
      ) : from ? (
        <p className="quiet">Not in any gun’s arc from here.</p>
      ) : null}
    </div>
  );
}
