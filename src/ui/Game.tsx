'use client';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine as sound } from '@/audio/SoundEngine';
import { ABILITIES, AbilityId } from '@/game/abilities';
import { recommend } from '@/game/ai';
import {
  eligible,
  has,
  living,
  los,
  navigable,
  passable,
  reachable,
  tileAt,
  visible,
} from '@/game/engine';
import { bestShot, readied, weaponArc } from '@/game/forecast';
import { distance, equal, gridRef, key, line, neighbors, radius } from '@/game/hex';
import { OPERATIONS, operationTarget } from '@/game/operations';
import { saveFile } from '@/game/persistence';
import { createGame } from '@/game/scenarios';
import { Archetype, Faction, Formation, GameState, Hex, Site, Station, Weapon } from '@/game/types';
import { type CameraAsk, view } from '@/world/Camera';
import { Paint, PLAYER_COLORS } from '@/world/layout';
import { CrewBar, Deck, EnemyCard, ShipCard } from './Deck';
import {
  CrewDialog,
  Dialog,
  DmConsole,
  download,
  EncounterDialog,
  Help,
  OutcomeScreen,
  RaidDialog,
  SiteDialog,
} from './Dialogs';
import { Icon } from './icons';
import { CameraPad, Log, Orders, Roster, Wind } from './Panels';
import { captainOf, InitiativeBar, InitiativeDialog, playerName, PlayersDialog } from './Players';
import { CampaignSetup, Title, WarCouncil } from './Setup';
import { corridorOpen, useBattle } from './useBattle';

const Battlefield = dynamic(() => import('@/world/Battlefield'), {
  ssr: false,
});
type Modal = 'help' | 'raid' | 'dm' | 'players' | 'initiative' | null;
const NONE = new Map<string, Hex[]>();
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function Game() {
  const battle = useBattle();
  const { s, ref, dispatch, fuse, undo } = battle;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [hover, setHover] = useState<Hex | null>(null);
  const [ability, setAbility] = useState<AbilityId | null>(null);
  const [aim, setAim] = useState<Weapon | null>(null);
  const [ask, setAsk] = useState<CameraAsk | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const [station, setStation] = useState<Station | null>(null);
  const [site, setSite] = useState<Site | null>(null);
  const [placing, setPlacing] = useState<
    { id: string; reason: string } | { faction: Faction; archetype: Archetype } | null
  >(null);
  const [confirm, setConfirm] = useState<{
    q: string;
    yes: string;
    go: () => void;
  } | null>(null);
  const [menu, setMenu] = useState(false);
  const [threat, setThreat] = useState(false);
  const [top, setTop] = useState(false);
  const [labels, setLabels] = useState(true);
  const [still, setStill] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [muted, setMuted] = useState(false);
  const [stepEnemy, setStepEnemy] = useState(false);
  const [enemyLine, setEnemyLine] = useState('');
  const [note, setNote] = useState('');
  const [following, setFollowing] = useState(true);
  const follow = useRef(true);
  follow.current = following;
  const stamp = useRef(1);
  const running = useRef(false);

  useEffect(() => setStill(matchMedia('(prefers-reduced-motion: reduce)').matches), []);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(''), 2600);
    return () => clearTimeout(t);
  }, [note]);
  const look = useCallback(
    (hex: Hex, far?: number) => setAsk({ hex, stamp: stamp.current++, distance: far }),
    [],
  );
  /** Follows the action without fighting a player who is moving the camera. */
  const glance = useCallback(
    (hex: Hex) => follow.current && setAsk({ hex, stamp: stamp.current++, soft: true }),
    [],
  );
  const say = useCallback((m: string) => setNote(m), []);

  const demo = useMemo(() => {
    const d = createGame('shattered', 1327);
    d.phase = 'battle_kryn_activation';
    return d;
  }, []);
  const shown = s ?? demo;
  const inSetup = !s || s.phase === 'campaign_setup' || s.phase === 'war_council';
  const yourTurn = s?.phase === 'battle_kryn_activation' && !s.paused;
  const deploying = s?.phase === 'deployment';

  const selected = s?.formations.find((f) => f.id === selectedId && f.hull > 0) ?? null;
  const commandable =
    !!s &&
    !!selected &&
    yourTurn &&
    selected.faction === 'kryn' &&
    (s.activeFormationId === selected.id ||
      (s.activeFormationId === null && eligible(s).some((f) => f.id === selected.id)));
  const ready = useMemo(() => {
    if (!selected) return null;
    return s?.activeFormationId === selected.id ? selected : readied(selected);
  }, [s, selected]);
  // A view of the battle with the selected ship already activated, so odds and routes are exact
  const plan = useMemo(
    () =>
      s && ready
        ? {
            ...s,
            formations: s.formations.map((f) => (f.id === ready.id ? ready : f)),
          }
        : s,
    [s, ready],
  );
  const canAct = commandable && !!ready && ready.ap > 0 && !has(ready, 'disabled');
  const routes = useMemo(
    () => (plan && ready && canAct && !ability ? reachable(plan, ready) : NONE),
    [plan, ready, canAct, ability],
  );

  const abilityHexes = useMemo(() => {
    const out = new Set<string>();
    if (!plan || !ready || !ability || !canAct) return out;
    const spec = ABILITIES[ability];
    for (const h of radius(ready.position, spec.range)) {
      if (
        spec.target === 'hex'
          ? passable(plan, ready, h) && !equal(h, ready.position)
          : los(plan, ready.position, h)
      )
        out.add(key(h));
    }
    return out;
  }, [plan, ready, ability, canAct]);

  const targets = useMemo(() => {
    const out = new Map<string, number | null>();
    if (!plan || !ready || !canAct) return out;
    if (ability) {
      const spec = ABILITIES[ability];
      for (const f of living(plan)) {
        const friend = f.faction === 'kryn';
        if (
          spec.target === (friend ? 'ally' : 'enemy') &&
          visible(plan, f) &&
          distance(f.position, ready.position) <= spec.range &&
          los(plan, ready.position, f.position)
        )
          out.set(f.id, null);
      }
      return out;
    }
    for (const f of living(plan, 'concordance')) {
      const shot = bestShot(plan, ready, f);
      if (shot) out.set(f.id, shot.chance);
    }
    return out;
  }, [plan, ready, canAct, ability]);

  const paint = useMemo(() => {
    const map = new Map<string, Paint>();
    if (!s || !plan) return map;
    if (placing) {
      const taken = new Set(living(s).map((f) => key(f.position)));
      const f =
        'id' in placing
          ? s.formations.find((x) => x.id === placing.id)!
          : ({ ...s.formations[0], archetype: placing.archetype } as Formation);
      for (const t of s.terrain)
        if (navigable(s, f, t.hex) && !taken.has(key(t.hex))) map.set(key(t.hex), Paint.operation);
      return map;
    }
    if (deploying) s.deploymentZones.forEach((h) => map.set(key(h), Paint.deploy));
    if (threat)
      for (const f of living(s, 'concordance'))
        if (visible(s, f) && !has(f, 'disabled'))
          f.weapons.forEach((w) =>
            weaponArc(s, f, w).forEach((h) => map.set(key(h), Paint.threat)),
          );
    for (const k of routes.keys()) map.set(k, Paint.move);
    for (const k of abilityHexes) map.set(k, Paint.arcane);
    if (aim && ready) weaponArc(plan, ready, aim).forEach((h) => map.set(key(h), Paint.guns));
    if (modal === 'raid')
      for (const id of Object.keys(OPERATIONS)) {
        const t = operationTarget(s, id);
        if (t && visible(s, t))
          radius(t.position, s.preparations.includes('covert_infiltration') ? 8 : 5).forEach((h) =>
            map.set(key(h), Paint.operation),
          );
      }
    return map;
  }, [s, plan, deploying, routes, abilityHexes, aim, ready, threat, placing, modal]);

  const select = useCallback(
    (f: Formation | null, move = false) => {
      setSelectedId(f?.id ?? null);
      setAbility(null);
      setAim(null);
      setTargetId(null);
      if (f && move) look(f.position);
    },
    [look],
  );

  /** Orders to a waiting ship activate it first, so the DM never has to click twice. */
  const order = useCallback(
    (go: () => boolean) => {
      const now = ref.current;
      if (!now || !selected) return false;
      const fresh = now.activeFormationId === null;
      if (fresh && !dispatch({ type: 'ACTIVATE', formationId: selected.id })) return false;
      setAim(null);
      const ok = go();
      if (ok) setAbility(null);
      if (fresh) (ok ? fuse : undo)();
      return ok;
    },
    [dispatch, fuse, ref, selected, undo],
  );

  const nextShip = useCallback(
    (step = 1, hard = true) => {
      const now = ref.current;
      if (!now) return;
      if (now.activeFormationId) {
        const f = now.formations.find((x) => x.id === now.activeFormationId)!;
        select(f);
        return hard ? look(f.position) : glance(f.position);
      }
      const list =
        now.phase === 'deployment'
          ? living(now, 'kryn')
          : eligible(now).filter((f) => f.faction === 'kryn');
      if (!list.length) return;
      const i = list.findIndex((f) => f.id === selectedId);
      const next = list[(i + step + list.length) % list.length];
      select(next);
      (hard ? look : glance)(next.position);
    },
    [glance, look, ref, select, selectedId],
  );

  const fire = useCallback(
    (w: Weapon, target: Formation) => {
      // Look between the two ships so the whole volley is on screen
      const a = selected!.position;
      const b = target.position;
      glance(line(a, b)[Math.round(distance(a, b) * 0.6)] ?? b);
      if (
        order(() =>
          dispatch({
            type: 'FIRE',
            formationId: selected!.id,
            weaponId: w.id,
            targetId: target.id,
          }),
        )
      )
        setTargetId(null);
    },
    [dispatch, glance, order, selected],
  );
  const endActivation = useCallback(() => {
    if (commandable) order(() => dispatch({ type: 'END_ACTIVATION' }));
  }, [commandable, dispatch, order]);

  const pickShip = (id: string) => {
    if (!s) return;
    const f = s.formations.find((x) => x.id === id)!;
    if (placing) return;
    if (ability && targets.has(id))
      return void order(() =>
        dispatch({
          type: 'USE_ABILITY',
          formationId: selected!.id,
          abilityId: ability,
          target: id,
        }),
      );
    if (f.faction === 'kryn') {
      sound.playClick();
      return select(f);
    }
    if (canAct && ready && targets.has(id) && targetId === id) {
      const shot = bestShot(plan!, ready, f);
      if (shot) return fire(shot.weapon, f);
    }
    sound.playClick();
    setTargetId(targetId === id ? null : id);
  };
  const pickHex = (h: Hex) => {
    if (!s) return;
    if (placing) {
      if (
        dispatch(
          'id' in placing
            ? {
                type: 'DM_OVERRIDE',
                change: { reason: placing.reason, formationId: placing.id, position: h },
              }
            : { type: 'REINFORCE', ...placing, at: h },
        )
      )
        setPlacing(null);
      return;
    }
    const here = living(s).find((f) => equal(f.position, h) && visible(s, f));
    if (here && here.id !== selectedId) return pickShip(here.id);
    if (deploying && selected)
      return void dispatch({
        type: 'DEPLOY',
        formationId: selected.id,
        to: h,
        facing: selected.facing,
      });
    if (ability) {
      if (ability === 'emergency_translation' && abilityHexes.has(key(h)))
        order(() =>
          dispatch({
            type: 'USE_ABILITY',
            formationId: selected!.id,
            abilityId: ability,
            target: h,
          }),
        );
      else setAbility(null);
      return;
    }
    const path = routes.get(key(h));
    if (path) order(() => dispatch({ type: 'MOVE', formationId: selected!.id, path }));
    else setTargetId(null);
  };

  // The Concordance answers on its own; ships nobody can see move without giving anything away
  const step = useCallback(() => {
    const now = ref.current;
    const rec = now && recommend(now);
    if (!now || !rec) return 0;
    const c = rec.command;
    const who = now.formations.find(
      (f) => f.id === ('formationId' in c ? c.formationId : now.activeFormationId),
    );
    const seen = !!who && visible(now, who);
    if (seen && c.type !== 'END_ACTIVATION') {
      const target = c.type === 'FIRE' ? now.formations.find((f) => f.id === c.targetId) : null;
      glance(target?.position ?? who.position);
      setEnemyLine(
        c.type === 'FIRE'
          ? `${who.name} fires on ${target!.name}`
          : c.type === 'MOVE'
            ? `${who.name} is under way`
            : c.type === 'TURN'
              ? `${who.name} brings her guns round`
              : `${who.name} acts`,
      );
    } else if (!seen) setEnemyLine('Something moves in the cloud');
    if (!dispatch(c, false)) return 0;
    const surfaced =
      who &&
      visible(
        ref.current!,
        ref.current!.formations.find((f) => f.id === who.id)!,
      );
    // A large hidden fleet should not cost the table a long wait
    if (!seen && !surfaced) return 12;
    if (c.type === 'END_ACTIVATION') return 60;
    return c.type === 'FIRE' ? 1700 : c.type === 'MOVE' ? 1150 : c.type === 'ACTIVATE' ? 450 : 1000;
  }, [dispatch, glance, ref]);
  const enemyTurn = s?.phase === 'battle_concordance_activation' && !s.paused;
  const pace = useRef(1);
  pace.current = still ? 0.35 : 1 / speed;
  useEffect(() => {
    if (!enemyTurn || stepEnemy || running.current) return;
    running.current = true;
    void (async () => {
      await pause(500 * pace.current);
      for (
        let i = 0;
        i < 600 && ref.current?.phase === 'battle_concordance_activation' && !ref.current.paused;
        i++
      ) {
        const wait = step();
        if (!wait) break;
        await pause(wait * pace.current);
      }
      running.current = false;
      setEnemyLine('');
    })();
  }, [enemyTurn, stepEnemy, step, ref]);
  const upNext = useMemo(
    () => (s && yourTurn ? (s.activeFormationId ?? eligible(s)[0]?.id) : null),
    [s, yourTurn],
  );
  useEffect(() => {
    if (upNext) {
      const now = ref.current!;
      const cur = now.formations.find((f) => f.id === selectedId);
      if (cur && !now.activeFormationId && eligible(now).includes(cur)) glance(cur.position);
      else nextShip(now.activeFormationId ? 0 : 1, false);
    }
    if (deploying && !selectedId) select(ref.current!.formations[0]);
    // Re-pick only when the turn passes, not on every order.
  }, [upNext, deploying, s?.round, s?.gameId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName) || !ref.current) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        if (!running.current) battle.undo();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (k === 'escape') {
        setAbility(null);
        setTargetId(null);
        setMenu(false);
        setPlacing(null);
      }
      if (k === 't') setTop((v) => !v);
      if (k === 'c') view.nudge?.('chart');
      if (k === 'f' && selected) look(selected.position, 30);
      if (
        k === 'tab' &&
        yourTurn &&
        (e.target === document.body || (e.target as HTMLElement).tagName === 'CANVAS')
      ) {
        e.preventDefault();
        nextShip(e.shiftKey ? -1 : 1);
      }
      if (k === 'enter' && e.target === document.body) endActivation();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  const start = (id: GameState['scenarioId'], seed: number) => {
    const go = () => {
      sound.unlock();
      select(null);
      battle.begin(id, seed);
    };
    if (battle.saved)
      setConfirm({
        q: 'Start a new battle? It replaces the one saved in this browser.',
        yes: 'Start new battle',
        go,
      });
    else go();
  };
  const leave = () => {
    setMenu(false);
    select(null);
    battle.leave();
  };

  const mover = s && upNext ? s.formations.find((f) => f.id === upNext) : null;
  const moverCaptain = s && mover ? captainOf(s, mover) : null;
  const target =
    s?.formations.find((f) => f.id === targetId && f.hull > 0 && visible(s, f)) ?? null;
  const hoverPath = hover && routes.get(key(hover));
  const atHover =
    s &&
    hover &&
    neighbors(hover)
      .concat(hover)
      .some((h) =>
        s.sites.some((x) => x.state === 'open' && equal(x.hex, h) && tileAt(s, h)?.charted),
      );
  const prompt = !s
    ? ''
    : placing
      ? 'Click where the ship should be. Esc cancels.'
      : s.paused
        ? 'The battle is paused.'
        : deploying
          ? 'Place your ships on the violet hexes, then begin.'
          : enemyTurn
            ? enemyLine || 'The Concordance answers'
            : ability
              ? `${ABILITIES[ability].label}: choose ${ABILITIES[ability].target === 'hex' ? 'a lit hex' : 'a marked ship'}. Esc cancels.`
              : hoverPath && hover
                ? `Sail to ${gridRef(hover)}${atHover ? '. A discovery is within reach there' : ''}`
                : !commandable
                  ? s.settings.turnOrder === 'initiative' && mover
                    ? `Waiting on ${mover.name}. Press Tab to go there.`
                    : 'Choose a ship that has not acted.'
                  : !canAct
                    ? 'No actions left. End this activation.'
                    : target && targets.has(target.id)
                      ? 'Click the target again to fire, or pick a gun below.'
                      : targets.size
                        ? 'Sail to a lit hex, or click a marked enemy to aim.'
                        : 'Sail to a lit hex, or give an order below.';

  return (
    <div className={`game ${s ? '' : 'at-title'}`}>
      <div className="world">
        <Battlefield
          key={s ? s.gameId : 'title'}
          s={shown}
          title={!s}
          selectedId={selected?.id ?? null}
          hover={hover}
          paint={paint}
          course={hoverPath ?? null}
          targets={targets}
          corridorOpen={corridorOpen(shown)}
          fx={battle.fx}
          voyages={battle.voyages}
          ask={ask}
          still={still}
          speed={speed}
          top={top}
          labels={labels}
          onHover={setHover}
          onPickHex={pickHex}
          onPickShip={pickShip}
        />
      </div>
      {!s && (
        <Title
          saved={battle.saved}
          onBegin={start}
          onResume={() => {
            sound.unlock();
            battle.resume();
          }}
          onOpen={battle.open}
          onHelp={() => setModal('help')}
        />
      )}
      {s?.phase === 'campaign_setup' && <CampaignSetup s={s} dispatch={dispatch} onBack={leave} />}
      {s?.phase === 'war_council' && <WarCouncil s={s} dispatch={dispatch} />}

      {s && !inSetup && (
        <div className="hud">
          <header className="bar panel">
            <div className="round">
              <b>{deploying ? 'Deploy' : `Round ${s.round}`}</b>
              <small>{deploying ? 'before battle' : `of ${s.settings.maxRounds}`}</small>
            </div>
            <Wind s={s} />
            <p className={`prompt ${enemyTurn ? 'foe' : ''}`} aria-live="polite">
              {moverCaptain && !placing && !s.paused && (
                <b style={{ color: PLAYER_COLORS[moverCaptain.slot - 1] }}>
                  {playerName(moverCaptain)}, {mover!.name} is yours.{' '}
                </b>
              )}
              {prompt}
            </p>
            {enemyTurn && stepEnemy && (
              <button
                className="primary"
                onClick={() => {
                  step();
                }}
              >
                Next enemy order
              </button>
            )}
            <button
              className="icon"
              onClick={battle.undo}
              disabled={!battle.undoable || (enemyTurn && !stepEnemy)}
              title="Undo last order (Ctrl+Z)"
              aria-label="Undo last order"
            >
              <Icon name="undo" />
            </button>
            <button
              className={`icon ${threat ? 'on' : ''}`}
              aria-pressed={threat}
              onClick={() => setThreat(!threat)}
              title="Show where sighted enemies can shoot"
              aria-label="Show enemy firing arcs"
            >
              <Icon name="threat" />
            </button>
            <button
              className="icon"
              onClick={() => setMuted(sound.toggleMute())}
              title={muted ? 'Sound on' : 'Sound off'}
              aria-label={muted ? 'Turn sound on' : 'Turn sound off'}
            >
              <Icon name={muted ? 'mute' : 'sound'} />
            </button>
            <button onClick={() => setModal('players')}>
              <Icon name="people" />
              Players
            </button>
            <button onClick={() => setModal('dm')}>DM</button>
            <button
              className="icon"
              onClick={() => setMenu(!menu)}
              aria-expanded={menu}
              aria-label="Menu"
            >
              <Icon name="menu" />
            </button>
            {menu && (
              <div className="panel drop" role="menu">
                <button
                  onClick={() => {
                    setMenu(false);
                    setModal('help');
                  }}
                >
                  How to play
                </button>
                <button
                  onClick={() => {
                    setMenu(false);
                    download(`shattered-teeth-round-${s.round}.json`, saveFile(s));
                  }}
                >
                  Save to a file
                </button>
                <button
                  onClick={() => {
                    setLabels(!labels);
                  }}
                >
                  {labels ? 'Hide' : 'Show'} ship names
                </button>
                <button onClick={() => setSpeed(speed === 1 ? 2 : speed === 2 ? 0.5 : 1)}>
                  Animation speed: {speed}×
                </button>
                <button onClick={() => setFollowing(!following)}>
                  Camera follows the action: {following ? 'on' : 'off'}
                </button>
                <button onClick={() => setStill(!still)}>
                  {still ? 'Turn motion on' : 'Reduce motion'}
                </button>
                <button onClick={leave}>
                  Main menu<small>Your battle is saved</small>
                </button>
              </div>
            )}
          </header>
          {s.phase.startsWith('battle_') && s.settings.turnOrder === 'initiative' && (
            <InitiativeBar
              s={s}
              onEdit={() => setModal('initiative')}
              onPick={(f) => {
                if (f.faction === 'kryn') select(f);
                else setTargetId(f.id);
                look(f.position);
              }}
            />
          )}
          <Roster
            s={s}
            selectedId={target?.id ?? selected?.id ?? null}
            onPick={(f) => {
              if (f.faction === 'kryn') select(f, true);
              else {
                setTargetId(f.id);
                look(f.position);
              }
            }}
          />
          <div className="right">
            <Orders s={s} selected={selected ?? undefined} />
            {target && <EnemyCard s={plan!} foe={target} from={canAct ? ready : null} />}
          </div>
          <CameraPad
            top={top}
            onTop={() => setTop(!top)}
            onFind={() => {
              const f = mover ?? selected;
              if (!f) return;
              if (f.faction === 'kryn' && f.id !== selectedId) select(f);
              look(f.position, 34);
            }}
          />
          <Log s={s} />
          {selected && ready && (
            <div className="deck panel">
              <ShipCard f={selected} s={s} />
              {deploying ? (
                <section className="orders-row deploy">
                  <p>
                    Click a violet hex to station {selected.name}. She keeps her heading, so turn
                    her first if you want her broadside out.
                  </p>
                  <div className="acts">
                    {([-1, 1] as const).map((d) => (
                      <button
                        key={d}
                        onClick={() =>
                          dispatch({
                            type: 'DEPLOY',
                            formationId: selected.id,
                            to: selected.position,
                            facing: (selected.facing + d + 6) % 6,
                          })
                        }
                      >
                        <Icon name={d < 0 ? 'port' : 'starboard'} />
                        Turn {d < 0 ? 'port' : 'starboard'}
                      </button>
                    ))}
                    <button onClick={() => dispatch({ type: 'AUTO_DEPLOY' })}>
                      Reset positions
                    </button>
                    <button onClick={() => dispatch({ type: 'RESET_COUNCIL' })}>
                      Back to the council
                    </button>
                  </div>
                  <button
                    className="end primary"
                    onClick={() => dispatch({ type: 'START_BATTLE' })}
                  >
                    Begin the assault
                  </button>
                </section>
              ) : commandable ? (
                <Deck
                  s={s}
                  ship={selected}
                  ready={ready}
                  target={target}
                  ability={ability}
                  raids={s.specialOperationsRemaining}
                  onAimArc={setAim}
                  onFire={fire}
                  onTarget={setTargetId}
                  onTurn={(d) =>
                    order(() =>
                      dispatch({
                        type: 'TURN',
                        formationId: selected.id,
                        direction: d,
                      }),
                    )
                  }
                  onAbility={(id) => {
                    if (ABILITIES[id].target === 'self')
                      order(() =>
                        dispatch({
                          type: 'USE_ABILITY',
                          formationId: selected.id,
                          abilityId: id,
                        }),
                      );
                    else setAbility(ability === id ? null : id);
                  }}
                  onSite={setSite}
                  onRaid={() => setModal('raid')}
                  onEnd={endActivation}
                  onWait={
                    s.settings.turnOrder === 'initiative' && !s.activeFormationId
                      ? () => dispatch({ type: 'WAIT', formationId: selected.id })
                      : undefined
                  }
                />
              ) : (
                <section className="orders-row idle">
                  <p>
                    {enemyTurn
                      ? 'Enemy ship activating.'
                      : selected.activatedThisRound
                        ? `${selected.name} has acted this round.`
                        : s.activeFormationId
                          ? 'Another ship is mid-activation.'
                          : mover
                            ? `${mover.name} acts first.`
                            : ''}
                  </p>
                  {yourTurn && (
                    <button className="primary" onClick={() => nextShip()}>
                      {s.activeFormationId ? 'Back to the active ship' : 'Next ready ship'}
                    </button>
                  )}
                </section>
              )}
              {!deploying && (
                <CrewBar
                  s={s}
                  usable={commandable && !has(selected, 'disabled')}
                  onAct={setStation}
                />
              )}
            </div>
          )}
          {battle.banner && (
            <div key={battle.banner.id} className={`banner ${battle.banner.tone}`} role="status">
              <b>{battle.banner.title}</b>
              <span>{battle.banner.body}</span>
            </div>
          )}
        </div>
      )}

      {s?.phase === 'encounter_paused' && <EncounterDialog s={s} dispatch={dispatch} say={say} />}
      {s?.phase === 'outcome' && (
        <OutcomeScreen
          s={s}
          say={say}
          onUndo={battle.undo}
          canUndo={battle.undoable > 0}
          onLeave={leave}
        />
      )}
      {modal === 'raid' && s && s.phase !== 'encounter_paused' && (
        <RaidDialog s={s} dispatch={dispatch} onClose={() => setModal(null)} />
      )}
      {modal === 'dm' && s && (
        <DmConsole
          s={s}
          dispatch={dispatch}
          onClose={() => setModal(null)}
          stepEnemy={stepEnemy}
          setStepEnemy={setStepEnemy}
          onPlace={(id, reason) => {
            setModal(null);
            setPlacing({ id, reason });
          }}
          onReinforce={(faction, archetype) => {
            setModal(null);
            setPlacing({ faction, archetype });
          }}
          onPlayers={() => setModal('players')}
          ask={(q, yes, go) => setConfirm({ q, yes, go })}
        />
      )}
      {modal === 'players' && s && (
        <PlayersDialog s={s} dispatch={dispatch} onClose={() => setModal(null)} />
      )}
      {modal === 'initiative' && s && (
        <InitiativeDialog s={s} dispatch={dispatch} onClose={() => setModal(null)} />
      )}
      {modal === 'help' && <Help onClose={() => setModal(null)} />}
      {station && selected && s && (
        <CrewDialog
          s={s}
          station={station}
          ship={selected}
          onClose={() => setStation(null)}
          onRoll={(r) => {
            const st = station;
            setStation(null);
            order(() =>
              dispatch({
                type: 'CREW_ACTION',
                station: st,
                formationId: selected.id,
                ...r,
              }),
            );
          }}
        />
      )}
      {site && selected && (
        <SiteDialog
          site={site}
          ship={selected}
          onClose={() => setSite(null)}
          onRoll={(r) => {
            const id = site.id;
            setSite(null);
            order(() =>
              dispatch({
                type: 'EXPLORE_SITE',
                formationId: selected.id,
                siteId: id,
                ...r,
              }),
            );
          }}
        />
      )}
      {confirm && (
        <Dialog title="Are you sure?" onClose={() => setConfirm(null)}>
          <p className="lede">{confirm.q}</p>
          <footer>
            <button data-first onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button
              className="primary"
              onClick={() => {
                const { go } = confirm;
                setConfirm(null);
                go();
              }}
            >
              {confirm.yes}
            </button>
          </footer>
        </Dialog>
      )}
      {(battle.error || note) && (
        <div className={`toast ${battle.error ? 'bad' : ''}`} role="alert">
          {battle.error || note}
        </div>
      )}
    </div>
  );
}
