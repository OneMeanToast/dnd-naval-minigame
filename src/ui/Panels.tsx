'use client';
import { useEffect, useRef, useState } from 'react';
import { recommend } from '@/game/ai';
import { tileAt, visible } from '@/game/engine';
import { COMPASS } from '@/game/hex';
import { Formation, GameState, Hex, Terrain } from '@/game/types';
import { corridorOpen } from './useBattle';
import { view } from '@/world/Camera';
import { APOTHEM, place, PLAYER_COLORS } from '@/world/layout';
import { Icon, IconName } from './icons';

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
  const afloat = (list: Formation[]) => list.filter((f) => f.hull > 0).length;
  const row = (f: Formation) => (
    <li key={f.id}>
      <button
        className={`${f.id === selectedId ? 'on' : ''} ${f.hull <= 0 ? 'sunk' : f.activatedThisRound ? 'spent' : ''}`}
        onClick={() => onPick(f)}
        disabled={f.hull <= 0}
      >
        <span
          className={`pip ${f.faction} ${f.id === s.activeFormationId ? 'live' : ''}`}
          style={f.captain ? { background: PLAYER_COLORS[f.captain - 1] } : undefined}
        />
        <span className="who">
          <b>{f.name}</b>
          <small>
            {f.hull <= 0
              ? 'Lost'
              : s.players.find((p) => p.slot === f.captain)?.name || ROLE[f.archetype]}
          </small>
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
      <h2>
        Kryn fleet <small>{afloat(fleet)}</small>
      </h2>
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
const ACROSS = APOTHEM * 2;
/**
 * The admiralty chart: everything scouted so far, with a frame round what the camera sees. Press
 * or drag anywhere on it to slide the view there.
 */
export function Chart({ s, selected }: { s: GameState; selected?: Formation }) {
  const sea = useRef<HTMLCanvasElement>(null);
  const marks = useRef<HTMLCanvasElement>(null);
  const cell = 234 / (s.width + 0.5);
  const w = (s.width + 0.5) * cell;
  const h = (s.height * 0.866 + 0.3) * cell;
  const showAll = !s.settings.fog;
  // Chart position of a point in the world, and back again
  const toChart = (x: number, z: number) =>
    [(x / ACROSS + 0.5) * cell, ((z / 3) * 0.866 + 0.58) * cell] as const;
  useEffect(() => {
    const g = sea.current?.getContext('2d');
    if (!g) return;
    g.setTransform(3, 0, 0, 3, 0, 0);
    g.clearRect(0, 0, w, h);
    for (const t of s.terrain) {
      const p = place(t.hex);
      const [x, y] = toChart(p.x, p.z);
      const known = t.charted || showAll || t.terrain === 'astrolabe_perimeter';
      g.fillStyle = known ? CHART[t.terrain] : '#2d2748';
      g.fillRect(x - cell / 2, y - cell * 0.45, cell + 0.4, cell * 0.9 + 0.2);
    }
    // Only scouting or a moving coast redraws the water.
  }, [s.terrain, showAll, w, h]);
  const latest = useRef({ s, selected });
  latest.current = { s, selected };
  useEffect(() => {
    let frame = 0;
    let drawn = 0;
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (now - drawn < 70) return;
      drawn = now;
      const g = marks.current?.getContext('2d');
      if (!g) return;
      const { s, selected } = latest.current;
      g.setTransform(3, 0, 0, 3, 0, 0);
      g.clearRect(0, 0, w, h);
      const dot = (p: Hex, r: number, fill: string, ring?: string) => {
        const at = place(p);
        const [x, y] = toChart(at.x, at.z);
        g.beginPath();
        g.arc(x, y, r, 0, 7);
        g.fillStyle = fill;
        g.fill();
        if (ring) {
          g.strokeStyle = ring;
          g.lineWidth = 1.2;
          g.stroke();
        }
      };
      for (const x of s.sites)
        if (x.state === 'open' && (!s.settings.fog || tileAt(s, x.hex)?.charted))
          dot(x.hex, 1.6, '#ffe9ad');
      for (const f of s.formations)
        if (f.hull > 0 && f.id !== selected?.id && visible(s, f))
          dot(f.position, f.isAssaultCapable ? 3.4 : 2.6, mark(f), '#120c22');
      if (selected && selected.hull > 0) dot(selected.position, 3.6, mark(selected), '#fff');
      if (view.corners.length) {
        g.beginPath();
        view.corners.forEach((c, i) => {
          const [x, y] = toChart(c.x, c.z);
          if (i) g.lineTo(x, y);
          else g.moveTo(x, y);
        });
        g.closePath();
        g.fillStyle = 'rgb(255 255 255 / 0.09)';
        g.fill();
        g.strokeStyle = 'rgb(255 255 255 / 0.85)';
        g.lineWidth = 1.1;
        g.stroke();
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [w, h]);
  const slide = (e: React.PointerEvent) => {
    const b = marks.current!.getBoundingClientRect();
    const x = ((e.clientX - b.left) / b.width) * w;
    const y = ((e.clientY - b.top) / b.height) * h;
    view.go?.((x / cell - 0.5) * ACROSS, ((y / cell - 0.58) / 0.866) * 3);
  };
  return (
    <div
      className="chart"
      style={{ aspectRatio: `${w} / ${h}` }}
      role="img"
      aria-label="Chart of scouted waters. Drag on it to move the view."
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        slide(e);
      }}
      onPointerMove={(e) => e.buttons > 0 && slide(e)}
    >
      <canvas ref={sea} width={w * 3} height={h * 3} />
      <canvas ref={marks} width={w * 3} height={h * 3} />
    </div>
  );
}
const mark = (f: Formation) =>
  f.faction === 'concordance'
    ? '#ff5a36'
    : f.captain
      ? PLAYER_COLORS[f.captain - 1]
      : f.isAssaultCapable
        ? '#ffcc55'
        : '#cdb8ff';

/** Steering for hands without a wheel or a keyboard, and a reminder of what is possible. */
export function CameraPad({
  top,
  onTop,
  onFind,
}: {
  top: boolean;
  onTop: () => void;
  onFind: () => void;
}) {
  const button = (label: string, icon: IconName, go: () => void, on = false) => (
    <button className={`icon ${on ? 'on' : ''}`} title={label} aria-label={label} onClick={go}>
      <Icon name={icon} />
    </button>
  );
  return (
    <div className="panel pad" role="group" aria-label="Camera">
      {button('Zoom in (+)', 'plus', () => view.nudge?.('in'))}
      {button('Zoom out (−)', 'minus', () => view.nudge?.('out'))}
      {button('Turn left (Q)', 'port', () => view.nudge?.('left'))}
      {button('Turn right (E)', 'starboard', () => view.nudge?.('right'))}
      {button('Look straight down (T)', 'down', onTop, top)}
      {button('Go to the ship whose turn it is (F)', 'sail', onFind)}
      {button('Whole chart, and back (C)', 'map', () => view.nudge?.('chart'))}
    </div>
  );
}

export function Orders({ s, selected }: { s: GameState; selected?: Formation }) {
  const open = corridorOpen(s);
  const intent =
    s.phase.startsWith('battle') &&
    (s.settings.showIntent || s.revealRounds > 0) &&
    s.settings.turnOrder === 'sides' &&
    !s.activeFormationId
      ? recommend({ ...s, phase: 'battle_concordance_activation' })?.command
      : null;
  const next =
    intent?.type === 'ACTIVATE' ? s.formations.find((f) => f.id === intent.formationId) : null;
  return (
    <aside className="panel orders">
      <Chart s={s} selected={selected} />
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
