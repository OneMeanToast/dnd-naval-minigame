# Validation report — 29 November 2026

Target play date: **13 December 2026**.

## Executed successfully

- Clean `npm ci --offline --cache /tmp/shattered-npm-cache --no-audit --no-fund` in a fresh directory using copied package.json/lockfile: **239 packages installed**. The environment cannot reach npm, so compatible pinned versions were sourced from an existing cache. Normal networked `npm ci` uses the same lockfile but has not been independently exercised on another OS.
- `npm run typecheck`: passed.
- `npm run lint`: passed.
- `npm test`: **25 / 25 passed**.
- `npm run build`: passed; Next.js static output generated in `out/`.
- `npm run balance`: **40 / 40 simulations completed, 0 stalls or crashes**.

| Scenario | Runs | Decisive | Partial | Defeat | Withdrawal | Average rounds |
|---|---:|---:|---:|---:|---:|---:|
| Tutorial | 20 | 20 | 0 | 0 | 0 | 5.0 |
| Full Shattered Teeth | 20 | 9 | 8 | 3 | 0 | 8.5 |

Seeds 1–20 per scenario. Standard difficulty; reinforcement, sabotage and infiltration preparations. Both sides use the deterministic utility bot. Eligible Break the Ward / Silence the Guns operations receive scripted success for 75% of seeds and partial for 25%; this models manual Foundry input, not automatic tabletop success. No DM victory override is used in balance runs. Individual results are in `balance-results.json`.

The core suite covers hex conversion/distance/rings/rotation/lines/arcs; blocked and costed movement; atomic invalid shots; line of sight; shield-first damage; destroyed/once-per-round activation; status/cooldown boundaries; detection; exact preparation count/effects; campaign setup; paused-clock freezing and reload; operation idempotence and bounded custom tokens; deterministic replay/continuation; corrupt imports; audit requirements; natural victory/defeat and all exported result categories.

## Actual environment blockers

1. Local server: `listen EPERM: operation not permitted 127.0.0.1:3013`.
2. Sites source publication: `Could not resolve host: git.chatgpt-team.site`.
3. Direct Vercel deployment in the sole accessible team: HTTP 403, `You don't have permission to create a project.` No Vercel CLI is installed for the offered fallback.

No browser smoke test, screenshots, FPS check, live hosted URL or remote Git synchronization is claimed. These are environment/account blockers, not failing unit tests. Source and compiled static files remain available in the deliverable.

## Required browser / tabletop rehearsal (unrun)

- [ ] Launch on 1920×1080 and 1366×768, inspect title/setup/council/deployment and scrollable panels.
- [ ] Render the 3D map with WebGL; verify reasonable FPS, no missing assets, and no console errors.
- [ ] Select the same formation via roster and 3D click; verify shared state, camera pan/orbit/zoom/reset/focus.
- [ ] Deploy by DOM coordinates and map click; adjust facing; start battle.
- [ ] Move, turn, fire a legal broadside, reject an illegal shot, use a ward, end activation, step/resolve enemy.
- [ ] Launch a battery operation; download/copy brief; refresh; Continue Saved Battle; confirm partial success; verify one application and resumed AP.
- [ ] Apply an audited DM change, verify chronicle and exported report; restore checkpoint and refresh to confirm persistence.
- [ ] Export/import manual save, intentionally corrupt one copy, verify graceful rejection.
- [ ] Finish both scenarios, inspect consequences and exported JSON. Confirm no unintended PC/Aerenya/Khedrisil fate.
- [ ] Test narrow viewport, keyboard focus, tactical mode, reduced motion, and error fallback.
- [ ] Run a human rehearsal; confirm practical pacing and clarity. Adjust provisional data if needed, rerun tests and balance.
- [ ] Publish the exact validated static build once account/environment access is available; verify the player URL in a signed-out browser.
