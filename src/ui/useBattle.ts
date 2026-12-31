'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine as sound } from '@/audio/SoundEngine';
import { applyCommand, forecast, visible } from '@/game/engine';
import { parseSave, saveFile } from '@/game/persistence';
import { createGame } from '@/game/scenarios';
import { SITES } from '@/game/sites';
import { crewName, STATIONS } from '@/game/crew';
import { Command, GameState, Hex, Preparation } from '@/game/types';
import { Fx } from '@/world/types';

const AUTOSAVE = 'shattered-teeth-v3-autosave';
const SKIRMISH: Preparation[] = ['intelligence', 'reinforcement', 'covert_infiltration'];
export type Banner = {
  id: number;
  title: string;
  body: string;
  tone: 'kryn' | 'enemy' | 'gold' | 'fail';
};
export type Voyages = Record<string, { path: Hex[]; stamp: number }>;

export const corridorOpen = (s: GameState) =>
  s.routeOpenRounds > 0 ||
  s.defenseCharges === 0 ||
  s.formations
    .filter((f) => f.static)
    .every((f) => f.hull === 0 || f.statusEffects.some((e) => e.kind === 'disabled'));

const FORECAST: Record<
  NonNullable<ReturnType<typeof forecast>>,
  [string, string, Banner['tone']]
> = {
  ash: ['Volcanic ash', 'Shots beyond 3 hexes take −2 this round.', 'enemy'],
  storms: ['The storms drift', 'Ending a round inside one costs 6 damage.', 'enemy'],
  insight: ['Ruhl reads their engines', 'Every Kryn ship gains 5 morale.', 'gold'],
  current: ['Adverse current', 'Every ship moves 1 hex less this round.', 'enemy'],
};

/** Owns the battle: every order goes through here, is autosaved, and gets its sights and sounds. */
export function useBattle() {
  const [s, setS] = useState<GameState | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [fx, setFx] = useState<Fx[]>([]);
  const [voyages, setVoyages] = useState<Voyages>({});
  const [banner, setBanner] = useState<Banner | null>(null);
  const [undoable, setUndoable] = useState(0);
  const ref = useRef<GameState | null>(null);
  const history = useRef<GameState[]>([]);
  const ids = useRef(1);

  useEffect(() => {
    try {
      setSaved(!!localStorage.getItem(AUTOSAVE));
    } catch {
      /* storage blocked: play on, exporting saves by hand */
    }
  }, []);
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(''), 4500);
    return () => clearTimeout(t);
  }, [error]);

  const announce = useCallback((title: string, body: string, tone: Banner['tone'] = 'kryn') => {
    const id = ids.current++;
    setBanner({ id, title, body, tone });
    setTimeout(() => setBanner((b) => (b?.id === id ? null : b)), 3600);
  }, []);
  const spark = useCallback((e: Omit<Fx, 'id'>) => {
    const id = ids.current++;
    setFx((q) => [...q.slice(-5), { ...e, id }]);
    setTimeout(() => setFx((q) => q.filter((x) => x.id !== id)), 2900);
  }, []);
  const commit = useCallback((next: GameState) => {
    ref.current = next;
    setS(next);
    try {
      localStorage.setItem(AUTOSAVE, saveFile(next));
      setSaved(true);
    } catch {
      setError(
        'Autosave is unavailable in this browser. Export a save from the menu before you stop.',
      );
    }
  }, []);

  const perform = useCallback(
    (was: GameState, now: GameState, c: Command, events: GameState['eventLog']) => {
      const ship =
        'formationId' in c && c.formationId
          ? was.formations.find((f) => f.id === c.formationId)
          : undefined;
      const after = (id?: string) => now.formations.find((f) => f.id === id);
      const seen = !ship || visible(was, ship) || visible(now, after(ship.id) ?? ship);
      const friendly = ship?.faction === 'kryn';
      if (c.type === 'ACTIVATE' && friendly) sound.playShipBell();
      if (c.type === 'MOVE') {
        if (seen) sound.playMove();
        setVoyages((v) => ({
          ...v,
          [c.formationId]: { path: c.path, stamp: Date.now() },
        }));
      }
      if (c.type === 'TURN' && seen) sound.playShipTurn();
      const lost = (id: string) => {
        const a = was.formations.find((f) => f.id === id)!;
        const b = after(id)!;
        return {
          hull: a.hull - b.hull,
          shields: a.shields - b.shields,
          sunk: a.hull > 0 && b.hull <= 0,
          at: a.position,
        };
      };
      if (c.type === 'FIRE' && ship) {
        const d = lost(c.targetId);
        const text = events.find((e) => e.kind === 'combat')?.message ?? '';
        const hit = !text.endsWith(': miss.');
        const crit = text.includes('CRITICAL');
        sound.playCannonBroadside(hit, crit, d.hull === 0, d.sunk);
        spark({
          kind: 'volley',
          from: ship.position,
          to: d.at,
          friendly,
          hit,
          big: crit || d.sunk,
          text: !hit
            ? 'Miss'
            : d.sunk
              ? 'Sunk!'
              : `${crit ? 'Critical ' : ''}${d.hull + d.shields}`,
        });
      }
      if (c.type === 'USE_ABILITY' && ship) {
        const target = typeof c.target === 'string' ? lost(c.target) : null;
        const to = target?.at ?? (typeof c.target === 'object' ? c.target : ship.position);
        const table: Record<
          string,
          [Fx['kind'], Parameters<typeof sound.playArcaneAbility>[0], string]
        > = {
          aether_lance: ['lance', 'lance', target?.sunk ? 'Sunk!' : '30'],
          disruption_pulse: ['pulse', 'disrupt', 'Shields stripped'],
          ward_screen: ['ward', 'ward', 'Warded'],
          brace: ['ward', 'ward', 'Braced'],
          repair: ['mend', 'repair', '+15 hull'],
          storm_veil: ['veil', 'veil', 'Veiled'],
          emergency_translation: ['blink', 'teleport', ''],
        };
        const [kind, noise, text] = table[c.abilityId];
        if (seen) {
          sound.playArcaneAbility(noise);
          spark({
            kind,
            from: ship.position,
            to,
            friendly,
            hit: true,
            text,
            big: !!target?.sunk,
          });
        }
      }
      if (c.type === 'EXPLORE_SITE' && ship) {
        const site = now.sites.find((x) => x.id === c.siteId)!;
        const won = site.state === 'success';
        const spec = SITES[site.kind];
        announce(spec.name, won ? spec.success : spec.failure, won ? 'gold' : 'fail');
        if (won) sound.playArcaneAbility('repair');
        else sound.playTectonicRumble();
        const prey = now.formations.find((f) => {
          const b = was.formations.find((x) => x.id === f.id);
          return b && b.faction === 'concordance' && f.hull + f.shields < b.hull + b.shields;
        });
        if (site.kind === 'leviathan')
          spark({
            kind: 'leviathan',
            from: site.hex,
            to: won && prey ? prey.position : ship.position,
            friendly: won,
            hit: true,
            text: won ? '45' : '25',
            big: true,
          });
        else
          spark({
            kind: won ? 'mend' : 'pulse',
            from: site.hex,
            to: ship.position,
            friendly: won,
            hit: true,
            text: '',
          });
      }
      if (c.type === 'CREW_ACTION' && ship) {
        const spec = STATIONS[c.station];
        const result = events.find((e) => e.kind === 'crew')?.message ?? '';
        const won = result.includes(spec.effect);
        announce(
          `${crewName(now, c.station)}: ${spec.action}`,
          result.split('. ').slice(1).join('. '),
          won ? 'gold' : 'fail',
        );
        if (won) {
          sound.playArcaneAbility(c.station === 'arcanist' ? 'ward' : 'repair');
          spark({
            kind: c.station === 'arcanist' ? 'ward' : 'mend',
            from: ship.position,
            to: ship.position,
            friendly: true,
            hit: true,
            text: '',
          });
        } else sound.playShipTurn();
        return;
      }
      if (now.phase === 'outcome' && was.phase !== 'outcome') {
        if (now.outcome?.includes('victory')) sound.playVictoryHorn();
        else sound.playDefeatHorn();
      } else if (events.some((e) => e.message.includes('tremor'))) {
        sound.playTectonicRumble();
        announce(
          'The islands move',
          'The Shattered Teeth grind to new positions. Check your routes.',
          'enemy',
        );
      } else if (now.reservesArrived && !was.reservesArrived) {
        sound.playRoundHorn();
        announce('Concordance reserves', 'Fresh hunters have entered from the east.', 'enemy');
      } else if (corridorOpen(now) && !corridorOpen(was) && was.phase.startsWith('battle')) {
        sound.playRoundHorn();
        announce('The corridor is open', 'Get the assault transport to the golden hexes.', 'gold');
      } else if (now.round > was.round) {
        sound.playRoundHorn();
        const beat = forecast(now.round);
        const [title, body, tone] = beat
          ? FORECAST[beat]
          : ['The fleet stands ready', now.storyEvent, 'kryn' as const];
        announce(`Round ${now.round}: ${title}`, body, tone);
      }
    },
    [announce, spark],
  );

  const dispatch = useCallback(
    (c: Command, byPlayer = true) => {
      const was = ref.current;
      if (!was) return false;
      const r = applyCommand(was, c);
      if (r.error) {
        setError(r.error);
        return false;
      }
      setError('');
      if (byPlayer) {
        history.current = [...history.current.slice(-49), was];
        setUndoable(history.current.length);
      }
      perform(was, r.state, c, r.events);
      commit(r.state);
      return true;
    },
    [commit, perform],
  );
  const reset = useCallback(() => {
    history.current = [];
    setUndoable(0);
    setFx([]);
    setVoyages({});
    setBanner(null);
  }, []);
  return {
    s,
    ref,
    error,
    setError,
    saved,
    fx,
    voyages,
    banner,
    undoable,
    dispatch,
    announce,
    begin: (scenario: GameState['scenarioId'], seed: number) => {
      reset();
      let next = createGame(scenario, seed);
      // A skirmish skips the campaign questions; the council stays one click away in deployment
      if (scenario === 'tutorial')
        for (const c of [
          { type: 'ADVANCE_PHASE' },
          { type: 'SELECT_PREPARATIONS', selections: SKIRMISH },
          { type: 'CONFIRM_WAR_COUNCIL' },
        ] as Command[])
          next = applyCommand(next, c).state;
      commit(next);
    },
    resume: () => {
      try {
        const raw = localStorage.getItem(AUTOSAVE);
        if (!raw) throw Error('There is no saved battle in this browser.');
        reset();
        commit(parseSave(raw));
      } catch (e) {
        setError((e as Error).message);
      }
    },
    open: (raw: string) => {
      try {
        const next = parseSave(raw);
        reset();
        commit(next);
      } catch (e) {
        setError((e as Error).message);
      }
    },
    /** Folds the last two orders into one undo step. */
    fuse: () => {
      history.current.pop();
      setUndoable(history.current.length);
    },
    undo: () => {
      const last = history.current.pop();
      setUndoable(history.current.length);
      if (last) {
        setVoyages({});
        commit(last);
      }
    },
    leave: () => {
      reset();
      ref.current = null;
      setS(null);
    },
  };
}
export type Battle = ReturnType<typeof useBattle>;
