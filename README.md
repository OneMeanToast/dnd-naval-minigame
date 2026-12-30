# Battle for the Shattered Teeth

A turn-based 3D hex naval battle for one DM and six players. The party sails a Kryn fleet through uncharted, fog-covered islands to land an assault on the Meridian Astrolabe.

## Play it

Download `play/Shattered-Teeth.html` and double-click it. That one file is the whole game: no install, server, account or internet. Use a laptop or desktop with Chrome, Edge or Firefox, and share the screen with the table.

The battle autosaves in that browser. For anything you can't afford to lose, use **Menu > Save to a file** before and after the session. Everyone who opens the file gets their own separate battle; there is no online multiplayer.

## How a session runs

1. Pick **Play a skirmish** (3 ships against 4) to learn, or **Begin the assault** (7 against 9) for the real thing.
2. The assault first asks what happened in your campaign and who takes each station. Then the table picks three of five preparations.
3. Place ships on the violet hexes and begin.
4. Sides alternate, one ship at a time. Each ship gets 2 actions: sail, turn, fire, use an ability or investigate a discovery.
5. Each player holds a station (captain, helm, gunner, arcanist, bosun, lookout). Once a round they roll a real d20 check to help the ship that is acting. Type in the total, or let the app roll.
6. **Raid** freezes the battle while you play a boarding scene in Foundry or at the table. Report the result and the sea battle resumes.
7. Open the corridor, hold it for two rounds, and sail the assault transport onto the golden hexes.

**Controls:** click a lit hex to sail, click an enemy to aim, click it again to fire. Drag to pan, right-drag to orbit, wheel to zoom. WASD pans, Q and E turn the view, T looks straight down, F focuses, Tab picks the next ship, Enter ends the activation, Ctrl+Z undoes an order.

**DM** opens your controls: fog, enemy stepping, moving islands, pausing, and overruling any number, position, objective or result.

## Change it

Needs Node 22 or newer.

```sh
npm ci
npm run dev          # live preview
npm run standalone   # rebuild play/Shattered-Teeth.html after any change
npm test
npm run balance      # 80 simulated battles; rewrites docs/balance-results.json
npm run build        # static site in out/, which GitHub Pages deploys from main
```

| To change | Edit |
|---|---|
| The maps (drawn as text) | `src/game/maps.ts` |
| Ship names, fleets, starting positions | `src/game/scenarios.ts` |
| Discoveries, their DCs and text | `src/game/sites.ts` |
| Crew stations | `src/game/crew.ts` |
| The 3D world | `src/world/` |
| Screens and panels | `src/ui/` |

Rules are in `docs/RULES.md`, raids in `docs/FOUNDRY_HANDOFF.md`, test results in `docs/VALIDATION.md`. `SPEC.md` is the original brief; where it differs, the game and `docs/RULES.md` win.

Saves from version 1 can't be opened: the map and rules changed too much to replay them.
