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
  attackModifiers,
  distanceSafe,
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
} from '@/game/operations';
import { outcomeReport, parseSave, serialize, summary } from '@/game/persistence';
import {
  CameraMode,
  CombatEffectEvent,
  InteractionMode,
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
  values: string[];
  help: string;
}[] = [
  {
    key: 'crucibleStatus',
    label: 'Drowned Caldera / Crucible',
    values: ['operational', 'destroyed', 'liberated'],
    help: 'Operational: 3 perimeter charges. Destroyed: 0. Liberated: 1.',
  },
  {
    key: 'collectiveStatus',
    label: 'Aeorian Collective',
    values: ['captive', 'saved', 'lost'],
    help: 'Saved + liberated: 2 rounds recon & +1 disruption per Kryn ship. Captive unlocks Free the Echoes.',
  },
  {
    key: 'aerenyaStatus',
    label: 'Aerenya',
    values: ['unavailable', 'allied', 'with_khedrisil'],
    help: 'Allied: +1 ward charge per Kryn ship. With Khedrisil: −1 operation opportunity.',
  },
  {
    key: 'khedrisilPosture',
    label: 'Khedrisil’s Command Posture',
    values: ['prepared', 'disrupted', 'fixated_on_aerenya', 'severely_weakened'],
    help: 'Prepared: R4 reserves. Disrupted: R6 & −15 morale. Fixated: R7 & command disabled 2r. Weakened: no perimeter charges.',
  },
];

const pretty = (text: string) => text.replaceAll('_', ' ');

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

export default function Game() {
  const [s, setState] = useState<GameState | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Tactical selection & interaction states
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [interactionMode, setInteractionMode] = useState<InteractionMode>('move');
  const [activeWeaponId, setActiveWeaponId] = useState<string | null>(null);
  const [activeAbilityId, setActiveAbilityId] = useState<string | null>(null);
  const [hoveredHex, setHoveredHex] = useState<Hex | null>(null);

  // HUD & Camera UI states
  const [fleetOpen, setFleetOpen] = useState(true);
  const [opsOpen, setOpsOpen] = useState(false);
  const [chronicleOpen, setChronicleOpen] = useState(false);
  const [modal, setModal] = useState<'help' | 'dm' | 'custom' | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraMode>('cinematic');
  const [reduced, setReduced] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [focusSelected, setFocusSelected] = useState(false);
  const [cameraRevision, setCameraRevision] = useState(0);
  const [showPlates, setShowPlates] = useState(true);
  const [muted, setMuted] = useState(false);
  const [resolvingEnemy, setResolvingEnemy] = useState(false);

  // VFX & sailing path animation feeds
  const [vfxQueue, setVfxQueue] = useState<CombatEffectEvent[]>([]);
  const [shipPaths, setShipPaths] = useState<Record<string, { path: Hex[]; stamp: number }>>({});
  const vfxIdRef = useRef(1);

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

  const pushVfx = useCallback((evt: Omit<CombatEffectEvent, 'id' | 'createdAt'>) => {
    const id = vfxIdRef.current++;
    const full: CombatEffectEvent = { ...evt, id, createdAt: Date.now() };
    setVfxQueue((prev) => [...prev.slice(-8), full]);
    setTimeout(() => {
      setVfxQueue((prev) => prev.filter((item) => item.id !== id));
    }, 1850);
  }, []);

  const persist = useCallback(
    (next: GameState, checkpoint = false) => {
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
    },
    []
  );

  const emitEffectsForCommand = useCallback(
    (prev: GameState, next: GameState, c: Command, newEvents: GameState['eventLog']) => {
      soundEngine.unlock();

      if (c.type === 'ACTIVATE') {
        soundEngine.playShipBell();
        setSelectedId(c.formationId);
        setInteractionMode('move');
        setActiveWeaponId(null);
        setActiveAbilityId(null);
      } else if (c.type === 'MOVE') {
        soundEngine.playMove();
        setShipPaths((curr) => ({
          ...curr,
          [c.formationId]: { path: c.path, stamp: Date.now() },
        }));
      } else if (c.type === 'TURN') {
        soundEngine.playClick();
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

        let damageText = 'MISS';
        if (destroyed) damageText = `DESTROYED! (−${totalDmg})`;
        else if (crit) damageText = `CRIT! −${totalDmg}`;
        else if (hit) damageText = `−${totalDmg}${dmgShield > 0 && dmgHull === 0 ? ' SHD' : ''}`;

        soundEngine.playCannonBroadside(hit, crit || destroyed);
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

        const soundMap: Record<string, 'lance' | 'ward' | 'disrupt' | 'veil' | 'teleport' | 'repair'> = {
          aether_lance: 'lance',
          ward_screen: 'ward',
          brace: 'ward',
          disruption_pulse: 'disrupt',
          storm_veil: 'veil',
          emergency_translation: 'teleport',
          repair: 'repair',
        };
        soundEngine.playArcaneAbility(soundMap[c.abilityId] ?? 'ward');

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

      if (next.phase === 'outcome' && prev.phase !== 'outcome') {
        soundEngine.playVictoryHorn();
      }
    },
    [pushVfx]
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

  // Sync active formation selection automatically when an activation starts or ends
  useEffect(() => {
    if (s?.activeFormationId) {
      setSelectedId(s.activeFormationId);
    }
  }, [s?.activeFormationId]);

  function start(scenario: 'tutorial' | 'shattered') {
    if (
      s &&
      !window.confirm(
        'Start a new battle? Export your current save first if needed.'
      )
    ) {
      return;
    }
    soundEngine.unlock();
    soundEngine.playShipBell();
    const next = createGame(scenario, seed);
    setSelectedId(next.formations[0].id);
    setInteractionMode('move');
    setActiveWeaponId(null);
    setActiveAbilityId(null);
    setCameraRevision((v) => v + 1);
    persist(next, true);
    setError('');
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

  // Animated Concordance AI activation resolution
  const resolveEnemyActivation = useCallback(
    async (full: boolean) => {
      const initial = stateRef.current;
      if (!initial || initial.phase !== 'battle_concordance_activation' || resolvingEnemy) {
        return;
      }

      if (!full) {
        const rec = recommend(initial);
        if (rec) {
          dispatch(rec.command);
          setNotice(rec.reason);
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
          const ok = dispatch(rec.command);
          setNotice(rec.reason);
          steps++;
          if (!ok || rec.command.type === 'END_ACTIVATION') break;
          if (!reduced) {
            await new Promise((r) => setTimeout(r, Math.max(220, Math.round(520 / speed))));
          }
        }
      } finally {
        setResolvingEnemy(false);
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

  const reachablePaths = useMemo(
    () => (s && selectedUnit ? reachable(s, selectedUnit) : new Map<string, Hex[]>()),
    [s, selectedUnit]
  );

  const activeWeapon = useMemo(
    () => selectedUnit?.weapons.find((w) => w.id === activeWeaponId) ?? null,
    [selectedUnit, activeWeaponId]
  );

  const validWeaponTargets = useMemo(() => {
    const out = new Set<string>();
    if (!s || !selectedUnit || !activeWeapon || !isActiveKryn || selectedUnit.ap < 1) {
      return out;
    }
    for (const enemy of s.formations) {
      if (enemy.faction === selectedUnit.faction || enemy.hull <= 0) continue;
      if (!targetReason(s, selectedUnit, enemy, activeWeapon)) {
        out.add(enemy.id);
      }
    }
    return out;
  }, [s, selectedUnit, activeWeapon, isActiveKryn]);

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

  // 3D Direct Click Handlers
  const handleSelectShip = useCallback(
    (id: string) => {
      if (!s) return;
      soundEngine.unlock();
      // If currently aiming a weapon or ability and clicking a valid target ship -> execute immediately!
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
      // Keep move mode if selecting the active ship
      if (s.activeFormationId === id) {
        setInteractionMode('move');
      } else {
        setInteractionMode('select');
      }
      setActiveWeaponId(null);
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
    (h: Hex) => {
      if (!s) return;
      soundEngine.unlock();
      setHoveredHex(h);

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
    ]
  );

  // Keyboard shortcuts for crisp video-game feel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!s) return;

      if (e.key === 'Escape') {
        if (modal) setModal(null);
        else if (opsOpen) setOpsOpen(false);
        else {
          setInteractionMode('move');
          setActiveWeaponId(null);
          setActiveAbilityId(null);
        }
      } else if (e.key.toLowerCase() === 't') {
        setCameraMode((m) => (m === 'cinematic' ? 'tactical' : 'cinematic'));
        setCameraRevision((v) => v + 1);
      } else if (e.key.toLowerCase() === 'f' && selectedId) {
        setFocusSelected(true);
        setCameraRevision((v) => v + 1);
      } else if (e.key.toLowerCase() === 'q' && isActiveKryn && selectedUnit && selectedUnit.ap > 0) {
        dispatch({ type: 'TURN', formationId: selectedUnit.id, direction: -1 });
      } else if (e.key.toLowerCase() === 'e' && isActiveKryn && selectedUnit && selectedUnit.ap > 0) {
        dispatch({ type: 'TURN', formationId: selectedUnit.id, direction: 1 });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [s, modal, opsOpen, selectedId, isActiveKryn, selectedUnit, dispatch]);

  // Hover hex contextual info string
  const hoverStatusText = useMemo(() => {
    if (!s || !hoveredHex) return null;
    const t = terrainAt(s, hoveredHex);
    if (!t) return null;
    const occ = s.formations.find(
      (u) =>
        u.position.q === hoveredHex.q &&
        u.position.r === hoveredHex.r &&
        (visible(s, u) || u.hull <= 0)
    );
    const parts = [`HEX ${key(hoveredHex)}`, pretty(t).toUpperCase()];
    if (occ) {
      parts.push(
        occ.hull <= 0 ? `${occ.name} (WRECK)` : `${occ.name} · ${occ.hull}/${occ.maxHull} HULL`
      );
      if (
        isActiveKryn &&
        selectedUnit &&
        interactionMode === 'weapon' &&
        activeWeapon &&
        validWeaponTargets.has(occ.id)
      ) {
        const mod = activeWeapon.accuracy + attackModifiers(s, selectedUnit, occ);
        const pct = Math.max(5, Math.min(95, (21 - (occ.defense - mod)) * 5));
        parts.push(`CLICK TO FIRE (${pct}% · d20${mod >= 0 ? '+' : ''}${mod} vs AC ${occ.defense})`);
      }
    } else if (isActiveKryn && reachablePaths.has(key(hoveredHex))) {
      const steps = reachablePaths.get(key(hoveredHex))!.length;
      parts.push(`CLICK TO SAIL (${steps} ${steps === 1 ? 'HEX' : 'HEXES'} · 1 AP)`);
    } else if (
      interactionMode === 'ability' &&
      activeAbilityId === 'emergency_translation' &&
      validTranslationHexes.has(key(hoveredHex))
    ) {
      parts.push('CLICK TO TRANSLATE (1 AP)');
    }
    return parts.join('  ·  ');
  }, [
    s,
    hoveredHex,
    isActiveKryn,
    selectedUnit,
    interactionMode,
    activeWeapon,
    validWeaponTargets,
    reachablePaths,
    activeAbilityId,
    validTranslationHexes,
  ]);

  const corridorOpen =
    !!s &&
    (s.routeOpenRounds > 0 ||
      s.defenseCharges === 0 ||
      s.formations.filter((u) => u.static).every((u) => u.hull === 0));

  const quickHelp = (
    <>
      <p>
        One DM commands this battle table while up to six players deliberate tactics
        together. Every order runs on a deterministic, replay-verified rules engine.
      </p>
      <ol>
        <li>
          <strong>Move by clicking the sea:</strong> Activate a Kryn ship (2 AP), hover any
          glowing teal hex to preview its sailing spline, and click to sail. Press{' '}
          <code>Q</code> / <code>E</code> or click Port / Starboard to pivot facing.
        </li>
        <li>
          <strong>Aim &amp; Fire in 3D:</strong> Select a weapon on the bottom Command Deck
          to project its firing arc onto the ocean. Click any pulsing enemy ship (or inline
          target badge) to unleash a broadside.
        </li>
        <li>
          <strong>Arcane &amp; Support:</strong> Cast Ward Screen, Disruption Pulse, Aether
          Lance, Storm Veil, or Emergency Translation directly onto highlighted units or
          hexes.
        </li>
        <li>
          <strong>Foundry Handoff:</strong> Open <em>Operations</em> to freeze naval time,
          export a tabletop encounter brief for Foundry VTT, and apply the party’s outcome.
        </li>
        <li>
          <strong>Victory:</strong> Open the insertion corridor (deplete perimeter charges,
          neutralize coastal batteries, or open a route via operation) and escort the gilded
          Assault Transport onto a glowing eastern gold beacon.
        </li>
      </ol>
      <p>
        <strong>Camera:</strong> Left-drag to orbit · Right-drag or WASD to pan · Scroll to
        zoom · <code>T</code> toggles Tactical Top-Down · <code>F</code> focuses selected
        vessel.
      </p>
    </>
  );

  return (
    <main className="viewport-root">
      {/* FULL-SCREEN LIVE 3D SHATTERED TEETH WORLD (Title + Active Battle) */}
      <div className="canvas-layer">
        <Battlefield
          s={s ?? titlePreviewState}
          titleMode={!s}
          selectedId={selectedId}
          activeWeaponId={activeWeaponId}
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
          cameraMode={cameraMode}
          reduced={reduced}
          speed={speed}
          focusSelected={focusSelected}
          cameraRevision={cameraRevision}
          vfxQueue={vfxQueue}
          shipPaths={shipPaths}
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
        /* FLOATING AAA IN-GAME HUD */
        <div className="hud-layer">
          {/* TOP FLOATING COMMAND BAR */}
          <header className="hud-topbar">
            <div className="hud-brand-group">
              <button
                className="hud-brand"
                onClick={() => {
                  if (
                    window.confirm(
                      'Return to the title screen? Accepted orders remain autosaved.'
                    )
                  ) {
                    setState(null);
                  }
                }}
              >
                <span className="brand-sigil">✦</span>
                <span>
                  <strong>SHATTERED TEETH</strong>
                  <small>{s.scenarioId === 'tutorial' ? 'SKIRMISH TUTORIAL' : 'MERIDIAN ASSAULT'}</small>
                </span>
              </button>

              <div className="hud-round-pill">
                <span className={`phase-dot ${s.phase.includes('concordance') ? 'enemy' : 'kryn'}`} />
                <div>
                  <small>{pretty(s.phase)}</small>
                  <strong>
                    ROUND {String(s.round).padStart(2, '0')} <span>/ {s.settings.maxRounds}</span>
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

            <div className="hud-prompt-pill" title="Current tactical prompt">
              <span className="prompt-tag">ORDERS</span>
              <span>
                {s.phase === 'campaign_setup'
                  ? 'Record campaign outcomes.'
                  : s.phase === 'war_council'
                    ? 'Commit three preparations.'
                    : nextPrompt(s)}
              </span>
            </div>

            <div className="hud-utility-bar">
              <button
                className={`hud-chip ${cameraMode === 'tactical' ? 'active' : ''}`}
                title="Toggle Tactical Top-Down View (T)"
                onClick={() => {
                  soundEngine.playClick();
                  setCameraMode((m) => (m === 'cinematic' ? 'tactical' : 'cinematic'));
                  setCameraRevision((v) => v + 1);
                }}
              >
                {cameraMode === 'tactical' ? 'Tactical' : '3D View'}
              </button>
              <button
                className="hud-chip"
                title="Focus Camera on Selected Ship (F)"
                onClick={() => {
                  soundEngine.playClick();
                  setFocusSelected(true);
                  setCameraRevision((v) => v + 1);
                }}
              >
                Focus
              </button>
              <button
                className="hud-chip"
                title="Reset Camera Overview"
                onClick={() => {
                  soundEngine.playClick();
                  setFocusSelected(false);
                  setCameraRevision((v) => v + 1);
                }}
              >
                Reset
              </button>
              <button
                className={`hud-chip ${showPlates ? 'active' : ''}`}
                title="Toggle Floating 3D Ship Health Plates"
                onClick={() => setShowPlates((v) => !v)}
              >
                Plates
              </button>
              <button
                className={`hud-chip ${!muted ? 'active' : ''}`}
                title="Toggle Ocean & Cannon Audio"
                onClick={() => setMuted(soundEngine.toggleMute())}
              >
                {muted ? 'Muted' : 'Audio'}
              </button>
              <button
                className={`hud-chip highlight ${opsOpen ? 'active' : ''}`}
                onClick={() => {
                  soundEngine.playClick();
                  setOpsOpen((v) => !v);
                }}
              >
                Ops <b>{s.specialOperationsRemaining}</b>
              </button>
              <button className="hud-chip" onClick={() => setModal('dm')}>
                DM
              </button>
              <button className="hud-chip" onClick={() => setModal('help')}>
                Rules
              </button>
              <details className="hud-menu">
                <summary className="hud-chip">Save ▾</summary>
                <div className="hud-dropdown">
                  <button
                    disabled={!s.phase.startsWith('battle_')}
                    onClick={() => dispatch({ type: 'TOGGLE_PAUSE' })}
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
                    }}
                  >
                    Manual Save
                  </button>
                  <button
                    onClick={() => {
                      if (window.confirm('Restore manual save?')) load(MANUAL_KEY);
                    }}
                  >
                    Load Manual Save
                  </button>
                  <button
                    onClick={() => {
                      if (window.confirm('Restore checkpoint before last order?'))
                        load(CHECKPOINT_KEY);
                    }}
                  >
                    Undo Checkpoint
                  </button>
                  <button
                    onClick={() => downloadFile(`${s.gameId}-save.json`, serialize(s))}
                  >
                    Export Save JSON
                  </button>
                  <button onClick={() => importRef.current?.click()}>
                    Import Save JSON
                  </button>
                  <button onClick={() => copyText(summary(s))}>Copy DM Summary</button>
                  <button
                    onClick={() =>
                      downloadFile(
                        `${s.gameId}-outcome.json`,
                        JSON.stringify(outcomeReport(s), null, 2)
                      )
                    }
                  >
                    Export Campaign Outcome
                  </button>
                  <button
                    onClick={() =>
                      downloadFile(
                        `${s.gameId}-events.json`,
                        JSON.stringify(s.eventLog, null, 2)
                      )
                    }
                  >
                    Export Event Log
                  </button>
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

          {/* LEFT FLOATING COLLAPSIBLE FLEET MANIFEST */}
          <aside className={`hud-fleet ${fleetOpen ? 'open' : 'closed'}`}>
            <button
              className="fleet-toggle"
              onClick={() => setFleetOpen((v) => !v)}
            >
              <span>{fleetOpen ? '◂ Fleet Roster' : '▸ Fleet'}</span>
            </button>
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
                                <span className="fleet-name">
                                  {u.isAssaultCapable ? '★ ' : u.static ? '◆ ' : ''}
                                  {u.name.replace(
                                    `${side === 'kryn' ? 'Kryn' : 'Concordance'} `,
                                    ''
                                  )}
                                </span>
                                <span className={`fleet-tag ${isAct ? 'act' : u.activatedThisRound ? 'done' : 'rdy'}`}>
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

          {/* TOP-RIGHT FLOATING OBJECTIVES & WEATHER BRIEF */}
          <aside className="hud-objectives">
            <div className="obj-header">
              <span>ASSAULT OBJECTIVES</span>
              <span className={`corridor-badge ${corridorOpen ? 'open' : 'locked'}`}>
                {corridorOpen
                  ? 'CORRIDOR OPEN'
                  : `PERIMETER CHARGES: ${s.defenseCharges}`}
              </span>
            </div>
            {s.objectives.map((o) => (
              <div key={o.id} className={`obj-row ${o.complete ? 'done' : ''}`}>
                <span className="obj-icon">{o.complete ? '✦' : '◇'}</span>
                <span className="obj-label">{o.label}</span>
                <b>{o.complete ? 'DONE' : `${o.progress}/${o.required}`}</b>
              </div>
            ))}
            <div className="obj-forecast">
              <span>FORECAST</span> {s.storyEvent}
            </div>
          </aside>

          {/* RIGHT SLIDE-OVER FOUNDRY OPERATIONS DRAWER */}
          {opsOpen && (
            <aside className="hud-ops-drawer">
              <div className="drawer-head">
                <div>
                  <span className="eyebrow">FOUNDRY VTT HANDOFF</span>
                  <h2>Special Operations</h2>
                </div>
                <button className="icon-close" onClick={() => setOpsOpen(false)}>
                  ×
                </button>
              </div>
              <p className="drawer-sub">
                Remaining opportunities: <strong>{s.specialOperationsRemaining}</strong>.
                Launching an operation freezes naval time while the party resolves the
                encounter in Foundry.
              </p>
              <div className="ops-list">
                {Object.entries(OPERATIONS).map(([id, op]) => {
                  const blocked = operationReason(s, id);
                  return (
                    <div className="op-card" key={id}>
                      <h3>{op.title}</h3>
                      <p>{op.objective}</p>
                      <small>
                        Success: {pretty(op.token)} (3) · Partial: (1) · Fail: 10 Kryn hull
                      </small>
                      <button
                        className="btn-brass sm"
                        disabled={!!blocked}
                        title={blocked ?? 'Launch Foundry encounter'}
                        onClick={() => {
                          if (
                            window.confirm(
                              'Spend one operation opportunity and pause the naval battle?'
                            )
                          ) {
                            if (dispatch({ type: 'LAUNCH_OPERATION', operationId: id })) {
                              setOpsOpen(false);
                            }
                          }
                        }}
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

          {/* BOTTOM-LEFT HOVER INSPECTOR & COMPACT CHRONICLE */}
          <div className="hud-chronicle-box">
            {hoverStatusText && (
              <div className="hex-hover-bar">{hoverStatusText}</div>
            )}
            <div className="chronicle-strip">
              <div className="chronicle-head">
                <span className="eyebrow">BATTLE CHRONICLE</span>
                <button
                  className="btn-link xs"
                  onClick={() => setChronicleOpen((v) => !v)}
                >
                  {chronicleOpen
                    ? 'Collapse'
                    : `Full Log (${s.eventLog.length})`}
                </button>
              </div>
              <div className={`chronicle-entries ${chronicleOpen ? 'expanded' : ''}`}>
                {(chronicleOpen
                  ? s.eventLog.slice().reverse()
                  : s.eventLog.slice(-3).reverse()
                ).map((ev) => (
                  <p key={ev.id} className={`ev-${ev.kind}`}>
                    <b>R{String(ev.round).padStart(2, '0')}</b> {ev.message}
                  </p>
                ))}
                {s.eventLog.length === 0 && (
                  <p className="muted-line">The armada awaits your signal.</p>
                )}
              </div>
            </div>
          </div>

          {/* BOTTOM-CENTER AAA VIDEO-GAME COMMAND DECK */}
          <section className="hud-command-deck">
            {s.phase === 'battle_concordance_activation' ? (
              <div className="deck-enemy-turn">
                <div>
                  <span className="eyebrow enemy-text">CONCORDANCE ACTIVATION</span>
                  <h3>Enemy Armada Acting</h3>
                  <p>
                    {s.settings.showIntent || s.revealRounds > 0
                      ? recommend(s)?.reason ?? 'Concordance forces hold formation.'
                      : 'Enemy naval signals are encrypted behind the fog of war.'}
                  </p>
                </div>
                <div className="deck-enemy-actions">
                  <button
                    className="btn-brass"
                    disabled={resolvingEnemy || s.paused}
                    onClick={() => void resolveEnemyActivation(true)}
                  >
                    {resolvingEnemy ? 'Resolving Volley…' : 'Resolve Enemy Activation'}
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
                Select any vessel on the 3D ocean or Fleet Roster to inspect and issue orders.
              </div>
            ) : (
              <div className="deck-grid">
                {/* Left Ship Identity & Gauges */}
                <div className="deck-unit-card">
                  <div className="deck-unit-top">
                    <span className={`faction-badge ${selectedUnit.faction}`}>
                      {selectedUnit.faction.toUpperCase()} · {selectedUnit.id.toUpperCase()}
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
                  <h2>
                    {selectedUnit.name.replace(
                      `${selectedUnit.faction === 'kryn' ? 'Kryn' : 'Concordance'} `,
                      ''
                    )}
                  </h2>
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
                        Click any glowing violet hex on the sea to position{' '}
                        <strong>{selectedUnit.name}</strong>, or adjust facing below.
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
                              ✦ Activate Formation (2 AP)
                            </button>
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
                      ) : (
                        <p className="deck-hint">
                          {selectedUnit.hull <= 0
                            ? 'This vessel has been reduced to a burning wreck.'
                            : selectedUnit.faction === 'concordance'
                              ? 'Concordance warship — activate a Kryn vessel to engage it.'
                              : s.activeFormationId
                                ? 'Finish or end the currently active formation’s activation first.'
                                : 'This formation has already acted this round. Choose another ready Kryn vessel.'}
                        </p>
                      )}
                    </div>
                  ) : (
                    /* ACTIVE KRYN SHIP COMMAND CONTROLS */
                    <div className="deck-active-groups">
                      {/* Inline Quick-Target Strip when Aiming a Weapon or Targeted Ability */}
                      {interactionMode === 'weapon' && activeWeapon && (
                        <div className="aim-banner">
                          <span>
                            AIMING <b>{activeWeapon.label.toUpperCase()}</b> (Range{' '}
                            {activeWeapon.minRange}–{activeWeapon.maxRange}): Click a pulsing
                            enemy in 3D or choose:
                          </span>
                          {validWeaponTargets.size === 0 ? (
                            <em className="no-targets">No detected targets in firing arc.</em>
                          ) : (
                            <div className="aim-chips">
                              {[...validWeaponTargets].map((tid) => {
                                const tgt = s.formations.find((u) => u.id === tid)!;
                                const mod =
                                  activeWeapon.accuracy +
                                  attackModifiers(s, selectedUnit, tgt);
                                return (
                                  <button
                                    key={tid}
                                    className="aim-chip"
                                    onClick={() => {
                                      dispatch({
                                        type: 'FIRE',
                                        formationId: selectedUnit.id,
                                        weaponId: activeWeapon.id,
                                        targetId: tid,
                                      });
                                      setInteractionMode('move');
                                      setActiveWeaponId(null);
                                    }}
                                  >
                                    Fire → {tgt.id.toUpperCase()} (d20
                                    {mod >= 0 ? '+' : ''}
                                    {mod} vs {tgt.defense})
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {interactionMode === 'ability' && activeAbilityId && (
                        <div className="aim-banner arcane">
                          <span>
                            CASTING <b>{ABILITY_META[activeAbilityId]?.label.toUpperCase()}</b>:{' '}
                            {activeAbilityId === 'emergency_translation'
                              ? 'Click any glowing violet sea hex within 3 hexes.'
                              : 'Click a highlighted ship in 3D or choose:'}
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
                                      Cast → {tgt.id.toUpperCase()}
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          )}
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
                              title="Click any teal reachable hex on the 3D ocean to sail"
                              onClick={() => {
                                soundEngine.playClick();
                                setInteractionMode('move');
                                setActiveWeaponId(null);
                                setActiveAbilityId(null);
                              }}
                            >
                              Sail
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
                            </button>
                          </div>
                        </div>

                        {/* Gunnery */}
                        <div className="btn-cluster">
                          <span className="cluster-label">GUNNERY (1 AP)</span>
                          <div className="cluster-row">
                            {selectedUnit.weapons.map((w) => {
                              const spent = selectedUnit.fired.includes(w.id);
                              const armed =
                                interactionMode === 'weapon' && activeWeaponId === w.id;
                              return (
                                <button
                                  key={w.id}
                                  className={`action-btn gun ${armed ? 'armed' : ''}`}
                                  disabled={selectedUnit.ap < 1 || spent}
                                  title={`${w.label} · Range ${w.minRange}–${w.maxRange} · ${w.dice}d${w.sides}+${w.bonus}`}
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
                                  {w.id === 'bow'
                                    ? 'Bow'
                                    : w.id === 'port'
                                      ? 'Port'
                                      : w.id === 'starboard'
                                        ? 'Stbd'
                                        : 'Lance'}
                                  <small>{spent ? 'SPENT' : `R${w.maxRange}`}</small>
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
                        setActiveAbilityId(null);
                        dispatch({ type: 'END_ACTIVATION' });
                      }}
                    >
                      <span>End Activation</span>
                      <small>
                        {selectedUnit.ap > 0
                          ? `${selectedUnit.ap} AP unspent`
                          : 'Pass to Concordance'}
                      </small>
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* CAMPAIGN SETUP CODEX MODAL */}
          {s.phase === 'campaign_setup' && (
            <div className="overlay">
              <section className="dialog setup">
                <p className="eyebrow">BEFORE THE FLEET SAILS</p>
                <h1>The Wake of the Crucible</h1>
                <p>
                  Record the story outcomes your party actually played. The neutral preset
                  below is a demonstration, not campaign canon.
                </p>
                <div className="setup-grid">
                  {CAMPAIGN_FIELDS.map((field) => (
                    <label key={field.key}>
                      {field.label}
                      <select
                        value={String(s.campaign[field.key])}
                        onChange={(e) =>
                          dispatch({
                            type: 'SET_CAMPAIGN',
                            patch: { [field.key]: e.target.value },
                          })
                        }
                      >
                        {field.values.map((v) => (
                          <option value={v} key={v}>
                            {pretty(v)}
                          </option>
                        ))}
                      </select>
                      <small>{field.help}</small>
                    </label>
                  ))}
                </div>
                {((s.campaign.crucibleStatus === 'liberated' &&
                  s.campaign.collectiveStatus !== 'saved') ||
                  (s.campaign.crucibleStatus === 'operational' &&
                    s.campaign.collectiveStatus === 'saved')) && (
                  <p className="warning">
                    These outcomes may conflict. They remain selectable; no living-collective
                    bonus applies unless the Crucible is liberated and minds are saved.
                  </p>
                )}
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
                <button
                  className="btn-brass full"
                  onClick={() => dispatch({ type: 'ADVANCE_PHASE' })}
                >
                  Convene the War Council
                </button>
                <p className="subtle">{PROVENANCE}</p>
              </section>
            </div>
          )}

          {/* WAR COUNCIL MODAL */}
          {s.phase === 'war_council' && (
            <div className="overlay">
              <section className="dialog council">
                <p className="eyebrow">THE ADMIRALTY AWAITS YOUR COUNSEL</p>
                <h1>
                  Three preparations.
                  <br />
                  <em>One chance at the breach.</em>
                </h1>
                <p>
                  Allocate the party’s influence before deployment. Each preparation alters
                  the tactical battle immediately.
                </p>
                <div className="preparations">
                  {Object.entries(PREPARATIONS).map(([id, p], i) => {
                    const checked = s.preparations.includes(id as Preparation);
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
                              : [...s.preparations, id as Preparation],
                          });
                        }}
                      >
                        <span className="prep-icon">{['◈', '⚓', '✦', '◇', '◎'][i]}</span>
                        <span>
                          <h3>{p.label}</h3>
                          <p>{p.effect}</p>
                        </span>
                        <b>{checked ? '✓' : '+'}</b>
                      </button>
                    );
                  })}
                </div>
                <div className="dialog-footer">
                  <span>{s.preparations.length} / 3 committed</span>
                  <button
                    className="btn-brass"
                    disabled={s.preparations.length !== 3}
                    onClick={() => dispatch({ type: 'CONFIRM_WAR_COUNCIL' })}
                  >
                    Lock Preparations &amp; Deploy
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
                    onClick={() => copyText(briefMarkdown(s.pendingEncounter!))}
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
                  onClick={() => {
                    if (
                      window.confirm(
                        'Apply this operation outcome once and resume naval time?'
                      )
                    ) {
                      dispatch({
                        type: 'RESOLVE_OPERATION',
                        resolutionId: s.pendingEncounter!.operationId,
                        outcome: resolution,
                        notes,
                      });
                      setNotes('');
                    }
                  }}
                >
                  Confirm Result &amp; Resume Battle
                </button>
              </section>
            </div>
          )}

          {/* BATTLE OUTCOME MODAL */}
          {s.phase === 'outcome' && (
            <div className="overlay">
              <section className="dialog outcome">
                <p className="eyebrow">THE MERIDIAN APPROACH · BATTLE REPORT</p>
                <h1>{pretty(s.outcome ?? 'outcome')}</h1>
                <pre>{summary(s)}</pre>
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
                    onClick={() => copyText(summary(s))}
                  >
                    Copy DM Summary
                  </button>
                  <button
                    className="btn-obsidian"
                    onClick={() =>
                      downloadFile(`${s.gameId}-save.json`, serialize(s))
                    }
                  >
                    Export Final Save
                  </button>
                </div>
                <div className="inline" style={{ marginTop: 12 }}>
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
                  onClick={() => {
                    if (
                      window.confirm('Spend one operation opportunity?') &&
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
                  }}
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
                        <option value={v} key={v}>
                          {pretty(v)}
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
                      onClick={() => {
                        if (window.confirm(`Record ${pretty(o)}?`)) {
                          dispatch({
                            type: 'DM_OVERRIDE',
                            change: { reason, outcome: o },
                          });
                          setModal(null);
                        }
                      }}
                    >
                      {pretty(o)}
                    </button>
                  ))}
                </div>
                <div className="inline" style={{ marginTop: 10 }}>
                  <button
                    className="btn-obsidian sm"
                    disabled={!s.phase.startsWith('battle_')}
                    onClick={() => {
                      if (window.confirm('Order fleet withdrawal?')) {
                        dispatch({ type: 'WITHDRAW' });
                        setModal(null);
                      }
                    }}
                  >
                    Order Withdrawal
                  </button>
                  <button
                    className="btn-obsidian sm"
                    onClick={() => {
                      if (window.confirm('Restore last checkpoint (including RNG)?')) {
                        load(CHECKPOINT_KEY);
                        setModal(null);
                      }
                    }}
                  >
                    Restore Checkpoint
                  </button>
                </div>
              </>
            )}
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
