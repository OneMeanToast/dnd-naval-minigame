'use client';
import { useEffect, useRef, useState } from 'react';
import { recommend } from '@/game/ai';
import { visible } from '@/game/engine';
import { COMPASS, fromOffset, key, toOffset } from '@/game/hex';
import { Formation, GameState, Hex, Terrain } from '@/game/types';
import { corridorOpen } from './useBattle';
import { Icon } from './icons';

export function Meter({
  value,
  max,
  kind,
  label,
}: {
  value: number;
  max: number;
  kind: 'hull' | 'shield' | 'morale';
  label?: boolean;
}) {
  return (
    <div className={`meter ${kind}`} role="img" aria-label={`${kind} ${value} of ${max}`}>
      <u style={{ width: `${max ? (100 * value) / max : 0}%` }} />
      {label && (
        <span>
          {kind === 'morale' ? 'Morale' : kind === 'hull' ? 'Hull' : 'Shields'} <b>{value}</b>
          {kind !== 'morale' && `/${max}`}
        </span>
      )}
    </div>
  );
}

export const ROLE: Record<string, string> = {
  line: 'Ship of the line',
  interceptor: 'Interceptor',
  ward: 'Ward frigate',
  transport: 'Assault transport',
  hunter: 'Hunter',
  interdictor: 'Interdictor',
  command: 'Flagship',
  battery: 'Coastal battery',
};

export function Roster({
  s,
  selectedId,
  onPick,
}: {
  s: GameState;
  selectedId: string | null;
  onPick: (f: Formation) => void;
}) {
  const fleet = s.formations.filter((f) => f.faction === 'kryn');
  const foes = s.formations.filter(
    (f) => f.faction === 'concordance' && (visible(s, f) || f.hull <= 0),
  );
  const hidden = s.formations.length - fleet.length - foes.length;
  const row = (f: Formation) => (
    <li key={f.id}>
      <button
        className={`${f.id === selectedId ? 'on' : ''} ${f.hull <= 0 ? 'sunk' : f.activatedThisRound ? 'spent' : ''}`}
        onClick={() => onPick(f)}
        disabled={f.hull <= 0}
      >
        <span className={`pip ${f.faction} ${f.id === s.activeFormationId ? 'live' : ''}`} />
        <span className="who">
          <b>{f.name}</b>
          <small>{f.hull <= 0 ? 'Lost' : ROLE[f.archetype]}</small>
        </span>
        {f.hull > 0 && (
          <span className="bars">
            <Meter value={f.hull} max={f.maxHull} kind="hull" />
            <Meter value={f.shields} max={f.maxShields} kind="shield" />
          </span>
        )}
      </button>
    </li>
  );
  return (
    <nav className="panel roster" aria-label="Ships">
      <h2>Kryn fleet</h2>
      <ul>{fleet.map(row)}</ul>
      <h2 className="foe">Concordance</h2>
      <ul>{foes.map(row)}</ul>
      {hidden > 0 && (
        <p className="quiet">
          {foes.length ? `${hidden} more somewhere in the cloud` : 'None sighted yet'}
        </p>
      )}
    </nav>
  );
}

const CHART: Record<Terrain, string> = {
  open_sea: '#1d5a70',
  rough_sea: '#32738a',
  reef: '#6f7f7c',
  volcanic_island: '#b7c26a',
  narrow_channel: '#1d5a70',
  arcane_storm: '#8a52e0',
  coastal_battery: '#ff7a45',
  astrolabe_perimeter: '#ffcc55',
};
/** The admiralty chart: everything scouted so far. Click anywhere to look there. */
export function Chart({
  s,
  selected,
  onLook,
}: {
  s: GameState;
  selected?: Formation;
  onLook: (h: Hex) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const small = s.width < 20;
  const cell = small ? 15 : 5;
  const w = (s.width + 0.5) * cell;
  const h = (s.height * 0.866 + 0.3) * cell;
  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (!g) return;
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, w, h);
    const at = (x: Hex) => {
      const { col, row } = toOffset(x);
      return [(col + 0.5 + (row & 1) * 0.5) * cell, (row * 0.866 + 0.58) * cell] as const;
    };
    const showAll = !s.settings.fog;
    for (const t of s.terrain) {
      const [x, y] = at(t.hex);
      const goal = t.terrain === 'astrolabe_perimeter';
      g.fillStyle = t.charted || showAll || goal ? CHART[t.terrain] : '#2d2748';
      g.fillRect(x - cell / 2, y - cell * 0.45, cell + 0.4, cell * 0.9);
    }
    const dot = (p: Hex, r: number, fill: string, ring?: string) => {
      const [x, y] = at(p);
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fillStyle = fill;
      g.fill();
      if (ring) {
        g.strokeStyle = ring;
        g.lineWidth = 1.5;
        g.stroke();
      }
    };
    const known = new Set(s.terrain.filter((t) => t.charted).map((t) => key(t.hex)));
    s.sites
      .filter((x) => x.state === 'open' && (showAll || known.has(key(x.hex))))
      .forEach((x) => dot(x.hex, 2, '#ffe9ad'));
    s.formations
      .filter((f) => f.hull > 0 && visible(s, f))
      .forEach((f) =>
        dot(
          f.position,
          f.isAssaultCapable ? 4 : 3,
          f.faction === 'kryn' ? (f.isAssaultCapable ? '#ffcc55' : '#cdb8ff') : '#ff5a36',
          f.id === selected?.id ? '#fff' : '#120c22',
        ),
      );
  }, [s, selected, w, h, cell]);
  return (
    <canvas
      ref={ref}
      className="chart"
      width={w * 2}
      height={h * 2}
      style={{ aspectRatio: `${w} / ${h}` }}
      aria-label="Chart of scouted waters. Click to move the view."
      onClick={(e) => {
        const b = e.currentTarget.getBoundingClientRect();
        const row = Math.max(
          0,
          Math.min(
            s.height - 1,
            Math.round((((e.clientY - b.top) / b.height) * h) / cell / 0.866 - 0.67),
          ),
        );
        const col = Math.max(
          0,
          Math.min(
            s.width - 1,
            Math.round((((e.clientX - b.left) / b.width) * w) / cell - 0.5 - (row & 1) * 0.5),
          ),
        );
        onLook(fromOffset(col, row));
      }}
    />
  );
}

export function Orders({
  s,
  selected,
  onLook,
}: {
  s: GameState;
  selected?: Formation;
  onLook: (h: Hex) => void;
}) {
  const open = corridorOpen(s);
  const intent =
    s.phase.startsWith('battle') &&
    (s.settings.showIntent || s.revealRounds > 0) &&
    !s.activeFormationId
      ? recommend({ ...s, phase: 'battle_concordance_activation' })?.command
      : null;
  const next =
    intent?.type === 'ACTIVATE' ? s.formations.find((f) => f.id === intent.formationId) : null;
  return (
    <aside className="panel orders">
      <Chart s={s} selected={selected} onLook={onLook} />
      <ul className="goals">
        {s.objectives.map((o) => (
          <li key={o.id} className={o.complete ? 'done' : ''}>
            <span>{o.complete && <Icon name="check" size={13} />}</span>
            {o.label}
            {!o.complete && o.required > 1 && ` (${o.progress}/${o.required})`}
          </li>
        ))}
      </ul>
      <p className={`gate ${open ? 'open' : ''}`}>
        {open
          ? 'The corridor is open.'
          : `Corridor closed: ${s.defenseCharges} perimeter ${s.defenseCharges === 1 ? 'charge' : 'charges'}. Silence every battery, drain the charges, or raid the ward.`}
      </p>
      {next && <p className="quiet">Next to act: {next.name}</p>}
      <p className="quiet">{s.storyEvent}</p>
    </aside>
  );
}

export function Wind({ s }: { s: GameState }) {
  return (
    <div
      className="wind"
      title={`Wind blows ${COMPASS[s.wind]}. Kryn ships heading within one point of it move 1 hex further; sailing straight into it costs 1 extra per hex. Next round it blows ${COMPASS[s.windNext]}.`}
    >
      <svg viewBox="-20 -20 40 40" width="38" height="38" aria-hidden>
        <circle r="17" fill="none" stroke="currentColor" opacity=".3" />
        <path
          d="M13 0L4-5v3h-15v4H4v3z"
          transform={`rotate(${s.windNext * 60})`}
          fill="none"
          stroke="currentColor"
          opacity=".45"
        />
        <path d="M14 0L3-6v4h-15v4H3v4z" transform={`rotate(${s.wind * 60})`} fill="currentColor" />
      </svg>
      <span>
        Wind {COMPASS[s.wind]}
        <small>{s.windNext === s.wind ? 'holding steady' : `then ${COMPASS[s.windNext]}`}</small>
      </span>
    </div>
  );
}

export function Log({ s }: { s: GameState }) {
  const [open, setOpen] = useState(false);
  const end = useRef<HTMLLIElement>(null);
  const lines = s.eventLog.filter((e) => !e.secret);
  useEffect(() => {
    // Newer browsers return a promise here, which React would mistake for a cleanup function
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [lines.length, open]);
  return (
    <section className={`panel log ${open ? 'open' : ''}`} aria-label="Battle log">
      <button className="link" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? 'Close log' : 'Full log'}
      </button>
      <ol>
        {lines.slice(open ? 0 : -3).map((e, i, a) => (
          <li key={e.id} className={e.kind} ref={i === a.length - 1 ? end : undefined}>
            {open && <small>{e.round}</small>}
            {e.message}
          </li>
        ))}
      </ol>
    </section>
  );
}
