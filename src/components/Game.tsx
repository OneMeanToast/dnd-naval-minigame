'use client';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BattleOutcome,
  Campaign,
  Command,
  EffectToken,
  Formation,
  GameState,
  Hex,
  OperationOutcome,
  Preparation,
  StatusKind,
} from '@/game/types';
import { createGame, PREPARATIONS, PROVENANCE } from '@/game/scenarios';
import {
  applyCommand,
  distanceSafe,
  formatChronicleMessage,
  getShipRoleTag,
  getShipShortLabel,
  getShotBreakdown,
  living,
  los,
  nextPrompt,
  passable,
  reachable,
  targetReason,
  terrainAt,
  visible,
} from './gameHelpers';
import { key, radius } from '@/game/hex';
import { recommend } from '@/game/ai';
import {
  briefMarkdown,
  EFFECTS,
  effectPreview,
  operationReason,
  OPERATIONS,
  operationTarget,
} from '@/game/operations';
import { outcomeReport, parseSave, serialize, summary } from '@/game/persistence';
import {
  CameraMode,
  CombatEffectEvent,
  InteractionMode,
  ShipHitReaction,
  TablePingEvent,
} from '@/scene/sceneTypes';
import { soundEngine } from '@/audio/SoundEngine';

const Battlefield = dynamic(() => import('./Battlefield'), {
  ssr: false,
  loading: () => (
    <div className="canvas-fallback">Charting the Shattered Teeth…</div>
  ),
});

const SAVE_KEY = 'shattered-teeth-autosave-v1';
const MANUAL_KEY = 'shattered-teeth-manual-v1';
const CHECKPOINT_KEY = 'shattered-teeth-checkpoint-v1';

const FACING_NAMES = ['East', 'Southeast', 'Southwest', 'West', 'Northwest', 'Northeast'];

const PREP_ICONS: Record<Preparation, string> = {
  intelligence: '◈',
  reinforcement: '⚓',
  arcane_sabotage: '✦',
  covert_infiltration: '◇',
  aeorian_exploitation: '◎',
};

const ABILITY_META: Record<
  string,
  { label: string; short: string; targeted: 'none' | 'ally' | 'enemy' | 'hex'; range: number; help: string }
> = {
  repair: {
    label: 'Repair & Rally',
    short: 'Repair',
    targeted: 'none',
    range: 0,
    help: 'Restore +15 hull and +15 morale.',
  },
  brace: {
    label: 'Brace for Impact',
    short: 'Brace',
    targeted: 'none',
    range: 0,
    help: 'Ward for 2 rounds (−6 incoming weapon damage).',
  },
  ward_screen: {
    label: 'Ward Screen',
    short: 'Ward',
    targeted: 'ally',
    range: 4,
    help: 'Ally within 4 hexes: +25 shields & Warded for 2 rounds.',
  },
  disruption_pulse: {
    label: 'Disruption Pulse',
    short: 'Disrupt',
    targeted: 'enemy',
    range: 4,
    help: 'Enemy within 4 hexes: −25 shields & Interdicted for 2 rounds.',
  },
  storm_veil: {
    label: 'Storm Veil',
    short: 'Veil',
    targeted: 'none',
    range: 0,
    help: 'Detection drops to 2 hexes; enemy accuracy −3 for 2 rounds.',
  },
  aether_lance: {
    label: 'Aether Lance',
    short: 'Lance',
    targeted: 'enemy',
    range: 7,
    help: 'Enemy within 7 hexes & LOS: 30 arcane damage (2-turn cooldown).',
  },
  emergency_translation: {
    label: 'Emergency Translation',
    short: 'Translate',
    targeted: 'hex',
    range: 3,
    help: 'Teleport up to 3 hexes onto an empty sea hex (blocked by interdiction).',
  },
};

const CAMPAIGN_FIELDS: {
  key: keyof Campaign;
  label: string;
  values: { id: string; label: string; effect: string }[];
}[] = [
  {
    key: 'crucibleStatus',
    label: 'Drowned Caldera / Crucible',
    values: [
      { id: 'operational', label: 'Operational', effect: '3 perimeter charges' },
      { id: 'liberated', label: 'Liberated', effect: '1 perimeter charge' },
      { id: 'destroyed', label: 'Destroyed', effect: '0 charges · corridor open' },
    ],
  },
  {
    key: 'collectiveStatus',
    label: 'Aeorian Collective',
    values: [
      { id: 'captive', label: 'Captive', effect: 'Unlocks Free the Echoes op' },
      { id: 'saved', label: 'Saved', effect: '2r recon & +1 disrupt (if liberated)' },
      { id: 'lost', label: 'Lost', effect: 'Ruhl morale support only' },
    ],
  },
  {
    key: 'aerenyaStatus',
    label: 'Aerenya',
    values: [
      { id: 'unavailable', label: 'Unavailable', effect: 'Baseline fleet support' },
      { id: 'allied', label: 'Allied', effect: '+1 Ward Screen per Kryn ship' },
      { id: 'with_khedrisil', label: 'With Khedrisil', effect: '−1 operation opportunity' },
    ],
  },
  {
    key: 'khedrisilPosture',
    label: 'Khedrisil’s Posture',
    values: [
      { id: 'prepared', label: 'Prepared', effect: 'Reserves Round 4' },
      { id: 'disrupted', label: 'Disrupted', effect: 'Reserves R6 · −15 enemy morale' },
      { id: 'fixated_on_aerenya', label: 'Fixated', effect: 'Reserves R7 · Flagship disabled 2r' },
      { id: 'severely_weakened', label: 'Weakened', effect: '0 charges · no enemy lances/disrupt' },
    ],
  },
];

const pretty = (text: string) => text.replaceAll('_', ' ');

function humanPhaseLabel(phase: GameState['phase']): string {
  switch (phase) {
    case 'campaign_setup':
      return 'CAMPAIGN SETUP';
    case 'war_council':
      return 'WAR COUNCIL';
    case 'deployment':
      return 'DEPLOYMENT';
    case 'battle_kryn_activation':
      return 'KRYN TURN';
    case 'battle_concordance_activation':
      return 'CONCORDANCE TURN';
    case 'encounter_paused':
      return 'FOUNDRY PAUSE';
    case 'outcome':
      return 'CONCLUDED';
    default:
      return pretty(phase).toUpperCase();
  }
}

function downloadFile(name: string, content: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Meter({
  value,
  max,
  kind,
  compact,
}: {
  value: number;
  max: number;
  kind: 'hull' | 'shields' | 'morale';
  compact?: boolean;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (100 * value) / max)) : 0;
  return (
    <div
      className={`meter ${kind} ${compact ? 'compact' : ''}`}
      title={`${kind}: ${value}/${max}`}
    >
      <span style={{ width: `${pct}%` }} />
      <small>
        <b>{kind.toUpperCase()}</b> {value}/{max}
      </small>
    </div>
  );
}

interface ConfirmDialogState {
  title: string;
  body: string;
  confirmLabel: string;
  tone?: 'brass' | 'danger';
  onConfirm: () => void;
}

interface StingerState {
  id: number;
  eyebrow: string;
  title: string;
  subtitle?: string;
  tone: 'gold' | 'arcane' | 'enemy';
}

export default function Game() {
  const [s, setState] = useState<GameState | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Tactical selection & interaction states
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [interactionMode, setInteractionMode] = useState<InteractionMode>('move');
  const [activeWeaponId, setActiveWeaponId] = useState<string | null>(null);
  const [hoveredWeaponId, setHoveredWeaponId] = useState<string | null>(null);
  const [hoveredTargetId, setHoveredTargetId] = useState<string | null>(null);
  const [activeAbilityId, setActiveAbilityId] = useState<string | null>(null);
  const [hoveredHex, setHoveredHex] = useState<Hex | null>(null);

  // HUD & Camera UI states (Fleet Roster defaults CLOSED so western fleet is 100% visible!)
  const [fleetOpen, setFleetOpen] = useState(false);
  const [opsOpen, setOpsOpen] = useState(false);
  const [hoveredOpId, setHoveredOpId] = useState<string | null>(null);
  const [chronicleOpen, setChronicleOpen] = useState(false);
  const [chronicleVisible, setChronicleVisible] = useState(true);
  const [showThreatZones, setShowThreatZones] = useState(false);
  const [modal, setModal] = useState<'help' | 'dm' | 'custom' | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [stinger, setStinger] = useState<StingerState | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraMode>('cinematic');
  const [reduced, setReduced] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [focusSelected, setFocusSelected] = useState(false);
  const [cinematicTarget, setCinematicTarget] = useState<Hex | null>(null);
  const [cameraRevision, setCameraRevision] = useState(0);
  const [showPlates, setShowPlates] = useState(true);
  const [muted, setMuted] = useState(false);
  const [resolvingEnemy, setResolvingEnemy] = useState(false);
  const [enemyTicker, setEnemyTicker] = useState('');

  // VFX, sailing paths, recoil/hit reactions, and DM Table Pings
  const [vfxQueue, setVfxQueue] = useState<CombatEffectEvent[]>([]);
  const [shipPaths, setShipPaths] = useState<Record<string, { path: Hex[]; stamp: number }>>({});
  const [shipHits, setShipHits] = useState<Record<string, ShipHitReaction>>({});
  const [shipFires, setShipFires] = useState<Record<string, number>>({});
  const [pings, setPings] = useState<TablePingEvent[]>([]);
  const vfxIdRef = useRef(1);
  const stingerIdRef = useRef(1);
  const pingIdRef = useRef(1);
  const menuRef = useRef<HTMLDetailsElement>(null);

  // Setup / Operations / DM inputs
  const [seed, setSeed] = useState(1327);
  const [resolution, setResolution] = useState<OperationOutcome>('success');
  const [notes, setNotes] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [customDescription, setCustomDescription] = useState('');
  const [tokens, setTokens] = useState<EffectToken[]>([]);
  const [reason, setReason] = useState('');
  const [dmHull, setDmHull] = useState('');
  const [dmShields, setDmShields] = useState('');
  const [dmMorale, setDmMorale] = useState('');
  const [dmQ, setDmQ] = useState('');
  const [dmR, setDmR] = useState('');
  const [dmStatus, setDmStatus] = useState<StatusKind>('burning');

  const importRef = useRef<HTMLInputElement>(null);
  const stateRef = useRef<GameState | null>(s);
  stateRef.current = s;

  // Live background 3D scene for the Title Screen
  const titlePreviewState = useMemo(() => {
    const demo = createGame('shattered', 1327);
    demo.phase = 'battle_kryn_activation';
    demo.settings.fog = false;
    return demo;
  }, []);

  useEffect(() => {
    try {
      setSaved(!!localStorage.getItem(SAVE_KEY));
    } catch {
      setError('Browser storage is unavailable. Use Export Save frequently.');
    }
    setReduced(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, []);

  // Auto-dismiss non-error notices after 3.2s so toasts never linger across the map
  useEffect(() => {
    if (!notice || error) return;
    const t = window.setTimeout(() => setNotice(''), 3200);
    return () => window.clearTimeout(t);
  }, [notice, error]);

  const triggerStinger = useCallback(
    (eyebrow: string, title: string, subtitle: string | undefined, tone: StingerState['tone']) => {
      const id = stingerIdRef.current++;
      setStinger({ id, eyebrow, title, subtitle, tone });
      window.setTimeout(() => {
        setStinger((cur) => (cur?.id === id ? null : cur));
      }, 2500);
    },
    []
  );

  const askConfirm = useCallback((cfg: ConfirmDialogState) => {
    if (menuRef.current) menuRef.current.open = false;
    setConfirmDialog(cfg);
  }, []);

  const pushVfx = useCallback((evt: Omit<CombatEffectEvent, 'id' | 'createdAt'>) => {
    const id = vfxIdRef.current++;
    const full: CombatEffectEvent = { ...evt, id, createdAt: Date.now() };
    setVfxQueue((prev) => [...prev.slice(-8), full]);
    setTimeout(() => {
      setVfxQueue((prev) => prev.filter((item) => item.id !== id));
    }, 2150);
  }, []);

  const pushPing = useCallback((h: Hex) => {
    soundEngine.unlock();
    soundEngine.playPing();
    const id = pingIdRef.current++;
    setPings((prev) => [...prev.slice(-4), { id, hex: h, createdAt: Date.now() }]);
    window.setTimeout(() => {
      setPings((prev) => prev.filter((p) => p.id !== id));
    }, 3300);
  }, []);

  const persist = useCallback((next: GameState, checkpoint = false) => {
    try {
      if (checkpoint && stateRef.current) {
        localStorage.setItem(CHECKPOINT_KEY, serialize(stateRef.current));
      }
      localStorage.setItem(SAVE_KEY, serialize(next));
      setSaved(true);
    } catch {
      setError('Autosave failed: browser storage is full or unavailable. Export this save now.');
    }
    setState(next);
  }, []);

  const emitEffectsForCommand = useCallback(
    (prev: GameState, next: GameState, c: Command, newEvents: GameState['eventLog']) => {
      soundEngine.unlock();

      if (c.type === 'ACTIVATE') {
        soundEngine.playShipBell();
        setSelectedId(c.formationId);
        setInteractionMode('move');
        setActiveWeaponId(null);
        setHoveredWeaponId(null);
        setActiveAbilityId(null);
      } else if (c.type === 'MOVE') {
        soundEngine.playMove();
        setShipPaths((curr) => ({
          ...curr,
          [c.formationId]: { path: c.path, stamp: Date.now() },
        }));
      } else if (c.type === 'TURN') {
        soundEngine.playShipTurn();
      } else if (c.type === 'FIRE') {
        const attacker = prev.formations.find((f) => f.id === c.formationId);
        const defenderBefore = prev.formations.find((f) => f.id === c.targetId);
        const defenderAfter = next.formations.find((f) => f.id === c.targetId);
        const weapon = attacker?.weapons.find((w) => w.id === c.weaponId);
        const combatMsg = newEvents.find((e) => e.kind === 'combat')?.message ?? '';
        const crit = combatMsg.includes('CRITICAL');
        const hit = !combatMsg.includes(': miss.');
        const destroyed = (defenderBefore?.hull ?? 1) > 0 && (defenderAfter?.hull ?? 1) === 0;
        const dmgHull = (defenderBefore?.hull ?? 0) - (defenderAfter?.hull ?? 0);
        const dmgShield = (defenderBefore?.shields ?? 0) - (defenderAfter?.shields ?? 0);
        const totalDmg = dmgHull + dmgShield;
        const shieldOnly = hit && dmgShield > 0 && dmgHull === 0;

        let damageText = 'MISS';
        if (destroyed) damageText = `DESTROYED! (−${totalDmg})`;
        else if (crit) damageText = `CRIT! −${totalDmg}`;
        else if (hit) damageText = `−${totalDmg}${shieldOnly ? ' SHD' : ''}`;

        soundEngine.playCannonBroadside(hit, crit, shieldOnly, destroyed);

        if (attacker) {
          setShipFires((cur) => ({ ...cur, [attacker.id]: Date.now() }));
        }
        if (hit && defenderBefore) {
          setShipHits((cur) => ({
            ...cur,
            [defenderBefore.id]: {
              token: Date.now(),
              kind: crit ? 'crit' : shieldOnly ? 'shield' : 'hull',
            },
          }));
        }

        if (attacker && defenderBefore) {
          pushVfx({
            kind: 'volley',
            from: attacker.position,
            to: defenderBefore.position,
            fromFacing: attacker.facing,
            weaponArc: weapon?.arc,
            hit,
            critical: crit,
            destroyed,
            shieldAbsorbed: dmgShield,
            hullDamage: dmgHull,
            damageText,
          });
        }
      } else if (c.type === 'USE_ABILITY') {
        const caster = prev.formations.find((f) => f.id === c.formationId);
        const targetUnit =
          typeof c.target === 'string'
            ? prev.formations.find((f) => f.id === c.target)
            : undefined;
        const toHex: Hex =
          typeof c.target === 'object' && c.target
            ? c.target
            : targetUnit?.position ?? caster?.position ?? { q: 0, r: 0 };

        const soundMap: Record<
          string,
          'lance' | 'ward' | 'disrupt' | 'veil' | 'teleport' | 'repair'
        > = {
          aether_lance: 'lance',
          ward_screen: 'ward',
          brace: 'ward',
          disruption_pulse: 'disrupt',
          storm_veil: 'veil',
          emergency_translation: 'teleport',
          repair: 'repair',
        };
        soundEngine.playArcaneAbility(soundMap[c.abilityId] ?? 'ward');

        if (c.abilityId === 'aether_lance' && targetUnit) {
          setShipHits((cur) => ({
            ...cur,
            [targetUnit.id]: { token: Date.now(), kind: 'crit' },
          }));
        }

        if (caster) {
          const callouts: Record<string, string> = {
            aether_lance: 'AETHER LANCE −30',
            ward_screen: '+25 SHIELDS · WARD',
            brace: 'BRACED · WARD',
            disruption_pulse: '−25 SHD · INTERDICTED',
            storm_veil: 'STORM VEIL',
            repair: '+15 HULL · +15 MORALE',
            emergency_translation: 'TRANSLATED',
          };
          pushVfx({
            kind: c.abilityId as CombatEffectEvent['kind'],
            from: caster.position,
            to: toHex,
            fromFacing: caster.facing,
            damageText: callouts[c.abilityId] ?? pretty(c.abilityId).toUpperCase(),
          });
        }
      }

      // Dramatic Round / Reserve / Corridor Stingers
      const prevCorridor =
        prev.routeOpenRounds > 0 ||
        prev.defenseCharges === 0 ||
        prev.formations.filter((f) => f.static).every((f) => f.hull === 0);
      const nextCorridor =
        next.routeOpenRounds > 0 ||
        next.defenseCharges === 0 ||
        next.formations.filter((f) => f.static).every((f) => f.hull === 0);

      const tremorEvent = newEvents.find((e) => e.message.startsWith('Shattered Teeth tremor:'));
      if (c.type === 'SHIFT_ISLANDS' || tremorEvent) {
        soundEngine.playTectonicRumble();
        triggerStinger(
          'SHATTERED TEETH HAZARD',
          'Volcanic Islands Shift',
          tremorEvent?.message.replace('Shattered Teeth tremor: ', '') ??
            'Tectonic tremors drag islands across the straits!',
          'enemy'
        );
      } else if (next.phase === 'outcome' && prev.phase !== 'outcome') {
        if (next.outcome === 'decisive_victory' || next.outcome === 'partial_victory') {
          soundEngine.playVictoryHorn();
        } else {
          soundEngine.playDefeatHorn();
        }
      } else if (nextCorridor && !prevCorridor && prev.phase.startsWith('battle_')) {
        soundEngine.playRoundHorn();
        triggerStinger(
          'TACTICAL BREAKTHROUGH',
          'Insertion Corridor Breached',
          'Escort the Assault Transport onto a golden Astrolabe beacon!',
          'gold'
        );
      } else if (next.reservesArrived && !prev.reservesArrived) {
        soundEngine.playRoundHorn();
        triggerStinger(
          'ENEMY REINFORCEMENTS',
          'Concordance Reserve Hunter Arrives',
          'A fresh enemy flanker enters the eastern channel.',
          'enemy'
        );
      } else if (next.round > prev.round) {
        soundEngine.playRoundHorn();
        const twistMap: Record<number, { title: string; sub: string; tone: StingerState['tone'] }> = {
          2: {
            title: 'Volcanic Ash Falls',
            sub: 'Long-range attacks (>3 hexes) suffer −2 accuracy this round.',
            tone: 'enemy',
          },
          3: {
            title: 'Arcane Storms Drift',
            sub: 'Tempests shift across the straits — storm hexes deal 6 damage at round end.',
            tone: 'arcane',
          },
          4: {
            title: 'Ruhl Engineering Insight',
            sub: 'All surviving Kryn vessels rally (+5 morale).',
            tone: 'gold',
          },
          5: {
            title: 'Adverse Currents Surge',
            sub: 'All fleets are Slowed (−1 Speed) for Round 5.',
            tone: 'arcane',
          },
        };
        const twist = twistMap[next.round];
        triggerStinger(
          `ROUND ${String(next.round).padStart(2, '0')} OF ${next.settings.maxRounds}`,
          twist?.title ?? 'Battle Intensifies',
          twist?.sub ?? next.storyEvent,
          twist?.tone ?? 'gold'
        );
      }
    },
    [pushVfx, triggerStinger]
  );

  const dispatch = useCallback(
    (c: Command): boolean => {
      const curr = stateRef.current;
      if (!curr) return false;
      const result = applyCommand(curr, c);
      if (result.error) {
        setError(result.error);
        return false;
      }
      setError('');
      setNotice('');
      emitEffectsForCommand(curr, result.state, c, result.events);
      persist(
        result.state,
        c.type !== 'SET_CAMPAIGN' && c.type !== 'SELECT_PREPARATIONS'
      );
      return true;
    },
    [emitEffectsForCommand, persist]
  );

  // Sync selection automatically on active ship OR when Kryn turn resumes with no active ship!
  useEffect(() => {
    if (!s) return;
    if (s.activeFormationId) {
      setSelectedId(s.activeFormationId);
      return;
    }
    if (s.phase === 'battle_kryn_activation') {
      const current = s.formations.find((f) => f.id === selectedId);
      const isCurrentReadyKryn =
        current && current.faction === 'kryn' && current.hull > 0 && !current.activatedThisRound;
      if (!isCurrentReadyKryn) {
        const nextReady = living(s, 'kryn').find((f) => !f.activatedThisRound);
        if (nextReady) {
          setSelectedId(nextReady.id);
          setInteractionMode('move');
          setActiveWeaponId(null);
          setHoveredWeaponId(null);
          setActiveAbilityId(null);
        }
      }
    }
  }, [s?.phase, s?.activeFormationId, s?.round]);

  function start(scenario: 'tutorial' | 'shattered') {
    const doStart = () => {
      soundEngine.unlock();
      soundEngine.playShipBell();
      const next = createGame(scenario, seed);
      setSelectedId(next.formations[0].id);
      setInteractionMode('move');
      setActiveWeaponId(null);
      setHoveredWeaponId(null);
      setActiveAbilityId(null);
      setOpsOpen(false);
      setFleetOpen(false);
      setCinematicTarget(null);
      setCameraRevision((v) => v + 1);
      persist(next, true);
      setError('');
      setNotice('');
    };

    if (s) {
      askConfirm({
        title: 'Begin a New Battle?',
        body: 'Starting a fresh battle will replace your current autosave slot. Export your save JSON first if you want a backup.',
        confirmLabel: 'Start New Battle',
        tone: 'brass',
        onConfirm: doStart,
      });
    } else {
      doStart();
    }
  }

  function load(storageKey = SAVE_KEY) {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) throw Error('No save exists in this slot.');
      const next = parseSave(raw);
      soundEngine.unlock();
      soundEngine.playClick();
      persist(next);
      setSelectedId(next.activeFormationId ?? next.formations[0].id);
      setCinematicTarget(null);
      setCameraRevision((v) => v + 1);
      setError('');
      setNotice('Battle restored.');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice('Copied to clipboard.');
    } catch {
      downloadFile('shattered-teeth-summary.txt', text, 'text/plain');
      setNotice('Clipboard unavailable; downloaded text instead.');
    }
  }

  const describeEnemyCommand = (cur: GameState, cmd: Command): { text: string; focusHex: Hex | null } => {
    if (cmd.type === 'ACTIVATE') {
      const u = cur.formations.find((f) => f.id === cmd.formationId);
      return {
        text: u ? `${u.name} seizes the initiative.` : 'Concordance vessel activates.',
        focusHex: u?.position ?? null,
      };
    }
    if (cmd.type === 'MOVE') {
      const u = cur.formations.find((f) => f.id === cmd.formationId);
      const dest = cmd.path.at(-1) ?? u?.position ?? null;
      return {
        text: u ? `${u.name} maneuvers across the strait.` : 'Concordance vessel maneuvers.',
        focusHex: dest,
      };
    }
    if (cmd.type === 'TURN') {
      const u = cur.formations.find((f) => f.id === cmd.formationId);
      return {
        text: u
          ? `${u.name} brings its guns to bear (${cmd.direction > 0 ? 'starboard' : 'port'}).`
          : 'Concordance vessel pivots.',
        focusHex: u?.position ?? null,
      };
    }
    if (cmd.type === 'FIRE') {
      const a = cur.formations.find((f) => f.id === cmd.formationId);
      const b = cur.formations.find((f) => f.id === cmd.targetId);
      const w = a?.weapons.find((wp) => wp.id === cmd.weaponId);
      const midHex =
        a && b
          ? {
              q: Math.round((a.position.q + b.position.q) / 2),
              r: Math.round((a.position.r + b.position.r) / 2),
            }
          : a?.position ?? null;
      return {
        text:
          a && b
            ? `${a.name} fires ${w?.label ?? 'broadsides'} at ${getShipShortLabel(b)}!`
            : 'Concordance opens fire!',
        focusHex: midHex,
      };
    }
    if (cmd.type === 'USE_ABILITY') {
      const u = cur.formations.find((f) => f.id === cmd.formationId);
      return {
        text: u
          ? `${u.name} unleashes ${ABILITY_META[cmd.abilityId]?.label ?? pretty(cmd.abilityId)}!`
          : 'Concordance channels arcane power!',
        focusHex: u?.position ?? null,
      };
    }
    const activeEnemy = cur.formations.find((f) => f.id === cur.activeFormationId);
    return {
      text: activeEnemy
        ? `${activeEnemy.name} holds formation and passes initiative.`
        : 'Concordance passes initiative.',
      focusHex: activeEnemy?.position ?? null,
    };
  };

  // Choreographed Concordance AI activation resolution with smooth camera framing
  const resolveEnemyActivation = useCallback(
    async (full: boolean) => {
      const initial = stateRef.current;
      if (!initial || initial.phase !== 'battle_concordance_activation' || resolvingEnemy) {
        return;
      }

      if (!full) {
        const rec = recommend(initial);
        if (rec) {
          const desc = describeEnemyCommand(initial, rec.command);
          if (desc.focusHex) setCinematicTarget(desc.focusHex);
          setEnemyTicker(desc.text);
          dispatch(rec.command);
        }
        return;
      }

      setResolvingEnemy(true);
      try {
        let steps = 0;
        while (steps < 16) {
          const cur = stateRef.current;
          if (!cur || cur.phase !== 'battle_concordance_activation') break;
          const rec = recommend(cur);
          if (!rec) break;
          const desc = describeEnemyCommand(cur, rec.command);
          if (desc.focusHex) setCinematicTarget(desc.focusHex);
          setEnemyTicker(desc.text);
          const ok = dispatch(rec.command);
          steps++;
          if (!ok || rec.command.type === 'END_ACTIVATION') break;
          if (!reduced) {
            const delay = rec.command.type === 'FIRE' ? 880 : 540;
            await new Promise((r) => setTimeout(r, Math.max(240, Math.round(delay / speed))));
          }
        }
      } finally {
        setResolvingEnemy(false);
        window.setTimeout(() => setEnemyTicker(''), 1800);
      }
    },
    [dispatch, reduced, resolvingEnemy, speed]
  );

  // Derived tactical geometry for the selected unit
  const selectedUnit: Formation | undefined = s?.formations.find((u) => u.id === selectedId);
  const isActiveKryn =
    !!s &&
    !!selectedUnit &&
    s.phase === 'battle_kryn_activation' &&
    s.activeFormationId === selectedUnit.id &&
    selectedUnit.faction === 'kryn' &&
    !s.paused;

  const readyKrynShips = useMemo(
    () => (s ? living(s, 'kryn').filter((f) => !f.activatedThisRound) : []),
    [s]
  );

  const cycleReadyKryn = useCallback(() => {
    if (readyKrynShips.length === 0) return;
    const idx = readyKrynShips.findIndex((f) => f.id === selectedId);
    const next = readyKrynShips[(idx + 1) % readyKrynShips.length];
    soundEngine.playClick();
    setSelectedId(next.id);
    setInteractionMode('move');
    setActiveWeaponId(null);
    setHoveredWeaponId(null);
    setActiveAbilityId(null);
    setFocusSelected(true);
    setCameraRevision((v) => v + 1);
  }, [readyKrynShips, selectedId]);

  const reachablePaths = useMemo(
    () => (s && selectedUnit ? reachable(s, selectedUnit) : new Map<string, Hex[]>()),
    [s, selectedUnit]
  );

  const activeWeapon = useMemo(
    () => selectedUnit?.weapons.find((w) => w.id === activeWeaponId) ?? null,
    [selectedUnit, activeWeaponId]
  );

  // Pre-click target intelligence: valid targets per weapon for the active Kryn ship
  const validTargetsByWeapon = useMemo(() => {
    const map: Record<string, string[]> = {};
    if (!s || !selectedUnit || !isActiveKryn || selectedUnit.ap < 1) return map;
    for (const w of selectedUnit.weapons) {
      const list: string[] = [];
      for (const enemy of s.formations) {
        if (enemy.faction === selectedUnit.faction || enemy.hull <= 0) continue;
        if (!targetReason(s, selectedUnit, enemy, w)) {
          list.push(enemy.id);
        }
      }
      map[w.id] = list;
    }
    return map;
  }, [s, selectedUnit, isActiveKryn]);

  const validWeaponTargets = useMemo(() => {
    if (!activeWeapon) return new Set<string>();
    return new Set(validTargetsByWeapon[activeWeapon.id] ?? []);
  }, [activeWeapon, validTargetsByWeapon]);

  const validAbilityTargets = useMemo(() => {
    const out = new Set<string>();
    if (!s || !selectedUnit || !activeAbilityId || !isActiveKryn || selectedUnit.ap < 1) {
      return out;
    }
    const meta = ABILITY_META[activeAbilityId];
    if (!meta || meta.targeted === 'none' || meta.targeted === 'hex') return out;
    for (const unit of s.formations) {
      if (unit.hull <= 0) continue;
      if (meta.targeted === 'ally' && unit.faction !== selectedUnit.faction) continue;
      if (
        meta.targeted === 'enemy' &&
        (unit.faction === selectedUnit.faction || !visible(s, unit, selectedUnit.faction))
      ) {
        continue;
      }
      if (
        distanceSafe(selectedUnit.position, unit.position) <= meta.range &&
        los(s, selectedUnit.position, unit.position)
      ) {
        out.add(unit.id);
      }
    }
    return out;
  }, [s, selectedUnit, activeAbilityId, isActiveKryn]);

  const validTranslationHexes = useMemo(() => {
    const out = new Set<string>();
    if (
      !s ||
      !selectedUnit ||
      activeAbilityId !== 'emergency_translation' ||
      !isActiveKryn ||
      selectedUnit.ap < 1
    ) {
      return out;
    }
    for (const h of radius(selectedUnit.position, 3)) {
      if (key(h) !== key(selectedUnit.position) && passable(s, selectedUnit, h)) {
        out.add(key(h));
      }
    }
    return out;
  }, [s, selectedUnit, activeAbilityId, isActiveKryn]);

  // Special Operation Range Overlay when hovering an Op card in the Ops Drawer
  const opRangeOverlay = useMemo(() => {
    if (!s || !opsOpen || !hoveredOpId) return null;
    const tgt = operationTarget(s, hoveredOpId);
    if (!tgt) return null;
    const range = s.preparations.includes('covert_infiltration') ? 8 : 5;
    return { hex: tgt.position, radius: range };
  }, [s, opsOpen, hoveredOpId]);

  // XCOM Shot Breakdown for hovered target ship (either in 3D or on an aim-chip!)
  const activeShotTelemetry = useMemo(() => {
    if (!s || !selectedUnit || !isActiveKryn || interactionMode !== 'weapon' || !activeWeapon) {
      return null;
    }
    let tgt: Formation | undefined;
    if (hoveredTargetId && validWeaponTargets.has(hoveredTargetId)) {
      tgt = s.formations.find((f) => f.id === hoveredTargetId);
    } else if (hoveredHex) {
      const occ = s.formations.find(
        (u) =>
          u.position.q === hoveredHex.q &&
          u.position.r === hoveredHex.r &&
          validWeaponTargets.has(u.id)
      );
      if (occ) tgt = occ;
    } else if (validWeaponTargets.size === 1) {
      const onlyId = [...validWeaponTargets][0];
      tgt = s.formations.find((f) => f.id === onlyId);
    }
    if (!tgt) return null;
    return {
      target: tgt,
      weapon: activeWeapon,
      breakdown: getShotBreakdown(s, selectedUnit, tgt, activeWeapon),
    };
  }, [s, selectedUnit, isActiveKryn, interactionMode, activeWeapon, hoveredTargetId, hoveredHex, validWeaponTargets]);

  // 3D Direct Click Handlers
  const handleSelectShip = useCallback(
    (id: string) => {
      if (!s) return;
      soundEngine.unlock();
      if (isActiveKryn && selectedUnit && selectedUnit.ap > 0) {
        if (interactionMode === 'weapon' && activeWeaponId && validWeaponTargets.has(id)) {
          dispatch({
            type: 'FIRE',
            formationId: selectedUnit.id,
            weaponId: activeWeaponId,
            targetId: id,
          });
          setInteractionMode('move');
          setActiveWeaponId(null);
          setHoveredWeaponId(null);
          setHoveredTargetId(null);
          return;
        }
        if (interactionMode === 'ability' && activeAbilityId && validAbilityTargets.has(id)) {
          dispatch({
            type: 'USE_ABILITY',
            formationId: selectedUnit.id,
            abilityId: activeAbilityId,
            target: id,
          });
          setInteractionMode('move');
          setActiveAbilityId(null);
          return;
        }
      }

      soundEngine.playClick();
      setSelectedId(id);
      setFocusSelected(false);
      setCinematicTarget(null);
      if (s.activeFormationId === id) {
        setInteractionMode('move');
      } else {
        setInteractionMode('select');
      }
      setActiveWeaponId(null);
      setHoveredWeaponId(null);
      setActiveAbilityId(null);
    },
    [
      s,
      isActiveKryn,
      selectedUnit,
      interactionMode,
      activeWeaponId,
      validWeaponTargets,
      activeAbilityId,
      validAbilityTargets,
      dispatch,
    ]
  );

  const handleHexClick = useCallback(
    (h: Hex, shiftKey?: boolean) => {
      if (!s) return;
      soundEngine.unlock();
      setHoveredHex(h);

      // DM Table Ping on Shift+Click!
      if (shiftKey) {
        pushPing(h);
        return;
      }

      // Deployment: one-click placement
      if (s.phase === 'deployment' && selectedUnit?.faction === 'kryn') {
        dispatch({
          type: 'DEPLOY',
          formationId: selectedUnit.id,
          to: h,
          facing: selectedUnit.facing,
        });
        return;
      }

      if (!isActiveKryn || !selectedUnit || selectedUnit.ap < 1) return;

      // Emergency Translation teleport
      if (
        interactionMode === 'ability' &&
        activeAbilityId === 'emergency_translation' &&
        validTranslationHexes.has(key(h))
      ) {
        dispatch({
          type: 'USE_ABILITY',
          formationId: selectedUnit.id,
          abilityId: 'emergency_translation',
          target: h,
        });
        setInteractionMode('move');
        setActiveAbilityId(null);
        return;
      }

      // Direct click-to-sail on any reachable hex!
      if (interactionMode === 'move' || interactionMode === 'select') {
        const path = reachablePaths.get(key(h));
        if (path && path.length > 0) {
          dispatch({ type: 'MOVE', formationId: selectedUnit.id, path });
        }
      }
    },
    [
      s,
      selectedUnit,
      isActiveKryn,
      interactionMode,
      activeAbilityId,
      validTranslationHexes,
      reachablePaths,
      dispatch,
      pushPing,
    ]
  );

  // Full AAA Keyboard Shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!s) return;

      if (e.key === 'Escape') {
        if (confirmDialog) setConfirmDialog(null);
        else if (modal) setModal(null);
        else if (opsOpen) {
          setOpsOpen(false);
          setHoveredOpId(null);
        } else {
          setInteractionMode('move');
          setActiveWeaponId(null);
          setHoveredWeaponId(null);
          setActiveAbilityId(null);
        }
      } else if (e.key === 'Tab' && s.phase === 'battle_kryn_activation' && !s.activeFormationId) {
        e.preventDefault();
        cycleReadyKryn();
      } else if (e.key === ' ' && !modal && !confirmDialog && s.phase === 'battle_kryn_activation') {
        if (
          selectedUnit &&
          selectedUnit.faction === 'kryn' &&
          !s.activeFormationId &&
          selectedUnit.hull > 0 &&
          !selectedUnit.activatedThisRound &&
          !s.paused
        ) {
          e.preventDefault();
          dispatch({ type: 'ACTIVATE', formationId: selectedUnit.id });
        } else if (isActiveKryn && selectedUnit && selectedUnit.ap === 0) {
          e.preventDefault();
          setInteractionMode('select');
          setActiveWeaponId(null);
          setActiveAbilityId(null);
          dispatch({ type: 'END_ACTIVATION' });
        }
      } else if (e.key.toLowerCase() === 't') {
        setCameraMode((m) => (m === 'cinematic' ? 'tactical' : 'cinematic'));
        setCameraRevision((v) => v + 1);
      } else if (e.key.toLowerCase() === 'p') {
        setShowPlates((v) => !v);
      } else if (e.key.toLowerCase() === 'h') {
        setShowThreatZones((v) => !v);
      } else if (e.key.toLowerCase() === 'f' && selectedId) {
        setFocusSelected(true);
        setCinematicTarget(null);
        setCameraRevision((v) => v + 1);
      } else if (e.key.toLowerCase() === 'q' && isActiveKryn && selectedUnit && selectedUnit.ap > 0) {
        dispatch({ type: 'TURN', formationId: selectedUnit.id, direction: -1 });
      } else if (e.key.toLowerCase() === 'e' && isActiveKryn && selectedUnit && selectedUnit.ap > 0) {
        dispatch({ type: 'TURN', formationId: selectedUnit.id, direction: 1 });
      } else if (['1', '2', '3', '4'].includes(e.key) && isActiveKryn && selectedUnit && selectedUnit.ap > 0) {
        const w = selectedUnit.weapons[Number(e.key) - 1];
        if (w && !selectedUnit.fired.includes(w.id)) {
          soundEngine.playClick();
          setInteractionMode('weapon');
          setActiveWeaponId(w.id);
          setActiveAbilityId(null);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    s,
    modal,
    confirmDialog,
    opsOpen,
    selectedId,
    isActiveKryn,
    selectedUnit,
    dispatch,
    cycleReadyKryn,
  ]);

  // Hover hex contextual telemetry string (now decoupled from Chronicle so it NEVER disappears!)
  const hoverStatusText = useMemo(() => {
    if (!s || !hoveredHex) return null;
    const t = terrainAt(s, hoveredHex);
    if (!t) return null;
    const terrainHint: Record<string, string> = {
      open_sea: 'OPEN SEA',
      rough_sea: 'ROUGH SEA (2 MV)',
      narrow_channel: 'NARROW CHANNEL (NO LINE SHIPS)',
      arcane_storm: 'ARCANE STORM (−6 HP · EXPOSED · −3 COVER)',
      volcanic_island: 'VOLCANIC ISLAND (BLOCKS LOS)',
      reef: 'REEF SHOAL (IMPASSABLE)',
      coastal_battery: 'COASTAL FORTIFICATION',
      astrolabe_perimeter: 'ASTROLABE APPROACH BEACON',
    };
    const occ = s.formations.find(
      (u) =>
        u.position.q === hoveredHex.q &&
        u.position.r === hoveredHex.r &&
        (visible(s, u) || u.hull <= 0)
    );
    const parts = [terrainHint[t] ?? pretty(t).toUpperCase()];
    if (occ) {
      parts.push(
        occ.hull <= 0
          ? `${getShipShortLabel(occ)} (WRECK)`
          : `${getShipShortLabel(occ)} · ${occ.hull}/${occ.maxHull} HULL${occ.maxShields > 0 ? ` · ${occ.shields} SHD` : ''}`
      );
    } else if (isActiveKryn && reachablePaths.has(key(hoveredHex))) {
      parts.push('CLICK TO SAIL (1 AP)');
    } else if (
      interactionMode === 'ability' &&
      activeAbilityId === 'emergency_translation' &&
      validTranslationHexes.has(key(hoveredHex))
    ) {
      parts.push('CLICK TO TRANSLATE (1 AP)');
    } else if (s.phase === 'deployment' && selectedUnit?.faction === 'kryn') {
      parts.push('CLICK VIOLET HEX TO DEPLOY');
    }
    return parts.join('  ·  ');
  }, [
    s,
    hoveredHex,
    isActiveKryn,
    selectedUnit,
    interactionMode,
    reachablePaths,
    activeAbilityId,
    validTranslationHexes,
  ]);

  const corridorOpen =
    !!s &&
    (s.routeOpenRounds > 0 ||
      s.defenseCharges === 0 ||
      s.formations.filter((u) => u.static).every((u) => u.hull === 0));

  const isPreBattleModal = !!s && (s.phase === 'campaign_setup' || s.phase === 'war_council');

  const quickHelp = (
    <>
      <p>
        One DM commands this war-table while up to six players deliberate tactics together.
        Every order runs on a deterministic, replay-verified rules engine.
      </p>
      <ol>
        <li>
          <strong>Move by clicking the sea:</strong> Activate a Kryn ship (<code>Space</code>),
          hover any glowing teal hex to preview its route, hazards, and{' '}
          <em>destination enemy sightlines</em>, then click to sail. Press <code>Q</code> /{' '}
          <code>E</code> to pivot facing.
        </li>
        <li>
          <strong>Aim &amp; Fire in 3D:</strong> Hover any weapon (<code>1–4</code>) to preview
          its firing arc and target count. Click to arm, inspect the live Shot Telemetry odds,
          and click any pulsing enemy ship or ship plate to unleash a broadside.
        </li>
        <li>
          <strong>Enemy Threat Zones &amp; DM Pings:</strong> Toggle <code>Threat [H]</code> or
          select any enemy vessel to project its firing arcs and interdiction aura.{' '}
          <code>Shift + Click</code> any sea hex to drop a golden sonar ping while the party
          debates!
        </li>
        <li>
          <strong>Foundry Handoff:</strong> Open <em>Ops</em> to preview 5/8-hex encounter
          trigger ranges on the map, freeze naval time, export a Foundry brief, and apply the
          party’s result.
        </li>
        <li>
          <strong>Victory:</strong> Breach the insertion corridor (deplete perimeter charges,
          neutralize coastal batteries, or open a route via operation) and escort the golden{' '}
          <strong>★ TRANSPORT</strong> onto an eastern Astrolabe beacon.
        </li>
      </ol>
      <p>
        <strong>Hotkeys:</strong> <code>Tab</code> Next Ready Ship · <code>Space</code>{' '}
        Activate / End · <code>Q/E</code> Pivot · <code>1–4</code> Weapons · <code>T</code>{' '}
        3D/Map · <code>H</code> Threat Zones · <code>P</code> Plates · <code>F</code> Focus ·{' '}
        <code>Shift+Click</code> Table Ping.
      </p>
    </>
  );

  return (
    <main className="viewport-root">
      {/* FULL-SCREEN LIVE 3D SHATTERED TEETH WORLD (Title + Pre-Battle + Active Battle) */}
      <div className="canvas-layer">
        <Battlefield
          s={s ?? titlePreviewState}
          titleMode={!s || isPreBattleModal}
          selectedId={selectedId}
          activeWeaponId={activeWeaponId}
          hoveredWeaponId={hoveredWeaponId}
          activeAbilityId={activeAbilityId}
          interactionMode={interactionMode}
          hoveredHex={hoveredHex}
          onHoverHex={setHoveredHex}
          onSelectShip={handleSelectShip}
          onHexClick={handleHexClick}
          reachablePaths={reachablePaths}
          validWeaponTargets={validWeaponTargets}
          validAbilityTargets={validAbilityTargets}
          validTranslationHexes={validTranslationHexes}
          showThreatZones={showThreatZones}
          opRangeOverlay={opRangeOverlay}
          pings={pings}
          cameraMode={cameraMode}
          reduced={reduced}
          speed={speed}
          focusSelected={focusSelected}
          cinematicTarget={cinematicTarget}
          cameraRevision={cameraRevision}
          vfxQueue={vfxQueue}
          shipPaths={shipPaths}
          shipHits={shipHits}
          shipFires={shipFires}
          showPlates={showPlates}
        />
      </div>

      {/* TITLE SCREEN OVERLAY ON TOP OF LIVE 3D ARCHIPELAGO */}
      {!s ? (
        <div className="title-overlay">
          <div className="title-card">
            <div className="title-emblem">✦ EXANDRIA · ACT VI · NAVAL COMMAND ✦</div>
            <h1>
              Battle for the
              <br />
              <em>Shattered Teeth</em>
            </h1>
            <p className="title-lead">
              The Kryn expeditionary armada drives through volcanic straits toward the
              Meridian Astrolabe. Hold the sea, break the Concordance blockade, and deliver
              the strike force.
            </p>

            <div className="title-cta-stack">
              <button className="btn-brass primary" onClick={() => start('shattered')}>
                <span>Begin Campaign Battle</span>
                <small>Full Act VI naval assault · 7 Kryn vs. 9 Concordance formations</small>
              </button>
              <button className="btn-obsidian" onClick={() => start('tutorial')}>
                <span>Play Skirmish Tutorial</span>
                <small>3 vs. 4 formations · rapid command familiarization</small>
              </button>
              <button
                className="btn-obsidian"
                disabled={!saved}
                onClick={() => load()}
              >
                <span>Continue Saved Battle</span>
                <small>{saved ? 'Resume local autosave checkpoint' : 'No local autosave yet'}</small>
              </button>
            </div>

            <div className="title-tools">
              <label className="seed-field">
                <span>Battle Seed</span>
                <input
                  aria-label="Battle seed"
                  type="number"
                  min="1"
                  max="4294967295"
                  value={seed}
                  onChange={(e) => setSeed(Number(e.target.value) >>> 0)}
                />
              </label>
              <button className="btn-link" onClick={() => setModal('help')}>
                DM Quick Start
              </button>
              <button
                className="btn-link"
                onClick={() => importRef.current?.click()}
              >
                Import Save JSON
              </button>
            </div>

            <p className="title-footnote">
              LOCAL-FIRST 3D COMMAND TABLE · DETERMINISTIC REPLAY · MANUAL FOUNDRY VTT HANDOFF
            </p>
          </div>
        </div>
      ) : (
        <div className="hud-layer">
          {/* TACTICAL IN-GAME HUD (hidden behind Campaign Setup & War Council codices!) */}
          {!isPreBattleModal && (
            <>
              {/* PRUNED, BREATHABLE TOP FLOATING BAR (6 clean anchors, zero truncation) */}
              <header className="hud-topbar">
                <div className="hud-brand-group">
                  <button
                    className="hud-brand"
                    onClick={() =>
                      askConfirm({
                        title: 'Return to Title Screen?',
                        body: 'All accepted orders remain safely autosaved in this browser.',
                        confirmLabel: 'Return to Title',
                        onConfirm: () => setState(null),
                      })
                    }
                  >
                    <span className="brand-sigil">✦</span>
                    <span>
                      <strong>SHATTERED TEETH</strong>
                      <small>{s.scenarioId === 'tutorial' ? 'SKIRMISH' : 'ACT VI ASSAULT'}</small>
                    </span>
                  </button>

                  <div className="hud-round-pill">
                    <span
                      className={`phase-dot ${s.phase.includes('concordance') ? 'enemy' : 'kryn'}`}
                    />
                    <div>
                      <small>{humanPhaseLabel(s.phase)}</small>
                      <strong>
                        R{String(s.round).padStart(2, '0')} <span>/ {s.settings.maxRounds}</span>
                      </strong>
                    </div>
                  </div>

                  <div className="hud-fleet-counts">
                    <span className="count-kryn" title="Surviving Kryn formations">
                      KRYN <b>{living(s, 'kryn').length}</b>
                    </span>
                    <span className="count-divider">/</span>
                    <span className="count-concordance" title="Surviving Concordance formations">
                      CONC <b>{living(s, 'concordance').length}</b>
                    </span>
                  </div>
                </div>

                <div className="hud-prompt-pill" title={nextPrompt(s)}>
                  <span className="prompt-tag">ORDERS</span>
                  <span>{enemyTicker || nextPrompt(s)}</span>
                </div>

                <div className="hud-utility-bar">
                  <button
                    className={`hud-chip ${cameraMode === 'tactical' ? 'active' : ''}`}
                    title="Toggle 3D / Tactical Chart View (T)"
                    onClick={() => {
                      soundEngine.playClick();
                      setCameraMode((m) => (m === 'cinematic' ? 'tactical' : 'cinematic'));
                      setCameraRevision((v) => v + 1);
                    }}
                  >
                    {cameraMode === 'tactical' ? 'Map [T]' : '3D [T]'}
                  </button>
                  <button
                    className={`hud-chip ${showThreatZones ? 'active threat' : ''}`}
                    title="Project Enemy Battery, Flagship & Interdictor Threat Envelopes (H)"
                    onClick={() => {
                      soundEngine.playClick();
                      setShowThreatZones((v) => !v);
                    }}
                  >
                    Threat [H]
                  </button>
                  <button
                    className={`hud-chip icon-chip ${!muted ? 'active' : ''}`}
                    title={muted ? 'Unmute Ocean & Cannon Audio' : 'Mute Ocean & Cannon Audio'}
                    aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                    onClick={() => setMuted(soundEngine.toggleMute())}
                  >
                    {muted ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                        <line x1="23" y1="9" x2="17" y2="15" />
                        <line x1="17" y1="9" x2="23" y2="15" />
                      </svg>
                    ) : (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                        <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                        <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                      </svg>
                    )}
                  </button>
                  <button
                    className={`hud-chip highlight ${opsOpen ? 'active' : ''}`}
                    onClick={() => {
                      soundEngine.playClick();
                      setOpsOpen((v) => !v);
                      setHoveredOpId(null);
                    }}
                  >
                    Ops <b>{s.specialOperationsRemaining}</b>
                  </button>
                  <button className="hud-chip" onClick={() => setModal('dm')}>
                    DM
                  </button>
                  <details className="hud-menu" ref={menuRef}>
                    <summary className="hud-chip">Menu ▾</summary>
                    <div className="hud-dropdown">
                      <button
                        onClick={() => {
                          soundEngine.playClick();
                          setFocusSelected(true);
                          setCinematicTarget(null);
                          setCameraRevision((v) => v + 1);
                          if (menuRef.current) menuRef.current.open = false;
                        }}
                      >
                        Focus Selected Ship [F]
                      </button>
                      <button
                        onClick={() => {
                          soundEngine.playClick();
                          setFocusSelected(false);
                          setCinematicTarget(null);
                          setCameraRevision((v) => v + 1);
                          if (menuRef.current) menuRef.current.open = false;
                        }}
                      >
                        Reset Camera Overview
                      </button>
                      <button
                        onClick={() => {
                          setShowPlates((v) => !v);
                          if (menuRef.current) menuRef.current.open = false;
                        }}
                      >
                        {showPlates ? 'Hide Ship Plates [P]' : 'Show Ship Plates [P]'}
                      </button>
                      <button
                        onClick={() => {
                          setModal('help');
                          if (menuRef.current) menuRef.current.open = false;
                        }}
                      >
                        Rules &amp; Hotkeys
                      </button>
                      <hr className="dropdown-sep" />
                      <button
                        disabled={!s.phase.startsWith('battle_')}
                        onClick={() => {
                          dispatch({ type: 'TOGGLE_PAUSE' });
                          if (menuRef.current) menuRef.current.open = false;
                        }}
                      >
                        {s.paused ? 'Resume Battle' : 'Pause Battle'}
                      </button>
                      <button
                        onClick={() => {
                          try {
                            localStorage.setItem(MANUAL_KEY, serialize(s));
                            setNotice('Manual save stored.');
                          } catch {
                            setError('Manual save failed. Export JSON instead.');
                          }
                          if (menuRef.current) menuRef.current.open = false;
                        }}
                      >
                        Manual Save
                      </button>
                      <button
                        onClick={() =>
                          askConfirm({
                            title: 'Load Manual Save?',
                            body: 'Restore your saved manual snapshot and discard current unsaved turns.',
                            confirmLabel: 'Load Manual Save',
                            onConfirm: () => load(MANUAL_KEY),
                          })
                        }
                      >
                        Load Manual Save
                      </button>
                      <button
                        onClick={() =>
                          askConfirm({
                            title: 'Undo to Last Checkpoint?',
                            body: 'Restore the exact battle state (including RNG) before your previous command.',
                            confirmLabel: 'Restore Checkpoint',
                            onConfirm: () => load(CHECKPOINT_KEY),
                          })
                        }
                      >
                        Undo Checkpoint
                      </button>
                      <hr className="dropdown-sep" />
                      <button
                        onClick={() => {
                          downloadFile(`${s.gameId}-save.json`, serialize(s));
                          if (menuRef.current) menuRef.current.open = false;
                        }}
                      >
                        Export Save JSON
                      </button>
                      <button
                        onClick={() => {
                          importRef.current?.click();
                          if (menuRef.current) menuRef.current.open = false;
                        }}
                      >
                        Import Save JSON
                      </button>
                      <button
                        onClick={() => {
                          void copyText(summary(s));
                          if (menuRef.current) menuRef.current.open = false;
                        }}
                      >
                        Copy DM Summary
                      </button>
                      <button
                        onClick={() => {
                          downloadFile(
                            `${s.gameId}-outcome.json`,
                            JSON.stringify(outcomeReport(s), null, 2)
                          );
                          if (menuRef.current) menuRef.current.open = false;
                        }}
                      >
                        Export Campaign Outcome
                      </button>
                      <button
                        onClick={() => {
                          downloadFile(
                            `${s.gameId}-events.json`,
                            JSON.stringify(s.eventLog, null, 2)
                          );
                          if (menuRef.current) menuRef.current.open = false;
                        }}
                      >
                        Export Event Log
                      </button>
                      <hr className="dropdown-sep" />
                      <label className="dropdown-check">
                        <input
                          type="checkbox"
                          checked={reduced}
                          onChange={(e) => setReduced(e.target.checked)}
                        />
                        Reduced Motion
                      </label>
                      <label className="dropdown-select">
                        Anim Speed
                        <select
                          value={speed}
                          onChange={(e) => setSpeed(Number(e.target.value))}
                        >
                          <option value={0.5}>0.5×</option>
                          <option value={1}>1×</option>
                          <option value={2}>2×</option>
                        </select>
                      </label>
                      <button onClick={() => start(s.scenarioId)}>Reset Scenario</button>
                      <button
                        onClick={() =>
                          start(s.scenarioId === 'tutorial' ? 'shattered' : 'tutorial')
                        }
                      >
                        Switch to {s.scenarioId === 'tutorial' ? 'Campaign' : 'Tutorial'}
                      </button>
                    </div>
                  </details>
                </div>
              </header>

              {/* CINEMATIC ROUND / PHASE STINGER BANNER */}
              {stinger && (
                <div className={`phase-stinger ${stinger.tone}`} role="status">
                  <span className="stinger-eyebrow">{stinger.eyebrow}</span>
                  <strong>{stinger.title}</strong>
                  {stinger.subtitle && <small>{stinger.subtitle}</small>}
                </div>
              )}

              {/* LEFT FLEET RIBBON (Collapsed by default so western Kryn fleet is 100% uncovered!) */}
              <aside className={`hud-fleet ${fleetOpen ? 'open' : 'closed'}`}>
                <div className="fleet-bar-row">
                  <button
                    className="fleet-toggle"
                    onClick={() => {
                      soundEngine.playClick();
                      setFleetOpen((v) => !v);
                    }}
                  >
                    <span>{fleetOpen ? '◂ Roster' : '▸ Fleet'}</span>
                  </button>

                  {!fleetOpen && (
                    <div className="kryn-ribbon" aria-label="Kryn Fleet Quick Selector">
                      {s.formations
                        .filter((u) => u.faction === 'kryn')
                        .map((u) => {
                          const isSel = selectedId === u.id;
                          const isAct = s.activeFormationId === u.id;
                          const stateCls =
                            u.hull <= 0
                              ? 'wreck'
                              : isAct
                                ? 'act'
                                : u.activatedThisRound
                                  ? 'done'
                                  : 'rdy';
                          return (
                            <button
                              key={u.id}
                              type="button"
                              className={`ribbon-pip ${stateCls} ${isSel ? 'selected' : ''} ${u.isAssaultCapable ? 'vip' : ''}`}
                              title={`${u.name} · ${u.hull}/${u.maxHull} HULL (${stateCls.toUpperCase()})`}
                              onClick={() => handleSelectShip(u.id)}
                            >
                              <i className="pip-dot" />
                              <span>
                                {u.isAssaultCapable
                                  ? '★ TRN'
                                  : u.id.toUpperCase().replace('-', '')}
                              </span>
                            </button>
                          );
                        })}
                    </div>
                  )}
                </div>

                {fleetOpen && (
                  <div className="fleet-scroll">
                    {(['kryn', 'concordance'] as const).map((side) => (
                      <div key={side} className="fleet-section">
                        <h3 className={`fleet-heading ${side}`}>
                          {side === 'kryn' ? 'Kryn Armada' : 'Concordance Blockade'}
                        </h3>
                        {s.formations
                          .filter((u) => u.faction === side && (visible(s, u) || u.hull <= 0))
                          .map((u) => {
                            const isSel = selectedId === u.id;
                            const isAct = s.activeFormationId === u.id;
                            return (
                              <div
                                key={u.id}
                                className={`fleet-card ${side} ${isSel ? 'selected' : ''} ${isAct ? 'active' : ''} ${u.hull <= 0 ? 'wreck' : ''}`}
                              >
                                <button
                                  className="fleet-card-main"
                                  onClick={() => handleSelectShip(u.id)}
                                >
                                  <div className="fleet-card-top">
                                    <span className="fleet-name">{getShipShortLabel(u)}</span>
                                    <span
                                      className={`fleet-tag ${isAct ? 'act' : u.activatedThisRound ? 'done' : 'rdy'}`}
                                    >
                                      {u.hull <= 0
                                        ? 'WRECK'
                                        : isAct
                                          ? `${u.ap} AP`
                                          : u.activatedThisRound
                                            ? 'DONE'
                                            : 'RDY'}
                                    </span>
                                  </div>
                                  <Meter value={u.hull} max={u.maxHull} kind="hull" compact />
                                  {u.maxShields > 0 && (
                                    <Meter
                                      value={u.shields}
                                      max={u.maxShields}
                                      kind="shields"
                                      compact
                                    />
                                  )}
                                </button>
                                <button
                                  className="fleet-focus-btn"
                                  title="Focus camera on ship"
                                  onClick={() => {
                                    setSelectedId(u.id);
                                    setFocusSelected(true);
                                    setCinematicTarget(null);
                                    setCameraRevision((v) => v + 1);
                                  }}
                                >
                                  ◎
                                </button>
                              </div>
                            );
                          })}
                      </div>
                    ))}
                    {s.settings.fog && s.revealRounds === 0 && (
                      <p className="fleet-fog-note">
                        Fog of war active — undetected Concordance vessels remain hidden.
                      </p>
                    )}
                  </div>
                )}
              </aside>

              {/* TOP-RIGHT FLOATING OBJECTIVES (auto-hides cleanly while Ops Drawer is open!) */}
              {!opsOpen && (
                <aside className="hud-objectives">
                  <div className="obj-header">
                    <span>ASSAULT OBJECTIVES</span>
                    <span className={`corridor-badge ${corridorOpen ? 'open' : 'locked'}`}>
                      {corridorOpen ? 'CORRIDOR OPEN' : `CHARGES: ${s.defenseCharges}`}
                    </span>
                  </div>
                  {s.objectives.map((o) => (
                    <div key={o.id} className={`obj-row ${o.complete ? 'done' : ''}`}>
                      <span className="obj-icon">{o.complete ? '✦' : '◇'}</span>
                      <span className="obj-label">{o.label}</span>
                      <b>{o.complete ? 'DONE' : `${o.progress}/${o.required}`}</b>
                    </div>
                  ))}
                  {(s.preparations.length > 0 || s.settings.shiftingIslands) && (
                    <div className="obj-preps">
                      {s.preparations.map((pid) => (
                        <span
                          key={pid}
                          className="prep-chip"
                          title={`${PREPARATIONS[pid].label}: ${PREPARATIONS[pid].effect}`}
                        >
                          {PREP_ICONS[pid]} {PREPARATIONS[pid].label.split(' ')[0]}
                        </span>
                      ))}
                      {s.settings.shiftingIslands && (
                        <span
                          className="prep-chip hazard"
                          title="Shattered Teeth Hazard: Volcanic islands shift 1 hex each round end, surging adjacent ships aside."
                        >
                          ▲ Shifting Islands
                        </span>
                      )}
                    </div>
                  )}
                  <div className="obj-forecast">
                    <span>FORECAST</span> {s.storyEvent}
                  </div>
                </aside>
              )}

              {/* ZERO-COLLISION RIGHT FOUNDRY OPERATIONS DRAWER (clears Command Deck above!) */}
              {opsOpen && (
                <aside className="hud-ops-drawer">
                  <div className="drawer-head">
                    <div>
                      <span className="eyebrow">FOUNDRY VTT HANDOFF</span>
                      <h2>Special Operations</h2>
                    </div>
                    <button
                      className="icon-close"
                      onClick={() => {
                        setOpsOpen(false);
                        setHoveredOpId(null);
                      }}
                    >
                      ×
                    </button>
                  </div>
                  <p className="drawer-sub">
                    Remaining opportunities: <strong>{s.specialOperationsRemaining}</strong>.
                    Hover a card to project its trigger range on the 3D sea.
                  </p>
                  <div className="ops-list">
                    {Object.entries(OPERATIONS).map(([id, op]) => {
                      const blocked = operationReason(s, id);
                      const tgt = operationTarget(s, id);
                      const opRange = s.preparations.includes('covert_infiltration') ? 8 : 5;
                      const nearestKrynDist = tgt
                        ? Math.min(
                            ...living(s, 'kryn').map((k) =>
                              distanceSafe(k.position, tgt.position)
                            )
                          )
                        : null;
                      return (
                        <div
                          className={`op-card ${hoveredOpId === id ? 'hovered' : ''}`}
                          key={id}
                          onMouseEnter={() => setHoveredOpId(id)}
                          onMouseLeave={() => setHoveredOpId(null)}
                        >
                          <div className="op-card-head">
                            <h3>{op.title}</h3>
                            {nearestKrynDist !== null && Number.isFinite(nearestKrynDist) && (
                              <span
                                className={`op-dist ${nearestKrynDist <= opRange ? 'in-range' : ''}`}
                              >
                                {nearestKrynDist <= opRange
                                  ? `${nearestKrynDist}h ✓ IN RANGE`
                                  : `${nearestKrynDist}h (${nearestKrynDist - opRange} short)`}
                              </span>
                            )}
                          </div>
                          <p>{op.objective}</p>
                          <small>
                            Success: {pretty(op.token)} (3) · Partial: (1) · Fail: 10 Kryn hull
                          </small>
                          <button
                            className="btn-brass sm"
                            disabled={!!blocked}
                            title={blocked ?? 'Launch Foundry encounter'}
                            onClick={() =>
                              askConfirm({
                                title: `Launch "${op.title}"?`,
                                body: 'This spends one operation opportunity and freezes naval time while your party resolves the encounter in Foundry VTT.',
                                confirmLabel: 'Freeze Time & Launch',
                                onConfirm: () => {
                                  if (dispatch({ type: 'LAUNCH_OPERATION', operationId: id })) {
                                    setOpsOpen(false);
                                    setHoveredOpId(null);
                                  }
                                },
                              })
                            }
                          >
                            Launch Operation
                          </button>
                          {blocked && <span className="op-reason">{blocked}</span>}
                        </div>
                      );
                    })}
                    <button
                      className="btn-obsidian sm"
                      disabled={!!operationReason(s, 'custom')}
                      onClick={() => setModal('custom')}
                    >
                      + Custom Player Operation
                    </button>
                  </div>
                </aside>
              )}

              {/* BOTTOM-LEFT COLLAPSIBLE BATTLE CHRONICLE (humanized headings!) */}
              <div className={`hud-chronicle-box ${chronicleVisible ? 'shown' : 'minimized'}`}>
                {!chronicleVisible ? (
                  <button
                    className="chronicle-pill-toggle"
                    onClick={() => setChronicleVisible(true)}
                  >
                    ▸ Battle Log ({s.eventLog.length})
                  </button>
                ) : (
                  <div className="chronicle-strip">
                    <div className="chronicle-head">
                      <span className="eyebrow">BATTLE CHRONICLE</span>
                      <div className="chronicle-controls">
                        <button
                          className="btn-link xs"
                          onClick={() => setChronicleOpen((v) => !v)}
                        >
                          {chronicleOpen ? 'Compact' : `All (${s.eventLog.length})`}
                        </button>
                        <button
                          className="btn-link xs"
                          title="Minimize Chronicle"
                          onClick={() => setChronicleVisible(false)}
                        >
                          —
                        </button>
                      </div>
                    </div>
                    <div className={`chronicle-entries ${chronicleOpen ? 'expanded' : ''}`}>
                      {(chronicleOpen
                        ? s.eventLog.slice().reverse()
                        : s.eventLog.slice(-3).reverse()
                      ).map((ev) => (
                        <p key={ev.id} className={`ev-${ev.kind}`}>
                          <b>R{String(ev.round).padStart(2, '0')}</b>{' '}
                          {formatChronicleMessage(ev.message)}
                        </p>
                      ))}
                      {s.eventLog.length === 0 && (
                        <p className="muted-line">
                          The armada awaits your signal. Shift+Click sea to ping.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* DECOUPLED FLOATING CONTEXTUAL TELEMETRY DOCK (XCOM Shot Odds OR Hex Hover — always visible at all widths!) */}
              <div className="hud-telemetry-dock">
                {activeShotTelemetry ? (
                  <div className="shot-telemetry-card">
                    <div className="shot-pct">
                      <strong>{activeShotTelemetry.breakdown.hitChancePct}%</strong>
                      <small>HIT ODDS</small>
                    </div>
                    <div className="shot-details">
                      <div className="shot-head">
                        <b>{activeShotTelemetry.weapon.label}</b>
                        <span>→ {getShipShortLabel(activeShotTelemetry.target)}</span>
                        <span className="shot-dmg">
                          {activeShotTelemetry.breakdown.minDmg}–
                          {activeShotTelemetry.breakdown.maxDmg} DMG
                          <em> (CRIT {activeShotTelemetry.breakdown.critMinDmg}–{activeShotTelemetry.breakdown.critMaxDmg})</em>
                        </span>
                      </div>
                      <div className="shot-mods">
                        {activeShotTelemetry.breakdown.modifiers.map((m, i) => (
                          <span key={i} className={`mod-pill ${m.tone}`}>
                            {m.delta >= 0 ? `+${m.delta}` : m.delta} {m.label}
                          </span>
                        ))}
                        {activeShotTelemetry.breakdown.wardReduction > 0 && (
                          <span className="mod-pill neg">
                            −{activeShotTelemetry.breakdown.wardReduction} Ward Damage
                          </span>
                        )}
                        <span className="mod-pill neutral">
                          d20{activeShotTelemetry.breakdown.totalMod >= 0 ? '+' : ''}
                          {activeShotTelemetry.breakdown.totalMod} vs AC{' '}
                          {activeShotTelemetry.breakdown.targetAC}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  hoverStatusText && <div className="hex-hover-bar">{hoverStatusText}</div>
                )}
              </div>

              {/* BOTTOM-CENTER AAA VIDEO-GAME COMMAND DECK */}
              <section className="hud-command-deck">
                {s.phase === 'battle_concordance_activation' ? (
                  <div className="deck-enemy-turn">
                    <div>
                      <span className="eyebrow enemy-text">CONCORDANCE ACTIVATION</span>
                      <h3>{resolvingEnemy ? 'Concordance Armada Moving…' : 'Enemy Armada Acting'}</h3>
                      <p>
                        {enemyTicker ||
                          (s.settings.showIntent || s.revealRounds > 0
                            ? recommend(s)?.reason ?? 'Concordance forces hold formation.'
                            : 'Enemy naval signals are encrypted behind the fog of war.')}
                      </p>
                    </div>
                    <div className="deck-enemy-actions">
                      <button
                        className="btn-brass"
                        disabled={resolvingEnemy || s.paused}
                        onClick={() => void resolveEnemyActivation(true)}
                      >
                        {resolvingEnemy ? 'Resolving Turn…' : 'Resolve Enemy Activation'}
                      </button>
                      <button
                        className="btn-obsidian"
                        disabled={resolvingEnemy || s.paused}
                        onClick={() => void resolveEnemyActivation(false)}
                      >
                        Step One Order
                      </button>
                    </div>
                  </div>
                ) : !selectedUnit ? (
                  <div className="deck-empty">
                    Select any vessel on the 3D ocean or Fleet Ribbon to inspect and issue orders.
                  </div>
                ) : (
                  <div className="deck-grid">
                    {/* Left Ship Identity & Gauges */}
                    <div className="deck-unit-card">
                      <div className="deck-unit-top">
                        <span className={`faction-badge ${selectedUnit.faction}`}>
                          {selectedUnit.faction.toUpperCase()} · {getShipRoleTag(selectedUnit)}
                        </span>
                        <div className="ap-pips" title="Action Points">
                          {[0, 1].map((idx) => (
                            <span
                              key={idx}
                              className={`ap-pip ${selectedUnit.ap > idx ? 'lit' : ''}`}
                            />
                          ))}
                          <small>{selectedUnit.ap} AP</small>
                        </div>
                      </div>
                      <h2>{getShipShortLabel(selectedUnit)}</h2>
                      <div className="deck-meters">
                        <Meter value={selectedUnit.hull} max={selectedUnit.maxHull} kind="hull" />
                        {selectedUnit.maxShields > 0 && (
                          <Meter
                            value={selectedUnit.shields}
                            max={selectedUnit.maxShields}
                            kind="shields"
                          />
                        )}
                      </div>
                      <div className="deck-mini-stats">
                        <span>SPD {selectedUnit.speed}</span>
                        <span>AC {selectedUnit.defense}</span>
                        <span>MRL {selectedUnit.morale}</span>
                        <span>HDG {FACING_NAMES[selectedUnit.facing]}</span>
                      </div>
                      {selectedUnit.statusEffects.length > 0 && (
                        <div className="deck-statuses">
                          {selectedUnit.statusEffects.map((st) => (
                            <span key={st.kind}>
                              {st.kind} ({st.rounds}r)
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Center Contextual Orders */}
                    <div className="deck-orders-center">
                      {s.phase === 'deployment' ? (
                        <div className="deck-deploy-controls">
                          <p className="deck-hint">
                            Click any glowing violet hex on the western sea to position{' '}
                            <strong>{getShipShortLabel(selectedUnit)}</strong>, or pivot its bow.
                          </p>
                          <div className="deck-action-row">
                            <button
                              className="btn-obsidian sm"
                              disabled={selectedUnit.faction !== 'kryn'}
                              onClick={() =>
                                dispatch({
                                  type: 'DEPLOY',
                                  formationId: selectedUnit.id,
                                  to: selectedUnit.position,
                                  facing: (selectedUnit.facing + 5) % 6,
                                })
                              }
                            >
                              ⟲ Turn Port
                            </button>
                            <button
                              className="btn-obsidian sm"
                              disabled={selectedUnit.faction !== 'kryn'}
                              onClick={() =>
                                dispatch({
                                  type: 'DEPLOY',
                                  formationId: selectedUnit.id,
                                  to: selectedUnit.position,
                                  facing: (selectedUnit.facing + 1) % 6,
                                })
                              }
                            >
                              ⟳ Turn Starboard
                            </button>
                            <button
                              className="btn-obsidian sm"
                              onClick={() => dispatch({ type: 'AUTO_DEPLOY' })}
                            >
                              Auto-Deploy
                            </button>
                            <button
                              className="btn-obsidian sm"
                              onClick={() => dispatch({ type: 'RESET_COUNCIL' })}
                            >
                              Revisit Council
                            </button>
                            <button
                              className="btn-brass"
                              onClick={() => dispatch({ type: 'START_BATTLE' })}
                            >
                              Begin the Assault ▶
                            </button>
                          </div>
                        </div>
                      ) : !isActiveKryn ? (
                        <div className="deck-activate-box">
                          {selectedUnit.faction === 'kryn' &&
                          s.phase === 'battle_kryn_activation' &&
                          !s.activeFormationId &&
                          selectedUnit.hull > 0 &&
                          !selectedUnit.activatedThisRound ? (
                            <>
                              <p className="deck-hint">
                                Vessel standing by. Activate to grant <strong>2 AP</strong> for
                                maneuvering, broadsides, and arcane support.
                              </p>
                              <div className="deck-action-row">
                                <button
                                  className="btn-brass"
                                  disabled={s.paused}
                                  onClick={() =>
                                    dispatch({ type: 'ACTIVATE', formationId: selectedUnit.id })
                                  }
                                >
                                  ✦ Activate Formation (2 AP) <kbd>Space</kbd>
                                </button>
                                {readyKrynShips.length > 1 && (
                                  <button
                                    className="btn-obsidian sm"
                                    onClick={cycleReadyKryn}
                                  >
                                    Next Ready Ship <kbd>Tab</kbd>
                                  </button>
                                )}
                                <button
                                  className="btn-obsidian sm"
                                  onClick={() =>
                                    setNotice(
                                      recommend(s)?.reason ?? 'No recommendation available.'
                                    )
                                  }
                                >
                                  Tactical Hint
                                </button>
                              </div>
                            </>
                          ) : selectedUnit.faction === 'concordance' && selectedUnit.hull > 0 ? (
                            <div className="enemy-inspect-box">
                              <div className="enemy-inspect-top">
                                <p className="deck-hint">
                                  <strong>Enemy Intel:</strong> Crimson threat arcs projected on
                                  map. Hover any weapon to inspect its firing envelope.
                                </p>
                                {s.phase === 'battle_kryn_activation' &&
                                  !s.activeFormationId &&
                                  readyKrynShips.length > 0 && (
                                    <button className="btn-brass sm" onClick={cycleReadyKryn}>
                                      Jump to Ready Kryn Ship <kbd>Tab</kbd>
                                    </button>
                                  )}
                              </div>
                              <div className="enemy-weapon-chips">
                                {selectedUnit.weapons.map((w) => (
                                  <span
                                    key={w.id}
                                    className="intel-chip"
                                    onMouseEnter={() => setHoveredWeaponId(w.id)}
                                    onMouseLeave={() => setHoveredWeaponId(null)}
                                  >
                                    {w.label} · R{w.minRange}–{w.maxRange} · {w.dice}d{w.sides}+
                                    {w.bonus}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <div className="deck-action-row">
                              <p className="deck-hint" style={{ margin: 0 }}>
                                {selectedUnit.hull <= 0
                                  ? 'This vessel has been reduced to a burning wreck.'
                                  : s.activeFormationId
                                    ? 'Finish or end the currently active formation’s activation first.'
                                    : 'This formation has already acted this round.'}
                              </p>
                              {s.phase === 'battle_kryn_activation' &&
                                !s.activeFormationId &&
                                readyKrynShips.length > 0 && (
                                  <button className="btn-brass sm" onClick={cycleReadyKryn}>
                                    Next Ready Ship <kbd>Tab</kbd>
                                  </button>
                                )}
                            </div>
                          )}
                        </div>
                      ) : (
                        /* ACTIVE KRYN SHIP COMMAND CONTROLS */
                        <div className="deck-active-groups">
                          {/* Inline Quick-Target Strip when Aiming a Weapon or Targeted Ability */}
                          {interactionMode === 'weapon' && activeWeapon && (
                            <div className="aim-banner">
                              <div className="aim-text-row">
                                <span>
                                  AIMING <b>{activeWeapon.label.toUpperCase()}</b> (Range{' '}
                                  {activeWeapon.minRange}–{activeWeapon.maxRange})
                                </span>
                                {validWeaponTargets.size === 0 ? (
                                  <em className="no-targets">
                                    No detected targets in firing arc — maneuver or pivot [Q/E].
                                  </em>
                                ) : (
                                  <div className="aim-chips">
                                    {[...validWeaponTargets].map((tid) => {
                                      const tgt = s.formations.find((u) => u.id === tid)!;
                                      const bd = getShotBreakdown(s, selectedUnit, tgt, activeWeapon);
                                      return (
                                        <button
                                          key={tid}
                                          className="aim-chip"
                                          onMouseEnter={() => setHoveredTargetId(tid)}
                                          onMouseLeave={() => setHoveredTargetId(null)}
                                          onClick={() => {
                                            dispatch({
                                              type: 'FIRE',
                                              formationId: selectedUnit.id,
                                              weaponId: activeWeapon.id,
                                              targetId: tid,
                                            });
                                            setInteractionMode('move');
                                            setActiveWeaponId(null);
                                            setHoveredWeaponId(null);
                                            setHoveredTargetId(null);
                                          }}
                                        >
                                          Fire → {getShipShortLabel(tgt)} ({bd.hitChancePct}%)
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                              <button
                                className="aim-cancel-btn"
                                onClick={() => {
                                  soundEngine.playClick();
                                  setInteractionMode('move');
                                  setActiveWeaponId(null);
                                  setHoveredWeaponId(null);
                                  setHoveredTargetId(null);
                                }}
                              >
                                Cancel [Esc]
                              </button>
                            </div>
                          )}

                          {interactionMode === 'ability' && activeAbilityId && (
                            <div className="aim-banner arcane">
                              <div className="aim-text-row">
                                <span>
                                  CASTING{' '}
                                  <b>{ABILITY_META[activeAbilityId]?.label.toUpperCase()}</b>:{' '}
                                  {activeAbilityId === 'emergency_translation'
                                    ? 'Click any glowing violet sea hex within 3 hexes.'
                                    : 'Click a highlighted vessel in 3D or choose:'}
                                </span>
                                {activeAbilityId !== 'emergency_translation' && (
                                  <div className="aim-chips">
                                    {validAbilityTargets.size === 0 ? (
                                      <em className="no-targets">No legal targets in range.</em>
                                    ) : (
                                      [...validAbilityTargets].map((tid) => {
                                        const tgt = s.formations.find((u) => u.id === tid)!;
                                        return (
                                          <button
                                            key={tid}
                                            className="aim-chip arcane"
                                            onClick={() => {
                                              dispatch({
                                                type: 'USE_ABILITY',
                                                formationId: selectedUnit.id,
                                                abilityId: activeAbilityId,
                                                target: tid,
                                              });
                                              setInteractionMode('move');
                                              setActiveAbilityId(null);
                                            }}
                                          >
                                            Cast → {getShipShortLabel(tgt)}
                                          </button>
                                        );
                                      })
                                    )}
                                  </div>
                                )}
                              </div>
                              <button
                                className="aim-cancel-btn"
                                onClick={() => {
                                  soundEngine.playClick();
                                  setInteractionMode('move');
                                  setActiveAbilityId(null);
                                }}
                              >
                                Cancel [Esc]
                              </button>
                            </div>
                          )}

                          <div className="deck-btn-groups">
                            {/* Navigation */}
                            <div className="btn-cluster">
                              <span className="cluster-label">HELM (1 AP)</span>
                              <div className="cluster-row">
                                <button
                                  className={`action-btn ${interactionMode === 'move' ? 'armed' : ''}`}
                                  disabled={selectedUnit.ap < 1}
                                  title="Click any teal reachable hex on the ocean to sail"
                                  onClick={() => {
                                    soundEngine.playClick();
                                    setInteractionMode('move');
                                    setActiveWeaponId(null);
                                    setHoveredWeaponId(null);
                                    setActiveAbilityId(null);
                                  }}
                                >
                                  Sail
                                  <small>SPD {selectedUnit.speed}</small>
                                </button>
                                <button
                                  className="action-btn"
                                  disabled={selectedUnit.ap < 1 || selectedUnit.static}
                                  title="Turn 60° counter-clockwise (Q)"
                                  onClick={() =>
                                    dispatch({
                                      type: 'TURN',
                                      formationId: selectedUnit.id,
                                      direction: -1,
                                    })
                                  }
                                >
                                  ⟲ Port
                                  <small>[Q]</small>
                                </button>
                                <button
                                  className="action-btn"
                                  disabled={selectedUnit.ap < 1 || selectedUnit.static}
                                  title="Turn 60° clockwise (E)"
                                  onClick={() =>
                                    dispatch({
                                      type: 'TURN',
                                      formationId: selectedUnit.id,
                                      direction: 1,
                                    })
                                  }
                                >
                                  ⟳ Stbd
                                  <small>[E]</small>
                                </button>
                              </div>
                            </div>

                            {/* Gunnery with Pre-Click Target Intelligence & Live Hover Arc */}
                            <div className="btn-cluster">
                              <span className="cluster-label">GUNNERY (1 AP)</span>
                              <div className="cluster-row">
                                {selectedUnit.weapons.map((w, idx) => {
                                  const spent = selectedUnit.fired.includes(w.id);
                                  const armed =
                                    interactionMode === 'weapon' && activeWeaponId === w.id;
                                  const tgtCount = (validTargetsByWeapon[w.id] ?? []).length;
                                  return (
                                    <button
                                      key={w.id}
                                      className={`action-btn gun ${armed ? 'armed' : ''} ${!spent && tgtCount > 0 ? 'has-targets' : !spent && tgtCount === 0 ? 'no-live-targets' : ''}`}
                                      disabled={selectedUnit.ap < 1 || spent}
                                      title={`${w.label} · Range ${w.minRange}–${w.maxRange} · ${w.dice}d${w.sides}+${w.bonus} [${idx + 1}]`}
                                      onMouseEnter={() => {
                                        if (!spent) setHoveredWeaponId(w.id);
                                      }}
                                      onMouseLeave={() => setHoveredWeaponId(null)}
                                      onClick={() => {
                                        soundEngine.playClick();
                                        if (armed) {
                                          setInteractionMode('move');
                                          setActiveWeaponId(null);
                                        } else {
                                          setInteractionMode('weapon');
                                          setActiveWeaponId(w.id);
                                          setActiveAbilityId(null);
                                        }
                                      }}
                                    >
                                      <span>
                                        {w.id === 'bow'
                                          ? 'Bow'
                                          : w.id === 'port'
                                            ? 'Port'
                                            : w.id === 'starboard'
                                              ? 'Stbd'
                                              : 'Lance'}
                                      </span>
                                      <small className={!spent && tgtCount > 0 ? 'tgt-live' : ''}>
                                        {spent
                                          ? 'SPENT'
                                          : tgtCount > 0
                                            ? `${tgtCount} ◎`
                                            : `R${w.maxRange}`}
                                      </small>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Arcane & Support */}
                            <div className="btn-cluster">
                              <span className="cluster-label">ARCANE &amp; CREW (1 AP)</span>
                              <div className="cluster-row">
                                {Object.entries(selectedUnit.abilityCharges)
                                  .filter(([, charges]) => charges > 0)
                                  .map(([id, charges]) => {
                                    const meta = ABILITY_META[id];
                                    const cd = selectedUnit.cooldowns[id] ?? 0;
                                    const armed =
                                      interactionMode === 'ability' && activeAbilityId === id;
                                    return (
                                      <button
                                        key={id}
                                        className={`action-btn arcane ${armed ? 'armed' : ''}`}
                                        disabled={selectedUnit.ap < 1 || cd > 0}
                                        title={meta?.help}
                                        onClick={() => {
                                          soundEngine.playClick();
                                          if (meta?.targeted === 'none') {
                                            dispatch({
                                              type: 'USE_ABILITY',
                                              formationId: selectedUnit.id,
                                              abilityId: id,
                                              target: selectedUnit.id,
                                            });
                                          } else if (armed) {
                                            setInteractionMode('move');
                                            setActiveAbilityId(null);
                                          } else {
                                            setInteractionMode('ability');
                                            setActiveAbilityId(id);
                                            setActiveWeaponId(null);
                                          }
                                        }}
                                      >
                                        {meta?.short ?? pretty(id)}
                                        <small>
                                          {cd > 0
                                            ? `CD ${cd}`
                                            : id === 'brace'
                                              ? '∞'
                                              : `×${charges}`}
                                        </small>
                                      </button>
                                    );
                                  })}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Right End Activation Button */}
                    {isActiveKryn && (
                      <div className="deck-end-col">
                        <button
                          className={`btn-end-turn ${selectedUnit.ap === 0 ? 'ready' : ''}`}
                          onClick={() => {
                            setInteractionMode('select');
                            setActiveWeaponId(null);
                            setHoveredWeaponId(null);
                            setActiveAbilityId(null);
                            dispatch({ type: 'END_ACTIVATION' });
                          }}
                        >
                          <span>End Turn</span>
                          <small>
                            {selectedUnit.ap > 0
                              ? `${selectedUnit.ap} AP unspent`
                              : 'Pass [Space]'}
                          </small>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </>
          )}

          {/* STREAMLINED CAMPAIGN SETUP CODEX MODAL */}
          {s.phase === 'campaign_setup' && (
            <div className="overlay">
              <section className="dialog setup">
                <p className="eyebrow">BEFORE THE FLEET SAILS · STEP 1 OF 2</p>
                <h1>The Wake of the Crucible</h1>
                <p className="dialog-lead">
                  Set the story outcomes your party played prior to Act VI. Each choice alters
                  starting defenses, intel, and enemy reinforcements.
                </p>

                <div className="setup-axes-grid">
                  {CAMPAIGN_FIELDS.map((field) => {
                    const currentVal = String(s.campaign[field.key]);
                    const activeOpt = field.values.find((v) => v.id === currentVal);
                    return (
                      <div className="axis-card" key={field.key}>
                        <div className="axis-head">
                          <strong>{field.label}</strong>
                          <small>{activeOpt?.effect}</small>
                        </div>
                        <div className="axis-pills">
                          {field.values.map((opt) => (
                            <button
                              type="button"
                              key={opt.id}
                              className={`axis-pill ${currentVal === opt.id ? 'chosen' : ''}`}
                              onClick={() => {
                                soundEngine.playClick();
                                dispatch({
                                  type: 'SET_CAMPAIGN',
                                  patch: { [field.key]: opt.id },
                                });
                              }}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {((s.campaign.crucibleStatus === 'liberated' &&
                  s.campaign.collectiveStatus !== 'saved') ||
                  (s.campaign.crucibleStatus === 'operational' &&
                    s.campaign.collectiveStatus === 'saved')) && (
                  <p className="warning">
                    These outcomes may conflict. They remain selectable; living-collective
                    bonuses apply only when the Crucible is liberated and minds are saved.
                  </p>
                )}

                <details className="setup-accordion">
                  <summary>
                    Tabletop Difficulty, Pacing &amp; DM Notes ({s.settings.difficulty} ·{' '}
                    {s.settings.maxRounds} rounds · {s.settings.operationBudget} ops)
                  </summary>
                  <div className="setup-accordion-body">
                    <div className="inline">
                      <label>
                        Difficulty
                        <select
                          value={s.settings.difficulty}
                          onChange={(e) =>
                            dispatch({
                              type: 'SET_SETTINGS',
                              patch: {
                                difficulty: e.target.value as 'story' | 'standard' | 'hard',
                              },
                            })
                          }
                        >
                          <option value="story">Story · enemy hull ×0.75</option>
                          <option value="standard">Standard · baseline</option>
                          <option value="hard">Hard · enemy hull ×1.2</option>
                        </select>
                      </label>
                      <label>
                        Operation budget
                        <input
                          type="number"
                          min="0"
                          max="99"
                          value={s.settings.operationBudget}
                          onChange={(e) =>
                            dispatch({
                              type: 'SET_SETTINGS',
                              patch: {
                                operationBudget: Math.max(
                                  0,
                                  Math.min(99, Number(e.target.value))
                                ),
                              },
                            })
                          }
                        />
                      </label>
                      <label>
                        Round limit
                        <select
                          value={s.settings.maxRounds}
                          onChange={(e) =>
                            dispatch({
                              type: 'SET_SETTINGS',
                              patch: { maxRounds: Number(e.target.value) },
                            })
                          }
                        >
                          <option value={8}>8 · quick</option>
                          <option value={12}>12 · standard</option>
                          <option value={16}>16 · extended</option>
                        </select>
                      </label>
                    </div>
                    <label>
                      Narrative notes
                      <textarea
                        value={s.campaign.narrativeNotes}
                        onChange={(e) =>
                          dispatch({
                            type: 'SET_CAMPAIGN',
                            patch: { narrativeNotes: e.target.value },
                          })
                        }
                      />
                    </label>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={!!s.settings.shiftingIslands}
                        onChange={(e) =>
                          dispatch({
                            type: 'SET_SETTINGS',
                            patch: { shiftingIslands: e.target.checked },
                          })
                        }
                      />
                      Shifting Islands Hazard (volcanic islands drift 1 hex each round end)
                    </label>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={s.campaign.allowContradictoryStates}
                        onChange={(e) =>
                          dispatch({
                            type: 'SET_CAMPAIGN',
                            patch: { allowContradictoryStates: e.target.checked },
                          })
                        }
                      />
                      DM acknowledges unusual or contradictory outcomes
                    </label>
                    <p className="subtle" style={{ marginTop: 6, marginBottom: 0 }}>
                      {PROVENANCE}
                    </p>
                  </div>
                </details>

                <button
                  className="btn-brass full"
                  onClick={() => {
                    soundEngine.playClick();
                    dispatch({ type: 'ADVANCE_PHASE' });
                  }}
                >
                  Convene the War Council ▶
                </button>
              </section>
            </div>
          )}

          {/* WAR COUNCIL MODAL */}
          {s.phase === 'war_council' && (
            <div className="overlay">
              <section className="dialog council">
                <p className="eyebrow">THE ADMIRALTY AWAITS YOUR COUNSEL · STEP 2 OF 2</p>
                <h1>
                  Three preparations.
                  <br />
                  <em>One chance at the breach.</em>
                </h1>
                <p className="dialog-lead">
                  Commit the party’s strategic influence before deployment. Chosen preparations
                  stay pinned to your tactical HUD throughout the battle.
                </p>
                <div className="preparations">
                  {Object.entries(PREPARATIONS).map(([id, p]) => {
                    const pid = id as Preparation;
                    const checked = s.preparations.includes(pid);
                    return (
                      <button
                        className={`preparation ${checked ? 'chosen' : ''}`}
                        key={id}
                        aria-pressed={checked}
                        disabled={!checked && s.preparations.length === 3}
                        onClick={() => {
                          soundEngine.playClick();
                          dispatch({
                            type: 'SELECT_PREPARATIONS',
                            selections: checked
                              ? s.preparations.filter((x) => x !== id)
                              : [...s.preparations, pid],
                          });
                        }}
                      >
                        <span className="prep-icon">{PREP_ICONS[pid]}</span>
                        <span>
                          <h3>{p.label}</h3>
                          <p>
                            {p.effect}
                            {pid === 'arcane_sabotage'
                              ? ' Immediately satisfies the "Neutralize a coastal battery" objective.'
                              : ''}
                          </p>
                        </span>
                        <b>{checked ? '✓' : '+'}</b>
                      </button>
                    );
                  })}
                </div>
                <div className="dialog-footer">
                  <span className="council-count">
                    <strong>{s.preparations.length}</strong> / 3 committed
                  </span>
                  <button
                    className="btn-brass"
                    disabled={s.preparations.length !== 3}
                    onClick={() => {
                      soundEngine.playShipBell();
                      dispatch({ type: 'CONFIRM_WAR_COUNCIL' });
                    }}
                  >
                    Lock Preparations &amp; Deploy ▶
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* FOUNDRY ENCOUNTER PAUSE MODAL */}
          {s.phase === 'encounter_paused' && s.pendingEncounter && (
            <div className="overlay">
              <section className="dialog encounter">
                <p className="eyebrow">FOUNDRY OPERATION · NAVAL TIME FROZEN</p>
                <h1>{s.pendingEncounter.title}</h1>
                <p>{s.pendingEncounter.encounterObjective}</p>
                <div className="inline">
                  <button
                    className="btn-obsidian sm"
                    onClick={() => void copyText(briefMarkdown(s.pendingEncounter!))}
                  >
                    Copy Brief
                  </button>
                  <button
                    className="btn-obsidian sm"
                    onClick={() =>
                      downloadFile(
                        `${s.pendingEncounter!.operationId}.json`,
                        JSON.stringify(s.pendingEncounter, null, 2)
                      )
                    }
                  >
                    Export Foundry JSON
                  </button>
                  <button
                    className="btn-obsidian sm"
                    onClick={() =>
                      downloadFile(
                        `${s.pendingEncounter!.operationId}.md`,
                        briefMarkdown(s.pendingEncounter!),
                        'text/markdown'
                      )
                    }
                  >
                    Download Markdown
                  </button>
                </div>
                <pre className="brief">{briefMarkdown(s.pendingEncounter)}</pre>
                <label>
                  Tabletop outcome
                  <select
                    value={resolution}
                    onChange={(e) => setResolution(e.target.value as OperationOutcome)}
                  >
                    {s.pendingEncounter.allowedOutcomes.map((o) => (
                      <option key={o} value={o}>
                        {pretty(o)}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="effect-preview">
                  <strong>Exact strategic effect</strong>
                  <p>{effectPreview(s.pendingEncounter, resolution)}</p>
                </div>
                <label>
                  DM notes
                  <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
                </label>
                <button
                  className="btn-brass full"
                  onClick={() =>
                    askConfirm({
                      title: 'Confirm Operation Outcome?',
                      body: `Apply "${pretty(resolution)}" once and resume the naval battle?`,
                      confirmLabel: 'Apply & Resume',
                      onConfirm: () => {
                        dispatch({
                          type: 'RESOLVE_OPERATION',
                          resolutionId: s.pendingEncounter!.operationId,
                          outcome: resolution,
                          notes,
                        });
                        setNotes('');
                      },
                    })
                  }
                >
                  Confirm Result &amp; Resume Battle
                </button>
              </section>
            </div>
          )}

          {/* HEROIC BATTLE OUTCOME REPORT CARD */}
          {s.phase === 'outcome' && (
            <div className="overlay">
              <section className="dialog outcome">
                <div
                  className={`outcome-crest ${
                    s.outcome === 'decisive_victory' || s.outcome === 'partial_victory'
                      ? 'victory'
                      : 'defeat'
                  }`}
                >
                  <p className="eyebrow">THE MERIDIAN APPROACH · CAMPAIGN REPORT</p>
                  <h1>{pretty(s.outcome ?? 'outcome').toUpperCase()}</h1>
                  <p className="outcome-sub">
                    Concluded on Round {s.round} of {s.settings.maxRounds} ·{' '}
                    {living(s, 'kryn').length}/{s.initialKryn} Kryn Vessels Surviving ·{' '}
                    {s.operations.length} Special Operations Resolved
                  </p>
                </div>

                <div className="outcome-grid">
                  <div className="outcome-panel">
                    <h3>Objectives</h3>
                    {s.objectives.map((o) => (
                      <div key={o.id} className={`obj-row ${o.complete ? 'done' : ''}`}>
                        <span className="obj-icon">{o.complete ? '✦' : '✕'}</span>
                        <span className="obj-label">{o.label}</span>
                        <b>{o.complete ? 'ACHIEVED' : `${o.progress}/${o.required}`}</b>
                      </div>
                    ))}
                  </div>
                  <div className="outcome-panel">
                    <h3>Kryn Armada Status</h3>
                    {s.formations
                      .filter((f) => f.faction === 'kryn')
                      .map((f) => (
                        <div key={f.id} className="outcome-ship-row">
                          <span>{getShipShortLabel(f)}</span>
                          <b className={f.hull > 0 ? 'alive' : 'lost'}>
                            {f.hull > 0 ? `${f.hull}/${f.maxHull} HULL` : 'LOST AT SEA'}
                          </b>
                        </div>
                      ))}
                  </div>
                </div>

                <details className="outcome-raw">
                  <summary>Full Campaign Summary Text (for Foundry / Session Notes)</summary>
                  <pre>{summary(s)}</pre>
                </details>

                <div className="inline">
                  <button
                    className="btn-brass"
                    onClick={() =>
                      downloadFile(
                        `${s.gameId}-outcome.json`,
                        JSON.stringify(outcomeReport(s), null, 2)
                      )
                    }
                  >
                    Export Campaign Outcome JSON
                  </button>
                  <button
                    className="btn-obsidian"
                    onClick={() => void copyText(summary(s))}
                  >
                    Copy DM Summary
                  </button>
                  <button
                    className="btn-obsidian"
                    onClick={() => downloadFile(`${s.gameId}-save.json`, serialize(s))}
                  >
                    Export Final Save
                  </button>
                </div>
                <div className="inline" style={{ marginTop: 10 }}>
                  <button className="btn-obsidian" onClick={() => setModal('dm')}>
                    Review / Adjudicate in DM Console
                  </button>
                  <button className="btn-obsidian" onClick={() => setState(null)}>
                    Return to Title
                  </button>
                </div>
              </section>
            </div>
          )}
        </div>
      )}

      {/* UTILITY MODALS (Rules / Custom Op / DM Console) */}
      {modal && (
        <div className="overlay top-overlay">
          <section className="dialog">
            <button
              className="close"
              onClick={() => setModal(null)}
              aria-label="Close dialog"
            >
              ×
            </button>
            {modal === 'help' && (
              <>
                <p className="eyebrow">DM QUICK START &amp; COMMAND GUIDE</p>
                <h1>Command the Shattered Teeth</h1>
                {quickHelp}
                <h3>Combat &amp; Rules Reference</h3>
                <p>
                  Move, turn, fire, or use an ability each cost 1 AP. Rough sea costs 2
                  movement; reversing adds +1 per step. Volcanic islands, reefs, and coastal
                  batteries block movement; heavy line squadrons cannot pass through narrow
                  channels.
                </p>
                <p>
                  Attacks roll <code>d20 + accuracy + modifiers</code> against target AC.
                  Natural 1 always misses; natural 20 doubles damage. Shields absorb damage
                  first. Arcane storms deal 6 damage at round end.
                </p>
              </>
            )}

            {modal === 'custom' && s && (
              <>
                <p className="eyebrow">CUSTOM FOUNDRY ENCOUNTER</p>
                <h1>A Plan of Your Own</h1>
                <p>
                  Map the players’ daring scheme to 1–2 bounded strategic effects. Success
                  applies 3 units; partial applies 1; failure deals 10 Kryn hull damage.
                </p>
                <label>
                  Operation title
                  <input
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                  />
                </label>
                <label>
                  Objective &amp; fiction
                  <textarea
                    value={customDescription}
                    onChange={(e) => setCustomDescription(e.target.value)}
                  />
                </label>
                {EFFECTS.map((t) => (
                  <label className="check" key={t}>
                    <input
                      type="checkbox"
                      checked={tokens.includes(t)}
                      disabled={!tokens.includes(t) && tokens.length === 2}
                      onChange={() =>
                        setTokens(
                          tokens.includes(t)
                            ? tokens.filter((x) => x !== t)
                            : [...tokens, t]
                        )
                      }
                    />
                    {pretty(t)}
                  </label>
                ))}
                <button
                  className="btn-brass full"
                  onClick={() =>
                    askConfirm({
                      title: 'Launch Custom Operation?',
                      body: 'Spend one operation opportunity and freeze naval time for this custom Foundry encounter?',
                      confirmLabel: 'Launch Operation',
                      onConfirm: () => {
                        if (
                          dispatch({
                            type: 'LAUNCH_OPERATION',
                            operationId: 'custom',
                            custom: {
                              title: customTitle,
                              description: customDescription,
                              tokens,
                            },
                          })
                        ) {
                          setModal(null);
                          setOpsOpen(false);
                        }
                      },
                    })
                  }
                >
                  Launch Custom Operation
                </button>
              </>
            )}

            {modal === 'dm' && s && (
              <>
                <p className="eyebrow">AUDITED TABLETOP ADJUDICATION</p>
                <h1>DM Console</h1>
                <p>
                  Every rules override is permanently audited in the battle chronicle and
                  campaign outcome export.
                </p>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={!s.settings.fog}
                    onChange={(e) =>
                      dispatch({
                        type: 'SET_SETTINGS',
                        patch: { fog: !e.target.checked },
                      })
                    }
                  />
                  Reveal fog of war
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={s.settings.showIntent}
                    onChange={(e) =>
                      dispatch({
                        type: 'SET_SETTINGS',
                        patch: { showIntent: e.target.checked },
                      })
                    }
                  />
                  Reveal enemy AI intent
                </label>

                <div className="dm-hazard-box">
                  <h3>Shattered Teeth Hazard: Shifting Islands</h3>
                  <p className="subtle" style={{ marginBottom: 8 }}>
                    Volcanic atolls drift 1 hex across the straits deterministically; any ship
                    caught in a shifting coastline is surged into adjacent open water (−6 scrape).
                  </p>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={!!s.settings.shiftingIslands}
                      onChange={(e) =>
                        dispatch({
                          type: 'SET_SETTINGS',
                          patch: { shiftingIslands: e.target.checked },
                        })
                      }
                    />
                    Auto-shift volcanic islands at each round end
                  </label>
                  <button
                    className="btn-brass sm"
                    style={{ marginTop: 8 }}
                    disabled={(!s.phase.startsWith('battle_') && s.phase !== 'deployment') || s.paused}
                    onClick={() => {
                      if (
                        dispatch({
                          type: 'SHIFT_ISLANDS',
                          reason: reason.trim() || undefined,
                        })
                      ) {
                        setModal(null);
                      }
                    }}
                  >
                    ▲ Trigger Volcanic Island Shift Now
                  </button>
                </div>
                <label>
                  Mandatory override reason
                  <input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="PCs sabotaged the flagship in Foundry"
                  />
                </label>
                <label>
                  Target formation
                  <select
                    value={selectedId ?? ''}
                    onChange={(e) => setSelectedId(e.target.value)}
                  >
                    {s.formations.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="inline">
                  <label>
                    Hull
                    <input
                      type="number"
                      value={dmHull}
                      placeholder={String(selectedUnit?.hull ?? '')}
                      onChange={(e) => setDmHull(e.target.value)}
                    />
                  </label>
                  <label>
                    Shields
                    <input
                      type="number"
                      value={dmShields}
                      placeholder={String(selectedUnit?.shields ?? '')}
                      onChange={(e) => setDmShields(e.target.value)}
                    />
                  </label>
                  <label>
                    Morale
                    <input
                      type="number"
                      value={dmMorale}
                      placeholder={String(selectedUnit?.morale ?? '')}
                      onChange={(e) => setDmMorale(e.target.value)}
                    />
                  </label>
                </div>
                <div className="inline">
                  <label>
                    Hex q
                    <input
                      type="number"
                      value={dmQ}
                      onChange={(e) => setDmQ(e.target.value)}
                    />
                  </label>
                  <label>
                    Hex r
                    <input
                      type="number"
                      value={dmR}
                      onChange={(e) => setDmR(e.target.value)}
                    />
                  </label>
                </div>
                <button
                  className="btn-brass full"
                  disabled={!reason.trim()}
                  onClick={() =>
                    dispatch({
                      type: 'DM_OVERRIDE',
                      change: {
                        reason,
                        formationId: selectedId ?? undefined,
                        ...(dmHull !== '' ? { hull: Number(dmHull) } : {}),
                        ...(dmShields !== '' ? { shields: Number(dmShields) } : {}),
                        ...(dmMorale !== '' ? { morale: Number(dmMorale) } : {}),
                        ...(dmQ !== '' && dmR !== ''
                          ? { position: { q: Number(dmQ), r: Number(dmR) } }
                          : {}),
                      },
                    })
                  }
                >
                  Apply Formation Override
                </button>
                <div className="inline" style={{ marginTop: 10 }}>
                  <select
                    aria-label="Status effect"
                    value={dmStatus}
                    onChange={(e) => setDmStatus(e.target.value as StatusKind)}
                  >
                    {[
                      'burning',
                      'slowed',
                      'warded',
                      'interdicted',
                      'exposed',
                      'disabled',
                      'veiled',
                    ].map((st) => (
                      <option key={st}>{st}</option>
                    ))}
                  </select>
                  <button
                    className="btn-obsidian sm"
                    disabled={!reason.trim()}
                    onClick={() =>
                      dispatch({
                        type: 'DM_OVERRIDE',
                        change: {
                          reason,
                          formationId: selectedId ?? undefined,
                          status: { kind: dmStatus, rounds: 2 },
                        },
                      })
                    }
                  >
                    Add 2r
                  </button>
                  <button
                    className="btn-obsidian sm"
                    disabled={!reason.trim()}
                    onClick={() =>
                      dispatch({
                        type: 'DM_OVERRIDE',
                        change: {
                          reason,
                          formationId: selectedId ?? undefined,
                          removeStatus: dmStatus,
                        },
                      })
                    }
                  >
                    Remove
                  </button>
                </div>

                <h3>Objectives &amp; Narrative State</h3>
                <div className="dm-btn-stack">
                  {s.objectives.map((o) => (
                    <button
                      key={o.id}
                      className="btn-obsidian sm"
                      disabled={!reason.trim() || o.complete}
                      onClick={() =>
                        dispatch({
                          type: 'DM_OVERRIDE',
                          change: { reason, objectiveId: o.id },
                        })
                      }
                    >
                      Complete: {o.label}
                    </button>
                  ))}
                </div>

                {CAMPAIGN_FIELDS.map((field) => (
                  <label key={field.key}>
                    {field.label}
                    <select
                      disabled={!reason.trim()}
                      value={String(s.campaign[field.key])}
                      onChange={(e) =>
                        dispatch({
                          type: 'DM_OVERRIDE',
                          change: {
                            reason,
                            campaign: { [field.key]: e.target.value },
                          },
                        })
                      }
                    >
                      {field.values.map((v) => (
                        <option value={v.id} key={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}

                <h3>Adjudicate Battle Result</h3>
                <div className="inline">
                  {(
                    [
                      'decisive_victory',
                      'partial_victory',
                      'withdrawal',
                      'defeat',
                    ] as BattleOutcome[]
                  ).map((o) => (
                    <button
                      key={o}
                      className="btn-obsidian sm"
                      disabled={!reason.trim()}
                      onClick={() =>
                        askConfirm({
                          title: `Record ${pretty(o)}?`,
                          body: 'Conclude the battle immediately with this DM-adjudicated campaign outcome.',
                          confirmLabel: `Record ${pretty(o)}`,
                          onConfirm: () => {
                            dispatch({
                              type: 'DM_OVERRIDE',
                              change: { reason, outcome: o },
                            });
                            setModal(null);
                          },
                        })
                      }
                    >
                      {pretty(o)}
                    </button>
                  ))}
                </div>
                <div className="inline" style={{ marginTop: 10 }}>
                  <button
                    className="btn-obsidian sm"
                    disabled={!s.phase.startsWith('battle_')}
                    onClick={() =>
                      askConfirm({
                        title: 'Order Fleet Withdrawal?',
                        body: 'Conclude the battle with an orderly withdrawal of surviving Kryn ships.',
                        confirmLabel: 'Order Withdrawal',
                        tone: 'danger',
                        onConfirm: () => {
                          dispatch({ type: 'WITHDRAW' });
                          setModal(null);
                        },
                      })
                    }
                  >
                    Order Withdrawal
                  </button>
                  <button
                    className="btn-obsidian sm"
                    onClick={() =>
                      askConfirm({
                        title: 'Restore Last Checkpoint?',
                        body: 'Revert to the exact state (including RNG) before the previous order.',
                        confirmLabel: 'Restore Checkpoint',
                        onConfirm: () => {
                          load(CHECKPOINT_KEY);
                          setModal(null);
                        },
                      })
                    }
                  >
                    Restore Checkpoint
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* STYLED IN-GAME BRASS CONFIRM MODAL (replaces all 10 native window.confirm() popups!) */}
      {confirmDialog && (
        <div className="overlay confirm-overlay">
          <section className="dialog confirm-dialog" role="alertdialog" aria-modal="true">
            <span className="eyebrow">ADMIRALTY CONFIRMATION</span>
            <h2>{confirmDialog.title}</h2>
            <p>{confirmDialog.body}</p>
            <div className="confirm-actions">
              <button
                className="btn-obsidian sm"
                onClick={() => setConfirmDialog(null)}
              >
                Cancel
              </button>
              <button
                className={confirmDialog.tone === 'danger' ? 'btn-danger sm' : 'btn-brass sm'}
                onClick={() => {
                  const fn = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  fn();
                }}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </section>
        </div>
      )}

      <input
        hidden
        ref={importRef}
        type="file"
        accept=".json,application/json"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          try {
            const next = parseSave(await file.text());
            persist(next, true);
            setSelectedId(next.activeFormationId ?? next.formations[0].id);
            setError('');
            setNotice('Imported and validated battle save.');
          } catch (err) {
            setError((err as Error).message);
          }
          e.target.value = '';
        }}
      />

      {(error || notice) && (
        <div
          className={`toast ${error ? 'error' : ''}`}
          role={error ? 'alert' : 'status'}
        >
          <span>{error || notice}</span>
          <button
            aria-label="Dismiss notification"
            onClick={() => {
              setError('');
              setNotice('');
            }}
          >
            ×
          </button>
        </div>
      )}
    </main>
  );
}
