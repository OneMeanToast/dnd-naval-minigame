'use client';
import { STATION_IDS, STATIONS } from '@/game/crew';
import { eligible, turnOrder, visible } from '@/game/engine';
import { Command, Formation, GameState, Player, Station } from '@/game/types';
import { PLAYER_COLORS } from '@/world/layout';
import { Dialog } from './Dialogs';
import { Icon } from './icons';
import { ROLE } from './Panels';

type Send = (c: Command) => boolean;
export const captainOf = (s: GameState, f: Formation): Player | undefined =>
  s.players.find((p) => p.slot === f.captain);
export const playerName = (p: Player) => p.name || `Player ${p.slot}`;
const tint = (slot: number) => ({ '--own': PLAYER_COLORS[slot - 1] }) as React.CSSProperties;
const whole = (v: string, low: number, high: number) =>
  Math.max(low, Math.min(high, Math.round(Number(v) || 0)));

/** Eight seats, and which ships each of them commands. Works before and during a battle. */
export function PlayerSeats({ s, dispatch }: { s: GameState; dispatch: Send }) {
  const fleet = s.formations.filter((f) => f.faction === 'kryn' && f.hull > 0);
  const named = s.players.filter((p) => p.name);
  const idle = named.filter((p) => !fleet.some((f) => f.captain === p.slot));
  const free = fleet.filter((f) => f.captain === null);
  const deal = () => {
    // Warships first: the transport is the prize everyone protects, so it stays with the DM
    const queue = [
      ...free.filter((f) => !f.isAssaultCapable),
      ...free.filter((f) => f.isAssaultCapable),
    ];
    idle.forEach(
      (p, i) => queue[i] && dispatch({ type: 'ASSIGN', formationId: queue[i].id, slot: p.slot }),
    );
  };
  return (
    <>
      <div className="seats" role="table" aria-label="Players">
        <div role="row" className="seat head">
          <span />
          <span>Name</span>
          <span title="Added to the d20 when initiative is rolled">Initiative bonus</span>
          <span>Crew station (optional)</span>
        </div>
        {s.players.map((p) => (
          <div role="row" className="seat" key={p.slot} style={tint(p.slot)}>
            <i className="swatch">{p.slot}</i>
            <input
              id={`player-${p.slot}`}
              aria-label={`Player ${p.slot} name`}
              defaultValue={p.name}
              maxLength={40}
              placeholder={`Player ${p.slot}`}
              onBlur={(e) =>
                e.target.value.trim() !== p.name &&
                dispatch({ type: 'SET_PLAYER', slot: p.slot, patch: { name: e.target.value } })
              }
            />
            <input
              id={`bonus-${p.slot}`}
              aria-label={`Player ${p.slot} initiative bonus`}
              type="number"
              defaultValue={p.bonus}
              onBlur={(e) => {
                const bonus = whole(e.target.value, -10, 30);
                e.target.value = String(bonus);
                if (bonus !== p.bonus)
                  dispatch({ type: 'SET_PLAYER', slot: p.slot, patch: { bonus } });
              }}
            />
            <select
              id={`station-${p.slot}`}
              aria-label={`Player ${p.slot} crew station`}
              value={p.station ?? ''}
              onChange={(e) =>
                dispatch({
                  type: 'SET_PLAYER',
                  slot: p.slot,
                  patch: { station: (e.target.value || null) as Station | null },
                })
              }
            >
              <option value="">None</option>
              {STATION_IDS.map((id) => (
                <option key={id} value={id} title={STATIONS[id].effect}>
                  {STATIONS[id].label}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
      <div className="split">
        <h3>Who commands each ship</h3>
        <button type="button" disabled={!idle.length || !free.length} onClick={deal}>
          Give everyone a ship
        </button>
      </div>
      <div className="captains">
        {fleet.map((f) => (
          <label key={f.id} style={f.captain ? tint(f.captain) : undefined}>
            <span>
              <i className="swatch">{f.captain ?? ''}</i>
              <b>{f.name}</b>
              <small>{ROLE[f.archetype]}</small>
            </span>
            <select
              id={`captain-${f.id}`}
              value={f.captain ?? ''}
              onChange={(e) =>
                dispatch({
                  type: 'ASSIGN',
                  formationId: f.id,
                  slot: e.target.value ? Number(e.target.value) : null,
                })
              }
            >
              <option value="">The DM</option>
              {s.players.map((p) => (
                <option key={p.slot} value={p.slot}>
                  {playerName(p)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
    </>
  );
}

export function PlayersDialog({
  s,
  dispatch,
  onClose,
}: {
  s: GameState;
  dispatch: Send;
  onClose: () => void;
}) {
  return (
    <Dialog title="Players" onClose={onClose} wide>
      <p className="lede">
        Up to eight players. Give each a ship, a crew station, or both. Change it whenever someone
        arrives, leaves or loses a ship.
      </p>
      <PlayerSeats s={s} dispatch={dispatch} />
      <button className="primary" onClick={onClose}>
        Done
      </button>
    </Dialog>
  );
}

const score = (f: Formation) => Math.floor(f.initiative);

/** Everyone in the order they act, starting with whoever is up. Unseen enemies stay a question. */
export function InitiativeBar({
  s,
  onPick,
  onEdit,
}: {
  s: GameState;
  onPick: (f: Formation) => void;
  onEdit: () => void;
}) {
  const order = turnOrder(s);
  const live = s.activeFormationId ?? eligible(s)[0]?.id;
  const waiting = order.filter((f) => !f.activatedThisRound && f.id !== live);
  const current = order.filter((f) => f.id === live);
  const done = order.filter((f) => f.activatedThisRound && f.id !== live);
  const chips = (list: Formation[], round: string) => {
    const out: React.ReactNode[] = [];
    let veiled = false;
    for (const f of list) {
      if (!visible(s, f)) {
        if (!veiled)
          out.push(
            <li key={`${round}${f.id}`} className="unseen" title="Something out in the cloud">
              ?
            </li>,
          );
        veiled = true;
        continue;
      }
      veiled = false;
      const p = captainOf(s, f);
      out.push(
        <li key={`${round}${f.id}`}>
          <button
            className={`${f.faction} ${f.id === live ? 'live' : ''}`}
            style={p ? tint(p.slot) : undefined}
            onClick={() => onPick(f)}
            aria-current={f.id === live ? 'step' : undefined}
            title={`${f.name}, ${ROLE[f.archetype].toLowerCase()}. Initiative ${score(f)}.`}
          >
            <em>{score(f)}</em>
            <span>
              <b>{p ? playerName(p) : f.name}</b>
              <small>{p ? f.name : f.faction === 'kryn' ? 'DM' : ROLE[f.archetype]}</small>
            </span>
          </button>
        </li>,
      );
    }
    return out;
  };
  return (
    <nav className="panel turns" aria-label="Initiative order">
      <ol>
        {chips(current, 'now')}
        {chips(waiting, 'now')}
        <li className="next" aria-label={`Round ${s.round + 1}`}>
          Round {s.round + 1}
        </li>
        {chips(done, 'next')}
      </ol>
      <button onClick={onEdit}>Edit rolls</button>
    </nav>
  );
}

export function InitiativeDialog({
  s,
  dispatch,
  onClose,
}: {
  s: GameState;
  dispatch: Send;
  onClose: () => void;
}) {
  const order = turnOrder(s);
  // One line per player, however many ships they have; every other ship rolls for itself
  const lines = order.filter(
    (f, i) => f.captain === null || order.findIndex((x) => x.captain === f.captain) === i,
  );
  return (
    <Dialog title="Initiative" onClose={onClose}>
      <p className="lede">
        The game rolled for everyone. If your players roll real dice, type their totals over these.
      </p>
      <ul className="rolls">
        {lines.map((f) => {
          const p = captainOf(s, f);
          const seen = visible(s, f);
          return (
            <li key={f.id} className={f.faction} style={p ? tint(p.slot) : undefined}>
              <label>
                <span>
                  <b>{p ? playerName(p) : seen ? f.name : 'Unsighted enemy'}</b>
                  <small>
                    {p
                      ? order
                          .filter((x) => x.captain === p.slot)
                          .map((x) => x.name)
                          .join(', ')
                      : seen
                        ? ROLE[f.archetype]
                        : ''}
                  </small>
                </span>
                <input
                  key={f.initiative}
                  id={`roll-${f.id}`}
                  type="number"
                  defaultValue={score(f)}
                  onBlur={(e) => {
                    const total = whole(e.target.value, -20, 99);
                    if (e.target.value === '' || total === score(f)) {
                      e.target.value = String(score(f));
                      return;
                    }
                    dispatch(
                      p
                        ? { type: 'SET_INITIATIVE', slot: p.slot, total }
                        : { type: 'SET_INITIATIVE', formationId: f.id, total },
                    );
                  }}
                />
              </label>
            </li>
          );
        })}
      </ul>
      <button className="primary" onClick={onClose}>
        <Icon name="check" />
        Done
      </button>
    </Dialog>
  );
}
