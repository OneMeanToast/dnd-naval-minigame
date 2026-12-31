'use client';
import { useRef, useState } from 'react';
import { PREPARATIONS } from '@/game/scenarios';
import { Campaign, Command, GameState, Preparation, Settings } from '@/game/types';
import { DEFAULT_FLEETS, fleetSize, MOST_PER_SIDE } from '@/game/fleets';
import { Dialog } from './Dialogs';
import { FleetBuilder } from './Fleets';
import { Icon } from './icons';
import { PlayerSeats } from './Players';

const versus = (id: 'tutorial' | 'shattered') =>
  `${fleetSize(DEFAULT_FLEETS[id].kryn)} ships against ${fleetSize(DEFAULT_FLEETS[id].concordance)}`;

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
        Take a Kryn fleet through a hundred uncharted islands to the Meridian Astrolabe. One DM, up
        to eight captains, real dice.
      </p>
      <div className="menu">
        {saved && (
          <button className="primary" onClick={onResume}>
            Continue the battle
          </button>
        )}
        <button className={saved ? '' : 'primary'} onClick={() => onBegin('shattered', n)}>
          Begin the assault<small>{versus('shattered')}, or any fleets you choose</small>
        </button>
        <button onClick={() => onBegin('tutorial', n)}>
          Play a skirmish<small>{versus('tutorial')} on a smaller sea, a good way to learn</small>
        </button>
      </div>
      <div className="extras">
        <button className="link" onClick={onHelp}>
          How to play
        </button>
        <button className="link" onClick={() => file.current?.click()}>
          Open a saved file
        </button>
        <label title="Every seed is a different sea. The same seed always gives the same islands, storms and dice">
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
      ['prepared', 'Ready for you', 'Reserves arrive early'],
      ['disrupted', 'Off balance', 'Late reserves, shaken crews'],
      ['fixated_on_aerenya', 'Fixed on Aerenya', 'Latest reserves, flagship idle 2 rounds'],
      ['severely_weakened', 'Badly weakened', 'No charges, no enemy lances'],
    ],
  },
];

const STEPS = ['The story', 'The fleets', 'The players'];
export function CampaignSetup({
  s,
  dispatch,
  onBack,
}: {
  s: GameState;
  dispatch: (c: Command) => boolean;
  onBack: () => void;
}) {
  const [step, setStep] = useState(0);
  const set = (patch: Partial<Settings>) => dispatch({ type: 'SET_SETTINGS', patch });
  return (
    <Dialog
      key={step}
      title={['What has happened so far', 'Choose the fleets', 'Who is playing?'][step]}
      wide
    >
      <nav className="steps" aria-label="Setup steps">
        {STEPS.map((label, i) => (
          <button
            key={label}
            className={i === step ? 'on' : ''}
            aria-current={i === step ? 'step' : undefined}
            onClick={() => setStep(i)}
          >
            {label}
          </button>
        ))}
      </nav>
      {step === 0 && (
        <>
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
                max={60}
                defaultValue={s.settings.maxRounds}
                onBlur={(e) => {
                  const v = Math.max(4, Math.min(60, Math.round(Number(e.target.value) || 30)));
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
        </>
      )}
      {step === 1 && (
        <>
          <p className="lede">
            Bring as many ships as you like, up to {MOST_PER_SIDE} a side. You can also send in
            reinforcements during the battle.
          </p>
          <FleetBuilder s={s} dispatch={dispatch} />
        </>
      )}
      {step === 2 && (
        <>
          <p className="lede">
            Up to eight players. Each acts on their own initiative with whatever ships you give
            them; the DM sails the rest. All of this can change mid-battle.
          </p>
          <PlayerSeats s={s} dispatch={dispatch} />
          <fieldset className="story">
            <legend>Turn order</legend>
            {(
              [
                ['initiative', 'Initiative', 'Every ship, friend and foe, acts on its own count'],
                ['sides', 'Fleets alternate', 'One Kryn ship, then one enemy, in any order'],
              ] as const
            ).map(([v, label, effect]) => (
              <button
                key={v}
                aria-pressed={s.settings.turnOrder === v}
                className={s.settings.turnOrder === v ? 'on' : ''}
                onClick={() => set({ turnOrder: v })}
              >
                {label}
                <small>{effect}</small>
              </button>
            ))}
          </fieldset>
        </>
      )}
      <footer>
        <button onClick={() => (step ? setStep(step - 1) : onBack())}>Back</button>
        <button
          className="primary"
          onClick={() => (step < 2 ? setStep(step + 1) : dispatch({ type: 'ADVANCE_PHASE' }))}
        >
          {step < 2 ? STEPS[step + 1] : 'To the war council'}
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
        <button onClick={() => dispatch({ type: 'BACK_TO_CAMPAIGN' })}>Back</button>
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
