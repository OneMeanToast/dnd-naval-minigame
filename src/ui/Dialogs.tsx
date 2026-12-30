'use client';
import { FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import { crewDC, STATIONS } from '@/game/crew';
import {
  briefMarkdown,
  EFFECTS,
  effectPreview,
  OPERATIONS,
  operationReason,
} from '@/game/operations';
import { outcomeReport, summary } from '@/game/persistence';
import { SITES } from '@/game/sites';
import {
  Archetype,
  BattleOutcome,
  Command,
  EffectToken,
  Faction,
  Formation,
  GameState,
  OperationOutcome,
  Override,
  Site,
  Station,
  StatusKind,
} from '@/game/types';
import { Reinforce } from './Fleets';
import { Icon } from './icons';

export function Dialog({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose?: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    (ref.current?.querySelector<HTMLElement>('[data-first]') ?? ref.current)?.focus();
    return () => before?.focus?.();
  }, []);
  return (
    <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div
        ref={ref}
        className={`dialog ${wide ? 'wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose?.();
          if (e.key === 'Tab') {
            const all = [
              ...ref.current!.querySelectorAll<HTMLElement>(
                'button:not(:disabled),input,select,textarea',
              ),
            ];
            const edge = e.shiftKey ? all[0] : all.at(-1);
            if (document.activeElement === edge) {
              e.preventDefault();
              (e.shiftKey ? all.at(-1) : all[0])?.focus();
            }
          }
        }}
      >
        <header>
          <h1>{title}</h1>
          {onClose && (
            <button className="x" onClick={onClose} aria-label="Close">
              <Icon name="close" />
            </button>
          )}
        </header>
        {children}
      </div>
    </div>
  );
}

export async function copy(text: string, done: (m: string) => void) {
  try {
    await navigator.clipboard.writeText(text);
    done('Copied.');
  } catch {
    done('This browser blocked copying. Select the text by hand instead.');
  }
}
export function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export type Roll = { total: number; natural?: number };
/** One skill check. The player rolls real dice and the DM types the total, or the app rolls. */
function Check({
  skill,
  dc,
  onRoll,
  action,
}: {
  skill: string;
  dc: number;
  onRoll: (r: Roll) => void;
  action: string;
}) {
  const [total, setTotal] = useState('');
  const [natural, setNatural] = useState<number | undefined>();
  const [mod, setMod] = useState('5');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (natural || total !== '')
      onRoll({
        total: Math.max(-20, Math.min(99, Math.round(Number(total || natural)))),
        natural,
      });
  };
  const roll = () => {
    const n = 1 + Math.floor(Math.random() * 20);
    onRoll({ total: n + (Math.round(Number(mod)) || 0), natural: n });
  };
  return (
    <form className="check" onSubmit={submit}>
      <div className="dc">
        <b>{dc}</b>
        <span>
          or higher, with
          <br />
          {skill}
        </span>
      </div>
      <label>
        Total rolled at the table
        <input
          id="roll-total"
          data-first
          type="number"
          inputMode="numeric"
          min={-20}
          max={99}
          value={total}
          onChange={(e) => setTotal(e.target.value)}
        />
      </label>
      <fieldset>
        <legend>On the die</legend>
        {(
          [
            [20, 'Natural 20'],
            [1, 'Natural 1'],
          ] as const
        ).map(([n, label]) => (
          <button
            key={n}
            type="button"
            className={natural === n ? 'on' : ''}
            aria-pressed={natural === n}
            onClick={() => setNatural(natural === n ? undefined : n)}
          >
            {label}
          </button>
        ))}
      </fieldset>
      <button className="primary" disabled={!natural && total === ''}>
        {action}
      </button>
      <div className="auto">
        <button type="button" onClick={roll}>
          <Icon name="die" />
          Roll it here
        </button>
        <label>
          with modifier{' '}
          <input
            id="roll-mod"
            type="number"
            value={mod}
            min={-5}
            max={25}
            onChange={(e) => setMod(e.target.value)}
          />
        </label>
      </div>
    </form>
  );
}
export function CrewDialog({
  s,
  station,
  ship,
  onRoll,
  onClose,
}: {
  s: GameState;
  station: Station;
  ship: Formation;
  onRoll: (r: Roll) => void;
  onClose: () => void;
}) {
  const spec = STATIONS[station];
  const player = s.players.find((p) => p.station === station);
  return (
    <Dialog title={spec.action} onClose={onClose}>
      <p className="lede">
        {player?.name || `The ${spec.label.toLowerCase()}`} acts aboard {ship.name}. This costs the
        ship nothing, once per round.
      </p>
      <p>
        <b>On a success:</b> {spec.effect}
      </p>
      <p>
        <b>On a natural 20:</b> {spec.critical}
      </p>
      <Check skill={spec.skill} dc={crewDC(s.settings)} onRoll={onRoll} action="Resolve" />
    </Dialog>
  );
}
export function SiteDialog({
  site,
  ship,
  onRoll,
  onClose,
}: {
  site: Site;
  ship: Formation;
  onRoll: (r: Roll) => void;
  onClose: () => void;
}) {
  const spec = SITES[site.kind];
  return (
    <Dialog title={spec.name} onClose={onClose}>
      <p className="lede">{spec.scene}</p>
      <p>
        <b>Success:</b> {spec.success}
      </p>
      <p>
        <b>Failure:</b> {spec.failure}
      </p>
      <p className="quiet">
        Any one player rolls. Costs {ship.name} 1 action, and there is only one attempt.
      </p>
      <Check skill={spec.skill} dc={spec.dc} onRoll={onRoll} action="Investigate" />
    </Dialog>
  );
}

const EFFECT_NAMES: Record<EffectToken, string> = {
  enemy_command_disrupted: 'Disable the enemy flagship and delay reserves',
  coastal_defense_disabled: 'Disable a coastal battery',
  friendly_reinforcement: 'Repair the Kryn fleet',
  enemy_intelligence_revealed: 'Reveal the enemy',
  insertion_route_opened: 'Open the insertion corridor',
  friendly_morale_restored: 'Restore fleet morale',
  enemy_shields_reduced: 'Weaken every enemy shield',
};
export function RaidDialog({
  s,
  dispatch,
  onClose,
}: {
  s: GameState;
  dispatch: (c: Command) => boolean;
  onClose: () => void;
}) {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [tokens, setTokens] = useState<EffectToken[]>([]);
  const go = (c: Command) => dispatch(c) && onClose();
  const blocked = operationReason(s, 'custom');
  return (
    <Dialog title="Send the party on a raid" onClose={onClose} wide>
      <p className="lede">
        The sea battle freezes while you play a short scene in Foundry or at the table.{' '}
        {s.specialOperationsRemaining} {s.specialOperationsRemaining === 1 ? 'raid' : 'raids'} left
        this battle.
      </p>
      <ul className="raids">
        {Object.entries(OPERATIONS).map(([id, op]) => {
          const why = operationReason(s, id);
          return (
            <li key={id}>
              <button
                disabled={!!why}
                onClick={() => go({ type: 'LAUNCH_OPERATION', operationId: id })}
              >
                <b>{op.title}</b>
                <span>{op.objective}</span>
                <small>{why ?? `Success: ${EFFECT_NAMES[op.token].toLowerCase()}.`}</small>
              </button>
            </li>
          );
        })}
      </ul>
      <details>
        <summary>The players have a better idea</summary>
        <label>
          What are they doing?
          <input
            id="raid-title"
            value={title}
            maxLength={100}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Steal the harbour tug"
          />
        </label>
        <label>
          Describe the scene
          <textarea
            id="raid-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
          />
        </label>
        <fieldset className="chips">
          <legend>If it works (choose one or two)</legend>
          {EFFECTS.map((t) => (
            <button
              type="button"
              key={t}
              aria-pressed={tokens.includes(t)}
              className={tokens.includes(t) ? 'on' : ''}
              disabled={!tokens.includes(t) && tokens.length > 1}
              onClick={() =>
                setTokens(tokens.includes(t) ? tokens.filter((x) => x !== t) : [...tokens, t])
              }
            >
              {EFFECT_NAMES[t]}
            </button>
          ))}
        </fieldset>
        <button
          className="primary"
          disabled={!!blocked || !title.trim() || !text.trim() || !tokens.length}
          onClick={() =>
            go({
              type: 'LAUNCH_OPERATION',
              operationId: 'custom',
              custom: { title, description: text, tokens },
            })
          }
        >
          Launch this raid
        </button>
        {blocked && <p className="quiet">{blocked}</p>}
      </details>
    </Dialog>
  );
}
export function EncounterDialog({
  s,
  dispatch,
  say,
}: {
  s: GameState;
  dispatch: (c: Command) => boolean;
  say: (m: string) => void;
}) {
  const e = s.pendingEncounter!;
  const [outcome, setOutcome] = useState<OperationOutcome>('success');
  const [notes, setNotes] = useState('');
  const names: Record<OperationOutcome, string> = {
    success: 'Success',
    partial_success: 'Partial success',
    failure: 'Failure',
    aborted: 'Called off',
  };
  const target = s.formations.find((f) => f.id === e.targetFormationId);
  return (
    <Dialog title={e.title} wide>
      <p className="lede">{e.encounterObjective}</p>
      <div className="two">
        <div>
          <h3>Opposition</h3>
          <p>{e.suggestedEnemies.join(', ')}</p>
          <h3>Hazards</h3>
          <p>{e.hazards.join(', ')}</p>
        </div>
        <div>
          <h3>Where</h3>
          <p>{target ? `Aboard ${target.name}` : 'Your choice'}</p>
          <h3>Aim for</h3>
          <p>{e.suggestedDurationMinutes} minutes of play</p>
        </div>
      </div>
      <div className="row">
        <button onClick={() => copy(briefMarkdown(e), say)}>Copy brief for Foundry</button>
        <button onClick={() => copy(JSON.stringify(e, null, 2), say)}>Copy as JSON</button>
      </div>
      <h3>How did it go?</h3>
      <div className="chips">
        {e.allowedOutcomes.map((o) => (
          <button
            key={o}
            aria-pressed={outcome === o}
            className={outcome === o ? 'on' : ''}
            onClick={() => setOutcome(o)}
          >
            {names[o]}
          </button>
        ))}
      </div>
      <p className="effect">{effectPreview(e, outcome)}</p>
      <label>
        Notes for the record
        <textarea
          id="raid-notes"
          rows={2}
          value={notes}
          onChange={(x) => setNotes(x.target.value)}
        />
      </label>
      <button
        className="primary"
        onClick={() =>
          dispatch({
            type: 'RESOLVE_OPERATION',
            resolutionId: e.operationId,
            outcome,
            notes,
          })
        }
      >
        Apply and return to the battle
      </button>
      <p className="quiet">
        The battle is saved. You can close this tab and come back to this screen.
      </p>
    </Dialog>
  );
}

const ENDINGS: Record<BattleOutcome, [string, string]> = {
  decisive_victory: [
    'The way is open',
    'The corridor holds and the fleet stands ready behind you. The Astrolabe awaits.',
  ],
  partial_victory: [
    'A landing, at a cost',
    'The transport is through, but the approach is still contested.',
  ],
  withdrawal: ['The fleet withdraws', 'Khedrisil keeps his sea. Another way in must be found.'],
  defeat: [
    'The assault is broken',
    'The transport is lost. The party needs a new road to the Astrolabe.',
  ],
};
export function OutcomeScreen({
  s,
  say,
  onUndo,
  onLeave,
  canUndo,
}: {
  s: GameState;
  say: (m: string) => void;
  onUndo: () => void;
  onLeave: () => void;
  canUndo: boolean;
}) {
  const r = outcomeReport(s);
  const [title, line] = ENDINGS[s.outcome!];
  const list = (name: string, items: string[]) =>
    items.length > 0 && (
      <div>
        <h3>{name}</h3>
        <ul>
          {items.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      </div>
    );
  return (
    <Dialog title={title} wide>
      <p className="lede">
        {line} Round {s.round}.
      </p>
      <div className="two">
        {list(
          'Still afloat',
          r.survivors.filter((f) => f.faction === 'kryn').map((f) => `${f.name}, ${f.hull} hull`),
        )}
        {list(
          'Kryn ships lost',
          r.losses.filter((f) => f.faction === 'kryn').map((f) => f.name),
        )}
        {list(
          'Enemies destroyed',
          r.losses.filter((f) => f.faction === 'concordance').map((f) => f.name),
        )}
        {list(
          'Objectives met',
          s.objectives.filter((o) => o.complete).map((o) => o.label),
        )}
        {list('For the final dungeon', [
          ...r.insertionAdvantage,
          ...r.insertionComplication,
          ...r.dungeonSuggestions.conditions,
        ])}
        {list(
          'Discoveries',
          r.discoveries.map((d) => `${d.name}: ${d.result}`),
        )}
      </div>
      <p className="quiet">Dungeon effects are suggestions. No character’s fate is decided here.</p>
      <div className="row">
        <button className="primary" onClick={() => copy(summary(s), say)}>
          Copy summary
        </button>
        <button onClick={() => copy(JSON.stringify(r, null, 2), say)}>Copy full report</button>
        <button
          onClick={() => download('shattered-teeth-outcome.json', JSON.stringify(r, null, 2))}
        >
          Download report
        </button>
        {canUndo && <button onClick={onUndo}>Undo last order</button>}
        <button onClick={onLeave}>Main menu</button>
      </div>
    </Dialog>
  );
}

const STATUSES: StatusKind[] = [
  'burning',
  'slowed',
  'warded',
  'interdicted',
  'exposed',
  'disabled',
  'veiled',
];
export function DmConsole({
  s,
  dispatch,
  onClose,
  onPlace,
  onReinforce,
  onPlayers,
  stepEnemy,
  setStepEnemy,
  ask,
}: {
  s: GameState;
  dispatch: (c: Command) => boolean;
  onClose: () => void;
  onPlace: (id: string, reason: string) => void;
  onReinforce: (faction: Faction, archetype: Archetype) => void;
  onPlayers: () => void;
  stepEnemy: boolean;
  setStepEnemy: (v: boolean) => void;
  ask: (q: string, yes: string, go: () => void) => void;
}) {
  const [id, setId] = useState(s.activeFormationId ?? s.formations[0].id);
  const [reason, setReason] = useState('');
  const f = s.formations.find((x) => x.id === id)!;
  const [hull, setHull] = useState(String(f.hull));
  const [shields, setShields] = useState(String(f.shields));
  const [morale, setMorale] = useState(String(f.morale));
  const pick = (next: string) => {
    const n = s.formations.find((x) => x.id === next)!;
    setId(next);
    setHull(String(n.hull));
    setShields(String(n.shields));
    setMorale(String(n.morale));
  };
  const change = (o: Omit<Override, 'reason'>) =>
    dispatch({ type: 'DM_OVERRIDE', change: { reason, ...o } });
  const num = (v: string) => Math.max(0, Math.min(999, Math.round(Number(v) || 0)));
  const ok = !!reason.trim();
  const battle = s.phase.startsWith('battle');
  const toggle = (label: string, on: boolean, flip: () => void, help: string) => (
    <label className="toggle">
      <input type="checkbox" checked={on} onChange={flip} />
      <span>
        {label}
        <small>{help}</small>
      </span>
    </label>
  );
  return (
    <Dialog title="DM’s table" onClose={onClose} wide>
      <div className="two">
        <div>
          {toggle(
            'Fog of war',
            s.settings.fog,
            () =>
              dispatch({
                type: 'SET_SETTINGS',
                patch: { fog: !s.settings.fog },
              }),
            'Hide unscouted waters and ships',
          )}
          {toggle(
            'Show enemy intent',
            s.settings.showIntent,
            () =>
              dispatch({
                type: 'SET_SETTINGS',
                patch: { showIntent: !s.settings.showIntent },
              }),
            'Name the next enemy to act',
          )}
        </div>
        <div>
          {toggle(
            'Islands shift every round',
            !!s.settings.shiftingIslands,
            () =>
              dispatch({
                type: 'SET_SETTINGS',
                patch: { shiftingIslands: !s.settings.shiftingIslands },
              }),
            'Routes open and close as you play',
          )}
          {toggle(
            'Step the enemy by hand',
            stepEnemy,
            () => setStepEnemy(!stepEnemy),
            'You advance each Concordance order',
          )}
        </div>
      </div>
      <div className="row">
        <button onClick={onPlayers}>Players and ships</button>
        <button
          onClick={() =>
            dispatch({
              type: 'SET_SETTINGS',
              patch: { turnOrder: s.settings.turnOrder === 'sides' ? 'initiative' : 'sides' },
            })
          }
        >
          {s.settings.turnOrder === 'sides' ? 'Use initiative' : 'Alternate fleets instead'}
        </button>
        <button disabled={!battle} onClick={() => dispatch({ type: 'SHIFT_ISLANDS' })}>
          Shift islands now
        </button>
        <button disabled={!battle} onClick={() => dispatch({ type: 'TOGGLE_PAUSE' })}>
          {s.paused ? 'Resume battle' : 'Pause battle'}
        </button>
        <button
          disabled={!battle}
          onClick={() =>
            ask('End the assault and withdraw the fleet?', 'Withdraw', () => {
              onClose();
              dispatch({ type: 'WITHDRAW' });
            })
          }
        >
          Withdraw the fleet
        </button>
      </div>
      <h3>Add a ship</h3>
      <Reinforce dispatch={dispatch} onPlace={onReinforce} />
      <p className="quiet">It joins the turn order from next round.</p>
      <h3>Overrule the game</h3>
      <label>
        Reason (type one first; it goes in the log)
        <input
          id="dm-reason"
          value={reason}
          maxLength={200}
          onChange={(e) => setReason(e.target.value)}
          placeholder="The party sabotaged the flagship"
        />
      </label>
      <div className="grid4">
        <label>
          Ship
          <select id="dm-ship" value={id} onChange={(e) => pick(e.target.value)}>
            {s.formations.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Hull (max {f.maxHull})
          <input
            id="dm-hull"
            type="number"
            value={hull}
            onChange={(e) => setHull(e.target.value)}
          />
        </label>
        <label>
          Shields (max {f.maxShields})
          <input
            id="dm-shields"
            type="number"
            value={shields}
            onChange={(e) => setShields(e.target.value)}
          />
        </label>
        <label>
          Morale
          <input
            id="dm-morale"
            type="number"
            value={morale}
            onChange={(e) => setMorale(e.target.value)}
          />
        </label>
      </div>
      <div className="row">
        <button
          className="primary"
          disabled={!ok}
          onClick={() =>
            change({
              formationId: id,
              hull: num(hull),
              shields: num(shields),
              morale: Math.min(100, num(morale)),
            })
          }
        >
          Set these values
        </button>
        <button disabled={!ok || f.static} onClick={() => onPlace(id, reason)}>
          Move it on the map
        </button>
      </div>
      <fieldset className="chips">
        <legend>Conditions (click to add for 2 rounds or remove)</legend>
        {STATUSES.map((k) => {
          const on = f.statusEffects.some((e) => e.kind === k);
          return (
            <button
              key={k}
              disabled={!ok}
              aria-pressed={on}
              className={on ? 'on' : ''}
              onClick={() =>
                change(
                  on
                    ? { formationId: id, removeStatus: k }
                    : { formationId: id, status: { kind: k, rounds: 2 } },
                )
              }
            >
              {k}
            </button>
          );
        })}
      </fieldset>
      <fieldset className="chips">
        <legend>Mark an objective complete</legend>
        {s.objectives.map((o) => (
          <button
            key={o.id}
            disabled={!ok || o.complete}
            onClick={() => change({ objectiveId: o.id })}
          >
            {o.label}
          </button>
        ))}
      </fieldset>
      <fieldset className="chips">
        <legend>Declare the result</legend>
        {(Object.keys(ENDINGS) as BattleOutcome[]).map((o) => (
          <button
            key={o}
            disabled={!ok}
            onClick={() =>
              ask(`End the battle now as: ${o.replace('_', ' ')}?`, 'End battle', () => {
                onClose();
                change({ outcome: o });
              })
            }
          >
            {o.replace('_', ' ')}
          </button>
        ))}
      </fieldset>
      <details>
        <summary>
          Orders the Kryn could not see ({s.eventLog.filter((e) => e.secret).length})
        </summary>
        <ol className="secret">
          {s.eventLog
            .filter((e) => e.secret)
            .slice(-30)
            .map((e) => (
              <li key={e.id}>
                Round {e.round}: {e.message}
              </li>
            ))}
        </ol>
      </details>
    </Dialog>
  );
}

export function Help({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="How to play" onClose={onClose} wide>
      <p className="lede">
        Get the assault transport, Dawnbreaker, through the islands to the golden hexes while the
        corridor is open.
      </p>
      <div className="two help">
        <div>
          <h3>Take turns by initiative</h3>
          <p>
            Every ship acts once a round, highest roll first. The bar at the top shows who is up. A
            ship has 2 actions: click a lit hex to sail, or a marked enemy to aim and again to fire.
            Not ready? Let the next ship go first with Wait.
          </p>
          <h3>Full sail</h3>
          <p>With no enemy in sight within 12 hexes, ships sail 6 hexes further with each move.</p>
          <h3>The bow follows your course</h3>
          <p>
            Broadsides hit harder than bow guns but only fire sideways, so plan the last leg of a
            move to bring them round.
          </p>
          <h3>Mind the wind</h3>
          <p>
            Heading with it, or one point off, adds 1 hex to a move. Sailing straight into it costs
            double. Concordance ships run on engines and do not care.
          </p>
          <h3>Open the corridor</h3>
          <p>
            Silence every battery, drain the perimeter charges, or raid the ward. Hold it for 2
            rounds before landing for a decisive win.
          </p>
        </div>
        <div>
          <h3>Eight players, one DM</h3>
          <p>
            Give each player a ship from the Players button. The six crew stations are extra: each
            acts once a round on whichever ship is up, and suits anyone whose ship has gone down.
          </p>
          <h3>Search the cloud</h3>
          <p>
            Unscouted water is hidden. Discoveries wait out there: sail next to one and spend an
            action to investigate.
          </p>
          <h3>Raids</h3>
          <p>
            Freeze the battle and play a short boarding scene at the table, then enter how it went.
          </p>
          <h3>Camera</h3>
          <p>
            Drag to slide the sea, scroll or pinch to zoom where you point, right-drag to turn. C
            shows the whole chart and brings you back; so does dragging on the small map. Keys:
            WASD, Q and E, plus and minus, F for the selected ship, T for straight down.
          </p>
        </div>
      </div>
      <button className="primary" data-first onClick={onClose}>
        Got it
      </button>
    </Dialog>
  );
}
