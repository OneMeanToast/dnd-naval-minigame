# Manual Foundry VTT handoff

No module, API credential, scene ID, actor ID or running Foundry server is required by the naval game. The party switches to the DM's existing Foundry setup for a brief encounter and returns to the browser for adjudication.

1. Press **Raid** (the rules call these operations). An eligible card explains its objective, trigger, opportunity cost and possible effects. Move the fleet closer if its target is out of range. Free the Echoes requires captive Aeorian minds; Rescue the Lost requires a damaged Kryn formation.
2. Launch and confirm spending one opportunity. The accepted command autosaves the entire state and changes the phase to `encounter_paused`. Round count, RNG, hazards, AI and cooldowns freeze. No other tactical or DM mutation is allowed during this pause.
3. Copy the encounter brief, download its Markdown version for printing, or export the versioned JSON. It includes the strategic round, eligible target, objective, suggested opposition labels, hazards, success criteria, outcome effects and bounded failure consequence.
4. In Foundry, use existing scenes and actors. Build a 10–20 minute boarding, sabotage, rescue or infiltration encounter around the brief. The labels are design suggestions, not verified actor IDs or balanced 5e stat blocks.
5. Return to the browser. Select success, partial success, failure or aborted. Review **Exact strategic effect**, record notes, then confirm. The original activation resumes with its remaining AP intact.
6. Export the battle save and, at battle end, Campaign Outcome JSON / DM Summary for the Astrolabe session.

Refresh is safe after a successful autosave: Continue the battle returns to the pending brief. The same resolution ID cannot be applied twice. An aborted operation still spends its opportunity. Failure never declares a PC killed, captured or otherwise changed; those events remain for the DM to record explicitly.

## Templates

| Operation | Target / trigger | Success / partial |
|---|---|---|
| Silence the Guns | Surviving coastal battery | Disable for 3 / 1 rounds |
| Cut the Head | Surviving command vessel | Disable command and delay reserves 3 / 1 rounds |
| Break the Ward | Interdictor, otherwise a surviving battery | Open route for 3 / 1 round ends and reduce defense charges by 3 / 1 |
| Rescue the Lost | Damaged surviving Kryn formation | All Kryn gain 30 / 10 morale and 15 / 5 hull, capped |
| Steal the Charts | Surviving hunter / intelligence role | Reveal assets for 3 / 1 rounds |
| Free the Echoes | Captive collective and command relay target | All enemy shields −30 / −10; reconnaissance for 3 / 1 rounds |

Custom Operation requires a title, objective, and one or two of the allowed effect tokens. All tokens and numerical previews live in `src/game/operations.ts` and resolve inside the pure engine. A future Foundry adapter can consume the version-1 JSON envelope, but it must preserve the pending-operation ID and explicit DM confirmation contract.
