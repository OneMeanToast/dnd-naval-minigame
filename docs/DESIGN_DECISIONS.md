# Implementation decisions and remaining gaps

## Architecture

- Next.js App Router, React DOM HUD, React Three Fiber/Three.js procedural map, strict TypeScript, Vitest, Zod.
- Pure rules in `src/game`; engine returns an unchanged original state on rejected commands. All successful commands and deterministic events are retained.
- Simple React state is the single presentation store. Every action passes through `applyCommand`; there are no alternate combat rules in UI callbacks.
- Static export to `out/` requires no backend. LocalStorage saves are per browser/origin; imported saves reconstruct by replay before use. Version 1 is the first format; unknown versions are rejected rather than migrated speculatively.
- xorshift32 RNG state is serializable. No `Math.random`, dates, classes, renderer coordinates or callbacks are saved.
- Renderer uses low-poly sail/metal hulls, volcanic cones, ward rings, a distant Aeorian astrolabe, selection/arc/route markings and short shot traces. All assets are procedural and bundled; no remote assets or human tokens.

## Intentional interpretations

- No multiplayer backend: one DM controls, others advise. A hosted copy runs an independent local save per player; it is not a synchronized battle room.
- The full battle is 7 vs. 9 formations plus one reserve; tutorial is 3 vs. 4 plus one reserve. Tutorial has two island hexes and a battery; full map has four island clusters, reefs, channels, storms and two batteries.
- War-council reinforcement uses a +20 hull pool on every Kryn ship rather than adding another miniature. Infiltration uses an expanded zone rather than a separate map instance.
- Transport durability and speeds deliberately diverge from illustrative values. They represent a convoy formation with multiple hulls. Tutorial 300 hull/100 shields/speed 1; full battle 240/80/speed 2. The original 90 hull/speed 3 made the scenario either a trivial rush or an immediate convoy loss. Recorded 40-seed tests drove the changes.
- Standard battle limit 12 rounds; quick 8, extended 16. Full-battle bot average 8.5 rounds; tutorial average 5. Headless turns do not establish human table duration.
- Enemy difficulty scales hull openly. Story and hard use the same decision code and honest dice.
- Weather is a small forecast schedule with seeded storm direction, not a separate randomized event-deck subsystem. The schedule is visible before effects resolve.
- Failure's 10 direct hull cost applies to the first surviving Kryn formation, as disclosed by the actual encounter preview and rules, not an inferred individual character.
- Ruhl provides generic engineering support; living-minds bonuses require both saved collective and liberated Crucible. Narrative changes after setup are recorded without duplicating buffs. Apply mechanical consequences explicitly through DM controls.
- Safe undo is checkpoint restore, including RNG; there is no incomplete inverse-command undo.
- Event log retains the full authoritative history, with only the last three events shown in the compact strip. Import caps commands at 10,000 and file size at 15 MB. There is no service worker; after installation/build, localhost play requires no internet, but first load from hosted URL requires connectivity.

## Known limits / unmet acceptance items

- **Not yet browser-validated or table-ready.** The managed shell prohibits local listening (`EPERM`) and cannot resolve the Sites Git domain. Vercel direct deployment returned HTTP 403: no project-creation permission. The source is locally committed and packaged, not pushed to a hosted repository. A private unpublished Sites project was registered; `.openai/hosting.json` preserves it for a later authorized publication.
- Browser rendering, 3D clicks, refresh/reload UX, 1920×1080 / 1366×768 layouts, console cleanliness, accessibility interaction and 30 FPS target still need actual browser execution.
- DM overrides can edit narrative variables and mark objectives complete but do not offer a generic terrain editor, custom arbitrary balance editor, or objective reset. Editable scenario data remains TypeScript.
- No direct Foundry integration, scene construction, proprietary assets, network voting, soundtrack, PC stat blocks or canonical map import was attempted.
- Optional bundled GLB replacement is exposed in `src/components/modelAssets.ts`; empty registry uses procedural sail, angular and battery variants. No custom GLB was supplied or browser-tested.
- Formation hull and sail geometry, static water and simple mist are functional procedural visuals, not a final bespoke asset pack. No browser screenshots or hardware FPS measurements were available.
- Automated tests exercise the deterministic core. The browser checklist is explicitly unrun, not counted as passing. Bot results are directional balance evidence, not a claim that six human players will achieve the same win rate.
