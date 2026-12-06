# Battle for the Shattered Teeth

A local-first Next.js / React Three Fiber naval command game for Wes's Act VI assault on the Meridian Astrolabe. One DM operates the game; six players deliberate together. No account, API, database, subscription, or Foundry server is required.

## Play the packaged build

The release archive includes the compiled `out/` directory. With Python 3 installed:

```sh
cd shattered-teeth
python3 -m http.server 3013 --bind 127.0.0.1 --directory out
```

Open **http://127.0.0.1:3013** in a desktop browser. On macOS, double-click `Launch-Game.command` instead. Keep its Terminal window open; Control-C stops the server. Use the same address, port, and browser for persistent saves. Do not open `out/index.html` directly: JavaScript modules require an HTTP origin.

## Develop / rebuild

Node 22+ and npm are recommended. Packages are pinned and the lockfile is included.

```sh
npm ci
npm run dev
```

The dev server prints its localhost URL (normally http://127.0.0.1:3000).

```sh
npm run typecheck
npm run lint
npm test
npm run balance
npm run build
npm start
```

`npm start` serves the compiled static export on port 3013. It requires Python 3. After building, hosting consists only of serving `out/` over HTTP(S). All assets are bundled; no fonts, models, textures, or music are fetched from external services.

## First session

1. Select **Play Tutorial** or **Begin Campaign Battle**. Seed 1327 is the default; another seed changes combat and storm drift deterministically.
2. Record actual Crucible, collective, Aerenya, and Khedrisil outcomes. The neutral preset is explicitly a demo. Set difficulty, round limit, and operation budget here.
3. Choose exactly three preparations. Review their exact effects before locking them.
4. Deploy Kryn formations in highlighted starting zones. Use map clicks or coordinates and a facing selector. Auto-deploy resets positions; Revisiting War Council resets all starting effects before reapplying once.
5. Select a Kryn formation, activate it, and spend 2 AP. End its activation, then step or resolve the enemy activation. No real-time clock runs.
6. Open **Operations** to launch an eligible Foundry handoff. Copy/download its brief, resolve it manually in Foundry, return and confirm the result.
7. Deliver the assault transport into a gold approach hex while the insertion corridor is open. Read the outcome and export the campaign consequences.

## Controls

- Drag to orbit; right-drag to pan; wheel to zoom. Reset view and Focus restore camera context.
- Click a ship or use the DOM fleet manifest. Selecting an enemy on the map sets it as the current attack target when a Kryn ship is selected.
- Click a hex to inspect it / choose a destination, then confirm Move. During deployment, clicking a legal starting hex places the selected Kryn formation immediately.
- All actions, targeting, deployment and movement are available in keyboard-focusable DOM controls.
- Tactical mode, reduced motion, animation speed and fleet collapse are available. Simulation never waits for animation.
- DM Console: visibility, intent, audited hull/shield/morale/position/status changes, objectives, narrative state, outcome adjudication, withdrawal and checkpoint restore.

## Save and export

Accepted commands autosave. A checkpoint preserves the state before the previous meaningful command, including RNG. Manual save uses a separate local slot. Export Save JSON is the portable backup; Import Save validates typed commands and reconstructs state by deterministic replay. Invalid/future-version saves fail with an explanation rather than guessing a migration.

Storage is local to each browser/origin. Sending someone the website does **not** synchronize your battle. Share the screen or export/import a save. Keep a JSON backup before your session and after each Foundry encounter.

Outcome export includes survivors, losses, objectives, operation results, campaign state, narrative advantages/complications, full event log and DM interventions. Dungeon conditions are explicitly suggestions requiring DM approval. It never declares a PC dead or resolves Khedrisil/Aerenya's fate automatically.

## Project guide

- `SPEC.md`: original authoritative build specification.
- `src/game/`: renderer-independent deterministic TypeScript rules, scenarios, operations, AI, replay and import validation.
- `src/components/`: DOM command interface and procedural 3D renderer.
- `docs/RULES.md`: mechanics and balance defaults.
- `docs/FOUNDRY_HANDOFF.md`: manual tabletop bridge.
- `docs/DESIGN_DECISIONS.md`: assumptions, departures and known limits.
- `docs/VALIDATION.md`: actual verification results and remaining acceptance work.
- `docs/balance-results.json`: all 40 seeded autoplay results.

## Troubleshooting

- Black / unavailable 3D canvas: enable WebGL and hardware acceleration; update the browser. The renderer has an error fallback and orders remain available in DOM panels. Actual GPU performance still requires browser validation.
- Can't act: follow Next Order; confirm the correct faction, activate the ship, check AP, range, arc, detection, status and cooldown. Invalid orders never spend AP or RNG.
- Can't move: islands, reefs, batteries and surviving formations block cells; line squadrons cannot enter narrow channels; reverse movement costs extra.
- Save failure: export JSON immediately. Browser storage can be disabled or full.
- Port in use: stop the old server or use another port, but remember local saves belong to the original origin.

This build is **not yet certified table-ready**: production compilation and headless validation pass, but the managed build environment blocked listening on localhost and reaching the hosting Git endpoint. Browser smoke testing, frame-rate measurement, visual inspection and publication remain outstanding. See the exact checklist in `docs/VALIDATION.md`.
