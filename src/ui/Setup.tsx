'use client';
import { useRef, useState } from 'react';
import { PREPARATIONS } from '@/game/scenarios';
import { Campaign, Command, GameState, Preparation, Settings } from '@/game/types';
import { CrewNames, Dialog } from './Dialogs';
import { Icon } from './icons';

export function Title({
  saved,
  onBegin,
  onResume,
  onOpen,
  onHelp,
}: {
  saved: boolean;
  onBegin: (id: GameState['scenarioId'], seed: number) => void;
  onResume: () => void;
  onOpen: (raw: string) => void;
  onHelp: () => void;
}) {
  const [seed, setSeed] = useState('1327');
  const file = useRef<HTMLInputElement>(null);
  const n = Math.max(0, Math.min(4294967295, Math.floor(Number(seed) || 0)));
  return (
    <main className="title">
      <h1>Battle for the Shattered Teeth</h1>
      <p>
        Take a Kryn fleet through uncharted islands to the Meridian Astrolabe. One DM, six players,
        real dice.
      </p>
      <div className="menu">
        {saved && (
          <button className="primary" onClick={onResume}>
            Continue the battle
          </button>
        )}
        <button className={saved ? '' : 'primary'} onClick={() => onBegin('shattered', n)}>
          Begin the assault<small>7 ships against 9, about 10 rounds</small>
        </button>
        <button onClick={() => onBegin('tutorial', n)}>
          Play a skirmish<small>3 ships against 4, a good way to learn</small>
        </button>
      </div>
      <div className="extras">
        <button className="link" onClick={onHelp}>
          How to play
        </button>
        <button className="link" onClick={() => file.current?.click()}>
          Open a saved file
        </button>
        <label title="The same seed always gives the same storms and dice">
          Seed{' '}
          <input
            id="seed"
            inputMode="numeric"
            value={seed}
            onChange={(e) => setSeed(e.target.value.replace(/\D/g, '').slice(0, 10))}
          />
        </label>
        <input
          ref={file}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) onOpen(await f.text());
          }}
        />
      </div>
    </main>
  );
}

const STORY: {
  id: 'crucibleStatus' | 'collectiveStatus' | 'aerenyaStatus' | 'khedrisilPosture';
  ask: string;
  options: [string, string, string][];
}[] = [
  {
    id: 'crucibleStatus',
    ask: 'What became of the Mnemonic Crucible?',
    options: [
      ['operational', 'Still running', '3 perimeter charges'],
      ['liberated', 'Liberated', '1 perimeter charge'],
      ['destroyed', 'Destroyed', 'No perimeter charges'],
    ],
  },
  {
    id: 'collectiveStatus',
    ask: 'And the minds inside it?',
    options: [
      ['captive', 'Still captive', 'Freeing them becomes a raid'],
      ['saved', 'Saved', 'With a liberated Crucible, they scout and disrupt for you'],
      ['lost', 'Lost', 'No aid from them'],
    ],
  },
  {
    id: 'aerenyaStatus',
    ask: 'Where is Aerenya?',
    options: [
      ['unavailable', 'Elsewhere', 'No effect'],
      ['allied', 'With the party', 'Every Kryn ship can ward an ally once more'],
      ['with_khedrisil', 'With Khedrisil', 'One fewer raid'],
    ],
  },
  {
    id: 'khedrisilPosture',
    ask: 'How is Khedrisil placed?',
    options: [
      ['prepared', 'Ready for you', 'Reserves arrive round 4'],
      ['disrupted', 'Off balance', 'Reserves round 6, shaken crews'],
      ['fixated_on_aerenya', 'Fixed on Aerenya', 'Reserves round 7, flagship idle 2 rounds'],
      ['severely_weakened', 'Badly weakened', 'No charges, no enemy lances'],
    ],
  },
];

export function CampaignSetup({
  s,
  dispatch,
  onBack,
}: {
  s: GameState;
  dispatch: (c: Command) => boolean;
  onBack: () => void;
}) {
  const set = (patch: Partial<Settings>) => dispatch({ type: 'SET_SETTINGS', patch });
  return (
    <Dialog title="What has happened so far" wide>
      <p className="lede">
        Your party’s choices shape this battle. Set what really happened at your table.
      </p>
      {STORY.map((q) => (
        <fieldset key={q.id} className="story">
          <legend>{q.ask}</legend>
          {q.options.map(([value, label, effect]) => (
            <button
              key={value}
              aria-pressed={s.campaign[q.id] === value}
              className={s.campaign[q.id] === value ? 'on' : ''}
              onClick={() =>
                dispatch({
                  type: 'SET_CAMPAIGN',
                  patch: { [q.id]: value } as Partial<Campaign>,
                })
              }
            >
              {label}
              <small>{effect}</small>
            </button>
          ))}
        </fieldset>
      ))}
      <fieldset className="story">
        <legend>How hard should it be?</legend>
        {(
          [
            ['story', 'Story', 'Weaker enemy hulls, crew DC 11'],
            ['standard', 'Standard', 'Crew DC 13'],
            ['hard', 'Hard', 'Tougher enemy hulls, crew DC 15'],
          ] as const
        ).map(([v, label, effect]) => (
          <button
            key={v}
            aria-pressed={s.settings.difficulty === v}
            className={s.settings.difficulty === v ? 'on' : ''}
            onClick={() => set({ difficulty: v })}
          >
            {label}
            <small>{effect}</small>
          </button>
        ))}
      </fieldset>
      <div className="grid4">
        <label>
          Round limit
          <input
            id="max-rounds"
            type="number"
            min={4}
            max={30}
            defaultValue={s.settings.maxRounds}
            onBlur={(e) => {
              const v = Math.max(4, Math.min(30, Math.round(Number(e.target.value) || 16)));
              e.target.value = String(v);
              set({ maxRounds: v });
            }}
          />
        </label>
        <label>
          Raids allowed
          <input
            id="raids"
            type="number"
            min={0}
            max={9}
            defaultValue={s.settings.operationBudget}
            onBlur={(e) => {
              const v = Math.max(0, Math.min(9, Math.round(Number(e.target.value) || 0)));
              e.target.value = String(v);
              set({ operationBudget: v });
            }}
          />
        </label>
      </div>
      <h3>Who takes each station?</h3>
      <CrewNames s={s} dispatch={dispatch} />
      <footer>
        <button onClick={onBack}>Back</button>
        <button className="primary" onClick={() => dispatch({ type: 'ADVANCE_PHASE' })}>
          To the war council
        </button>
      </footer>
    </Dialog>
  );
}

const PREP_ICON = {
  intelligence: 'lookout',
  reinforcement: 'brace',
  arcane_sabotage: 'disruption_pulse',
  covert_infiltration: 'raid',
  aeorian_exploitation: 'arcanist',
} as const;
const PREP_NAME: Record<Preparation, string> = {
  intelligence: 'Scout the enemy',
  reinforcement: 'Reinforce the hulls',
  arcane_sabotage: 'Sabotage a battery',
  covert_infiltration: 'Slip in early',
  aeorian_exploitation: 'Turn Aeor against itself',
};
export function WarCouncil({ s, dispatch }: { s: GameState; dispatch: (c: Command) => boolean }) {
  const chosen = s.preparations;
  return (
    <Dialog title="War council" wide>
      <p className="lede">The admiralty can afford three of these. Let the table argue about it.</p>
      <ul className="preps">
        {(Object.keys(PREPARATIONS) as Preparation[]).map((id) => {
          const on = chosen.includes(id);
          return (
            <li key={id}>
              <button
                aria-pressed={on}
                className={on ? 'on' : ''}
                disabled={!on && chosen.length >= 3}
                onClick={() =>
                  dispatch({
                    type: 'SELECT_PREPARATIONS',
                    selections: on ? chosen.filter((x) => x !== id) : [...chosen, id],
                  })
                }
              >
                <Icon name={PREP_ICON[id]} size={26} />
                <span>
                  <b>{PREP_NAME[id]}</b>
                  {PREPARATIONS[id].effect}
                </span>
                {on && <Icon name="check" />}
              </button>
            </li>
          );
        })}
      </ul>
      <footer>
        <span className="quiet">
          {chosen.length === 3 ? 'Ready.' : `Choose ${3 - chosen.length} more.`}
        </span>
        <button
          className="primary"
          disabled={chosen.length !== 3}
          onClick={() => dispatch({ type: 'CONFIRM_WAR_COUNCIL' })}
        >
          Deploy the fleet
        </button>
      </footer>
    </Dialog>
  );
}
